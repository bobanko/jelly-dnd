import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildNumeralSdfCell } from '../src/demo/numeral-atlas.js';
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
  for (const shape of ['cube', 'd20', 'd4', 'lego', 'meeple', 'pawn']) {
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
        const region = vertex[9];
        assert.ok(
          region === 0 ||
            (shape === 'cube' && region === 1) ||
            ((shape === 'd20' || shape === 'd4') && region >= 10 && region <= 29),
        );
        assert.equal(region, triangle[0][9]);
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

test('the d20 has a closed icosahedron mesh and the d4 has rounded edges, corners, and cube-like base width', () => {
  const d20 = createSkinGeometry('d20');
  const d20Body = [...triangles(d20)].filter(([vertex]) => vertex[9] >= 10);
  assert.equal(d20.faceCount, 20);
  assert.equal(d20Body.length, 20);
  assert.equal(d20.bodyVertexCount, 60);
  const corners = new Set();
  const edges = new Map();
  const [a, b] = d20Body[0].map(position);
  const edgeLength = Math.hypot(...subtract(b, a));
  for (const triangle of d20Body) {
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
  assert.equal(corners.size, 12);
  assert.equal(edges.size, 30);
  assert.ok([...edges.values()].every((count) => count === 2));
  assert.ok(d20.faces.some((face) => face.normal[1] < -0.999999));

  const d4 = createSkinGeometry('d4');
  const cube = createSkinGeometry('cube');
  assert.equal(d4.faceCount, 4);
  assert.ok(d4.faces.some((face) => face.normal[1] < -0.999999));
  const d4BaseWidth = d4.bounds.max[0] - d4.bounds.min[0];
  const cubeWidth = cube.bounds.max[0] - cube.bounds.min[0];
  assert.ok(d4BaseWidth >= cubeWidth * 1.1 && d4BaseWidth <= cubeWidth * 1.45);
  assert.ok(
    [...triangles(d4)].some((triangle) =>
      triangle.some(
        (vertex) => vertex[9] === 0 && normal(vertex).some((axis) => Math.abs(axis) > 0.1),
      ),
    ),
  );
});

test('cube carries scaled 1..6 pips; d20 and d4 carry numeral faces and lego has no pips', () => {
  const cube = createSkinGeometry('cube');
  assert.deepEqual(
    cube.faces.map((face) => face.pipCount).sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6],
  );
  const meshPips = new Map();
  for (const [center, from, to] of triangles(cube)) {
    if (center[9] !== 1) continue;
    assert.equal(Math.hypot(center[10], center[11]), 0);
    for (const rim of [from, to]) {
      assert.ok(Math.abs(Math.hypot(rim[10], rim[11]) - 1) < 1e-6);
    }
    meshPips.set(pointKey(position(center)), center);
  }
  assert.equal(meshPips.size, 21);
  assert.equal(cube.pipCount, 21);
  for (const face of cube.faces) {
    const { normal: surfaceNormal, pipCenters, pipCount, pipRadius } = face;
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
    }
    const opposite = cube.faces.find((other) => dot(other.normal, surfaceNormal) < -0.999999);
    assert.equal(pipCount + opposite.pipCount, 7);
  }
  const smallCube = createSkinGeometry('cube', { pipScale: 0.7 });
  const largeCube = createSkinGeometry('cube', { pipScale: 1.35 });
  assert.equal(smallCube.pipCount, 21);
  assert.equal(largeCube.pipCount, 21);
  assert.ok(Math.abs(smallCube.faces[0].pipRadius / cube.faces[0].pipRadius - 0.7) < 1e-6);
  assert.ok(Math.abs(largeCube.faces[0].pipRadius / cube.faces[0].pipRadius - 1.35) < 1e-6);

  for (const [shape, count] of [['d20', 20]]) {
    const geometry = createSkinGeometry(shape);
    assert.equal(geometry.pipCount, 0);
    assert.deepEqual(
      geometry.faces.map((face) => face.value).sort((a, b) => a - b),
      Array.from({ length: count }, (_, index) => index + 1),
    );
    const body = [...triangles(geometry)].filter(([vertex]) => vertex[9] >= 10);
    assert.equal(body.length, count);
    for (const [index, face] of geometry.faces.entries()) {
      assert.ok(body[index].every((vertex) => vertex[9] === 10 + face.value - 1));
      const centroidU = body[index].reduce((sum, v) => sum + v[10], 0) / 3;
      const centroidV = body[index].reduce((sum, v) => sum + v[11], 0) / 3;
      assert.ok(Math.abs(centroidU - 0.5) < 1e-5);
      assert.ok(Math.abs(centroidV - 0.5) < 1e-5);
      if (shape === 'd20') {
        const opposite = geometry.faces.find((other) => dot(other.normal, face.normal) < -0.999999);
        assert.equal(face.value + opposite.value, count + 1);
      }
    }
  }

  // The d4 reads like a classic one: every face carries the numbers of its three corners,
  // each in its own corner region with its glyph centred towards that corner.
  const d4 = createSkinGeometry('d4');
  assert.equal(d4.pipCount, 0);
  const corners = new Map();
  for (const face of d4.faces) {
    assert.equal(new Set(face.values).size, 3);
    for (const [n, value] of face.values.entries()) {
      const key = pointKey(face.corners[n].map((v, axis) => v - face.normal[axis] * 0.085));
      if (corners.has(key)) assert.equal(corners.get(key), value);
      corners.set(key, value);
    }
  }
  assert.deepEqual([...corners.values()].sort(), [1, 2, 3, 4]);
  const numerals = [...triangles(d4)].filter(([vertex]) => vertex[9] >= 10);
  assert.equal(numerals.length, 4 * 3 * 2);
  for (const face of d4.faces) {
    const onFace = numerals.filter(([vertex]) => dot(normal(vertex), face.normal) > 0.999999);
    assert.equal(onFace.length, 6);
    assert.deepEqual(
      [...new Set(onFace.map(([vertex]) => vertex[9] - 9))].sort(),
      face.values.slice().sort(),
    );
  }

  const lego = createSkinGeometry('lego');
  assert.equal(lego.pipCount, 0);
  assert.equal(
    [...triangles(lego)].some(([vertex]) => vertex[9] !== 0),
    false,
  );
});

