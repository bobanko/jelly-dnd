import * as DMath from './det-math.js';
import { meepleFigure, pawnFigure, D20_FACE_VALUES } from './figures.js';
// CPU XPBD tetrahedral solids. No rendering code or graphics-library dependency.
const RES = 3,
  WIDTH = 0.76,
  RADIUS = 0.085,
  NODE_COUNT = (RES + 1) ** 3;
const add = (a, b) => a.map((x, i) => x + b[i]),
  sub = (a, b) => a.map((x, i) => x - b[i]),
  mul = (a, s) => a.map((x) => x * s);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
const len = (a) => DMath.hypot(...a),
  ident = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];
const mv = (m, v) => [dot(m.slice(0, 3), v), dot(m.slice(3, 6), v), dot(m.slice(6, 9), v)];
const SIXTH = 1 / 6;
// Reusable 3x3 matrices for the solver hot paths. rotation() copies its input, so a
// scratch matrix is never retained.
const scratchA = new Array(9).fill(0),
  scratchF = new Array(9).fill(0);
// Row-major out = a · b, summed in the same order as the original accumulation loop.
// The die face pointing up for a lattice rotation (row-major, rest to world), 0 while the body
// is tipped too far to read. Faces follow the pips: +Y/-Y = 1/6, +Z/-Z = 2/5, +X/-X = 3/4.
function topFace(r) {
  const up = [r[3], r[4], r[5]];
  let axis = 0;
  for (let k = 1; k < 3; k++) if (Math.abs(up[k]) > Math.abs(up[axis])) axis = k;
  if (Math.abs(up[axis]) < 0.8) return 0;
  const positive = up[axis] > 0;
  return [positive ? 3 : 4, positive ? 1 : 6, positive ? 2 : 5][axis];
}
// What a jelly counts on a number rune: the cube's top face, the D20's top face, the D4's
// upper corner (a classic D4 is read at the top); meeple, pawn and LEGO always count one.
// 0 while a die is tipped between faces.
function faceValue(shape, r) {
  if (shape === 'cube') return topFace(r);
  if (shape === 'd20' || shape === 'd4') {
    const directions =
      shape === 'd20' ? SHAPES.d20.facePlanes.map((p) => p.normal) : SHAPES.d4.cornerDirections;
    let best = 0,
      height = -Infinity;
    directions.forEach((n, i) => {
      const y = r[3] * n[0] + r[4] * n[1] + r[5] * n[2];
      if (y > height) {
        height = y;
        best = i;
      }
    });
    if (height < 0.9) return 0;
    return shape === 'd20' ? D20_FACE_VALUES[best] : best + 1;
  }
  return 1;
}
// Shapes skinned onto a box lattice by trilinear weights; they roll and turn like the cube.
export const GRID_SHAPES = new Set(['lego', 'meeple', 'pawn']);
function multiply(a, b, out) {
  for (let j = 0; j < 3; j++)
    for (let k = 0; k < 3; k++)
      out[j * 3 + k] = 0 + a[j * 3] * b[k] + a[j * 3 + 1] * b[3 + k] + a[j * 3 + 2] * b[6 + k];
  return out;
}
// A body that may lie on any face (a D4): its sides are all faces but the one nearest the
// floor, as their horizontal world normals.
function sideFaces(r, planes) {
  const normals = planes.map(({ normal }) => [
    r[0] * normal[0] + r[1] * normal[1] + r[2] * normal[2],
    r[3] * normal[0] + r[4] * normal[1] + r[5] * normal[2],
    r[6] * normal[0] + r[7] * normal[1] + r[8] * normal[2],
  ]);
  let down = 0;
  for (let f = 1; f < normals.length; f++) if (normals[f][1] < normals[down][1]) down = f;
  return normals.filter((_, f) => f !== down).map((n) => [n[0], n[2]]);
}
function nearestMovementFace(r, direction, shape = 'cube') {
  const length = DMath.hypot(direction.x, direction.z);
  if (length < 1e-8) return null;
  const target = [direction.x / length, direction.z / length],
    faces =
      shape === 'cube' || GRID_SHAPES.has(shape)
        ? [
            [r[0], r[6]],
            [-r[0], -r[6]],
            [r[2], r[8]],
            [-r[2], -r[8]],
          ]
        : SHAPES[shape]?.settlesOnFace
          ? sideFaces(r, SHAPES[shape].facePlanes)
          : (SHAPES[shape]?.lateralNormals || []).map(([nx, nz]) => [
              r[0] * nx + r[2] * nz,
              r[6] * nx + r[8] * nz,
            ]);
  let best = null,
    bestDot = -Infinity;
  for (const face of faces) {
    const faceLength = DMath.hypot(...face);
    if (faceLength < 1e-8) continue;
    const normal = face.map((v) => v / faceLength),
      alignment = normal[0] * target[0] + normal[1] * target[1];
    if (alignment > bestDot) {
      bestDot = alignment;
      best = normal;
    }
  }
  if (!best) return null;
  return {
    normal: best,
    angle: DMath.atan2(best[1] * target[0] - best[0] * target[1], bestDot),
  };
}
// Row-major 3x3 determinant: row0 · (row1 × row2).
const det = (m) =>
  m[0] * (m[4] * m[8] - m[5] * m[7]) +
  m[1] * (m[5] * m[6] - m[3] * m[8]) +
  m[2] * (m[3] * m[7] - m[4] * m[6]);
function inverse(m) {
  const d = det(m);
  if (Math.abs(d) < 1e-10) return ident();
  const a = cross(m.slice(3, 6), m.slice(6, 9)),
    b = cross(m.slice(6, 9), m.slice(0, 3)),
    c = cross(m.slice(0, 3), m.slice(3, 6));
  return [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]].map((v) => v / d);
}
function rotation(a) {
  const r = a.slice();
  if (det(r) < 0) {
    r[2] *= -1;
    r[5] *= -1;
    r[8] *= -1;
  }
  for (let k = 0; k < 4; k++) {
    const a = r[0],
      b = r[1],
      c = r[2],
      d = r[3],
      e = r[4],
      f = r[5],
      g = r[6],
      h = r[7],
      i = r[8];
    const A = e * i - f * h,
      B = f * g - d * i,
      C = d * h - e * g,
      D = c * h - b * i,
      E = a * i - c * g,
      F = b * g - a * h,
      G = b * f - c * e,
      H = c * d - a * f,
      I = a * e - b * d;
    const determinant = a * A + b * B + c * C;
    if (Math.abs(determinant) < 1e-9) return ident();
    const t = 1 / determinant;
    r[0] = (a + A * t) * 0.5;
    r[1] = (b + B * t) * 0.5;
    r[2] = (c + C * t) * 0.5;
    r[3] = (d + D * t) * 0.5;
    r[4] = (e + E * t) * 0.5;
    r[5] = (f + F * t) * 0.5;
    r[6] = (g + G * t) * 0.5;
    r[7] = (h + H * t) * 0.5;
    r[8] = (i + I * t) * 0.5;
  }
  return r.every(Number.isFinite) ? r : ident();
}
function rounded(p, radius = RADIUS, width = WIDTH) {
  const b = width / 2 - radius,
    c = p.map((v) => Math.max(-b, Math.min(b, v))),
    d = sub(p, c),
    l = len(d);
  return l > radius ? add(c, mul(d, radius / l)) : p.slice();
}
const index = (x, y, z) => x + (RES + 1) * (y + (RES + 1) * z);
const rest = [],
  cells = [],
  tets = [],
  edges = [],
  edgeSet = new Set();
for (let z = 0; z <= RES; z++)
  for (let y = 0; y <= RES; y++)
    for (let x = 0; x <= RES; x++)
      rest.push(
        rounded([
          (x / RES) * WIDTH - WIDTH / 2,
          (y / RES) * WIDTH - WIDTH / 2,
          (z / RES) * WIDTH - WIDTH / 2,
        ]),
      );
for (let z = 0; z < RES; z++)
  for (let y = 0; y < RES; y++)
    for (let x = 0; x < RES; x++) {
      const ids = [
        index(x, y, z),
        index(x + 1, y, z),
        index(x, y + 1, z),
        index(x + 1, y + 1, z),
        index(x, y, z + 1),
        index(x + 1, y, z + 1),
        index(x, y + 1, z + 1),
        index(x + 1, y + 1, z + 1),
      ];
      cells.push(ids);
      for (const local of [
        [0, 1, 3, 7],
        [0, 3, 2, 7],
        [0, 2, 6, 7],
        [0, 6, 4, 7],
        [0, 4, 5, 7],
        [0, 5, 1, 7],
      ]) {
        const ids2 = local.map((i) => ids[i]);
        let [a, b, c, d] = ids2.map((i) => rest[i]);
        let volume = dot(sub(b, a), cross(sub(c, a), sub(d, a))) / 6;
        if (volume < 0) {
          [ids2[1], ids2[2]] = [ids2[2], ids2[1]];
          volume = -volume;
        }
        tets.push({ ids: ids2, volume });
        for (let i = 0; i < 4; i++)
          for (let j = i + 1; j < 4; j++) {
            const ia = Math.min(ids2[i], ids2[j]),
              ib = Math.max(ids2[i], ids2[j]),
              key = ia + ',' + ib;
            if (!edgeSet.has(key)) {
              edgeSet.add(key);
              edges.push({ a: ia, b: ib, length: len(sub(rest[ia], rest[ib])) });
            }
          }
      }
    }
function boxRest(width) {
  const points = [];
  for (let z = 0; z <= RES; z++)
    for (let y = 0; y <= RES; y++)
      for (let x = 0; x <= RES; x++)
        points.push(
          rounded(
            [
              (x / RES) * width - width / 2,
              (y / RES) * width - width / 2,
              (z / RES) * width - width / 2,
            ],
            0.025,
            width,
          ),
        );
  return points;
}
// Large crates almost fill a cell and slide without turning (see Lattice.slide).
const LARGE_WIDTH = 0.94;
const crateRest = boxRest(WIDTH),
  largeRest = boxRest(LARGE_WIDTH);
// Bottom nodes of a box lattice, and how far an overhanging sliding crate slips per solver
// iteration (about 5 cells per second, well above a jelly's push).
const SLIDE_BASE = [];
for (let z = 0; z <= RES; z++) for (let x = 0; x <= RES; x++) SLIDE_BASE.push(index(x, 0, z));
// A respawning crate reappears this far above its spawn and falls into place.
const CRATE_RESPAWN_DROP = 0.9;
const SLIP_STEP = 0.008,
  SLIDE_INSET = 0.06,
  // A step this low up is a step, not a wall, for a sliding crate: a crate or barrel filling a
  // one-cell trench stands 0.06 below the floor around it, and one pushed across that bridge
  // must get onto the far side.
  SLIDE_STEP_UP = 0.1;
// Barrels are large crates lying on their side (p.barrel names the axis, 'x' or 'z'). A push
// across the axis sets one rolling along that cardinal direction without floor friction: it
// speeds up to ROLL_PEAK, then eases down towards ROLL_CRUISE, until something blocks it. It
// then knocks back onto the centre of its free cell. A rolling barrel hitting another barrel's
// side hands its roll over; an end cap or anything else just stops it. A push on an end cap
// slides it like a large crate. Pushed head first over a ledge, it pivots about the edge and
// lands standing on its head (p.upright, a plain large crate from then on); a standing barrel
// pushed over one pivots back onto its side. Rolling off sideways it simply drops, still lying.
// A jelly's test tumble (see wantsTumble): how long the quarter turn takes, and the pause
// before the next one.
// A D4 on the ground turns the face nearest the floor flat down: angular speed per radian of
// tilt, and how fast its turn follows that.
// Tipped further than FACE_SETTLE_FREE (radians) it is also let off the idle brake and floor
// friction, which would otherwise hold it on the edge.
const FACE_SETTLE_RATE = 9,
  FACE_SETTLE_RESPONSE = 18,
  FACE_SETTLE_FREE = 0.12;
