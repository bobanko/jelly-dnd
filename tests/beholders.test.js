import { test } from 'node:test';
import assert from 'node:assert/strict';
import Levels from '../src/world/levels.js';
import * as Physics from '../src/world/physics.js';
import * as Soft from '../src/world/soft-body.js';
import { Model } from '../src/editor/editor-model.js';
import { boxes, pick } from '../src/editor/editor-space.js';
import { System as Effects } from '../src/game/game-effects.js';
import { beholderGeometry } from '../src/renderer/geometry/mobs.js';
import { hashState } from '../src/net/state-hash.js';
import demo from '../levels/beholder-guardians.json' with { type: 'json' };
import { beholderBob, BEHOLDER_SIGHT_FADE, groupBeamColor } from '../src/world/beholders.js';
import { effectsMethods } from '../src/renderer/effects.js';
import { syncBeholderGlyphs } from '../src/game/beholder-glyphs.js';

function scene(dx = 1, dz = 0) {
  const map = Levels.blank();
  map.size = 9;
  for (let x = -8; x < 9; x++) for (let z = -8; z < 9; z++) map.blocks.push({ x, y: 0, z });
  map.beholders = [{ x: 0, y: 0, z: 0, id: 'watcher', color: 'red', dx, dz }];
  const r = Levels.instantiate(Levels.read(map), Physics, Soft);
  // Rigid body bounds make these geometry tests independent of jelly deformation.
  r.world.soft = null;
  return r;
}

test('all four gaze directions detect living players, respect height and ignore players behind the eye', () => {
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const { world } = scene(dx, dz),
      b = world.beholders[0];
    const p = { x: dx * 3, y: 0, z: dz * 3, state: 'alive', slot: 2 };
    assert.equal(world.active(0, [p]), true);
    assert.equal(world.beholderSight(b, [p]).detected, true);
    assert.equal(world.active(0, [{ ...p, x: -p.x, z: -p.z }]), false);
    for (const y of [-1, 1]) assert.equal(world.active(0, [{ ...p, y }]), false);
    for (const state of ['dead', 'falling'])
      assert.equal(world.active(0, [{ ...p, state }]), false);
    assert.equal(world.active(0, [{ ...p, kind: 'crate' }]), false);
    // The negative half of the editor grid is playable too.
    assert.ok(Math.abs(world.beholderSight(b, []).to[dx ? 0 : 2]) > 7);
  }
});

test('an unobstructed gaze ends a few empty cells past the last cell of its row', () => {
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const { world } = scene(dx, dz),
      sight = world.beholderSight(world.beholders[0], []);
    // The floor spans -8..8, so its far face is 8.5 cells from the eye.
    assert.equal(sight.to[dx ? 0 : 2], (dx || dz) * (8.5 + BEHOLDER_SIGHT_FADE));
    assert.equal(sight.reach, 8.5 + BEHOLDER_SIGHT_FADE - 0.44);
  }
  // A short row ends the gaze early even when other rows reach further.
  const { world } = scene(1, 0);
  world.blocks = world.blocks.filter((p) => p.z !== 0 || p.x <= 2);
  world.floor = new Set();
  assert.equal(world.beholderSight(world.beholders[0], []).to[0], 2.5 + BEHOLDER_SIGHT_FADE);
});

test('stone, legacy walls, coloured glass and crates block sight; grates and ceilings above the eye do not', () => {
  for (const kind of ['block', 'glass', 'wall', 'crate', 'grate', 'ceiling']) {
    const { world } = scene(),
      b = world.beholders[0],
      p = { x: 5, y: 0, z: 0, state: 'alive' },
      bodies = [p];
    if (kind === 'block' || kind === 'glass' || kind === 'ceiling')
      world.blocks.push({
        x: 2,
        y: kind === 'ceiling' ? 3 : 1,
        z: 0,
        ...(kind === 'glass' ? { color: 2 } : {}),
      });
    if (kind === 'wall') world.obstacles.push({ x: 2, z: 0, half: 0.5, minY: 0, height: 2 });
    if (kind === 'crate') bodies.push({ kind: 'crate', x: 2, y: 0, z: 0, state: 'alive' });
    if (kind === 'grate') world.grates.push({ x: 2, y: 1, z: 0, axis: 'z' });
    world._blockBoxes = world._collisionCache = null;
    const sight = world.beholderSight(b, bodies);
    assert.equal(sight.detected, kind === 'grate' || kind === 'ceiling', kind);
    assert.ok(sight.to[0] < (sight.detected ? 5 : 3), kind);
  }
});

