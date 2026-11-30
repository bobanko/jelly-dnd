import { cross, dot, normalize } from '../renderer/math.js';
import { box } from '../renderer/mesh.js';
import { MEEPLE_HALF_DEPTH, meepleOutline, pawnProfile } from '../world/figures.js';

export { meepleOutline, pawnProfile };

export const SKIN_VERTEX_STRIDE = 12;

const WHITE = [1, 1, 1];
const UP = [0, 1, 0];
const BODY = 0;
const PIP = 1;
const NUMERAL_BASE = 10;
const PIP_LIFT = 0.0015;
const CUBE_BASE_PIP_RADIUS = 0.057;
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

function faceBasis(normal) {
  const ref = Math.abs(normal[1]) >= 0.99 ? [0, 0, normal[1] > 0 ? -1 : 1] : UP;
  const proj = dot(ref, normal);
  const up = normalize(ref.map((v, axis) => v - normal[axis] * proj));
  const right = normalize(cross(up, normal));
  return { right, up };
}

function triangularFace(corners, value) {
  const normal = triangleNormal(corners);
  const center = corners[0].map(
    (_, axis) => corners.reduce((sum, point) => sum + point[axis], 0) / 3,
  );
  const { right, up } = faceBasis(normal);
  const edge = Math.hypot(...difference(corners[0], corners[1]));
  const inradius = edge / (2 * Math.sqrt(3));
  const boxHalf = inradius * 1.05;
  const uvs = corners.map((point) => {
    const rel = difference(point, center);
    return [0.5 + dot(rel, right) / (2 * boxHalf), 0.5 - dot(rel, up) / (2 * boxHalf)];
  });
  return { corners, normal, center, value, pipCount: 0, pipCenters: [], uvs };
}

// A D4 face split into three corner regions, each carrying its corner's number near the
// corner and upright towards it, as on a classic tetrahedral die.
const D4_NUMERAL_AT = 0.42,
  D4_NUMERAL_HALF = 0.54;
function cornerNumerals(mesh, corners, normal, values) {
  const center = corners[0].map(
    (_, axis) => (corners[0][axis] + corners[1][axis] + corners[2][axis]) / 3,
  );
  const mid = (a, b) => a.map((v, axis) => (v + b[axis]) / 2);
  corners.forEach((corner, n) => {
    const toCorner = difference(corner, center),
      reach = Math.hypot(...toCorner),
      up = normalize(toCorner),
      right = normalize(cross(up, normal)),
      glyph = center.map((v, axis) => v + toCorner[axis] * D4_NUMERAL_AT),
      half = reach * D4_NUMERAL_HALF,
      material = NUMERAL_BASE + values[n] - 1,
      uv = (point) => {
        const rel = difference(point, glyph);
        return [0.5 + dot(rel, right) / (2 * half), 0.5 - dot(rel, up) / (2 * half)];
      },
      next = mid(corner, corners[(n + 1) % 3]),
      previous = mid(corners[(n + 2) % 3], corner);
    for (const [a, b, c] of [
      [corner, next, center],
      [corner, center, previous],
    ])
      for (const point of [a, b, c]) vertex(mesh, point, normal, material, ...uv(point));
  });
}

