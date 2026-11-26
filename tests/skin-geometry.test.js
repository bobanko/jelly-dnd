import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSkinGeometry, SKIN_VERTEX_STRIDE } from '../src/demo/skin-geometry.js';
import { cross, dot, normalize } from '../src/renderer/math.js';

const subtract = (a, b) => a.map((value, axis) => value - b[axis]);
const position = (vertex) => Array.from(vertex.subarray(0, 3));
const normal = (vertex) => Array.from(vertex.subarray(3, 6));
const pointKey = (p) => p.map((value) => Math.round(value * 1e6)).join(',');

function* triangles({ vertices }) {
  for (let start = 0; start < vertices.length; start += 3 * SKIN_VERTEX_STRIDE) {
    yield [0, 1, 2].map((index) => {
      const offset = start + index * SKIN_VERTEX_STRIDE;
      return vertices.subarray(offset, offset + SKIN_VERTEX_STRIDE);
    });
  }
}

test('skin meshes use the native vertex format with outward winding and bounded dimensions', () => {
  for (const shape of ['cube', 'd20', 'd4', 'lego']) {
    const geometry = createSkinGeometry(shape);
    assert.equal(createSkinGeometry(shape), geometry);
    assert.ok(geometry.vertices instanceof Float32Array);
    assert.equal(geometry.vertexCount * SKIN_VERTEX_STRIDE, geometry.vertices.length);
    assert.equal(geometry.vertexCount % 3, 0);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const triangle of triangles(geometry)) {
      const [a, b, c] = triangle.map(position);
      const direction = cross(subtract(b, a), subtract(c, a));
      for (const vertex of triangle) {
        assert.ok(vertex.every(Number.isFinite));
        assert.ok(Math.abs(Math.hypot(...normal(vertex)) - 1) < 1e-6);
        assert.ok(dot(direction, normal(vertex)) > 0);
        assert.ok(vertex[9] === 0 || vertex[9] === 1);
        assert.equal(vertex[9], triangle[0][9]);
        for (let axis = 0; axis < 3; axis++) {
          min[axis] = Math.min(min[axis], vertex[axis]);
          max[axis] = Math.max(max[axis], vertex[axis]);
        }
      }
    }
    assert.deepEqual(geometry.bounds, { min, max });
    assert.equal(geometry.minY, min[1]);
    const height = max[1] - min[1];
    assert.ok(height > 0.65 && height < 0.9);
  }
});

test('the d20 and d4 have regular, closed triangle meshes', () => {
  for (const [shape, faceCount, cornerCount, edgeCount] of [
    ['d20', 20, 12, 30],
    ['d4', 4, 4, 6],
  ]) {
    const geometry = createSkinGeometry(shape);
    const body = [...triangles(geometry)].filter(([vertex]) => vertex[9] === 0);
    assert.equal(geometry.faceCount, faceCount);
    assert.equal(body.length, faceCount);
    assert.equal(geometry.bodyVertexCount, faceCount * 3);
    const corners = new Set();
    const edges = new Map();
    const [a, b] = body[0].map(position);
    const edgeLength = Math.hypot(...subtract(b, a));
    for (const triangle of body) {
      const points = triangle.map(position);
      const keys = points.map(pointKey);
      for (let i = 0; i < 3; i++) {
        const next = (i + 1) % 3;
        corners.add(keys[i]);
        const edge = [keys[i], keys[next]].sort().join(' / ');
        edges.set(edge, (edges.get(edge) ?? 0) + 1);
        assert.ok(Math.abs(Math.hypot(...subtract(points[i], points[next])) - edgeLength) < 1e-6);
        assert.ok(dot(points[i], normal(triangle[i])) > 0);
      }
    }
    assert.equal(corners.size, cornerCount);
    assert.equal(edges.size, edgeCount);
    assert.ok([...edges.values()].every((count) => count === 2));
    assert.ok(geometry.faces.some((face) => face.normal[1] < -0.999999));
  }
});