test('beholders and buttons share groups and drive bridges and spikes by group or ID without phantom buttons', () => {
  const { world } = scene();
  world.plates = [
    { x: 7, y: 0, z: 7, id: 'button', color: 'red' },
    { x: 6, z: 7, id: 'blue', color: 'blue' },
  ];
  world.bridges = [{ plate: 0 }, { plate: 2 }, { plate: 1 }];
  world.spikes = ['watcher', 'red', 'button', 'blue'].map((plate) => ({ plate }));
  const p = { x: 3, y: 0, z: 0, state: 'alive' };
  world.beforeFeatures([p], null, 0.3);
  assert.deepEqual([...world.held], [0, 1]);
  assert.deepEqual(
    world.spikes.map((s) => s.target),
    [1, 1, 1, 0],
  );
  assert.equal(world.beholderBeams[0].detected, true);
  world.beforeFeatures([{ ...p, z: 2 }], null, 0.3);
  assert.equal(world.held.size, 0);
  assert.ok(world.spikes.every((s) => s.target === 0));
  world.refresh([{ ...p, x: 7, z: 7, kind: 'crate' }]);
  assert.equal(world.active(2, world.bodies), true, 'a button can also hold the guardian group');
  const map = Levels.read(demo),
    r = Levels.instantiate(map, Physics, Soft);
  assert.deepEqual(Levels.issues(map), []);
  assert.equal(r.plates.length, 0);
  assert.ok(r.bridges.every((b) => b.plate === 0));
});

test('alerts stream while visible, change once to fading questions on loss and rearm on return', () => {
  const { world } = scene(),
    fx = new Effects(),
    p = { x: 3, z: 0, y: 0, state: 'alive' };
  const step = (bodies, dt = 0.01) => {
    world.beholderBeams = world.traceBeholders(bodies);
    fx.step(dt, world);
  };
  step([p]);
  assert.equal(fx.particles.filter((p) => p.kind === 'alert').length, 3);
  step([p]);
  assert.equal(fx.particles.length, 3);
  for (let i = 0; i < 20; i++) step([p], 0.1);
  assert.ok(
    fx.particles.filter((p) => p.kind === 'alert').length >= 4,
    'emission continues after the first burst expires',
  );
  assert.ok(fx.particles.length < 10, 'long observations keep a bounded stream');
  assert.ok(fx.particles.some((p) => p.age < 0.2));
  step([]);
  assert.equal(fx.particles.filter((p) => p.kind === 'alert').length, 0);
  assert.equal(fx.particles.filter((p) => p.kind === 'question').length, 3);
  const questions = fx.particles.slice();
  step([], 0.1);
  assert.deepEqual(fx.particles, questions, 'loss does not emit questions every frame');
  assert.ok(fx.particles.every((p) => p.age > 0));
  step([p]);
  assert.equal(fx.particles.filter((p) => p.kind === 'question').length, 0);
  assert.equal(fx.particles.filter((p) => p.kind === 'alert').length, 3);
  step([]);
  for (let i = 0; i < 20; i++) step([], 0.1);
  assert.equal(fx.particles.length, 0);
  fx.clear();
  assert.deepEqual(fx.beholderActive, []);
  assert.deepEqual(fx.beholderTimers, []);
  const reduced = new Effects({ reducedMotion: true });
  world.beholderBeams = world.traceBeholders([p]);
  reduced.step(0.01, world);
  assert.equal(reduced.particles.length, 1);
  for (let i = 0; i < 30; i++) reduced.step(0.1, world);
  assert.ok(reduced.particles.length >= 1 && reduced.particles.length <= 2);
  world.beholderBeams = world.traceBeholders([]);
  reduced.step(0.01, world);
  assert.equal(reduced.particles.length, 1);
  assert.equal(reduced.particles[0].kind, 'question');
});

