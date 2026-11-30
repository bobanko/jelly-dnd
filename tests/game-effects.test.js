import Levels from '../src/world/levels.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { System, JELLY_REMAINS_FADE } from '../src/game/game-effects.js';
import { World } from '../src/world/physics.js';
import * as Physics from '../src/world/physics.js';
import * as SoftBody from '../src/world/soft-body.js';
import { effectsMethods } from '../src/renderer/effects.js';
import { jellySkullGeometry } from '../src/renderer/geometry/skull.js';

const livingSkull = [];
jellySkullGeometry(livingSkull);
function lowestSkullVertex(skull) {
  const r = skull.rotation;
  let lowest = Infinity;
  for (let i = 0; i < livingSkull.length; i += 12) {
    const y = r[3] * livingSkull[i] + r[4] * livingSkull[i + 1] + r[5] * livingSkull[i + 2];
    lowest = Math.min(lowest, skull.position[1] + y);
  }
  return lowest;
}
const world = { heightAt: () => 0 },
  players = [{}],
  soft = {
    get: () => ({
      positions: [
        [2, 0.05, 3],
        [2.2, 0.7, 3.1],
      ],
    }),
  };
const death = { type: 'death', reason: 'spikes', player: 0 };
const portal = { type: 'portal', color: 'violet', source: [3, 0, 6], destination: [6, 1, 9] };
const contactBeam = {
  drone: 0,
  from: [0, 1, 3],
  to: [2, 1, 3],
  color: 2,
  hit: -1,
  impact: true,
};

test('beam uploads preserve level fading for live lasers, afterglows and dashed gaze', () => {
  const renderer = {
      beamData: new Float32Array(24 * 12),
      device: { queue: { writeBuffer() {} } },
    },
    live = { ...contactBeam, reach: 8.5, impact: false },
    afterglow = { ...contactBeam, reach: 6.5, age: 0.09, life: 0.18 },
    gaze = { ...contactBeam, dashed: true, reach: 9.5, detected: true };
  effectsMethods.updateBeams.call(renderer, {
    world: {
      droneBeams: [live, contactBeam],
      beholderBeams: [gaze],
    },
    effects: { lasers: [afterglow] },
  });
  assert.equal(renderer.beamCount, 4);
  assert.equal(renderer.beamData[3], -8.5, 'live crystal beam fades at its unobstructed reach');
  assert.equal(renderer.beamData[7], 0, 'a natural beam ending is not a contact flare');
  assert.equal(renderer.beamData[15], 0, 'legacy beams without reach keep their original style');
  assert.equal(renderer.beamData[19], 1, 'contact flares remain enabled for actual hits');
  assert.equal(renderer.beamData[27], -6.5, 'death afterglows retain their spatial fade');
  assert.equal(renderer.beamData[35], 0.5, 'spatial fading preserves the lifetime fade');
  assert.equal(renderer.beamData[39], 10.5, 'gaze retains its separate dashed style');
  assert.equal(renderer.beamData[43], 1, 'gaze detection remains visible');
});

test('laser sparks track the contact point, fly back from it, fall and stop after contact ends', () => {
  const effects = new System(),
    w = { ...world, droneBeams: [structuredClone(contactBeam)] };
  effects.step(0, w);
  assert.equal(effects.particles.length, 0);
  effects.step(0.01, w);
  const first = effects.particles[0],
    startY = first.velocity[1];
  assert.ok(effects.particles.every((p) => p.kind === 'spark' && p.velocity[0] < 0));
  assert.ok(effects.particles.every((p) => Math.abs(p.position[0] - 2) < 0.02));
  effects.step(0.02, w);
  assert.ok(first.position[0] < 1.985);
  assert.ok(first.velocity[1] < startY, 'sparks fall under gravity');
  w.droneBeams[0].to = [4, 1, 5];
  effects.step(0.05, w);
  assert.ok(effects.particles.some((p) => p.age === 0 && Math.abs(p.position[2] - 5) < 0.02));
  w.droneBeams = [];
  for (let i = 0; i < 6; i++) effects.step(0.1, w);
  assert.equal(effects.particles.length, 0);
  assert.equal(effects.laserTimers.size, 0);
});

test('laser spray matches every living jelly colour in sparse parties and skips dead bodies and misses', () => {
  const colors = [
    [0.12, 0.9, 0.16],
    [0.025, 0.17, 1],
    [1, 0.065, 0.035],
    [0.65, 0.1, 1],
    [1, 0.65, 0.035],
  ];
  for (const [slot, color] of colors.entries()) {
    const effects = new System(),
      party = [{ slot, state: 'alive' }],
      w = { ...world, droneBeams: [{ ...contactBeam, hit: 0 }] };
    effects.step(0.01, w, [], party);
    assert.ok(effects.particles.length > 0);
    for (const p of effects.particles) {
      assert.equal(p.kind, 'jelly');
      assert.deepEqual(p.color, color);
    }
    effects.clear();
    party[0].state = 'dead';
    effects.step(0.01, w, [], party);
    assert.equal(effects.particles.length, 0);
    party[0].state = 'alive';
    w.droneBeams[0].impact = false;
    effects.step(0.01, w, [], party);
    assert.equal(effects.particles.length, 0, 'range endpoints do not emit impacts');
  }
});

