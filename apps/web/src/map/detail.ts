/**
 * Detail (stage 61, docs/designs/stage-61-point-detail.md): fewer or more points for the paths
 * and zones picked, or for the stretch between the first and last points picked in points. Pure,
 * with no React: useDetail.ts keeps the slider's state and shows the result as it moves.
 *
 * A plan is made once, when the slider is first moved: which lines change, which of their points
 * must stay (a path's ends, the corners other paths are joined at, the corners of its tunnels,
 * steps and climbs), and the order in which points would be taken away. Each move of the slider
 * then only picks how many to keep, so even a coastline of many thousand points follows at once.
 */
import {
  type DetailLine,
  type DetailMode,
  type DetailSpace,
  dropOrder,
  fewer,
  fewestOf,
  keptMask,
  more,
  type Position,
  type RoughSettings,
} from "@frontier/geo";
import { isLined, type MapFeature, type MapFile } from "@frontier/schema";
import { joinedTo } from "./joins.ts";
import { type Drawn, parseKey, pointKey, ringsOf, written } from "./reshape.ts";

/** A line the slider changes: a whole ring of a path or zone, or a stretch of one. */
export interface DetailPart {
  feature: string;
  ring: number;
  /** The first and last index of the stretch, inclusive; the whole ring when `whole`. */
  from: number;
  to: number;
  whole: boolean;
  line: DetailLine;
  curved: boolean;
  order: Int32Array;
}

export interface DetailPlan {
  /** The map as it was before the slider moved: every result is made from it. */
  base: MapFile;
  kind: DetailSpace;
  parts: DetailPart[];
  /** How many points the lines have now, and the fewest they could have. */
  total: number;
  fewest: number;
  /** Each feature's rings as drawn at the year shown, and the id of the shape on screen. */
  rings: Map<string, Position[][]>;
  shapes: Map<string, string | null>;
}

/** The most points the slider goes to: eight times as many. */
export const MOST_TIMES = 8;
/** And never more than this many in all, so a map stays light enough to save. */
export const MOST_POINTS = 200_000;

const same = (a: Position, b: Position) => a[0] === b[0] && a[1] === b[1];

/** The corners of a feature that must stay: where other paths join it, and its stretches' ends. */
function pinnedPlaces(map: MapFile, feature: MapFeature): Position[] {
  const out = joinedTo(map, feature.id).map((j) => j.at);
  if (feature.kind === "path") for (const s of feature.stretches ?? []) out.push(s.from, s.to);
  return out;
}

/**
 * What the slider would change: the whole paths and zones `ids`, or, with `points` picked, the
 * stretch of each ring from its first picked point to its last (at least two picked).
 */
export function planDetail(
  map: MapFile,
  drawn: ReadonlyMap<string, Drawn>,
  ids: readonly string[],
  points: ReadonlySet<string> | null,
): DetailPlan | null {
  const kind: DetailSpace = map.space.kind === "sphere" ? "sphere" : "flat";
  const parts: DetailPart[] = [];
  const rings = new Map<string, Position[][]>();
  const shapes = new Map<string, string | null>();
  const remember = (id: string, d: Drawn, own: MapFeature) => {
    if (rings.has(id)) return;
    rings.set(id, ringsOf(d.feature, own));
    shapes.set(id, d.shape);
  };
  const add = (
    id: string,
    ring: number,
    pts: Position[],
    from: number,
    to: number,
    whole: boolean,
    closed: boolean,
    pins: Position[],
    curved: boolean,
  ) => {
    const sub = whole ? pts : pts.slice(from, to + 1);
    const pinned = new Set<number>();
    sub.forEach((p, i) => {
      if (pins.some((q) => same(p, q))) pinned.add(i);
    });
    const line: DetailLine = { points: sub, closed: whole && closed, pinned };
    parts.push({
      feature: id,
      ring,
      from,
      to,
      whole,
      line,
      curved,
      order: dropOrder(kind, line),
    });
  };
  if (points && points.size > 0) {
    const ranges = new Map<string, [number, number, number]>();
    for (const k of points) {
      const r = parseKey(k);
      const key = `${r.feature}\n${r.ring}`;
      const was = ranges.get(key);
      ranges.set(
        key,
        was
          ? [Math.min(was[0], r.index), Math.max(was[1], r.index), was[2] + 1]
          : [r.index, r.index, 1],
      );
    }
    for (const [key, [from, to, count]] of ranges) {
      if (count < 2 || to - from < 1) continue;
      const [id, ringText] = key.split("\n") as [string, string];
      const d = drawn.get(id);
      const own = map.features.find((f) => f.id === id);
      if (!d || !own || !isLined(d.feature)) continue;
      const ring = Number(ringText);
      const pts = ringsOf(d.feature, own)[ring];
      if (!pts) continue;
      const curved = (own as { curve?: string }).curve === "smooth";
      remember(id, d, own);
      add(id, ring, pts, from, to, false, false, pinnedPlaces(map, own), curved);
    }
  } else {
    for (const id of ids) {
      const d = drawn.get(id);
      const own = map.features.find((f) => f.id === id);
      if (!d || !own || !isLined(d.feature)) continue;
      const closed = d.feature.kind === "zone";
      const curved = (own as { curve?: string }).curve === "smooth";
      const pins = pinnedPlaces(map, own);
      remember(id, d, own);
      ringsOf(d.feature, own).forEach((pts, ring) =>
        add(id, ring, pts, 0, pts.length - 1, true, closed, pins, curved),
      );
    }
  }
  if (parts.length === 0) return null;
  const total = parts.reduce((s, p) => s + p.line.points.length, 0);
  const fewest = parts.reduce((s, p) => s + fewestOf(p.line), 0);
  return { base: map, kind, parts, total, fewest, rings, shapes };
}

