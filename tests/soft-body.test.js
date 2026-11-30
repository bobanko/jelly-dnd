import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Soft from '../src/world/soft-body.js';
import { World } from '../src/world/physics.js';
function setup(positions = [[3, 3]]) {
  const floor = new Set();
  for (let x = 0; x < 14; x++) for (let z = 0; z < 14; z++) floor.add(`${x},${z}`);
  const world = new World(floor, [], []),
    soft = new Soft.System();
  world.soft = soft;
  const players = positions.map(([x, z]) => ({
    x,
    z,
    y: 0,
    vx: 0,
    vz: 0,
    vy: 0,
    state: 'alive',
    deaths: 0,
  }));
  return {
    world,
    soft,
    players,
    step: (input = [], count = 1) => {
      const events = [];
      for (let i = 0; i < count; i++) events.push(...world.step(players, input));
      return events;
    },
  };
}
function volume(b, t) {
  const [a, c, d, e] = t.ids.map((i) => b.positions[i]),
    u = c.map((v, k) => v - a[k]),
    v = d.map((v, k) => v - a[k]),
    w = e.map((v, k) => v - a[k]);
  return (
    (u[0] * (v[1] * w[2] - v[2] * w[1]) +
      u[1] * (v[2] * w[0] - v[0] * w[2]) +
      u[2] * (v[0] * w[1] - v[1] * w[0])) /
    6
  );
}
function metrics(b) {
  let min = Infinity,
    max = -Infinity,
    total = 0;
  for (const t of Soft.tets) {
    const v = volume(b, t);
    min = Math.min(min, v / t.volume);
    max = Math.max(max, v / t.volume);
    total += v;
  }
  return { min, max, total };
}
test('movement turns the nearest side face toward the requested direction', () => {
  const a = Math.PI / 3,
    r = [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)],
    face = Soft.nearestMovementFace(r, { x: 1, z: 0 });
  assert.ok(face.normal[0] > 0);
  assert.ok(Math.abs(face.angle) < Math.PI / 4);
  assert.ok(face.normal[1] > 0, 'the nearby +Z face should turn toward +X');
  assert.ok(face.angle > 0);
});
test('tetrahedral solid has consistent positive rest volumes and shared nodes', () => {
  const { soft, players } = setup(),
    b = soft.get(players[0]);
  assert.equal(b.positions.length, 64);
  assert.equal(Soft.tets.length, 162);
  const m = metrics(b);
  assert.ok(m.min > 0.999 && m.max < 1.001);
  assert.ok(m.total > 0.35 && m.total < 0.5);
});
test('poke deforms actual nodes, conserves volume and settles to exact sleep', () => {
  const g = setup();
  g.step([], 300);
  const b = g.soft.get(g.players[0]);
  assert.equal(b.sleeping, true);
  const before = b.positions.map((p) => p.slice()),
    initial = metrics(b).total;
  g.soft.poke(g.players[0]);
  g.step([], 10);
  assert.ok(b.positions.some((p, i) => Math.abs(p[1] - before[i][1]) > 0.002));
  assert.ok(Math.abs(metrics(b).total - initial) / initial < 0.08);
  g.step([], 400);
  assert.equal(b.sleeping, true);
  const sleeping = JSON.stringify(b.positions);
  g.step([], 100);
  assert.equal(JSON.stringify(b.positions), sleeping);
});
test('inverted tetrahedra recover and strain is bounded after a violent local perturbation', () => {
  const g = setup(),
    b = g.soft.get(g.players[0]);
  b.positions[0] = b.positions[21].slice();
  b.positions[1][1] -= 0.4;
  b.velocities[0] = [12, -15, 7];
  g.step([], 160);
  const m = metrics(b);
  assert.ok(m.min > 0, JSON.stringify(m));
  for (const edge of Soft.edges) {
    const a = b.positions[edge.a],
      c = b.positions[edge.b],
      ratio = Math.hypot(...a.map((v, k) => v - c[k])) / edge.length;
    assert.ok(ratio > 0.6 && ratio < 1.4, 'strain ' + ratio);
  }
});
test('heavy landing squashes and settles without a rubber bounce', () => {
  const g = setup();
  g.players[0].y = 1.5;
  const b = g.soft.get(g.players[0]);
  let lowest = Infinity,
    maxRebound = 0,
    contact = false;
  for (let n = 0; n < 480; n++) {
    g.step();
    lowest = Math.min(lowest, g.players[0].y);
    if (g.players[0].y < 0.03) contact = true;
    if (contact) maxRebound = Math.max(maxRebound, g.players[0].y);
  }
  assert.ok(lowest > -0.15);
  assert.ok(maxRebound < 0.14, 'rebound ' + maxRebound);
  assert.equal(b.sleeping, true);
});
test('driving pushes a neighbour through real node contacts and wakes sleeping solids', () => {
  const g = setup([
    [3, 4],
    [4, 4],
  ]);
  g.step([], 300);
  assert.ok(g.players.every((p) => g.soft.get(p).sleeping));
  g.step([{ x: 1, z: 0 }], 100);
  assert.ok(g.players[1].x > 4.15);
  assert.equal(g.soft.get(g.players[1]).sleeping, false);
  assert.ok(g.players.every((p) => p.state === 'alive'));
});
test('snapshots restore the full deformed solid for undo', () => {
  const g = setup();
  g.soft.poke(g.players[0]);
  g.step([], 12);
  const snapshot = g.soft.snapshot(g.players),
    saved = JSON.stringify(snapshot[0].positions);
  g.step([{ x: 1, z: 0 }], 30);
  g.soft.restore(g.players, snapshot);
  assert.equal(JSON.stringify(g.soft.get(g.players[0]).positions), saved);
});
test('a soft cube compresses against a wall without sending nodes through it', () => {
  const g = setup();
  g.world.obstacles.push({ x: 4, z: 3, half: 0.5 });
  g.step([{ x: 1, z: 0 }], 200);
  const b = g.soft.get(g.players[0]);
  for (const node of b.positions)
    if (node[1] < 1.4 && Math.abs(node[2] - 3) < 0.515) assert.ok(node[0] <= 3.485 + 1e-6);
  assert.ok(metrics(b).min > 0);
  assert.equal(g.players[0].state, 'alive');
});
test('internal damping preserves rigid translation in free fall', () => {
  const g = setup();
  g.world.floor.clear();
  Object.assign(g.players[0], { y: -1, state: 'falling', vx: 1, vz: 0.4 });
  g.soft.decay = 1;
  g.step([], 12);
  assert.ok(Math.abs(g.players[0].vx - 1) < 1e-6);
  assert.ok(Math.abs(g.players[0].vz - 0.4) < 1e-6);
  assert.ok(g.players[0].vy < 0);
});
test('movement quickly turns the nearest face toward its travel direction', () => {
  const g = setup(),
    b = g.soft.get(g.players[0]),
    angle = Math.PI / 3,
    c = Math.cos(angle),
    s = Math.sin(angle);
  b.positions.forEach((node) => {
    const x = node[0] - b.center[0],
      z = node[2] - b.center[2];
    node[0] = b.center[0] + x * c + z * s;
    node[2] = b.center[2] - x * s + z * c;
  });
  b.orientation();
  const initialError = Math.abs(Soft.nearestMovementFace(b.r, { x: 1, z: 0 }).angle);
  g.step([{ x: 1, z: 0 }], 75);
  b.orientation();
  const finalError = Math.abs(Soft.nearestMovementFace(b.r, { x: 1, z: 0 }).angle);
  assert.ok(initialError > 0.5, `initial heading error ${initialError}`);
  assert.ok(finalError < 0.18, `final heading error ${finalError}`);
  assert.ok(finalError < initialError * 0.3);
  assert.equal(g.players[0].state, 'alive');
});
test('custom physics shapes match d20, d4, lego, meeple and pawn geometry and collisions', () => {
  const g = setup([
    [3, 4],
    [4, 4],
  ]);
  for (const shape of ['lego', 'meeple', 'pawn', 'd20', 'd4']) {
    const spec = Soft.shapeSpec(shape);
    assert.ok(
      spec.tets.every((t) => t.volume > 0),
      `${shape} tets must have positive volume`,
    );
    g.players[0].shape = shape;
    g.soft.get(g.players[0]).setShape(shape);
    g.step([], 120);
    assert.equal(g.players[0].state, 'alive');
    assert.ok(
      Math.abs(g.players[0].y) < 0.05,
      `${shape} should rest on the floor (y=${g.players[0].y})`,
    );
  }
  // A body dropped onto the pointed top of a D4 slides off instead of balancing on an invisible cube roof.
  const slopeTest = setup([
    [5, 5],
    [5.28, 5],
  ]);
  slopeTest.players[0].shape = 'd4';
  slopeTest.soft.get(slopeTest.players[0]).setShape('d4');
  slopeTest.players[1].y = 0.7;
  slopeTest.soft.get(slopeTest.players[1]).reset(slopeTest.players[1]);
  slopeTest.step([], 360);
  const d4Body = slopeTest.soft.get(slopeTest.players[0]),
    upper = slopeTest.soft.get(slopeTest.players[1]);
  assert.equal(upper.support, null, 'D4 apex must not flat-support another body');
  assert.ok(
    Math.hypot(
      slopeTest.players[1].x - slopeTest.players[0].x,
      slopeTest.players[1].z - slopeTest.players[0].z,
    ) > 0.35 || slopeTest.players[1].y < 0.3,
    'body dropped on D4 apex should slide off its slopes',
  );
  assert.equal(d4Body.shapeName, 'd4');
});
test('meeple and pawn collide by their figure, not by a box', () => {
  const contact = (shape, p) => {
    const spec = Soft.shapeSpec(shape),
      centroid = [0, 1, 2].map((k) => spec.rest.reduce((s, q) => s + q[k], 0) / spec.rest.length);
    return spec.contact(p[0] - centroid[0], p[1] - centroid[1], p[2] - centroid[2]);
  };
  // In front of the thin meeple, beside its head and between its legs there is nothing.
  assert.equal(contact('meeple', [0, 0, 0.3]), null);
  assert.equal(contact('meeple', [0.3, 0.3, 0]), null);
  assert.equal(contact('meeple', [0, -0.33, 0]), null);
  // Its chest and arm push out sideways or through the nearer flat face.
  const chest = contact('meeple', [0, 0, 0.2]);
  assert.ok(chest.distance < 0);
  assert.deepEqual(chest.normal, [0, 0, 1]);
  const arm = contact('meeple', [0.37, 0.09, 0]);
  assert.ok(arm.distance < 0 && arm.normal[0] > 0.5);
  // Beside the pawn's head and neck is empty; its bell and base are solid and push outward.
  assert.equal(contact('pawn', [0.3, 0.3, 0]), null);
  assert.equal(contact('pawn', [0, 0.2, 0.2]), null);
  const bell = contact('pawn', [0, -0.2, 0.22]);
  assert.ok(bell.distance < 0 && bell.normal[2] > 0.7);
  // Deep inside, the push goes out through the nearest surface, not towards the axis.
  const core = contact('pawn', [0.01, -0.3, 0]);
  assert.ok(core.distance < -0.05);
  for (const shape of ['meeple', 'pawn']) {
    const spec = Soft.shapeSpec(shape);
    assert.ok(spec.tets.every((t) => t.volume > 0));
    // The lattice hugs the figure: the top nodes stay close to the axis.
    const top = spec.rest.filter((p) => p[1] > 0.39);
    assert.ok(top.every((p) => Math.abs(p[0]) < 0.1));
  }
});