// A D4 tumbles over an edge by the supplement of its dihedral angle.
// π − acos(1/3), written out: the simulation keeps to bit-reproducible maths.
const D4_TUMBLE_ANGLE = 1.9106332362490184;
const TUMBLE_TIME = 0.24,
  TUMBLE_REST = 0.04;
const BARREL_RADIUS = 0.49,
  ROLL_START = 0.4,
  ROLL_PEAK = 3.6,
  ROLL_ACCELERATION = 9,
  ROLL_CRUISE = 1.4,
  ROLL_EASE = 0.9,
  SETTLE_STIFFNESS = 260,
  SETTLE_DAMPING = 18,
  // Pivoting over an edge: angular acceleration g/L·sin(θ + lean), the centre about 0.5 from
  // the edge and slightly past it; then a short damped rock on landing.
  TIP_GRAVITY = 19,
  TIP_LEAN = 0.1,
  // Past this angle it leaves the edge and flies, still turning, onto the next cell.
  TIP_RELEASE = 0.6,
  FALL_GRAVITY = 15,
  ROCK_ANGLE = 0.09,
  ROCK_TIME = 1;
// Rotation by `angle` about the unit vector `a`, and 3×3 row-major products.
function axisRotation([x, y, z], angle) {
  const c = DMath.cos(angle),
    s = DMath.sin(angle),
    t = 1 - c;
  return [
    t * x * x + c,
    t * x * y - s * z,
    t * x * z + s * y,
    t * x * y + s * z,
    t * y * y + c,
    t * y * z - s * x,
    t * x * z - s * y,
    t * y * z + s * x,
    t * z * z + c,
  ];
}
function matrixProduct(a, b) {
  const r = new Array(9);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return r;
}
// Cardinal unit direction nearest to (x, z).
const cardinal = (x, z) =>
  Math.abs(x) >= Math.abs(z) ? { x: Math.sign(x), z: 0 } : { x: 0, z: Math.sign(z) };
