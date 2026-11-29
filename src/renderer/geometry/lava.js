import { box, mossAt } from '../mesh.js';
import { LAVA_LIGHT_LIMIT } from '../layout.js';
// A lava block is a stone basin sunk below its neighbours (see concepts/lava-tiles.png): the
// melt runs right up to the masonry around it, which it lights orange from below, and only
// open edges get a heavy rim of rough stones.
export const LAVA_DEPTH = 0.22;
const CURB = 0.28,
  BASIN_TOP = LAVA_DEPTH + 0.02,
  // Rim stones reach well down the basin's outer face, so from outside they read as a
  // wall of heavy blocks rather than a lip.
  RIM_DEPTH = 0.62;
// Each side of a lava cell:
// 'wall'  a stone neighbour at the same height encloses it;
// 'under' nothing beside it, but masonry right above that neighbour (a trench under the floor),
//         so the basin wall is filled in beneath it; cover is how far up that fill reaches;
// 'lava'  the pool goes on;
// 'curb'  open to the void, so the basin raises its own rim there.
export const LAVA_SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
// How far from the cell centre the pool reaches on each side.
const reach = ({ kind }) => (kind === 'lava' ? 0.5 : kind === 'curb' ? 0.5 - CURB : 0.515);
// Stable per-stone variation.
const jitter = (...p) => {
  const v =
    Math.sin(p.reduce((sum, x, k) => sum + x * [12.9898, 78.233, 37.719, 4.581][k], 0)) *
    43758.5453;
  return v - Math.floor(v);
};

// One rough rim stone, from its outer face inwards: chunky, well rounded, a little uneven in
// height, thickness and tone. Its top stays at the floor height crates ride across.
function rimStone(mesh, b, [dx, dz], along, length, thick, seed) {
  const r = (k) => jitter(...seed, k),
    top = b.y + 0.01 - r(2) * 0.035,
    bottom = b.y - RIM_DEPTH,
    depth = thick - r(3) * 0.04,
    across = 0.5 - depth * 0.5,
    tone = 0.78 + r(1) * 0.3,
    color = [0.25 * tone, 0.205 * tone, 0.17 * tone];
  box(
    mesh,
    [b.x + (dx ? dx * across : along), (top + bottom) * 0.5, b.z + (dz ? dz * across : along)],
    [dx ? depth : length, top - bottom, dz ? depth : length],
    color,
    0.075,
    0,
    4,
    { detail: mossAt },
  );
}

// Stone basin, the fill beneath overhanging floor and the rims on open sides: masonry for
// the stone pipeline.
export function lavaBasin(mesh, b, sides, color, shade) {
  box(
    mesh,
    [b.x, b.y - 0.5 - BASIN_TOP * 0.5, b.z],
    [0.97, 1 - BASIN_TOP, 0.97],
    color,
    0.04,
    0,
    2,
    { crisp: true, shade, detail: mossAt },
  );
  const bottom = b.y - BASIN_TOP - 0.3;
  sides.forEach((side, k) => {
    const [dx, dz] = LAVA_SIDES[k];
    if (side.kind === 'under') {
      // A slab in the neighbouring cell carries its masonry face down into the melt.
      const height = side.cover - bottom,
        offset = 0.515 + 0.1;
      box(
        mesh,
        [b.x + dx * offset, bottom + height * 0.5, b.z + dz * offset],
        [dx ? 0.2 : 0.97, height, dz ? 0.2 : 0.97],
        color,
        0.03,
        0,
        2,
        { crisp: true, detail: mossAt },
      );
    }
    if (side.kind !== 'curb') return;
    // Two heavy stones per open side, split at an uneven joint.
    const split = (jitter(b.x, b.y, b.z, k) - 0.5) * 0.24;
    let start = -0.49;
    for (const [i, length] of [0.49 + split, 0.49 - split].entries()) {
      rimStone(mesh, b, [dx, dz], start + length * 0.5, length - 0.014, CURB, [b.x, b.z, k, i]);
      start += length;
    }
  });
}

// Inner corners: both neighbours carry on as lava but the diagonal cell is open, so a corner
// stone closes the gap between their rims.
export function lavaCorners(mesh, b, sides, open) {
  for (const [a, c] of [
    [0, 2],
    [0, 3],
    [1, 2],
    [1, 3],
  ]) {
    if (sides[a].kind !== 'lava' || sides[c].kind !== 'lava') continue;
    const dx = LAVA_SIDES[a][0],
      dz = LAVA_SIDES[c][1];
    if (!open(dx, dz)) continue;
    rimStone(mesh, b, [dx, 0], dz * (0.5 - CURB * 0.5), CURB, CURB, [b.x, b.z, a, c]);
  }
}

// Molten surface (material 29), drawn in the decor buffer.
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
}

// Glow patches for the shader (see dungeonLight): lava cells grouped into square buckets,
// grown until they fit the uniform limit. Each patch is its cells' bounding rectangle
// (minX, minZ, maxX, maxZ) and (surface height, strength, 0, 0).
export function lavaLights(cells) {
  if (!cells.length) return [];
  for (let size = 2; ; size++) {
    const buckets = new Map();
    for (const b of cells) {
      const key = [Math.floor(b.x / size), Math.floor(b.z / size), b.y].join(',');
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(b);
    }
    if (buckets.size > LAVA_LIGHT_LIMIT && size < 64) continue;
    return [...buckets.values()]
      .sort((a, c) => c.length - a.length)
      .slice(0, LAVA_LIGHT_LIMIT)
      .map((group) => [
        Math.min(...group.map((b) => b.x)) - 0.5,
        Math.min(...group.map((b) => b.z)) - 0.5,
        Math.max(...group.map((b) => b.x)) + 0.5,
        Math.max(...group.map((b) => b.z)) + 0.5,
        group[0].y - LAVA_DEPTH,
        // Bigger patches spread their light further, but less than their area would say.
        Math.sqrt(group.length / (size * size)) * 0.9,
      ]);
  }
}
