import { test } from 'node:test';
import assert from 'node:assert/strict';
import Levels from '../src/world/levels.js';
import { World } from '../src/world/physics.js';
import * as Physics from '../src/world/physics.js';
import * as Soft from '../src/world/soft-body.js';
import { runeConditionMet, runeLabel } from '../src/world/runes.js';

// A flat 6×6 floor with two violet runes, their Σ = 7 sigil, a bridge they hold and a lone
// red rune that wants a 3.
function map(extra = {}) {
  const m = Levels.blank();
  m.size = 8;
  for (let x = 0; x < 6; x++) for (let z = 0; z < 6; z++) m.blocks.push({ x, y: 0, z });
  m.spawns[0] = { x: 0, z: 0 };
  m.spawns[1] = { x: 5, z: 0 };
  m.goals[0] = { x: 0, z: 5 };
  m.goals[1] = { x: 5, z: 5 };
  m.runes.push({ x: 1, z: 2, color: 'violet' }, { x: 3, z: 2, color: 'violet' });
  m.sigils.push({ x: 2, z: 2, color: 'violet', op: '=', value: 7 });
  m.runes.push({ x: 4, z: 4, color: 'red', op: '>', value: 3 });
  m.bridges.push({ x: 2, z: 4, plate: 'violet' });
  return Levels.read({ ...m, ...extra });
}
const jelly = (x, z, face) => ({ x, z, y: 0, face, state: 'alive' });

test('runes and sigils round-trip through the level format with defaults', () => {
  const m = map();
  assert.deepEqual(
    m.runes.map((r) => [r.id, r.color, r.op, r.value]),
    [
      ['rune-1', 'violet', undefined, undefined],
      ['rune-2', 'violet', undefined, undefined],
      ['rune-3', 'red', '>', 3],
    ],
  );
  assert.deepEqual(
    m.sigils.map((s) => [s.id, s.color, s.op, s.value]),
    [['sigil-1', 'violet', '=', 7]],
  );
  assert.deepEqual(Levels.issues(m), []);
  assert.throws(() => Levels.read({ ...m, sigils: [{ x: 1, z: 1, op: '≠', value: 2 }] }));
  assert.throws(() => Levels.read({ ...m, runes: [{ x: 1, z: 1, value: 0 }] }));
});

test('a rune group without a sigil or a number is reported', () => {
  const m = map({ sigils: [] });
  assert.ok(Levels.issues(m).some((s) => s.includes('sigil')));
  const lone = map({ runes: [{ x: 4, z: 4, color: 'red' }], sigils: [] });
  assert.ok(Levels.issues(lone).some((s) => s.includes('number')));
});

test('a rune group fires only when every rune holds a cube whose faces meet the sum', () => {
  const level = Levels.instantiate(map(), Physics, Soft),
    world = level.world ?? level,
    groups = world.runeGroups,
    violet = groups.find((g) => g.color === 'violet'),
    red = groups.find((g) => g.color === 'red'),
    index = world.triggerIndex('violet');
  assert.equal(world.triggerSources()[index], violet);
  assert.equal(world.triggerIndex('sigil-1'), index);
  assert.equal(world.triggerIndex('rune-2'), index);
  assert.equal(world.runeState(violet, []).state, 'idle');
  assert.deepEqual(world.runeState(violet, [jelly(1, 2, 3)]), {
    faces: [3, 0],
    sum: 3,
    state: 'partial',
  });
  assert.equal(world.runeState(violet, [jelly(1, 2, 3), jelly(3, 2, 5)]).state, 'partial');
  assert.equal(world.runeState(violet, [jelly(1, 2, 3), jelly(3, 2, 4)]).state, 'active');
  assert.ok(world.active(index, [jelly(1, 2, 3), jelly(3, 2, 4)]));
  // A dead jelly on a rune does not count.
  assert.ok(!world.active(index, [jelly(1, 2, 3), { ...jelly(3, 2, 4), state: 'dead' }]));
  // A tipped jelly (face 0) or a non-cube shape does not count; a crate has no face at all.
  assert.equal(world.runeState(violet, [jelly(1, 2, 3), jelly(3, 2, 0)]).state, 'partial');
  assert.equal(world.runeState(violet, [jelly(1, 2, 3), { x: 3, z: 2, y: 0 }]).state, 'partial');
  // The lone red rune wants more than three.
  assert.equal(world.runeState(red, [jelly(4, 4, 3)]).state, 'partial');
  assert.equal(world.runeState(red, [jelly(4, 4, 4)]).state, 'active');
});

