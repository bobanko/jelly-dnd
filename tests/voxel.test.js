import sunkenSanctum from '../levels/05-sunken-sanctum.json' with { type: 'json' };
import { test } from 'node:test';
import assert from 'node:assert/strict';
import L from '../src/world/levels.js';
import { Model } from '../src/editor/editor-model.js';
import * as P from '../src/world/physics.js';
import * as S from '../src/world/soft-body.js';
import * as Space from '../src/editor/editor-space.js';
const runtime = (map) => L.instantiate(L.read(map), P, S);
function room() {
  const m = L.blank();
  m.size = 8;
  for (let x = 0; x < 8; x++) for (let z = 0; z < 8; z++) m.blocks.push({ x, y: 0, z });
  m.spawns[0] = { x: 1, y: 0, z: 3 };
  m.goals[0] = { x: 6, y: 0, z: 3 };
  return m;
}
function step(r, n, input = []) {
  const events = [];
  for (let i = 0; i < n; i++) events.push(...r.world.step(r.bodies, input));
  return events;
}

test('XYZ cubes serialize individually, migrate old geometry and retain sparse air gaps', () => {
  const m = new Model(L.blank());
  for (const y of [-2, 0, 3, 12]) m.change(() => m.paint('cube', 2, 3, { y }));
  assert.equal(m.map.blocks.length, 4);
  assert.equal(m.map.tiles.length, 0);
  assert.deepEqual(L.read(JSON.stringify(m.map)), m.map);
  m.change(() => m.erase(2, 3, 3));
  assert.deepEqual(
    m.map.blocks.map((b) => b.y),
    [-2, 0, 12],
  );
  m.undo();
  assert.equal(m.map.blocks.length, 4);
  const i = m.map.blocks.findIndex((b) => b.y === 3);
  m.move('blocks', i, 4, 5, 6);
  assert.deepEqual(m.map.blocks[i], { x: 4, y: 6, z: 5 });
  m.undo();
  assert.equal(m.map.blocks[i].y, 3);
  for (const y of [13, -3, 0.5])
    assert.throws(() => L.read({ ...m.map, blocks: [{ x: 1, y, z: 1 }] }));
  assert.throws(() =>
    L.read({
      ...m.map,
      blocks: [
        { x: 1, y: 0, z: 1 },
        { x: 1, y: 0, z: 1 },
      ],
    }),
  );
  const migrated = L.voxelize(L.copy(sunkenSanctum));
  assert.equal(migrated.tiles.length, 0);
  assert.ok(migrated.walls.every((w) => w.half < 0.4));
  assert.ok(migrated.blocks.length > 100);
  assert.deepEqual(L.issues(migrated), []);
  assert.deepEqual(L.voxelize(migrated), migrated);
});
test('several surfaces in one column have distinct support, colliders, markers and selection', () => {
  const map = room();
  map.blocks.push({ x: 3, y: 3, z: 3 });
  map.spawns[1] = { x: 3, y: 3, z: 3 };
  map.goals[1] = { x: 3, y: 0, z: 3 };
  assert.deepEqual(L.issues(map), []);
  const r = runtime(map);
  assert.equal(r.world.heightAt(3, 3), 3);
  assert.equal(r.world.heightAt(3, 3, 0.2), 0);
  assert.equal(r.world.heightAt(3, 3, 2.9), 0);
  assert.equal(r.players[1].y, 3);
  assert.equal(
    r.world.collisionBoxes().filter((b) => b.x === 3 && b.z === 3 && b.kind === 'block').length,
    2,
  );
  const hit = Space.pick({ origin: [3, 8, 3], direction: [0, -1, 0] }, Space.boxes(map), 8);
  assert.equal(hit.key, 'spawns');
  assert.equal(hit.y, 3);
  const blocked = L.copy(map);
  blocked.blocks.push({ x: 1, y: 1, z: 3 });
  assert.ok(L.issues(blocked).some((s) => s.includes('not enough space')));
});
test('jelly crosses underneath a suspended row while a stacked row is a solid wall', () => {
  const map = room();
  for (let x = 2; x <= 5; x++) map.blocks.push({ x, y: 3, z: 3 });
  const r = runtime(map);
  step(r, 180, [{ x: 1, z: 0 }]);
  assert.ok(r.players[0].x > 4.2);
  assert.ok(Math.abs(r.players[0].y) < 0.08);
  assert.equal(r.players[0].state, 'alive');
  const wall = room();
  for (let z = 0; z < 8; z++) for (const y of [1, 2, 3]) wall.blocks.push({ x: 3, y, z });
  const w = runtime(wall);
  step(w, 180, [{ x: 1, z: 0 }]);
  assert.ok(w.players[0].x < 2.2);
  assert.ok(Math.abs(w.players[0].y) < 0.1);
  const mixed = room();
  mixed.tiles = mixed.blocks.map((p) => ({ x: p.x, z: p.z, height: 0 }));
  mixed.blocks = [{ x: 3, y: 3, z: 3 }];
  const legacy = runtime(mixed);
  step(legacy, 150, [{ x: 1, z: 0 }]);
  assert.ok(
    legacy.players[0].x > 3.5 && Math.abs(legacy.players[0].y) < 0.1,
    'legacy floor plus a new floating cube retains its air gap',
  );
});
test('falling jelly and rotating crate land on a lower storey, not on the roof above it', () => {
  const map = room();
  map.blocks.push({ x: 3, y: 3, z: 3 });
  map.spawns[0] = { x: 3, y: 3, z: 3 };
  map.crates = [{ x: 3, y: 3, z: 4 }];
  map.blocks.push({ x: 3, y: 3, z: 4 });
  const r = runtime(map);
  step(r, 75, [{ x: 1, z: 0 }]);
  step(r, 180);
  assert.equal(r.players[0].state, 'alive');
  assert.ok(Math.abs(r.players[0].y) < 0.08, `foot=${r.players[0].y}`);
  const crate = r.crates[0];
  r.soft.translate(crate, 1, 0, 0);
  crate.state = 'falling';
  step(r, 180);
  assert.equal(crate.state, 'alive');
  assert.ok(Math.abs(crate.y) < 0.1);
  // Respawn keeps the lower spawn height even with an upper block in the same column.
  const low = runtime(room());
  low.world.blocks.push({ x: 1, y: 3, z: 3 });
  low.world.blockColumns.get('1,3').push(3);
  low.players[0].state = 'dead';
  low.players[0].respawnTimer = 0.01;
  step(low, 3);
  assert.equal(low.players[0].state, 'alive');
  assert.ok(Math.abs(low.players[0].y) < 0.08);
});
test('upward motion collides with cube undersides instead of embedding in a ceiling', () => {
  const map = room();
  map.blocks.push({ x: 1, y: 2, z: 3 });
  const r = runtime(map),
    p = r.players[0],
    b = r.soft.get(p);
  p.state = 'falling';
  p.launchTimer = 1;
  b.velocities.forEach((v) => (v[1] = 5));
  p.vy = 5;
  step(r, 60);
  assert.ok(Math.max(...b.positions.map((n) => n[1])) < 1.05);
  assert.ok(p.y < 0.12);
  assert.equal(p.deaths, 0);
});
test('a jelly pressed against a wall corner is pushed aside, not into the wall-floor seam', () => {
  const map = room();
  for (let z = 3; z < 8; z++) map.blocks.push({ x: 4, y: 1, z });
  map.spawns[0] = { x: 3, y: 0, z: 1 };
  const r = runtime(map),
    b = r.soft.get(r.players[0]);
  let lowest = Infinity;
  for (const [n, input] of [
    [30, { x: 1, z: 0 }],
    [150, { x: 0.3, z: 1 }],
  ])
    for (let i = 0; i < n; i++) {
      step(r, 1, [input]);
      for (const node of b.positions) lowest = Math.min(lowest, node[1]);
    }
  // Bottom nodes rest 0.035 above the floor; one caught under the wall's base sank to -0.015.
  assert.ok(lowest > 0.02, `lowest node ${lowest}`);
});
test('lift and portal support their selected XYZ layer, with an independent lower tunnel', () => {
  const m = new Model(room());
  m.change(() => m.paint('lift', 3, 3, { voxel: true, y: 3 }));
  const r = runtime(m.map);
  assert.equal(r.world.heightAt(3, 3, 0.2), 0);
  assert.equal(r.world.heightAt(3, 3), 3);
  m.change(() => m.paint('portal-violet', 2, 3, { voxel: true, y: 0 }));
  m.change(() => m.paint('floor', 2, 3, { voxel: true, y: 3 }));
  m.change(() => m.paint('portal-violet', 2, 3, { voxel: true, y: 3 }));
  assert.equal(m.map.portals.length, 2);
  assert.deepEqual(
    m.map.portals.map((p) => p.y),
    [0, 3],
  );
  assert.deepEqual(L.issues(m.map), []);
});