test('each guardian owns its punctuation; marks are font glyphs that drift apart and fade out', () => {
  const { world } = scene(),
    fx = new Effects();
  world.beholders.push({ ...world.beholders[0], z: 4, id: 'second' });
  const p = { x: 3, z: 0, y: 0, state: 'alive' },
    q = { ...p, z: 4 };
  world.beholderBeams = world.traceBeholders([p, q]);
  fx.step(0.01, world);
  world.beholderBeams = world.traceBeholders([q]);
  fx.step(0.01, world);
  assert.ok(fx.particles.filter((p) => p.beholder === 0).every((p) => p.kind === 'question'));
  assert.ok(fx.particles.filter((p) => p.beholder === 1).every((p) => p.kind === 'alert'));
  let data;
  const renderer = {
    device: {
      queue: {
        writeBuffer(buffer, offset, mesh) {
          data = mesh;
        },
      },
    },
  };
  // The GPU no longer draws punctuation strokes; the marks are DOM glyphs instead.
  const marksOnly = { particles: fx.particles.filter((p) => p.beholder !== undefined), rings: [] };
  assert.equal(effectsMethods.effects.call(renderer, marksOnly, [0, 0, 1]), 0);
  const nodes = [],
    layer = { append: (node) => nodes.push(node) };
  globalThis.document = {
    createElement: () => ({
      style: { setProperty() {} },
      setAttribute() {},
      remove() {
        nodes.splice(nodes.indexOf(this), 1);
      },
    }),
  };
  try {
    const project = (x, y, z) => ({ x: x * 10, y: -y * 10, visible: true, scale: 100 });
    let glyphs = syncBeholderGlyphs(layer, fx.particles, project);
    assert.equal(nodes.length, fx.particles.length);
    assert.deepEqual(
      [...new Set(nodes.map((n) => n.textContent))].sort(),
      ['!', '?'],
      'alerts and questions are single font characters',
    );
    assert.equal(new Set(nodes.map((n) => n.style.left)).size, nodes.length, 'marks fan out');
    const question = fx.particles.find((p) => p.kind === 'question'),
      node = glyphs.get(question);
    question.age = question.life * 0.3;
    syncBeholderGlyphs(layer, fx.particles, project, glyphs);
    const bright = Number(node.style.opacity);
    question.age = question.life * 0.95;
    syncBeholderGlyphs(layer, fx.particles, project, glyphs);
    assert.ok(Number(node.style.opacity) < bright * 0.2, 'question opacity fades toward zero');
    glyphs = syncBeholderGlyphs(layer, [], project, glyphs);
    assert.equal(nodes.length, 0, 'finished marks leave no nodes behind');
  } finally {
    delete globalThis.document;
  }
  const gpu = { beamData: new Float32Array(24 * 12), device: renderer.device };
  effectsMethods.updateBeams.call(gpu, { world });
  assert.equal(gpu.beamData[7], 0);
  assert.equal(gpu.beamData[19], 1, 'density follows this guardian rather than another signal');
});

test('editor placement, direction, group, movement, picking, history and JSON round-trip preserve guardians', () => {
  const m = new Model(Levels.blank());
  m.change(() => m.paint('beholder', 3, 4, { voxel: true, y: 2 }));
  assert.equal(m.map.blocks.length, 0);
  assert.equal(m.map.tiles.length, 0);
  m.change((map) => Object.assign(map.beholders[0], { dx: -1, dz: 0, color: 'blue' }));
  m.move('beholders', 0, 5, 4, 3);
  assert.equal(m.map.blocks.length, 0);
  assert.equal(m.map.tiles.length, 0);
  const b = boxes(m.map).find((b) => b.key === 'beholders');
  assert.equal(pick({ origin: [5, 6, 4], direction: [0, -1, 0] }, [b], null).key, 'beholders');
  assert.deepEqual(Levels.read(JSON.stringify(m.map)), m.map);
  m.undo();
  assert.equal(m.map.beholders[0].x, 3);
  m.redo();
  assert.equal(m.map.beholders[0].x, 5);
  assert.deepEqual(
    [m.map.beholders[0].dx, m.map.beholders[0].dz, m.map.beholders[0].color],
    [-1, 0, 'blue'],
  );
  m.remove('beholders', 0);
  assert.equal(m.map.beholders.length, 0);
  m.undo();
  assert.equal(m.map.beholders.length, 1);
  for (const direction of [
    { dx: 0, dz: 0 },
    { dx: 1, dz: 1 },
    { dx: 0.5, dz: 0.5 },
  ]) {
    const bad = Levels.copy(m.map);
    Object.assign(bad.beholders[0], direction);
    assert.throws(() => Levels.read(bad));
  }
  const legacy = Levels.copy(m.map);
  delete legacy.beholders;
  assert.deepEqual(Levels.read(legacy).beholders, []);
});

