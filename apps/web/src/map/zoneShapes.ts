/**
 * Zone shapes (stage 55): Merge, Cut away, Keep the overlap and Split with a line, on the picked
 * zones, and the paths picked with them clipped to a zone's inside or outside. Pure, with no React.
 *
 * Shapes are worked on flat: in a flat map's own units, and on a globe in longitude and latitude,
 * with the longitudes taken round to one side of the 180th meridian first. A curved zone or path
 * is flattened to its drawn line first. A zone is its rings by the even-odd rule (holes and parts).
 */
import { outline, type Position, type Space, wrapLongitude } from "@frontier/geo";
import { type MapFeature, type MapFile, orderFeature } from "@frontier/schema";
import * as clippingModule from "polygon-clipping";
import type { MultiPolygon, Pair, Polygon, Ring } from "polygon-clipping";
import { isCurved } from "./handles.ts";

// The package's module has its functions on its default export.
const clipping = ((clippingModule as unknown as { default?: typeof clippingModule }).default ??
  clippingModule) as typeof clippingModule;

type Zone = Extract<MapFeature, { kind: "zone" }>;
type Path = Extract<MapFeature, { kind: "path" }>;

export type ZoneOp = "merge" | "cut" | "overlap";

/** The words of each tool, as the panel and the menu name them. */
export const ZONE_OP_WORDS: Record<ZoneOp, string> = {
  merge: "Merge",
  cut: "Cut away",
  overlap: "Keep the overlap",
};

/** How the longitudes of a globe are taken round: to within 180° of `centre`. None on a flat map. */
interface Frame {
  sphere: boolean;
  centre: number;
}

const unwrap = (frame: Frame, [x, y]: Position): Pair =>
  frame.sphere ? [frame.centre + wrapLongitude(x - frame.centre), y] : [x, y];
const wrapBack = (frame: Frame, [x, y]: Pair): Position =>
  frame.sphere ? [wrapLongitude(x), y] : [x, y];

/** A drawn line, without the closing point a closed outline repeats. */
function drawn(space: Space, points: Position[], curve: boolean, closed: boolean): Position[] {
  const line = outline(space, points, { curve, closed }).line;
  if (closed && line.length > 1) {
    const [a, b] = [line[0]!, line[line.length - 1]!];
    if (a[0] === b[0] && a[1] === b[1]) return line.slice(0, -1);
  }
  return line;
}

/** A zone's rings as drawn: its own, then its holes and other parts. */
function ringsOf(space: Space, z: Zone): Position[][] {
  const curve = isCurved(z);
  return [z.points, ...(z.rings ?? [])].map((r) => drawn(space, r as Position[], curve, true));
}

/** A zone as a shape to work on: its rings joined by the even-odd rule. */
function geomOf(space: Space, frame: Frame, z: Zone): MultiPolygon {
  const rings = ringsOf(space, z).map((r) => r.map((p) => unwrap(frame, p)));
  if (rings.length === 1) return [[rings[0]!]];
  const [first, ...rest] = rings.map((r): Polygon => [r]);
  return clipping.xor(first!, ...rest);
}

function ringArea(ring: Ring): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j]![0] + ring[i]![0]) * (ring[j]![1] - ring[i]![1]);
  }
  return Math.abs(a / 2);
}

const polygonArea = (p: Polygon) =>
  ringArea(p[0]!) - p.slice(1).reduce((s, h) => s + ringArea(h), 0);
const area = (m: MultiPolygon) => m.reduce((s, p) => s + polygonArea(p), 0);

/** A ring as stored: without the closing point, back on the globe's longitudes. */
const stored = (frame: Frame, ring: Ring): Position[] => {
  const open =
    ring.length > 1 &&
    ring[0]![0] === ring[ring.length - 1]![0] &&
    ring[0]![1] === ring[ring.length - 1]![1]
      ? ring.slice(0, -1)
      : ring;
  return open.map((p) => wrapBack(frame, p));
};

/** A zone with the shape of a result: its largest part's outline, and the rest as other rings. */
function withShape(z: Zone, frame: Frame, shape: MultiPolygon): Zone {
  const parts = [...shape].sort((a, b) => polygonArea(b) - polygonArea(a));
  const [main, ...others] = parts;
  const rings = [...main!.slice(1), ...others.flat()].map((r) => stored(frame, r));
  const next = { ...z, points: stored(frame, main![0]!) } as Zone & Record<string, unknown>;
  if (rings.length > 0) next.rings = rings;
  else delete next.rings;
  return orderFeature(next) as Zone;
}