/** The highest count the slider reaches for these lines. */
export const mostOf = (plan: DetailPlan) =>
  Math.max(plan.total, Math.min(plan.total * MOST_TIMES, MOST_POINTS));

/**
 * The count at a place of the slider, from 0 (the fewest) through 50 (as they are) to 100 (the
 * most), on a scale that gives each halving or doubling the same room.
 */
export function countAt(pos: number, total: number, fewest: number, most: number): number {
  if (pos === 50 || total <= 0) return total;
  if (pos < 50) {
    if (fewest >= total) return total;
    return Math.max(fewest, Math.round(total * Math.pow(fewest / total, (50 - pos) / 50)));
  }
  if (most <= total) return total;
  return Math.min(most, Math.round(total * Math.pow(most / total, (pos - 50) / 50)));
}

/** Where the slider sits for a count: the inverse of `countAt`. */
export function posAt(count: number, total: number, fewest: number, most: number): number {
  if (count === total || total <= 0) return 50;
  if (count < total) {
    if (fewest >= total) return 50;
    return Math.max(0, 50 - (50 * Math.log(count / total)) / Math.log(fewest / total));
  }
  if (most <= total) return 50;
  return Math.min(100, 50 + (50 * Math.log(count / total)) / Math.log(most / total));
}

export interface DetailChoice {
  count: number;
  mode: DetailMode;
  rough: RoughSettings;
}

export interface DetailResult {
  map: MapFile;
  /** How many points the lines have after the change. */
  count: number;
  /** With fewer: the most an old point lies from the new line, as `measure` gives it. */
  drift: number;
  /** Nothing would change. */
  same: boolean;
  /** In points: the keys of the stretches' points after the change, to stay picked. */
  picked: Set<string> | null;
}

/** Each part's share of `count`, as near the same share of each as their fewest allow. */
function targets(plan: DetailPlan, count: number): number[] {
  const factor = count / plan.total;
  return plan.parts.map((p) => {
    const n = p.line.points.length;
    const t = Math.round(n * factor);
    return count < plan.total ? Math.max(fewestOf(p.line), Math.min(n, t)) : Math.max(n, t);
  });
}

/**
 * The map with the lines changed as chosen. `measure` gives the distance of a place from a line
 * between two others, on the screen, for the "the edge moves up to" note.
 */
export function detailResult(
  plan: DetailPlan,
  choice: DetailChoice,
  measure?: (p: Position, a: Position, b: Position) => number,
): DetailResult {
  const rough = choice.mode === "rough";
  if (choice.count === plan.total && !rough) {
    return { map: plan.base, count: plan.total, drift: 0, same: true, picked: null };
  }
  const goals = targets(plan, choice.count);
  const lines = new Map<string, Position[]>();
  let count = 0;
  let drift = 0;
  plan.parts.forEach((part, k) => {
    const pts = part.line.points;
    const n = pts.length;
    const goal = goals[k]!;
    let next: Position[];
    if (goal < n) {
      const keep = keptMask(n, part.order, goal);
      next = fewer(pts, keep);
      if (measure) drift = Math.max(drift, driftOf(pts, keep, part.line.closed, measure));
    } else if (goal > n || rough) {
      next = more(plan.kind, part.line, goal, choice.mode, part.curved, choice.rough).points;
    } else next = pts as Position[];
    count += next.length;
    lines.set(`${part.feature}\n${part.ring}`, next);
  });
  const changed = new Map<string, MapFeature>();
  const byFeature = new Map<string, DetailPart[]>();
  for (const p of plan.parts) {
    if (!byFeature.has(p.feature)) byFeature.set(p.feature, []);
    byFeature.get(p.feature)!.push(p);
  }
  for (const [id, parts] of byFeature) {
    const own = plan.base.features.find((f) => f.id === id);
    if (!own || !isLined(own)) continue;
    // The drawn shape (at the year shown) is what the parts were read from.
    const rings = [...(plan.rings.get(id) ?? ringsOf(own))];
    for (const p of parts) {
      const next = lines.get(`${p.feature}\n${p.ring}`)!;
      const ring = rings[p.ring]!;
      rings[p.ring] = p.whole ? next : [...ring.slice(0, p.from), ...next, ...ring.slice(p.to + 1)];
    }
    changed.set(id, written(own, plan.shapes.get(id) ?? null, rings));
  }
  const map = { ...plan.base, features: plan.base.features.map((f) => changed.get(f.id) ?? f) };
  let picked: Set<string> | null = null;
  if (plan.parts.some((p) => !p.whole)) {
    picked = new Set();
    for (const p of plan.parts) {
      const n = lines.get(`${p.feature}\n${p.ring}`)!.length;
      for (let i = 0; i < n; i++)
        picked.add(pointKey({ feature: p.feature, ring: p.ring, index: p.from + i }));
    }
  }
  return { map, count, drift, same: false, picked };
}

/** The farthest a point taken away lies from the line between the kept points either side. */
function driftOf(
  pts: readonly Position[],
  keep: Uint8Array,
  closed: boolean,
  measure: (p: Position, a: Position, b: Position) => number,
): number {
  const n = pts.length;
  const kept: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) kept.push(i);
  if (kept.length < 2) return 0;
  let most = 0;
  for (let k = 0; k < kept.length; k++) {
    const a = kept[k]!;
    const last = k + 1 < kept.length;
    if (!last && !closed) break;
    const b = last ? kept[k + 1]! : kept[0]!;
    for (let i = (a + 1) % n; i !== b; i = (i + 1) % n) {
      most = Math.max(most, measure(pts[i]!, pts[a]!, pts[b]!));
    }
  }
  return most;
}