function addPips(mesh, { normal, pipRadius, pipCenters }) {
  if (!pipCenters?.length) return;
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
    let corners = [points[i], points[j], points[k]];
    if (dot(triangleNormal(corners), corners[0]) < 0)
      corners = [corners[0], corners[2], corners[1]];
    const face = triangularFace(corners, values[faceIndex]);
    const material = NUMERAL_BASE + face.value - 1;
    corners.forEach((point, cornerIndex) =>
      vertex(mesh, point, face.normal, material, ...face.uvs[cornerIndex]),
    );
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
  const radius = 0.5;
  const halfHeight = (radius * Math.SQRT2) / 2;
  const halfWidth = (radius * Math.sqrt(3)) / 2;
  const bevel = 0.085;
  const steps = 8;
  const points = [
    [0, -halfHeight, -radius],
    [-halfWidth, -halfHeight, radius / 2],
    [halfWidth, -halfHeight, radius / 2],
    [0, halfHeight, 0],
  ];
  const centroid = [0, -halfHeight / 2, 0];
  const indices = [
    [0, 1, 2],
    [0, 3, 1],
    [1, 3, 2],
    [2, 3, 0],
  ];
  // Classic D4 numbering: a number per corner, read at the top. The apex shows 4 at rest.
  const values = [1, 2, 3, 4];

  const faces = indices.map(([i, j, k]) => {
    let order = [i, j, k];
    if (dot(triangleNormal(order.map((n) => points[n])), difference(points[i], centroid)) < 0) {
      order = [i, k, j];
    }
    const corners = order.map((n) => points[n]);
    const normal = triangleNormal(corners);
    const outerCorners = corners.map((p) => p.map((v, axis) => v + normal[axis] * bevel));
    const cornerValues = order.map((n) => values[n]);
    cornerNumerals(mesh, outerCorners, normal, cornerValues);
    return {
      corners: outerCorners,
      normal,
      values: cornerValues,
      pipCount: 0,
      pipCenters: [],
      vertexIndices: new Set(order),
    };
  });

  const capPoint = (origin, n) => origin.map((v, axis) => v + n[axis] * bevel);
  const lerpNormal = (na, nb, t) => normalize(na.map((v, axis) => v * (1 - t) + nb[axis] * t));

  // Six cylindrical edge fillets connecting the pairs of flat faces.
  for (let a = 0; a < 4; a++) {
    for (let b = a + 1; b < 4; b++) {
      const adjacent = faces.filter((f) => f.vertexIndices.has(a) && f.vertexIndices.has(b));
      let n1 = adjacent[0].normal;
      let n2 = adjacent[1].normal;
      const midNormal = normalize(n1.map((v, axis) => v + n2[axis]));
      const edgeDir = difference(points[b], points[a]);
      if (dot(cross(edgeDir, difference(n2, n1)), midNormal) < 0) [n1, n2] = [n2, n1];
      for (let s = 0; s < steps; s++) {
        const na = lerpNormal(n1, n2, s / steps);
        const nb = lerpNormal(n1, n2, (s + 1) / steps);
        const pA = capPoint(points[a], na);
        const pB = capPoint(points[b], na);
        const pC = capPoint(points[b], nb);
        const pD = capPoint(points[a], nb);
        vertex(mesh, pA, na, BODY);
        vertex(mesh, pB, na, BODY);
        vertex(mesh, pC, nb, BODY);
        vertex(mesh, pA, na, BODY);
        vertex(mesh, pC, nb, BODY);
        vertex(mesh, pD, nb, BODY);
      }
    }
  }

  // Four spherical corner caps where three edge fillets meet.
  for (let v = 0; v < 4; v++) {
    const adjacent = faces.filter((f) => f.vertexIndices.has(v));
    let [na, nb, nc] = adjacent.map((f) => f.normal);
    if (dot(cross(difference(nb, na), difference(nc, na)), difference(points[v], centroid)) < 0) {
      [nb, nc] = [nc, nb];
    }
    const cornerNormal = (i, j) => {
      const k = steps - i - j;
      return normalize([0, 1, 2].map((axis) => i * na[axis] + j * nb[axis] + k * nc[axis]));
    };
    for (let i = 0; i < steps; i++) {
      for (let j = 0; j < steps - i; j++) {
        const n00 = cornerNormal(i, j);
        const n10 = cornerNormal(i + 1, j);
        const n01 = cornerNormal(i, j + 1);
        vertex(mesh, capPoint(points[v], n00), n00, BODY);
        vertex(mesh, capPoint(points[v], n10), n10, BODY);
        vertex(mesh, capPoint(points[v], n01), n01, BODY);
        if (i + j <= steps - 2) {
          const n11 = cornerNormal(i + 1, j + 1);
          vertex(mesh, capPoint(points[v], n10), n10, BODY);
          vertex(mesh, capPoint(points[v], n11), n11, BODY);
          vertex(mesh, capPoint(points[v], n01), n01, BODY);
        }
      }
    }
  }

  return faces;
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

// The underside of a 1×2 brick as on the real thing: a hollow shell whose walls take the
// studs of a piece below, and between those studs a small tube that holds them apart.
const WALL = 0.06,
  ROOF = 0.05,
  TUBE_OUTER = 0.082,
  TUBE_INNER = 0.05;
function hollowUnderside(mesh, center, size, bevel) {
  const [cx, cy, cz] = center,
    bottom = cy - size[1] / 2,
    ceiling = cy + size[1] / 2 - ROOF,
    down = [0, -1, 0],
    // A rectangle around the centre, inset from the brick's faces; corners counter-clockwise
    // seen from below.
    rect = (inset, y) => {
      const x = size[0] / 2 - inset,
        z = size[2] / 2 - inset;
      return [
        [cx - x, y, cz - z],
        [cx + x, y, cz - z],
        [cx + x, y, cz + z],
        [cx - x, y, cz + z],
      ];
    },
    outline = rect(bevel, bottom),
    inner = rect(WALL, bottom),
    roof = rect(WALL, ceiling),
    flat = (points) => points.map((p) => [p, down]);
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4,
      // The inner wall's normal points back into the cavity.
      along = difference(inner[next], inner[i]),
      inward = normalize([-along[2], 0, along[0]]),
      toCenter = difference([cx, bottom, cz], inner[i]);
    const facing = dot(inward, toCenter) > 0 ? inward : inward.map((v) => -v);
    quad(mesh, ...flat([outline[i], outline[next], inner[next], inner[i]]));
    quad(mesh, [inner[i], facing], [inner[next], facing], [roof[next], facing], [roof[i], facing]);
  }
  quad(mesh, ...flat(roof));
  // The tube: its outer wall, the ring it stands on and the bore, open up to the roof.
  const circle = (radius, y) => ring.map(([u, v]) => [cx + u * radius, y, cz - v * radius]);
  const outerFoot = circle(TUBE_OUTER, bottom),
    outerHead = circle(TUBE_OUTER, ceiling),
    innerFoot = circle(TUBE_INNER, bottom),
    innerHead = circle(TUBE_INNER, ceiling);
  for (let i = 0; i < ring.length; i++) {
    const next = (i + 1) % ring.length,
      out = ([u, v]) => [u, 0, -v],
      back = ([u, v]) => [-u, 0, v];
    quad(
      mesh,
      [outerFoot[i], out(ring[i])],
      [outerFoot[next], out(ring[next])],
      [outerHead[next], out(ring[next])],
      [outerHead[i], out(ring[i])],
    );
    quad(mesh, ...flat([outerFoot[i], outerFoot[next], innerFoot[next], innerFoot[i]]));
    quad(
      mesh,
      [innerFoot[i], back(ring[i])],
      [innerFoot[next], back(ring[next])],
      [innerHead[next], back(ring[next])],
      [innerHead[i], back(ring[i])],
    );
  }
}

