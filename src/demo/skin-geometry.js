import { cross, dot, normalize } from '../renderer/math.js';
import { box } from '../renderer/mesh.js';

export const SKIN_VERTEX_STRIDE = 12;

const WHITE = [1, 1, 1];
const UP = [0, 1, 0];
const BODY = 0;
const PIP = 1;
const PIP_LIFT = 0.0015;
const cache = new Map();

const CUBE_FACES = [
  { normal: [0, 1, 0], right: [1, 0, 0], pipCount: 1 },
  { normal: [0, 0, 1], right: [1, 0, 0], pipCount: 2 },
  { normal: [1, 0, 0], right: [0, 0, 1], pipCount: 3 },
  { normal: [-1, 0, 0], right: [0, 0, 1], pipCount: 4 },
  { normal: [0, 0, -1], right: [1, 0, 0], pipCount: 5 },
  { normal: [0, -1, 0], right: [1, 0, 0], pipCount: 6 },
];

const ICOSAHEDRON_FACES = [
  [0, 11, 5],
  [0, 5, 1],
  [0, 1, 7],
  [0, 7, 10],
  [0, 10, 11],
  [1, 5, 9],
  [5, 11, 4],
  [11, 10, 2],
  [10, 7, 6],
  [7, 1, 8],
  [3, 9, 4],
  [3, 4, 2],
  [3, 2, 6],
  [3, 6, 8],
  [3, 8, 9],
  [4, 9, 5],
  [2, 4, 11],
  [6, 2, 10],
  [8, 6, 7],
  [9, 8, 1],
];

// Rows from the apex toward the base. Filling each row symmetrically keeps pips readable
// even on the busiest faces without burying them against the edges.
const PIP_ROWS = [
  [1],
  [2],
  [1, 2],
  [1, 3],
  [2, 3],
  [1, 2, 3],
  [1, 2, 4],
  [1, 3, 4],
  [2, 3, 4],
  [1, 2, 3, 4],
  [1, 2, 3, 5],
  [1, 2, 4, 5],
  [1, 3, 4, 5],
  [2, 3, 4, 5],
  [1, 2, 3, 4, 5],
  [1, 2, 3, 4, 6],
  [1, 2, 3, 5, 6],
  [1, 2, 4, 5, 6],
  [1, 3, 4, 5, 6],
  [2, 3, 4, 5, 6],
];

const difference = (a, b) => a.map((value, axis) => value - b[axis]);
const triangleNormal = ([a, b, c]) => normalize(cross(difference(b, a), difference(c, a)));
const RING_SEGMENTS = 16;
const ring = Array.from({ length: RING_SEGMENTS }, (_, index) => {
  const angle = (index * 2 * Math.PI) / RING_SEGMENTS;
  return [Math.cos(angle), Math.sin(angle)];
});

function vertex(mesh, position, normal, material, u = 0, v = 0) {
  mesh.push(...position, ...normal, ...WHITE, material, u, v);
}

function roundedBox(mesh, center, size, bevel) {
  const start = mesh.length;
  // The phase-block box already samples the edges and corners densely for smooth bevels.
  box(mesh, center, size, WHITE, bevel, 17, 6);
  for (let i = start + 9; i < mesh.length; i += SKIN_VERTEX_STRIDE) {
    mesh[i] = BODY;
    mesh[i + 1] = 0;
    mesh[i + 2] = 0;
  }
}

function facePoint(center, right, up, x, y) {
  return center.map((value, axis) => value + right[axis] * x + up[axis] * y);
}

function rectangularFaces(halfWidth, bottom, top, pipRadius, sideCenterOffset = 0) {
  const midY = (bottom + top) / 2;
  return CUBE_FACES.map(({ normal, right, pipCount }) => {
    const [nx, ny, nz] = normal;
    const center = [nx * halfWidth, ny === 0 ? midY : ny > 0 ? top : bottom, nz * halfWidth];
    const up = ny ? [0, 0, 1] : UP;
    const offsets = [];
    const spacing = 0.18;
    if (pipCount % 2) offsets.push([0, ny ? 0 : sideCenterOffset]);
    if (pipCount === 2 || pipCount === 3) offsets.push([-spacing, -spacing], [spacing, spacing]);
    if (pipCount >= 4) {
      offsets.push(
        [-spacing, -spacing],
        [spacing, spacing],
        [-spacing, spacing],
        [spacing, -spacing],
      );
    }
    if (pipCount === 6) offsets.push([-spacing, 0], [spacing, 0]);
    const pipCenters = offsets.map(([x, y]) => facePoint(center, right, up, x, y));
    return { normal, center, pipCount, pipRadius, pipCenters };
  });
}

