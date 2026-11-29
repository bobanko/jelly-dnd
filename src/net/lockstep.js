// Lockstep network play. Every machine runs the same deterministic simulation; only inputs
// travel. The host is the clock: it stamps everybody's latest input onto each simulation tick
// and broadcasts it, so one slow player never stalls the others. A machine that joins late,
// returns after a drop or falls too far behind gets a picture of the host's world (capture,
// see snapshot.js) and plays on from there, instead of replaying every input since the start.
//
// The session knows nothing about the game or the wire. The game calls poll() every frame,
// setIntent() with what its own players are holding, and advance(steps) to learn what to
// simulate. The host's game sets capture(): a JSON picture of everything its next tick reads. A transport delivers plain objects: send(message, to) and onmessage(message, from).
export const SILENT_AFTER = 700, // ms without a word before a machine is shown as lagging
  TAKEOVER_AFTER = 3000, // ms without a word before the host drives that machine's jellies
  CHECK_EVERY = 120; // ticks between state hash comparisons
const HELLO_EVERY = 500,
  ACK_EVERY = 200,
  KEEPALIVE_EVERY = 250,
  RESEND_AFTER = 250, // ms a gap in the bundles may last before the client asks again
  RECENT = 900, // bundles the host can resend, about 15 seconds
  // Ticks queued (15 s) past which a client asks for a fresh picture instead of replaying them.
  // Not sooner: a picture clears everybody's undo history, and a short backlog replays in a blink.
  RESYNC_AFTER = 1800,
  ASK_EVERY = 1000; // ms between two requests a machine may show to the others
const idle = () => ({ x: 0, z: 0 });
const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);

export class Session {
  // peers: machine ids in joining order, remembered by the host across level loads.
  // slots: the colour slot of every player. claims (host): colour slot -> machine id, the
  // colours players picked in the lobby; they hold across level loads. claimKeys: colour slot
  // -> the set of keys it was picked with on that machine (0 WASD, 1 arrows, 2 IJKL, 3 TFGH,
  // 4 numpad), when the lobby knew it.
  // pressToJoin (the lobby for four): nobody gets a jelly until a set of keys on their machine
  // asks for one (join); each such set gets a jelly of its own.
  constructor({
    host,
    id,
    transport,
    playerCount,
    level = '',
    peers = [],
    slots,
    claims,
    claimKeys,
    pressToJoin = false,
    now,
  }) {
    this.host = host;
    this.id = id;
    this.transport = transport;
    this.playerCount = playerCount;
    this.slots = slots ?? Array.from({ length: playerCount }, (_, i) => i);
    this.claims = { ...claims };
    this.claimKeys = { ...claimKeys };
    this.claimed = {}; // colour slot -> machine index, as the host last dealt
    this.joining = pressToJoin;
    this.held = new Map(); // host, pressToJoin: player -> { id, keyset } that asked for it
    this.level = level;
    this.now = now ?? (() => performance.now());
    this.tick = 0; // ticks handed to the game since the level (re)started
    this.epoch = 0; // restarts so far
    this.owners = []; // machine index for every player (-1: nobody drives it)
    this.keysets = []; // which keys of its machine drive every player (-1: any free set)
    this.me = host ? 0 : -1;
    this.lagging = new Set(); // machine indexes the host has not heard from
    this.covered = new Set(); // players the host drives while their own machine is away
    this.desync = null; // "epoch:tick" of the first hash mismatch
    this.ping = null; // ms round trip to the host
    this.goto = null; // level this machine must (re)load to rejoin the host
    this.onroster = null; // called when owners or the lagging set change
    this.capture = null; // host: () => a picture of the game at the last tick handed out
    transport.onmessage = (message, from) => this.receive(message, from);
    // After a reconnect a guest says afresh what its players hold: the last word may be lost.
    transport.onopen = () => {
      this.sent = '';
    };
    if (host) {
      const start = this.now();
      this.peers = [...new Set([id, ...peers])].map((peer) => ({ id: peer, lastSeen: start }));
      this.current = Array.from({ length: playerCount }, idle);
      this.pending = [];
      this.sequence = 0;
      this.run = Math.floor(this.now() * 1000) % 2147483647; // tells this level load from the last
      this.pendingHash = null;
      this.lastSent = 0;
      this.recent = [];
      this.away = new Set(); // machine indexes silent for TAKEOVER_AFTER: the host covers them
      this.assign();
    } else {
      this.queue = [];
      this.next = null; // sequence number of the next bundle; null until welcomed
      this.run = null;
      this.fresh = true; // nothing simulated yet: a level just loaded needs no picture
      this.sent = '';
      this.inputs = 0; // numbers this machine's input messages, so a late one cannot win
      this.ahead = new Map(); // bundles that overtook a missing one
      this.gapSince = null;
      this.lastResend = -Infinity;
      this.lastAsk = -Infinity;
      this.lastHello = -Infinity;
      this.lastAck = -Infinity;
      this.lastHeard = this.now();
      this.mine = new Map();
      this.theirs = new Map();
    }
  }
  get ready() {
    return this.host || this.next !== null;
  }
  // Ticks received but not yet simulated (client).
  get queued() {
    return this.host ? 0 : this.queue.reduce((sum, bundle) => sum + bundle.n, 0);
  }
  // The host has gone quiet (client).
  get stalled() {
    return !this.host && this.ready && this.now() - this.lastHeard > SILENT_AFTER;
  }
  get peerIds() {
    return this.host ? this.peers.map((peer) => peer.id) : [];
  }
  owns(player) {
    return this.me >= 0 && this.owners[player] === this.me;
  }
  playerLagging(player) {
    return this.lagging.has(this.owners[player]);
  }
  // The host drives this player until its own machine is back.
  covering(player) {
    return this.covered.has(player);
  }

