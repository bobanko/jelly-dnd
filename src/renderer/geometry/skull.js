import { box, sphere } from '../mesh.js';
import { cross, normalize } from '../math.js';
const jellySockets = [0.018, 0.035, 0.027];
export const JELLY_IVORY = [0.88, 0.84, 0.65],
  JELLY_BONE_CENTER = [0, -0.205, -0.025],
  JELLY_BONE_TILT = 0.38;

export function jellySkullGeometry(mesh) {
  for (const vertex of jellySkullMesh()) mesh.push(vertex);
}

let cachedSkull, supportVertices;
export function jellySkullMesh() {
  if (!cachedSkull) {
    cachedSkull = [];
    sculptJellySkull(cachedSkull);
  }
  return cachedSkull;
}

// Trace the cranium from the front (+z) to the back, sinking the sockets into its surface.
function jellyCranium(azimuth, polar) {
  const ring = Math.sin(polar),
    height = Math.sin(azimuth) * ring,
    x = Math.cos(azimuth) * ring * 0.178 * (1 + height * 0.13),
    y = 0.047 + height * 0.153,
    facing = Math.cos(polar),
    z = -0.007 + facing * 0.147;
  if (facing <= 0) return { position: [x, y, z], shade: 0 };

  const eyeY = y - 0.038,
    eyeX = Math.abs(x) - 0.07 - eyeY * 0.2,
    eye = Math.hypot(eyeX / 0.055, eyeY / 0.061),
    noseY = (y + 0.046) / 0.026,
    noseWidth = 0.025 * (1 - Math.max(-1, Math.min(1, noseY)) * 0.48),
    nose = Math.hypot(x / noseWidth, noseY);
  const depth = 0.029 * socketFalloff(eye, 0.47) + 0.019 * socketFalloff(nose, 0.24),
    shade = Math.max(socketFalloff(eye, 0.76), socketFalloff(nose, 0.63));
  return { position: [x, y, z - depth], shade };
}

function socketFalloff(radius, inner) {
  const t = Math.max(0, Math.min(1, (1 - radius) / (1 - inner)));
  return t * t * (3 - 2 * t);
}

function sculptJellySkull(mesh) {
  const rings = 25,
    segments = 48,
    delta = 0.001;
  const tangent = (a, b) => b.position.map((v, i) => v - a.position[i]);
  const surface = Array.from({ length: rings + 1 }, (_, row) => {
    // Keep more detail where the eyes and nose interrupt the smooth silhouette.
    const polar = Math.PI * (row / rings) ** 1.45,
      sample = Math.max(delta, Math.min(Math.PI - delta, polar));
    return Array.from({ length: segments }, (_, col) => {
      const azimuth = (col / segments) * Math.PI * 2,
        { position, shade } = jellyCranium(azimuth, polar),
        across = tangent(
          jellyCranium(azimuth - delta, sample),
          jellyCranium(azimuth + delta, sample),
        ),
        along = tangent(
          jellyCranium(azimuth, sample - delta),
          jellyCranium(azimuth, sample + delta),
        ),
        normal = normalize(cross(along, across)),
        color = JELLY_IVORY.map((v, i) => v + (jellySockets[i] - v) * shade);
      return [...position, ...normal, ...color, 1, 0, 0];
    });
  });
  for (let row = 0; row < rings; row++) {
    const front = surface[row],
      back = surface[row + 1];
    for (let col = 0; col < segments; col++) {
      const next = (col + 1) % segments;
      if (row < rings - 1) mesh.push(...front[col], ...back[col], ...back[next]);
      if (row > 0) mesh.push(...front[col], ...back[next], ...front[next]);
    }
  }
  // Three blunt teeth break up the silhouette below the cheeks.
  for (const [x, y] of [
    [-0.038, -0.108],
    [0, -0.115],
    [0.038, -0.108],
  ])
    box(mesh, [x, y, 0.053], [0.035, 0.066, 0.077], JELLY_IVORY, 0.012, 1, 2);
}

