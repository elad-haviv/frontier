/**
 * Editing shapes freely (stage 58, docs/designs/stage-58-shape-editing.md): what the frame acts
 * on, and the changes made through it. Pure, with no React: useShapeEdit.ts and ShapeFrame.tsx
 * wire it in.
 *
 * The frame acts on whole features (what is picked, outside points) or on points of paths and
 * zones (in points). A point is named by its feature, its ring (0 for the outline, then the
 * zone's other rings of stage 55, holes and parts) and its place in that ring.
 *
 * Shapes are read as they are drawn at the year shown (`Resolved`), and written back into the
 * shape on screen, as every other change on the map is.
 */
import { detailOf, pullWeight, type Position } from "@frontier/geo";
import { isLined, type MapFeature, type MapFile } from "@frontier/schema";
import { type Resolved, writeShape } from "./time.ts";
import { FEWEST_POINTS, withRings } from "./tools.ts";

/** A point of a path or a zone. */
export interface PointRef {
  feature: string;
  ring: number;
  index: number;
}

export const pointKey = (r: PointRef): string => `${r.feature}:${r.ring}:${r.index}`;

export function parseKey(key: string): PointRef {
  const cut = key.lastIndexOf(":");
  const cut2 = key.lastIndexOf(":", cut - 1);
  return {
    feature: key.slice(0, cut2),
    ring: Number(key.slice(cut2 + 1, cut)),
    index: Number(key.slice(cut + 1)),
  };
}

/** What the frame acts on: whole features, or points (keys, as `pointKey` gives them). */
export interface Picked {
  whole: readonly string[];
  points: ReadonlySet<string>;
}

/** A feature as drawn now, with the id of the shape on screen. */
export type Drawn = Pick<Resolved, "feature" | "shape">;

/** The rings of a path or zone as drawn: its outline, then a zone's other rings. */
export function ringsOf(drawn: MapFeature, own?: MapFeature): Position[][] {
  if (!isLined(drawn)) return [];
  const others =
    drawn.kind === "zone" ? (((own ?? drawn) as { rings?: Position[][] }).rings ?? []) : [];
  return [drawn.points, ...others];
}

/** Every point of these features, as keys. */
export function allPoints(
  drawn: ReadonlyMap<string, Drawn>,
  map: MapFile,
  ids: Iterable<string>,
): string[] {
  const out: string[] = [];
  for (const id of ids) {
    const d = drawn.get(id);
    if (!d) continue;
    const own = map.features.find((f) => f.id === id);
    ringsOf(d.feature, own).forEach((ring, r) =>
      ring.forEach((_, index) => out.push(pointKey({ feature: id, ring: r, index }))),
    );
  }
  return out;
}

/** The place of a point as drawn, or null when it is gone. */
export function placeOf(
  drawn: ReadonlyMap<string, Drawn>,
  map: MapFile,
  ref: PointRef,
): Position | null {
  const d = drawn.get(ref.feature);
  if (!d) return null;
  const own = map.features.find((f) => f.id === ref.feature);
  return ringsOf(d.feature, own)[ref.ring]?.[ref.index] ?? null;
}

/**
 * Every place the frame goes round: the points picked, or all of each whole feature's. With
 * `tolerance`, a whole feature's rings are thinned first, to within that much of their shape:
 * its box is all the frame needs, and a ring of many thousand points made every frame slow.
 */
export function framePlaces(
  drawn: ReadonlyMap<string, Drawn>,
  map: MapFile,
  picked: Picked,
  tolerance = 0,
): Position[] {
  if (picked.points.size > 0) {
    return [...picked.points]
      .map((k) => placeOf(drawn, map, parseKey(k)))
      .filter((p): p is Position => p !== null);
  }
  const out: Position[] = [];
  for (const id of picked.whole) {
    const d = drawn.get(id);
    if (!d) continue;
    const f = d.feature;
    if (f.kind === "marker" || f.kind === "label") out.push(f.at);
    else if (isLined(f)) {
      const own = map.features.find((x) => x.id === id);
      for (const ring of ringsOf(f, own)) {
        for (const p of tolerance > 0 ? detailOf(ring, tolerance) : ring) out.push(p);
      }
    }
  }
  return out;
}