  // A claimed colour goes to the machine that picked it, on the keys it was picked with. Then
  // the machines whose picks this level lacks get the colours nobody here picked, again on the
  // keys they picked with; whatever is left is dealt round-robin, in joining order, to machines
  // that picked none of this level's colours (to everybody when all of them did). Picks of
  // colours this level lacks are kept for later levels.
  // pressToJoin: a jelly belongs to the set of keys that asked for it, for as long as its
  // machine is here; the others are nobody's.
  // The jellies of a machine that has been away a while go to the host, so the level never
  // waits for them; they go back as soon as that machine is heard from again.
  assign() {
    const indexOf = (id) => this.peers.findIndex((peer) => peer.id === id),
      before = this.owners,
      keysBefore = this.keysets,
      keysets = [];
    this.claimed = {};
    let owners;
    if (this.joining) {
      // A machine away for a while gives its jellies back: whoever is still here may take them.
      for (const [player, seat] of this.held)
        if (indexOf(seat.id) < 0 || this.away.has(indexOf(seat.id))) this.held.delete(player);
      owners = this.slots.map((_, player) => {
        const seat = this.held.get(player);
        keysets[player] = seat ? seat.keyset : -1;
        return seat ? indexOf(seat.id) : -1;
      });
    } else {
      for (const slot of this.slots)
        if (indexOf(this.claims[slot]) >= 0) this.claimed[slot] = indexOf(this.claims[slot]);
      const picking = new Set(Object.values(this.claimed)),
        free = this.peers.map((_, index) => index).filter((index) => !picking.has(index)),
        pool = free.length ? free : this.peers.map((_, index) => index),
        waiting = Object.entries(this.claims)
          .filter(([slot, id]) => !this.slots.includes(Number(slot)) && indexOf(id) >= 0)
          .map(([slot, id]) => ({ index: indexOf(id), keyset: this.claimKeys[slot] ?? -1 }));
      let dealt = 0;
      owners = this.slots.map((slot, player) => {
        if (this.claimed[slot] !== undefined) {
          keysets[player] = this.claimKeys[slot] ?? -1;
          return this.claimed[slot];
        }
        const seat = waiting.shift();
        keysets[player] = seat ? seat.keyset : -1;
        return seat ? seat.index : pool[dealt++ % pool.length];
      });
    }
    this.covered = new Set();
    this.owners = owners.map((owner, player) => {
      if (owner < 0 || !this.away.has(owner)) return owner;
      this.covered.add(player);
      keysets[player] = -1;
      return 0;
    });
    this.keysets = keysets;
    // A jelly that changes hands starts from standing still, not from what the last one held.
    this.owners.forEach((owner, player) => {
      if (before[player] !== owner || keysBefore[player] !== keysets[player])
        this.current[player] = idle();
    });
    this.pending.push({
      type: 'owners',
      owners: this.owners,
      keysets: this.keysets,
      claims: this.claimed,
      covered: [...this.covered],
    });
    this.onroster?.();
  }
  // pressToJoin: a set of keys on this machine (as in claimKeys) asks for a jelly of its own.
  join(keyset) {
    if (!this.joining) return;
    if (this.host) return this.joinFor(0, keyset);
    if (this.ready) this.transport.send({ type: 'join', keyset });
  }
  joinFor(index, keyset) {
    const id = this.peers[index]?.id;
    if (!this.joining || !id || !Number.isInteger(keyset) || keyset < 0 || keyset > 7) return;
    if ([...this.held.values()].some((seat) => seat.id === id && seat.keyset === keyset)) return;
    const player = this.slots.findIndex((_, p) => !this.held.has(p));
    if (player < 0) return;
    this.held.set(player, { id, keyset });
    this.assign();
  }
  // The machine that picked colour `slot`, or -1.
  claimedBy(slot) {
    return this.claimed[slot] ?? -1;
  }
  // Pick (take) or give back a colour for this machine. A colour another machine picked
  // stays theirs while that machine is here; a guest asks the host, which deals anew.
  claim(slot, take) {
    if (this.host) return this.claimFor(0, slot, take);
    if (this.ready) this.transport.send({ type: 'claim', slot, take: Boolean(take) });
  }
  claimFor(index, slot, take) {
    if (!this.slots.includes(slot)) return;
    const id = this.peers[index].id,
      holder = this.claims[slot],
      at = this.peers.findIndex((peer) => peer.id === holder);
    if (take) {
      // A machine that has been away a while (or left for good) does not keep others out.
      if (holder !== undefined && holder !== id && at >= 0 && !this.away.has(at)) return;
      this.claims[slot] = id;
    } else if (holder === id) delete this.claims[slot];
    else return;
    this.assign();
  }
  // Host: the colours the lobby ended with, as [colour, player] pairs. Each goes to the machine
  // driving that jelly, with its set of keys, in place of all earlier picks (a jelly the host
  // covers or nobody drives keeps none).
  pickColours(pairs) {
    if (!this.host) return;
    this.claims = {};
    this.claimKeys = {};
    for (const [slot, player] of pairs) {
      if (this.covered.has(player) || !this.peers[this.owners[player]]) continue;
      this.claims[slot] = this.peers[this.owners[player]].id;
      if (this.keysets[player] >= 0) this.claimKeys[slot] = this.keysets[player];
    }
  }
  // What this machine's players hold now: one { x, z } per player; other machines' are ignored.
  setIntent(inputs) {
    if (this.host) {
      for (let i = 0; i < this.playerCount; i++)
        if (this.owns(i)) this.current[i] = { x: sign(inputs[i].x), z: sign(inputs[i].z) };
      return;
    }
    if (!this.ready) return;
    const held = [];
    for (let i = 0; i < this.playerCount; i++)
      if (this.owns(i)) held.push([i, sign(inputs[i].x), sign(inputs[i].z)]);
    const text = JSON.stringify(held);
    if (text === this.sent) return;
    this.sent = text;
    this.transport.send({ type: 'input', q: ++this.inputs, i: held });
  }
  // A guest cannot give orders, but it can show the others a request: 'restart'.
  ask(what) {
    if (this.host || !this.ready || this.now() - this.lastAsk < ASK_EVERY) return;
    this.lastAsk = this.now();
    this.transport.send({ type: 'ask', what });
  }
  // Host only: something every machine must do on the same tick, e.g. { type: 'restart' }.
  // release: everybody's keys count as let go from that tick, until they press anew.
  command(command, { release = false } = {}) {
    if (!this.host) return;
    this.pending.push(command);
    if (release) this.current = this.current.map(idle);
  }
  // Timers: greetings, liveness and lag detection. Call once per frame.
  poll() {
    const now = this.now();
    if (!this.host) {
      if (!this.ready && now - this.lastHello >= HELLO_EVERY) {
        this.lastHello = now;
        this.transport.send({ type: 'hello', id: this.id, fresh: this.fresh });
      }
      // Far behind (a tab that was hidden): a picture of the host's world is quicker than
      // replaying all of it.
      if (this.ready && this.queued > RESYNC_AFTER) this.resync();
      if (this.ready && now - this.lastAck >= ACK_EVERY) {
        this.lastAck = now;
        this.transport.send({ type: 'ack', sent: now });
      }
      // A bundle is missing while later ones wait: ask the host for it again.
      if (
        this.gapSince !== null &&
        now - this.gapSince >= RESEND_AFTER &&
        now - this.lastResend >= RESEND_AFTER * 2
      ) {
        this.lastResend = now;
        this.transport.send({ type: 'resend', from: this.next });
      }
      return;
    }
    const lagging = this.peers.flatMap((peer, index) =>
        index && now - peer.lastSeen > SILENT_AFTER ? [index] : [],
      ),
      away = lagging.filter((index) => now - this.peers[index].lastSeen > TAKEOVER_AFTER);
    if (away.join() !== [...this.away].join()) {
      this.away = new Set(away);
      this.assign();
    }
    if (lagging.join() !== (this.pendingLag() ?? [...this.lagging]).join())
      this.pending.push({ type: 'lag', peers: lagging });
    // Lets clients tell a paused host from a lost one. Commands wait for advance().
    if (!this.pending.length && now - this.lastSent >= KEEPALIVE_EVERY) this.broadcast(0);
  }
  // What to do next, in order: { command } entries, { tick, inputs } entries to simulate and,
  // on a client that has just been welcomed, a { welcome, state, owners } entry first.
  // The host creates `steps` ticks; a client hands out at most `steps` received ones.
  advance(steps) {
    if (this.host) return steps > 0 || this.pending.length ? this.broadcast(steps) : [];
    const items = [];
    while (this.queue.length) {
      const bundle = this.queue[0];
      if (bundle.welcome) {
        items.push({ welcome: true, state: bundle.state, owners: bundle.owners });
        bundle.welcome = false;
      }
      if (bundle.c) {
        for (const command of bundle.c) this.apply(command, items);
        bundle.c = null;
      }
      steps = this.expand(bundle, steps, items);
      if (bundle.n > 0) break;
      this.queue.shift();
    }
    return items;
  }
  // After simulating a tick that is a multiple of CHECK_EVERY, report the state hash.
  checkpoint(tick, hash) {
    const key = this.epoch + ':' + tick;
    if (this.host) this.pendingHash = [key, hash];
    else this.compare(key, hash, this.mine, this.theirs);
  }

