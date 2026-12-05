import { cross, dot, normalize } from '../math.js';
import { createSkinGeometry, SKIN_VERTEX_STRIDE } from '../../demo/skin-geometry.js';
import { GRID_SHAPES, shapeSpec } from '../../world/soft-body.js';
function boxCorners(b, hx, minY, maxY, hz, cy = 0) {
  const points = [];
  for (let y = 0; y < 2; y++)
    for (let z = 0; z < 2; z++)
      for (let x = 0; x < 2; x++) {
        if (b.center && b.axes) {
          const signs = [x ? hx : -hx, (y ? maxY : minY) + cy, z ? hz : -hz];
          points.push(
            b.center.map(
              (value, axis) =>
                value +
                b.axes.reduce(
                  (sum, direction, localAxis) => sum + direction[axis] * signs[localAxis],
                  0,
                ),
            ),
          );
        } else
          points.push([b.x + (x ? 1 : -1) * hx, (y ? maxY : minY) + cy, b.z + (z ? 1 : -1) * hz]);
      }
  return points;
}
function pushBoxEdges(data, points, c) {
  for (let i = 0; i < 8; i++)
    for (const bit of [1, 2, 4])
      if (!(i & bit)) data.push(...points[i], ...c, ...points[i | bit], ...c);
}
// Debug collider colours by kind; the editor's placement ghosts use them too.
export const COLLIDER_COLORS = {
  floor: [0.12, 0.65, 1],
  block: [0.22, 0.75, 1],
  wall: [0.8, 0.88, 0.95],
  lift: [1, 0.65, 0.04],
  bridge: [1, 0.7, 0.2],
  conveyor: [0.7, 0.9, 0.3],
  spikes: [1, 0.1, 0.12],
  portal: [0.85, 0.2, 1],
  jelly: [0.25, 1, 0.55],
  crate: [1, 0.52, 0.12],
  torch: [1, 0.35, 0.08],
  plate: [1, 0.82, 0.18],
  goal: [0.2, 1, 0.9],
  pickup: [0.95, 0.45, 1],
};
export function colliderLines(boxes) {
  const data = [],
    colors = COLLIDER_COLORS;
  for (const b of boxes) {
    const c = colors[b.kind] || colors.wall;
    if (b.colliderVertices && b.colliderEdges && b.center && b.axes) {
      const worldPts = b.colliderVertices.map((local) =>
        b.center.map(
          (value, axis) =>
            value +
            b.axes.reduce(
              (sum, direction, localAxis) => sum + direction[axis] * local[localAxis],
              0,
            ),
        ),
      );
      for (const [i, j] of b.colliderEdges) data.push(...worldPts[i], ...c, ...worldPts[j], ...c);
      continue;
    }
    if (b.shape === 'lego' && b.center && b.axes) {
      pushBoxEdges(data, boxCorners(b, 0.4, -0.399, 0.315, 0.4), c);
      for (const sx of [-0.2, 0.2])
        for (const sz of [-0.2, 0.2]) {
          const stud = {
            center: b.center.map(
              (value, axis) => value + b.axes[0][axis] * sx + b.axes[2][axis] * sz,
            ),
            axes: b.axes,
          };
          pushBoxEdges(data, boxCorners(stud, 0.114, 0.315, 0.399, 0.114), c);
        }
      continue;
    }
    const points =
      b.center && b.axes && b.halfSize
        ? boxCorners(b, b.halfSize[0], -b.halfSize[1], b.halfSize[1], b.halfSize[2])
        : boxCorners(b, b.halfX ?? b.half, b.minY, b.maxY, b.halfZ ?? b.half);
    pushBoxEdges(data, points, c);
  }
  return new Float32Array(data);
}
// Collider edges (from colliderLines) with each vertex's distance along its edge appended:
// seven floats per vertex, for dashed drawing.
export function dashedLines(lines) {
  const count = lines.length / 6,
    out = new Float32Array(count * 7);
  for (let v = 0; v < count; v += 2) {
    const a = v * 6,
      b = a + 6;
    out.set(lines.subarray(a, b), v * 7);
    out.set(lines.subarray(b, b + 6), v * 7 + 7);
    out[v * 7 + 13] = Math.hypot(
      lines[b] - lines[a],
      lines[b + 1] - lines[a + 1],
      lines[b + 2] - lines[a + 2],
    );
  }
  return out;
}
// The jelly's skin: a 15×15 vertex grid per face, rounded onto the lattice's rest box.
// radius: the rounded edges' radius. edgeSteps: grid intervals spent on each rounded band
// (0 spaces the grid evenly); the rest stay on the flat face. The vertex count is fixed.
export function surfaceBindings(soft, { radius = 0.085, edgeSteps = 0 } = {}) {
  const vertices = [],
    indices = [],
    steps = 14,
    half = soft.WIDTH / 2,
    flat = half - radius,
    coordinate = (i) => {
      if (!edgeSteps) return ((i / steps) * 2 - 1) * half;
      if (i <= edgeSteps) return -half + (i / edgeSteps) * radius;
      if (i >= steps - edgeSteps) return half - ((steps - i) / edgeSteps) * radius;
      return -flat + ((i - edgeSteps) / (steps - 2 * edgeSteps)) * 2 * flat;
    };
  for (const [axis, u, v, sign] of [
    [0, 1, 2, 1],
    [0, 1, 2, -1],
    [1, 2, 0, 1],
    [1, 2, 0, -1],
    [2, 0, 1, 1],
    [2, 0, 1, -1],
  ]) {
    const base = vertices.length / 12;
    for (let j = 0; j <= steps; j++)
      for (let i = 0; i <= steps; i++) {
        const p = [0, 0, 0];
        p[axis] = sign * half;
        p[u] = coordinate(i);
        p[v] = coordinate(j);
        const rest = soft.rounded(p, radius),
          core = p.map((x) => Math.max(-flat, Math.min(flat, x))),
          n = normalize(p.map((x, k) => x - core[k]));
        vertices.push(...p, 0, ...rest, 0, ...n, 0);
      }
    for (let j = 0; j < steps; j++)
      for (let i = 0; i < steps; i++) {
        const a = base + j * (steps + 1) + i,
          b = a + 1,
          c = a + steps + 1,
          d = c + 1;
        indices.push(...(sign > 0 ? [a, b, d, a, d, c] : [a, d, b, a, c, d]));
      }
  }
  return {
    vertices: new Float32Array(vertices),
    indices: new Uint32Array(indices),
    count: vertices.length / 12,
  };
}