// One 1×2 brick. A bottom brick leaves out the flat of its underside and is hollow there.
function brick(mesh, center, size, bevel, hollow) {
  const from = mesh.length;
  roundedBox(mesh, center, size, bevel);
  if (!hollow) return;
  const kept = [];
  for (let t = from; t < mesh.length; t += SKIN_VERTEX_STRIDE * 3) {
    const flat = [0, 1, 2].every((k) => mesh[t + k * SKIN_VERTEX_STRIDE + 4] < -0.9999);
    if (!flat) kept.push(...mesh.slice(t, t + SKIN_VERTEX_STRIDE * 3));
  }
  mesh.length = from;
  mesh.push(...kept);
  hollowUnderside(mesh, center, size, bevel);
}

// Two layers of two 2×1 bricks, laid crosswise like masonry: the lower pair runs along x,
// the upper along z. Studs on top and between the layers, hollow undersides with tubes below.
const LEGO_BRICKS = 4;
function bricks(mesh) {
  const width = 0.8;
  const height = 0.35;
  const seam = 0.014;
  const studHeight = 0.084;
  const bevel = 0.021;
  const totalHeight = 2 * height + seam + studHeight;
  const bottom = -totalHeight / 2;
  const top = totalHeight / 2 - studHeight;
  const depth = (width - seam) / 2;
  const offset = (depth + seam) / 2;
  for (const side of [-1, 1]) {
    brick(mesh, [0, bottom + height / 2, side * offset], [width, height, depth], bevel, true);
    brick(mesh, [side * offset, top - height / 2, 0], [depth, height, width], bevel, false);
  }
  for (const x of [-0.2, 0.2]) {
    for (const z of [-0.2, 0.2]) {
      stud(mesh, x, bottom + height, z, seam + 0.005);
      stud(mesh, x, top, z, studHeight);
    }
  }
  return [];
}

