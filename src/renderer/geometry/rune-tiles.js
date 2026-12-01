import { box } from '../mesh.js';
// Number runes and their sigils (see world/runes.js): flat stone tiles set in the floor with
// glowing inlays. The inlays are material 33 (emissive); propVS warms and lights them by the
// group's state (instance extra.y how warm, extra.w below -1 by how lit; see props).

// Glow per trigger colour, as bright as the beams of the same group.
export const RUNE_GLOW = {
  green: [0.3, 1, 0.12],
  blue: [0.08, 0.38, 1],
  red: [1, 0.09, 0.04],
  violet: [0.72, 0.14, 1],
  amber: [1, 0.5, 0.04],
  dark: [0.62, 0.66, 0.72],
};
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

// A closed outline through `points` (world x, z).
function loop(mesh, points, y, width, color) {
  polyline(mesh, [...points, points[0]], y, width, color);
}
const diamond = (x, z, r) => [
  [x, z - r],
  [x + r, z],
  [x, z + r],
  [x - r, z],
];
const circle = (x, z, r, segments = 40) =>
  Array.from({ length: segments }, (_, i) => {
    const a = (i / segments) * Math.PI * 2;
    return [x + Math.cos(a) * r, z + Math.sin(a) * r];
  });

// Runes have no slab of their own: the inlays burn straight into the floor stone.
const INLAY = 0.005;

// A rune: a glowing frame with diamond studs on its sides and, for a lone rune, its condition;
// in a group, the group's double diamond (the number lives on the sigil).
export function runeTile(mesh, center, color, label) {
  const glow = RUNE_GLOW[color] || RUNE_GLOW.violet,
    [x, , z] = center,
    y = center[1] + INLAY,
    r = 0.37,
    cut = 0.09;
  loop(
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
    ],
    y,
    0.026,
    glow,
  );
  // Corner hooks just inside the frame, as on the plates of the concept art.
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      polyline(
        mesh,
        [
          [x + sx * (r - 0.08), z + sz * (r - 0.19)],
          [x + sx * (r - 0.08), z + sz * (r - 0.08)],
          [x + sx * (r - 0.19), z + sz * (r - 0.08)],
        ],
        y,
        0.018,
        glow,
      );
  for (const [dx, dz] of [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ])
    loop(mesh, diamond(x + dx * r, z + dz * r, 0.04), y, 0.016, glow);
  if (label) inlayText(mesh, label, [x, y, z], 0.32, glow, 0.42);
  else for (const size of [0.17, 0.08]) loop(mesh, diamond(x, z, size), y, 0.026, glow);
}

// The sigil's mark on the floor of its cell: a ring with four diamond studs under the sigil.
export function sigilBase(mesh, center, color) {
  const glow = RUNE_GLOW[color] || RUNE_GLOW.violet,
    [x, , z] = center,
    y = center[1] + INLAY;
  loop(mesh, circle(x, z, 0.3), y, 0.022, glow);
  loop(mesh, circle(x, z, 0.2, 32), y, 0.014, glow);
  for (const a of [0, 1, 2, 3]) {
    const angle = (a * Math.PI) / 2;
    loop(
      mesh,
      diamond(x + Math.cos(angle) * 0.3, z + Math.sin(angle) * 0.3, 0.045),
      y,
      0.018,
      glow,
    );
  }
  loop(mesh, diamond(x, z, 0.06), y, 0.018, glow);
}

// The floating sigil, in its own frame: x right, y up from the floor of its cell, facing +z
// (props turn it to the camera). The ring with the condition hangs highest, the die faces
// that stand on its runes below it, and the runes' threads meet at a node under them.
// Heights in the sigil's leaning plane, from the row of die faces at SIGIL_HEIGHT.
const SIGIL_HEIGHT = 1.15,
  RING = 0.6,
  NODE = -0.27,
  RING_RADIUS = 0.34,
  // The camera looks down on the room, so the sigil leans back a little to face it.
  LEAN = 0.5,
  LEAN_COS = Math.cos(LEAN),
  LEAN_SIN = Math.sin(LEAN);
// Where the threads meet: straight above the sigil's cell, so the world-fixed threads reach it
// however the sigil turns.
const SIGIL_NODE = [0, SIGIL_HEIGHT + NODE, 0];
// The ring is a piece of its own, built upright about its centre, so it can swell when the
// group lights: props place it here (in the turned sigil's frame) and lean it by SIGIL_LEAN.
export const SIGIL_RING_CENTER = [0, SIGIL_HEIGHT + RING * LEAN_COS, -RING * LEAN_SIN],
  SIGIL_LEAN = LEAN;