/** Pull neighbours: points within `reach` of a picked one follow it, measured by `distance`. */
export interface Pull {
  reach: number;
  distance: (a: Position, b: Position) => number;
}

/**
 * The map with what is picked moved by `move` (a turn, a size, a flip or a shift), each point
 * from where it was in `map` and `drawn` (as the change began), so a drag never drifts. In points,
 * with `pull`, the points of the same features that are not picked follow as far as they are near.
 * Markers and labels move their place and keep their look.
 */
export function reshapeMap(
  map: MapFile,
  drawn: ReadonlyMap<string, Drawn>,
  picked: Picked,
  move: (p: Position) => Position,
  pull?: Pull | null,
): MapFile {
  const changed = new Map<string, MapFeature>();
  if (picked.points.size > 0) {
    const refs = [...picked.points].map(parseKey);
    const byFeature = new Map<string, Set<string>>();
    for (const r of refs) {
      if (!byFeature.has(r.feature)) byFeature.set(r.feature, new Set());
      byFeature.get(r.feature)!.add(`${r.ring}:${r.index}`);
    }
    const sources = pull
      ? refs.map((r) => placeOf(drawn, map, r)).filter((p): p is Position => p !== null)
      : [];
    for (const [id, own] of byFeature) {
      const d = drawn.get(id);
      const feature = map.features.find((f) => f.id === id);
      if (!d || !feature || !isLined(d.feature)) continue;
      const rings = ringsOf(d.feature, feature).map((ring, r) =>
        ring.map((p, i): Position => {
          if (own.has(`${r}:${i}`)) return move(p);
          if (!pull || sources.length === 0) return p;
          const near = Math.min(...sources.map((s) => pull.distance(s, p)));
          const w = pullWeight(near, pull.reach);
          if (w === 0) return p;
          const q = move(p);
          return [p[0] + (q[0] - p[0]) * w, p[1] + (q[1] - p[1]) * w];
        }),
      );
      changed.set(id, written(feature, d.shape, rings));
    }
  } else {
    for (const id of picked.whole) {
      const d = drawn.get(id);
      const feature = map.features.find((f) => f.id === id);
      if (!d || !feature) continue;
      const f = d.feature;
      if (f.kind === "marker" || f.kind === "label") {
        changed.set(id, writeShape(feature, d.shape, { at: move(f.at) }));
      } else if (isLined(f)) {
        changed.set(
          id,
          written(
            feature,
            d.shape,
            ringsOf(f, feature).map((r) => r.map(move)),
          ),
        );
      }
    }
  }
  if (changed.size === 0) return map;
  return { ...map, features: map.features.map((f) => changed.get(f.id) ?? f) };
}

/** A path or zone with these rings: the outline into the shape on screen, the rest as its rings. */
export function written(
  feature: MapFeature,
  shape: string | null,
  rings: Position[][],
): MapFeature {
  const next = writeShape(feature, shape, { points: rings[0]! });
  return feature.kind === "zone" && rings.length > 1 ? withRings(next, rings.slice(1)) : next;
}

/** The fewest points a ring may keep: a path's line 2, any ring of a zone 3. */
const fewest = (f: MapFeature) => (f.kind === "path" ? FEWEST_POINTS.path : FEWEST_POINTS.zone);

