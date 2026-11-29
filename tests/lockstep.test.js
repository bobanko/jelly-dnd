import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import L from '../src/world/levels.js';
import * as Physics from '../src/world/physics.js';
import * as Soft from '../src/world/soft-body.js';
import { Session, CHECK_EVERY, pace } from '../src/net/lockstep.js';
import { MemoryNetwork } from '../src/net/memory-transport.js';
import { hashState, hashBodies } from '../src/net/state-hash.js';
import { captureState, restoreState } from '../src/net/snapshot.js';
import { scriptedInputs } from '../src/net/input-script.js';

const FRAME = 1000 / 60,
  FOUR_PLAYERS = 'extra-' + (L.extraFiles.indexOf('collateral-damage.json') + 1);
// A level by its key: a campaign number or 'extra-N'.
const levelMap = (key) =>
  L.read(
    key === 'lobby-4'
      ? L.lobbyLevel(key)
      : String(key).startsWith('extra-')
        ? L.extraLevel(Number(String(key).slice(6)))
        : L.standardLevel(key),
  );
// One computer: a session and its own copy of the world, driven the way game.js drives it.
function machine(network, id, { host = false, latency = 0, level = 1, seed = 1 } = {}) {
  const runtime = L.instantiate(levelMap(level), Physics, Soft),
    link = network.join(id, { host, latency }),
    session = new Session({
      host,
      id,
      transport: link.transport,
      playerCount: runtime.players.length,
      level: String(level),
      pressToJoin: level === 'lobby-4',
      now: network.now,
    });
  const keys = scriptedInputs(seed, runtime.players.length),
    m = {
      id,
      link,
      session,
      runtime,
      frames: 0,
      hashes: new Map(),
      commands: [],
      asks: [],
      simulated: 0,
      restored: 0,
    };
  session.capture = () => captureState(m.runtime.world, m.runtime.bodies);
  m.frame = () => {
    session.poll();
    session.setIntent(keys(++m.frames));
    for (const item of session.advance(host ? 2 : pace(2, session.queued))) {
      if (item.welcome) {
        if (!item.state) continue;
        restoreState(m.runtime.world, m.runtime.bodies, structuredClone(item.state));
        m.restored++;
        continue;
      }
      if (item.command) {
        m.commands.push(item.command.type);
        if (item.command.type === 'ask')
          m.asks.push({ peer: item.command.peer, what: item.command.what });
        if (item.command.type === 'restart')
          m.runtime = L.instantiate(levelMap(level), Physics, Soft);
        continue;
      }
      m.runtime.world.step(m.runtime.bodies, item.inputs);
      m.simulated++;
      if (item.tick % CHECK_EVERY === 0) {
        session.checkpoint(item.tick, hashBodies(m.runtime.bodies));
        m.hashes.set(session.epoch + ':' + item.tick, hashState(m.runtime.world, m.runtime.bodies));
      }
    }
  };
  return m;
}
function run(network, machines, frames) {
  for (let i = 0; i < frames; i++) {
    for (const m of machines) if (m.link.online) m.frame();
    network.advance(FRAME);
  }
}
// Every checkpoint two machines both reached must hold the same full-state hash.
function assertInSync(a, b, atLeast) {
  const shared = [...a.hashes.keys()].filter((key) => b.hashes.has(key));
  assert.ok(shared.length >= atLeast, `only ${shared.length} shared checkpoints`);
  for (const key of shared) assert.equal(b.hashes.get(key), a.hashes.get(key), 'state at ' + key);
  assert.equal(a.session.desync, null);
  assert.equal(b.session.desync, null);
}

test('three machines with different pings stay in sync and each drives its own jelly', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'h', { host: true, level: FOUR_PLAYERS, seed: 1 }),
    near = machine(network, 'a', { latency: 15, level: FOUR_PLAYERS, seed: 2 }),
    far = machine(network, 'b', { latency: 90, level: FOUR_PLAYERS, seed: 3 });
  run(network, [host, near, far], 600);
  assert.deepEqual(host.session.owners, [0, 1, 2, 0]);
  assert.deepEqual(far.session.owners, [0, 1, 2, 0]);
  assert.equal(far.session.me, 2);
  assertInSync(host, near, 8);
  assertInSync(host, far, 8);
  // The far machine trails by about its one-way delay, not more.
  const behind = host.session.tick - far.session.tick;
  assert.ok(behind >= 8 && behind <= 30, `far machine is ${behind} ticks behind`);
  assert.ok(Math.abs(far.session.ping - 180) < 20, `ping ${far.session.ping}`);
  // Everybody's keys reached the simulation: the jellies have left their spawns.
  for (const p of host.runtime.players)
    assert.ok(Math.hypot(p.x - p.spawn.x, p.z - p.spawn.z) > 0.2 || p.deaths > 0);
});