  broadcast(steps) {
    // A machine that has gone quiet stops pushing: its players stand still, not run on.
    const lagging = this.pendingLag() ?? [...this.lagging],
      owners = this.pending.findLast((command) => command.type === 'owners')?.owners ?? this.owners;
    const bundle = { type: 'ticks', r: this.run, s: this.sequence++, n: steps };
    if (steps)
      bundle.i = this.current.flatMap((held, i) =>
        lagging.includes(owners[i]) ? [0, 0] : [held.x, held.z],
      );
    if (this.pending.length) bundle.c = this.pending.splice(0);
    if (this.pendingHash) bundle.h = this.pendingHash;
    this.pendingHash = null;
    this.lastSent = this.now();
    this.transport.send(bundle);
    this.recent.push(bundle);
    if (this.recent.length > RECENT) this.recent.shift();
    const items = [];
    for (const command of bundle.c || []) this.apply(command, items);
    this.expand({ ...bundle }, steps, items);
    return items;
  }
  pendingLag() {
    return this.pending.findLast((command) => command.type === 'lag')?.peers;
  }
  apply(command, items) {
    if (command.type === 'owners') {
      // The host dealt them itself (assign) and may have dealt again since this order.
      if (this.host) return items.push({ command });
      this.owners = command.owners;
      this.keysets = command.keysets ?? [];
      this.claimed = command.claims ?? {};
      this.covered = new Set(command.covered);
      this.sent = ''; // tell the host afresh what this machine's players hold
    } else if (command.type === 'lag') this.lagging = new Set(command.peers);
    else if (command.type === 'restart') {
      this.tick = 0;
      this.epoch++;
    }
    if (command.type === 'owners' || command.type === 'lag') this.onroster?.();
    items.push({ command });
  }
  expand(bundle, steps, items) {
    for (; bundle.n > 0 && steps > 0; bundle.n--, steps--) {
      const inputs = [];
      for (let i = 0; i < this.playerCount; i++)
        inputs.push({ x: bundle.i[i * 2], z: bundle.i[i * 2 + 1] });
      items.push({ tick: ++this.tick, inputs });
    }
    return steps;
  }
  // Client: start over from a fresh picture of the host's world.
  resync() {
    this.next = null;
    this.queue = [];
    this.ahead.clear();
    this.gapSince = null;
    this.lastHello = -Infinity;
  }
  compare(key, hash, own, other) {
    if (other.has(key)) {
      if (other.get(key) !== hash) this.desync ??= key;
      other.delete(key);
    } else {
      own.set(key, hash);
      if (own.size > 64) own.delete(own.keys().next().value);
    }
  }