// Project the distinct model vertices so a tumbling skull can land on its jaw, brow or crown.
export function jellySkullBounds(rotation) {
  if (!supportVertices) {
    const mesh = jellySkullMesh(),
      seen = new Set();
    supportVertices = [];
    for (let i = 0; i < mesh.length; i += 12) {
      const point = mesh.slice(i, i + 3),
        key = point.join(',');
      if (!seen.has(key)) {
        seen.add(key);
        supportVertices.push(...point);
      }
    }
  }
  const min = [],
    max = [];
  for (let axis = 0; axis < 3; axis++) {
    let lo = Infinity,
      hi = -Infinity;
    const a = rotation[axis * 3],
      b = rotation[axis * 3 + 1],
      c = rotation[axis * 3 + 2];
    for (let i = 0; i < supportVertices.length; i += 3) {
      const d = a * supportVertices[i] + b * supportVertices[i + 1] + c * supportVertices[i + 2];
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    }
    min.push(lo);
    max.push(hi);
  }
  return { min, max };
}

export function jellyBoneGeometry(mesh, center, tilt = 0, shape) {
  const c = Math.cos(tilt),
    s = Math.sin(tilt),
    axis = [c, s, 0];
  sphere(mesh, center, [0.145, 0.019, 0.019], JELLY_IVORY, 1, [axis, [-s, c, 0], [0, 0, 1]], shape);
  for (const end of [-1, 1])
    sphere(
      mesh,
      center.map((v, k) => v + axis[k] * end * 0.135),
      [0.025, 0.025, 0.025],
      JELLY_IVORY,
      1,
      null,
      shape,
    );
}

// The archer and decor skull, built facing +z with a cranium half-width of 0.145 units: a rounded
// vault, brow and cheekbones, a narrower upper jaw and separate mandible, slanted sockets,
// a heart-shaped nasal cavity and two rows of individual teeth. Returns the socket centres
// so callers can light them (the archer's embers).
export function skullGeometry(mesh, { bone, dark, scale = 1 }) {
  const at = (p) => p.map((v) => v * scale),
    size = (v) => v.map((x) => x * scale),
    tilt = (angle) => [
      [Math.cos(angle), Math.sin(angle), 0],
      [-Math.sin(angle), Math.cos(angle), 0],
      [0, 0, 1],
    ];
  sphere(mesh, at([0, 0.02, -0.012]), size([0.145, 0.135, 0.15]), bone, 1);
  sphere(mesh, at([0, 0.01, 0.07]), size([0.12, 0.06, 0.08]), bone, 1);
  for (const side of [-1, 1])
    sphere(mesh, at([side * 0.085, -0.048, 0.07]), size([0.045, 0.034, 0.045]), bone, 1);
  sphere(mesh, at([0, -0.088, 0.062]), size([0.086, 0.044, 0.074]), bone, 1);
  sphere(mesh, at([0, -0.14, 0.038]), size([0.076, 0.03, 0.07]), bone, 1);
  const sockets = [-1, 1].map((side) => at([side * 0.052, -0.008, 0.12]));
  sockets.forEach((socket, i) =>
    sphere(mesh, socket, size([0.041, 0.043, 0.03]), dark, 1, tilt((i ? -1 : 1) * 0.22)),
  );
  for (const side of [-1, 1])
    sphere(
      mesh,
      at([side * 0.009, -0.055, 0.135]),
      size([0.011, 0.021, 0.01]),
      dark,
      1,
      tilt(side * 0.45),
    );
  box(mesh, at([0, -0.114, 0.122]), size([0.1, 0.009, 0.02]), dark, 0.002 * scale, 1, 1);
  for (let k = -2.5; k <= 2.5; k++)
    box(
      mesh,
      at([k * 0.019, -0.099, 0.128]),
      size([0.016, 0.022, 0.014]),
      bone,
      0.004 * scale,
      1,
      2,
    );
  for (let k = -1.5; k <= 1.5; k++)
    box(
      mesh,
      at([k * 0.019, -0.127, 0.118]),
      size([0.016, 0.018, 0.014]),
      bone,
      0.004 * scale,
      1,
      2,
    );
  return sockets;
}
// Moves a mesh built at the origin: scale is already applied, then turn about +y and translate.
export function placeMesh(mesh, from, center, angle = 0) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  for (let k = from; k < mesh.length; k += 12)
    for (const offset of [0, 3]) {
      const x = mesh[k + offset],
        z = mesh[k + offset + 2];
      mesh[k + offset] = (offset ? 0 : center[0]) + x * c + z * s;
      mesh[k + offset + 1] += offset ? 0 : center[1];
      mesh[k + offset + 2] = (offset ? 0 : center[2]) - x * s + z * c;
    }
}
