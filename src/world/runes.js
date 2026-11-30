// Number runes: conditions on the sum of the die faces that cube jellies show on top.
// Equal to, more than or less than the number.
export const RUNE_OPS = ['=', '>', '<'];
export function runeConditionMet(op, value, sum) {
  if (value === null || value === undefined) return false;
  return op === '>' ? sum > value : op === '<' ? sum < value : sum === value;
}
// How a condition reads on its sigil: Σ = 7, Σ > 7, Σ < 7 (a lone rune shows just its number).
export const runeLabel = (op, value, lone = false) =>
  lone && op === '=' ? String(value) : `Σ ${op} ${value}`;