test('a sigil without runes of its colour still forms a group, which never fires', () => {
  const m = map({ sigils: [...map().sigils, { x: 0, z: 3, color: 'blue', op: '<', value: 5 }] }),
    world = Levels.instantiate(m, Physics, Soft).world,
    groups = world.runeGroups,
    blue = groups.at(-1);
  // Groups with runes keep their order; the lone sigil's group comes after them.
  assert.deepEqual(
    groups.map((g) => g.color),
    ['violet', 'red', 'blue'],
  );
  assert.equal(blue.sigil.id, 'sigil-2');
  assert.deepEqual(blue.runes, []);
  // An empty sum (0) is below 5, yet a group with no runes is never complete.
  assert.equal(world.runeState(blue, []).state, 'idle');
  assert.ok(!world.active(world.triggerIndex('blue'), []));
  assert.ok(Levels.issues(m).some((s) => s.includes('no runes of its colour')));
});

test('rune conditions and labels', () => {
  assert.ok(runeConditionMet('=', 7, 7));
  assert.ok(!runeConditionMet('=', 7, 8));
  assert.ok(runeConditionMet('>', 7, 8));
  assert.ok(runeConditionMet('<', 7, 6));
  assert.ok(!runeConditionMet('<', null, 0));
  assert.equal(runeLabel('=', 5, true), '5');
  assert.equal(runeLabel('>', 5, true), '>5');
  assert.equal(runeLabel('=', 7), 'Σ=7');
});

test('Sevenfold Crossing requires the correct sum and is playable without the roll key', () => {
  const key = 'sigil-test-01',
    definition = Levels.read(Levels.level(key));
  assert.equal(Levels.levelKind(key), 'extra');
  assert.deepEqual(Levels.issues(definition), []);

  const east = { x: 1, z: 0 },
    west = { x: -1, z: 0 },
    south = { x: 0, z: 1 };
  const approach = (dropTicks) => {
    const { world, bodies, players, goals } = Levels.instantiate(definition, Physics, Soft),
      step = (ticks, input = []) => {
        // The game releases movement during a fall and resumes keys still held on landing.
        const falling = new Set();
        for (let i = 0; i < ticks; i++) {
          const events = world.step(
            bodies,
            input.map((direction, player) => (falling.has(player) ? undefined : direction)),
          );
          for (const event of events) {
            if (event.type === 'fall' || event.type === 'death') falling.add(event.player);
            if (event.type === 'land') falling.delete(event.player);
          }
        }
      };
    step(120);
    step(dropTicks, [east, west]);
    step(120);
    step(54, [south, south]);
    step(340);
    return { world, players, goals, step };
  };

  // Releasing movement early leaves both dice on six, which keeps the lifts down.
  const wrong = approach(90);
  assert.deepEqual(wrong.world.runeState(wrong.world.runeGroups[0], wrong.players), {
    faces: [6, 6],
    sum: 12,
    state: 'partial',
  });
  assert.ok(wrong.world.lifts.every((lift) => lift.height === lift.base));
  wrong.step(120, [south, south]);
  assert.ok(wrong.players.every((p) => p.deaths === 1));

  const { world, players, goals, step } = approach(115);
  assert.deepEqual(world.runeState(world.runeGroups[0], players), {
    faces: [3, 4],
    sum: 7,
    state: 'active',
  });
  assert.ok(world.lifts.every((lift) => lift.height === lift.top));
  step(200, [south, south]);
  step(120);
  assert.equal(world.runeState(world.runeGroups[0], players).state, 'idle');
  assert.ok(players.every((p, i) => p.deaths === 0 && world.goalActive(goals[i], p)));
});

test('a cube jelly reports the die face on top as it is turned', () => {
  const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  assert.equal(Soft.topFace(identity), 1);
  // Upside down (half turn about x): six on top.
  assert.equal(Soft.topFace([1, 0, 0, 0, -1, 0, 0, 0, -1]), 6);
  // Quarter turn about x, local +Z points up: two; the other way, five.
  assert.equal(Soft.topFace([1, 0, 0, 0, 0, 1, 0, -1, 0]), 2);
  assert.equal(Soft.topFace([1, 0, 0, 0, 0, -1, 0, 1, 0]), 5);
  // Quarter turns about z bring the x faces up: three and four.
  assert.equal(Soft.topFace([0, -1, 0, 1, 0, 0, 0, 0, 1]), 3);
  assert.equal(Soft.topFace([0, 1, 0, -1, 0, 0, 0, 0, 1]), 4);
  // Halfway over an edge nothing reads.
  const c = Math.SQRT1_2;
  assert.equal(Soft.topFace([1, 0, 0, 0, c, c, 0, -c, c]), 0);
});