function triangularFace(corners, pipCount) {
  const normal = triangleNormal(corners);
  const center = corners[0].map(
    (_, axis) => corners.reduce((sum, point) => sum + point[axis], 0) / 3,
  );
  // Rotate the row layout toward the highest corner where there is a clear up direction.
  const apex = corners.reduce((highest, point) => (point[1] > highest[1] ? point : highest));
  const up = normalize(difference(apex, center));
  const right = cross(up, normal);
  const edge = Math.hypot(...difference(corners[0], corners[1]));
  const height = (edge * Math.sqrt(3)) / 2;
  const rows = PIP_ROWS[pipCount - 1];
  const spacing = edge / (rows.at(-1) + 0.9);
  const rowSpacing = (spacing * Math.sqrt(3)) / 2;
  const bottom = rows.length === 1 ? 0 : -height / 3 + edge * 0.11;
  const pipRadius = Math.min(spacing * 0.31, edge * 0.085, 0.068);
  const pipCenters = rows.flatMap((count, row) => {
    const y = bottom + (rows.length - row - 1) * rowSpacing;
    return Array.from({ length: count }, (_, column) =>
      facePoint(center, right, up, (column - (count - 1) / 2) * spacing, y),
    );
  });
  return { corners, normal, center, pipCount, pipRadius, pipCenters };
}

function addPips(mesh, { normal, pipRadius, pipCenters }) {
  const right = normalize(cross(Math.abs(normal[1]) > 0.9 ? [0, 0, 1] : UP, normal));
  const up = cross(normal, right);
  for (const point of pipCenters) {
    const center = point.map((value, axis) => value + normal[axis] * PIP_LIFT);
    const outer = ring.map(([x, y]) => facePoint(center, right, up, x * pipRadius, y * pipRadius));
    for (let i = 0; i < outer.length; i++) {
      const next = (i + 1) % outer.length;
      vertex(mesh, center, normal, PIP);
      vertex(mesh, outer[i], normal, PIP, ...ring[i]);
      vertex(mesh, outer[next], normal, PIP, ...ring[next]);
    }
  }
}

function polyhedralBody(mesh, points, indices, values) {
  return indices.map(([i, j, k], faceIndex) => {
    const corners = [points[i], points[j], points[k]];
    if (dot(triangleNormal(corners), corners[0]) < 0) corners.reverse();
    const face = triangularFace(corners, values[faceIndex]);
    for (const point of corners) vertex(mesh, point, face.normal, BODY);
    return face;
  });
}

function icosahedron(mesh) {
  const phi = (1 + Math.sqrt(5)) / 2;
  const points = [
    [-1, phi, 0],
    [1, phi, 0],
    [-1, -phi, 0],
    [1, -phi, 0],
    [0, -1, phi],
    [0, 1, phi],
    [0, -1, -phi],
    [0, 1, -phi],
    [phi, 0, -1],
    [phi, 0, 1],
    [-phi, 0, -1],
    [-phi, 0, 1],
  ];
  const support = ICOSAHEDRON_FACES[0].map((index) => points[index]);
  const up = triangleNormal(support).map((v) => -v);
  const right = normalize(difference(support[1], support[0]));
  const forward = cross(right, up);
  const radius = 0.49 / Math.hypot(1, phi);
  const rotated = points.map((point) =>
    [right, up, forward].map((axis) => dot(axis, point) * radius),
  );
  // Opposite faces sum to 21. The support triangle is one, making twenty visible on top.
  const values = [1, 19, 3, 17, 5, 15, 7, 13, 9, 11, 4, 18, 2, 20, 16, 12, 10, 6, 14, 8];
  return polyhedralBody(mesh, rotated, ICOSAHEDRON_FACES, values);
}

