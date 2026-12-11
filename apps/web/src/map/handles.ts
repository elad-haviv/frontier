/**
 * The line a feature is drawn along, and the "+" handles of the selected path or zone: one at the
 * middle of each segment, on the line as drawn. The overlay draws them and `pick` finds them from
 * this one place, so what is seen is what a press finds.
 */
import {
  midpointOn,
  type Outline,
  outline,
  type Point,
  type Position,
  type Space,
  type View,
} from "@frontier/geo";
import { isLined, type MapFeature } from "@frontier/schema";
import type { PointerKind } from "./gesture.ts";

type Lined = Extract<MapFeature, { kind: "path" | "zone" }>;

/** Whether a path or zone is drawn as a curve through its points. */
export const isCurved = (f: MapFeature): boolean =>
  isLined(f) && (f as { curve?: string }).curve === "smooth";

/** The outline of a path or a zone, with the shape it has in `points`. */
export function outlineOf(space: Space, f: Lined): Outline {
  return outline(space, f.points, { curve: isCurved(f), closed: f.kind === "zone" });
}

/**
 * The closed outlines of a zone's other rings (stage 55): its holes and further parts, curved as
 * the zone is. None for a path, or a zone of one ring.
 */
export function otherRings(space: Space, f: Lined): Position[][] {
  if (f.kind !== "zone" || !f.rings) return [];
  return f.rings.map((r) => outline(space, r, { curve: isCurved(f), closed: true }).line);
}

/** The size of a "+" on the screen, in pixels. */
export const PLUS_SIZE = 14;

/**
 * The shortest a segment may be on the screen and still show its "+": clear of the corners at
 * its ends. With a finger, two corners' reach plus the handle itself.
 */
export const SHORTEST: Record<PointerKind, number> = { mouse: 24, touch: 50, pen: 50 };

export interface Plus {
  /** The stored segment it splits: a new point goes in after point `segment`. */
  segment: number;
  /** Where the new point goes, in the map's space. */
  at: Position;
  /** Where the handle is on the screen. */
  screen: Point;
}

/**
 * The "+" handles of a path or zone: not on the far side of a globe, not on a segment of no
 * length, and not on one too short on the screen for the pointer that last pressed the map.
 */
export function plusHandles(space: Space, view: View, f: MapFeature, kind: PointerKind): Plus[] {
  if (!isLined(f)) return [];
  // The outline is traced only when a segment is long enough for a "+": on a shape of many
  // points being dragged, none may be, and tracing them all at each step was slow.
  let traced: Outline | null = null;
  const o = () => (traced ??= outlineOf(space, f));
  const n = f.points.length;
  const out: Plus[] = [];
  // Each corner is found on the screen once, not once for each segment it ends.
  const seen = projectAll(view, f.points);
  for (let i = 0; i < (f.kind === "zone" ? n : n - 1); i++) {
    const [a, b] = [seen[i], seen[(i + 1) % n]];
    // A segment short on the screen is passed over before its middle is looked for: on a shape of
    // many points, most are.
    if (a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < SHORTEST[kind]) continue;
    const at = middleOf(space, o(), i);
    const screen = at ? view.project(at) : null;
    if (!at || !screen) continue;
    // An end on the far side is not drawn: the half of the segment that shows is measured.
    if (!a || !b) {
      const end = a ?? b ?? screen;
      if (2 * Math.hypot(end[0] - screen[0], end[1] - screen[1]) < SHORTEST[kind]) continue;
    }
    out.push({ segment: i, at, screen });
  }
  return out;
}

/** The middle of segment `i` of an outline, found once and kept with the outline. */
function middleOf(space: Space, o: Outline, i: number): Position | null {
  let known = middles.get(o);
  if (!known) middles.set(o, (known = []));
  let at = known[i];
  if (at === undefined) known[i] = at = midpointOn(space, o, i);
  return at;
}

const middles = new WeakMap<Outline, (Position | null)[]>();

/**
 * Where each of a run of positions falls on the screen (null on the far side of a globe). The
 * last few runs are kept for their view, so the drawing and the pointer, which ask about the same
 * selected shape in the same view, find its points on the screen once.
 */
export function projectAll(view: View, points: readonly Position[]): (Point | null)[] {
  const hit = projected.find(
    (x) =>
      x.points === points &&
      x.state === view.state &&
      x.width === view.width &&
      x.height === view.height,
  );
  if (hit) return hit.screen;
  const screen = points.map((p) => view.project(p));
  projected.unshift({ points, state: view.state, width: view.width, height: view.height, screen });
  projected.length = Math.min(projected.length, 4);
  return screen;
}

const projected: {
  points: readonly Position[];
  state: View["state"];
  width: number;
  height: number;
  screen: (Point | null)[];
}[] = [];