/** The frame to work in: on a globe, round the first zone's first point. */
function frameFor(space: Space, zones: readonly Zone[]): Frame {
  return { sphere: space.kind === "sphere", centre: zones[0]?.points[0]?.[0] ?? 0 };
}

/** Why a zone cannot be worked on, in words, or null when it can. */
function zoneReason(space: Space, frame: Frame, z: Zone, name: string): string | null {
  name = name.charAt(0).toUpperCase() + name.slice(1);
  if (z.shapes?.some((s) => s.points)) return `${name} changes shape over time`;
  if (!frame.sphere) return null;
  const all = ringsOf(space, z)
    .flat()
    .map((p) => unwrap(frame, p));
  const lons = all.map((p) => p[0]);
  const lats = all.map((p) => p[1]);
  if (Math.max(...lons) - Math.min(...lons) > 170 || Math.max(...lats.map(Math.abs)) > 85) {
    return `${name} is too large to work on as a shape on a globe`;
  }
  return null;
}

/** The features of the picked items, in the order picked: zones and paths. */
export interface Picked {
  zones: Zone[];
  paths: Path[];
}

export function pickedShapes(features: readonly MapFeature[]): Picked {
  return {
    zones: features.filter((f): f is Zone => f.kind === "zone"),
    paths: features.filter((f): f is Path => f.kind === "path"),
  };
}

/** What a tool would make: the first zone's new shape, the zones it takes, the paths' pieces. */
export interface ZoneResult {
  /** The zone that keeps its identity, with its new shape; null when only paths change. */
  first: Zone | null;
  /** How many parts the first zone's new shape has. */
  parts: number;
  /** Zones taken away (Merge takes the rest into the first). */
  removed: string[];
  /** Each picked path clipped: the pieces left, in order along it (none: all of it went). */
  paths: { id: string; pieces: Position[][] }[];
}

/** Why a tool cannot be used on what is picked, or null when it can. */
export function zoneOpReason(
  map: MapFile,
  picked: Picked,
  op: ZoneOp,
  nameOf: (f: MapFeature) => string,
): string | null {
  const space = map.space as Space;
  if (space.kind !== "flat" && space.kind !== "sphere") return "Only flat maps and globes";
  const { zones, paths } = picked;
  if (zones.length === 0) return "Pick a zone";
  if (op === "merge" && zones.length < 2) return "Pick two or more zones";
  if (op !== "merge" && zones.length < 2 && paths.length === 0) {
    return "Pick two or more zones, or a zone and paths";
  }
  const frame = frameFor(space, zones);
  for (const z of zones) {
    const reason = zoneReason(space, frame, z, nameOf(z));
    if (reason) return reason;
  }
  for (const p of paths) {
    const name = nameOf(p);
    if (p.shapes?.some((s) => s.points)) {
      return `${name.charAt(0).toUpperCase() + name.slice(1)} changes shape over time`;
    }
  }
  return null;
}

/**
 * What a tool does to what is picked, without changing the map: for the preview, and for
 * `applyZoneOp`. A string says why it cannot be done.
 */
export function zoneOp(
  map: MapFile,
  picked: Picked,
  op: ZoneOp,
  nameOf: (f: MapFeature) => string,
): ZoneResult | string {
  const reason = zoneOpReason(map, picked, op, nameOf);
  if (reason) return reason;
  const space = map.space as Space;
  const { zones, paths } = picked;
  const frame = frameFor(space, zones);
  const geoms = zones.map((z) => geomOf(space, frame, z));
  const [firstGeom, ...rest] = geoms;
  let first: Zone | null = null;
  let parts = 0;
  let region: MultiPolygon;
  if (zones.length >= 2) {
    const shape =
      op === "merge"
        ? clipping.union(firstGeom!, ...rest)
        : op === "cut"
          ? clipping.difference(firstGeom!, ...rest)
          : clipping.intersection(firstGeom!, ...rest);
    if (shape.length === 0 || area(shape) <= 0) {
      return op === "cut" ? `Nothing would be left of ${nameOf(zones[0]!)}` : "They do not overlap";
    }
    first = withShape(zones[0]!, frame, shape);
    parts = shape.length;
    region = op === "overlap" ? shape : clipping.union(firstGeom!, ...rest);
  } else {
    region = firstGeom!;
  }
  const keepInside = op === "overlap";
  const clipped =
    op === "merge"
      ? []
      : paths.map((p) => ({
          id: p.id,
          pieces: clipLine(
            drawn(space, p.points, isCurved(p), false).map((q) => unwrap(frame, q)),
            region,
            keepInside,
          ).map((line) => line.map((q) => wrapBack(frame, q))),
        }));
  return {
    first,
    parts,
    removed: op === "merge" ? zones.slice(1).map((z) => z.id) : [],
    paths: clipped,
  };
}

