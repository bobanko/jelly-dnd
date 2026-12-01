// The meeple and pawn figures: their outlines (shared by the skin mesh and the physics), the
// soft-body lattices fitted to them, and their contact shapes. Everything here feeds the
// simulation, so it only uses arithmetic every engine computes alike (see det-math).
import * as DMath from './det-math.js';

const DEG = 3.141592653589793 / 180;

// Corner cutting: each pass rounds every corner of a polyline (closed or open, keeping the
// open ends where they are).
export function chaikin(points, passes, closed) {
  let p = points;
  for (let pass = 0; pass < passes; pass++) {
    const next = closed ? [] : [p[0]],
      count = closed ? p.length : p.length - 1;
    for (let i = 0; i < count; i++) {
      const a = p[i],
        b = p[(i + 1) % p.length];
      next.push(
        a.map((v, k) => v * 0.75 + b[k] * 0.25),
        a.map((v, k) => v * 0.25 + b[k] * 0.75),
      );
    }
    if (!closed) next.push(p[p.length - 1]);
    p = next;
  }
  return p;
}

// Rescales points so their bounding box spans the given half sizes around the origin.
function fitBox(points, halves) {
  const min = halves.map((_, k) => Math.min(...points.map((p) => p[k]))),
    max = halves.map((_, k) => Math.max(...points.map((p) => p[k])));
  return points.map((p) =>
    p.map((v, k) => ((v - (min[k] + max[k]) / 2) / ((max[k] - min[k]) / 2)) * halves[k]),
  );
}

// Meeple: the board-game figure's outline (counter-clockwise, x right, y up), filling the
// cell's width and height; the mesh extrudes it MEEPLE_HALF_DEPTH each way.
export const MEEPLE_HALF_DEPTH = 0.23;
export function meepleOutline() {
  const head = [];
  for (let k = 0; k <= 8; k++) {
    const angle = (-40 + (k / 8) * 260) * DEG;
    head.push([DMath.cos(angle) * 0.15, 0.25 + DMath.sin(angle) * 0.15]);
  }
  // Right half from the crotch up to the neck, the head arc, then the mirrored left half.
  const right = [
    [0.1, -0.4],
    [0.36, -0.4],
    [0.36, -0.34],
    [0.2, -0.06],
    [0.21, -0.01],
    [0.4, 0.03],
    [0.4, 0.15],
    [0.17, 0.17],
  ];
  const outline = [[0, -0.17], ...right, ...head, ...right.map(([x, y]) => [-x, y]).reverse()];
  return fitBox(chaikin(outline, 3, true), [0.4, 0.4]);
}

// Pawn: the profile (radius, height) from the middle of its base up to the top of its head.
export function pawnProfile() {
  const head = [];
  for (let k = 0; k <= 8; k++) {
    const angle = (-55 + (k / 8) * 145) * DEG;
    head.push([DMath.cos(angle) * 0.125, 0.275 + DMath.sin(angle) * 0.125]);
  }
  head[head.length - 1] = [0, 0.4];
  const profile = [
    [0, -0.4],
    [0.37, -0.4],
    [0.385, -0.36],
    [0.33, -0.3],
    [0.29, -0.25],
    [0.255, -0.15],
    [0.235, -0.04],
    [0.215, 0.07],
    [0.255, 0.115],
    [0.255, 0.15],
    [0.13, 0.175],
    ...head,
  ];
  return chaikin(profile, 2, false);
}

// Signed distance from p to a closed polygon (negative inside), with the closest point. With
// `axis`, the closing edge (last point back to the first) only bounds the inside: it is the
// axis a profile turns about, not a surface.
function polygonDistance(polygon, px, py, axis = false) {
  let best = Infinity,
    qx = 0,
    qy = 0,
    inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[j],
      [bx, by] = polygon[i],
      ex = bx - ax,
      ey = by - ay,
      wx = px - ax,
      wy = py - ay,
      t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1))),
      cx = ax + ex * t,
      cy = ay + ey * t,
      d = (px - cx) * (px - cx) + (py - cy) * (py - cy);
    if (d < best && !(axis && i === 0)) {
      best = d;
      qx = cx;
      qy = cy;
    }
    if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
  }
  const distance = Math.sqrt(best);
  return { distance: inside ? -distance : distance, qx, qy };
}