test('floor objects never add stone under themselves; wall mounts still need their block', () => {
  const m = new Model(room()),
    cubes = () => m.map.blocks.length,
    before = cubes();
  for (const [tool, x] of [
    ['spawn-1', 1],
    ['goal-1', 2],
    ['crate', 3],
    ['plate', 4],
    ['spikes', 5],
    ['portal-violet', 6],
  ])
    m.change(() => m.paint(tool, x, 5, { voxel: true, y: 2 }));
  assert.equal(cubes(), before, 'nothing placed in the air grows a cube');
  m.move('crates', 0, 6, 6, 3);
  assert.equal(cubes(), before, 'moving keeps the floor untouched');
  m.change(() => m.paint('torch', 1, 1, { voxel: true, y: 2, face: 'south' }));
  assert.equal(cubes(), before + 1, 'a torch still hangs on a stone block');
});

test('a moved stone cube carries the objects on and beside it unless torn off alone', () => {
  const m = new Model(room());
  m.change(() => {
    m.paint('crate', 4, 4, { voxel: true, y: 0 });
    m.paint('torch', 4, 4, { voxel: true, y: 0, face: 'south' });
  });
  const tile = m.map.blocks.findIndex((b) => b.x === 4 && b.y === 0 && b.z === 4);
  assert.deepEqual(
    m.riders(tile).map((r) => r.key),
    ['torches', 'crates'],
  );
  m.move('blocks', tile, 4, 4, 1, { carry: true });
  assert.deepEqual([m.map.crates[0].y, m.map.torches[0].y], [1, 1], 'riders keep their footing');
  m.undo();
  m.move('blocks', tile, 4, 4, 1);
  assert.deepEqual([m.map.crates[0].y, m.map.torches[0].y], [0, 0], 'alone leaves them behind');
});