test('numeral SDF cell has positive values inside glyph and smooth falloff outside', () => {
  const size = 32;
  const alpha = new Uint8Array(size * size);
  for (let y = 10; y < 22; y++) {
    for (let x = 10; x < 22; x++) alpha[y * size + x] = 255;
  }
  const sdf = buildNumeralSdfCell(alpha, size, 8);
  assert.ok(sdf[16 * size + 16] > 200);
  assert.ok(sdf[0] < 30);
  assert.ok(sdf[10 * size + 10] >= 120 && sdf[10 * size + 10] <= 170);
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

test('the LEGO die is four crosswise bricks with four stud caps and hollow tubed undersides', () => {
  const geometry = createSkinGeometry('lego');
  assert.equal(geometry.componentCount, 4);
  assert.equal(geometry.studCount, 4);
  const body = [...triangles(geometry)].filter(([vertex]) => vertex[9] === 0);
  const outer = body
    .flat()
    .map(position)
    .filter(([x, , z]) => Math.max(Math.abs(x), Math.abs(z)) > 0.37);
  const top = geometry.bounds.max[1];
  const brickTop = top - 0.084;
  const middle = (geometry.bounds.min[1] + brickTop) / 2;
  const lower = outer.filter(([, y]) => y < middle).map(([, y]) => y);
  const upper = outer.filter(([, y]) => y > middle).map(([, y]) => y);
  assert.ok(Math.max(...lower) - Math.min(...lower) > 0.3);
  assert.ok(Math.max(...upper) - Math.min(...upper) > 0.3);
  assert.ok(Math.min(...upper) - Math.max(...lower) > 0.01);

  assert.ok(top - brickTop > 0.08);
  const caps = body.filter((triangle) => triangle.every((vertex) => vertex[1] === top));
  assert.deepEqual(
    new Set(caps.map(([center]) => pointKey([center[0], center[2]]))),
    new Set(['-200000,-200000', '-200000,200000', '200000,-200000', '200000,200000']),
  );
  // Underneath, each lower brick is hollow like the real thing: a roof facing down high inside
  // it, and a tube standing in the middle between the studs of a piece below.
  const bottom = geometry.bounds.min[1],
    roofs = body.filter((triangle) =>
      triangle.every((vertex) => Math.abs(vertex[1] - bottom - 0.3) < 1e-6 && vertex[4] < -0.999),
    );
  assert.ok(roofs.length >= 4);
  const tubeFeet = body
    .filter((triangle) =>
      triangle.every(
        (vertex) =>
          Math.abs(vertex[1] - bottom) < 1e-6 &&
          vertex[4] < -0.999 &&
          Math.hypot(vertex[0], Math.abs(vertex[2]) - 0.2035) < 0.09,
      ),
    )
    .flat()
    .map(position);
  for (const side of [-1, 1]) {
    const foot = tubeFeet.filter(([, , z]) => Math.sign(z) === side),
      radii = foot.map(([x, , z]) => Math.hypot(x, z - side * 0.2035));
    assert.ok(foot.length > 0);
    // Its wall stays clear of the studs of a piece below at x = ±0.2.
    assert.ok(Math.max(...radii) < 0.2 - 0.114);
    assert.ok(Math.min(...radii) > 0.03);
  }
  // Each layer's two bricks lie crosswise to the other layer's.
  const lowerSeam = outer.filter(
      ([x, y, z]) => y < middle && Math.abs(z) < 0.01 && Math.abs(x) > 0.37,
    ),
    upperSeam = outer.filter(([x, y, z]) => y > middle && y < brickTop && Math.abs(x) < 0.01);
  assert.ok(lowerSeam.length > 0 && upperSeam.length > 0);
});