function inverse3x3(a, b, c) {
  const r0 = cross(b, c),
    r1 = cross(c, a),
    r2 = cross(a, b),
    det = dot(a, r0) || 1;
  return [
    [r0[0] / det, r0[1] / det, r0[2] / det],
    [r1[0] / det, r1[1] / det, r1[2] / det],
    [r2[0] / det, r2[1] / det, r2[2] / det],
  ];
}

// Trilinear position inside a 4×4×4 lattice (x fastest) at param ∈ [0, 1]³.
function latticeAt(rest, param) {
  const cell = param.map((v) => Math.min(2, Math.max(0, Math.floor(v * 3)))),
    f = param.map((v, k) => v * 3 - cell[k]),
    out = [0, 0, 0];
  for (let z = 0; z < 2; z++)
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 2; x++) {
        const node = rest[cell[0] + x + 4 * (cell[1] + y + 4 * (cell[2] + z))],
          w = (x ? f[0] : 1 - f[0]) * (y ? f[1] : 1 - f[1]) * (z ? f[2] : 1 - f[2]);
        for (let k = 0; k < 3; k++) out[k] += node[k] * w;
      }
  return out;
}
// The lattice param whose trilinear rest position is `target` (Newton steps), so a vertex on
// a bent lattice follows its nodes exactly as they turn.
function latticeParam(rest, target, guess) {
  let p = guess.map((v) => Math.min(1, Math.max(0, v)));
  for (let step = 0; step < 30; step++) {
    const at = latticeAt(rest, p),
      error = at.map((v, k) => target[k] - v);
    if (Math.hypot(...error) < 1e-7) break;
    const h = 1e-4,
      columns = [0, 1, 2].map((k) => {
        const q = p.slice();
        q[k] = q[k] + h > 1 ? q[k] - h : q[k] + h;
        const sign = q[k] < p[k] ? -1 : 1;
        return latticeAt(rest, q).map((v, i) => ((v - at[i]) / h) * sign);
      }),
      // Solve J · delta = error by Cramer's rule (columns are dPosition/dParam).
      [a, b, c] = columns,
      det = (u, v, w) =>
        u[0] * (v[1] * w[2] - v[2] * w[1]) -
        v[0] * (u[1] * w[2] - u[2] * w[1]) +
        w[0] * (u[1] * v[2] - u[2] * v[1]),
      d = det(a, b, c);
    if (Math.abs(d) < 1e-12) break;
    const delta = [det(error, b, c) / d, det(a, error, c) / d, det(a, b, error) / d];
    p = p.map((v, k) => Math.min(1, Math.max(0, v + delta[k])));
  }
  return p;
}