function tetrahedron(mesh) {
  const radius = 0.485;
  const halfHeight = (radius * Math.SQRT2) / 2;
  const halfWidth = (radius * Math.sqrt(3)) / 2;
  const points = [
    [0, -halfHeight, -radius],
    [-halfWidth, -halfHeight, radius / 2],
    [halfWidth, -halfHeight, radius / 2],
    [0, halfHeight, 0],
  ];
  const indices = [
    [0, 1, 2],
    [0, 3, 1],
    [1, 3, 2],
    [2, 3, 0],
  ];
  return polyhedralBody(mesh, points, indices, [1, 2, 4, 3]);
}

function stud(mesh, x, y, z, height) {
  const radius = 0.114;
  const bevel = Math.min(height / 4, 0.012);
  const tiers = [
    [radius, y - 0.002],
    [radius, y + height - bevel],
    [radius - bevel, y + height],
  ];
  const vertices = tiers.map(([r, level]) => ring.map(([u, v]) => [x + u * r, level, z - v * r]));
  const normals = ring.map(([u, v]) => [u, 0, -v]);
  for (let tier = 0; tier < tiers.length - 1; tier++) {
    const bottom = vertices[tier];
    const top = vertices[tier + 1];
    for (let i = 0; i < ring.length; i++) {
      const next = (i + 1) % ring.length;
      const topNormal = tier === 0 ? normals[i] : UP;
      const nextTopNormal = tier === 0 ? normals[next] : UP;
      vertex(mesh, bottom[i], normals[i], BODY);
      vertex(mesh, bottom[next], normals[next], BODY);
      vertex(mesh, top[next], nextTopNormal, BODY);
      vertex(mesh, bottom[i], normals[i], BODY);
      vertex(mesh, top[next], nextTopNormal, BODY);
      vertex(mesh, top[i], topNormal, BODY);
    }
  }
  for (let i = 0; i < ring.length; i++) {
    vertex(mesh, [x, y + height, z], UP, BODY);
    vertex(mesh, vertices[2][i], UP, BODY);
    vertex(mesh, vertices[2][(i + 1) % ring.length], UP, BODY);
  }
}

function bricks(mesh) {
  const width = 0.8;
  const height = 0.35;
  const seam = 0.014;
  const studHeight = 0.084;
  const totalHeight = 2 * height + seam + studHeight;
  const bottom = -totalHeight / 2;
  const top = totalHeight / 2 - studHeight;
  const size = [width, height, width];
  roundedBox(mesh, [0, bottom + height / 2, 0], size, 0.021);
  roundedBox(mesh, [0, top - height / 2, 0], size, 0.021);
  for (const x of [-0.2, 0.2]) {
    for (const z of [-0.2, 0.2]) {
      stud(mesh, x, bottom + height, z, seam + 0.005);
      stud(mesh, x, top, z, studHeight);
    }
  }
  return rectangularFaces(width / 2, bottom, top, 0.049, 0.09);
}

function cube(mesh) {
  roundedBox(mesh, [0, 0, 0], [0.8, 0.8, 0.8], 0.095);
  return rectangularFaces(0.4, -0.4, 0.4, 0.057);
}

const shapes = new Map([
  ['cube', cube],
  ['d20', icosahedron],
  ['d4', tetrahedron],
  ['lego', bricks],
]);

export function createSkinGeometry(shape) {
  if (cache.has(shape)) return cache.get(shape);
  const build = shapes.get(shape);
  if (!build) throw new RangeError(`Unknown skin shape: ${shape}`);

  const mesh = [];
  const faces = build(mesh);
  const bodyVertexCount = mesh.length / SKIN_VERTEX_STRIDE;
  for (const face of faces) addPips(mesh, face);

  const vertices = new Float32Array(mesh);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vertices.length; i += SKIN_VERTEX_STRIDE) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], vertices[i + axis]);
      max[axis] = Math.max(max[axis], vertices[i + axis]);
    }
  }
  const geometry = {
    vertices,
    vertexCount: vertices.length / SKIN_VERTEX_STRIDE,
    bodyVertexCount,
    faces,
    faceCount: faces.length,
    pipCount: faces.reduce((count, face) => count + face.pipCount, 0),
    componentCount: shape === 'lego' ? 2 : 1,
    studCount: shape === 'lego' ? 4 : 0,
    bounds: { min, max },
    minY: min[1],
  };
  cache.set(shape, geometry);
  return geometry;
}