// The 2D outward normal at p for a polygon distance result.
function polygonNormal({ distance, qx, qy }, px, py, fallback) {
  const dx = px - qx,
    dy = py - qy,
    length = Math.sqrt(dx * dx + dy * dy);
  if (length < 1e-9) return fallback;
  const s = distance < 0 ? -1 : 1;
  return [(dx / length) * s, (dy / length) * s];
}

// Every node of a 4×4×4 lattice (x fastest, then y, then z), placed by layer: its height and
// how far its (a, c) ∈ [-1, 1]² grid position reaches across.
const RES = 3;
function latticePoints(layers, place) {
  const points = [];
  for (let z = 0; z <= RES; z++)
    for (let y = 0; y <= RES; y++)
      for (let x = 0; x <= RES; x++) {
        const a = (x / RES) * 2 - 1,
          c = (z / RES) * 2 - 1,
          [px, pz] = place(a, c, layers[y]);
        points.push([px, layers[y].y, pz]);
      }
  return points;
}

// Grows each layer's reach until, interpolated linearly between layers, it covers what the
// figure needs at every height.
function fitLayers(heights, need, floor = 0.06) {
  const reach = heights.map((y) => Math.max(floor, need(y))),
    samples = Array.from({ length: 161 }, (_, i) => -0.4 + (i / 160) * 0.8);
  for (let pass = 0; pass < 200; pass++) {
    let grown = false;
    for (const y of samples) {
      let k = 0;
      while (k < heights.length - 2 && y > heights[k + 1]) k++;
      const t = (y - heights[k]) / (heights[k + 1] - heights[k]),
        have = reach[k] * (1 - t) + reach[k + 1] * t,
        miss = need(y) - have;
      if (miss > 1e-6) {
        reach[k] += miss * (1 - t) + 1e-4;
        reach[k + 1] += miss * t + 1e-4;
        grown = true;
      }
    }
    if (!grown) break;
  }
  return reach;
}

// Widest reach of a polyline at height y.
function widthAt(points, y, closed) {
  let width = 0;
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const [ax, ay] = points[i],
      [bx, by] = points[(i + 1) % points.length];
    if ((ay - y) * (by - y) > 0) continue;
    const t = Math.abs(by - ay) < 1e-12 ? 0.5 : (y - ay) / (by - ay);
    width = Math.max(width, Math.abs(ax + (bx - ax) * t));
  }
  return width;
}

const LAYER_HEIGHTS = [-0.4, -0.13, 0.13, 0.4];

// The figures' physics: lattice nodes fitted to the shape, a contact function in the
// lattice's centre frame, how far a body standing on top may reach (roof), and debug lines.
function figure(points, contact, collider, roof) {
  const centroid = [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length);
  return {
    points,
    centroid,
    roof,
    // shapeContact hands in a node's offset from the lattice centre.
    contact: (d0, d1, d2) => contact(d0 + centroid[0], d1 + centroid[1], d2 + centroid[2]),
    colliderVertices: collider.vertices.map((p) => p.map((v, k) => v - centroid[k])),
    colliderEdges: collider.edges,
  };
}