test('a machine joining mid-level starts from a picture of the world, not a replay', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'h', { host: true, seed: 1 });
  run(network, [host], 400);
  assert.deepEqual(host.session.owners, [0, 0], 'alone, the host drives both jellies');
  const late = machine(network, 'a', { latency: 40, seed: 2 });
  run(network, [host, late], 300);
  assert.deepEqual(late.session.owners, [0, 1]);
  assert.ok(host.session.tick - late.session.tick <= 20, 'caught up');
  assert.equal(late.restored, 1);
  assert.ok(
    late.simulated <= 600,
    `simulated ${late.simulated} ticks: nothing from before it came`,
  );
  assertInSync(host, late, 4);
});

test('restart is applied on the same tick everywhere, and a later joiner starts from it', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'h', { host: true, seed: 1 }),
    client = machine(network, 'a', { latency: 30, seed: 2 });
  run(network, [host, client], 200);
  host.session.command({ type: 'restart' });
  client.session.command({ type: 'restart' }); // only the host may
  run(network, [host, client], 200);
  assert.equal(host.session.epoch, 1);
  assert.equal(client.session.epoch, 1);
  assert.equal(client.commands.filter((type) => type === 'restart').length, 1);
  const late = machine(network, 'b', { latency: 10, seed: 3 });
  run(network, [host, client, late], 200);
  assert.equal(late.session.epoch, 1);
  assert.ok(!late.commands.includes('restart'), 'a fresh level needs no reset');
  assertInSync(host, client, 5);
  assertInSync(host, late, 2);
  assert.ok([...host.hashes.keys()].some((key) => key.startsWith('1:')));
});

test('a silent machine is flagged, its jelly stops, and it rejoins with the same jelly', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'h', { host: true, seed: 1 }),
    client = machine(network, 'a', { latency: 20, seed: 2 });
  run(network, [host, client], 120);
  client.link.online = false;
  run(network, [host, client], 30);
  assert.equal(host.session.lagging.size, 0, 'a short hiccup is not shown');
  run(network, [host, client], 60);
  assert.ok(host.session.playerLagging(1));
  assert.ok(!host.session.playerLagging(0));
  const tick = host.session.tick;
  run(network, [host, client], 60);
  assert.equal(host.session.tick, tick + 120, 'the host plays on');
  assert.deepEqual(
    host.session.recent.findLast((bundle) => bundle.n).i.slice(2),
    [0, 0],
    'the silent jelly stands still',
  );
  // The player reloads the page: same id, fresh world.
  const back = machine(network, 'a', { latency: 20, seed: 4 });
  run(network, [host, back], 300);
  assert.equal(back.session.me, 1);
  assert.equal(host.session.lagging.size, 0);
  assert.equal(back.session.lagging.size, 0);
  assertInSync(host, back, 4);
});

test('the host drives the jellies of a machine away for long, and gives them back', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'h', { host: true, seed: 1 }),
    client = machine(network, 'a', { latency: 20, seed: 2 });
  run(network, [host, client], 120);
  assert.equal(host.session.owners[1], 1);
  client.link.online = false;
  run(network, [host, client], 120);
  assert.equal(host.session.owners[1], 1, 'a two-second silence is only shown as lag');
  run(network, [host, client], 90);
  assert.equal(host.session.owners[1], 0, 'after three seconds the host takes the jelly');
  assert.ok(host.session.covering(1) && !host.session.covering(0));
  assert.ok(host.session.owns(1) && !host.session.playerLagging(1));
  // The host's keys now move it: its scripted input reaches the log.
  run(network, [host, client], 120);
  assert.ok(
    host.session.recent.slice(-120).some((bundle) => bundle.i && (bundle.i[2] || bundle.i[3])),
    'the covered jelly moves',
  );
  // The machine is back: its jelly is returned, and everybody agrees on the world.
  client.link.online = true;
  run(network, [host, client], 300);
  assert.equal(host.session.owners[1], 1);
  assert.equal(client.session.owners[1], 1);
  assert.ok(!host.session.covering(1) && !client.session.covering(1));
  assert.ok(client.session.owns(1));
  // A machine that joins while a jelly is covered learns so from its welcome.
  client.link.online = false;
  run(network, [host], 240);
  const late = machine(network, 'b', { latency: 20, seed: 3 });
  run(network, [host, late], 200);
  assert.ok(late.session.covering(1));
  assertInSync(host, late, 3);
});