function cube(mesh, { pipScale = 1 } = {}) {
  roundedBox(mesh, [0, 0, 0], [0.8, 0.8, 0.8], 0.095);
  return rectangularFaces(0.4, -0.4, 0.4, CUBE_BASE_PIP_RADIUS * pipScale);
}

// A triangle whose winding faces along the average of its vertex normals.
function orientedTriangle(mesh, corners) {
  const [a, b, c] = corners,
    facing = triangleNormal([a[0], b[0], c[0]]),
    average = a[1].map((v, k) => v + b[1][k] + c[1][k]);
  const ordered = dot(facing, average) < 0 ? [a, c, b] : corners;
  for (const [position, normal] of ordered) vertex(mesh, position, normal, BODY);
}

function quad(mesh, a, b, c, d) {
  orientedTriangle(mesh, [a, b, c]);
  orientedTriangle(mesh, [a, c, d]);
}

// Ear clipping for a simple counter-clockwise polygon; returns index triples.
function triangulate(polygon) {
  const left = polygon.map((_, i) => i),
    triangles = [],
    cross2 = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]),
    inside = (p, a, b, c) => cross2(a, b, p) > 0 && cross2(b, c, p) > 0 && cross2(c, a, p) > 0;
  let guard = 0;
  while (left.length > 3 && guard++ < 10000) {
    let clipped = false;
    for (let i = 0; i < left.length; i++) {
      const ia = left[(i + left.length - 1) % left.length],
        ib = left[i],
        ic = left[(i + 1) % left.length],
        [a, b, c] = [polygon[ia], polygon[ib], polygon[ic]];
      if (cross2(a, b, c) <= 1e-9) continue;
      if (left.some((k) => k !== ia && k !== ib && k !== ic && inside(polygon[k], a, b, c)))
        continue;
      triangles.push([ia, ib, ic]);
      left.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (left.length === 3) triangles.push(left.slice());
  return triangles;
}

// Cuts the small loops an inward offset ties at corners tighter than the offset: where two
// nearby edges cross, the points between them go and the crossing takes their place.
export function removeLoops(polygon, reach = 40) {
  const p = polygon.slice(),
    cross2 = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  for (let i = 0; i < p.length; i++)
    for (let step = 2; step < Math.min(reach, p.length - 1); step++) {
      const j = (i + step) % p.length,
        a = p[i],
        b = p[(i + 1) % p.length],
        c = p[j],
        d = p[(j + 1) % p.length],
        d1 = cross2(a, b, c),
        d2 = cross2(a, b, d);
      if (d1 * d2 >= 0 || cross2(c, d, a) * cross2(c, d, b) >= 0) continue;
      const t = d1 / (d1 - d2),
        hit = [c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t];
      // Replace the points after a up to c with the crossing (wrapping round the start).
      const from = (i + 1) % p.length;
      if (from <= j) p.splice(from, j - from + 1, hit);
      else {
        p.splice(from);
        p.splice(0, j + 1);
        p.push(hit);
      }
      i = -1;
      break;
    }
  return p;
}

// Meeple: the board-game figure's outline (see world/figures.js), extruded to a chunky slab
// with rounded edges. The skull sits in its chest, the bones in its hips.
const MEEPLE_BEVEL = 0.06,
  MEEPLE_ROUNDING = 6;
function meeple(mesh) {
  const outline = meepleOutline(),
    count = outline.length,
    normals2 = outline.map((p, i) => {
      const prev = outline[(i + count - 1) % count],
        next = outline[(i + 1) % count],
        tangent = [next[0] - prev[0], next[1] - prev[1]],
        length = Math.hypot(...tangent) || 1;
      return [tangent[1] / length, -tangent[0] / length];
    }),
    core = MEEPLE_HALF_DEPTH - MEEPLE_BEVEL;
  // Rings from the side wall (angle 0) round the edge onto the flat face (angle π/2).
  const ring = (side, step) => {
    const angle = (step / MEEPLE_ROUNDING) * (Math.PI / 2),
      inset = MEEPLE_BEVEL * (1 - Math.cos(angle));
    return outline.map((p, i) => [
      [
        p[0] - normals2[i][0] * inset,
        p[1] - normals2[i][1] * inset,
        side * (core + MEEPLE_BEVEL * Math.sin(angle)),
      ],
      [normals2[i][0] * Math.cos(angle), normals2[i][1] * Math.cos(angle), side * Math.sin(angle)],
    ]);
  };
  const strips = [];
  for (let step = MEEPLE_ROUNDING; step >= 0; step--) strips.push(ring(-1, step));
  for (let step = 0; step <= MEEPLE_ROUNDING; step++) strips.push(ring(1, step));
  for (let s = 0; s + 1 < strips.length; s++)
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      quad(mesh, strips[s][i], strips[s][j], strips[s + 1][j], strips[s + 1][i]);
    }
  for (const side of [-1, 1]) {
    const z = side * MEEPLE_HALF_DEPTH,
      normal = [0, 0, side],
      face = removeLoops(ring(side, MEEPLE_ROUNDING).map(([p]) => [p[0], p[1]]));
    for (const [a, b, c] of triangulate(face))
      orientedTriangle(mesh, [
        [[...face[a], z], normal],
        [[...face[b], z], normal],
        [[...face[c], z], normal],
      ]);
  }
  return [];
}