test('sustained laser effects use a time-based rate, stay bounded and reduce motion', () => {
  const w = { ...world, droneBeams: [contactBeam] },
    fast = new System(),
    slow = new System(),
    reduced = new System({ reducedMotion: true });
  for (let i = 0; i < 60; i++) fast.step(1 / 60, w);
  for (let i = 0; i < 30; i++) slow.step(1 / 30, w);
  assert.equal(fast.seed, slow.seed, 'frame rate does not change the number of emissions');
  for (let i = 0; i < 30; i++) reduced.step(1 / 30, w);
  assert.ok(reduced.particles.length < slow.particles.length);
  w.droneBeams = Array.from({ length: 16 }, (_, drone) => ({ ...contactBeam, drone }));
  for (let i = 0; i < 100; i++) {
    fast.step(0.1, w);
    assert.ok(fast.particles.length <= 160);
  }
  fast.clear();
  assert.equal(fast.particles.length + fast.laserTimers.size, 0);
  fast.step(0.001, w);
  assert.ok(fast.particles.length > 0, 'reset allows immediate emission');
});

test('victory surrounds each jelly with matching magic that expires without moving bodies', () => {
  const effects = new System(),
    party = [
      { x: 2, y: 1, z: 3, slot: 0 },
      { x: 5, y: 2, z: 7, slot: 3 },
    ],
    before = structuredClone(party);
  effects.burst({ type: 'victory' }, party);
  assert.equal(effects.particles.length, 28);
  assert.equal(effects.rings.length, 2);
  assert.equal(effects.runes.length, 6);
  assert.deepEqual(
    effects.rings.map((r) => r.center),
    [
      [2, 1.06, 3],
      [5, 2.06, 7],
    ],
  );
  assert.deepEqual(
    effects.runes.map((r) => r.glyph),
    [0, 0, 0, 3, 3, 3],
  );
  assert.ok(effects.particles.every((p) => p.kind === 'magic' && p.velocity[1] > 0));
  for (let i = 0; i < 16; i++) effects.step(0.1, world);
  assert.equal(effects.particles.length + effects.rings.length + effects.runes.length, 0);
  assert.deepEqual(party, before);
});

test('victory respects reduced motion', () => {
  const effects = new System({ reducedMotion: true });
  effects.burst({ type: 'victory' }, [{ x: 2, z: 3, slot: 0 }]);
  assert.equal(effects.particles.length + effects.rings.length + effects.runes.length, 0);
});

test('spike death splits the jelly into chunks and splash droplets that bounce on the floor', () => {
  const effects = new System();
  effects.burst(death, players, soft);
  assert.equal(effects.particles.length, 10);
  assert.ok(effects.particles.every((p) => p.position[0] >= 2 && p.position[0] <= 2.2));
  // The 27 lattice cells are all used, as single cells or glued blocks of two or four.
  assert.equal(
    effects.chunks.reduce(
      (sum, c) => sum + c.half.reduce((v, h) => v * Math.round(h / 0.11), 1),
      0,
    ),
    27,
  );
  assert.ok(effects.chunks.length >= 7 && effects.chunks.length <= 27);
  const p = effects.particles[0];
  p.position = [2, 0.05, 3];
  p.velocity = [1, -2, 0];
  effects.step(0.02, world);
  assert.ok(p.position[0] > 2 && p.velocity[1] > 0, 'droplet should bounce on the floor');
  for (let i = 0; i < 70; i++) effects.step(0.01, world);
  assert.equal(effects.particles.length, 0);
  assert.ok(effects.chunks.length > 0, 'chunks outlast the droplets');
  for (let i = 0; i < 360; i++) effects.step(0.01, world);
  assert.ok(effects.chunks.length > 0, 'chunks linger for a few seconds');
  for (let i = 0; i < 300; i++) effects.step(0.01, world);
  assert.equal(effects.chunks.length, 0);
});

