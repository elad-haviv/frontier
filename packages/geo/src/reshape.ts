/**
 * Sizing shapes about a point (stage 58, docs/designs/stage-58-shape-editing.md): the frame
 * around what is picked stretches it across and down the screen, or flips it. Turning uses
 * `turnAbout` (turn.ts).
 *
 * On a flat map the screen's axes are the map's, so a point moves away from the centre by `sx`
 * across and `sy` down. On a sphere the distances are taken on the globe: each point keeps its
 * bearing from the centre and its distance along a great circle is scaled (an azimuthal
 * equidistant view about the centre), so a shape keeps its form wherever it lies. `axis` is the
 * bearing of the screen's up at the centre, in degrees clockwise from north, so that "across"
 * and "down" are the screen's even on a turned globe.
 */
import { type Position, type Space } from "./space.js";

const RAD = Math.PI / 180;

/** The angular distance and the bearing (clockwise from north) from `a` to `b`, in radians. */
function along(a: Position, b: Position): { d: number; bearing: number } {
  const [l1, p1] = [a[0] * RAD, a[1] * RAD];
  const [l2, p2] = [b[0] * RAD, b[1] * RAD];
  const dl = l2 - l1;
  const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const d = 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  const bearing = Math.atan2(
    Math.sin(dl) * Math.cos(p2),
    Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl),
  );
  return { d, bearing };
}

/** The place reached from `a` going `d` radians along the bearing `bearing`. */
function reach(a: Position, bearing: number, d: number): Position {
  const [l1, p1] = [a[0] * RAD, a[1] * RAD];
  const p2 = Math.asin(
    Math.max(
      -1,
      Math.min(1, Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(bearing)),
    ),
  );
  const l2 =
    l1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(d) * Math.cos(p1),
      Math.cos(d) - Math.sin(p1) * Math.sin(p2),
    );
  let lon = l2 / RAD;
  // The longitude nearest the centre's, so a shape across the 180th meridian stays in one piece.
  lon += 360 * Math.round((a[0] - lon) / 360);
  return [lon, p2 / RAD];
}

/**
 * A position sized about `centre`: `sx` times as far across the screen, `sy` times as far down
 * it. A negative factor flips it across the centre.
 */
export function sizeAbout(
  kind: Space["kind"],
  centre: Position,
  p: Position,
  sx: number,
  sy: number,
  axis = 0,
): Position {
  if (kind === "flat") {
    return [centre[0] + (p[0] - centre[0]) * sx, centre[1] + (p[1] - centre[1]) * sy];
  }
  const { d, bearing } = along(centre, p);
  if (d === 0) return p;
  // Across and up the screen, as seen at the centre.
  const a = bearing - axis * RAD;
  const across = d * Math.sin(a) * sx;
  const up = d * Math.cos(a) * sy;
  // No further than the far side of the globe.
  const d2 = Math.min(Math.PI, Math.hypot(across, up));
  return reach(centre, Math.atan2(across, up) + axis * RAD, d2);
}

/**
 * How much a point that is not picked follows the picked ones (Pull neighbours): all of it at
 * none away, nothing at `reach` or further, and smoothly in between.
 */
export function pullWeight(distance: number, reachOf: number): number {
  if (reachOf <= 0 || distance >= reachOf) return 0;
  const t = 1 - distance / reachOf;
  return t * t * (3 - 2 * t);
}