  receive(message, from) {
    if (this.host) return this.receiveAsHost(message, from);
    if (message.type === 'welcome') {
      if (this.ready) return;
      if (message.level !== this.level) {
        this.goto = message.level;
        return;
      }
      if (!message.state && !this.fresh) return; // a world of its own already: wait for one
      this.run = message.run;
      this.me = message.me;
      this.owners = message.owners;
      this.keysets = message.keysets ?? [];
      this.claimed = message.claims ?? {};
      this.covered = new Set(message.covered);
      this.lagging = new Set(message.lagging);
      this.epoch = message.epoch;
      this.tick = message.tick;
      this.next = message.next;
      // The game learns where it starts: the host's picture or, on a level nobody has played
      // yet, only who drives which jelly.
      this.queue = [{ n: 0, welcome: true, state: message.state ?? null, owners: message.owners }];
      this.fresh = false;
      this.mine.clear();
      this.theirs.clear();
      this.lastHeard = this.now();
      this.onroster?.();
    } else if (message.type === 'ticks') {
      if (!this.ready) return;
      // The host has loaded the level anew without this machine noticing: start over.
      if (message.r !== this.run) return this.resync();
      this.lastHeard = this.now();
      // Bundles sent before the welcome are already in its picture.
      if (message.s < this.next) return;
      // Bundles may arrive out of order or go missing: later ones wait for the gap to fill.
      this.ahead.set(message.s, message);
      for (let bundle; (bundle = this.ahead.get(this.next)); this.next++) {
        this.ahead.delete(this.next);
        if (bundle.h) this.compare(bundle.h[0], bundle.h[1], this.theirs, this.mine);
        if (bundle.n || bundle.c) this.queue.push({ n: bundle.n, i: bundle.i, c: bundle.c });
      }
      this.gapSince = this.ahead.size ? (this.gapSince ?? this.now()) : null;
    } else if (message.type === 'reload') {
      // The missing bundles are older than the host remembers: start over from a picture.
      this.resync();
    } else if (message.type === 'pong') this.ping = this.now() - message.sent;
  }
  receiveAsHost(message, from) {
    let index = this.peers.findIndex((peer) => peer.id === from);
    if (message.type === 'hello') {
      if (index < 0) {
        index = this.peers.push({ id: from, lastSeen: this.now() }) - 1;
        this.assign();
      }
      this.peers[index].lastSeen = this.now();
      this.peers[index].inputs = 0;
      if (this.away.delete(index)) this.assign();
      // Whatever it held before it dropped is forgotten.
      this.owners.forEach((owner, player) => {
        if (owner === index) this.current[player] = idle();
      });
      // A level nobody has played yet is the same everywhere; otherwise the newcomer gets a
      // picture of this world, and undo histories begin anew everywhere where its own begins.
      const fresh = Boolean(message.fresh) && this.tick === 0 && this.epoch === 0;
      if (!fresh) this.pending.push({ type: 'forget' });
      this.transport.send(
        {
          type: 'welcome',
          level: this.level,
          run: this.run,
          me: index,
          owners: this.owners,
          keysets: this.keysets,
          claims: this.claimed,
          covered: [...this.covered],
          lagging: [...this.lagging],
          epoch: this.epoch,
          tick: this.tick,
          state: fresh ? null : (this.capture?.() ?? null),
          next: this.sequence,
        },
        from,
      );
      return;
    }
    if (index < 0) return;
    this.peers[index].lastSeen = this.now();
    if (this.away.delete(index)) this.assign();
    const peer = this.peers[index];
    if (message.type === 'input') {
      // An input that was overtaken by a newer one is out of date.
      if (message.q <= (peer.inputs || 0)) return;
      peer.inputs = message.q;
      for (const [player, x, z] of message.i)
        if (this.owners[player] === index) this.current[player] = { x: sign(x), z: sign(z) };
    } else if (message.type === 'claim') this.claimFor(index, Number(message.slot), message.take);
    else if (message.type === 'join') this.joinFor(index, Number(message.keyset));
    else if (message.type === 'ack')
      this.transport.send({ type: 'pong', sent: message.sent }, from);
    else if (message.type === 'ask') {
      if (this.now() - (peer.lastAsk ?? -Infinity) < ASK_EVERY) return;
      peer.lastAsk = this.now();
      this.pending.push({ type: 'ask', peer: index, what: String(message.what).slice(0, 16) });
    } else if (message.type === 'resend') {
      if (!this.recent.length || this.recent[0].s > message.from)
        return this.transport.send({ type: 'reload' }, from);
      for (const bundle of this.recent)
        if (bundle.s >= message.from) this.transport.send(bundle, from);
    }
  }
}

// How many ticks a client simulates this frame: `due` by its own clock, `queued` received.
// Running dry simply waits (the lost time is not made up, so a small cushion builds itself);
// a cushion grown too thick is trimmed one tick per frame; a backlog of a second or two (a
// short stall) is replayed as fast as the caller's time budget allows. Longer ones resync.
export function pace(due, queued) {
  if (queued > 30) return queued;
  if (queued > due + 4) return due + 1;
  return Math.min(due, queued);
}
