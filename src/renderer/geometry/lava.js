import { box, mossAt } from '../mesh.js';
import { LAVA_LIGHT_LIMIT } from '../layout.js';
// A lava block is a stone basin sunk below its neighbours (see concepts/lava-tiles.png): the
// melt runs right up to the masonry around it, which it lights orange from below, and open
// edges get a rim of the same masonry as an ordinary block.
// The melt lies just below the tops of the stone around it.
export const LAVA_DEPTH = 0.05;
// How far a rim reaches in from the cell edge. A rim is a full block-high slab flush with
// the faces of ordinary blocks, so its courses and joints run on with theirs.
export const CURB = 0.28;
const BASIN_TOP = LAVA_DEPTH + 0.02,
  // Ordinary blocks are 0.97 wide: their faces stand this far from the cell centre.
  FACE = 0.485;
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
// little, so no seam opens at its foot.
const reach = ({ kind }) => (kind === 'lava' ? 0.5 : kind === 'curb' ? 0.53 - CURB : 0.515);
// Stable per-cell variation; the weights repeat, so any number of arguments stays finite.
const JITTER_WEIGHTS = [12.9898, 78.233, 37.719, 4.581];
const jitter = (...p) => {
  const v =
    Math.sin(p.reduce((sum, x, k) => sum + x * JITTER_WEIGHTS[k % JITTER_WEIGHTS.length], 0)) *
    43758.5453;
  return v - Math.floor(v);
};

// Inner corners that need a stone: both neighbours carry on as lava but the diagonal cell is
// open, so the pool would show a gap there. Returns [dx, dz] per corner.
export function lavaInnerCorners(sides, open) {
  return CORNERS.filter(([a, c]) => sides[a].kind === 'lava' && sides[c].kind === 'lava')
    .map(([a, c]) => [LAVA_SIDES[a][0], LAVA_SIDES[c][1]])
    .filter(([dx, dz]) => open(dx, dz));
}

// A crisp masonry box spanning [x0, x1] × [y0, y1] × [z0, z1] around the cell centre.
function slab(mesh, b, [x0, x1], [y0, y1], [z0, z1], color, bevel, shade = null) {
  box(
    mesh,
    [b.x + (x0 + x1) * 0.5, (y0 + y1) * 0.5, b.z + (z0 + z1) * 0.5],
    [x1 - x0, y1 - y0, z1 - z0],
    color,
    bevel,
    0,
    2,
    { crisp: true, shade, detail: mossAt },
  );
}

// Stone basin, the fill beneath overhanging floor and the rims on open sides: masonry for
// the stone pipeline.
export function lavaBasin(mesh, b, sides, corners, color, shade) {
  const curb = (k) => sides[k].kind === 'curb',
    // The basin tucks its outer face into a rim, so the two never fight over one plane.
    inset = (k) => (curb(k) ? CURB * 0.5 : 0);
  slab(
    mesh,
    b,
    [-FACE + inset(1), FACE - inset(0)],
    [b.y - 1, b.y - BASIN_TOP],
    [-FACE + inset(3), FACE - inset(2)],
    color,
    0.04,
    shade,
  );
  const bottom = b.y - BASIN_TOP - 0.3,
    inner = 0.5 - CURB;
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
    // A block-high rim along the open side. Rims across x run the full length; those across
    // z stop at them, so no two outer faces share a corner.
    const across = dx > 0 || dz > 0 ? [inner, FACE] : [-FACE, -inner],
      along = dx ? [-FACE, FACE] : [-FACE + (curb(1) ? CURB : 0), FACE - (curb(0) ? CURB : 0)];
    slab(mesh, b, dx ? across : along, [b.y - 1, b.y], dx ? along : across, color, 0.06, shade);
  });
  // Inner corner stones stand on the basin and fill the corner up to the top.
  for (const [dx, dz] of corners) {
    const span = (d) => (d > 0 ? [inner, FACE] : [-FACE, -inner]);
    slab(mesh, b, span(dx), [b.y - BASIN_TOP, b.y], span(dz), color, 0.04);
  }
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
