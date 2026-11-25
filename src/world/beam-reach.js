export const LEVEL_BEAM_FADE = 3;

// Intersect the ray with the level's horizontal footprint. A unit 3D direction
// keeps distances along sloped beams in the same units as collision and rendering.
export function levelBeamReach({ blocks, floor }, [ox, , oz], [dx, , dz]) {
  if (!dx && !dz) return;
  let edge = 0;
  const xSide = Math.sign(dx) * 0.5,
    zSide = Math.sign(dz) * 0.5;
  const consider = (x, z) => {
    if ((!dx && Math.abs(x - ox) > 0.5) || (!dz && Math.abs(z - oz) > 0.5)) return;
    const exit = Math.min(
      dx ? (x + xSide - ox) / dx : Infinity,
      dz ? (z + zSide - oz) / dz : Infinity,
    );
    if (exit <= edge) return;
    const entry = Math.max(
      dx ? (x - xSide - ox) / dx : -Infinity,
      dz ? (z - zSide - oz) / dz : -Infinity,
    );
    if (entry <= exit) edge = exit;
  };
  for (const p of blocks || []) consider(p.x, p.z);
  for (const cell of floor || []) consider(...cell.split(',').map(Number));
  return Number.isFinite(edge) ? (edge || 0.5) + LEVEL_BEAM_FADE : undefined;
}