// Pawn: a chess pawn turned on a lathe, its wide bell roomy enough for the skull.
const PAWN_SEGMENTS = 40;
function pawn(mesh) {
  const profile = pawnProfile(),
    normals2 = profile.map((p, i) => {
      if (i === 0) return [0, -1];
      if (i === profile.length - 1) return [0, 1];
      const prev = profile[i - 1],
        next = profile[i + 1],
        tangent = [next[0] - prev[0], next[1] - prev[1]],
        length = Math.hypot(...tangent) || 1;
      return [tangent[1] / length, -tangent[0] / length];
    });
  const around = Array.from({ length: PAWN_SEGMENTS + 1 }, (_, k) => {
    const angle = (k / PAWN_SEGMENTS) * 2 * Math.PI;
    return [Math.cos(angle), Math.sin(angle)];
  });
  const point = (i, [c, s]) => [
    [profile[i][0] * c, profile[i][1], profile[i][0] * s],
    normalize([normals2[i][0] * c, normals2[i][1], normals2[i][0] * s]),
  ];
  for (let i = 0; i + 1 < profile.length; i++) {
    // The flat underside keeps a straight down normal up to its rim.
    const flat = i === 0;
    for (let k = 0; k < PAWN_SEGMENTS; k++) {
      const a = point(i, around[k]),
        b = point(i, around[k + 1]),
        c = point(i + 1, around[k + 1]),
        d = point(i + 1, around[k]);
      if (flat) for (const v of [a, b, c, d]) v[1] = [0, -1, 0];
      if (profile[i][0] < 1e-6) orientedTriangle(mesh, [a, c, d]);
      else if (profile[i + 1][0] < 1e-6) orientedTriangle(mesh, [a, b, c]);
      else quad(mesh, a, b, c, d);
    }
  }
  return [];
}

const shapes = new Map([
  ['cube', cube],
  ['d20', icosahedron],
  ['d4', tetrahedron],
  ['lego', bricks],
  ['meeple', meeple],
  ['pawn', pawn],
]);

export function createSkinGeometry(shape, options = {}) {
  const pipScale = shape === 'cube' ? (options.pipScale ?? 1) : 1;
  const key = shape === 'cube' && pipScale !== 1 ? `${shape}:${pipScale}` : shape;
  if (cache.has(key)) return cache.get(key);
  const build = shapes.get(shape);
  if (!build) throw new RangeError(`Unknown skin shape: ${shape}`);

  const mesh = [];
  const faces = build(mesh, { pipScale });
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
    componentCount: shape === 'lego' ? LEGO_BRICKS : 1,
    studCount: shape === 'lego' ? 4 : 0,
    bounds: { min, max },
    minY: min[1],
  };
  cache.set(key, geometry);
  return geometry;
}