test('a jelly drops its own skull and two bones from the living pose, even after it respawns', () => {
  const effects = new System(),
    lattice = new SoftBody.System(),
    player = { x: 2, y: 1, z: 3, slot: 0, state: 'dead' },
    party = [player],
    floor = { heightAt: () => 1 },
    body = lattice.get(player);
  body.core = [2.12, 1.52, 3.08];
  const before = body.snapshot();
  effects.burst(death, party, lattice, Math.PI / 4);
  assert.deepEqual(body.snapshot(), before, 'the death effect leaves the lattice alone');
  assert.deepEqual(
    effects.jellyRemains.map((p) => p.skull),
    [true, false, false],
  );
  assert.equal(effects.bones.length, 0);
  const [skull, ...bones] = effects.jellyRemains;
  assert.deepEqual(skull.position, body.core);
  assert.equal(skull.rotation[2], 1);
  for (const bone of bones) {
    assert.deepEqual(bone.position, [2.095, 1.315, 3.08]);
    assert.equal(bone.yaw, Math.PI / 2);
  }
  assert.ok(bones[0].roll < 0 && bones[1].roll > 0, 'the bones begin crossed');
  assert.ok(skull.velocity[1] > 2 && skull.velocity[1] < 3);
  let bounced = false;
  for (let i = 0; i < 115; i++) {
    effects.step(0.01, floor, [], party);
    const bottom = lowestSkullVertex(skull);
    assert.ok(bottom >= 1 - 1e-8, 'every turned vertex stays above the floor');
    bounced ||= Math.abs(bottom - 1) < 1e-8 && skull.velocity[1] > 0.5;
    if (i === 20)
      assert.ok(Math.hypot(skull.rotation[3], skull.rotation[5]) > 0.2, 'tumbles in flight');
  }
  assert.ok(bounced, 'the skull bounces on the floor');
  player.state = 'alive';
  lattice.reset();
  effects.burst({ type: 'respawn', player: 0 }, party, lattice);
  const rollingStart = [...skull.position],
    rollingPose = [...skull.rotation];
  for (let i = 0; i < 5; i++) effects.step(0.1, floor, [], party);
  assert.ok(
    Math.hypot(skull.position[0] - rollingStart[0], skull.position[2] - rollingStart[2]) > 0.05,
  );
  assert.ok(skull.rotation.some((v, k) => Math.abs(rollingPose[k] - v) > 0.2));
  assert.ok(skull.grounded && Math.abs(lowestSkullVertex(skull) - 1) < 1e-8);
  assert.ok(
    skull.omega[0] * skull.velocity[2] - skull.omega[2] * skull.velocity[0] > 0,
    'ground spin follows travel',
  );
  for (let i = 0; i < 15; i++) effects.step(0.1, floor, [], party);
  assert.equal(effects.jellyRemains.length, 3);
  assert.equal(effects.jellyRemains[0], skull);
  assert.deepEqual(skull.velocity, [0, 0, 0]);
  assert.deepEqual(skull.omega, [0, 0, 0]);
  assert.ok(effects.jellyRemains.every((p) => p.velocity[1] === 0));
  assert.ok(bones.every((p) => p.position[1] >= 1.025 && p.position[1] < 1.055));
  for (let i = 0; i < 4; i++) effects.step(0.1, floor, [], party);
  assert.equal(effects.jellyRemains.length, 0);
});

test('jelly remains stay visible with reduced motion and are capped and cleared as sets', () => {
  const effects = new System({ reducedMotion: true }),
    party = [{ x: 2, y: 0, z: 3, state: 'dead' }],
    lattice = new SoftBody.System();
  effects.burst(death, [{ ...party[0], kind: 'crate' }], lattice);
  effects.burst({ ...death, player: 1 }, party, lattice);
  assert.equal(effects.jellyRemains.length, 0);
  effects.burst(death, party, lattice);
  const first = [...effects.jellyRemains],
    startingPose = [...first[0].rotation];
  for (let i = 0; i < 8; i++) effects.step(0.1, world, [], party);
  assert.equal(effects.jellyRemains.length, 3, 'no new parts are emitted on dead-player updates');
  assert.ok(Math.abs(lowestSkullVertex(first[0])) < 1e-8);
  assert.ok(first.every((p) => p.velocity[0] === 0 && p.velocity[2] === 0 && p.velocity[1] === 0));
  assert.deepEqual(first[0].rotation, startingPose);
  assert.deepEqual(first[0].omega, [0, 0, 0]);
  assert.ok(first.slice(1).every((p) => p.yaw === Math.PI / 4 && p.rollSpeed === 0));
  for (let i = 0; i < 20; i++) effects.burst(death, party, lattice);
  assert.equal(effects.jellyRemains.length, 15);
  assert.equal(effects.jellyRemains.filter((p) => p.skull).length, 5);
  assert.ok(
    first.every((p) => !effects.jellyRemains.includes(p)),
    'oldest set is dropped first',
  );
  effects.clear();
  effects.step(0.1, world, [], party);
  assert.equal(effects.jellyRemains.length, 0);
});

