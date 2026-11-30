import { box } from '../mesh.js';
// Number runes and their sigils (see world/runes.js): flat stone tiles set in the floor with
// glowing inlays. The inlays are material 33 (emissive); propVS dims or lights them by the
// group's state (instance extra.y, extra.w < 0 marks a rune piece).

// Glow per trigger colour, as bright as the beams of the same group.
export const RUNE_GLOW = {
  green: [0.3, 1, 0.12],
  blue: [0.08, 0.38, 1],
  red: [1, 0.09, 0.04],
  violet: [0.72, 0.14, 1],
  amber: [1, 0.5, 0.04],
  dark: [0.62, 0.66, 0.72],
};
// Rune states as propVS reads them from extra.y.
export const RUNE_IDLE = 0,
  RUNE_PARTIAL = 1,
  RUNE_ACTIVE = 2;

// A stroke font for the inlays: polylines in a 0.6 × 1 cell, y up.
const GLYPHS = {
  0: [
    [
      [0.15, 0],
      [0.45, 0],
      [0.6, 0.15],
      [0.6, 0.85],
      [0.45, 1],
      [0.15, 1],
      [0, 0.85],
      [0, 0.15],
      [0.15, 0],
    ],
  ],
  1: [
    [
      [0.1, 0.78],
      [0.33, 1],
      [0.33, 0],
    ],
    [
      [0.08, 0],
      [0.58, 0],
    ],
  ],
  2: [
    [
      [0, 0.82],
      [0.15, 1],
      [0.45, 1],
      [0.6, 0.85],
      [0.6, 0.62],
      [0, 0],
      [0.6, 0],
    ],
  ],
  3: [
    [
      [0, 0.85],
      [0.15, 1],
      [0.45, 1],
      [0.6, 0.85],
      [0.6, 0.64],
      [0.45, 0.5],
      [0.2, 0.5],
    ],
    [
      [0.45, 0.5],
      [0.6, 0.36],
      [0.6, 0.15],
      [0.45, 0],
      [0.15, 0],
      [0, 0.15],
    ],
  ],
  4: [
    [
      [0.45, 0],
      [0.45, 1],
      [0, 0.32],
      [0.62, 0.32],
    ],
  ],
  5: [
    [
      [0.6, 1],
      [0.03, 1],
      [0, 0.56],
      [0.45, 0.56],
      [0.6, 0.41],
      [0.6, 0.15],
      [0.45, 0],
      [0.15, 0],
      [0, 0.15],
    ],
  ],
  6: [
    [
      [0.55, 1],
      [0.22, 1],
      [0, 0.75],
      [0, 0.15],
      [0.15, 0],
      [0.45, 0],
      [0.6, 0.15],
      [0.6, 0.4],
      [0.45, 0.55],
      [0.15, 0.55],
      [0, 0.42],
    ],
  ],
  7: [
    [
      [0, 1],
      [0.6, 1],
      [0.2, 0],
    ],
  ],
  8: [
    [
      [0.15, 0.52],
      [0.02, 0.66],
      [0.02, 0.86],
      [0.16, 1],
      [0.44, 1],
      [0.58, 0.86],
      [0.58, 0.66],
      [0.45, 0.52],
      [0.15, 0.52],
      [0, 0.37],
      [0, 0.15],
      [0.15, 0],
      [0.45, 0],
      [0.6, 0.15],
      [0.6, 0.37],
      [0.45, 0.52],
    ],
  ],
  9: [
    [
      [0.6, 0.58],
      [0.45, 0.45],
      [0.15, 0.45],
      [0, 0.6],
      [0, 0.85],
      [0.15, 1],
      [0.45, 1],
      [0.6, 0.85],
      [0.6, 0.25],
      [0.38, 0],
      [0.05, 0],
    ],
  ],
  Σ: [
    [
      [0.6, 0.86],
      [0.6, 1],
      [0, 1],
      [0.34, 0.5],
      [0, 0],
      [0.6, 0],
      [0.6, 0.14],
    ],
  ],
  '=': [
    [
      [0.04, 0.66],
      [0.56, 0.66],
    ],
    [
      [0.04, 0.34],
      [0.56, 0.34],
    ],
  ],
  '>': [
    [
      [0.06, 0.88],
      [0.56, 0.5],
      [0.06, 0.12],
    ],
  ],
  '<': [
    [
      [0.54, 0.88],
      [0.04, 0.5],
      [0.54, 0.12],
    ],
  ],
};
const ADVANCE = 0.84;