test('airborne guardians need no floor, keep their height and trigger in midair', () => {
  const map = Levels.blank();
  map.blocks = [
    { x: 1, y: 0, z: 1 },
    { x: 2, y: 0, z: 1 },
  ];
  map.spawns[0] = { x: 1, y: 0, z: 1 };
  map.goals[0] = { x: 2, y: 0, z: 1 };
  const m = new Model(map);
  m.change(() => m.paint('beholder', 4, 3, { height: 2 }));
  assert.equal(m.map.blocks.length, 2);
  assert.equal(m.map.tiles.length, 0);
  assert.deepEqual(Levels.issues(m.map), []);
  m.move('beholders', 0, 4, 4, 3);
  assert.equal(m.map.blocks.length, 2);
  assert.deepEqual(Levels.issues(m.map), []);
  const r = Levels.instantiate(m.map, Physics, Soft),
    b = r.world.beholders[0];
  assert.equal(r.world.heightAt(b.x, b.z), null);
  const sight = r.world.beholderSight(b, [{ x: 4, y: 3, z: 6, state: 'alive' }], null);
  assert.equal(sight.detected, true);
  assert.equal(sight.from[1], r.world.beholderOrigin(b)[1]);
  // Old definitions without Y also move without manufacturing a support tile.
  m.change((map) => {
    delete map.beholders[0].y;
  });
  m.move('beholders', 0, 5, 4, 2);
  assert.equal(m.map.beholders[0].y, 2);
  assert.equal(m.map.blocks.length, 2);
  m.change((map) => map.blocks.push({ x: 5, y: 3, z: 4 }));
  assert.ok(Levels.issues(m.map).some((s) => s.includes('inside stone')));
});

test('hovering eases through both turning points and keeps sight, selection and snapshots aligned', () => {
  const b = { x: 0, z: 0 },
    period = 6.8,
    epsilon = 0.001;
  assert.equal(beholderBob(b, 0), 0);
  assert.equal(beholderBob(b, period / 2), 0.12);
  for (const turn of [0, period / 2, period]) {
    assert.ok(Math.abs(beholderBob(b, turn - epsilon) - beholderBob(b, turn)) < 1e-9);
    assert.ok(Math.abs(beholderBob(b, turn + epsilon) - beholderBob(b, turn)) < 1e-9);
  }
  const { world } = scene(),
    authored = Levels.copy(world.beholders[0]);
  for (let time = 0; time < period; time += 0.1) {
    const bob = beholderBob(b, time);
    assert.ok(bob >= -1e-12 && bob <= 0.12 + 1e-12);
    assert.ok(Math.abs(bob - beholderBob(b, time + period)) < 1e-12);
    world.featureTime = time;
    const guardian = world.beholders[0],
      sight = world.beholderSight(guardian, [{ x: 3, z: 0, y: 0, state: 'alive' }], null);
    assert.equal(sight.detected, true, 'a grounded jelly stays detectable through the full hover');
    assert.equal(sight.from[1], world.beholderOrigin(guardian)[1]);
  }
  const position = world.beholderOrigin(world.beholders[0]),
    snapshot = world.featureSnapshot();
  world.featureTime += 1;
  world.restoreFeatures(snapshot);
  assert.deepEqual(world.beholderOrigin(world.beholders[0]), position);
  assert.deepEqual(world.beholders[0], authored);
  const map = Levels.read(demo),
    runtime = Levels.instantiate(map, Physics, Soft);
  runtime.world.featureTime = 3.4;
  const bounds = boxes(map, { beholderOrigin: (p) => runtime.world.beholderOrigin(p) }),
    hit = bounds.find((box) => box.key === 'beholders'),
    origin = runtime.world.beholderOrigin(runtime.world.beholders[0]);
  assert.ok(hit.min[1] < origin[1] - 0.6 && hit.max[1] > origin[1] + 0.6);
  const mesh = beholderGeometry();
  for (let i = 9; i < mesh.length; i += 12)
    assert.notEqual(mesh[i], 4, 'eyes never use the jittering flame material');
});