/** Whether a point is inside a shape by the even-odd rule of all its rings. */
function insideShape([x, y]: Pair, shape: MultiPolygon): boolean {
  let inside = false;
  for (const polygon of shape) {
    for (const ring of polygon) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ax, ay] = ring[i]!;
        const [bx, by] = ring[j]!;
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      }
    }
  }
  return inside;
}

/** Where segment a–b crosses c–d, as a fraction along a–b, or null. */
function crossing(a: Pair, b: Pair, c: Pair, d: Pair): number | null {
  const r = [b[0] - a[0], b[1] - a[1]];
  const s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0]! * s[1]! - r[1]! * s[0]!;
  if (den === 0) return null;
  const t = ((c[0] - a[0]) * s[1]! - (c[1] - a[1]) * s[0]!) / den;
  const u = ((c[0] - a[0]) * r[1]! - (c[1] - a[1]) * r[0]!) / den;
  return t > 0 && t < 1 && u >= 0 && u <= 1 ? t : null;
}

/** A line clipped to the inside (or outside) of a shape: the runs of it that are kept. */
export function clipLine(line: Pair[], shape: MultiPolygon, inside: boolean): Pair[][] {
  const runs: Pair[][] = [];
  let run: Pair[] = [];
  const edges = shape.flatMap((polygon) =>
    polygon.flatMap((ring) => ring.map((p, i) => [p, ring[(i + 1) % ring.length]!] as const)),
  );
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const ts = [0, ...edges.flatMap(([c, d]) => crossing(a, b, c, d) ?? []), 1].sort(
      (x, y) => x - y,
    );
    for (let k = 0; k + 1 < ts.length; k++) {
      const [t0, t1] = [ts[k]!, ts[k + 1]!];
      if (t1 - t0 < 1e-12) continue;
      const at = (t: number): Pair => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const mid = at((t0 + t1) / 2);
      if (insideShape(mid, shape) === inside) {
        if (run.length === 0) run.push(at(t0));
        run.push(at(t1));
      } else if (run.length > 0) {
        runs.push(run);
        run = [];
      }
    }
  }
  if (run.length > 0) runs.push(run);
  return runs.filter((r) => r.length >= 2);
}

/** A copy's name: the zone's own name with a number after it, "Thornwood 2". */
function copyLabel(name: string, n: number): string | null {
  return name ? `${name} ${n}` : null;
}

/**
 * The map with a tool's result written in. `parts` says what becomes of a zone left in several
 * parts: one zone with parts, or a zone for each part (the others copies of the first, named
 * "… 2", "… 3"). Joins to a path's corner that is gone are dropped; `dropped` counts them.
 */