test('skull ejection inherits bounded core momentum in all three axes', () => {
  function drop(coreVelocity) {
    const effects = new System();
    effects.dropJellyRemains({ core: [0, 2, 0], coreVelocity }, 0);
    return effects.jellyRemains[0].velocity;
  }
  const kick = drop([0, 0, 0]),
    moving = drop([1, 1, -2]),
    fast = drop([100, 100, -200]);
  for (const [k, gain] of [0.85, 0.75, -1.7].entries())
    assert.ok(Math.abs(moving[k] - kick[k] - gain) < 1e-8);
  assert.ok(Math.hypot(fast[0] - kick[0], fast[2] - kick[2]) < 2.61 && fast[1] < 5);
});

test('a rolling skull rebounds from a wall and falls off the edge of its support', () => {
  const effects = new System(),
    ledge = { x: 0, z: 0, half: 0.5, minY: -0.7, maxY: 0 },
    wall = { x: 1, z: 0, half: 0.5, minY: 0, maxY: 1 },
    room = { heightAt: () => null, collisionBoxes: () => [ledge, wall] };
  effects.dropJellyRemains({ core: [0, 0.17, 0] }, 0);
  const skull = effects.jellyRemains[0];
  skull.velocity = [2, 0, 0];
  let hit = false;
  for (let i = 0; i < 40; i++) {
    effects.stepJellyRemains(0.01, room);
    assert.ok(skull.position[0] + skull.bounds.max[0] <= 0.5 + 1e-8);
    hit ||= skull.velocity[0] < 0;
  }
  assert.ok(hit, 'hit the wall and reversed');
  skull.velocity[0] = -4;
  for (let i = 0; i < 10; i++) effects.stepJellyRemains(0.1, room);
  assert.ok(skull.position[0] < -0.7 && skull.position[1] < -0.5 && !skull.grounded);
});

test('jelly remains upload the living skull mesh, transformed rigidly, and fade with opaque coverage', () => {
  const effects = new System(),
    renderer = {
      device: {
        queue: {
          writeBuffer(_buffer, _offset, data) {
            this.data = data;
          },
        },
      },
    };
  effects.burst(death, players, soft);
  effects.particles.length = effects.chunks.length = 0;
  effects.stepJellyRemains(0.1, world);
  const view = [0, 0, 1],
    count = effectsMethods.effects.call(renderer, effects, view),
    opaque = renderer.device.queue.data;
  assert.equal(count, opaque.length / 12);
  assert.ok(count > 3000, 'upload includes a detailed skull and two bones');
  assert.equal(renderer.gelCount, 0);
  assert.equal(renderer.remainsCount, count);
  const skull = effects.jellyRemains[0],
    r = skull.rotation;
  for (let i = 0; i < livingSkull.length; i += 12) {
    for (const offset of [0, 3]) {
      for (let axis = 0; axis < 3; axis++) {
        const expected =
          (offset === 0 ? skull.position[axis] : 0) +
          r[axis * 3] * livingSkull[i + offset] +
          r[axis * 3 + 1] * livingSkull[i + offset + 1] +
          r[axis * 3 + 2] * livingSkull[i + offset + 2];
        assert.ok(Math.abs(opaque[i + offset + axis] - expected) < 1e-6);
      }
    }
    for (let k = 6; k <= 9; k++) assert.equal(opaque[i + k], Math.fround(livingSkull[i + k]));
  }
  for (let k = 0; k < opaque.length; k += 12) {
    if (k >= livingSkull.length) assert.equal(opaque[k + 6], Math.fround(0.88));
    assert.equal(opaque[k + 9], 1);
    assert.equal(opaque[k + 10], 1);
  }
  for (const part of effects.jellyRemains) part.age = part.life - JELLY_REMAINS_FADE / 2;
  assert.equal(effectsMethods.effects.call(renderer, effects, view), count);
  const fading = renderer.device.queue.data;
  for (let k = 0; k < fading.length; k += 12) assert.equal(fading[k + 10], 0.5);
});

