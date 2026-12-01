/**
 * The scale of the cosmic timeline: the past from the universe's start to now on the left
 * (logarithmic, so a billion years and a thousand years both fit), a small gap for "now", then the
 * next ten billion years on the right. Pure, so it can be tested.
 */
export const TL_W = 360;
export const NOW_X = 205;
const PAST_END = 200;
const FUT_START = 210;
const FUT_END = 350;
const MAX_FUTURE_POWER = 10;

/** x of a time (years ago, negative for the future) on a timeline whose universe is `universeYears` old. */
export function timeX(yearsAgo: number, universeYears: number): number {
  if (yearsAgo === 0) return NOW_X;
  const maxPast = Math.log10(1 + Math.max(10, universeYears));
  if (yearsAgo > 0) {
    const f = Math.min(1, Math.log10(1 + yearsAgo) / maxPast);
    return PAST_END * (1 - f);
  }
  const f = Math.min(1, Math.log10(1 - yearsAgo) / MAX_FUTURE_POWER);
  return FUT_START + (FUT_END - FUT_START) * f;
}

/** The tick marks: one every three powers of ten, written out in full. `minor` ones are dropped on a phone. */
export function timeTicks(
  universeYears: number,
): { years: number; label: string; x: number; minor: boolean }[] {
  const out: { years: number; label: string; x: number; minor: boolean }[] = [];
  const word = (p: number): string =>
    p === 9 ? "1 billion years" : p === 6 ? "1 million years" : "1,000 years";
  for (const p of [9, 6, 3]) {
    if (10 ** p > universeYears) continue;
    out.push({
      years: 10 ** p,
      label: `${word(p)} ago`,
      x: timeX(10 ** p, universeYears),
      minor: p !== 9,
    });
  }
  out.push({ years: 0, label: "now", x: NOW_X, minor: false });
  for (const p of [3, 6, 9])
    out.push({
      years: -(10 ** p),
      label: `in ${word(p)}`,
      x: timeX(-(10 ** p), universeYears),
      minor: p !== 9,
    });
  return out;
}

/**
 * Rows for the event names, 0 (nearest the axis) to `rows - 1`: each name takes the lowest row where
 * its box does not overlap a name already placed there. A name that fits nowhere goes in the top row.
 */
export function placeLabels(
  items: readonly { x: number; width: number }[],
  rows = 4,
  limit = TL_W,
): number[] {
  const placed: { from: number; to: number }[][] = Array.from({ length: rows }, () => []);
  return items.map((it) => {
    const from = Math.max(2, Math.min(limit - it.width - 2, it.x - it.width / 2));
    const to = from + it.width;
    let row = rows - 1;
    for (let r = 0; r < rows; r++) {
      if (placed[r]!.every((p) => to + 2 <= p.from || from - 2 >= p.to)) {
        row = r;
        break;
      }
    }
    placed[row]!.push({ from, to });
    return row;
  });
}

/** The width of a name's box in viewBox units at font size `fs` (about 0.56 of the size per character, plus a little room). */
export const labelWidth = (text: string, fs = 6): number => text.length * fs * 0.56 + 3;