test('bundles that arrive out of order or get lost are put right', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'h', { host: true, seed: 1 }),
    client = machine(network, 'a', { latency: 20, seed: 2 });
  client.link.jitter = 60; // up to four frames late: constant overtaking
  let n = 0;
  client.link.lose = (message) => message.type === 'ticks' && ++n % 9 === 0;
  // The client's own messages overtake each other too.
  host.link.jitter = 40;
  run(network, [host, client], 900);
  assert.ok(n > 500, 'bundles were sent');
  assert.equal(client.session.goto, null);
  assert.ok(host.session.tick - client.session.tick < 120, 'the client keeps up');
  assertInSync(host, client, 12);
  // Input that was overtaken by newer input must not win: all keys released, all jellies stop.
  client.frame = () => {
    client.session.poll();
    client.session.setIntent(client.runtime.players.map(() => ({ x: 0, z: 0 })));
    client.session.advance(0);
  };
  run(network, [host, client], 60);
  assert.deepEqual(host.session.current[1], { x: 0, z: 0 });
});

test('a client that fell too far behind to be resent starts over from a picture', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'h', { host: true, seed: 1 }),
    client = machine(network, 'a', { latency: 20, seed: 2 });
  run(network, [host, client], 60);
  const restored = client.restored;
  let losing = true;
  client.link.lose = (message) => losing && message.type === 'ticks';
  run(network, [host, client], 1200);
  losing = false;
  run(network, [host, client], 120);
  assert.equal(client.session.goto, null, 'no page reload');
  assert.equal(client.restored, restored + 1);
  assert.ok(host.session.tick - client.session.tick < 30, 'back in step');
  assertInSync(host, client, 2);
});

test('a client whose tab was hidden for long resyncs instead of replaying the backlog', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'h', { host: true, seed: 1 }),
    client = machine(network, 'a', { latency: 20, seed: 2 });
  run(network, [host, client], 120);
  const restored = client.restored,
    forgets = () => host.commands.filter((type) => type === 'forget').length,
    forgot = forgets();
  // Hidden a few seconds (no frames, but its socket still takes in every bundle): it replays
  // them, so nobody's undo history is lost to a glance at another window.
  run(network, [host], 300);
  run(network, [host, client], 60);
  assert.equal(client.restored, restored);
  assert.equal(forgets(), forgot);
  // Hidden for long: a fresh picture.
  run(network, [host], 1000);
  assert.ok(client.session.queued > 1800);
  const before = client.simulated;
  run(network, [host, client], 120);
  assert.equal(client.restored, restored + 1);
  assert.ok(client.simulated - before < 400, 'the backlog was dropped, not replayed');
  assertInSync(host, client, 2);
});

test('a guest can ask for a restart; everybody sees who asked, nothing restarts', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'h', { host: true, seed: 1 }),
    client = machine(network, 'a', { latency: 20, seed: 2 });
  run(network, [host, client], 60);
  client.session.ask('restart');
  client.session.ask('restart'); // too soon after the first: not shown twice
  run(network, [host, client], 60);
  for (const m of [host, client]) {
    assert.equal(m.commands.filter((type) => type === 'ask').length, 1);
    assert.equal(m.session.epoch, 0);
  }
  assert.deepEqual(host.asks, [{ peer: 1, what: 'restart' }]);
  assert.deepEqual(client.asks, [{ peer: 1, what: 'restart' }]);
});