test('simultaneous jelly and archer deaths fit in the effects upload', () => {
  const effects = new System(),
    initial = {
      size: 4e6,
      usage: 40,
      destroy() {
        this.destroyed = true;
      },
    },
    renderer = {
      effectBuffer: initial,
      device: {
        createBuffer: (descriptor) => descriptor,
        queue: {
          writeBuffer(buffer, offset, data) {
            assert.ok(data.byteLength + offset <= buffer.size);
          },
        },
      },
    };
  for (let i = 0; i < 16; i++) effects.burst(death, players, soft);
  for (let archer = 0; archer < 4; archer++)
    effects.burst({ type: 'archerDeath', archer, position: [2, 0, 3] }, players, soft);
  assert.equal(effects.particles.length, 160);
  assert.equal(effects.chunks.length, 72);
  assert.equal(effects.bones.length, 56);
  assert.equal(effects.jellyRemains.length, 15);
  const view = [0, 0, 1],
    count = effectsMethods.effects.call(renderer, effects, view),
    grown = renderer.effectBuffer;
  assert.ok(count * 48 > initial.size);
  assert.equal(grown.usage, initial.usage);
  assert.ok(initial.destroyed);
  assert.equal(effectsMethods.effects.call(renderer, effects, view), count);
  assert.equal(renderer.effectBuffer, grown);
  // Only particles and gel get drawn in the blended pass; the skull prefix already wrote depth.
  const draws = [],
    pass = {
      setBindGroup() {},
      setVertexBuffer() {},
      setPipeline(p) {
        this.pipeline = p;
      },
      draw(...args) {
        draws.push([this.pipeline, ...args]);
      },
    };
  Object.assign(renderer, {
    skinGroups: [],
    dustData: [],
    effectPipeline: 'particles',
    chunkTintPipeline: 'tint',
    chunkGlowPipeline: 'glow',
  });
  effectsMethods.drawEffects.call(renderer, pass, { assembly: true }, count);
  const { remainsCount, gelCount } = renderer;
  assert.deepEqual(draws, [
    ['particles', count - remainsCount - gelCount, 1, remainsCount],
    ['tint', gelCount, 1, count - gelCount],
    ['glow', gelCount, 1, count - gelCount],
  ]);
  effects.clear();
  assert.equal(effectsMethods.effects.call(renderer, effects, view), 0);
  assert.equal(renderer.remainsCount, 0);
});

test('jelly chunks land, settle flat on a face and are stopped by walls', () => {
  const effects = new System(),
    walled = {
      heightAt: () => 0,
      collisionBoxes: () => [{ kind: 'wall', x: 3, z: 3, half: 0.5, minY: 0, maxY: 1 }],
    };
  effects.burst(death, players, soft);
  for (const c of effects.chunks) {
    c.position = [2, 0.6, 3];
    c.velocity = [3, 0, 0];
    c.life = 10;
  }
  for (let i = 0; i < 150; i++) effects.step(0.01, walled);
  for (const c of effects.chunks) {
    const r = c.rotation,
      reach = Math.abs(r[0]) * c.half[0] + Math.abs(r[1]) * c.half[1] + Math.abs(r[2]) * c.half[2];
    assert.ok(c.position[0] + reach <= 2.5 + 1e-6, 'chunk must not pass into the wall');
    const bottom =
      Math.abs(r[3]) * c.half[0] + Math.abs(r[4]) * c.half[1] + Math.abs(r[5]) * c.half[2];
    assert.ok(Math.abs(c.position[1] - bottom) < 0.01, 'chunk rests on the floor');
    assert.ok(Math.max(...[3, 4, 5].map((k) => Math.abs(r[k]))) > 0.99, 'chunk lies on a face');
  }
});

test('a living jelly shoves chunks out of its way without being touched itself', () => {
  const effects = new System(),
    body = { core: [1, 0.42, 3], r: [1, 0, 0, 0, 1, 0, 0, 0, 1], half: 0.315, rounding: 0.045 },
    alive = [{ state: 'alive' }],
    lattice = { get: (p) => (p === alive[0] ? body : soft.get()) };
  effects.burst(death, players, lattice);
  const chunk = effects.chunks[0];
  effects.chunks = [chunk];
  chunk.position = [1.7, 0.2, 3];
  chunk.velocity = [0, 0, 0];
  chunk.omega = [0, 0, 0];
  chunk.rotation = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  chunk.half = [0.11, 0.11, 0.11];
  const before = structuredClone(body);
  effects.step(0.01, world, [], alive);
  // The jelly slides towards the chunk at 3 units per second.
  for (let i = 0; i < 20; i++) {
    body.core[0] += 0.03;
    effects.step(0.01, world, [], alive);
    assert.ok(chunk.position[0] - body.core[0] >= 0.36 + 0.099 - 1e-6, 'chunk stays outside');
  }
  assert.ok(chunk.velocity[0] > 2, 'chunk is carried along');
  assert.deepEqual(body.r, before.r);
  assert.equal(body.half, before.half);
});

test('void death breaks the fallen lattice into scraps without snapping them up onto the level', () => {
  const effects = new System(),
    fallen = [{ respawnTimer: 0.55 }],
    lattice = {
      get: () => ({
        positions: [
          [2, -4, 3],
          [2.2, -3.5, 3.1],
        ],
      }),
    };
  effects.burst({ type: 'death', player: 0 }, fallen, lattice);
  assert.equal(effects.particles.length, 10);
  assert.ok(effects.particles.every((p) => p.position[1] < -3));
  assert.ok(effects.chunks.every((c) => c.position[1] < -3));
  for (const p of effects.particles) p.velocity[1] = -1;
  for (const c of effects.chunks) c.velocity[1] = -1;
  effects.step(0.05, world);
  assert.ok(
    [...effects.particles, ...effects.chunks, ...effects.jellyRemains].every(
      (p) => p.position[1] < -3,
    ),
    'underground pieces must not bounce to the floor above',
  );
  for (let n = 0; n < 11; n++) effects.step(0.05, world);
  assert.equal(effects.particles.length, 0);
});
test('teleport emits both endpoints at their own floor height and has a bounded lifetime', () => {
  const effects = new System();
  effects.burst(portal, players, soft);
  assert.deepEqual(
    effects.rings.map((r) => r.center),
    [portal.source, portal.destination],
  );
  // 14 sparks per endpoint, 14 collapsing at the entrance and a 26-spark wisp to the exit.
  assert.equal(effects.particles.length, 68);
  for (let i = 0; i < 8; i++) effects.step(0.1, world);
  assert.equal(effects.rings.length + effects.particles.length, 0);
});

