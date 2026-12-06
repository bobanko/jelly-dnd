import { cross, normalize } from '../math.js';
import { box, lowSphere, sphere } from '../mesh.js';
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
// The finish: a square gem inlaid flush with the block top. It is one flat quad of material
// 10: local.x is the goal, local.z 3 + the slot's rune glyph. solidFS gives it its depth
// (stone seen through tinted crystal, facets and the rune glowing inside).
export const GOAL_GEM_HALF = 0.4;
export function goalGem(mesh, center, index, slot, color) {
  const [x, y, z] = center,
    r = GOAL_GEM_HALF;
  for (const [dx, dz] of [
    [-1, -1],
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
    [1, 1],
  ])
    mesh.push(x + dx * r, y + 0.003, z + dz * r, 0, 1, 0, ...color, 10, index, 3 + slot);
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
// Pushes one triangle of {p, n} corners, wound so that its front faces along the normals.
function facet(mesh, corners, color, material) {
  const [a, b, c] = corners,
    face = cross(
      b.p.map((v, k) => v - a.p[k]),
      c.p.map((v, k) => v - a.p[k]),
    ),
    facing = face[0] * a.n[0] + face[1] * a.n[1] + face[2] * a.n[2];
  for (const corner of facing < 0 ? [a, c, b] : [a, b, c])
    mesh.push(...corner.p, ...corner.n, ...color, material, 0, 0);
}
// Sweeps a closed cross-section along a path. Each frame places the section plane:
// {at, side, up} with unit side and up vectors; the section lists [s, u, normalS, normalU].
// The ends are closed with flat caps.
function sweep(mesh, frames, section, color, material) {
  const point = (f, [s, u, ns, nu]) => ({
    p: f.at.map((v, k) => v + f.side[k] * s + f.up[k] * u),
    n: normalize(f.side.map((v, k) => v * ns + f.up[k] * nu)),
  });
  for (let i = 0; i + 1 < frames.length; i++)
    for (let j = 0; j < section.length; j++) {
      const a = section[j],
        b = section[(j + 1) % section.length],
        p00 = point(frames[i], a),
        p01 = point(frames[i], b),
        p10 = point(frames[i + 1], a),
        p11 = point(frames[i + 1], b);
      facet(mesh, [p00, p10, p11], color, material);
      facet(mesh, [p00, p11, p01], color, material);
    }
  const middle = section
    .reduce((m, q) => [m[0] + q[0], m[1] + q[1]], [0, 0])
    .map((v) => v / section.length);
  for (const [f, toward] of [
    [frames[0], frames[1]],
    [frames.at(-1), frames.at(-2)],
  ]) {
    const n = normalize(f.at.map((v, k) => v - toward.at[k])),
      at = (s, u) => ({ p: f.at.map((v, k) => v + f.side[k] * s + f.up[k] * u), n });
    for (let j = 0; j < section.length; j++) {
      const a = section[j],
        b = section[(j + 1) % section.length];
      facet(mesh, [at(...middle), at(a[0], a[1]), at(b[0], b[1])], color, material);
    }
  }
}
// A rail's cross-section: a bar rounded over the top, standing on the floor (its bottom
// is open). `grow` widens it for the collars clamped around the rail.
function railSection(grow = 0) {
  const half = 0.047 + grow,
    height = 0.074 + grow,
    radius = 0.034 + grow * 0.5,
    points = [
      [-half, -0.004, -1, 0],
      [-half, height - radius, -1, 0],
    ];
  for (const [cx, from] of [
    [-half + radius, Math.PI],
    [half - radius, Math.PI / 2],
  ])
    for (let k = 1; k <= 3; k++) {
      const a = from - (k / 3) * (Math.PI / 2);
      points.push([
        cx + Math.cos(a) * radius,
        height - radius + Math.sin(a) * radius,
        Math.cos(a),
        Math.sin(a),
      ]);
    }
  points.push([half, height - radius, 1, 0], [half, -0.004, 1, 0]);
  return points;
}
const circleSection = (radius, segments = 12) =>
  Array.from({ length: segments }, (_, k) => {
    const a = (k / segments) * Math.PI * 2;
    return [Math.cos(a) * radius, Math.sin(a) * radius, Math.cos(a), Math.sin(a)];
  });
const BELT_HALF = 0.4,
  RAIL = 0.425;
// One conveyor tile in local space, moving towards +z. The belt's plates, seams and
// chevrons are drawn by solidFS (material 16); the copper rails, their collars and the end
// rollers are geometry. Rollers close only the ends that do not join another belt. A belt
// fed only from one side (`turn` -1 left, 1 right) bends round the inner corner instead.
export function conveyorTile(
  mesh,
  { code, speed, openBack, openFront, railLeft = true, railRight = true, turn = 0 },
) {
  const copper = [0.5, 0.26, 0.12],
    bright = [0.68, 0.4, 0.19],
    drum = [0.18, 0.17, 0.16],
    slate = [0.3, 0.28, 0.26],
    up = [0, 1, 0],
    from = mesh.length;
  // A rail's path: frames along a straight side or round the pivot of a turn.
  const straight = (x) =>
      [-0.5, 0.5].map((z) => ({ at: [x, 0, z], side: [1, 0, 0], up, along: [0, 0, 1] })),
    pivot = [turn * 0.5, 0.5],
    arc = (radius, steps) =>
      Array.from({ length: steps + 1 }, (_, k) => {
        const a = -Math.PI / 2 - turn * (k / steps) * (Math.PI / 2),
          side = [Math.cos(a), 0, Math.sin(a)];
        return {
          at: [pivot[0] + side[0] * radius, 0, pivot[1] + side[2] * radius],
          side,
          up,
          along: [-side[2] * -turn, 0, side[0] * -turn],
        };
      }),
    // A point a fraction `t` along a path, with its frame.
    along = (path, t) => {
      const x = t * (path.length - 1),
        i = Math.min(Math.floor(x), path.length - 2),
        f = x - i,
        a = path[i],
        b = path[i + 1];
      return {
        at: a.at.map((v, k) => v + (b.at[k] - v) * f),
        side: normalize(a.side.map((v, k) => v + (b.side[k] - v) * f)),
        up,
        along: normalize(a.along.map((v, k) => v + (b.along[k] - v) * f)),
      };
    };
  // Dark slate treads: a full tile on a straight belt, a quarter ring on a turn.
  if (!turn) box(mesh, [0, 0.007, 0], [BELT_HALF * 2, 0.022, 1], slate, 0.004, 16, 2);
  else {
    const steps = 16,
      ring = (radius, k) => {
        const a = -Math.PI / 2 - turn * (k / steps) * (Math.PI / 2);
        return {
          p: [pivot[0] + Math.cos(a) * radius, 0.018, pivot[1] + Math.sin(a) * radius],
          n: up,
        };
      };
    for (let k = 0; k < steps; k++) {
      const a = ring(0.5 - BELT_HALF, k),
        b = ring(0.5 + BELT_HALF, k),
        c = ring(0.5 + BELT_HALF, k + 1),
        d = ring(0.5 - BELT_HALF, k + 1);
      facet(mesh, [a, b, c], slate, 16);
      facet(mesh, [a, c, d], slate, 16);
    }
  }
  for (let k = from; k < mesh.length; k += 12) {
    mesh[k + 10] = code;
    mesh[k + 11] = speed;
  }
  const rails = [];
  if (!turn) {
    if (railLeft) rails.push({ path: straight(-RAIL), collars: [0.25, 0.75] });
    if (railRight) rails.push({ path: straight(RAIL), collars: [0.25, 0.75] });
  } else
    rails.push(
      { path: arc(0.5 - RAIL, 4), collars: [] },
      { path: arc(0.5 + RAIL, 16), collars: [1 / 6, 0.5, 5 / 6] },
    );
  for (const { path, collars } of rails) {
    sweep(mesh, path, railSection(), copper, 12);
    // Bolted collars clamp the rail in sections, each with a rivet on top.
    for (const t of collars) {
      const f = along(path, t),
        at = (d) => ({ ...f, at: f.at.map((v, k) => v + f.along[k] * d) });
      sweep(mesh, [at(-0.02), at(0.02)], railSection(0.009), bright, 12);
      sphere(
        mesh,
        [f.at[0], 0.088, f.at[2]],
        [0.013, 0.008, 0.013],
        [0.86, 0.62, 0.36],
        12,
        null,
        lowSphere,
      );
    }
  }
  for (const [end, open] of [
    [-1, openBack && !turn],
    [1, openFront],
  ]) {
    if (!open) continue;
    // A drum across the belt end, its axle held in a round copper boss on each rail.
    const z = end * 0.455,
      across = (x, y) => ({ at: [x, y, z], side: [0, 0, 1], up, along: [1, 0, 0] });
    sweep(mesh, [across(-RAIL, 0.014), across(RAIL, 0.014)], circleSection(0.045), drum, 1);
    for (const side of [-1, 1]) {
      if (!turn && !(side < 0 ? railLeft : railRight)) continue;
      const x = side * RAIL;
      sweep(
        mesh,
        [across(x - 0.056, 0.045), across(x + 0.056, 0.045)],
        circleSection(0.054),
        copper,
        12,
      );
      sweep(
        mesh,
        [across(x + side * 0.054, 0.045), across(x + side * 0.068, 0.045)],
        circleSection(0.024, 6),
        bright,
        12,
      );
    }
  }
}
