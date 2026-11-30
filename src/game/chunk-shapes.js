import { createSkinGeometry, SKIN_VERTEX_STRIDE } from '../demo/skin-geometry.js';
import { RES, WIDTH } from '../world/soft-body.js';

// Pieces of a shattered jelly cut from its own figure: the cells it breaks along are
// clipped to the figure's surface, so a d4 falls apart into wedges of a pyramid and a meeple
// into bits of a meeple. Each piece is the convex hull of the figure's surface inside its
// cells and of the cell corners inside the figure: exact for convex figures, and concave ones
// only fill small hollows within a cell.

// Pieces thinner than this (a sliver of a corner cell) are left out.
const MIN_VOLUME = 0.0004;
const frames = new Map(),
  pieces = new Map();

// The figure's skin in the body's rest frame (see customShapeBindings): positions only.
function restTriangles(shape) {
  const geometry = createSkinGeometry(shape),
    v = geometry.vertices,
    // The cube's skin is a little larger than its lattice; the lattice is what breaks.
    scale = shape === 'cube' ? WIDTH / 2 / geometry.bounds.max[0] : shape === 'd4' ? 0.9 : 1,
    shift = shape === 'cube' ? 0 : -WIDTH / 2 - geometry.minY * scale,
    triangles = [];
  for (let i = 0; i < v.length; i += SKIN_VERTEX_STRIDE * 3) {
    const triangle = [0, 1, 2].map((k) => {
      const o = i + k * SKIN_VERTEX_STRIDE;
      return [v[o] * scale, v[o + 1] * scale + shift, v[o + 2] * scale];
    });
    triangles.push(triangle);
  }
  return triangles;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];

// Generalised winding number of a triangle soup about p: about 1 inside, 0 outside, and
// forgiving of the small overlaps and open seams where a figure's parts meet.
function winding(triangles, p) {
  let total = 0;
  for (const [ta, tb, tc] of triangles) {
    const a = sub(ta, p),
      b = sub(tb, p),
      c = sub(tc, p),
      la = Math.hypot(...a),
      lb = Math.hypot(...b),
      lc = Math.hypot(...c);
    total += Math.atan2(
      dot(a, cross(b, c)),
      la * lb * lc + dot(a, b) * lc + dot(b, c) * la + dot(c, a) * lb,
    );
  }
  return total / (2 * Math.PI);
}

// The part of a polygon on the low side of `limit` along `axis` (high side when `upper`).
function clip(polygon, axis, limit, upper) {
  const out = [],
    inside = (p) => (upper ? p[axis] >= limit : p[axis] <= limit);
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % polygon.length];
    if (inside(a)) out.push(a);
    if (inside(a) !== inside(b)) {
      const t = (limit - a[axis]) / (b[axis] - a[axis]);
      out.push(a.map((v, k) => v + (b[k] - v) * t));
    }
  }
  return out;
}

