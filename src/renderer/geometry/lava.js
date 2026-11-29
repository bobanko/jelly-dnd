import { box, mossAt } from '../mesh.js';
// A lava block is a stone basin sunk below its neighbours (see the lava tile concept):
// masonry all round, small bricks glowing orange from below inside, molten crust at the bottom.
export const LAVA_DEPTH = 0.22;
// Wall material for the inside of the basin (solidFS): bricks lit by the lava below.
export const LAVA_WALL = 34;
const CURB = 0.14,
  BASIN_TOP = LAVA_DEPTH + 0.02;
// Each side of a lava cell: 'wall' (a stone neighbour encloses it), 'lava' (the pool goes on)
// or 'curb' (nothing at its height, so the basin raises its own rim there).
export const LAVA_SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
// How far from the cell centre the pool reaches on each side.
const reach = (side) => (side === 'wall' ? 0.515 : side === 'curb' ? 0.485 - CURB : 0.5);

// Stone basin and the rim on open sides: masonry for the stone pipeline.
export function lavaBasin(mesh, b, sides, color, shade) {
  box(
    mesh,
    [b.x, b.y - 0.5 - BASIN_TOP * 0.5, b.z],
    [0.97, 1 - BASIN_TOP, 0.97],
    color,
    0.04,
    0,
    2,
    {
      crisp: true,
      shade,
      detail: mossAt,
    },
  );
  sides.forEach((side, k) => {
    if (side !== 'curb') return;
    const [dx, dz] = LAVA_SIDES[k],
      offset = 0.485 - CURB * 0.5;
    box(
      mesh,
      [b.x + dx * offset, b.y - BASIN_TOP * 0.5, b.z + dz * offset],
      [dx ? CURB : 0.97, BASIN_TOP, dz ? CURB : 0.97],
      color,
      0.04,
      0,
      2,
      { crisp: true, detail: mossAt },
    );
  });
}

// Molten surface (material 29) and the glowing brick lining of every wall above it.
export function lavaPool(decor, b, sides) {
  const [east, west, south, north] = sides.map(reach),
    top = b.y - LAVA_DEPTH;
  box(
    decor,
    [b.x + (east - west) * 0.5, top - 0.02, b.z + (south - north) * 0.5],
    [east + west, 0.04, south + north],
    [1, 0.4, 0.1],
    0.002,
    29,
    1,
  );
  const span = [
    [-north, south],
    [-north, south],
    [-west, east],
    [-west, east],
  ];
  sides.forEach((side, k) => {
    if (side === 'lava') return;
    const [dx, dz] = LAVA_SIDES[k],
      face = reach(side) - 0.002,
      // The lining stops where the stone's rounded top edge begins.
      rim = b.y - (side === 'curb' ? 0.04 : 0.06),
      bottom = top - 0.005,
      [from, to] = span[k],
      normal = [-dx, 0, -dz],
      corner = (along, y) => [
        b.x + (dx ? dx * face : along),
        y,
        b.z + (dz ? dz * face : along),
        ...normal,
        0.2,
        0.15,
        0.12,
        LAVA_WALL,
        // uv: position along the wall and height above the molten surface, in world units.
        (dx ? b.z : b.x) + along,
        y - top,
      ];
    let a = corner(from, bottom),
      c = corner(to, bottom),
      d = corner(to, rim),
      e = corner(from, rim);
    // Keep the front face towards the pool.
    if (dx < 0 || dz > 0) [a, c, d, e] = [c, a, e, d];
    decor.push(...a, ...c, ...d, ...a, ...d, ...e);
  });
}