// Stands flat inlays (built on y = 0 reading towards +z) up into the sigil's plane, v higher
// in it; upright instead of leaning when lean is false.
function standUp(mesh, from, v, lean = true, height = SIGIL_HEIGHT) {
  const c = lean ? LEAN_COS : 1,
    s = lean ? LEAN_SIN : 0;
  for (let k = from; k < mesh.length; k += 12) {
    const y = mesh[k + 1],
      z = mesh[k + 2] - v,
      ny = mesh[k + 4],
      nz = mesh[k + 5];
    mesh[k + 1] = height - z * c + y * s;
    mesh[k + 2] = z * s + y * c;
    mesh[k + 4] = -nz * c + ny * s;
    mesh[k + 5] = nz * s + ny * c;
  }
}
export function sigil(mesh, color, label) {
  const glow = RUNE_GLOW[color] || RUNE_GLOW.violet,
    r = RING_RADIUS;
  const from = mesh.length;
  loop(mesh, circle(0, 0, r, 48), 0, 0.03, glow);
  for (const a of [0, 1, 2, 3]) {
    const angle = (a * Math.PI) / 2,
      cx = Math.cos(angle) * r,
      cz = Math.sin(angle) * r;
    loop(mesh, diamond(cx, cz, 0.065), 0, 0.026, glow);
    loop(mesh, diamond(cx, cz, 0.022), 0, 0.018, glow);
  }
  // Short rays between the studs, like the lit indicator of the concept art.
  for (let a = 0; a < 4; a++) {
    const angle = Math.PI / 4 + (a * Math.PI) / 2,
      c = Math.cos(angle),
      s = Math.sin(angle);
    stroke(
      mesh,
      [c * (r + 0.06), s * (r + 0.06)],
      [c * (r + 0.14), s * (r + 0.14)],
      0,
      0.022,
      glow,
    );
  }
  inlayText(mesh, label, [0, 0, 0], 0.4, glow, 0.46);
  standUp(mesh, from, 0, false, 0);
}
// The node where the threads gather, upright under the faces.
export function sigilNode(mesh, color) {
  const glow = RUNE_GLOW[color] || RUNE_GLOW.violet,
    from = mesh.length;
  loop(mesh, diamond(0, 0, 0.045), 0, 0.02, glow);
  loop(mesh, diamond(0, 0, 0.014), 0, 0.014, glow);
  standUp(mesh, from, NODE, false);
}