test('crate teleport uses the same travelling portal wisp without starting a jelly warp', () => {
  const effects = new System(),
    event = { ...portal, player: 1, crate: true };
  effects.burst(event, players, soft);
  assert.equal(effects.warpScale(1), 1);
  assert.equal(effects.particles.filter((p) => p.kind === 'wisp').length, 26);
  assert.equal(effects.particles.length, 68);
  assert.deepEqual(
    effects.rings.map((ring) => ring.center),
    [portal.source, portal.destination],
  );
  assert.ok(
    effects.particles.some(
      (particle) => particle.kind === 'wisp' && String(particle.color) === '1,0.97,0.9',
    ),
  );
});

test('teleport particles and rings match every portal colour', () => {
  for (const color of Levels.portalColors) {
    const effects = new System();
    effects.burst({ ...portal, color: color.id }, players, soft);
    assert.ok(effects.rings.length && effects.particles.length);
    for (const p of effects.rings) assert.deepEqual(p.color, color.glow);
    assert.ok(
      effects.particles.filter(
        (p) => p.color === color.glow || String(p.color) === String(color.glow),
      ).length >= 28,
      'endpoint sparks and most of the wisp take the portal colour',
    );
  }
});
test('effects stay bounded during bursts and respect reduced motion', () => {
  const effects = new System();
  for (let i = 0; i < 30; i++) effects.burst(portal, players, soft);
  assert.equal(effects.particles.length, 160);
  assert.equal(effects.rings.length, 8);
  effects.clear();
  assert.equal(effects.rings.length + effects.particles.length, 0);
  const reduced = new System({ reducedMotion: true });
  reduced.burst(portal, players, soft);
  assert.equal(reduced.particles.length, 0);
  reduced.burst(death, players, soft);
  assert.equal(reduced.particles.length, 6);
  assert.equal(reduced.chunks.length, 0);
  for (let i = 0; i < 4; i++) reduced.step(0.1, world);
  assert.equal(reduced.rings.length + reduced.particles.length, 0);
});

const goals = [
  { x: 2, z: 2 },
  { x: 4, y: 1, z: 2 },
  { x: 6, z: 2 },
];
const goalWorld = new World(new Set(['2,2', '4,2', '6,2']), [], []);
const finishPlayers = () => goals.map((g) => ({ ...g, y: g.y || 0, state: 'alive' }));

test('fifth yellow finish emits a distinct rune and yellow jelly death particles have a valid tint', () => {
  const effects = new System(),
    goal = { x: 2, z: 2, slot: 4 },
    player = { x: 2, z: 2, y: 0, slot: 4, state: 'alive' };
  effects.step(0.01, goalWorld, [goal], [player]);
  assert.equal(effects.runes[0].glyph, 4);
  assert.deepEqual(effects.runes[0].color, [1, 0.65, 0.025]);
  effects.burst({ type: 'death', reason: 'spikes', player: 0 }, [player], soft);
  assert.ok(effects.particles.length > 0);
  assert.ok(
    effects.particles.every((p) => Array.isArray(p.color) && p.color.every(Number.isFinite)),
  );
});

test('matching finishes emit their own coloured glyphs at floor height and keep rising', () => {
  const effects = new System(),
    party = finishPlayers();
  effects.step(0.01, goalWorld, goals, party);
  assert.deepEqual(
    effects.runes.map((p) => p.glyph),
    [0, 1, 2],
  );
  assert.deepEqual(
    effects.runes.map((p) => p.position[1]),
    [0.07, 1.07, 0.07],
  );
  assert.equal(new Set(effects.runes.map((p) => p.color.join(','))).size, 3);
  const first = effects.runes[0],
    start = first.position[1];
  for (let i = 0; i < 10; i++) effects.step(0.1, goalWorld, goals, party);
  assert.ok(first.position[1] > start + 0.7);
  assert.ok(effects.runes.length > 3, 'standing on a finish sustains the stream');
});

test('finish particles require the matching living jelly on the correct floor', () => {
  const effects = new System(),
    party = finishPlayers();
  [party[0], party[2]] = [party[2], party[0]];
  party[1].y = 0;
  effects.step(0.1, goalWorld, goals, party);
  assert.equal(effects.runes.length, 0);
  const invalid = finishPlayers();
  invalid[0].state = 'dead';
  invalid[1].kind = 'crate';
  invalid[2].y = 1;
  effects.step(0.1, goalWorld, goals, invalid);
  assert.equal(effects.runes.length, 0);
});