/** Why the picked points cannot be taken away, or null when they can. */
export function deleteReason(
  drawn: ReadonlyMap<string, Drawn>,
  map: MapFile,
  points: ReadonlySet<string>,
  titleOf: (f: MapFeature) => string,
): string | null {
  if (points.size === 0) return "Pick a point first";
  const counts = new Map<string, number>();
  for (const k of points) {
    const r = parseKey(k);
    const key = `${r.feature}:${r.ring}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const [key, n] of counts) {
    const cut = key.lastIndexOf(":");
    const id = key.slice(0, cut);
    const ring = Number(key.slice(cut + 1));
    const d = drawn.get(id);
    if (!d || !isLined(d.feature)) continue;
    const own = map.features.find((f) => f.id === id);
    const left = (ringsOf(d.feature, own)[ring]?.length ?? 0) - n;
    if (left < fewest(d.feature)) {
      const name = titleOf(d.feature) || `The ${d.feature.kind}`;
      return `${name} would have too few points: a ${d.feature.kind} keeps at least ${fewest(d.feature)}`;
    }
  }
  return null;
}

/** The map without the picked points; null when one of their shapes would have too few. */
export function deletePoints(
  map: MapFile,
  drawn: ReadonlyMap<string, Drawn>,
  points: ReadonlySet<string>,
): MapFile | null {
  if (deleteReason(drawn, map, points, () => "") !== null) return null;
  const ids = new Set([...points].map((k) => parseKey(k).feature));
  const changed = new Map<string, MapFeature>();
  for (const id of ids) {
    const d = drawn.get(id);
    const feature = map.features.find((f) => f.id === id);
    if (!d || !feature || !isLined(d.feature)) continue;
    const rings = ringsOf(d.feature, feature).map((ring, r) =>
      ring.filter((_, i) => !points.has(pointKey({ feature: id, ring: r, index: i }))),
    );
    changed.set(id, written(feature, d.shape, rings));
  }
  return { ...map, features: map.features.map((f) => changed.get(f.id) ?? f) };
}

/** The middle of two places; on a sphere, by the shorter way round. */
function middle(a: Position, b: Position, sphere: boolean): Position {
  const bx = sphere ? b[0] + 360 * Math.round((a[0] - b[0]) / 360) : b[0];
  return [(a[0] + bx) / 2, (a[1] + b[1]) / 2];
}

/**
 * Adds a point in the middle of every line between two picked points (Add points between). The
 * picked points stay picked, with the new ones: the keys come back for the new places.
 */
export function addBetween(
  map: MapFile,
  drawn: ReadonlyMap<string, Drawn>,
  points: ReadonlySet<string>,
): { map: MapFile; points: Set<string> } | null {
  const sphere = map.space.kind === "sphere";
  const ids = new Set([...points].map((k) => parseKey(k).feature));
  const changed = new Map<string, MapFeature>();
  const next = new Set<string>();
  let added = 0;
  for (const id of ids) {
    const d = drawn.get(id);
    const feature = map.features.find((f) => f.id === id);
    if (!d || !feature || !isLined(d.feature)) continue;
    const closed = d.feature.kind === "zone";
    const rings = ringsOf(d.feature, feature).map((ring, r) => {
      const has = (i: number) => points.has(pointKey({ feature: id, ring: r, index: i }));
      const out: Position[] = [];
      ring.forEach((p, i) => {
        out.push(p);
        if (has(i)) next.add(pointKey({ feature: id, ring: r, index: out.length - 1 }));
        const j = i + 1 < ring.length ? i + 1 : closed ? 0 : -1;
        if (j >= 0 && j !== i && has(i) && has(j)) {
          out.push(middle(p, ring[j]!, sphere));
          next.add(pointKey({ feature: id, ring: r, index: out.length - 1 }));
          added++;
        }
      });
      return out;
    });
    changed.set(id, written(feature, d.shape, rings));
  }
  if (added === 0) return null;
  return {
    map: { ...map, features: map.features.map((f) => changed.get(f.id) ?? f) },
    points: next,
  };
}

/** The keys of a line's two ends: the line from point `segment` to the next (round a zone). */
export function lineEnds(
  drawn: ReadonlyMap<string, Drawn>,
  map: MapFile,
  feature: string,
  ring: number,
  segment: number,
): string[] {
  const d = drawn.get(feature);
  if (!d) return [];
  const own = map.features.find((f) => f.id === feature);
  const n = ringsOf(d.feature, own)[ring]?.length ?? 0;
  if (n < 2) return [];
  return [segment, (segment + 1) % n].map((index) => pointKey({ feature, ring, index }));
}