export function applyZoneOp(
  map: MapFile,
  result: ZoneResult,
  opts: {
    parts: "one" | "split";
    newId: () => string;
    nameOf: (f: MapFeature) => string;
    /** The name a copy is numbered from; "" leaves the copy unnamed. Left out: `nameOf`. */
    labelOf?: (f: MapFeature) => string;
  },
): { map: MapFile; made: string[]; dropped: number } {
  const space = map.space as Space;
  let features = map.features.filter((f) => !result.removed.includes(f.id));
  const made: string[] = [];
  if (result.first) {
    const firstZone = result.first;
    const frame = frameFor(space, [firstZone]);
    let zones: Zone[] = [firstZone];
    if (opts.parts === "split" && result.parts > 1) {
      zones = splitParts(firstZone, frame).map((z, i) =>
        i === 0
          ? z
          : (orderFeature({
              ...z,
              id: opts.newId(),
              label: copyLabel((opts.labelOf ?? opts.nameOf)(firstZone), i + 1),
              group: firstZone.group ?? null,
            }) as Zone),
      );
    }
    features = features.flatMap((f) => (f.id === firstZone.id ? zones : [f]));
    made.push(...zones.slice(1).map((z) => z.id));
  }
  // Paths: the first piece keeps the path; the rest are copies of it.
  const pieceIds = new Map<string, { id: string; points: Position[] }[]>();
  for (const { id, pieces } of result.paths) {
    const path = features.find((f) => f.id === id) as Path | undefined;
    if (!path) continue;
    pieceIds.set(
      id,
      pieces.map((points, i) => ({ id: i === 0 ? id : opts.newId(), points })),
    );
  }
  let dropped = 0;
  const same = (a: Position | undefined, b: Position | undefined) =>
    !!a && !!b && Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
  /** Where a join to a clipped path goes: the piece still holding that corner, or nowhere. */
  const rejoin = (to: string, at: Position | undefined): string | null => {
    const pieces = pieceIds.get(to);
    if (!pieces) return to;
    const hit = pieces.find((p) => p.points.some((q) => same(q, at)));
    if (!hit) dropped += 1;
    return hit?.id ?? null;
  };
  const out: MapFeature[] = [];
  for (const f of features) {
    const pieces = f.kind === "path" ? pieceIds.get(f.id) : undefined;
    if (f.kind === "path" && pieces) {
      const was = f;
      pieces.forEach((piece, i) => {
        const p = { ...was, id: piece.id, points: piece.points } as Path & Record<string, unknown>;
        delete p.curve;
        // An end keeps its join only where it is still the path's own end.
        if (!(i === 0 && same(piece.points[0], was.points[0]))) delete p.startOn;
        const last = pieces.length - 1;
        if (!(i === last && same(piece.points.at(-1), was.points.at(-1)))) delete p.endOn;
        delete p.stretches;
        out.push(orderFeature(p));
        if (i > 0) made.push(piece.id);
      });
      continue;
    }
    if (f.kind === "path" && (f.startOn || f.endOn)) {
      const next = { ...f } as Path & Record<string, unknown>;
      if (f.startOn) {
        const to = rejoin(f.startOn, f.points[0]);
        if (to) next.startOn = to;
        else delete next.startOn;
      }
      if (f.endOn) {
        const to = rejoin(f.endOn, f.points.at(-1));
        if (to) next.endOn = to;
        else delete next.endOn;
      }
      out.push(orderFeature(next));
      continue;
    }
    out.push(f);
  }
  // A path cut away entirely is gone.
  const gone = new Set(result.paths.filter((p) => p.pieces.length === 0).map((p) => p.id));
  return { map: { ...map, features: out.filter((f) => !gone.has(f.id)) }, made, dropped };
}

/** A zone of several parts as one zone per part, each with its own holes. */
function splitParts(z: Zone, frame: Frame): Zone[] {
  const rings = [z.points, ...(z.rings ?? [])].map((r) =>
    (r as Position[]).map((p) => unwrap(frame, p)),
  );
  const [first, ...rest] = rings.map((r): Polygon => [r]);
  const shape = rest.length > 0 ? clipping.xor(first!, ...rest) : [[rings[0]!]];
  return [...shape]
    .sort((a, b) => polygonArea(b) - polygonArea(a))
    .map((polygon) => withShape(z, frame, [polygon]));
}

/**
 * Split with a line: the zone cut in two along a line drawn across it. The first piece keeps the
 * zone; the second is a copy named "… 2". A string says why it cannot be done.
 */
export function splitZone(
  map: MapFile,
  zone: Zone,
  line: Position[],
  opts: {
    newId: () => string;
    nameOf: (f: MapFeature) => string;
    labelOf?: (f: MapFeature) => string;
  },
): { map: MapFile; made: string } | string {
  const space = map.space as Space;
  if (space.kind !== "flat" && space.kind !== "sphere") return "Only flat maps and globes";
  if (line.length < 2) return "Draw a line across the zone";
  const frame = frameFor(space, [zone]);
  const reason = zoneReason(space, frame, zone, opts.nameOf(zone));
  if (reason) return reason;
  const geom = geomOf(space, frame, zone);
  const cut = line.map((p) => unwrap(frame, p));
  // The line drawn must lie across the zone; only its ends are carried on to cut it through.
  if (clipLine(cut, geom, true).length === 0) return "Draw a line across the zone";
  const sides = sidesOf(geom, cut);
  if (!sides) return "Draw a line across the zone";
  const a = clipping.intersection(geom, sides[0]);
  const b = clipping.intersection(geom, sides[1]);
  if (a.length === 0 || b.length === 0 || area(a) <= 0 || area(b) <= 0) {
    return "The line must cross the zone from one side to the other";
  }
  const [big, small] = area(a) >= area(b) ? [a, b] : [b, a];
  const kept = withShape(zone, frame, big);
  const id = opts.newId();
  const copy = orderFeature({
    ...withShape(zone, frame, small),
    id,
    label: copyLabel((opts.labelOf ?? opts.nameOf)(zone), 2),
  }) as Zone;
  const at = map.features.findIndex((f) => f.id === zone.id);
  const features = [...map.features];
  features.splice(at, 1, kept, copy);
  return { map: { ...map, features }, made: id };
}