test('leaving stops emission, existing glyphs expire, and reset allows immediate re-entry', () => {
  const effects = new System(),
    party = finishPlayers();
  effects.step(0.1, goalWorld, goals, party);
  const first = effects.runes[0];
  party.forEach((p) => (p.z += 2));
  effects.step(0.1, goalWorld, goals, party);
  assert.equal(effects.runes.length, 3);
  assert.ok(first.age > 0);
  for (let i = 0; i < 25; i++) effects.step(0.1, goalWorld, goals, party);
  assert.equal(effects.runes.length, 0);
  party[0].z -= 2;
  effects.step(0.01, goalWorld, goals, party);
  assert.equal(effects.runes.length, 1);
  effects.clear();
  assert.equal(effects.runes.length, 0);
  effects.step(0.01, goalWorld, goals, party);
  assert.equal(effects.runes.length, 1);
});

test('three persistent rune streams stay bounded and respect reduced motion', () => {
  const effects = new System(),
    party = finishPlayers();
  for (let i = 0; i < 600; i++) {
    effects.step(0.1, goalWorld, goals, party);
    assert.ok(effects.runes.length <= 32);
  }
  assert.ok(
    effects.runes.some((p) => p.age < 0.3),
    'stream keeps spawning during an extended victory',
  );
  const reduced = new System({ reducedMotion: true });
  for (let i = 0; i < 30; i++) reduced.step(0.1, goalWorld, goals, party);
  assert.equal(reduced.runes.length, 0);
});

test('shield splinters fall and expire, while skeleton bones persist and gather on the five-second gameplay clock', () => {
  const effects = new System();
  effects.burst({ type: 'shieldBreak', position: [2, 0.5, 3] }, players, soft);
  assert.ok(effects.particles.every((p) => p.kind === 'wood'));
  for (let i = 0; i < 12; i++) effects.step(0.1, world);
  assert.equal(effects.particles.length, 0);
  const skeletonWorld = {
    heightAt: () => 0,
    archers: [{ x: 2, z: 3, state: 'dead', respawnTimer: 5, dz: 1 }],
  };
  effects.burst(
    { type: 'archerDeath', archer: 0, position: [2, 0, 3], direction: { x: 0, z: 1 } },
    players,
    soft,
  );
  assert.ok(effects.bones.some((p) => p.skull));
  for (let i = 0; i < 25; i++) effects.step(0.1, skeletonWorld);
  const head = effects.bones.find((p) => p.skull);
  assert.ok(head.position[1] < 0.2);
  skeletonWorld.archers[0].respawnTimer = 0.35;
  effects.step(0.01, skeletonWorld);
  const midDistance = Math.hypot(...head.position.map((v, k) => v - head.home[k]));
  skeletonWorld.archers[0].respawnTimer = 0.01;
  effects.step(0.01, skeletonWorld);
  assert.ok(Math.hypot(...head.position.map((v, k) => v - head.home[k])) < midDistance * 0.02);
  skeletonWorld.archers[0].state = 'alive';
  effects.step(0.01, skeletonWorld);
  assert.equal(effects.bones.length, 0);
  skeletonWorld.archers[0].state = 'dead';
  skeletonWorld.archers[0].respawnTimer = 2;
  effects.step(0.01, skeletonWorld);
  assert.ok(effects.bones.length > 0, 'undo to a dead skeleton reconstructs its bone fragments');
  effects.clear();
  assert.equal(effects.bones.length, 0);
});

test('portal hops and respawns hide the jelly, then grow it back with a slight overshoot', () => {
  const effects = new System();
  assert.equal(effects.warpScale(0), 1);
  effects.burst({ ...portal, player: 0 }, players, soft);
  assert.equal(effects.warpScale(0), 0, 'hidden while the wisp travels');
  for (let i = 0; i < 5; i++) effects.step(0.1, world); // steps are capped at 0.1 s
  const growing = effects.warpScale(0);
  assert.ok(growing > 0.5 && growing < 1.2);
  for (let i = 0; i < 5; i++) effects.step(0.1, world);
  assert.equal(effects.warpScale(0), 1);
  effects.burst({ type: 'respawn', player: 0 }, players, soft);
  assert.equal(effects.warpScale(0), 0);
  effects.step(0.1, world);
  assert.ok(effects.warpScale(0) > 0);
  effects.clear();
  assert.equal(effects.warpScale(0), 1);
});

