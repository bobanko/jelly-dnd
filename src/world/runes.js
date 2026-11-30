// Number runes: conditions on the sum of the die faces that cube jellies show on top.
// Equal to, more than or less than the number.
export const RUNE_OPS = ['=', '>', '<'];
export function runeConditionMet(op, value, sum) {
  if (value === null || value === undefined) return false;
  return op === '>' ? sum > value : op === '<' ? sum < value : sum === value;
}
// How a condition reads in the inlay: Σ=7, Σ>7, Σ<7 on a sigil; a lone rune drops the Σ
// and, for "equal", the sign too.
export const runeLabel = (op, value, lone = false) =>
  lone ? (op === '=' ? `${value}` : `${op}${value}`) : `Σ${op}${value}`;
