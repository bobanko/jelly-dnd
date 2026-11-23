import { cross, normalize } from '../math.js';
import { box, sphere, rod, lowSphere } from '../mesh.js';
import { pressureSurface } from './mechanisms.js';
import { skullGeometry, placeMesh } from './skull.js';
export const beamColors = [
  [0.12, 1, 0.16],
  [0.035, 0.22, 1],
  [1, 0.065, 0.035],
  [0.72, 0.12, 1],
  [1, 0.68, 0.035],
  // Stone ("dark") trigger group: a pale, cold light.
  [0.62, 0.72, 0.78],
];
// Bubbles rise through a .51-unit column inside each jelly and wrap around.
export const BUBBLES = 7,
  BUBBLE_SPACING = 0.51 / BUBBLES;
// One classic guardian, facing local +Z. The body reuses the stone atlas;
// the eye and stalks use the existing glossy and emissive materials.
// The main eye glows in the colour of the group the beholder triggers; the stalk eyes in
// the colour of the group that puts it to sleep (the same colour when it never sleeps).
export function beholderGeometry(eye = beamColors[2], stalkEye = eye) {
  const mesh = [],
    hide = [0.32, 0.19, 0.16],
    dark = [0.055, 0.026, 0.032];
  sphere(mesh, [0, 0, 0], [0.35, 0.34, 0.31], hide, 14, null, lowSphere);
  // Flat triangle normals make the silhouette read like the faceted concept art.
  for (let i = 0; i < mesh.length; i += 36) {
    const a = mesh.slice(i, i + 3),
      b = mesh.slice(i + 12, i + 15),
      c = mesh.slice(i + 24, i + 27),
      n = normalize(
        cross(
          b.map((v, k) => v - a[k]),
          c.map((v, k) => v - a[k]),
        ),
      );
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) mesh[i + j * 12 + 3 + k] = n[k];
  }
  const eyeball = (p, r, eye) => {
    sphere(mesh, p, [r, r * 0.92, r * 0.68], dark, 1, null, lowSphere);
    // Eye light is steady; unlike flame material 4, it never jitters the vertices.
    sphere(mesh, [p[0], p[1], p[2] + r * 0.37], [r * 0.8, r * 0.72, r * 0.42], eye, 33);
    sphere(mesh, [p[0], p[1], p[2] + r * 0.76], [r * 0.13, r * 0.68, r * 0.09], dark);
    sphere(
      mesh,
      [p[0] - r * 0.23, p[1] + r * 0.28, p[2] + r * 0.74],
      [r * 0.12, r * 0.12, r * 0.05],
      eye.map((v) => 0.5 + v * 0.5),
      33,
    );
  };
  for (const degrees of [0, 45, 90, 135, 180, 225, 315]) {
    const a = (degrees * Math.PI) / 180,
      start = [Math.cos(a) * 0.27, Math.sin(a) * 0.27, 0],
      joint = [Math.cos(a + 0.12) * 0.41, Math.sin(a + 0.12) * 0.41, 0.015],
      tip = [Math.cos(a) * 0.51, Math.sin(a) * 0.51, 0.08];
    rod(mesh, start, joint, 0.052, hide, 14);
    rod(mesh, joint, tip, 0.043, hide, 14);
    sphere(mesh, tip, [0.086, 0.086, 0.08], hide, 14, null, lowSphere);
    eyeball([tip[0], tip[1], tip[2] + 0.05], 0.058, stalkEye);
  }
  eyeball([0, 0, 0.255], 0.225, eye);
  // A heavy angular brow frames the large slit eye.
  rod(mesh, [-0.23, 0.07, 0.29], [0, 0.21, 0.295], 0.055, hide, 14);
  rod(mesh, [0, 0.21, 0.295], [0.23, 0.07, 0.29], 0.055, hide, 14);
  // A lighter lower lid closes the frame, so the eye sits in a socket.
  rod(mesh, [-0.21, -0.08, 0.3], [0, -0.2, 0.3], 0.04, hide, 14);
  rod(mesh, [0, -0.2, 0.3], [0.21, -0.08, 0.3], 0.04, hide, 14);
  return mesh;
}
export function droneGeometry(color) {
  const mesh = [],
    crystal = [],
    bronze = [0.38, 0.24, 0.1];
  // A faceted spindle: `rings` are [height, radius] pairs, `place` maps local points (for
  // the small tilted shards). Facets alternate in brightness so the cut reads at a glance.
  const facets = (rings, sides, place = (p) => p, shade = 1) => {
    for (let r = 0; r < rings.length - 1; r++)
      for (let i = 0; i < sides; i++) {
        const a = (i * Math.PI * 2) / sides,
          b = ((i + 1) * Math.PI * 2) / sides,
          p = (ring, angle) =>
            place([Math.cos(angle) * ring[1], ring[0], Math.sin(angle) * ring[1]]),
          quad = [p(rings[r], a), p(rings[r + 1], a), p(rings[r + 1], b), p(rings[r], b)],
          uv = [
            [0, 0],
            [0, 1],
            [1, 1],
            [1, 0],
          ];
        for (const triangle of [
          [0, 1, 2],
          [0, 2, 3],
        ]) {
          const ps = triangle.map((i) => quad[i]),
            n = normalize(
              cross(
                ps[1].map((v, k) => v - ps[0][k]),
                ps[2].map((v, k) => v - ps[0][k]),
              ),
            );
          if (Math.hypot(...n) < 0.1) continue;
          for (const j of triangle)
            crystal.push(
              ...quad[j],
              ...n,
              ...color.map((v) => v * shade * (0.6 + (i % 3) * 0.16 + r * 0.04)),
              25,
              ...uv[j],
            );
        }
      }
  };
  // The main crystal: a long upper point, a cut girdle and a shorter lower point.
  facets(
    [
      [-0.56, 0],
      [-0.3, 0.17],
      [-0.08, 0.27],
      [0.14, 0.3],
      [0.3, 0.2],
      [0.56, 0],
    ],
    8,
  );
  const main = crystal.length;
  // A crown of three small shards leaning out of the upper ring.
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI * 2) / 3 + 0.9,
      tilt = 0.55,
      c = Math.cos(tilt),
      t = Math.sin(tilt);
    facets(
      [
        [-0.09, 0],
        [0.02, 0.05],
        [0.17, 0],
      ],
      5,
      ([x, y, z]) => {
        // Lean outwards about the shard's base, then turn to its place on the ring.
        const ox = x * c + y * t,
          oy = -x * t + y * c;
        return [
          Math.cos(a) * (0.3 + ox) - Math.sin(a) * z,
          0.24 + oy,
          Math.sin(a) * (0.3 + ox) + Math.cos(a) * z,
        ];
      },
      1.15,
    );
  }
  for (const y of [-0.23, 0.16]) {
    pressureSurface(
      mesh,
      [0, y, 0],
      [
        [0.245, 0],
        [0.295, 0],
        [0.315, 0.015],
        [0.315, 0.05],
        [0.29, 0.065],
        [0.245, 0.065],
        [0.245, 0],
      ],
      bronze,
      12,
      0,
      8,
    );
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + 0.4;
      sphere(
        mesh,
        [Math.cos(a) * 0.306, y + 0.035, Math.sin(a) * 0.306],
        [0.023, 0.023, 0.023],
        [0.68, 0.45, 0.18],
        12,
      );
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + 0.4,
      x = Math.cos(a) * 0.29,
      z = Math.sin(a) * 0.29;
    rod(mesh, [x, -0.16, z], [x, 0.18, z], 0.025, bronze, 12);
  }
  // Glowing gems set into the lower ring, between its rivets.
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + 0.4 + Math.PI / 4;
    sphere(
      mesh,
      [Math.cos(a) * 0.315, -0.195, Math.sin(a) * 0.315],
      [0.032, 0.04, 0.032],
      color,
      33,
    );
  }
  // A small luminous heart is visible through the independently blended facets.
  for (let k = 0; k < main; k += 12)
    mesh.push(
      crystal[k] * 0.26,
      crystal[k + 1] * 0.32,
      crystal[k + 2] * 0.26,
      ...crystal.slice(k + 3, k + 6),
      ...color,
      4,
      0,
      0,
    );
  return { mesh, crystal };
}
export function archerGeometry() {
  const mesh = [],
    bone = [0.72, 0.67, 0.47],
    dark = [0.028, 0.023, 0.018],
    joint = (p, r = 0.037) => sphere(mesh, p, [r, r, r], bone),
    limb = (a, b, w = 0.05) => {
      rod(mesh, a, b, w, bone);
      joint(a, w * 0.65);
      joint(b, w * 0.65);
    };
  // The shared skull, with embers glowing in its sockets.
  const skullFrom = mesh.length,
    sockets = skullGeometry(mesh, { bone, dark, scale: 1.12 });
  for (const socket of sockets)
    sphere(
      mesh,
      [socket[0], socket[1], socket[2] + 0.024],
      [0.012, 0.016, 0.009],
      [1.6, 0.38, 0.035],
      4,
    );
  placeMesh(mesh, skullFrom, [0, 1.02, 0]);
  limb([0, 0.41, 0], [0, 0.88, 0], 0.055);
  for (let i = 0; i < 4; i++)
    for (const s of [-1, 1]) {
      const y = 0.79 - i * 0.073;
      rod(mesh, [s * 0.02, y, -0.025], [s * (0.17 - i * 0.013), y - 0.017, 0.005], 0.028, bone);
      rod(
        mesh,
        [s * (0.17 - i * 0.013), y - 0.017, 0.005],
        [s * 0.07, y - 0.043, 0.095],
        0.026,
        bone,
      );
    }
  limb([-0.17, 0.83, 0], [0.17, 0.83, 0], 0.045);
  sphere(mesh, [0, 0.43, 0], [0.12, 0.07, 0.075], bone);
  for (const s of [-1, 1]) {
    limb([s * 0.075, 0.41, 0], [s * 0.115, 0.22, s * 0.025], 0.055);
    limb([s * 0.115, 0.22, s * 0.025], [s * 0.14, 0.04, 0.035], 0.045);
    box(mesh, [s * 0.14, 0.035, 0.09], [0.09, 0.065, 0.18], bone, 0.02, 1, 2);
  }
  // One arm holds the bow, the other draws the string back to the ribs.
  limb([-0.17, 0.83, 0], [-0.22, 0.65, 0.16], 0.044);
  limb([-0.22, 0.65, 0.16], [-0.09, 0.57, 0.34], 0.038);
  limb([0.17, 0.83, 0], [0.27, 0.64, -0.045], 0.044);
  limb([0.27, 0.64, -0.045], [0.025, 0.57, 0.09], 0.038);
  sphere(mesh, [-0.09, 0.57, 0.34], [0.043, 0.043, 0.048], bone);
  sphere(mesh, [0.025, 0.57, 0.09], [0.042, 0.042, 0.042], bone);
  return mesh;
}
export function bowGeometry() {
  const mesh = [],
    points = [
      [-0.09, 0.19, 0.21],
      [-0.09, 0.29, 0.32],
      [-0.09, 0.43, 0.4],
      [-0.09, 0.57, 0.42],
      [-0.09, 0.71, 0.4],
      [-0.09, 0.85, 0.32],
      [-0.09, 0.95, 0.21],
    ];
  for (let i = 1; i < points.length; i++)
    rod(mesh, points[i - 1], points[i], 0.035, [0.44, 0.23, 0.075], 11);
  rod(mesh, [-0.09, 0.51, 0.42], [-0.09, 0.63, 0.42], 0.047, [0.13, 0.08, 0.04], 13);
  return mesh;
}