/**
 * Split with a line across several zones: each zone the line crosses is cut in two, as
 * `splitZone` does. Zones it does not cross are left alone. A string says why none was cut: the
 * one zone's own reason when there was one, else that the line must cross a zone.
 */
export function splitZones(
  map: MapFile,
  zones: Zone[],
  line: Position[],
  opts: {
    newId: () => string;
    nameOf: (f: MapFeature) => string;
    labelOf?: (f: MapFeature) => string;
  },
): { map: MapFile; cut: string[]; made: string[] } | string {
  let now = map;
  const cut: string[] = [];
  const made: string[] = [];
  let reason: string | null = null;
  for (const zone of zones) {
    const done = splitZone(now, zone, line, opts);
    if (typeof done === "string") {
      reason ??= done;
      continue;
    }
    now = done.map;
    cut.push(zone.id);
    made.push(done.made);
  }
  if (cut.length === 0) return zones.length === 1 && reason ? reason : "Draw a line across a zone";
  return { map: now, cut, made };
}

/**
 * The two sides of a line across a shape: polygons from the line out to a box around everything,
 * one going round the box each way.
 */
function sidesOf(shape: MultiPolygon, line: Pair[]): [Polygon, Polygon] | null {
  const all = [...shape.flat(2), ...line];
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-6);
  const [x0, y0, x1, y1] = [
    Math.min(...xs) - size,
    Math.min(...ys) - size,
    Math.max(...xs) + size,
    Math.max(...ys) + size,
  ];
  // The line carried on past both ends, far beyond the box.
  const far = (from: Pair, toward: Pair): Pair => {
    const d = Math.hypot(toward[0] - from[0], toward[1] - from[1]) || 1;
    const k = (size * 10) / d;
    return [toward[0] + (toward[0] - from[0]) * k, toward[1] + (toward[1] - from[1]) * k];
  };
  const long: Pair[] = [far(line[1]!, line[0]!), ...line, far(line.at(-2)!, line.at(-1)!)];
  // Where it enters and leaves the box: the box's edge as a ring, walked by a measure along it.
  const box: Pair[] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  const hits: { i: number; t: number; at: Pair; along: number }[] = [];
  for (let i = 0; i + 1 < long.length; i++) {
    for (let e = 0; e < 4; e++) {
      const c = box[e]!;
      const d = box[(e + 1) % 4]!;
      const t = crossing(long[i]!, long[i + 1]!, c, d);
      if (t === null) continue;
      const at: Pair = [
        long[i]![0] + (long[i + 1]![0] - long[i]![0]) * t,
        long[i]![1] + (long[i + 1]![1] - long[i]![1]) * t,
      ];
      const edge = Math.hypot(d[0] - c[0], d[1] - c[1]);
      hits.push({ i, t, at, along: e + Math.hypot(at[0] - c[0], at[1] - c[1]) / edge });
    }
  }
  if (hits.length < 2) return null;
  hits.sort((p, q) => p.i - q.i || p.t - q.t);
  const enter = hits[0]!;
  const leave = hits[hits.length - 1]!;
  const inner: Pair[] = [enter.at, ...long.slice(enter.i + 1, leave.i + 1), leave.at];
  /** The box's corners met going round its edge from `from` to `to`, one way or the other. */
  const round = (from: number, to: number, forward: boolean): Pair[] => {
    const span = forward ? (to - from + 4) % 4 : (from - to + 4) % 4;
    return [0, 1, 2, 3]
      .map((k) => ({ k, d: forward ? (k - from + 4) % 4 : (from - k + 4) % 4 }))
      .filter(({ d }) => d > 0 && d < span)
      .sort((p, q) => p.d - q.d)
      .map(({ k }) => box[k]!);
  };
  const one: Ring = [...inner, ...round(leave.along, enter.along, true)];
  const two: Ring = [...inner, ...round(leave.along, enter.along, false)];
  return [[one], [two]];
}
