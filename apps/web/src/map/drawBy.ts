/**
 * How the Path and Zone tools draw (stage 71): corner by corner, traced freehand, or magnetic,
 * sticking to the edges in the map's pictures. Each tool keeps its own choice, remembered on this
 * device. The only reader and writer of `frontier:map-draw-by`. (Zone's fourth way, the Magic
 * wand, is the Find areas tool, so it is a tool of its own, not a way kept here.)
 */
import { useCallback, useState } from "react";

export type DrawWay = "points" | "freehand" | "magnetic";
export type DrawBy = { path: DrawWay; zone: DrawWay };

export const DRAW_BY_KEY = "frontier:map-draw-by";
export const DRAW_WAYS: readonly DrawWay[] = ["points", "freehand", "magnetic"];
const FIRST: DrawBy = { path: "points", zone: "points" };

const isWay = (v: unknown): v is DrawWay => DRAW_WAYS.includes(v as DrawWay);

/** The remembered choices; Points for each when nothing is kept or storage is refused. */
export function readDrawBy(): DrawBy {
  try {
    const kept = JSON.parse(window.localStorage.getItem(DRAW_BY_KEY) ?? "null") as unknown;
    if (!kept || typeof kept !== "object") return FIRST;
    const { path, zone } = kept as Record<string, unknown>;
    return { path: isWay(path) ? path : "points", zone: isWay(zone) ? zone : "points" };
  } catch {
    return FIRST;
  }
}

/** The next way of a tool, for Shift-P and Shift-Z. */
export const nextWay = (way: DrawWay): DrawWay =>
  DRAW_WAYS[(DRAW_WAYS.indexOf(way) + 1) % DRAW_WAYS.length]!;

/** The choices, read once and kept as they change. */
export function useDrawBy(): [DrawBy, (tool: "path" | "zone", way: DrawWay) => void] {
  const [drawBy, setDrawBy] = useState(readDrawBy);
  const set = useCallback((tool: "path" | "zone", way: DrawWay) => {
    setDrawBy((now) => {
      const next = { ...now, [tool]: way };
      try {
        window.localStorage.setItem(DRAW_BY_KEY, JSON.stringify(next));
      } catch {
        // Storage refused: the choice lasts while the page is open.
      }
      return next;
    });
  }, []);
  return [drawBy, set];
}