test('a d4 walked about lies flat on a face, leads with a face and tumbles over an edge', () => {
  const { world, soft, players, step } = setup([[5, 5]]);
  players[0].shape = 'd4';
  step([], 1);
  const body = soft.get(players[0]);
  body.setShape('d4');
  step([], 60);
  const faceYs = () => {
      body.orientation();
      const r = body.r;
      return body.shapeDef.facePlanes.map(
        ({ normal: n }) => r[3] * n[0] + r[4] * n[1] + r[5] * n[2],
      );
    },
    flat = () => Math.min(...faceYs()) < -0.99;
  for (const [x, z] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ]) {
    step([{ x, z }], 40);
    // A flat face leads the way it goes, the point trails behind.
    body.orientation();
    const r = body.r,
      lead = Math.max(
        ...body.shapeDef.facePlanes.map(({ normal: n }) => {
          const wx = r[0] * n[0] + r[1] * n[1] + r[2] * n[2],
            wz = r[6] * n[0] + r[7] * n[1] + r[8] * n[2];
          return (wx * x + wz * z) / Math.hypot(wx, wz);
        }),
      );
    assert.ok(lead > 0.95, `a face leads towards ${x},${z}: ${lead}`);
    step([], 120);
    assert.ok(flat(), `flat on a face after moving ${x},${z}`);
  }
  // Knocked well over, it settles flat on a face again.
  const c = body.summarize(),
    cos = Math.cos(1.9),
    sin = Math.sin(1.9);
  for (const n of body.positions) {
    const y = n[1] - c[1],
      z = n[2] - c[2];
    n[1] = c[1] + 0.25 + y * cos - z * sin;
    n[2] = c[2] + y * sin + z * cos;
  }
  body.old = body.positions.map((p) => p.slice());
  body.velocities.forEach((v) => v.fill(0));
  step([], 120);
  assert.ok(flat());
  assert.equal(players[0].state, 'alive');
  // A tumble tips it flat over an edge on to another face, without a hop.
  world.rollMode = 'key';
  const before = faceYs().indexOf(Math.min(...faceYs())),
    start = body.summarize()[0];
  let lowest = Infinity;
  for (let i = 0; i < 40; i++) {
    step([{ x: 1, z: 0, roll: true }], 1);
    lowest = Math.min(lowest, ...body.positions.map((n) => n[1]));
  }
  step([], 60);
  const after = faceYs();
  assert.ok(Math.min(...after) < -0.99);
  assert.notEqual(after.indexOf(Math.min(...after)), before);
  assert.ok(body.summarize()[0] > start + 0.3, 'it went the way it was sent');
  assert.ok(Math.abs(Math.min(...body.positions.map((n) => n[1])) - 0.035) < 0.01, 'on the floor');
  assert.ok(lowest > 0.02, 'never pressed into the floor');
});
