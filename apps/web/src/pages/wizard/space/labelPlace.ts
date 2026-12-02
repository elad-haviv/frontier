/**
 * One collision rule for the names on the space pictures: a name is a box; it takes the first of its
 * preferred places where the box stays inside the picture and touches nothing already there (other
 * names, dots, lines); when no place is clear it takes the one that overlaps least. Pure.
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const rectsOverlap = (a: Rect, b: Rect, pad = 0): boolean =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

/** The area two boxes share. */
export function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The box of a name of `chars` characters at font size `fs` (viewBox units), centred on `cx`, its baseline at `by`. */
export function nameBox(cx: number, by: number, chars: number, fs: number): Rect {
  const w = chars * fs * 0.56 + 3;
  const h = fs + 1;
  return { x: cx - w / 2, y: by - fs, w, h };
}

/** A small box round a dot, to keep names off it. */
export const dotBox = (x: number, y: number, r: number): Rect => ({
  x: x - r,
  y: y - r,
  w: 2 * r,
  h: 2 * r,
});

export interface Spot {
  /** Centre x and baseline y of the name. */
  x: number;
  y: number;
  box: Rect;
  /** True when no place was clear and this is the least bad one. */
  crowded: boolean;
}

/**
 * The first place (centre x, baseline y) where a name of `chars` characters is inside `bounds` and
 * touches none of `taken`; failing that the place with the least overlap.
 */
export function pickSpot(
  tries: readonly (readonly [number, number])[],
  chars: number,
  fs: number,
  taken: readonly Rect[],
  bounds: Rect,
  pad = 0.4,
): Spot | null {
  let best: Spot | null = null;
  let bestCost = Infinity;
  for (const [x, y] of tries) {
    const box = nameBox(x, y, chars, fs);
    const inside =
      box.x >= bounds.x &&
      box.y >= bounds.y &&
      box.x + box.w <= bounds.x + bounds.w &&
      box.y + box.h <= bounds.y + bounds.h;
    if (!inside) continue;
    if (!taken.some((t) => rectsOverlap(t, box, pad))) return { x, y, box, crowded: false };
    const cost = taken.reduce((s, t) => s + overlapArea(t, box), 0);
    if (cost < bestCost) {
      bestCost = cost;
      best = { x, y, box, crowded: true };
    }
  }
  return best;
}

/**
 * The angle (radians, 0 east, counter-clockwise on a picture whose y points down: use the same
 * convention for the result as for the points) on a ring of radius `r` where a name of width `w`
 * meets the fewest of `points`. Ties go to the angle nearest the top. Pure.
 */
export function quietAngle(
  points: readonly (readonly [number, number])[],
  r: number,
  w: number,
  steps = 36,
): number {
  let best = -Math.PI / 2;
  let bestCount = Infinity;
  let bestTop = Infinity;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    const cx = r * Math.cos(a);
    const cy = r * Math.sin(a);
    let n = 0;
    for (const [px, py] of points) {
      if (Math.abs(px - cx) < w / 2 + 1 && Math.abs(py - cy) < 3) n++;
    }
    const fromTop = Math.abs(Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2)));
    if (n < bestCount || (n === bestCount && fromTop < bestTop)) {
      best = a;
      bestCount = n;
      bestTop = fromTop;
    }
  }
  return best;
}