// Per figure: its grid of RES³ cells over its rest bounds and, for each cell, the corners of
// the hull of the figure's surface in it and of the grid corners inside the figure.
function frame(shape) {
  if (frames.has(shape)) return frames.get(shape);
  const triangles = restTriangles(shape),
    min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (const t of triangles)
    for (const p of t)
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], p[k]);
        max[k] = Math.max(max[k], p[k]);
      }
  // The cube breaks along its lattice cells, which chunks are placed by (see shatter).
  if (shape === 'cube') {
    min.fill(-WIDTH / 2);
    max.fill(WIDTH / 2);
  }
  const step = max.map((v, k) => (v - min[k]) / RES),
    cellOf = (v, k) => Math.max(0, Math.min(RES - 1, Math.floor((v - min[k]) / step[k]))),
    cells = Array.from({ length: RES ** 3 }, () => new Map()),
    at = (x, y, z) => x + RES * (y + RES * z),
    // Points closer than half a centimetre merge: pieces are faceted anyway, and the hull
    // stays quick on finely tessellated figures.
    keep = (cell, p) => {
      const key = p.map((v) => Math.round(v * 200)).join(',');
      if (!cell.has(key)) cell.set(key, p);
    };
  for (const t of triangles) {
    const lo = [0, 1, 2].map((k) => cellOf(Math.min(t[0][k], t[1][k], t[2][k]), k)),
      hi = [0, 1, 2].map((k) => cellOf(Math.max(t[0][k], t[1][k], t[2][k]), k));
    for (let z = lo[2]; z <= hi[2]; z++)
      for (let y = lo[1]; y <= hi[1]; y++)
        for (let x = lo[0]; x <= hi[0]; x++) {
          let polygon = t;
          [x, y, z].forEach((c, k) => {
            polygon = clip(polygon, k, min[k] + c * step[k], true);
            polygon = clip(polygon, k, min[k] + (c + 1) * step[k], false);
          });
          for (const p of polygon) keep(cells[at(x, y, z)], p);
        }
  }
  const corners = [];
  for (let z = 0; z <= RES; z++)
    for (let y = 0; y <= RES; y++)
      for (let x = 0; x <= RES; x++) {
        const p = [x, y, z].map((c, k) => min[k] + c * step[k]),
          // Corners on the bounds lie on or outside the figure: its surface covers them.
          border = [x, y, z].some((c) => c === 0 || c === RES);
        corners.push(!border && winding(triangles, p) > 0.5 ? p : null);
      }
  // Each cell keeps only its hull's corners: a piece of several cells is the hull of theirs.
  const extremes = cells.map((cell, i) => {
    const x = i % RES,
      y = Math.floor(i / RES) % RES,
      z = Math.floor(i / RES / RES),
      points = [...cell.values()];
    for (let dz = 0; dz < 2; dz++)
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const p = corners[x + dx + (RES + 1) * (y + dy + (RES + 1) * (z + dz))];
          if (p) points.push(p);
        }
    const faces = hull(points);
    return faces ? [...new Set(faces.flatMap((f) => f.ids))].map((id) => points[id]) : [];
  });
  const result = { min, step, extremes, at };
  frames.set(shape, result);
  return result;
}