test('a client on another level is told which level to load', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'h', { host: true, level: 2 }),
    client = machine(network, 'a', { level: 1 });
  run(network, [host, client], 60);
  assert.equal(client.session.goto, '2');
  assert.equal(client.session.ready, false);
  assert.equal(client.simulated, 0);
});

test('a client whose world differs reports the desync', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'h', { host: true, seed: 1 }),
    client = machine(network, 'a', { latency: 20, seed: 2 });
  run(network, [host, client], 100);
  client.runtime.soft.translate(client.runtime.bodies[0], 0.05, 0, 0);
  run(network, [host, client], 200);
  assert.ok(client.session.desync);
});

test('a client paces itself: waits when dry, trims a thick cushion, replays a backlog', () => {
  assert.equal(pace(2, 0), 0);
  assert.equal(pace(2, 1), 1);
  assert.equal(pace(2, 4), 2);
  assert.equal(pace(2, 9), 3);
  assert.equal(pace(2, 500), 500);
});

test('lobby colour picks: each machine takes free colours, the rest are dealt round-robin', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'host', { host: true, level: FOUR_PLAYERS }),
    guest = machine(network, 'guest', { latency: 20, level: FOUR_PLAYERS }),
    third = machine(network, 'third', { latency: 30, level: FOUR_PLAYERS });
  run(network, [host, guest, third], 30);
  const slots = host.session.slots;
  assert.deepEqual(host.session.owners, [0, 1, 2, 0], 'nobody picked: round-robin as before');
  // The guest picks the last colour; the host the first.
  guest.session.claim(slots[3], true);
  host.session.claim(slots[0], true);
  run(network, [host, guest, third], 30);
  assert.equal(host.session.claimedBy(slots[3]), 1);
  assert.equal(guest.session.claimedBy(slots[0]), 0, 'guests learn the picks too');
  // Unpicked colours go to the machine that picked nothing.
  assert.deepEqual(host.session.owners, [0, 2, 2, 1]);
  assert.deepEqual(third.session.owners, [0, 2, 2, 1]);
  // A colour somebody else picked cannot be taken from them.
  third.session.claim(slots[3], true);
  run(network, [host, guest, third], 30);
  assert.equal(host.session.claimedBy(slots[3]), 1);
  // Giving it back frees it for the next machine.
  guest.session.claim(slots[3], false);
  run(network, [host, guest, third], 30);
  third.session.claim(slots[3], true);
  run(network, [host, guest, third], 30);
  assert.equal(guest.session.claimedBy(slots[3]), 2);
  assert.deepEqual(guest.session.owners, [0, 1, 1, 2], 'the guest now drives the unpicked rest');
  assertInSync(host, guest, 1);
});

test('a colour picked by a machine that went away can be taken by another', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'host', { host: true, level: FOUR_PLAYERS }),
    guest = machine(network, 'guest', { latency: 20, level: FOUR_PLAYERS }),
    third = machine(network, 'third', { latency: 30, level: FOUR_PLAYERS });
  run(network, [host, guest, third], 30);
  const red = host.session.slots[2];
  guest.session.claim(red, true);
  run(network, [host, guest, third], 30);
  third.session.claim(red, true);
  run(network, [host, guest, third], 30);
  assert.equal(host.session.claimedBy(red), 1, 'kept while its machine is here');
  // The guest closes its tab: after the takeover delay its pick no longer keeps others out.
  guest.link.online = false;
  run(network, [host, third], 240);
  assert.ok(third.session.covering(2));
  third.session.claim(red, true);
  run(network, [host, third], 30);
  assert.equal(host.session.claimedBy(red), 2);
  assert.ok(third.session.owns(2));
});

test('picked colours survive a new level load through the host', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'host', { host: true, level: FOUR_PLAYERS }),
    guest = machine(network, 'guest', { latency: 20, level: FOUR_PLAYERS });
  run(network, [host, guest], 20);
  guest.session.claim(host.session.slots[1], true);
  run(network, [host, guest], 20);
  // The next level: the host restores its remembered peers and picks (see net.remember).
  const again = new Session({
    host: true,
    id: 'host',
    transport: { send() {} },
    playerCount: 4,
    slots: host.session.slots,
    peers: host.session.peerIds,
    claims: host.session.claims,
    now: network.now,
  });
  assert.equal(again.claimedBy(host.session.slots[1]), 1);
  assert.equal(again.owners[1], 1);
});