test('each shape counts on a rune: D20 and D4 by their numbers, the figures always one', () => {
  const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1],
    // Half a turn about z: what lay on the floor is on top.
    over = [-1, 0, 0, 0, -1, 0, 0, 0, 1];
  assert.equal(Soft.faceValue('cube', identity), 1);
  assert.equal(Soft.faceValue('cube', over), 6);
  // A D20 rests on its 1, so 20 faces up; upside down the 1 does.
  assert.equal(Soft.faceValue('d20', identity), 20);
  assert.equal(Soft.faceValue('d20', over), 1);
  // A D4 is read at its upper corner, the apex with the 4; on its tip nothing reads.
  assert.equal(Soft.faceValue('d4', identity), 4);
  assert.equal(Soft.faceValue('d4', over), 0);
  for (const shape of ['meeple', 'pawn', 'lego']) {
    assert.equal(Soft.faceValue(shape, identity), 1);
    assert.equal(Soft.faceValue(shape, over), 1);
  }
  // Each D4 corner reads its own number when it points up (only the up row of r matters).
  const h = Math.SQRT1_2,
    w = Math.sqrt(3) / 2,
    corners = [
      [0, -h / 2, -1],
      [-w, -h / 2, 0.5],
      [w, -h / 2, 0.5],
      [0, 1.5 * h, 0],
    ];
  corners.forEach((c, i) => {
    const l = Math.hypot(...c);
    assert.equal(Soft.faceValue('d4', [0, 0, 0, ...c.map((v) => v / l), 0, 0, 0]), i + 1);
  });
});

// A 7×7 block floor with a raised block at (3, 1, 3), for test rolling with the roll key.
function rollLevel(rollByKey, spawns = [{ x: 1, z: 1 }]) {
  const m = Levels.blank();
  m.size = 8;
  for (let x = 0; x < 7; x++) for (let z = 0; z < 7; z++) m.blocks.push({ x, y: 0, z });
  m.blocks.push({ x: 3, y: 1, z: 3 });
  spawns.forEach((s, i) => {
    m.spawns[i] = s;
    m.goals[i] = { x: 6, z: 6 - i };
  });
  const level = Levels.instantiate(Levels.read(m), Physics, Soft),
    { world, players } = level;
  world.rollByKey = rollByKey;
  const step = (input, n) => {
    for (let k = 0; k < n; k++) world.step(players, input);
  };
  step([], 60);
  return { world, players, step };
}

test('rolling tumbles a cube jelly cell by cell, turning its die face', () => {
  const { players, step } = rollLevel(true),
    p = players[0];
  assert.equal(p.face, 1);
  step([{ x: 1, z: 0, roll: true }], 20);
  step([], 40);
  // One tumble towards +x: a whole cell, and the 4 (−X face) comes up.
  assert.ok(Math.abs(p.x - 2) < 0.05 && Math.abs(p.z - 1) < 0.05, `${p.x}, ${p.z}`);
  assert.equal(p.face, 4);
  step([{ x: 0, z: 1, roll: true }], 20);
  step([], 40);
  assert.ok(Math.abs(p.z - 2) < 0.05);
  assert.notEqual(p.face, 4);
  assert.ok(p.face > 0);
});

test('a tumble stops at a raised block and walking takes over', () => {
  const { players, step } = rollLevel(true, [{ x: 3, z: 1 }]),
    p = players[0];
  step([{ x: 0, z: 1, roll: true }], 20);
  step([], 40);
  assert.ok(Math.abs(p.z - 2) < 0.05);
  const face = p.face;
  // (3, 3) holds a block one higher: no tumble into it, the face stays.
  step([{ x: 0, z: 1, roll: true }], 20);
  step([], 40);
  assert.equal(p.face, face);
  assert.ok(p.z < 2.7, `${p.z}`);
});

test('rolling needs the setting and the roll key, and walking is the default', () => {
  const off = rollLevel(false);
  off.step([{ x: 1, z: 0, roll: true }], 20);
  off.step([], 40);
  assert.equal(off.players[0].face, 1);
  const key = rollLevel(true);
  key.step([{ x: 1, z: 0 }], 20);
  key.step([], 40);
  assert.equal(key.players[0].face, 1);
  key.step([{ x: 1, z: 0, roll: true }], 20);
  key.step([], 40);
  assert.equal(key.players[0].face, 4);
});

test('a tumble reports when it sets the body down, once', () => {
  const { world, players } = rollLevel(true),
    events = [];
  for (let k = 0; k < 60; k++)
    events.push(...(world.step(players, k < 20 ? [{ x: 1, z: 0, roll: true }] : []) || []));
  const tumbles = events.filter((e) => e.type === 'tumble');
  assert.ok(tumbles.length >= 1 && tumbles.every((e) => e.player === 0));
  // Each finished turn is one event, and a walk makes none.
  const walk = rollLevel(true),
    walked = [];
  for (let k = 0; k < 40; k++)
    walked.push(...(walk.world.step(walk.players, [{ x: 1, z: 0 }]) || []));
  assert.ok(!walked.some((e) => e.type === 'tumble'));
});

test('a tumble over the edge of the void lands on nothing and makes no landing', () => {
  const { world, players } = rollLevel(true, [{ x: 6, z: 1 }]),
    events = [];
  for (let k = 0; k < 40; k++)
    events.push(...(world.step(players, k < 20 ? [{ x: 1, z: 0, roll: true }] : []) || []));
  assert.ok(players[0].x > 6.5, `${players[0].x}`);
  assert.ok(events.some((e) => e.type === 'fall'));
  assert.ok(!events.some((e) => e.type === 'tumble'));
});
