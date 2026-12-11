/**
 * Drawing only what is seen, at the detail seen (stage 59, part B).
 *
 * - **Levels of detail.** A line is drawn simplified to about half a screen pixel: seen from afar,
 *   a coastline of thousands of points is a few dozen. The simplified lines are made for zoom
 *   bands a power of two apart and kept with the line, so zooming within a band reuses them.
 * - **What is on screen.** A line whose bounds lie wholly off the screen is not drawn at all. On a
 *   flat map the bounds are a box; on a globe, a cap (a centre and an angle) that is tested
 *   against the part of the ball in view.
 */
import { simplify } from "./simplify.js";
import type { Position } from "./space.js";
import type { ViewState } from "./view.js";

const RAD = Math.PI / 180;

/**
 * About how many map units (pixels of a flat map's picture, or degrees) one screen pixel spans,
 * at most, near the middle of the view. Projections stretch away from their middle (Mercator most
 * of all), so theirs is divided to stay on the safe side.
 */
export function unitsPerPixel(state: ViewState): number {
  switch (state.kind) {
    case "flat":
    case "plate":
      return 1 / state.k;
    case "globe":
      return 1 / (state.k * RAD);
    case "projected":
      return 1 / (state.k * RAD) / (state.projection === "mercator" ? 12 : 3);
  }
}

/** The zoom band a tolerance falls in: the band's own tolerance, a power of two, is at most it. */
const bandOf = (tolerance: number) => Math.floor(Math.log2(tolerance));

/**
 * `line` simplified to at most `tolerance` map units (half a pixel's worth is what cannot be
 * seen). A short line, or a tolerance too small to matter, is the line itself.
 */
export function detailOf(line: Position[], tolerance: number): Position[] {
  if (line.length <= 8 || !(tolerance > 0) || !Number.isFinite(tolerance)) return line;
  const band = bandOf(tolerance);
  let bands = detail.get(line);
  if (!bands) detail.set(line, (bands = new Map()));
  let made = bands.get(band);
  if (!made) bands.set(band, (made = simplify(line, 2 ** band)));
  return made;
}

const detail = new WeakMap<Position[], Map<number, Position[]>>();

/** A flat map's box round a line: left, top, right, bottom. */
export function extentOf(line: readonly Position[]): [number, number, number, number] {
  let box = extents.get(line);
  if (!box) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const [x, y] of line) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    box = [x0, y0, x1, y1];
    extents.set(line, box);
  }
  return box;
}

const extents = new WeakMap<readonly Position[], [number, number, number, number]>();

type Vector = [number, number, number];
const toVector = ([lon, lat]: Position): Vector => [
  Math.cos(lat * RAD) * Math.cos(lon * RAD),
  Math.cos(lat * RAD) * Math.sin(lon * RAD),
  Math.sin(lat * RAD),
];
/** The angle between two unit vectors, in degrees. */
const between = (a: Vector, b: Vector) =>
  Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) / RAD;

/**
 * The cap round a line on a globe: a centre, and the angle in degrees from it within which every
 * point lies. A line that wraps far round the globe gets a cap of 180°: it is always drawn.
 */
export function capOf(line: readonly Position[]): { centre: Vector; radius: number } {
  let cap = caps.get(line);
  if (!cap) {
    const vectors = line.map(toVector);
    const sum: Vector = [0, 0, 0];
    for (const v of vectors) for (let i = 0; i < 3; i++) sum[i]! += v[i]!;
    const length = Math.hypot(...sum);
    if (length < 1e-9 || vectors.length === 0) cap = { centre: [1, 0, 0], radius: 180 };
    else {
      const centre: Vector = [sum[0] / length, sum[1] / length, sum[2] / length];
      let radius = 0;
      for (const v of vectors) radius = Math.max(radius, between(centre, v));
      cap = { centre, radius };
    }
    caps.set(line, cap);
  }
  return cap;
}

const caps = new WeakMap<readonly Position[], { centre: Vector; radius: number }>();

/**
 * A test of whether a line may show on the screen, with `margin` pixels to spare (for a line's
 * width, or a marker's size). Null where every line must be drawn: a projection, whose shape on
 * the screen is not simply a circle or a box.
 */
export function onScreenTest(
  state: ViewState,
  width: number,
  height: number,
  margin: number,
): ((line: readonly Position[]) => boolean) | null {
  if (state.kind === "flat") {
    const halfW = (width / 2 + margin) / state.k;
    const halfH = (height / 2 + margin) / state.k;
    const [l, t, r, b] = [state.x - halfW, state.y - halfH, state.x + halfW, state.y + halfH];
    return (line) => {
      const [x0, y0, x1, y1] = extentOf(line);
      return x1 >= l && x0 <= r && y1 >= t && y0 <= b;
    };
  }
  if (state.kind === "projected") return null;
  // The part of the ball in view, as a cap round the middle of the screen. On a globe laid flat a
  // screen point is at most its horizontal plus its vertical distance in degrees from the middle,
  // measured on the globe; on a ball, a point's distance from the middle on screen is k sin(angle).
  const reach =
    state.kind === "plate"
      ? (width / 2 + height / 2 + 2 * margin) / state.k
      : Math.hypot(width / 2 + margin, height / 2 + margin) >= state.k
        ? 90
        : Math.asin(Math.hypot(width / 2 + margin, height / 2 + margin) / state.k) / RAD;
  if (reach >= 180) return () => true;
  const middle = toVector([state.lon, state.lat]);
  return (line) => {
    const cap = capOf(line);
    return cap.radius >= 180 || between(middle, cap.centre) <= reach + cap.radius;
  };
}
