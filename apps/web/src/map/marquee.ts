/**
 * Picking by area (stage 54): which of the shapes on the screen lie inside a box or a free-hand
 * loop. Pure, with no React and no DOM.
 *
 * A shape is inside when every point of it is inside the loop; with `touching`, when any part of
 * it is inside, crosses the edge, or (for a zone) holds the loop. A feature drawn more than once
 * (the repeats of a flat map that wraps) counts by its best showing.
 */
import { type Point, pointInPolygon, type Shape } from "@frontier/geo";

/** The ring of a box, from where it was started to where it reaches. */
export function boxRing(from: { x: number; y: number }, to: { x: number; y: number }): Point[] {
  return [
    [from.x, from.y],
    [to.x, from.y],
    [to.x, to.y],
    [from.x, to.y],
  ];
}

/** Whether segment a–b crosses segment c–d. */
function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = side(c, d, a);
  const d2 = side(c, d, b);
  const d3 = side(a, b, c);
  const d4 = side(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

function edgesCross(line: Point[], closed: boolean, ring: Point[]): boolean {
  const n = line.length;
  const segments = closed ? n : n - 1;
  for (let i = 0; i < segments; i++) {
    const a = line[i]!;
    const b = line[(i + 1) % n]!;
    for (let j = 0; j < ring.length; j++) {
      if (crosses(a, b, ring[j]!, ring[(j + 1) % ring.length]!)) return true;
    }
  }
  return false;
}

/** Whether one shape lies inside the loop, or with `touching`, meets it at all. */
export function shapeInside(shape: Shape, ring: Point[], touching = false): boolean {
  if (ring.length < 3) return false;
  if (shape.kind === "marker") return pointInPolygon(shape.at, ring);
  const points = shape.points;
  if (points.length === 0) return false;
  if (!touching) return points.every((p) => pointInPolygon(p, ring));
  if (points.some((p) => pointInPolygon(p, ring))) return true;
  if (edgesCross(points, shape.kind === "zone", ring)) return true;
  // A loop drawn inside a big zone touches it.
  if (shape.kind === "zone") {
    const holds = shape.inside ?? ((p: Point) => pointInPolygon(p, points));
    return holds(ring[0]!);
  }
  return false;
}

/** The ids of the shapes inside the loop, each once, in the order they were drawn. */
export function pickInside(shapes: readonly Shape[], ring: Point[], touching = false): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const s of shapes) {
    if (seen.has(s.id)) continue;
    if (shapeInside(s, ring, touching)) {
      seen.add(s.id);
      found.push(s.id);
    }
  }
  return found;
}

/** A lasso's points, thinned so that a slow hand does not make thousands of them. */
export function addLassoPoint(points: Point[], p: Point, step = 3): Point[] {
  const last = points[points.length - 1];
  if (last && Math.hypot(last[0] - p[0], last[1] - p[1]) < step) return points;
  return [...points, p];
}