test('landing dust, scuffing dust and sweat drops, all left out with reduced motion', () => {
  const effects = new System(),
    reduced = new System({ reducedMotion: true });
  const land = { type: 'dust', center: [4, 0, 4], half: 0.47, strength: 1 },
    scuff = { type: 'scuff', center: [4, 0, 4], half: 0.47, direction: [1, 0], strength: 1 };
  for (const system of [effects, reduced]) {
    system.burst(land, players, soft);
    for (let n = 0; n < 6; n++) system.burst(scuff, players, soft);
  }
  const dust = effects.particles.filter((p) => p.kind === 'dust');
  assert.ok(dust.length >= 16 + 6, 'a cloud on landing and puffs while sliding');
  // Scuffs come from the sides of the base, not ahead of the moving crate.
  assert.ok(dust.slice(-6).every((p) => p.position[0] < 4 + 0.47 * 0.5));
  assert.equal(reduced.particles.length, 0);
});

test('a sweat drop runs down a jelly face that faces the camera', () => {
  const jelly = { state: 'alive' },
    body = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], core: [2, 0.42, 3] },
    lattice = { get: () => body },
    effects = new System();
  // The camera is off towards +x: the drop goes on the +x face.
  for (let n = 0; n < 8; n++)
    effects.burst({ type: 'sweat', player: 0, toCamera: [1, 0] }, [jelly], lattice);
  effects.step(0.05, world, [], [jelly]);
  const drops = effects.particles.filter((p) => p.kind === 'sweat');
  assert.equal(drops.length, 8);
  assert.ok(
    drops.every((p) => Math.abs(p.position[0] - 2.39) < 1e-9),
    'on the +x face',
  );
  const first = drops.map((p) => p.position[1]);
  effects.step(0.3, world, [], [jelly]);
  assert.ok(
    drops.every((p, i) => p.position[1] < first[i]),
    'they run down',
  );
  // With the jelly gone the drops go too.
  jelly.state = 'dead';
  effects.step(0.01, world, [], [jelly]);
  assert.ok(!effects.particles.some((p) => p.kind === 'sweat'));
  const reduced = new System({ reducedMotion: true });
  reduced.burst({ type: 'sweat', player: 0, toCamera: [1, 0] }, [jelly], lattice);
  assert.equal(reduced.particles.length, 0);
  // Rolled a quarter turn about z (rest +y now points to world -x), the drops still sit on
  // the face towards the camera and run down in the world, not along the rest y axis.
  const rolled = { state: 'alive' },
    tipped = { r: [0, -1, 0, 1, 0, 0, 0, 0, 1], core: [2, 0.42, 3] },
    sideways = new System();
  for (let n = 0; n < 8; n++)
    sideways.burst({ type: 'sweat', player: 0, toCamera: [1, 0] }, [rolled], { get: () => tipped });
  sideways.step(0.05, world, [], [rolled]);
  const runs = sideways.particles.filter((p) => p.kind === 'sweat');
  assert.equal(runs.length, 8);
  assert.ok(runs.every((p) => Math.abs(p.position[0] - 2.39) < 1e-9));
  const start = runs.map((p) => [...p.position]);
  sideways.step(0.3, world, [], [rolled]);
  assert.ok(runs.every((p, i) => p.position[1] < start[i][1] - 0.01));
  assert.ok(runs.every((p, i) => Math.abs(p.position[0] - start[i][0]) < 1e-9));
});

test('energy blocks, spectral bridges and moving bound lifts shed runes, without step rings', () => {
  const map = Levels.blank();
  for (let x = 0; x < 6; x++) map.blocks.push({ x, y: 0, z: 0 });
  map.blocks.push({ x: 1, y: 1, z: 0, color: 3 });
  map.plates = [{ x: 0, y: 0, z: 0, id: 'p', color: 'blue' }];
  map.bridges = [{ x: 3, y: 0, z: 1, plate: 'p', color: 1 }];
  map.blocks.push({ x: 3, y: 0, z: 2 });
  const { world } = Levels.instantiate(Levels.read(map), Physics, SoftBody);
  world.bridges.forEach((b) => (b.progress = 1));
  const fx = new System();
  const glyphs = new Set();
  for (let t = 0; t < 20; t += 0.05) {
    // Mechanism runes follow the simulation's feature clock, which ticks advance.
    world.featureTime = t + 0.05;
    fx.step(0.05, world, [], []);
    for (const r of fx.runes) glyphs.add(r.glyph);
  }
  assert.ok(glyphs.has(3) && glyphs.has(1), [...glyphs].join(','));
  const jelly = { x: 3, y: 0, z: 1, slot: 0, state: 'alive' };
  fx.step(0.01, world, [], [jelly]);
  assert.equal(fx.rings.length, 0, 'stepping onto a spectral bridge sends out no ring');
  const calm = new System({ reducedMotion: true });
  for (let t = 0; t < 2; t += 0.05) calm.step(0.05, world, [], [jelly]);
  assert.equal(calm.runes.length, 0, 'reduced motion keeps the mechanisms still');
});
