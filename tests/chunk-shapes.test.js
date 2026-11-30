import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeChunk } from '../src/game/chunk-shapes.js';
import { System } from '../src/game/game-effects.js';
import { Lattice } from '../src/world/soft-body.js';

const cells = () => {
  const out = [];
  for (let z = 0; z < 3; z++)
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) out.push([x, y, z]);
  return out;
};

test('a figure breaks into convex pieces of itself with outward faces', () => {
  for (const shape of ['cube', 'd20', 'd4', 'lego', 'meeple', 'pawn']) {
    const parts = cells()
      .map((cell) => shapeChunk(shape, cell, [1, 1, 1]))
      .filter(Boolean);
    assert.ok(parts.length > 8, shape);
    for (const part of parts) {
      const { mesh, half } = part;
      assert.equal(mesh.length % 18, 0);
      for (let k = 0; k < mesh.length; k += 18) {
        const [a, b, c] = [0, 6, 12].map((o) => [mesh[k + o], mesh[k + o + 1], mesh[k + o + 2]]),
          n = [mesh[k + 3], mesh[k + 4], mesh[k + 5]],
          e1 = a.map((v, i) => b[i] - v),
          e2 = a.map((v, i) => c[i] - v),
          facing =
            n[0] * (e1[1] * e2[2] - e1[2] * e2[1]) +
            n[1] * (e1[2] * e2[0] - e1[0] * e2[2]) +
            n[2] * (e1[0] * e2[1] - e1[1] * e2[0]);
        assert.ok(facing >= -1e-9, shape);
        for (const p of [a, b, c])
          for (let i = 0; i < 3; i++) assert.ok(Math.abs(p[i]) <= half[i] + 1e-6);
      }
    }
  }
  // The pyramid has no stuff in some corners of its box: fewer pieces than cells.
  const d4 = cells().filter((cell) => shapeChunk('d4', cell, [1, 1, 1]));
  assert.ok(d4.length < 27);
  // The cube's pieces fill its rounded lattice box.
  const volume = cells().reduce((sum, cell) => sum + shapeChunk('cube', cell, [1, 1, 1]).volume, 0);
  assert.ok(volume > 0.76 ** 3 * 0.9 && volume <= 0.76 ** 3, `${volume}`);
});

test('a shattered figure throws pieces of its own shape, tagged with their owner', () => {
  const effects = new System(),
    body = new Lattice({ x: 2, z: 3, shape: 'd4', state: 'alive' });
  effects.shatter(body, 0, 0);
  assert.ok(effects.chunks.length > 4);
  for (const chunk of effects.chunks) {
    assert.equal(chunk.shape, 'd4');
    assert.equal(chunk.owner, 0);
    assert.ok(chunk.piece.mesh.length > 0);
    // Near the body it broke from.
    assert.ok(Math.hypot(chunk.position[0] - 2, chunk.position[2] - 3) < 0.6);
  }
  const cube = new System(),
    jelly = new Lattice({ x: 0, z: 0, state: 'alive' });
  cube.shatter(jelly, 1, 1);
  assert.ok(cube.chunks.every((chunk) => chunk.shape === 'cube' && chunk.piece));
});
