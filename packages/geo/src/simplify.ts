/**
 * Fewer points for a line that looks the same (stage 59): the Douglas–Peucker rule keeps a point
 * only where leaving it out would move the line by more than `tolerance`. Used to place a zone's
 * name on its outline without searching every point of a detailed coastline, and for the levels of
 * detail a map is drawn at when seen from afar.
 */
type Pair = readonly [number, number];

/** The square of the distance from `p` to the segment from `a` to `b`. */
function segmentDistance2(p: Pair, a: Pair, b: Pair): number {
  let x = a[0];
  let y = a[1];
  let dx = b[0] - x;
  let dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = b[0];
      y = b[1];
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }
  dx = p[0] - x;
  dy = p[1] - y;
  return dx * dx + dy * dy;
}

/**
 * `line` with only the points that matter at `tolerance`, in the same units. The first and last
 * points are always kept, so a closed ring stays closed. A line with nothing to drop is given back
 * as it is.
 */
export function simplify<T extends Pair>(line: readonly T[], tolerance: number): T[] {
  const n = line.length;
  if (n <= 2 || tolerance <= 0) return line as T[];
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const limit = tolerance * tolerance;
  // A stack instead of recursion: a coastline may have a hundred thousand points.
  const stack: number[] = [0, n - 1];
  while (stack.length > 0) {
    const last = stack.pop()!;
    const first = stack.pop()!;
    let far = -1;
    let most = limit;
    for (let i = first + 1; i < last; i++) {
      const d = segmentDistance2(line[i]!, line[first]!, line[last]!);
      if (d > most) {
        far = i;
        most = d;
      }
    }
    if (far < 0) continue;
    keep[far] = 1;
    stack.push(first, far, far, last);
  }
  let count = 0;
  for (let i = 0; i < n; i++) count += keep[i]!;
  if (count === n) return line as T[];
  const out: T[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(line[i]!);
  return out;
}