test('a pick of a colour the level lacks does not leave its machine without a jelly', () => {
  const session = new Session({
    host: true,
    id: 'host',
    transport: { send() {} },
    playerCount: 2,
    slots: [1, 2],
    peers: ['guest'],
    claims: { 0: 'host', 3: 'guest' },
    now: () => 0,
  });
  assert.deepEqual(session.owners, [0, 1]);
});

test('the colours the lobby ended with go with their machines to the next level', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'host', { host: true }),
    guest = machine(network, 'guest', { latency: 20 });
  run(network, [host, guest], 30);
  assert.deepEqual(host.session.owners, [0, 1]);
  // In the lobby the host's jelly turned red (2) and the guest's purple (3).
  host.session.pickColours([
    [2, 0],
    [3, 1],
  ]);
  guest.session.pickColours([[0, 1]]); // only the host decides
  assert.deepEqual(host.session.claims, { 2: 'host', 3: 'guest' });
  // A level of purple and red: each machine gets the colour it walked onto.
  const next = new Session({
    host: true,
    id: 'host',
    transport: { send() {} },
    playerCount: 2,
    slots: [3, 2],
    peers: host.session.peerIds,
    claims: host.session.claims,
    now: network.now,
  });
  assert.deepEqual(next.owners, [1, 0]);
});

test('the lobby for four: each set of keys pressed gets a jelly of its own', () => {
  const network = new MemoryNetwork(),
    host = machine(network, 'host', { host: true, level: 'lobby-4' }),
    guest = machine(network, 'guest', { latency: 20, level: 'lobby-4' }),
    third = machine(network, 'third', { latency: 30, level: 'lobby-4' });
  run(network, [host, guest, third], 30);
  assert.deepEqual(host.session.owners, [-1, -1, -1, -1], 'nobody has pressed anything');
  // The host on WASD; two people at the guest, on WASD and the arrows; the third on IJKL.
  host.session.join(0);
  guest.session.join(0);
  guest.session.join(1);
  guest.session.join(1); // pressed again: still one jelly
  run(network, [host, guest, third], 30);
  third.session.join(2);
  third.session.join(3); // a fifth set of keys: no jelly left for it
  run(network, [host, guest, third], 30);
  for (const m of [host, guest, third]) {
    assert.deepEqual(m.session.owners, [0, 1, 1, 2]);
    assert.deepEqual(m.session.keysets, [0, 0, 1, 2]);
  }
  assert.ok(guest.session.owns(1) && guest.session.owns(2));
  assertInSync(host, guest, 1);
  // The guest leaves: its jellies are free for whoever presses next, not driven by the host.
  guest.link.online = false;
  run(network, [host, third], 240);
  assert.deepEqual(third.session.owners, [0, -1, -1, 2]);
  assert.equal(host.session.covered.size, 0);
  // The colours they ended with go to the next level, each on its own keys.
  host.session.pickColours([
    [2, 0],
    [3, 3],
  ]);
  assert.deepEqual(host.session.claimKeys, { 2: 0, 3: 2 });
  const next = new Session({
    host: true,
    id: 'host',
    transport: { send() {} },
    playerCount: 4,
    slots: [0, 1, 2, 3],
    peers: host.session.peerIds,
    claims: host.session.claims,
    claimKeys: host.session.claimKeys,
    now: network.now,
  });
  assert.deepEqual(next.owners.slice(2), [0, 2]);
  assert.deepEqual(next.keysets.slice(2), [0, 2]);
});

test('a pick this level lacks gets a colour nobody picked, on the keys it was picked with', () => {
  const session = new Session({
    host: true,
    id: 'host',
    transport: { send() {} },
    playerCount: 3,
    slots: [0, 1, 2],
    peers: ['host', 'guest'],
    claims: { 0: 'host', 1: 'guest', 4: 'guest' },
    claimKeys: { 0: 0, 1: 0, 4: 1 },
    now: () => 0,
  });
  // Amber (4) is not here: the guest's arrows take red, the colour nobody picked.
  assert.deepEqual(session.owners, [0, 1, 1]);
  assert.deepEqual(session.keysets, [0, 0, 1]);
});