test('simulation is deterministic and snapshot/reset clears derived sight without changing authored guardians', () => {
  const a = Levels.instantiate(Levels.read(demo), Physics, Soft),
    b = Levels.instantiate(Levels.read(demo), Physics, Soft),
    authored = Levels.copy(a.world.beholders);
  let detected = false;
  for (let i = 0; i < 160; i++) {
    const input = [
      { x: 0, z: 1 },
      { x: 0, z: 0 },
    ];
    a.world.step(a.bodies, input);
    b.world.step(b.bodies, input);
    assert.equal(hashState(a.world, a.bodies), hashState(b.world, b.bodies));
    detected ||= a.world.beholderBeams[0].detected;
  }
  assert.equal(detected, true);
  assert.equal(a.players[0].state, 'alive', 'gaze never damages the player');
  const snapshot = a.world.featureSnapshot();
  a.world.restoreFeatures(snapshot);
  assert.deepEqual(a.world.beholderBeams, []);
  a.world.resetFeatures();
  assert.deepEqual(a.world.beholders, authored);
  const mesh = beholderGeometry();
  assert.ok(mesh.length > 0 && mesh.length % 36 === 0);
  assert.ok(mesh.every(Number.isFinite));
});

test('the gaze takes the colour of the beholder trigger group', () => {
  for (const [group, color] of Object.entries(groupBeamColor)) {
    const { world } = scene();
    world.beholders[0].color = group;
    assert.equal(world.beholderSight(world.beholders[0], []).color, color);
  }
  assert.equal(groupBeamColor.red, 2);
});

test('a beholder sleeps while its sleep group is active: no gaze, no trigger, rising Zs', () => {
  const map = Levels.blank();
  map.size = 9;
  for (let x = -2; x < 9; x++) for (let z = -2; z < 4; z++) map.blocks.push({ x, y: 0, z });
  map.plates = [{ x: 0, y: 0, z: 2, id: 'snooze', color: 'red' }];
  map.beholders = [{ x: 0, y: 0, z: 0, id: 'watcher', color: 'green', dx: 1, dz: 0, sleep: 'red' }];
  const parsed = Levels.read(JSON.parse(JSON.stringify(map)));
  assert.equal(parsed.beholders[0].sleep, 'red');
  assert.deepEqual(
    Levels.issues(parsed).filter((m) => m.includes('sleep')),
    [],
  );
  const { world } = Levels.instantiate(parsed, Physics, Soft);
  world.soft = null;
  const seen = { x: 3, y: 0, z: 0, state: 'alive', slot: 0 },
    sleeper = { x: 0, y: 0, z: 2, state: 'alive', slot: 1 },
    green = world.triggerIndex('green');
  assert.equal(world.active(green, [seen]), true);
  assert.equal(world.active(green, [seen, sleeper]), false, 'asleep, it triggers nothing');
  const beams = world.traceBeholders([seen, sleeper]);
  assert.equal(beams[0].asleep, true);
  assert.equal(beams[0].detected, false);
  const fx = new Effects();
  world.beholderBeams = beams;
  fx.step(0.01, world);
  fx.step(1, world);
  const zs = fx.particles.filter((p) => p.beholder === 0);
  assert.ok(zs.length >= 1 && zs.every((p) => p.kind === 'snore' && p.group === 'red'));
  // Waking clears the Zs and the eye reacts again.
  world.beholderBeams = world.traceBeholders([seen]);
  fx.step(0.01, world);
  assert.ok(fx.particles.filter((p) => p.beholder === 0).every((p) => p.kind === 'alert'));
});

test('beholders that sleep on each other resolve without recursion', () => {
  const map = Levels.blank();
  map.size = 9;
  for (let x = -2; x < 9; x++) for (let z = -2; z < 6; z++) map.blocks.push({ x, y: 0, z });
  map.beholders = [
    { x: 0, y: 0, z: 0, id: 'a', color: 'green', dx: 1, dz: 0, sleep: 'blue' },
    { x: 0, y: 0, z: 4, id: 'b', color: 'blue', dx: 1, dz: 0, sleep: 'green' },
    // Sleeps on the group it feeds itself.
    { x: 0, y: 0, z: 2, id: 'c', color: 'red', dx: 1, dz: 0, sleep: 'red' },
  ];
  const { world } = Levels.instantiate(Levels.read(map), Physics, Soft);
  world.soft = null;
  const p = { x: 3, y: 0, z: 0, state: 'alive', slot: 0 },
    q = { x: 3, y: 0, z: 2, state: 'alive', slot: 1 };
  // A sees p, so green is on and B sleeps; B cannot then put A to sleep.
  assert.equal(world.active(world.triggerIndex('green'), [p, q]), true);
  assert.equal(world.beholderAsleep(world.beholders[1], [p, q]), true);
  assert.equal(world.beholderAsleep(world.beholders[0], [p, q]), false);
  assert.equal(world.active(world.triggerIndex('red'), [p, q]), true);
});