export function meepleFigure() {
  const outline = meepleOutline(),
    // A coarser outline is plenty for contacts.
    shape = outline.filter((_, i) => i % 4 === 0),
    reach = fitLayers(LAYER_HEIGHTS, (y) => widthAt(outline, y, true)),
    layers = LAYER_HEIGHTS.map((y, k) => ({ y, reach: reach[k] })),
    points = latticePoints(layers, (a, c, layer) => [a * layer.reach, c * MEEPLE_HALF_DEPTH]);
  const contact = (x, y, z) => {
    if (Math.abs(x) > 0.46 || Math.abs(y) > 0.46 || Math.abs(z) > MEEPLE_HALF_DEPTH + 0.06)
      return null;
    const flat = polygonDistance(shape, x, y),
      [nx, ny] = polygonNormal(flat, x, y, [0, 1]),
      wz = Math.abs(z) - MEEPLE_HALF_DEPTH,
      sz = z < 0 ? -1 : 1;
    if (flat.distance >= 0 || wz >= 0) return null;
    // Inside the slab: out through the nearer of its outline and its flat faces.
    return flat.distance > wz
      ? { distance: flat.distance, normal: [nx, ny, 0] }
      : { distance: wz, normal: [0, 0, sz] };
  };
  const ring = shape.filter((_, i) => i % 2 === 0),
    vertices = [
      ...ring.map(([x, y]) => [x, y, MEEPLE_HALF_DEPTH]),
      ...ring.map(([x, y]) => [x, y, -MEEPLE_HALF_DEPTH]),
    ],
    n = ring.length,
    edges = [];
  for (let i = 0; i < n; i++) {
    edges.push([i, (i + 1) % n], [n + i, n + ((i + 1) % n)]);
    if (i % Math.ceil(n / 8) === 0) edges.push([i, n + i]);
  }
  return figure(points, contact, { vertices, edges }, 0.16);
}

export function pawnFigure() {
  const profile = pawnProfile(),
    // Closed along the axis for the contact distance.
    shape = [...profile.filter((_, i) => i % 2 === 0), profile[profile.length - 1]],
    // The ring of nodes is a polygon inside its circle; a little more reach keeps the round
    // mesh inside the lattice.
    reach = fitLayers(LAYER_HEIGHTS, (y) => widthAt(profile, y, false) * 1.05),
    layers = LAYER_HEIGHTS.map((y, k) => ({ y, reach: reach[k] })),
    // The square grid of each layer mapped onto a disc (elliptical grid mapping).
    points = latticePoints(layers, (a, c, layer) => [
      a * Math.sqrt(1 - (c * c) / 2) * layer.reach,
      c * Math.sqrt(1 - (a * a) / 2) * layer.reach,
    ]);
  const contact = (x, y, z) => {
    if (Math.abs(y) > 0.46) return null;
    const r = Math.sqrt(x * x + z * z);
    if (r > 0.46) return null;
    const flat = polygonDistance(shape, r, y, true);
    if (flat.distance >= 0) return null;
    const [nr, ny] = polygonNormal(flat, r, y, [0, 1]);
    return {
      distance: flat.distance,
      normal: r > 1e-6 ? [(nr * x) / r, ny, (nr * z) / r] : [0, ny < 0 ? -1 : 1, 0],
    };
  };
  const heights = [-0.4, -0.3, -0.15, 0.07, 0.13, 0.175, 0.275, 0.37],
    vertices = [],
    edges = [];
  heights.forEach((y, h) => {
    const r = widthAt(profile, y, false);
    for (let k = 0; k < 12; k++) {
      const angle = (k / 12) * 360 * DEG;
      vertices.push([DMath.cos(angle) * r, y, DMath.sin(angle) * r]);
      edges.push([h * 12 + k, h * 12 + ((k + 1) % 12)]);
      if (h && k % 3 === 0) edges.push([(h - 1) * 12 + k, h * 12 + k]);
    }
  });
  return figure(points, contact, { vertices, edges }, 0.12);
}

// The numbers on a D20's faces, in the order of its face list (the skin paints them, the
// number runes read them): opposite faces sum to 21.
export const D20_FACE_VALUES = [
  1, 19, 3, 17, 5, 15, 7, 13, 9, 11, 4, 18, 2, 20, 16, 12, 10, 6, 14, 8,
];
