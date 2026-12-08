/**
 * The note Find paths keeps on a path it made (stage 47): a fingerprint of the path's shape when
 * it was made, so a change by hand since can be told, and the words around it.
 */
import type { MapFeature, PathFound } from "@frontier/schema";

type Position = [number, number];

/** A short fingerprint of a line: its number of points and a hash of them, to a hundredth. */
export function shapeOf(points: readonly Position[]): string {
  let h = 0x811c9dc5;
  for (const [x, y] of points) {
    for (const v of [Math.round(x * 100), Math.round(y * 100)]) {
      h ^= v & 0xffff;
      h = Math.imul(h, 0x01000193);
      h ^= (v >>> 16) & 0xffff;
      h = Math.imul(h, 0x01000193);
    }
  }
  return `${points.length}:${(h >>> 0).toString(36)}`;
}

/** The note a made path keeps, or null for a path Find paths did not make. */
export function foundOf(f: MapFeature | null | undefined): PathFound | null {
  if (!f || f.kind !== "path") return null;
  return (f as { found?: PathFound }).found ?? null;
}

/** Whether the path has been changed by hand since Find paths made it. */
export function changedSince(f: MapFeature): boolean {
  const found = foundOf(f);
  if (!found || f.kind !== "path") return false;
  return shapeOf(f.points as Position[]) !== found.shape;
}

/** "8 Dec 2026", for the line under the note. */
export function madeOn(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** The path with its note put on, measured as it is now. */
export function withFound<F extends MapFeature>(f: F, found: Omit<PathFound, "shape">): F {
  if (f.kind !== "path") return f;
  return { ...f, found: { ...found, shape: shapeOf(f.points as Position[]) } };
}

/** The path without its note. */
export function withoutFound<F extends MapFeature>(f: F): F {
  if (f.kind !== "path") return f;
  const { found: _gone, ...rest } = f as F & { found?: PathFound };
  void _gone;
  return rest as F;
}
