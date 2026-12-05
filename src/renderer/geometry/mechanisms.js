import { cross, normalize } from '../math.js';
import { box } from '../mesh.js';
export const spikeTints = [
  [0.16, 0.75, 0.09],
  [0.045, 0.24, 0.95],
  [0.95, 0.045, 0.025],
  [0.63, 0.12, 0.88],
  [0.95, 0.6, 0.025],
];
export const phaseTints = [
  [0.08, 0.88, 0.12],
  [0.025, 0.48, 1],
  [1, 0.045, 0.015],
  [0.64, 0.07, 1],
  [1, 0.67, 0.025],
];
export const spikeTint = (trap) =>
  trap.color === undefined ? [0.36, 0.31, 0.27] : spikeTints[trap.color];
// A square socket matching the square spike base; the profile gives its rim a chamfer.
export function spikeSocket(mesh, x, z, tint) {
  const profile = [
      [0.094, 0.002],
      [0.094, 0.018],
      [0.112, 0.034],
      [0.148, 0.034],
      [0.165, 0.017],
      [0.157, 0.003],
    ],
    color = tint.map((c) => c * 0.62 + 0.018),
    segments = 4,
    // Corners on the diagonals keep the sides axis-aligned; profile values are half-widths.
    corner = (side) => Math.PI / 4 + (side / segments) * Math.PI * 2;
  for (let band = 0; band < profile.length - 1; band++) {
    const [r0, y0] = profile[band],
      [r1, y1] = profile[band + 1];
    for (let side = 0; side < segments; side++) {
      const a = corner(side),
        b = corner(side + 1),
        point = (angle, radius, y) => [
          x + Math.cos(angle) * radius * Math.SQRT2,
          y,
          z + Math.sin(angle) * radius * Math.SQRT2,
        ],
        vertices = [point(a, r0, y0), point(a, r1, y1), point(b, r1, y1), point(b, r0, y0)];
      const n = normalize(
        cross(
          vertices[1].map((v, k) => v - vertices[0][k]),
          vertices[2].map((v, k) => v - vertices[0][k]),
        ),
      );
      for (const i of [0, 1, 2, 0, 2, 3])
        mesh.push(
          ...vertices[i],
          ...n,
          ...color,
          28,
          (side + (i >= 2 ? 1 : 0)) / segments,
          (band + (i === 1 || i === 2 ? 1 : 0)) / (profile.length - 1),
        );
    }
  }
  const center = [x, 0.001, z],
    hole = [0.006, 0.007, 0.009];
  for (let side = 0; side < segments; side++) {
    const a = corner(side),
      b = corner(side + 1),
      edge = (angle) => [
        x + Math.cos(angle) * 0.096 * Math.SQRT2,
        0.001,
        z + Math.sin(angle) * 0.096 * Math.SQRT2,
      ];
    for (const point of [center, edge(b), edge(a)])
      mesh.push(...point, 0, 1, 0, ...hole, 13, 0.5, 0.5);
  }
}
export function spike(mesh, x, y, z, tint) {
  const corners = (radius, height) => [
      [x - radius, y + height, z - radius],
      [x + radius, y + height, z - radius],
      [x + radius, y + height, z + radius],
      [x - radius, y + height, z + radius],
    ],
    base = corners(0.084, 0),
    shoulder = corners(0.07, 0.032),
    top = [x, y + 0.24, z];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4,
      lower = [base[i], shoulder[i], shoulder[j], base[j]],
      lowerNormal = normalize(
        cross(
          lower[1].map((v, k) => v - lower[0][k]),
          lower[2].map((v, k) => v - lower[0][k]),
        ),
      ),
      p = shoulder[i],
      q = shoulder[j],
      n = normalize(
        cross(
          top.map((v, k) => v - p[k]),
          q.map((v, k) => v - p[k]),
        ),
      ),
      color = tint.map((c) => c * (i % 2 ? 1 : 0.8));
    for (const index of [0, 1, 2, 0, 2, 3]) {
      const v = lower[index],
        u = index === 0 || index === 3 ? 0 : 1,
        height = index === 0 || index === 3 ? 0 : 0.135;
      mesh.push(...v, ...lowerNormal, ...color.map((c) => c * 0.72), 27, u, height);
    }
    for (const [v, u, height] of [
      [p, 0, 0.135],
      [top, 0.5, 1],
      [q, 1, 0.135],
    ])
      mesh.push(...v, ...n, ...color, 27, u, height);
  }
}
export function portalRing(mesh, x, y, z, color) {
  const vertex = (a, b) => {
    const radius = 0.3 + Math.cos(b) * 0.024;
    return [
      x + Math.cos(a) * radius,
      y + Math.sin(b) * 0.024,
      z + Math.sin(a) * radius,
      Math.cos(a) * Math.cos(b),
      Math.sin(b),
      Math.sin(a) * Math.cos(b),
      ...color,
      4,
      x,
      z,
    ];
  };
  for (let i = 0; i < 32; i++)
    for (let j = 0; j < 6; j++) {
      const a = (i / 32) * Math.PI * 2,
        b = (j / 6) * Math.PI * 2,
        da = Math.PI / 16,
        db = Math.PI / 3;
      mesh.push(
        ...vertex(a, b),
        ...vertex(a + da, b + db),
        ...vertex(a + da, b),
        ...vertex(a, b),
        ...vertex(a, b + db),
        ...vertex(a + da, b + db),
      );
    }
}
// Buttons sit in a round well cut into their stone block (see box's `hole`), framed by a
// rim raised above the top face that hides the cut edge. Heights are relative to the block
// top: the button (radius 0.3, 0.065 tall) stands above the rim when released and sinks just
// below the top face when pressed.
export const BUTTON_HOLE = 0.355,
  BUTTON_WELL_DEPTH = 0.14,
  BUTTON_REST = -0.005,
  BUTTON_TRAVEL = 0.072;