// Incremental convex hull; returns outward triangles, or null when the points are flat.
function hull(points) {
  if (points.length < 4) return null;
  const eps = 1e-7;
  let [i0, i1] = [0, 0];
  for (let i = 1; i < points.length; i++) {
    if (points[i][0] < points[i0][0]) i0 = i;
    if (points[i][0] > points[i1][0]) i1 = i;
  }
  const line = sub(points[i1], points[i0]);
  let i2 = -1,
    best = eps;
  points.forEach((p, i) => {
    const d = Math.hypot(...cross(line, sub(p, points[i0])));
    if (d > best) [best, i2] = [d, i];
  });
  if (i2 < 0) return null;
  const base = cross(line, sub(points[i2], points[i0]));
  let i3 = -1;
  best = eps;
  points.forEach((p, i) => {
    const d = Math.abs(dot(base, sub(p, points[i0])));
    if (d > best) [best, i3] = [d, i];
  });
  if (i3 < 0) return null;
  const inner = [i0, i1, i2, i3].reduce(
      (sum, i) => sum.map((v, k) => v + points[i][k] / 4),
      [0, 0, 0],
    ),
    face = (a, b, c) => {
      let n = cross(sub(points[b], points[a]), sub(points[c], points[a]));
      if (dot(n, sub(inner, points[a])) > 0) {
        [b, c] = [c, b];
        n = n.map((v) => -v);
      }
      const length = Math.hypot(...n);
      n = n.map((v) => v / length);
      return { ids: [a, b, c], n, d: dot(n, points[a]) };
    };
  let faces = [face(i0, i1, i2), face(i0, i1, i3), face(i0, i2, i3), face(i1, i2, i3)];
  // Far points first: they shape the hull, and the many near ones then fall inside at once.
  const order = points
      .map((p, i) => [i, Math.hypot(...sub(p, inner))])
      .filter(([i]) => i !== i0 && i !== i1 && i !== i2 && i !== i3)
      .sort((a, b) => b[1] - a[1]),
    span = points.length,
    // Each directed edge belongs to one face; the reverse edge leads to its neighbour.
    owner = new Map(),
    claim = (f) => {
      for (let e = 0; e < 3; e++) owner.set(f.ids[e] * span + f.ids[(e + 1) % 3], f);
    };
  faces.forEach(claim);
  for (const [p] of order) {
    const point = points[p],
      height = (f) => dot(f.n, point) - f.d;
    let start = null;
    for (const f of faces) if (height(f) > eps && (!start || height(f) > height(start))) start = f;
    if (!start) continue;
    // The faces it sees, grown from the one it sees best across shared edges: rounding may
    // call a far face visible too, and a patch with holes would tear the hull.
    const lit = new Set([start]),
      queue = [start],
      horizon = [];
    while (queue.length) {
      const f = queue.pop();
      for (let e = 0; e < 3; e++) {
        const a = f.ids[e],
          b = f.ids[(e + 1) % 3],
          next = owner.get(b * span + a);
        if (next && !lit.has(next) && height(next) > eps) {
          lit.add(next);
          queue.push(next);
        }
      }
    }
    for (const f of lit)
      for (let e = 0; e < 3; e++) {
        const a = f.ids[e],
          b = f.ids[(e + 1) % 3];
        if (!lit.has(owner.get(b * span + a))) horizon.push([a, b]);
      }
    faces = faces.filter((f) => !lit.has(f));
    for (const [a, b] of horizon) {
      const n = cross(sub(points[b], points[a]), sub(point, points[a])),
        length = Math.hypot(...n);
      const unit = length > 1e-15 ? n.map((v) => v / length) : n;
      const f = { ids: [a, b, p], n: unit, d: dot(unit, points[a]) };
      faces.push(f);
      claim(f);
    }
  }
  // Slivers left by points nearly in line carry no area.
  faces = faces.filter((f) => Math.hypot(...f.n) > 0.5);
  return faces;
}

// Builds a figure's cells ahead of its first break; a shatter then costs a few small hulls.
export function prepareShapeChunks(shape) {
  frame(shape);
}

// The piece of `shape` filling grid cells cell .. cell + size - 1: its rest-frame centre and
// half size, and its mesh about that centre as (x, y, z, nx, ny, nz) per vertex. Null when
// the figure barely reaches into those cells.
export function shapeChunk(shape, cell, size) {
  const key = `${shape}:${cell}:${size}`;
  if (pieces.has(key)) return pieces.get(key);
  const f = frame(shape),
    found = new Map();
  for (let z = cell[2]; z < cell[2] + size[2]; z++)
    for (let y = cell[1]; y < cell[1] + size[1]; y++)
      for (let x = cell[0]; x < cell[0] + size[0]; x++) {
        for (const p of f.extremes[f.at(x, y, z)]) found.set(p.join(','), p);
      }
  const points = [...found.values()],
    faces = hull(points);
  let result = null;
  if (faces) {
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity];
    for (const { ids } of faces)
      for (const i of ids)
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], points[i][k]);
          max[k] = Math.max(max[k], points[i][k]);
        }
    const centre = min.map((v, k) => (v + max[k]) / 2);
    let volume = 0;
    const mesh = [];
    for (const { ids, n } of faces) {
      const [a, b, c] = ids.map((i) => sub(points[i], centre));
      volume += dot(a, cross(b, c)) / 6;
      for (const p of [a, b, c]) mesh.push(...p, ...n);
    }
    if (volume >= MIN_VOLUME)
      result = {
        centre,
        half: max.map((v, k) => (v - min[k]) / 2),
        mesh: new Float32Array(mesh),
        volume,
      };
  }
  pieces.set(key, result);
  return result;
}
