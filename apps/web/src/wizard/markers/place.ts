/**
 * Which places get their icon and which become a dot.
 *
 * There are two states only: an icon at its one size, or a dot. Places are taken in a fixed
 * order (the author's own places, then by rank, then by id) and each gets its icon unless it would
 * overlap an icon already placed; then it is a dot. The author's own places always get theirs.
 *
 * The order never depends on how the list was handed in or on where the camera looks, and only
 * the distances between places matter, not where they are on the screen. So the same places at
 * the same zoom give the same answer, and sliding a flat map does not make icons flicker.
 */

export interface IconSpot {
  id: string;
  /** Where the place is drawn, in any unit: only the distances between places are used. */
  x: number;
  y: number;
  /** Lower is placed earlier (see `iconRank`). */
  rank: number;
  /** One of the author's own places: it is never a dot. */
  must?: boolean;
}

/** Text order that is the same in every browser and language setting. */
const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The ids of the places that are drawn as icons. `size` is the icon's width and height and `gap`
 * the least room left between two icons, both in the unit of the spots.
 */
export function placeIcons(spots: readonly IconSpot[], size: number, gap = 0): Set<string> {
  const reach = size + gap;
  const order = [...spots].sort(
    (a, b) => Number(!!b.must) - Number(!!a.must) || a.rank - b.rank || byId(a.id, b.id),
  );
  // Placed icons by square of the map, so each place looks only at its neighbours: thousands of
  // places stay quick.
  const cells = new Map<string, IconSpot[]>();
  const cellOf = (v: number) => Math.floor(v / reach);
  const out = new Set<string>();
  for (const s of order) {
    if (!Number.isFinite(s.x + s.y)) continue;
    const cx = cellOf(s.x);
    const cy = cellOf(s.y);
    let clash = false;
    if (!s.must) {
      for (let dx = -1; dx <= 1 && !clash; dx++) {
        for (let dy = -1; dy <= 1 && !clash; dy++) {
          for (const t of cells.get(`${cx + dx},${cy + dy}`) ?? []) {
            if (Math.abs(t.x - s.x) < reach && Math.abs(t.y - s.y) < reach) {
              clash = true;
              break;
            }
          }
        }
      }
    }
    if (clash) continue;
    const key = `${cx},${cy}`;
    const list = cells.get(key);
    if (list) list.push(s);
    else cells.set(key, [s]);
    out.add(s.id);
  }
  return out;
}