test('a bridge is placed on its own, without a stone cube in its cell', () => {
  const m = new Model(room());
  m.change(() => m.erase(4, 3, 0));
  const cubes = m.map.blocks.length;
  m.change(() => m.paint('plate', 2, 2, { y: 0 }));
  m.change(() => m.paint('bridge', 4, 3, { y: 0 }));
  assert.equal(m.map.blocks.length, cubes, 'no cube added under the bridge');
  assert.equal(m.map.bridges.length, 1);
  assert.ok(!L.issues(m.map).some((issue) => issue.includes('No floor')));
  const r = runtime(m.map),
    bridge = r.world.bridges[0];
  bridge.progress = 1;
  assert.ok(Math.abs(r.world.heightAt(4, 3, 1) - 0) < 0.05, 'the lowered deck is the floor');
  bridge.progress = 0;
  assert.equal(r.world.heightAt(4, 3, 1), null, 'a raised bridge leaves a gap');
});

test('lifts are placed without a cube, and old maps lose cubes hidden under bridges and lifts', () => {
  const m = new Model(room());
  m.change(() => m.erase(5, 5, 0));
  const cubes = m.map.blocks.length;
  m.change(() => m.paint('lift', 5, 5, { y: 0 }));
  assert.equal(m.map.blocks.length, cubes, 'no cube added in the lift cell');
  assert.ok(!L.issues(m.map).some((issue) => issue.includes('No floor')));
  const old = room();
  old.plates.push({ x: 2, y: 0, z: 2, id: 'p', color: 'red' });
  old.bridges.push({ x: 4, y: 0, z: 3, plate: 'p' });
  old.lifts.push({ x: 5, y: 0, z: 5, base: 0, top: 1 });
  const read = L.read(JSON.stringify(old));
  assert.equal(read.blocks.length, old.blocks.length - 2);
  assert.ok(!read.blocks.some((b) => (b.x === 4 && b.z === 3) || (b.x === 5 && b.z === 5)));
});