// The die-face icons under the sigil: one per rune of the group, joined by plus signs. Each
// (rune, face) pair is its own piece and props show the one that matches: face 0 is an empty
// slot, 1–6 a white face with dark pips, higher values (a D20) a white tile with the number.
export const SIGIL_FACE_MAX = 20;
const PIPS = {
  1: [[0, 0]],
  2: [
    [-1, -1],
    [1, 1],
  ],
  3: [
    [-1, -1],
    [0, 0],
    [1, 1],
  ],
  4: [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ],
  5: [
    [-1, -1],
    [1, -1],
    [0, 0],
    [-1, 1],
    [1, 1],
  ],
  6: [
    [-1, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [1, 1],
  ],
};
const FACE_WHITE = [0.78, 0.76, 0.82],
  PIP = [0.025, 0.018, 0.04];
export function sigilFace(mesh, slot, count, face) {
  const gap = 0.13,
    full = 0.25,
    width = count * full + (count - 1) * gap,
    scale = Math.min(1, 1.2 / width),
    size = full * scale,
    step = (full + gap) * scale,
    x = (slot - (count - 1) / 2) * step,
    from = mesh.length;
  if (face > 6) {
    // A D20 shows its number on a white tile.
    box(mesh, [x, 0, 0], [size, 0.012, size], FACE_WHITE, size * 0.18, 33, 2);
    inlayText(mesh, String(face), [x, 0.01, 0], size * 0.62, PIP, size * 0.8);
  } else if (face > 0) {
    box(mesh, [x, 0, 0], [size, 0.012, size], FACE_WHITE, size * 0.18, 33, 2);
    for (const [u, v] of PIPS[face])
      box(
        mesh,
        [x + u * size * 0.26, 0.008, v * size * 0.26],
        [size * 0.21, 0.006, size * 0.21],
        PIP,
        size * 0.05,
        33,
        1,
      );
  } else {
    const h = size / 2;
    loop(
      mesh,
      [
        [x - h, -h],
        [x + h, -h],
        [x + h, h],
        [x - h, h],
      ],
      0,
      0.014 * scale + 0.004,
      FACE_WHITE.map((c) => c * 0.4),
    );
  }
  if (slot > 0) {
    const px = x - step / 2,
      arm = 0.04 * scale + 0.012;
    stroke(mesh, [px - arm, 0], [px + arm, 0], 0, 0.022, FACE_WHITE);
    stroke(mesh, [px, -arm], [px, arm], 0, 0.022, FACE_WHITE);
  }
  standUp(mesh, from, 0);
}

// A thread of energy from a rune to its sigil, in the sigil's frame (offset is the rune's floor
// centre relative to the sigil's). Material 36: uv.x carries the distance along the thread, so
// the shader can run pulses from the rune to the sigil.
// Over a flat clear floor it crackles along the stone, from the rune's frame to the sigil's
// mark, where the stem (sigilStem) carries it up; otherwise it arcs through the air to the node.
export function runeThread(mesh, color, [ox, oy, oz], onFloor = false) {
  const reach = Math.hypot(ox, oz);
  if (onFloor && reach > 0.9) {
    const glow = RUNE_GLOW[color] || RUNE_GLOW.violet,
      [ux, uz] = [-ox / reach, -oz / reach],
      start = 0.4,
      end = reach - 0.32,
      count = Math.max(3, Math.round((end - start) / 0.13)),
      // A jagged bolt: fixed kinks across the line, none at its ends.
      points = Array.from({ length: count + 1 }, (_, i) => {
        const d = start + ((end - start) * i) / count,
          kink =
            i === 0 || i === count
              ? 0
              : (Math.sin(i * 12.9898 + ox * 78.233 + oz * 37.719) * 43758.5453) % 1,
          side = kink * 0.07;
        return [ox + ux * d - uz * side, 0.012, oz + uz * d + ux * side];
      });
    let along = 0;
    for (let i = 1; i < points.length; i++) {
      const length = Math.hypot(...points[i].map((v, k) => v - points[i - 1][k]));
      segment(mesh, points[i - 1], points[i], 0.024, glow, along, along + length);
      along += length;
    }
    return;
  }
  airThread(mesh, color, [ox, oy, oz]);
}
// The stem: from the sigil's mark on the floor up to the node.
export const sigilStem = (mesh, color) => airThread(mesh, color, [0, 0, 0]);
function airThread(mesh, color, [ox, oy, oz]) {
  const glow = RUNE_GLOW[color] || RUNE_GLOW.violet,
    start = [ox, oy + 0.04, oz],
    end = [SIGIL_NODE[0], SIGIL_NODE[1] - 0.05, SIGIL_NODE[2]],
    reach = Math.hypot(ox, oz),
    across = reach > 1e-6 ? [-oz / reach, 0, ox / reach] : [1, 0, 0],
    // A cubic that leaves the rune upwards and comes into the node from its side.
    c1 = [ox * 0.85, oy + 0.55 + reach * 0.12, oz * 0.85],
    c2 = [ox * 0.3, SIGIL_NODE[1] - 0.25, oz * 0.3 + SIGIL_NODE[2]],
    point = (t) => {
      const u = 1 - t,
        wave = Math.sin(t * Math.PI * (3 + Math.round(reach))) * Math.sin(t * Math.PI) * 0.04;
      return [0, 1, 2].map(
        (k) =>
          u * u * u * start[k] +
          3 * u * u * t * c1[k] +
          3 * u * t * t * c2[k] +
          t * t * t * end[k] +
          across[k] * wave,
      );
    },
    segments = 18 + Math.round(reach * 6);
  let along = 0,
    previous = point(0);
  for (let i = 1; i <= segments; i++) {
    const next = point(i / segments),
      length = Math.hypot(...next.map((v, k) => v - previous[k]));
    segment(mesh, previous, next, 0.028, glow, along, along + length);
    along += length;
    previous = next;
  }
}
// A thin square rod from a to b whose uv.x runs from u0 to u1 along it.
function segment(mesh, a, b, width, color, u0, u1) {
  const d = b.map((v, k) => v - a[k]),
    length = Math.hypot(...d),
    f = d.map((v) => v / length),
    side = Math.abs(f[1]) > 0.95 ? [1, 0, 0] : [-f[2], 0, f[0]],
    sideLength = Math.hypot(...side),
    e1 = side.map((v) => v / sideLength),
    e2 = [e1[1] * f[2] - e1[2] * f[1], e1[2] * f[0] - e1[0] * f[2], e1[0] * f[1] - e1[1] * f[0]],
    from = mesh.length;
  box(mesh, [0, 0, 0], [width, width, length + width * 0.5], color, 0.004, 36, 1);
  for (let k = from; k < mesh.length; k += 12) {
    const p = [mesh[k], mesh[k + 1], mesh[k + 2]],
      n = [mesh[k + 3], mesh[k + 4], mesh[k + 5]];
    for (let j = 0; j < 3; j++) {
      mesh[k + j] = (a[j] + b[j]) / 2 + e1[j] * p[0] + e2[j] * p[1] + f[j] * p[2];
      mesh[k + 3 + j] = e1[j] * n[0] + e2[j] * n[1] + f[j] * n[2];
    }
    mesh[k + 10] = u0 + Math.max(0, Math.min(1, p[2] / length + 0.5)) * (u1 - u0);
  }
}