const BUTTON_COLORS = {
  green: [0.22, 0.65, 0.035],
  red: [0.78, 0.026, 0.012],
  blue: [0.018, 0.25, 0.78],
  violet: [0.5, 0.07, 0.78],
  amber: [0.78, 0.36, 0.012],
  dark: [0.12, 0.135, 0.14],
};
// The well: a raised, chamfered rim whose inner side runs down into a dark wall and floor.
export function pressureSocket(mesh, center) {
  pressureSurface(
    mesh,
    center,
    [
      [0.372, 0],
      [0.376, 0.012],
      [0.364, 0.038],
      [0.334, 0.038],
      [0.322, 0.024],
      [0.322, -BUTTON_WELL_DEPTH],
    ],
    [0.09, 0.095, 0.093],
    12,
  );
  pressureSurface(
    mesh,
    center,
    [
      [0.322, -BUTTON_WELL_DEPTH],
      [0, -BUTTON_WELL_DEPTH],
    ],
    [0.027, 0.03, 0.029],
    13,
  );
}
// Button `index` of colour `color` with its base at `center`.
export function pressureButton(mesh, center, color, index) {
  pressureSurface(
    mesh,
    center,
    [
      [0, 0],
      [0.285, 0],
      [0.3, 0.009],
      [0.3, 0.052],
      [0.287, 0.065],
      [0, 0.065],
    ],
    BUTTON_COLORS[color] || [BUTTON_COLORS.red, BUTTON_COLORS.blue][index % 2],
    14,
    (index * 7 + 2) % 16,
  );
}
// The finish: a square, static take on the button. A low dark socket (the button well's
// rim and floor, raised on the block top instead of cut into it) holds a lacquered square
// cap in the hero slot's colour; the slot's rune is laid on top (see props.js goals).
export const GOAL_CAP_TOP = 0.05;
const GOAL_COLORS = ['green', 'blue', 'red', 'violet', 'amber'];
export function goalSocket(mesh, center) {
  const [x, y, z] = center;
  box(mesh, [x, y + 0.004, z], [0.76, 0.008, 0.76], [0.027, 0.03, 0.029], 0.003, 13, 2);
  for (const side of [-1, 1]) {
    box(
      mesh,
      [x, y + 0.017, z + side * 0.373],
      [0.8, 0.034, 0.054],
      [0.09, 0.095, 0.093],
      0.012,
      12,
    );
    box(
      mesh,
      [x + side * 0.373, y + 0.017, z],
      [0.054, 0.034, 0.8],
      [0.09, 0.095, 0.093],
      0.012,
      12,
    );
  }
}
export function goalButton(mesh, center, slot) {
  const from = mesh.length,
    tile = (slot * 7 + 5) % 16;
  box(
    mesh,
    [center[0], center[1] + GOAL_CAP_TOP / 2, center[2]],
    [0.64, GOAL_CAP_TOP, 0.64],
    // A deeper shade than the buttons', so the neon rune stands out on it.
    (BUTTON_COLORS[GOAL_COLORS[slot]] || BUTTON_COLORS.dark).map((c) => c * 0.42),
    0.014,
    14,
  );
  // Material 14 samples the stone atlas for its lacquer: map the cap's plan onto one tile.
  for (let k = from; k < mesh.length; k += 12) {
    mesh[k + 10] = ((tile % 4) + 0.02 + (0.5 + (mesh[k] - center[0]) / 0.66) * 0.96) / 4;
    mesh[k + 11] =
      (Math.floor(tile / 4) + 0.02 + (0.5 + (mesh[k + 2] - center[2]) / 0.66) * 0.96) / 4;
  }
}
export function pressureSurface(mesh, center, profile, color, material, tile = 0, segments = 48) {
  for (let band = 0; band < profile.length - 1; band++) {
    const [r0, y0] = profile[band],
      [r1, y1] = profile[band + 1],
      dr = r1 - r0,
      dy = y1 - y0,
      length = Math.hypot(dr, dy);
    const vertex = (a, r, y) => {
      const x = Math.cos(a) * r,
        z = Math.sin(a) * r,
        uv = [
          ((tile % 4) + 0.02 + (0.5 + x / 0.6) * 0.96) / 4,
          (Math.floor(tile / 4) + 0.02 + (0.5 + z / 0.6) * 0.96) / 4,
        ];
      return [
        center[0] + x,
        center[1] + y,
        center[2] + z,
        (Math.cos(a) * dy) / length,
        -dr / length,
        (Math.sin(a) * dy) / length,
        ...color,
        material,
        ...uv,
      ];
    };
    for (let k = 0; k < segments; k++) {
      const a = (k / segments) * Math.PI * 2,
        b = ((k + 1) / segments) * Math.PI * 2;
      mesh.push(
        ...vertex(a, r0, y0),
        ...vertex(a, r1, y1),
        ...vertex(b, r1, y1),
        ...vertex(a, r0, y0),
        ...vertex(b, r1, y1),
        ...vertex(b, r0, y0),
      );
    }
  }
}
// One straight conveyor tile in local space, moving towards +z. The belt's plates,
// seams and chevrons are drawn by solidFS (material 16); rails, rivets and the end
// rollers are geometry. Rollers close only the ends that do not join another belt.
export function conveyorTile(
  mesh,
  { code, speed, openBack, openFront, railLeft = true, railRight = true },
) {
  const iron = [0.16, 0.14, 0.12],
    bronze = [0.46, 0.31, 0.15],
    from = mesh.length;
  // Dark slate treads, as in the conveyor concept.
  box(mesh, [0, 0.007, 0], [0.76, 0.022, 1], [0.11, 0.115, 0.12], 0.004, 16, 2);
  for (let k = from; k < mesh.length; k += 12) {
    mesh[k + 10] = code;
    mesh[k + 11] = speed;
  }
  for (const side of [-1, 1]) {
    if (!(side < 0 ? railLeft : railRight)) continue;
    box(mesh, [side * 0.425, 0.024, 0], [0.075, 0.05, 1], iron, 0.014, 1, 2);
    box(mesh, [side * 0.425, 0.05, 0], [0.05, 0.008, 1], bronze, 0.003, 1, 1);
    for (const z of [-0.375, -0.125, 0.125, 0.375])
      box(mesh, [side * 0.425, 0.056, z], [0.026, 0.014, 0.026], [0.7, 0.54, 0.3], 0.012, 1, 2);
  }
  for (const [end, open] of [
    [-1, openBack],
    [1, openFront],
  ]) {
    if (!open) continue;
    // A rounded roller across the belt end, with bolt heads on both rails.
    box(mesh, [0, 0.032, end * 0.455], [0.8, 0.07, 0.07], iron, 0.034, 1, 4);
    for (const side of [-1, 1])
      if (side < 0 ? railLeft : railRight)
        box(mesh, [side * 0.425, 0.034, end * 0.455], [0.08, 0.08, 0.08], bronze, 0.04, 1, 4);
  }
}