export function customShapeBindings(shape, half = 0.38) {
  const geometry = createSkinGeometry(shape);
  const spec = shapeSpec(shape);
  const scale = shape === 'd4' ? 0.9 : 1;
  const yShift = -half - geometry.minY * scale;
  const count = geometry.vertexCount;
  const buffer = new ArrayBuffer(count * 80);
  const f32 = new Float32Array(buffer);
  const u32 = new Uint32Array(buffer);
  const restNodes = new Float32Array(65 * 4);
  spec.rest.forEach((p, i) => restNodes.set([...p, 0], i * 4));
  if (spec.boundsSize) restNodes.set([...spec.boundsSize, 0], 64 * 4);

  let d4Base = null,
    d4Inv = null;
  if (shape === 'd4') {
    const [r0, r1, r2, r3] = spec.skinTet.map((id) => spec.rest[id]);
    d4Base = r0;
    d4Inv = inverse3x3(
      r1.map((v, k) => v - r0[k]),
      r2.map((v, k) => v - r0[k]),
      r3.map((v, k) => v - r0[k]),
    );
  }

  for (let i = 0; i < count; i++) {
    const src = i * SKIN_VERTEX_STRIDE;
    const dst = i * 20;
    const x = geometry.vertices[src] * scale;
    const y = geometry.vertices[src + 1] * scale + yShift;
    const z = geometry.vertices[src + 2] * scale;
    const cx = x - spec.centerOffset[0];
    const cy = y - spec.centerOffset[1];
    const cz = z - spec.centerOffset[2];
    let p0 = 0,
      p1 = 0,
      p2 = 0,
      p3 = 0,
      mode = 0,
      t0 = 0,
      t1 = 0,
      t2 = 0,
      t3 = 0;

    const grid = GRID_SHAPES.has(shape);
    if (grid) {
      p0 = Math.max(0, Math.min(1, (cx - spec.boundsMin[0]) / spec.boundsSize[0]));
      p1 = Math.max(0, Math.min(1, (cy - spec.boundsMin[1]) / spec.boundsSize[1]));
      p2 = Math.max(0, Math.min(1, (cz - spec.boundsMin[2]) / spec.boundsSize[2]));
      if (spec.warped) [p0, p1, p2] = latticeParam(spec.rest, [cx, cy, cz], [p0, p1, p2]);
    } else if (shape === 'd20') {
      mode = 1;
      const faceBase = Math.floor(i / 3) * 3;
      const corners = [0, 1, 2].map((corner) => {
        const cSrc = (faceBase + corner) * SKIN_VERTEX_STRIDE;
        const px = geometry.vertices[cSrc] * scale - spec.centerOffset[0];
        const py = geometry.vertices[cSrc + 1] * scale + yShift - spec.centerOffset[1];
        const pz = geometry.vertices[cSrc + 2] * scale - spec.centerOffset[2];
        let best = 1,
          bestD2 = Infinity;
        for (let n = 1; n <= 12; n++) {
          const q = spec.rest[n],
            d2 = (px - q[0]) ** 2 + (py - q[1]) ** 2 + (pz - q[2]) ** 2;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = n;
          }
        }
        return best;
      });
      t0 = 0;
      t1 = corners[0];
      t2 = corners[1];
      t3 = corners[2];
      const localCorner = i % 3;
      p1 = localCorner === 0 ? 1 : 0;
      p2 = localCorner === 1 ? 1 : 0;
      p3 = localCorner === 2 ? 1 : 0;
    } else if (shape === 'd4') {
      mode = 1;
      [t0, t1, t2, t3] = spec.skinTet;
      const rel = [cx - d4Base[0], cy - d4Base[1], cz - d4Base[2]];
      p1 = dot(d4Inv[0], rel);
      p2 = dot(d4Inv[1], rel);
      p3 = dot(d4Inv[2], rel);
      p0 = 1 - p1 - p2 - p3;
    }

    f32[dst] = p0;
    f32[dst + 1] = p1;
    f32[dst + 2] = p2;
    f32[dst + 3] = p3;
    f32[dst + 4] = grid ? cx : x;
    f32[dst + 5] = grid ? cy : y;
    f32[dst + 6] = grid ? cz : z;
    f32[dst + 7] = 0;
    f32[dst + 8] = geometry.vertices[src + 3];
    f32[dst + 9] = geometry.vertices[src + 4];
    f32[dst + 10] = geometry.vertices[src + 5];
    f32[dst + 11] = 0;
    f32[dst + 12] = geometry.vertices[src + 10];
    f32[dst + 13] = geometry.vertices[src + 11];
    f32[dst + 14] = geometry.vertices[src + 9];
    f32[dst + 15] = mode;
    u32[dst + 16] = t0;
    u32[dst + 17] = t1;
    u32[dst + 18] = t2;
    u32[dst + 19] = t3;
  }
  return { vertices: f32, restNodes, count };
}