const BARREL_ALONG_Z = [0, 0, -1, 0, 1, 0, 1, 0, 0];
const barrelAxis = (p) => (p.barrel === 'z' ? [0, 0, 1] : [1, 0, 0]);
// How the barrel mesh (lying along x) is turned: its resting pose and the roll about its axis
// while on its side; during a tip-over, the pose it started from turned by the tip angle; after
// landing from one, a fading rock about the same axis.
// Large crates use the same pose, tip and rock, without the roll.
function slideOrientation(p) {
  let m = p.pose || (p.barrel === 'z' ? BARREL_ALONG_Z : [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  if (p.barrel && !p.upright) m = matrixProduct(axisRotation(barrelAxis(p), p.spin || 0), m);
  if (p.tipBase) return matrixProduct(axisRotation(p.tipAxis, p.tipAngle), p.tipBase);
  if (p.rockTime < ROCK_TIME) {
    const t = p.rockTime,
      angle = -ROCK_ANGLE * DMath.exp(-t * 5) * DMath.sin(t * 20);
    m = matrixProduct(axisRotation(p.tipAxis, angle), m);
  }
  return m;
}
// Height of a body's lattice centre above its feet (p.y).
const bodyLift = (p) => (p.kind === 'crate' && p.large ? LARGE_WIDTH / 2 + 0.04 : 0.42);
function group(ids, points = rest) {
  const center = [0, 0, 0];
  ids.forEach((i) => points[i].forEach((v, k) => (center[k] += v / ids.length)));
  const q = ids.map((i) => sub(points[i], center)),
    a = new Array(9).fill(0);
  q.forEach((v) => {
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) a[j * 3 + k] += v[j] * v[k];
  });
  return { ids, q, inverse: inverse(a) };
}
const groups = [...cells.map((ids) => group(ids)), ...tets.map((t) => group(t.ids))],
  globalShape = group(rest.map((_, i) => i));
const crateShape = group(
  rest.map((_, i) => i),
  crateRest,
);
function buildShapeMesh(points, tetIndices, extraGroups = []) {
  const shapeTets = [],
    shapeEdges = [],
    seen = new Set();
  for (const raw of tetIndices) {
    const ids = raw.slice();
    const [a, b, c, d] = ids.map((i) => points[i]);
    let volume = dot(sub(b, a), cross(sub(c, a), sub(d, a))) / 6;
    if (volume < 0) {
      [ids[1], ids[2]] = [ids[2], ids[1]];
      volume = -volume;
    }
    shapeTets.push({ ids, volume });
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) {
        const ia = Math.min(ids[i], ids[j]),
          ib = Math.max(ids[i], ids[j]),
          key = ia + ',' + ib;
        if (!seen.has(key)) {
          seen.add(key);
          shapeEdges.push({ a: ia, b: ib, length: len(sub(points[ia], points[ib])) });
        }
      }
  }
  return {
    nodeCount: points.length,
    rest: points,
    tets: shapeTets,
    edges: shapeEdges,
    groups: [
      ...extraGroups.map((ids) => group(ids, points)),
      ...shapeTets.map((t) => group(t.ids, points)),
    ],
    primaryGroupCount: extraGroups.length,
    globalShape: group(
      points.map((_, i) => i),
      points,
    ),
  };
}
// A box lattice the size of the figure, skinned by trilinear weights: the LEGO bricks, and the
// meeple and pawn figures, which ride in a full cell-sized box (see GRID_SHAPES).
function gridShapeSpec({
  boundsMin = [-0.4, -0.399, -0.4],
  boundsSize = [0.8, 0.798, 0.8],
  halfExtents = [0.4, 0.399, 0.4],
  bevel = 0.021,
  centerOffset = [0, 0.019, 0],
} = {}) {
  const points = [];
  for (let z = 0; z <= RES; z++)
    for (let y = 0; y <= RES; y++)
      for (let x = 0; x <= RES; x++) {
        const p = [
          boundsMin[0] + (x / RES) * boundsSize[0],
          boundsMin[1] + (y / RES) * boundsSize[1],
          boundsMin[2] + (z / RES) * boundsSize[2],
        ];
        const b = halfExtents.map((h) => h - bevel),
          c = p.map((v, k) => Math.max(-b[k], Math.min(b[k], v))),
          d = sub(p, c),
          l = len(d);
        points.push(l > bevel ? add(c, mul(d, bevel / l)) : p);
      }
  const legoTets = [];
  for (const ids of cells)
    for (const local of [
      [0, 1, 3, 7],
      [0, 3, 2, 7],
      [0, 2, 6, 7],
      [0, 6, 4, 7],
      [0, 4, 5, 7],
      [0, 5, 1, 7],
    ])
      legoTets.push(local.map((i) => ids[i]));
  return {
    ...buildShapeMesh(points, legoTets, cells),
    half: halfExtents[0] - bevel,
    rounding: bevel,
    extent: 0.4,
    lift: halfExtents[1] + 0.035,
    centerOffset,
    boundsMin,
    boundsSize,
    colliderSize: halfExtents,
  };
}
// Meeple and pawn: the box lattice bent to the figure (see figures.js), so its nodes meet the
// floor and walls where the figure does, and others collide with the figure's own shape.
function figureShapeSpec(figure) {
  const tets = [];
  for (const ids of cells)
    for (const local of [
      [0, 1, 3, 7],
      [0, 3, 2, 7],
      [0, 2, 6, 7],
      [0, 6, 4, 7],
      [0, 4, 5, 7],
      [0, 5, 1, 7],
    ])
      tets.push(local.map((i) => ids[i]));
  return {
    ...buildShapeMesh(figure.points, tets, cells),
    half: 0.379,
    rounding: 0.021,
    extent: 0.4,
    lift: 0.4 + 0.035,
    centerOffset: [0, 0.02, 0],
    boundsMin: [-0.4, -0.4, -0.4],
    boundsSize: [0.8, 0.8, 0.8],
    colliderSize: [0.4, 0.4, 0.4],
    warped: true,
    contact: figure.contact,
    roof: figure.roof,
    colliderVertices: figure.colliderVertices,
    colliderEdges: figure.colliderEdges,
  };
}
function d20ShapeSpec() {
  const phi = (1 + Math.sqrt(5)) / 2,
    raw = [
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
    ],
    faces = [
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
    ],
    normVec = (v) => mul(v, 1 / (len(v) || 1)),
    support = faces[0].map((i) => raw[i]),
    up = mul(normVec(cross(sub(support[1], support[0]), sub(support[2], support[0]))), -1),
    right = normVec(sub(support[1], support[0])),
    forward = cross(right, up),
    radius = 0.49 / DMath.hypot(1, phi),
    verts = raw.map((p) => [right, up, forward].map((axis) => dot(axis, p) * radius)),
    points = [[0, 0, 0], ...verts],
    edgeMids = new Map(),
    colliderEdges = [],
    getMid = (a, b) => {
      const ia = Math.min(a, b),
        ib = Math.max(a, b),
        key = ia + ',' + ib;
      if (edgeMids.has(key)) return edgeMids.get(key);
      const id = points.length;
      points.push(mul(add(verts[ia], verts[ib]), 0.5));
      edgeMids.set(key, id);
      colliderEdges.push([ia, ib]);
      return id;
    },
    tetList = [],
    faceGroups = [],
    facePlanes = [],
    lateralNormals = [];
  for (const [a, b, c] of faces) {
    const ab = getMid(a, b),
      bc = getMid(b, c),
      ca = getMid(c, a);
    tetList.push([0, 1 + a, ab, ca], [0, ab, 1 + b, bc], [0, ca, bc, 1 + c], [0, ab, bc, ca]);
    faceGroups.push([0, 1 + a, 1 + b, 1 + c]);
    let n = normVec(cross(sub(verts[b], verts[a]), sub(verts[c], verts[a])));
    if (dot(n, verts[a]) < 0) n = mul(n, -1);
    facePlanes.push({ normal: n, dist: dot(verts[a], n) });
    if (Math.abs(n[1]) < 0.75) {
      const h = DMath.hypot(n[0], n[2]);
      if (h > 1e-6) lateralNormals.push([n[0] / h, n[2] / h]);
    }
  }
  const minY = Math.min(...verts.map((v) => v[1]));
  return {
    ...buildShapeMesh(points, tetList, faceGroups),
    half: 0.36,
    rounding: 0.025,
    extent: 0.45,
    lift: -minY + 0.035,
    centerOffset: [0, -0.38 - minY, 0],
    facePlanes,
    lateralNormals,
    colliderVertices: verts,
    colliderEdges,
  };
}
function d4ShapeSpec() {
  const radius = 0.45,
    halfH = (radius * Math.SQRT2) / 2,
    halfW = (radius * Math.sqrt(3)) / 2,
    bevel = 0.085 * 0.9,
    P = [
      [0, -halfH / 2, -radius],
      [-halfW, -halfH / 2, radius / 2],
      [halfW, -halfH / 2, radius / 2],
      [0, 1.5 * halfH, 0],
    ],
    faceIdx = [
      [0, 1, 2],
      [0, 3, 1],
      [1, 3, 2],
      [2, 3, 0],
    ],
    normVec = (v) => mul(v, 1 / (len(v) || 1)),
    faceNormals = faceIdx.map(([i, j, k]) => {
      let n = normVec(cross(sub(P[j], P[i]), sub(P[k], P[i])));
      if (dot(n, P[i]) < 0) n = mul(n, -1);
      return n;
    }),
    points = [[0, 0, 0]];
  for (let v = 0; v < 4; v++) points.push(add(P[v], mul(normVec(P[v]), bevel)));
  const fc = [];
  for (let f = 0; f < 4; f++) {
    fc[f] = {};
    for (const v of faceIdx[f]) {
      fc[f][v] = points.length;
      points.push(add(P[v], mul(faceNormals[f], bevel)));
    }
  }
  const mids = new Map(),
    getMid = (f, a, b) => {
      const k = f + ':' + Math.min(a, b) + ',' + Math.max(a, b);
      if (mids.has(k)) return mids.get(k);
      const id = points.length;
      points.push(mul(add(points[fc[f][a]], points[fc[f][b]]), 0.5));
      mids.set(k, id);
      return id;
    },
    tetList = [];
  for (let f = 0; f < 4; f++) {
    const [a, b, c] = faceIdx[f],
      ab = getMid(f, a, b),
      bc = getMid(f, b, c),
      ca = getMid(f, c, a);
    tetList.push(
      [0, fc[f][a], ab, ca],
      [0, ab, fc[f][b], bc],
      [0, ca, bc, fc[f][c]],
      [0, ab, bc, ca],
    );
  }
  for (let a = 0; a < 4; a++)
    for (let b = a + 1; b < 4; b++) {
      const [f1, f2] = [0, 1, 2, 3].filter((f) => faceIdx[f].includes(a) && faceIdx[f].includes(b)),
        m1 = getMid(f1, a, b),
        m2 = getMid(f2, a, b);
      tetList.push(
        [0, fc[f1][a], m1, m2],
        [0, fc[f1][a], m2, fc[f2][a]],
        [0, m1, fc[f1][b], fc[f2][b]],
        [0, m1, fc[f2][b], m2],
      );
    }
  for (let v = 0; v < 4; v++) {
    const fs = [0, 1, 2, 3].filter((f) => faceIdx[f].includes(v));
    for (let i = 0; i < 3; i++) tetList.push([0, 1 + v, fc[fs[i]][v], fc[fs[(i + 1) % 3]][v]]);
  }
  const faceGroups = faceIdx.map(([a, b, c], f) => [0, fc[f][a], fc[f][b], fc[f][c]]),
    minY = -halfH / 2 - bevel,
    lateralNormals = faceNormals.slice(1).map((n) => {
      const h = DMath.hypot(n[0], n[2]);
      return [n[0] / h, n[2] / h];
    }),
    facePlanes = faceIdx.map(([i], f) => ({
      normal: faceNormals[f],
      dist: dot(P[i], faceNormals[f]),
    }));
  return {
    ...buildShapeMesh(points, tetList, faceGroups),
    half: 0.315,
    rounding: bevel,
    extent: 0.46,
    lift: -minY + 0.035,
    centerOffset: [0, -0.38 - minY, 0],
    innerTet: P,
    // Each corner's direction from the centre, numbered 1–4 in this order as on the skin.
    cornerDirections: P.map(normVec),
    faceIdx,
    facePlanes,
    // Too narrow a base to keep its footing on its own: step() turns the face nearest the
    // floor flat down, and it steers and tumbles by its faces.
    settlesOnFace: true,
    bevel,
    skinTet: [1, 2, 3, 4],
    lateralNormals,
    colliderVertices: points.slice(1, 5),
    colliderEdges: [
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 2],
      [1, 3],
      [2, 3],
    ],
  };
}
const SHAPES = {
  cube: {
    nodeCount: NODE_COUNT,
    rest,
    tets,
    edges,
    groups,
    globalShape,
    half: 0.315,
    rounding: 0.045,
    extent: WIDTH / 2,
    lift: 0.42,
    centerOffset: [0, 0, 0],
    boundsMin: [-0.38, -0.38, -0.38],
    boundsSize: [0.76, 0.76, 0.76],
    primaryGroupCount: cells.length,
  },
  lego: gridShapeSpec(),
  meeple: figureShapeSpec(meepleFigure()),
  pawn: figureShapeSpec(pawnFigure()),
  d20: d20ShapeSpec(),
  d4: d4ShapeSpec(),
};
const shapeSpec = (shape = 'cube') => SHAPES[shape] || SHAPES.cube;
function closestPointOnTriangle(p, a, b, c) {
  const ab = sub(b, a),
    ac = sub(c, a),
    ap = sub(p, a),
    d1 = dot(ab, ap),
    d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b),
    d3 = dot(ab, bp),
    d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add(a, mul(ab, d1 / (d1 - d3)));
  const cp = sub(p, c),
    d5 = dot(ab, cp),
    d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add(a, mul(ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0)
    return add(b, mul(sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6))));
  const denom = 1 / (va + vb + vc),
    v = vb * denom,
    w = vc * denom;
  return add(a, add(mul(ab, v), mul(ac, w)));
}
function shapeContact(dst, d0, d1, d2) {
  const shape = dst.rigid ? 'cube' : dst.shapeName;
  if (!dst.rigid && dst.shapeDef.contact) return dst.shapeDef.contact(d0, d1, d2);
  if (shape === 'cube') {
    const half = dst.half,
      rounding = dst.rounding,
      q0 = Math.abs(d0) - half,
      q1 = Math.abs(d1) - half,
      q2 = Math.abs(d2) - half,
      o0 = Math.max(0, q0),
      o1 = Math.max(0, q1),
      o2 = Math.max(0, q2),
      l = DMath.hypot(o0, o1, o2),
      qMax = Math.max(q0, q1, q2),
      distance = l + Math.min(qMax, 0) - rounding;
    if (distance >= 0) return null;
    let l0 = 0,
      l1 = 0,
      l2 = 0;
    if (l > 1e-7) {
      l0 = (o0 / l) * Math.sign(d0 || 1);
      l1 = (o1 / l) * Math.sign(d1 || 1);
      l2 = (o2 / l) * Math.sign(d2 || 1);
    } else if (q0 === qMax) l0 = Math.sign(d0 || 1);
    else if (q1 === qMax) l1 = Math.sign(d1 || 1);
    else l2 = Math.sign(d2 || 1);
    return { distance, normal: [l0, l1, l2] };
  }
  if (shape === 'lego') {
    const boxTest = (cx, cy, cz, hx, hy, hz, r) => {
      const x = d0 - cx,
        y = d1 - cy,
        z = d2 - cz,
        q0 = Math.abs(x) - hx,
        q1 = Math.abs(y) - hy,
        q2 = Math.abs(z) - hz,
        o0 = Math.max(0, q0),
        o1 = Math.max(0, q1),
        o2 = Math.max(0, q2),
        l = DMath.hypot(o0, o1, o2),
        qMax = Math.max(q0, q1, q2),
        distance = l + Math.min(qMax, 0) - r;
      let l0 = 0,
        l1 = 0,
        l2 = 0;
      if (l > 1e-7) {
        l0 = (o0 / l) * Math.sign(x || 1);
        l1 = (o1 / l) * Math.sign(y || 1);
        l2 = (o2 / l) * Math.sign(z || 1);
      } else if (q0 === qMax) l0 = Math.sign(x || 1);
      else if (q1 === qMax) l1 = Math.sign(y || 1);
      else l2 = Math.sign(z || 1);
      return { distance, normal: [l0, l1, l2] };
    };
    let best = boxTest(0, -0.042, 0, 0.379, 0.336, 0.379, 0.021);
    for (const sx of [-0.2, 0.2])
      for (const sz of [-0.2, 0.2]) {
        const dx = d0 - sx,
          dy = d1 - 0.345,
          dz = d2 - sz,
          rad = DMath.hypot(dx, dz) - 0.102,
          vy = Math.abs(dy) - 0.042,
          oR = Math.max(0, rad),
          oY = Math.max(0, vy),
          l = DMath.hypot(oR, oY),
          distance = l + Math.min(Math.max(rad, vy), 0) - 0.012;
        if (distance < best.distance) {
          let nx = 0,
            ny = 0,
            nz = 0;
          if (l > 1e-7) {
            const h = DMath.hypot(dx, dz) || 1;
            nx = (oR / l) * (dx / h);
            ny = (oY / l) * Math.sign(dy || 1);
            nz = (oR / l) * (dz / h);
          } else if (rad > vy) {
            const h = DMath.hypot(dx, dz) || 1;
            nx = dx / h;
            nz = dz / h;
          } else ny = Math.sign(dy || 1);
          best = { distance, normal: [nx, ny, nz] };
        }
      }
    return best.distance < 0 ? best : null;
  }
  if (shape === 'd20') {
    const spec = SHAPES.d20,
      rounding = spec.rounding;
    let maxS = -Infinity,
      bestN = spec.facePlanes[0].normal,
      gx = 0,
      gy = 0,
      gz = 0;
    for (const { normal, dist } of spec.facePlanes) {
      const s = d0 * normal[0] + d1 * normal[1] + d2 * normal[2] - (dist - rounding);
      if (s > maxS) {
        maxS = s;
        bestN = normal;
      }
      if (s > 0) {
        gx += s * normal[0];
        gy += s * normal[1];
        gz += s * normal[2];
      }
    }
    const gLen = DMath.hypot(gx, gy, gz);
    const distance = (gLen > 1e-7 ? gLen : maxS) - rounding;
    if (distance >= 0) return null;
    const normal = gLen > 1e-7 ? [gx / gLen, gy / gLen, gz / gLen] : bestN;
    return { distance, normal };
  }
  const spec = SHAPES.d4;
  let maxS = -Infinity,
    insideNormal = spec.facePlanes[0].normal;
  for (const { normal, dist } of spec.facePlanes) {
    const s = d0 * normal[0] + d1 * normal[1] + d2 * normal[2] - dist;
    if (s > maxS) {
      maxS = s;
      insideNormal = normal;
    }
  }
  if (maxS <= 0) {
    const distance = maxS - spec.bevel;
    return distance < 0 ? { distance, normal: insideNormal } : null;
  }
  const p = [d0, d1, d2];
  let minD2 = Infinity,
    bestDiff = null;
  for (const [i, j, k] of spec.faceIdx) {
    const q = closestPointOnTriangle(p, spec.innerTet[i], spec.innerTet[j], spec.innerTet[k]),
      diff = sub(p, q),
      d2Sq = dot(diff, diff);
    if (d2Sq < minD2) {
      minD2 = d2Sq;
      bestDiff = diff;
    }
  }
  const distOut = Math.sqrt(minD2),
    distance = distOut - spec.bevel;
  if (distance >= 0) return null;
  return {
    distance,
    normal: distOut > 1e-7 ? mul(bestDiff, 1 / distOut) : insideNormal,
  };
}
class Lattice {
  constructor(p) {
    this.reset(p);
  }
  reset(p) {
    this.rigid = p.kind === 'crate';
    this.slides = this.rigid && !!p.large;
    this.shapeName = this.rigid ? 'cube' : SHAPES[p.shape] ? p.shape : 'cube';
    this.shapeDef = this.rigid ? null : SHAPES[this.shapeName];
    this.nodeCount = this.rigid ? NODE_COUNT : this.shapeDef.nodeCount;
    this.roll = null;
    this.settle = null;
    this.pendingRoll = null;
    this.tipping = null;
    this.tumble = null;
    this.faceSettling = false;
    this.lift = this.rigid ? bodyLift(p) : this.shapeDef.lift;
    // Half size of the rounded box that other bodies collide with, and its corner radius.
    this.half = this.slides ? LARGE_WIDTH / 2 - 0.025 : this.rigid ? 0.355 : this.shapeDef.half;
    this.rounding = this.rigid ? 0.025 : this.shapeDef.rounding;
    this.extent = this.slides ? LARGE_WIDTH / 2 : this.rigid ? WIDTH / 2 : this.shapeDef.extent;
    const baseRest = this.slides ? largeRest : this.rigid ? crateRest : this.shapeDef.rest;
    this.positions = baseRest.map((q) => [q[0] + p.x, q[1] + this.lift + (p.y || 0), q[2] + p.z]);
    this.velocities = baseRest.map(() => [p.vx || 0, p.vy || 0, p.vz || 0]);
    this.old = this.positions.map((p) => p.slice());
    this.sleeping = false;
    this.calm = 0;
    this.r = ident();
    this.center = [p.x, this.lift + (p.y || 0), p.z];
    this.previousCenter = this.center.slice();
    this.core = this.center.slice();
    this.coreVelocity = [0, 0, 0];
    this.support = null;
    this.carryVelocity = [0, 0, 0];
    this.state = p.state;
    this.deaths = p.deaths || 0;
  }
  setShape(shape) {
    const next = this.rigid ? 'cube' : SHAPES[shape] ? shape : 'cube';
    if (next === this.shapeName) return;
    const oldCenter = this.summarize().slice(),
      oldLift = this.lift,
      r = this.r.slice(),
      vMean = [0, 0, 0];
    for (const v of this.velocities) {
      vMean[0] += v[0] / this.nodeCount;
      vMean[1] += v[1] / this.nodeCount;
      vMean[2] += v[2] / this.nodeCount;
    }
    this.shapeName = next;
    this.shapeDef = SHAPES[next];
    this.nodeCount = this.shapeDef.nodeCount;
    this.lift = this.shapeDef.lift;
    this.half = this.shapeDef.half;
    this.rounding = this.shapeDef.rounding;
    this.extent = this.shapeDef.extent;
    const newCenter = [oldCenter[0], oldCenter[1] - oldLift + this.lift, oldCenter[2]];
    this.positions = this.shapeDef.rest.map((q) => [
      newCenter[0] + r[0] * q[0] + r[1] * q[1] + r[2] * q[2],
      newCenter[1] + r[3] * q[0] + r[4] * q[1] + r[5] * q[2],
      newCenter[2] + r[6] * q[0] + r[7] * q[1] + r[8] * q[2],
    ]);
    this.old = this.positions.map((q) => q.slice());
    this.velocities = this.shapeDef.rest.map(() => vMean.slice());
    this.center = newCenter.slice();
    this.previousCenter = newCenter.slice();
    this.core = newCenter.slice();
    this.sleeping = false;
    this.calm = 0;
  }
  // The solver's hot paths below run per node or tetrahedron, several times per step.
  // They work on scalars and shared scratch matrices to avoid temporary arrays; the
  // arithmetic order matches the vector helpers so results stay bit-identical.
  shape(g, stiffness) {
    const ids = g.ids,
      count = ids.length,
      positions = this.positions;
    let cx = 0,
      cy = 0,
      cz = 0;
    for (let n = 0; n < count; n++) {
      const p = positions[ids[n]];
      cx += p[0] / count;
      cy += p[1] / count;
      cz += p[2] / count;
    }
    const apq = scratchA.fill(0);
    for (let n = 0; n < count; n++) {
      const p = positions[ids[n]],
        q = g.q[n],
        px = p[0] - cx,
        py = p[1] - cy,
        pz = p[2] - cz;
      apq[0] += px * q[0];
      apq[1] += px * q[1];
      apq[2] += px * q[2];
      apq[3] += py * q[0];
      apq[4] += py * q[1];
      apq[5] += py * q[2];
      apq[6] += pz * q[0];
      apq[7] += pz * q[1];
      apq[8] += pz * q[2];
    }
    const r = rotation(multiply(apq, g.inverse, scratchF));
    for (let n = 0; n < count; n++) {
      const p = positions[ids[n]],
        q = g.q[n];
      p[0] += (cx + r[0] * q[0] + r[1] * q[1] + r[2] * q[2] - p[0]) * stiffness;
      p[1] += (cy + r[3] * q[0] + r[4] * q[1] + r[5] * q[2] - p[1]) * stiffness;
      p[2] += (cz + r[6] * q[0] + r[7] * q[1] + r[8] * q[2] - p[2]) * stiffness;
    }
    return r;
  }
  volume(t, lambda, dt) {
    const ids = t.ids,
      a = this.positions[ids[0]],
      b = this.positions[ids[1]],
      c = this.positions[ids[2]],
      d = this.positions[ids[3]];
    const abx = b[0] - a[0],
      aby = b[1] - a[1],
      abz = b[2] - a[2],
      acx = c[0] - a[0],
      acy = c[1] - a[1],
      acz = c[2] - a[2],
      adx = d[0] - a[0],
      ady = d[1] - a[1],
      adz = d[2] - a[2];
    // Cross products ac×ad, ad×ab and ab×ac are the volume gradients of b, c and d.
    const bx = acy * adz - acz * ady,
      by = acz * adx - acx * adz,
      bz = acx * ady - acy * adx,
      v = (abx * bx + aby * by + abz * bz) / 6;
    const gbx = bx * SIXTH,
      gby = by * SIXTH,
      gbz = bz * SIXTH,
      gcx = (ady * abz - adz * aby) * SIXTH,
      gcy = (adz * abx - adx * abz) * SIXTH,
      gcz = (adx * aby - ady * abx) * SIXTH,
      gdx = (aby * acz - abz * acy) * SIXTH,
      gdy = (abz * acx - abx * acz) * SIXTH,
      gdz = (abx * acy - aby * acx) * SIXTH,
      gax = (gbx + gcx + gdx) * -1,
      gay = (gby + gcy + gdy) * -1,
      gaz = (gbz + gcz + gdz) * -1;
    const alpha = 2e-11 / (dt * dt),
      denom =
        alpha +
        (gax * gax + gay * gay + gaz * gaz) +
        (gbx * gbx + gby * gby + gbz * gbz) +
        (gcx * gcx + gcy * gcy + gcz * gcz) +
        (gdx * gdx + gdy * gdy + gdz * gdz),
      dl = (-(v - t.volume) - alpha * lambda) / Math.max(1e-12, denom);
    const bound =
        Math.max(
          DMath.hypot(gax, gay, gaz),
          DMath.hypot(gbx, gby, gbz),
          DMath.hypot(gcx, gcy, gcz),
          DMath.hypot(gdx, gdy, gdz),
        ) * Math.abs(dl),
      limited = dl * Math.min(1, 0.045 / (bound || 1));
    a[0] += gax * limited;
    a[1] += gay * limited;
    a[2] += gaz * limited;
    b[0] += gbx * limited;
    b[1] += gby * limited;
    b[2] += gbz * limited;
    c[0] += gcx * limited;
    c[1] += gcy * limited;
    c[2] += gcz * limited;
    d[0] += gdx * limited;
    d[1] += gdy * limited;
    d[2] += gdz * limited;
    return lambda + limited;
  }
  strain() {
    const positions = this.positions,
      shapeEdges = this.rigid ? edges : this.shapeDef.edges;
    for (let i = 0; i < shapeEdges.length; i++) {
      const e = shapeEdges[i],
        a = positions[e.a],
        b = positions[e.b],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        dz = b[2] - a[2],
        l = DMath.hypot(dx, dy, dz),
        target = Math.max(e.length * 0.65, Math.min(e.length * 1.35, l));
      if (l > 1e-9 && l !== target) {
        const s = ((l - target) / l) * 0.5,
          cx = dx * s,
          cy = dy * s,
          cz = dz * s;
        a[0] += cx;
        a[1] += cy;
        a[2] += cz;
        b[0] -= cx;
        b[1] -= cy;
        b[2] -= cz;
      }
    }
  }
  summarize() {
    let x = 0,
      y = 0,
      z = 0;
    const count = this.nodeCount;
    for (let n = 0; n < count; n++) {
      const p = this.positions[n];
      x += p[0] / count;
      y += p[1] / count;
      z += p[2] / count;
    }
    this.center = [x, y, z];
    return this.center;
  }
  // Large crates: rigid translation only. Nodes return to the rest box around their centre.
  slide() {
    const [cx, cy, cz] = this.summarize();
    for (let n = 0; n < NODE_COUNT; n++) {
      const p = this.positions[n],
        q = largeRest[n];
      p[0] = cx + q[0];
      p[1] = cy + q[1];
      p[2] = cz + q[2];
    }
    this.r = ident();
  }
  orientation() {
    if (this.slides) {
      this.r = ident();
      return;
    }
    const points = this.rigid ? crateRest : this.shapeDef.rest,
      shape = this.rigid ? crateShape : this.shapeDef.globalShape,
      count = this.nodeCount,
      [cx, cy, cz] = this.center,
      a = scratchA.fill(0);
    for (let n = 0; n < count; n++) {
      const p = this.positions[n],
        q = points[n],
        px = p[0] - cx,
        py = p[1] - cy,
        pz = p[2] - cz;
      a[0] += px * q[0];
      a[1] += px * q[1];
      a[2] += px * q[2];
      a[3] += py * q[0];
      a[4] += py * q[1];
      a[5] += py * q[2];
      a[6] += pz * q[0];
      a[7] += pz * q[1];
      a[8] += pz * q[2];
    }
    this.r = rotation(multiply(a, shape.inverse, scratchF));
  }
  snapshot() {
    return {
      shape: this.shapeName,
      positions: this.positions.map((p) => p.slice()),
      velocities: this.velocities.map((v) => v.slice()),
      core: this.core.slice(),
      coreVelocity: this.coreVelocity.slice(),
      sleeping: this.sleeping,
      calm: this.calm,
      faceSettling: this.faceSettling,
    };
  }
  restore(s) {
    if (!this.rigid) {
      this.shapeName = SHAPES[s.shape] ? s.shape : 'cube';
      this.shapeDef = SHAPES[this.shapeName];
      this.nodeCount = this.shapeDef.nodeCount;
      this.lift = this.shapeDef.lift;
      this.half = this.shapeDef.half;
      this.rounding = this.shapeDef.rounding;
      this.extent = this.shapeDef.extent;
    }
    this.tumble = null;
    this.positions = s.positions.map((p) => p.slice());
    this.old = this.positions.map((p) => p.slice());
    this.velocities = s.velocities.map((v) => v.slice());
    this.sleeping = s.sleeping;
    this.calm = s.calm;
    this.faceSettling = !!s.faceSettling;
    this.summarize();
    this.orientation();
    this.core = (s.core || this.center).slice();
    this.coreVelocity = (s.coreVelocity || [0, 0, 0]).slice();
  }
}
class System {
  constructor() {
    this.bodies = new WeakMap();
    this.softness = 0.5;
    this.decay = 0.5;
    this.iterations = 5;
  }
  get(p) {
    let b = this.bodies.get(p);
    if (!b) {
      b = new Lattice(p);
      this.bodies.set(p, b);
    }
    return b;
  }
  reset() {
    this.bodies = new WeakMap();
  }
  translate(p, x, y, z, stop = false) {
    const b = this.get(p),
      delta = [x, y, z];
    for (const collection of [b.positions, b.old])
      for (const point of collection) for (let k = 0; k < 3; k++) point[k] += delta[k];
    for (const point of [b.center, b.previousCenter, b.core])
      for (let k = 0; k < 3; k++) point[k] += delta[k];
    p.x += x;
    p.y = (p.y || 0) + y;
    p.z += z;
    p.rx = p.x;
    p.rz = p.z;
    b.sleeping = false;
    b.calm = 0;
    if (stop) {
      p.vx = p.vy = p.vz = 0;
      b.velocities.forEach((v) => v.fill(0));
      b.coreVelocity.fill(0);
    }
  }
  snapshot(players) {
    return players.map((p) => this.get(p).snapshot());
  }
  restore(players, snapshots) {
    this.reset();
    players.forEach((p, i) => {
      if (snapshots?.[i]) this.get(p).restore(snapshots[i]);
    });
  }
  poke(p, point = [p.x, 0.8 + (p.y || 0), p.z]) {
    const b = this.get(p);
    b.sleeping = false;
    b.calm = 0;
    b.disturbance = 0.3;
    for (let i = 0; i < b.nodeCount; i++) {
      const d = len(sub(b.positions[i], point));
      b.velocities[i][1] -= 2.8 * DMath.exp((-d * d) / 0.045);
    }
  }
  contacts(world, p, b) {
    if (p.state === 'dead') return;
    const level = b.slides ? this.slideSupport(world, p, b) : null;
    for (let i = 0; i < b.nodeCount; i++) {
      const node = b.positions[i];
      const height = world.heightAt(node[0], node[2], (p.y || 0) + 0.2, p),
        old = b.old[i];
      if (
        (level === null ||
          (level !== false && height !== null && Math.abs(height - level) < 0.1)) &&
        height !== null &&
        height <= (p.y || 0) + 0.2 &&
        node[1] < height + 0.035 &&
        (old[1] > height - 0.14 || (p.state === 'alive' && Math.abs((p.y || 0) - height) < 0.18))
      ) {
        const penetration = height + 0.035 - node[1];
        node[1] = height + 0.035;
        const dx = node[0] - old[0] - (b.surfaceVelocity?.x || 0) * (this.contactStep || 0),
          dz = node[2] - old[2] - (b.surfaceVelocity?.z || 0) * (this.contactStep || 0),
          slip = DMath.hypot(dx, dz);
        // Coulomb floor friction: static contact sticks; sliding uses a smaller coefficient.
        const friction =
          b.roll || b.settle || b.faceSettling
            ? 0
            : !b.driven && slip < penetration * 0.65
              ? 1
              : Math.min(1, (penetration * (b.driven ? 0.12 : 0.38)) / (slip || 1));
        node[0] -= dx * friction;
        node[2] -= dz * friction;
      }
      for (const o of b.collisionBoxes || []) {
        if (node[1] > o.maxY - 0.005 || node[1] < o.minY) continue;
        const dx = node[0] - o.x,
          dz = node[2] - o.z,
          ex = (o.halfX ?? o.half) + 0.015 - Math.abs(dx),
          ez = (o.halfZ ?? o.half) + 0.015 - Math.abs(dz);
        if (ex > 0 && ez > 0) {
          // Only a node that came from below hits the underside. A wall standing on the floor
          // has its underside at floor level, where the bottom nodes rest (0.035 above it):
          // those are pushed aside, or a corner would be pressed into the seam and catch.
          if ((o.kind === 'block' || o.kind === 'grate') && old[1] < o.minY + 0.005) {
            node[1] = o.minY - 0.015;
            continue;
          }
          // A sliding crate running into a low step from the side (the far rim of a trench it
          // crosses on a crate filling it) climbs onto it instead of stopping. A node coming
          // down from above is pushed aside as before, so a crate still drops into a pit.
          if (
            b.slides &&
            p.state === 'alive' &&
            o.kind === 'block' &&
            old[1] < o.maxY &&
            o.maxY - node[1] < SLIDE_STEP_UP
          ) {
            node[1] = o.maxY + 0.035;
            continue;
          }
          if (ex < ez) node[0] += Math.sign(dx || 1) * ex;
          else node[2] += Math.sign(dz || 1) * ez;
        }
      }
    }
  }
  // A sliding crate cannot tip. It stands still while at least half of its base (8 of the 16
  // bottom nodes) is over the highest surface beneath it, so over a straight edge it can hang
  // out by about two thirds. With less it slips towards the drop, and with a quarter or less it
  // falls (b.airborne), straight down. Returns the supporting height, or false.
  slideSupport(world, p, b) {
    // Only surfaces at or below its base hold it: a rim it has already sunk past is a wall.
    const ceiling = b.center[1] - LARGE_WIDTH / 2 + 0.05,
      // Sampled slightly inside the base, so a crate lined up over a one-cell pit (0.94 in
      // 1.0) is not held up by a rim it only grazes.
      heights = SLIDE_BASE.map((n) => {
        const node = b.positions[n],
          inset = 1 - SLIDE_INSET / (LARGE_WIDTH / 2);
        return world.heightAt(
          b.center[0] + (node[0] - b.center[0]) * inset,
          b.center[2] + (node[2] - b.center[2]) * inset,
          ceiling,
          p,
        );
      }),
      top = Math.max(...heights.map((h) => (h === null ? -Infinity : h))),
      supported = heights.map((h) => h !== null && h > top - 0.1),
      count = supported.filter(Boolean).length;
    // One edge row of the base (or less) on a rim is not enough to hold it: it drops, and the
    // small overlap with the rim is pushed out by the block collision on the way down.
    b.airborne = count <= 4;
    if (b.airborne) return false;
    if (count < 8) {
      let dx = 0,
        dz = 0;
      SLIDE_BASE.forEach((n, k) => {
        if (supported[k]) return;
        dx += b.positions[n][0] - b.center[0];
        dz += b.positions[n][2] - b.center[2];
      });
      const length = DMath.hypot(dx, dz);
      if (length > 1e-6)
        for (const node of b.positions) {
          node[0] += (dx / length) * SLIP_STEP;
          node[2] += (dz / length) * SLIP_STEP;
        }
    }
    return top;
  }
  // Barrel behaviour after each step: spin by the distance rolled, tip over when it leaves a
  // ledge, run the roll's speed profile and end it when blocked, and start one from a push.
  // Large crates and barrels: a body pushed over an edge (for a barrel lying down, only head
  // first) pivots over it once its centre has passed it. Also runs the landing rock. Returns
  // true while the body is tipping.
  tipStep(world, p, b, center, grounded, dt, players = []) {
    if (b.tipping) return true;
    // A tip state left over from an undone move has nothing driving it any more.
    if (p.tipBase) p.tipBase = null;
    if (b.rockArmed && grounded && p.state === 'alive') {
      b.rockArmed = false;
      p.rockTime = 0;
    }
    if (p.rockTime < ROCK_TIME) p.rockTime += dt;
    const dx = center[0] - b.previousCenter[0],
      dz = center[2] - b.previousCenter[2];
    if (b.roll || p.state !== 'alive' || DMath.hypot(dx, dz) <= 1e-4) return false;
    const d = cardinal(dx, dz),
      axis = barrelAxis(p),
      headFirst = !p.barrel || p.upright || Math.abs(d.x * axis[0] + d.z * axis[2]) > 0.5,
      // A body about level with the edge (a crate on the floor below a low step) carries it on:
      // no drop there, so nothing to tip over.
      below = this.topBelow(
        p,
        center,
        (p.y || 0) + 0.2,
        players,
        world.heightAt(center[0], center[2], (p.y || 0) + 0.2, p),
      );
    if (!headFirst || (below !== null && below >= (p.y || 0) - 0.3)) return false;
    b.settle = null;
    this.startTip(world, p, b, center, d, Math.abs(dx * d.x + dz * d.z) / dt, players);
    return true;
  }
  barrelStep(world, p, b, center, vcom, grounded, dt, players) {
    const dx = center[0] - b.previousCenter[0],
      dz = center[2] - b.previousCenter[2];
    if (this.tipStep(world, p, b, center, grounded, dt, players)) return;
    if (!p.upright) {
      // Spin about the barrel's own axis, as a wheel rolling without slipping.
      const axis = barrelAxis(p);
      p.spin = (p.spin || 0) + (dz * axis[0] - dx * axis[2]) / BARREL_RADIUS;
    }
    const stop = () => {
      b.roll = null;
      vcom[0] = vcom[2] = 0;
      for (const v of b.velocities) v[0] = v[2] = 0;
      p.vx = p.vz = 0;
    };
    if (b.settle) {
      const k = b.settle.axis;
      b.settle.time += dt;
      if (
        b.pushingCrate ||
        p.state !== 'alive' ||
        b.settle.time > 0.8 ||
        (Math.abs(b.settle.target - center[k]) < 0.002 && Math.abs(b.settle.v) < 0.05)
      ) {
        b.settle = null;
        stop();
      }
    }
    if (b.roll) {
      // Off a ledge it keeps its roll through the fall and rolls on from where it lands.
      if (p.state === 'falling') return;
      const moved = dx * b.roll.x + dz * b.roll.z,
        ahead = this.bodyAhead(p, b.roll, players);
      // A body in the way stops the roll on contact, so the barrel never bulldozes it along.
      if (p.state !== 'alive' || ahead || moved < b.rollSpeed * dt * 0.5) {
        if (p.state === 'alive') this.barrelBlocked(p, b, center, ahead);
        stop();
        return;
      }
      if (b.rollPeaked)
        b.rollSpeed += (ROLL_CRUISE - b.rollSpeed) * (1 - DMath.exp(-dt * ROLL_EASE));
      else {
        b.rollSpeed = Math.min(ROLL_PEAK, b.rollSpeed + ROLL_ACCELERATION * dt);
        b.rollPeaked = b.rollSpeed >= ROLL_PEAK;
      }
      return;
    }
    // Pushed by anything: a jelly, or a crate or another barrel a jelly is pushing.
    if (p.upright || !b.touched || !grounded || b.airborne || p.state !== 'alive') return;
    const alongX = p.barrel === 'z',
      along = alongX ? vcom[0] : vcom[2],
      across = alongX ? vcom[2] : vcom[0];
    if (Math.abs(along) > ROLL_START && Math.abs(along) > Math.abs(across) * 1.5)
      this.startRoll(
        b,
        alongX ? { x: Math.sign(along), z: 0 } : { x: 0, z: Math.sign(along) },
        Math.abs(along),
        false,
      );
  }
  startRoll(b, direction, speed, peaked) {
    Object.assign(b, {
      roll: direction,
      rollSpeed: speed,
      rollPeaked: peaked,
      settle: null,
      sleeping: false,
      calm: 0,
    });
  }
  // The body touching a rolling barrel's leading face, if any.
  bodyAhead(p, d, players) {
    const reach = this.get(p).extent;
    return players.find((q) => {
      if (q === p || q.state === 'dead' || Math.abs((q.y || 0) - (p.y || 0)) > 0.3) return false;
      const other = this.get(q),
        width = reach + other.half + other.rounding,
        ahead = (q.x - p.x) * d.x + (q.z - p.z) * d.z,
        aside = (q.x - p.x) * d.z - (q.z - p.z) * d.x;
      return ahead > 0 && ahead < width + 0.03 && Math.abs(aside) < width - 0.1;
    });
  }
  // A blocked roll: a barrel lying across the roll takes it over, then this one knocks back
  // onto the centre of its free cell.
  barrelBlocked(p, b, center, hit) {
    const d = b.roll;
    // Handed over at the start of the next step, once the struck barrel is awake.
    if (hit?.barrel && !hit.upright && (hit.barrel === 'z') === (d.x !== 0))
      this.get(hit).pendingRoll = { direction: { ...d }, speed: b.rollSpeed };
    const k = d.x ? 0 : 2,
      sign = d.x || d.z;
    b.settle = { axis: k, target: Math.round(center[k] - sign * 0.3), v: 0, time: 0 };
  }
  // The barrel starts pivoting about the edge it is leaving, the edge line under its leading
  // face; `speed` is how fast it was pushed over.
  // Tipping over an edge has two parts. First the body pivots about the edge line under its
  // leading face, speeding up under gravity from the push. Past TIP_RELEASE it leaves the edge
  // and flies a ballistic arc, still turning at a steady rate, timed so that it lands lying
  // flat on the centre of the next cell. With no floor down there it just pivots a full
  // quarter turn and drops. `speed` is how fast it was pushed over.
  startTip(world, p, b, center, d, speed, players = []) {
    const k = d.x ? 0 : 2,
      sign = d.x || d.z,
      pivot = center.slice();
    pivot[k] = Math.round(center[k] - sign * 0.5) + sign * 0.5;
    pivot[1] = (p.y || 0) + 0.035;
    const landing = center.slice();
    landing[k] = pivot[k] + sign * 0.5;
    const ground = world.heightAt(landing[0], landing[2], (p.y || 0) - 0.3, p),
      // Bodies collide with nothing while it tips: whatever stands on the landing spot, below
      // the edge, is its floor, so it lands on top of a crate or barrel down there, not in it.
      floor = this.topBelow(p, landing, (p.y || 0) + 0.3, players, ground);
    landing[1] = floor === null ? null : floor + b.lift;
    b.tipping = {
      pivot,
      arm: sub(center, pivot),
      axis: [d.z, 0, -d.x],
      angle: 0,
      omega: Math.max(0.8, speed / 0.5),
      landing: floor === null ? null : landing,
      center: center.slice(),
    };
    Object.assign(p, { tipBase: slideOrientation(p), tipAxis: b.tipping.axis, tipAngle: 0 });
  }
  // Test rolling (world.rollByKey, local games only): a step with the roll key held
  // (input.roll) tumbles a jelly over its leading bottom edge, turning a die face; otherwise
  // it walks. A tumble only starts from standing on the floor, and not into a wall, a step up
  // or another body: then the jelly walks (and pushes) as usual.
  wantsTumble(world, p, b, input, magnitude, carried, players) {
    b.tumbleRest = Math.max(0, (b.tumbleRest || 0) - this.contactStep);
    if (!world.rollByKey || !input.roll || b.rigid || !magnitude || carried || b.tumbleRest > 0)
      return false;
    if (p.state !== 'alive' || p.launchTimer > 0 || Math.abs(p.vy || 0) > 0.5) return false;
    if (!world.supported(p)) return false;
    const d = cardinal(input.x, input.z),
      center = b.summarize(),
      y = p.y || 0,
      from = [Math.round(center[0]), Math.round(center[2])],
      to = [from[0] + d.x, from[1] + d.z];
    // Nothing standing in the way: a block or wall across the path, or a step up.
    if ((world.heightAt(to[0], to[1], y + 0.8, p) ?? -Infinity) > y + 0.1) return false;
    const mid = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2],
      spanX = d.x ? 0.5 : 0.35,
      spanZ = d.z ? 0.5 : 0.35;
    for (const o of b.collisionBoxes || [])
      if (
        o.maxY > y + 0.08 &&
        o.minY < y + 0.8 &&
        Math.abs(o.x - mid[0]) < (o.halfX ?? o.half) + spanX &&
        Math.abs(o.z - mid[1]) < (o.halfZ ?? o.half) + spanZ
      )
        return false;
    for (const q of players)
      if (
        q !== p &&
        q.state !== 'dead' &&
        Math.abs(q.x - to[0]) < 0.75 &&
        Math.abs(q.z - to[1]) < 0.75 &&
        Math.abs((q.y || 0) - y) < 0.8
      )
        return false;
    b.tumble = b.shapeDef.settlesOnFace
      ? this.faceTumble(b, center, input, magnitude)
      : {
          from: center.slice(),
          to: [to[0], center[1], to[1]],
          axis: [d.z, 0, -d.x],
          time: 0,
          offsets: b.positions.map((n) => sub(n, center)),
        };
    return true;
  }
  // A D4 tips flat over the edge of the face it stands on that leads the way it goes, on to
  // the next face. Its rounded body is the inner tetrahedron grown by the bevel, so turning
  // about that tetrahedron's edge keeps it touching the floor all the way over: no hop.
  faceTumble(b, center, input, magnitude) {
    const spec = b.shapeDef,
      r = b.r,
      way = [input.x / magnitude, 0, input.z / magnitude];
    spec.restMean ??= spec.rest
      .reduce((sum, q) => add(sum, q), [0, 0, 0])
      .map((v) => v / spec.rest.length);
    const corner = (i) => add(center, mv(r, sub(spec.innerTet[i], spec.restMean)));
    let down = 0;
    for (let f = 1; f < spec.facePlanes.length; f++)
      if (mv(r, spec.facePlanes[f].normal)[1] < mv(r, spec.facePlanes[down].normal)[1]) down = f;
    const ids = spec.faceIdx[down],
      corners = ids.map(corner),
      middle = mul(add(add(corners[0], corners[1]), corners[2]), 1 / 3);
    let best = null;
    for (let k = 0; k < 3; k++) {
      const a = corners[k],
        c = corners[(k + 1) % 3],
        out = sub(mul(add(a, c), 0.5), middle),
        lead = (out[0] * way[0] + out[2] * way[2]) / (DMath.hypot(out[0], out[2]) || 1);
      if (!best || lead > best.lead) best = { lead, a, c };
    }
    const pivot = best.a,
      edge = sub(best.c, best.a);
    let axis = mul(edge, 1 / (len(edge) || 1));
    // Turned the way that carries the centre forward.
    const swing = cross(axis, sub(center, pivot));
    if (swing[0] * way[0] + swing[2] * way[2] < 0) axis = mul(axis, -1);
    return {
      pivot,
      axis,
      turn: D4_TUMBLE_ANGLE,
      time: 0,
      offsets: b.positions.map((n) => sub(n, pivot)),
    };
  }
  // The centre follows a rolling cube: on to the next cell, rising by its half diagonal over
  // the edge, while the body turns a quarter turn; then the solver takes over again. True on
  // the step that sets it down.
  advanceTumble(b, dt) {
    const t = b.tumble;
    t.time = Math.min(TUMBLE_TIME, t.time + dt);
    const s = t.time / TUMBLE_TIME,
      angle = (t.turn ?? Math.PI / 2) * s,
      r = axisRotation(t.axis, angle),
      rise = 0.4 * (Math.SQRT2 * DMath.sin(angle + Math.PI / 4) - 1),
      // A faceted body turns about its pivot edge; the cube's centre follows its own arc.
      c = t.pivot ?? t.from.map((v, k) => v + (t.to[k] - v) * s + (k === 1 ? rise : 0));
    b.positions.forEach((n, i) => {
      const q = t.offsets[i];
      for (let k = 0; k < 3; k++)
        n[k] = c[k] + r[k * 3] * q[0] + r[k * 3 + 1] * q[1] + r[k * 3 + 2] * q[2];
    });
    if (s < 1) return false;
    b.tumble = null;
    b.tumbleRest = TUMBLE_REST;
    // It lands at rest: the turn does not carry on as speed.
    for (let n = 0; n < b.nodeCount; n++)
      for (let k = 0; k < 3; k++) b.old[n][k] = b.positions[n][k];
    return true;
  }
  // Whether a body just set down by a tumble rests on a floor right under it.
  tumbleLanded(world, p, b) {
    let x = 0,
      z = 0,
      bottom = Infinity;
    for (let n = 0; n < b.nodeCount; n++) {
      const q = b.positions[n];
      x += q[0] / b.nodeCount;
      z += q[2] / b.nodeCount;
      bottom = Math.min(bottom, q[1]);
    }
    const ground = world.heightAt(x, z, bottom + 0.2, p);
    return ground !== null && bottom - ground < 0.15;
  }
  // The highest roof among other bodies whose footprint takes in `spot`, up to `ceiling`, or
  // `floor` when none rises above it.
  topBelow(p, spot, ceiling, players, floor) {
    let top = floor;
    const reach = this.get(p).extent;
    for (const q of players) {
      if (q === p || q.state === 'dead') continue;
      const other = this.get(q),
        width = reach + other.extent - 0.1;
      if (Math.abs(q.x - spot[0]) > width || Math.abs(q.z - spot[2]) > width) continue;
      const roof = Math.max(...other.positions.map((n) => n[1]));
      if (roof <= ceiling && (top === null || roof > top)) top = roof;
    }
    return top;
  }
  advanceTip(p, b, dt) {
    const t = b.tipping,
      previous = t.center;
    let center;
    if (t.flight) {
      // In the air: a ballistic arc onto the landing spot, turning at a steady rate.
      const f = t.flight;
      f.time = Math.min(f.duration, f.time + dt);
      const s = f.time / f.duration;
      center = f.from.map((v, i) => v + (t.landing[i] - v) * s);
      center[1] = f.from[1] + f.vy * f.time - (FALL_GRAVITY / 2) * f.time * f.time;
      if (s >= 1) center[1] = t.landing[1];
      t.angle = f.angle + (Math.PI / 2 - f.angle) * s;
    } else {
      t.omega += TIP_GRAVITY * DMath.sin(t.angle + TIP_LEAN) * dt;
      t.angle = Math.min(Math.PI / 2, t.angle + t.omega * dt);
      const r = axisRotation(t.axis, t.angle);
      center = t.pivot.map(
        (v, i) => v + r[i * 3] * t.arm[0] + r[i * 3 + 1] * t.arm[1] + r[i * 3 + 2] * t.arm[2],
      );
      if (t.landing && t.angle >= TIP_RELEASE) {
        // Leave the edge with the swing's vertical speed; fall time to the landing height.
        const vy = (center[1] - previous[1]) / dt,
          drop = center[1] - t.landing[1],
          duration =
            (vy + Math.sqrt(vy * vy + 2 * FALL_GRAVITY * Math.max(0, drop))) / FALL_GRAVITY;
        t.flight = {
          from: center.slice(),
          vy,
          duration: Math.max(dt, duration),
          time: 0,
          angle: t.angle,
        };
      }
    }
    t.center = center;
    for (let n = 0; n < NODE_COUNT; n++)
      for (let i = 0; i < 3; i++) b.positions[n][i] = center[i] + largeRest[n][i];
    p.tipAngle = t.angle;
    if (t.angle < Math.PI / 2 || (t.flight && t.flight.time < t.flight.duration)) return;
    // Over: it now rests on its head (or side).
    p.pose = matrixProduct(axisRotation(t.axis, Math.PI / 2), p.tipBase);
    p.tipBase = null;
    if (p.barrel) {
      p.upright = !p.upright;
      p.spin = 0;
      // Back on its side: the mesh's long axis (first column) is the new rolling axis.
      if (!p.upright) p.barrel = Math.abs(p.pose[0]) > Math.abs(p.pose[6]) ? 'x' : 'z';
    }
    // Landed from a flight it comes to rest; dropping off a full pivot it keeps only the
    // vertical part of its swing, so it falls straight onto the cell centre.
    for (let n = 0; n < NODE_COUNT; n++) {
      b.old[n][0] = b.positions[n][0];
      b.old[n][2] = b.positions[n][2];
      if (t.flight) b.old[n][1] = b.positions[n][1];
    }
    b.tipping = null;
    b.rockArmed = true;
  }
  stackContact(pa, pb, a, b) {
    if (pa.state === 'dead' || pb.state === 'dead' || a.tipping || b.tipping) return false;
    const ac = a.summarize(),
      bc = b.summarize(),
      dy = ac[1] - bc[1];
    const reach = a.slides || b.slides ? a.extent + b.extent - 0.1 : 0.66;
    if (Math.abs(dy) < 0.36 || Math.abs(ac[0] - bc[0]) > reach || Math.abs(ac[2] - bc[2]) > reach)
      return false;
    const upper = dy > 0 ? a : b,
      lower = dy > 0 ? b : a;
    // A pointed D4 tetrahedron has no flat roof to stand on; pair() slides visitors down its slopes.
    if (!lower.rigid && lower.shapeName === 'd4') return false;
    // Only the upper body's nodes above the lower one's roof rest on it.
    const [lx, , lz] = lower.center,
      roof = lower.rigid
        ? lower.extent + 0.02
        : lower.shapeName === 'd20'
          ? 0.34
          : (lower.shapeDef.roof ?? lower.extent + 0.02),
      over = (n) => Math.abs(n[0] - lx) < roof && Math.abs(n[2] - lz) < roof,
      top = Math.max(...lower.positions.map((n) => n[1]));
    let bottom = Infinity;
    for (const n of upper.positions) if (over(n)) bottom = Math.min(bottom, n[1]);
    if (bottom > top + 0.065) return false;
    // Sunk deep into it, the body came in from the side (say, dropping off a ledge beside a
    // crate): side contacts separate them. Lifting it out here would fling it upwards.
    if (top - bottom > 0.2) return false;
    // Each node over the roof is held on it, like a node on the floor, so a body standing on
    // another settles flat instead of balancing on an edge. Pushes are upward only.
    for (const n of upper.positions) if (over(n) && n[1] < top + 0.012) n[1] = top + 0.012;
    upper.summarize();
    upper.support = dy > 0 ? pb : pa;
    return true;
  }
  pair(pa, pb, a, b) {
    if (pa.state === 'dead' || pb.state === 'dead' || (a.sleeping && b.sleeping)) return;
    const ac = a.summarize(),
      bc = b.summarize();
    if (DMath.hypot(ac[0] - bc[0], ac[1] - bc[1], ac[2] - bc[2]) > 1.5) return;
    if (this.stackContact(pa, pb, a, b)) return;
    let touching = false;
    // Symmetric node/rounded-body contacts. Contact corrections deform the lattice,
    // and their opposite impulses are distributed across the neighbour's mass.
    // Scalar form of the vector expressions, in the same arithmetic order.
    for (let side = 0; side < 2; side++) {
      const src = side ? b : a,
        dst = side ? a : b,
        r = dst.r,
        c = dst.center,
        srcCount = src.nodeCount,
        dstCount = dst.nodeCount;
      // A barrel pivoting over an edge is driven along its arc: others give way to it.
      if (src.tipping) continue;
      for (let nodeIndex = 0; nodeIndex < srcCount; nodeIndex++) {
        const node = src.positions[nodeIndex];
        const w0 = node[0] - c[0],
          w1 = node[1] - c[1],
          w2 = node[2] - c[2];
        const d0 = r[0] * w0 + r[3] * w1 + r[6] * w2,
          d1 = r[1] * w0 + r[4] * w1 + r[7] * w2,
          d2 = r[2] * w0 + r[5] * w1 + r[8] * w2;
        const hit = shapeContact(dst, d0, d1, d2);
        if (!hit) continue;
        touching = true;
        const distance = hit.distance,
          [l0, l1, l2] = hit.normal;
        const n0 = r[0] * l0 + r[1] * l1 + r[2] * l2,
          n1 = r[3] * l0 + r[4] * l1 + r[5] * l2,
          n2 = r[6] * l0 + r[7] * l1 + r[8] * l2;
        const push = Math.min(0.08, -distance) * 0.65,
          p0 = n0 * push,
          p1 = n1 * push,
          p2 = n2 * push;
        node[0] += p0;
        node[1] += p1;
        node[2] += p2;
        if (!dst.tipping)
          for (const other of dst.positions) {
            other[0] -= p0 / dstCount;
            other[1] -= p1 / dstCount;
            other[2] -= p2 / dstCount;
          }
        const old = src.old[nodeIndex],
          previous = dst.previousCenter,
          r0 = node[0] - old[0] - (c[0] - previous[0]),
          r1 = node[1] - old[1] - (c[1] - previous[1]),
          r2 = node[2] - old[2] - (c[2] - previous[2]),
          along = r0 * n0 + r1 * n1 + r2 * n2,
          t0 = r0 - n0 * along,
          t1 = r1 - n1 * along,
          t2 = r2 - n2 * along,
          distanceMoved = DMath.hypot(t0, t1, t2),
          friction = Math.min(1, (push * 0.28) / (distanceMoved || 1)),
          f0 = t0 * friction,
          f1 = t1 * friction,
          f2 = t2 * friction;
        node[0] -= f0;
        node[1] -= f1;
        node[2] -= f2;
        if (!dst.tipping)
          for (const other of dst.positions) {
            other[0] += f0 / dstCount;
            other[1] += f1 / dstCount;
            other[2] += f2 / dstCount;
          }
      }
    }
    if (touching && Math.abs(a.center[1] - b.center[1]) < 0.35) {
      a.touched = b.touched = true;
      if (a.rigid !== b.rigid) a.pushingCrate = b.pushingCrate = true;
    }
  }
  step(world, players, inputs, dt) {
    this.contactStep = dt;
    const events = [],
      lattices = players.map((p) => this.get(p));
    lattices.forEach((b) => (b.pushingCrate = b.touched = false));
    world.refresh(players);
    const previousCenters = lattices.map((b) => b.summarize().slice());
    const supports = lattices.map((b, i) => {
      const support = b.support,
        j = players.indexOf(support);
      return j >= 0 &&
        support.state !== 'dead' &&
        Math.abs(players[i].x - support.x) < 0.68 &&
        Math.abs(players[i].z - support.z) < 0.68
        ? j
        : -1;
    });
    players.forEach((p, i) => {
      p.spawn ??= { x: p.x, z: p.z };
      p.state ??= 'alive';
      p.y ??= 0;
      p.vy ??= 0;
      p.deaths ??= 0;
      p.respawnFlash = Math.max(0, (p.respawnFlash || 0) - dt);
      const b = lattices[i],
        input = inputs[i] || { x: 0, z: 0 },
        magnitude = p.launchTimer > 0 ? 0 : DMath.hypot(input.x, input.z);
      const belt =
          supports[i] >= 0
            ? { x: 0, z: 0 }
            : world.conveyorVelocity(
                p,
                b.rigid ? Math.min(...b.positions.map((n) => n[1])) - 0.035 : p.y || 0,
              ),
        onBelt = DMath.hypot(belt.x, belt.z) > 0.001;
      b.surfaceVelocity = belt;
      b.driven = magnitude > 0 || onBelt;
      b.driveDirection = magnitude > 0 ? input : onBelt ? belt : null;
      if (p.state === 'dead') {
        p.respawnTimer -= dt;
        const ready = p.respawnTimer <= 0,
          respawn = ready ? world.respawnState(p, players) : null,
          spawn = respawn?.position;
        // Ready but the spawn is taken or under a beam: the game outlines the body there.
        p.respawnBlocked = ready && !spawn;
        p.respawnThreat = !!respawn?.threat;
        if (spawn) {
          // A crate is teleported back above its spawn and drops into place.
          const crate = p.kind === 'crate';
          if (p.large)
            Object.assign(p, { upright: false, pose: null, spin: 0, tipBase: null, rockTime: 1 });
          Object.assign(p, spawn, {
            state: crate ? 'falling' : 'alive',
            y: (spawn.y || 0) + (crate ? CRATE_RESPAWN_DROP : 0),
            vy: 0,
            vx: 0,
            vz: 0,
            impact: 0,
            respawnFlash: 0.65,
            portalLock: null,
            portalCooldown: 0,
            deathReason: null,
            respawnBlocked: false,
            respawnThreat: false,
          });
          b.reset(p);
          events.push({ type: 'respawn', player: i });
        }
        return;
      }
      if (
        DMath.hypot(p.x - b.center[0], p.z - b.center[2]) > 0.25 ||
        Math.abs((p.y || 0) + b.lift - b.center[1]) > 0.5
      )
        b.reset(p);
      b.collisionBoxes = world
        .collisionBoxes()
        .filter(
          (o) =>
            world.blockSolid(p, o) &&
            Math.abs(o.x - p.x) < o.half + 1 &&
            Math.abs(o.z - p.z) < o.half + 1,
        );
      b.disturbance = Math.max(0, (b.disturbance || 0) - dt);
      const neighbour = players.some(
        (other, j) =>
          j !== i &&
          other.state !== 'dead' &&
          !lattices[j].sleeping &&
          (DMath.hypot(other.vx, other.vy || 0, other.vz) > 0.05 ||
            lattices[j].disturbance > 0 ||
            DMath.hypot(inputs[j]?.x || 0, inputs[j]?.z || 0) > 0) &&
          DMath.hypot(p.x - other.x, p.z - other.z) < 1.25,
      );
      if (b.pendingRoll) {
        this.startRoll(b, b.pendingRoll.direction, b.pendingRoll.speed, true);
        b.pendingRoll = null;
      }
      if (
        b.roll ||
        magnitude ||
        onBelt ||
        neighbour ||
        p.state === 'falling' ||
        !world.supported(p)
      ) {
        b.sleeping = false;
        b.calm = 0;
      }
      if (b.sleeping) return;
      for (let n = 0; n < b.nodeCount; n++) {
        const node = b.positions[n],
          old = b.old[n];
        old[0] = node[0];
        old[1] = node[1];
        old[2] = node[2];
      }
      b.previousCenter = b.center.slice();
      if (b.tipping) {
        this.advanceTip(p, b, dt);
        return;
      }
      // A finished tumble lands the body on its next face, which sounds like a landing; one
      // that carries it over the edge of the void lands on nothing and falls instead.
      if (b.tumble || this.wantsTumble(world, p, b, input, magnitude, supports[i] >= 0, players)) {
        if (this.advanceTumble(b, dt) && this.tumbleLanded(world, p, b))
          events.push({ type: 'tumble', player: i });
        return;
      }
      // Drive relative to the supporting body. Its displacement is added once below,
      // avoiding both sliding passengers and doubled carrier velocity.
      if (supports[i] >= 0) {
        p.vx -= b.carryVelocity[0];
        p.vz -= b.carryVelocity[2];
        for (const v of b.velocities) {
          v[0] -= b.carryVelocity[0];
          v[1] -= b.carryVelocity[1];
          v[2] -= b.carryVelocity[2];
        }
      }
      b.carryVelocity = [0, 0, 0];
      // Idle, a body brakes to a stop; a D4 righting itself is left free to swing its centre
      // over the edge it pivots on.
      const driveGain = magnitude ? 13 : onBelt ? 8 : b.faceSettling ? 0 : 18;
      const ax =
        p.state === 'alive' && !p.launchTimer
          ? ((magnitude ? (input.x / magnitude) * 2.6 : 0) + belt.x - (p.vx || 0)) * driveGain
          : 0;
      const az =
        p.state === 'alive' && !p.launchTimer
          ? ((magnitude ? (input.z / magnitude) * 2.6 : 0) + belt.z - (p.vz || 0)) * driveGain
          : 0;
      const rolling = b.roll && p.state !== 'dead',
        settle = !rolling && b.settle && p.state === 'alive' ? b.settle : null;
      // Settling is a stiff, slightly underdamped spring onto the cell centre: a small knock-back.
      if (settle)
        settle.v +=
          (SETTLE_STIFFNESS * (settle.target - b.center[settle.axis]) - SETTLE_DAMPING * settle.v) *
          dt;
      for (let n = 0; n < b.nodeCount; n++) {
        const v = b.velocities[n];
        v[0] = rolling
          ? b.roll.x * b.rollSpeed
          : settle
            ? settle.axis === 0
              ? settle.v
              : 0
            : v[0] + ax * dt;
        v[1] -= 15 * dt;
        v[2] = rolling
          ? b.roll.z * b.rollSpeed
          : settle
            ? settle.axis === 2
              ? settle.v
              : 0
            : v[2] + az * dt;
        for (let k = 0; k < 3; k++) b.positions[n][k] += v[k] * dt;
      }
    });
    const ascending = players
      .map((_, i) => i)
      .sort((a, b) => previousCenters[a][1] - previousCenters[b][1]);
    for (const i of ascending) {
      const b = lattices[i],
        j = supports[i];
      if (j < 0 || b.sleeping || players[i].state === 'dead') continue;
      const delta = sub(lattices[j].summarize(), previousCenters[j]);
      for (const n of b.positions) for (let k = 0; k < 3; k++) n[k] += delta[k];
      b.carryVelocity = mul(delta, 1 / dt);
    }
    lattices.forEach((b) => (b.support = null));
    const lambdas = lattices.map(
      (b) => new Float64Array((b.rigid ? tets : b.shapeDef.tets).length),
    );
    for (let iter = 0; iter < this.iterations; iter++) {
      players.forEach((p, i) => {
        const b = lattices[i];
        if (p.state === 'dead' || b.sleeping) return;
        if (p.kind === 'crate') {
          if (b.tipping) return;
          if (b.slides) b.slide();
          else {
            b.r = b.shape(crateShape, 1);
            b.summarize();
          }
          this.contacts(world, p, b);
          return;
        }
        const shapeGroups = b.shapeDef.groups,
          primaryCount = b.shapeDef.primaryGroupCount,
          shapeTets = b.shapeDef.tets;
        for (let g = 0; g < shapeGroups.length; g++)
          if (g < primaryCount || iter === 0)
            b.shape(
              shapeGroups[g],
              (g < primaryCount ? 0.045 : 0.008) * (1.3 - this.softness * 0.95),
            );
        shapeTets.forEach((t, j) => {
          lambdas[i][j] = b.volume(t, lambdas[i][j], dt);
        });
        b.strain();
        this.contacts(world, p, b);
      });
      for (let i = 0; i < players.length; i++)
        for (let j = i + 1; j < players.length; j++)
          this.pair(players[i], players[j], lattices[i], lattices[j]);
    }
    // Resolve from the bottom up, including sleeping supports and fast falling bodies.
    for (const i of ascending)
      for (const j of ascending)
        if (previousCenters[i][1] > previousCenters[j][1] + 0.35)
          this.stackContact(players[i], players[j], lattices[i], lattices[j]);
    players.forEach((p, i) => {
      const b = lattices[i];
      // The value a jelly shows for the number runes (see faceValue).
      if (!b.rigid) p.face = p.state === 'dead' ? 0 : faceValue(b.shapeName, b.r);
      if (p.state === 'dead' || b.sleeping) return;
      const center = b.summarize(),
        count = b.nodeCount,
        vcom = [0, 0, 0];
      b.orientation();
      const inverseDt = 1 / dt;
      for (let n = 0; n < count; n++) {
        const v = b.velocities[n],
          node = b.positions[n],
          old = b.old[n];
        for (let k = 0; k < 3; k++) {
          v[k] = (node[k] - old[k]) * inverseDt;
          vcom[k] += v[k] / count;
        }
      }
      // A sliding crate leaves a ledge only once clear of it, then drops straight down.
      if (b.slides && b.airborne && !b.roll) {
        vcom[0] = 0;
        vcom[2] = 0;
      }
      if (b.support) {
        const support = this.get(b.support),
          supportV = (support.summarize()[1] - support.previousCenter[1]) / dt;
        if (vcom[1] < supportV + 0.08) {
          const correction = supportV - vcom[1];
          for (const v of b.velocities) v[1] += correction;
          vcom[1] = supportV;
        }
      }
      // Remove only internal wobble, leaving translation and rigid angular motion intact.
      const inertia = new Array(9).fill(0),
        angular = [0, 0, 0],
        r = [0, 0, 0];
      for (let n = 0; n < count; n++) {
        const node = b.positions[n],
          velocity = b.velocities[n];
        r[0] = node[0] - center[0];
        r[1] = node[1] - center[1];
        r[2] = node[2] - center[2];
        const v0 = velocity[0] - vcom[0],
          v1 = velocity[1] - vcom[1],
          v2 = velocity[2] - vcom[2],
          r2 = r[0] * r[0] + r[1] * r[1] + r[2] * r[2];
        angular[0] += r[1] * v2 - r[2] * v1;
        angular[1] += r[2] * v0 - r[0] * v2;
        angular[2] += r[0] * v1 - r[1] * v0;
        for (let j = 0; j < 3; j++)
          for (let k = 0; k < 3; k++) inertia[j * 3 + k] += (j === k ? r2 : 0) - r[j] * r[k];
      }
      const touchingGround = b.positions.some((node) => {
          const height = world.heightAt(node[0], node[2], node[1] + 0.06, p);
          return height !== null && Math.abs(node[1] - height - 0.035) < 0.025;
        }),
        crateGrounded = b.rigid && touchingGround,
        stableCratePush = b.pushingCrate && touchingGround;
      let omega = mv(inverse(inertia), angular),
        // A D4 turning back onto a face (below): an extra spin about the pivot it stands on,
        // added straight to the node velocities.
        righting = null;
      if (b.slides) omega = [0, 0, 0];
      else if (b.rigid)
        omega = mul(omega, DMath.exp(-dt * (stableCratePush ? 50 : crateGrounded ? 2.5 : 0.12)));
      else if (p.state === 'alive') {
        omega = mul(omega, DMath.exp(-dt * 12));
        if (stableCratePush) {
          const tiltDamping = DMath.exp(-dt * 20);
          omega[0] *= tiltDamping;
          omega[2] *= tiltDamping;
        }
        // A D4 pushed along would tip onto an edge and balance there: on the ground it turns
        // the face nearest the floor flat down, so it slides like the cube. It turns pivoting
        // on what it stands on: turned about its centre, the edge would have to slide and
        // friction would hold it there.
        b.faceSettling = false;
        if (b.shapeDef.settlesOnFace && (touchingGround || b.support) && !b.tumble) {
          let down = null;
          for (const { normal } of b.shapeDef.facePlanes) {
            const n = mv(b.r, normal);
            if (!down || n[1] < down[1]) down = n;
          }
          // Turning `down` onto -Y: about down × (0, -1, 0), by the angle between them.
          const ax = down[2],
            az = -down[0],
            sine = DMath.hypot(ax, az);
          if (sine > 1e-4) {
            const angle = DMath.atan2(sine, -down[1]);
            b.faceSettling = angle > FACE_SETTLE_FREE;
            const speed = Math.min(6, angle * FACE_SETTLE_RATE) / sine,
              blend = 1 - DMath.exp(-dt * FACE_SETTLE_RESPONSE),
              turnX = (ax * speed - omega[0]) * blend,
              turnZ = (az * speed - omega[2]) * blend;
            let low = Infinity;
            for (let n = 0; n < count; n++) low = Math.min(low, b.positions[n][1]);
            const pivot = [0, 0, 0];
            let resting = 0;
            for (let n = 0; n < count; n++) {
              const node = b.positions[n];
              if (node[1] > low + 0.02) continue;
              for (let k = 0; k < 3; k++) pivot[k] += node[k];
              resting++;
            }
            righting = { turnX, turnZ, yaw: 0, pivot: pivot.map((v) => v / resting) };
          }
        }
        const face = nearestMovementFace(b.r, b.driveDirection || { x: 0, z: 0 }, b.shapeName);
        if (face) {
          const targetOmega = Math.max(-5.6, Math.min(5.6, face.angle * 14));
          const response = stableCratePush ? 50 : 10,
            yaw = (targetOmega - omega[1]) * (1 - DMath.exp(-dt * response));
          omega[1] += yaw;
          // Friction under its narrow base swings a D4 point first, and the turn above only
          // nudges the lattice: while it is driven, the flat face nearest the way it goes is
          // turned to lead, straight into the node velocities, and its point trails behind.
          if (b.shapeDef.settlesOnFace && b.driven) {
            righting ??= { turnX: 0, turnZ: 0, yaw: 0, pivot: center };
            righting.yaw = yaw;
          }
        }
      }
      const damping = DMath.exp(-dt * (3 + this.decay * 10)),
        // A sliding crate moves as one piece: no internal wobble survives the step.
        keep = b.slides ? 0 : damping;
      let energy = 0;
      for (let n = 0; n < count; n++) {
        const node = b.positions[n],
          v = b.velocities[n],
          s0 = node[0] - center[0],
          s1 = node[1] - center[1],
          s2 = node[2] - center[2],
          rigid0 = vcom[0] + (omega[1] * s2 - omega[2] * s1),
          rigid1 = vcom[1] + (omega[2] * s0 - omega[0] * s2),
          rigid2 = vcom[2] + (omega[0] * s1 - omega[1] * s0);
        v[0] = rigid0 + (v[0] - rigid0) * keep;
        v[1] = rigid1 + (v[1] - rigid1) * keep;
        v[2] = rigid2 + (v[2] - rigid2) * keep;
        if (righting) {
          // turn × (node − pivot): the turn about the pivot, which stays where it is.
          const { turnX, turnZ, yaw, pivot } = righting,
            r0 = node[0] - pivot[0],
            r1 = node[1] - pivot[1],
            r2 = node[2] - pivot[2];
          v[0] += yaw * s2 - turnZ * r1;
          v[1] += turnZ * r0 - turnX * r2;
          v[2] += turnX * r1 - yaw * s0;
        }
        energy += (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) / count;
      }
      Object.assign(p, {
        x: center[0],
        z: center[2],
        y: center[1] - b.lift,
        vx: vcom[0],
        vz: vcom[2],
        vy: vcom[1],
      });
      for (let k = 0; k < 3; k++) {
        b.coreVelocity[k] += ((center[k] - b.core[k]) * 64 - 8 * b.coreVelocity[k]) * dt;
        b.core[k] += b.coreVelocity[k] * dt;
        b.core[k] = Math.max(center[k] - 0.12, Math.min(center[k] + 0.12, b.core[k]));
      }
      if (p.barrel) this.barrelStep(world, p, b, center, vcom, crateGrounded, dt, players);
      else if (b.slides) this.tipStep(world, p, b, center, crateGrounded, dt, players);
      const driving = b.driven;
      const ground = world.heightAt(p.x, p.z, p.y + 0.2, p);
      const grounded = b.rigid
        ? crateGrounded
        : ground !== null && Math.abs(p.y - ground) < 0.15 && p.vy < 0.7;
      // A body pivoting over an edge may graze the floor mid-turn; it lands once it is over.
      if (p.state === 'falling' && (b.support || grounded) && !b.tipping) {
        p.state = 'alive';
        p.launchTimer = 0;
        events.push({ type: 'land', player: i });
      }
      if (
        p.state === 'alive' &&
        !b.support &&
        (b.rigid ? !crateGrounded : ground === null || p.y < ground - 0.2 || p.y > ground + 0.23)
      ) {
        p.state = 'falling';
        events.push({ type: 'fall', player: i });
      }
      if (p.state === 'falling' && p.y < -4) {
        p.state = 'dead';
        p.deaths++;
        p.respawnTimer = 0.55;
        p.vx = p.vz = 0;
        events.push({ type: 'death', player: i });
      }
      if (p.state === 'alive' && !driving && energy < 0.003) {
        b.calm += dt;
        if (b.calm > 0.65) {
          b.sleeping = true;
          b.velocities.forEach((v) => v.fill(0));
          p.vx = p.vy = p.vz = 0;
        }
      } else b.calm = 0;
    });
    world.refresh(players);
    return events;
  }
}
export {
  topFace,
  faceValue,
  System,
  bodyLift,
  LARGE_WIDTH,
  BARREL_RADIUS,
  ROLL_PEAK,
  slideOrientation,
  Lattice,
  rest,
  tets,
  edges,
  cells,
  RES,
  WIDTH,
  NODE_COUNT,
  rounded,
  det,
  nearestMovementFace,
  rotation,
  shapeSpec,
};