// One straight inlay stroke on the tile top, from a to b (world x, z).
function stroke(mesh, a, b, y, width, color, material = 33) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    length = Math.hypot(dx, dz);
  if (length < 1e-6) return;
  const s = dx / length,
    c = dz / length,
    from = mesh.length;
  box(mesh, [0, 0, 0], [width, 0.008, length + width * 0.55], color, 0.003, material, 2);
  for (let k = from; k < mesh.length; k += 12) {
    const x = mesh[k],
      z = mesh[k + 2],
      nx = mesh[k + 3],
      nz = mesh[k + 5];
    mesh[k] = (a[0] + b[0]) * 0.5 + x * c + z * s;
    mesh[k + 1] += y;
    mesh[k + 2] = (a[1] + b[1]) * 0.5 - x * s + z * c;
    mesh[k + 3] = nx * c + nz * s;
    mesh[k + 5] = -nx * s + nz * c;
  }
}
function polyline(mesh, points, y, width, color) {
  for (let i = 0; i + 1 < points.length; i++)
    stroke(mesh, points[i], points[i + 1], y, width, color);
}

// Writes text centred at (x, z) on the plane y, reading towards +z (the default camera).
// The glyphs shrink to fit maxWidth.
export function inlayText(mesh, text, [x, y, z], height, color, maxWidth = 0.6) {
  const glyphs = [...text].filter((ch) => GLYPHS[ch]),
    width = glyphs.length ? (glyphs.length - 1) * ADVANCE + 0.6 : 0,
    scale = Math.min(height, maxWidth / Math.max(width, 0.6)),
    left = x - (width * scale) / 2,
    stem = Math.max(0.024, scale * 0.17);
  glyphs.forEach((ch, i) => {
    for (const path of GLYPHS[ch])
      polyline(
        mesh,
        path.map(([u, v]) => [left + (i * ADVANCE + u) * scale, z + (0.5 - v) * scale]),
        y,
        stem,
        color,
      );
  });
}

// The stone slab both tiles stand on: a thin dark slab on the floor block with a low raised
// rim, so jellies slide on and off.
function slab(mesh, [x, y, z]) {
  box(mesh, [x, y + 0.008, z], [0.86, 0.016, 0.86], [0.16, 0.15, 0.16], 0.006, 0, 2);
  for (let k = 0; k < 4; k++) {
    const along = k < 2,
      side = k % 2 ? 1 : -1;
    box(
      mesh,
      along ? [x, y + 0.015, z + side * 0.4] : [x + side * 0.4, y + 0.015, z],
      along ? [0.86, 0.03, 0.06] : [0.06, 0.03, 0.74],
      [0.3, 0.27, 0.26],
      0.01,
      0,
      2,
    );
  }
}

// The glowing frame inside the rim, with the corner hooks of the concept art.
function frame(mesh, [x, y, z], color, inset = 0.3) {
  const r = inset,
    cut = 0.07;
  polyline(
    mesh,
    [
      [x - r + cut, z - r],
      [x + r - cut, z - r],
      [x + r, z - r + cut],
      [x + r, z + r - cut],
      [x + r - cut, z + r],
      [x - r + cut, z + r],
      [x - r, z + r - cut],
      [x - r, z - r + cut],
      [x - r + cut, z - r],
    ],
    y,
    0.022,
    color,
  );
}

// A rune: frame plus, for a lone rune, its condition; in a group, the group's diamond mark
// (the number lives on the sigil).
export function runeTile(mesh, center, color, label) {
  const glow = RUNE_GLOW[color] || RUNE_GLOW.violet,
    top = [center[0], center[1] + 0.02, center[2]];
  slab(mesh, center);
  frame(mesh, top, glow);
  if (label) inlayText(mesh, label, top, 0.34, glow, 0.46);
  else {
    const [x, , z] = top;
    for (const r of [0.17, 0.08])
      polyline(
        mesh,
        [
          [x, z - r],
          [x + r, z],
          [x, z + r],
          [x - r, z],
          [x, z - r],
        ],
        top[1],
        0.026,
        glow,
      );
  }
}

// A sigil: the group's condition (Σ = 7) between diamond studs, so it reads as the
// indicator of the runes of its colour.
export function sigilTile(mesh, center, color, label) {
  const glow = RUNE_GLOW[color] || RUNE_GLOW.violet,
    top = [center[0], center[1] + 0.02, center[2]],
    [x, y, z] = top;
  slab(mesh, center);
  frame(mesh, top, glow, 0.33);
  for (const side of [-1, 1]) {
    const cz = z + side * 0.25;
    polyline(
      mesh,
      [
        [x, cz - 0.045],
        [x + 0.045, cz],
        [x, cz + 0.045],
        [x - 0.045, cz],
        [x, cz - 0.045],
      ],
      y,
      0.018,
      glow,
    );
  }
  inlayText(mesh, label, top, 0.26, glow, 0.56);
}