test('every face carries the expected number of separate player-colored pips', () => {
  for (const [shape, count] of [
    ['cube', 6],
    ['d20', 20],
    ['d4', 4],
    ['lego', 6],
  ]) {
    const geometry = createSkinGeometry(shape);
    assert.deepEqual(
      geometry.faces.map((face) => face.pipCount).sort((a, b) => a - b),
      Array.from({ length: count }, (_, index) => index + 1),
    );
    const meshPips = new Map();
    for (const [center, from, to] of triangles(geometry)) {
      if (center[9] !== 1) continue;
      assert.equal(Math.hypot(center[10], center[11]), 0);
      for (const rim of [from, to]) {
        assert.ok(Math.abs(Math.hypot(rim[10], rim[11]) - 1) < 1e-6);
      }
      meshPips.set(pointKey(position(center)), center);
    }
    assert.equal(meshPips.size, geometry.pipCount);
    assert.equal(meshPips.size, (count * (count + 1)) / 2);
    for (const face of geometry.faces) {
      const { corners, normal: surfaceNormal, pipCenters, pipCount, pipRadius } = face;
      const pipsInFace = [...meshPips.values()].filter(
        (vertex) => dot(normal(vertex), surfaceNormal) > 0.999999,
      );
      assert.equal(pipsInFace.length, pipCount);
      for (const [i, center] of pipCenters.entries()) {
        assert.ok(
          pipsInFace.some((vertex) => Math.hypot(...subtract(position(vertex), center)) < 0.002),
        );
        for (const other of pipCenters.slice(i + 1)) {
          assert.ok(Math.hypot(...subtract(center, other)) > 2 * pipRadius);
        }
        if (!corners) continue;
        for (let k = 0; k < corners.length; k++) {
          const from = corners[k];
          const to = corners[(k + 1) % corners.length];
          const inset = dot(
            cross(normalize(subtract(to, from)), subtract(center, from)),
            surfaceNormal,
          );
          assert.ok(inset > pipRadius);
        }
      }
      if (shape === 'd4') continue;
      const opposite = geometry.faces.find((other) => dot(other.normal, surfaceNormal) < -0.999999);
      assert.equal(pipCount + opposite.pipCount, count + 1);
    }
  }
});

test('the cube has smooth rounded bevels and the current game numbering', () => {
  const geometry = createSkinGeometry('cube');
  assert.deepEqual(
    geometry.faces.map((face) => [face.normal, face.pipCount]),
    [
      [[0, 1, 0], 1],
      [[0, 0, 1], 2],
      [[1, 0, 0], 3],
      [[-1, 0, 0], 4],
      [[0, 0, -1], 5],
      [[0, -1, 0], 6],
    ],
  );
  assert.ok(
    [...triangles(geometry)].some((triangle) =>
      triangle.some(
        (vertex) => vertex[9] === 0 && normal(vertex).every((axis) => Math.abs(axis) > 0.1),
      ),
    ),
  );
});

test('the LEGO die has two separate outer brick bodies and four raised stud caps', () => {
  const geometry = createSkinGeometry('lego');
  assert.equal(geometry.componentCount, 2);
  assert.equal(geometry.studCount, 4);
  const body = [...triangles(geometry)].filter(([vertex]) => vertex[9] === 0);
  const outer = body
    .flat()
    .map(position)
    .filter(([x, , z]) => Math.max(Math.abs(x), Math.abs(z)) > 0.37);
  const middle = (geometry.faces[0].center[1] + geometry.faces.at(-1).center[1]) / 2;
  const lower = outer.filter(([, y]) => y < middle).map(([, y]) => y);
  const upper = outer.filter(([, y]) => y > middle).map(([, y]) => y);
  assert.ok(Math.max(...lower) - Math.min(...lower) > 0.3);
  assert.ok(Math.max(...upper) - Math.min(...upper) > 0.3);
  assert.ok(Math.min(...upper) - Math.max(...lower) > 0.01);

  const top = geometry.bounds.max[1];
  assert.ok(top - geometry.faces[0].center[1] > 0.08);
  const caps = body.filter((triangle) => triangle.every((vertex) => vertex[1] === top));
  assert.deepEqual(
    new Set(caps.map(([center]) => pointKey([center[0], center[2]]))),
    new Set(['-200000,-200000', '-200000,200000', '200000,-200000', '200000,200000']),
  );
});
