import { box, mossAt } from '../mesh.js';
import { LAVA_LIGHT_LIMIT } from '../layout.js';
// A lava block is a stone basin sunk below its neighbours (see concepts/lava-tiles.png): the
// melt runs right up to the masonry around it, which it lights orange from below, and only
// open edges get a heavy rim of rough stones.
// The melt lies just below the tops of the stone around it.
export const LAVA_DEPTH = 0.05;
// Rim stones: thickness and how far down the basin's outer face they reach, so from outside
// they read as a wall of heavy blocks rather than a lip. Their tops are level with ordinary
// blocks, so the melt meets a little wall there too, like at any stone neighbour.
export const CURB = 0.28;
const RIM_DEPTH = 0.62,
  BASIN_TOP = LAVA_DEPTH + 0.02;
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
// The four corners as (x side, z side) pairs of LAVA_SIDES indices.
const CORNERS = [
  [0, 2],
  [0, 3],
  [1, 2],
  [1, 3],
];
// How far from the cell centre the pool reaches on each side; under a rim it runs on a
// little, so no seam opens at the foot of the stones.
const reach = ({ kind }) => (kind === 'lava' ? 0.5 : kind === 'curb' ? 0.53 - CURB : 0.515);
// Stable per-stone variation. Rim stones pass a four-number seed plus a key, so there is a
// weight for each of five arguments: a missing one would turn the result into NaN.
const JITTER_WEIGHTS = [12.9898, 78.233, 37.719, 4.581, 61.137];
const jitter = (...p) => {
  const v =
    Math.sin(p.reduce((sum, x, k) => sum + x * JITTER_WEIGHTS[k % JITTER_WEIGHTS.length], 0)) *
    43758.5453;
  return v - Math.floor(v);
};

// One rough rim stone against the cell edge on side (dx, dz): chunky and well rounded, its
// top level with ordinary blocks, its tone varied.
function rimStone(mesh, b, [dx, dz], along, length, seed) {
  const r = (k) => jitter(...seed, k),
    top = b.y,
    bottom = b.y - RIM_DEPTH,
    across = 0.5 - CURB * 0.5,
    tone = 0.78 + r(1) * 0.3,
    color = [0.25 * tone, 0.205 * tone, 0.17 * tone];
  box(
    mesh,
    [b.x + (dx ? dx * across : along), (top + bottom) * 0.5, b.z + (dz ? dz * across : along)],
    [dx ? CURB : length, top - bottom, dz ? CURB : length],
    color,
    0.06,
    0,
    4,
    { detail: mossAt },
  );
}

// Inner corners that need a stone: both neighbours carry on as lava but the diagonal cell is
// open, so its rims would leave a gap there. Returns [dx, dz] per corner.
export function lavaInnerCorners(sides, open) {
  return CORNERS.filter(([a, c]) => sides[a].kind === 'lava' && sides[c].kind === 'lava')
    .map(([a, c]) => [LAVA_SIDES[a][0], LAVA_SIDES[c][1]])
    .filter(([dx, dz]) => open(dx, dz));
}

// Stone basin, the fill beneath overhanging floor and the rims on open sides: masonry for
// the stone pipeline.
export function lavaBasin(mesh, b, sides, corners, color, shade) {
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
  const bottom = b.y - BASIN_TOP - 0.3,
    curb = (k) => sides[k].kind === 'curb';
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
    if (!curb(k)) return;
    // Three stones per open side with uneven joints; where the next side is open too, the
    // corner gets its own stone.
    const [low, high] = k < 2 ? [3, 2] : [1, 0],
      from = -0.5 + (curb(low) ? CURB : 0),
      to = 0.5 - (curb(high) ? CURB : 0),
      cuts = [jitter(b.x, b.z, k, 1), jitter(b.x, b.z, k, 2)].map(
        (v, i) => (i + 1 + (v - 0.5) * 0.6) / 3,
      );
    [0, ...cuts, 1].reduce((a, c, i) => {
      const start = from + (to - from) * a,
        end = from + (to - from) * c;
      rimStone(mesh, b, [dx, dz], (start + end) * 0.5, end - start - 0.022, [b.x, b.z, k, i]);
      return c;
    });
  });
  const outer = CORNERS.filter(([a, c]) => curb(a) && curb(c)).map(([a, c]) => [
    LAVA_SIDES[a][0],
    LAVA_SIDES[c][1],
  ]);
  for (const [dx, dz] of [...outer, ...corners])
    rimStone(mesh, b, [dx, 0], dz * (0.5 - CURB * 0.5), CURB - 0.022, [b.x, b.z, dx, dz]);
}

// Molten surface (material 29), drawn in the decor buffer. Its vertex colour tells the shader
// where the melt meets stone: bits of the closed sides (r), of those that are rims (g) and of
// the inner corner stones (b, in CORNERS order); uv is the cell centre.
export function lavaPool(decor, b, sides, corners) {
  const [east, west, south, north] = sides.map(reach),
    top = b.y - LAVA_DEPTH,
    from = decor.length,
    bits = (test) => sides.reduce((mask, side, k) => mask | (test(side) ? 1 << k : 0), 0),
    cornerBits = corners.reduce(
      (mask, [dx, dz]) =>
        mask |
        (1 << CORNERS.findIndex(([a, c]) => LAVA_SIDES[a][0] === dx && LAVA_SIDES[c][1] === dz)),
      0,
    );
  box(
    decor,
    [b.x + (east - west) * 0.5, top - 0.02, b.z + (south - north) * 0.5],
    [east + west, 0.04, south + north],
    [bits((s) => s.kind !== 'lava'), bits((s) => s.kind === 'curb'), cornerBits],
    0.002,
    29,
    1,
  );
  for (let k = from; k < decor.length; k += 12) {
    decor[k + 10] = b.x;
    decor[k + 11] = b.z;
  }
}

// Spark emitters for sparkVS: a few per lava cell, each (x, surface height, z, seed) and the
// half size of the melt around it, so sparks rise from the open surface only.
export const SPARKS_PER_CELL = 3;
export function lavaSparks(pools, limit) {
  const data = [];
  for (const { b, sides } of pools) {
    const [east, west, south, north] = sides.map((side) =>
        side.kind === 'curb' ? 0.5 - CURB - 0.06 : 0.42,
      ),
      cx = b.x + (east - west) * 0.5,
      cz = b.z + (south - north) * 0.5;
    for (let i = 0; i < SPARKS_PER_CELL; i++)
      data.push(
        cx,
        b.y - LAVA_DEPTH,
        cz,
        jitter(b.x, b.y, b.z, i + 9) * 97,
        (east + west) * 0.5,
        (south + north) * 0.5,
        0,
        0,
      );
  }
  return new Float32Array(data.slice(0, limit * 8));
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
