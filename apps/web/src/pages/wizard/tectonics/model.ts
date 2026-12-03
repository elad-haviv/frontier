/**
 * The screen's side of tectonics, as plain functions so they can be tested without a browser:
 * the plates of a frame, the steps of the timeline and how they are named, and what to draw over
 * the map (boundary lines, arrows, hotspots) for a step.
 */
import type { Frame } from "../../../wizard/engine/index.ts";
import { type Feature, type Vec3, cellAt, makeGrid, plateSlots } from "../../../wizard/index.ts";
import {
  type BoundaryKind,
  BOUNDARY_KINDS,
  SNAPSHOT_STEPS,
  boundaryLines,
  classifyEdges,
  eastNorth,
  eastNorthCmYr,
  landSummary,
  motionOf,
  snapLayer,
} from "../../../wizard/stages/plates.ts";
import { outlineOfCells } from "../../../wizard/stages/civ/outline.ts";

export interface PlateInfo {
  index: number;
  name: string;
  poleLat: number;
  poleLon: number;
  rateDegMyr: number;
  speedCmYr: number;
  headingDeg: number;
  share: number;
  continental: number;
  locked: boolean;
  /** Where the plate's heart is (at the start of the history in forward mode). */
  centreLat: number;
  centreLon: number;
  position: Vec3;
  /** Which of the twelve fills the plate has on the map (see `plateSlots`). */
  slot: number;
  /** The two biggest places on the plate's land (where the places were made), biggest first. */
  under: string[];
}

/** "Plate 1, under Tovik and Hudal", or "Plate 4, ocean" when no place is on it. */
export function plateLabel(p: PlateInfo): string {
  if (p.under.length > 0) return `${p.name}, under ${p.under.join(" and ")}`;
  return `${p.name}, ${p.continental < 0.05 ? "ocean" : "bare land"}`;
}

/** The plates of a frame, in order of their number. Empty before tectonics has run. */
export function platesOfFrame(frame: Frame | null): PlateInfo[] {
  if (!frame) return [];
  // The plate map the places lie on: today's in fitted mode, the start's in forward mode.
  const map = (frame.rasters["plates.snap.plate.00"] ?? frame.rasters["plates.id"]) as
    Uint8Array | undefined;
  const grid = makeGrid(frame.n);
  const slots = map ? plateSlots(grid, (frame.rasters["plates.id"] ?? map) as Uint8Array) : [];
  const places = new Map<number, { name: string; pop: number }[]>();
  if (map) {
    for (const f of frame.features) {
      if (f.kind !== "settlement" || f.geom !== "point" || f.props["ruin"] === true) continue;
      const name = f.props["name"];
      if (typeof name !== "string" || name === "") continue;
      const at = map[cellAt(grid, f.position[0], f.position[1], f.position[2])]!;
      const pop = typeof f.props["pop"] === "number" ? (f.props["pop"] as number) : 0;
      const list = places.get(at) ?? [];
      list.push({ name, pop });
      places.set(at, list);
    }
  }
  return frame.features
    .filter((f) => f.kind === "plate" && f.geom === "point")
    .map((f): PlateInfo => {
      const p = f.props as Record<string, unknown>;
      const num = (k: string, d = 0): number => (typeof p[k] === "number" ? (p[k] as number) : d);
      return {
        index: num("index"),
        name: typeof p["name"] === "string" ? (p["name"] as string) : `Plate ${num("index") + 1}`,
        poleLat: num("poleLat"),
        poleLon: num("poleLon"),
        rateDegMyr: num("rateDegMyr"),
        speedCmYr: num("speedCmYr"),
        headingDeg: num("headingDeg"),
        share: num("share"),
        continental: num("continental"),
        locked: p["locked"] === true,
        centreLat: num("centreLat"),
        centreLon: num("centreLon"),
        position: (f as Extract<Feature, { geom: "point" }>).position,
        slot: slots[num("index")] ?? num("index"),
        under: (places.get(num("index")) ?? [])
          .sort((a, b) => b.pop - a.pop || a.name.localeCompare(b.name))
          .slice(0, 2)
          .map((x) => x.name),
      };
    })
    .sort((a, b) => a.index - b.index);
}

/** How many snapshots the timeline has (0 when the plates are inferred or not built). */
export function snapshotCount(frame: Frame | null): number {
  if (!frame) return 0;
  let n = 0;
  while (frame.rasters[snapLayer("plate", n)]) n++;
  return n;
}

/** The step the slider rests on: the present, which is the last snapshot. */
export const presentStep = (frame: Frame | null): number => Math.max(0, snapshotCount(frame) - 1);

/** "Today", "100 million years ago" or "Start, 200 million years ago". */
export function stepWords(step: number, steps: number, spanMyr: number): string {
  if (steps <= 1) return "Today";
  const ago = Math.round((spanMyr * (steps - 1 - step)) / (steps - 1));
  if (ago <= 0) return "Today";
  return step === 0 ? `Start, ${ago} million years ago` : `${ago} million years ago`;
}

export interface TectonicsDraw {
  /** `side` is 1 or -1: which side of the line (its left, looking along it, is 1) the plate that stays on top lies, for a subduction zone. */
  lines: { kind: BoundaryKind; points: Vec3[]; side: 1 | -1; plates?: [number, number] }[];
  arrows: { position: Vec3; direction: Vec3; speed: number; share: number }[];
  hotspots: Vec3[];
  tracks: Vec3[][];
  /** The edge of the plate whose row is open in the panel, as closed rings; empty when none is. */
  outline: Vec3[][];
}

/**
 * Which side of a line the plate `over` lies on: 1 when it is on the line's left (looking along
 * it), else -1. Found by looking at the plate map a little to each side of the line's points.
 */
export function sideOf(
  grid: { n: number; cellWidth: number },
  plate: ArrayLike<number>,
  points: readonly Vec3[],
  over: number,
): 1 | -1 {
  let vote = 0;
  const reach = grid.cellWidth * 1.6;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    const a = points[i - 1]!;
    const b = points[i + 1]!;
    const t: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const n: Vec3 = [
      p[1] * t[2] - p[2] * t[1],
      p[2] * t[0] - p[0] * t[2],
      p[0] * t[1] - p[1] * t[0],
    ];
    const len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-12) continue;
    for (const sign of [1, -1] as const) {
      const q: Vec3 = [
        p[0] + (sign * n[0] * reach) / len,
        p[1] + (sign * n[1] * reach) / len,
        p[2] + (sign * n[2] * reach) / len,
      ];
      const m = Math.hypot(...q);
      if (plate[cellAt(grid, q[0] / m, q[1] / m, q[2] / m)] === over) vote += sign;
    }
  }
  return vote >= 0 ? 1 : -1;
}

export const NO_TECTONICS: TectonicsDraw = {
  lines: [],
  arrows: [],
  hotspots: [],
  tracks: [],
  outline: [],
};

/** The plate map of a step of the timeline: today's at the present (or with no history), else that step's. */
function plateMapAt(frame: Frame, step: number | null): ArrayLike<number> | undefined {
  const steps = snapshotCount(frame);
  const at = step === null || steps === 0 ? steps - 1 : Math.max(0, Math.min(steps - 1, step));
  return steps === 0 || at === steps - 1
    ? frame.rasters["plates.id"]
    : frame.rasters[snapLayer("plate", at)];
}

/**
 * The number of the plate under a point of the map at a step of the timeline, for a click on the
 * map. Null before tectonics has run.
 */
export function plateAt(frame: Frame | null, step: number | null, at: Vec3): number | null {
  if (!frame) return null;
  const map = plateMapAt(frame, step);
  if (!map) return null;
  const index = map[cellAt(makeGrid(frame.n), at[0], at[1], at[2])];
  return typeof index === "number" ? index : null;
}

/**
 * A closed ring made smooth. The rings run along the edges of the grid's cells, in steps; taking
 * the middle of every side turns a run of steps into a straight line, and one round of cutting the
 * corners rounds what is left. The last point is the first again.
 */
export function smoothRing(ring: readonly Vec3[]): Vec3[] {
  const unit = (v: Vec3): Vec3 => {
    const len = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / len, v[1] / len, v[2] / len];
  };
  const mix = (a: Vec3, b: Vec3, t: number): Vec3 =>
    unit([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
  if (ring.length < 4) return [...ring, ring[0]!];
  const mids = ring.map((p, i) => mix(p, ring[(i + 1) % ring.length]!, 0.5));
  const out: Vec3[] = [];
  for (let i = 0; i < mids.length; i++) {
    const a = mids[i]!;
    const b = mids[(i + 1) % mids.length]!;
    out.push(mix(a, b, 0.25), mix(a, b, 0.75));
  }
  out.push(out[0]!);
  return out;
}

/** How far, in cell widths, a ring is drawn fully onto a boundary line (and as far again, it fades out). */
const SNAP_REACH = 0.9;
/** Rings of a plate smaller than this, in grid cells, are left out of its outline (specks of coast). */
const MIN_RING_CELLS = 10;

/**
 * A ring drawn onto the lines that run along it. The boundary lines are simplified (a few points
 * for a long stretch), so the plate's own edge, which keeps every bend of the grid, lies a little
 * apart from them. A point of the ring within `reach` of a line is moved onto the line (its
 * nearest point), and one a little farther is moved part of the way, so the ring joins the
 * stretches it does not share with a line without a jump. `reach` is an angle in radians.
 *
 * Along one line the ring goes one way only: a point that would repeat one before it, or go back
 * along the line, is dropped (so a ring that ends past the end of a line does not pile up on the
 * end, nor double back on itself). The last point is the first again.
 */
export function snapToLines(
  ring: readonly Vec3[],
  lines: readonly (readonly Vec3[])[],
  reach: number,
): Vec3[] {
  const unit = (v: Vec3): Vec3 => {
    const len = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / len, v[1] / len, v[2] / len];
  };
  // The segments, each with the middle of it and how near a point must be to the middle to be
  // worth working out (a point farther than that cannot be within two reaches of the segment).
  const segs: {
    a: Vec3;
    ab: Vec3;
    len2: number;
    mid: Vec3;
    cos: number;
    line: number;
    at: number;
  }[] = [];
  lines.forEach((line, li) => {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i]!;
      const b = line[i + 1]!;
      const half =
        Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) / 2;
      const ab: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      segs.push({
        a,
        ab,
        len2: ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2],
        mid: unit([a[0] + b[0], a[1] + b[1], a[2] + b[2]]),
        cos: Math.cos(Math.min(Math.PI, half + 2 * reach + 1e-6)),
        line: li,
        at: i,
      });
    }
  });
  const open = ring.length > 1 ? ring.slice(0, -1) : [...ring];
  const out: Vec3[] = [];
  // The run along one line that the last kept point belongs to, and which way it goes.
  let runLine = -1;
  let runAt = 0;
  let runDir = 0;
  for (const p of open) {
    let best: Vec3 | null = null;
    let bestDot = -2;
    let bestLine = -1;
    let bestAt = 0;
    for (const sg of segs) {
      if (p[0] * sg.mid[0] + p[1] * sg.mid[1] + p[2] * sg.mid[2] < sg.cos) continue;
      const t =
        sg.len2 < 1e-18
          ? 0
          : Math.max(
              0,
              Math.min(
                1,
                ((p[0] - sg.a[0]) * sg.ab[0] +
                  (p[1] - sg.a[1]) * sg.ab[1] +
                  (p[2] - sg.a[2]) * sg.ab[2]) /
                  sg.len2,
              ),
            );
      const q = unit([sg.a[0] + sg.ab[0] * t, sg.a[1] + sg.ab[1] * t, sg.a[2] + sg.ab[2] * t]);
      const d = p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
      if (d > bestDot) {
        bestDot = d;
        best = q;
        bestLine = sg.line;
        bestAt = sg.at + t;
      }
    }
    let pos = p;
    let full = false;
    if (best) {
      const away = Math.acos(Math.max(-1, Math.min(1, bestDot)));
      const w = away <= reach ? 1 : away >= 2 * reach ? 0 : 2 - away / reach;
      if (w > 0) {
        full = w === 1;
        pos = unit([
          p[0] + (best[0] - p[0]) * w,
          p[1] + (best[1] - p[1]) * w,
          p[2] + (best[2] - p[2]) * w,
        ]);
      }
    }
    if (full) {
      if (bestLine === runLine) {
        const ds = bestAt - runAt;
        if (Math.abs(ds) < 1e-6) continue;
        if (runDir === 0) runDir = ds > 0 ? 1 : -1;
        else if (ds * runDir < 0) continue;
      } else {
        runLine = bestLine;
        runDir = 0;
      }
      runAt = bestAt;
    } else runLine = -1;
    const last = out[out.length - 1];
    if (last && Math.hypot(pos[0] - last[0], pos[1] - last[1], pos[2] - last[2]) < 1e-9) continue;
    out.push(pos);
  }
  // A point where the ring turns back on itself (a spike) is dropped, until there is none.
  for (let again = true, guard = 0; again && guard < 50 && out.length > 3; guard++) {
    again = false;
    for (let i = 0; i < out.length && out.length > 3;) {
      const a = out[(i + out.length - 1) % out.length]!;
      const b = out[i]!;
      const c = out[(i + 1) % out.length]!;
      const ux = b[0] - a[0];
      const uy = b[1] - a[1];
      const uz = b[2] - a[2];
      const vx = c[0] - b[0];
      const vy = c[1] - b[1];
      const vz = c[2] - b[2];
      const lu = Math.hypot(ux, uy, uz);
      const lv = Math.hypot(vx, vy, vz);
      if (lu <= 1e-9) {
        out.splice(i, 1);
        again = true;
      } else if (lv > 1e-9 && ux * vx + uy * vy + uz * vz < -0.5 * lu * lv) {
        out.splice(i, 1);
        again = true;
      } else i++;
    }
  }
  while (out.length > 1) {
    const f = out[0]!;
    const l = out[out.length - 1]!;
    if (Math.hypot(f[0] - l[0], f[1] - l[1], f[2] - l[2]) < 1e-9) out.pop();
    else break;
  }
  if (out.length > 0) out.push(out[0]!);
  return out;
}

/** The area inside a ring, in grid cells squared (flat, about the ring's middle). */
function ringCells(ring: readonly Vec3[], cellWidth: number): number {
  const mid: Vec3 = [0, 0, 0];
  for (const p of ring) {
    mid[0] += p[0];
    mid[1] += p[1];
    mid[2] += p[2];
  }
  const len = Math.hypot(mid[0], mid[1], mid[2]) || 1;
  const n: Vec3 = [mid[0] / len, mid[1] / len, mid[2] / len];
  const pole: Vec3 = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const e1: Vec3 = [
    pole[1] * n[2] - pole[2] * n[1],
    pole[2] * n[0] - pole[0] * n[2],
    pole[0] * n[1] - pole[1] * n[0],
  ];
  const l1 = Math.hypot(...e1) || 1;
  const u: Vec3 = [e1[0] / l1, e1[1] / l1, e1[2] / l1];
  const v: Vec3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  let sum = 0;
  for (let i = 0; i + 1 < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[i + 1]!;
    const ax = a[0] * u[0] + a[1] * u[1] + a[2] * u[2];
    const ay = a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
    const bx = b[0] * u[0] + b[1] * u[1] + b[2] * u[2];
    const by = b[0] * v[0] + b[1] * v[1] + b[2] * v[2];
    sum += ax * by - bx * ay;
  }
  return Math.abs(sum / 2) / (cellWidth * cellWidth);
}

/**
 * The edge of one plate at a step of the timeline, as smooth closed rings to draw over the map.
 * Specks (rings under a few cells, such as a bit of coast of the plate with no boundary) are left
 * out, unless they are all there is. Given the boundary lines drawn at that step (`lines`, from
 * `tectonicsDraw`), the rings are drawn onto those that run along this plate, so the outline and
 * the line lie together.
 */
export function plateOutline(
  frame: Frame | null,
  step: number | null,
  index: number,
  lines: TectonicsDraw["lines"] = [],
): Vec3[][] {
  if (!frame) return [];
  const map = plateMapAt(frame, step);
  if (!map) return [];
  const grid = makeGrid(frame.n);
  const cells: number[] = [];
  for (let i = 0; i < grid.count; i++) if (map[i] === index) cells.push(i);
  if (cells.length === 0) return [];
  const along = lines.filter((l) => l.plates?.includes(index)).map((l) => l.points);
  const all = outlineOfCells(grid, cells).map(smoothRing);
  const sized = all.map((r) => ({ r, area: ringCells(r, grid.cellWidth) }));
  const big = sized.filter((x) => x.area >= MIN_RING_CELLS).map((x) => x.r);
  const rings = big.length > 0 ? big : [sized.sort((x, y) => y.area - x.area)[0]!.r];
  return along.length === 0
    ? rings
    : rings.map((r) => snapToLines(r, along, grid.cellWidth * SNAP_REACH));
}

/**
 * How far to scroll so that a plate's row, just opened, is in view: the least that shows it (its
 * top wins when it is taller than the view), or 0 when that would push any of the map out of
 * sight. The map matters only when it scrolls with the row (`map` is null when the panel scrolls
 * by itself): a click on the map must leave the map, and the outline just drawn on it, on screen.
 * All values are tops and bottoms on the screen; `view` is the part of the scroller that is seen.
 */
export function rowScroll(
  row: { top: number; bottom: number },
  view: { top: number; bottom: number },
  map: { top: number; bottom: number } | null,
): number {
  let by = 0;
  if (row.top < view.top) by = row.top - view.top;
  else if (row.bottom > view.bottom) by = Math.min(row.bottom - view.bottom, row.top - view.top);
  if (by === 0 || !map) return by;
  const top = map.top - by;
  const bottom = map.bottom - by;
  return top >= view.top - 1 && bottom <= view.bottom + 1 ? by : 0;
}

/**
 * What to draw over the map at a step of the timeline. The present reads the stage's own boundary
 * features; an earlier step works the boundaries out again from that step's plate map, with the
 * plates' motions (which do not change over the history).
 */
export function tectonicsDraw(frame: Frame | null, step: number | null): TectonicsDraw {
  if (!frame) return NO_TECTONICS;
  const plates = platesOfFrame(frame);
  if (plates.length === 0) return NO_TECTONICS;
  const grid = makeGrid(frame.n);
  const steps = snapshotCount(frame);
  const at = step === null || steps === 0 ? steps - 1 : Math.max(0, Math.min(steps - 1, step));
  const present = steps === 0 || at === steps - 1;
  const lines: TectonicsDraw["lines"] = [];
  const plateRaster = present ? frame.rasters["plates.id"] : frame.rasters[snapLayer("plate", at)];
  const crustRaster = present
    ? (frame.rasters["plates.crust"] ?? frame.rasters["crust.mask"])
    : frame.rasters[snapLayer("crust", at)];
  const motions = plates.map((p) => motionOf(p.poleLat, p.poleLon, p.rateDegMyr));
  if (present) {
    for (const f of frame.features) {
      if (f.kind !== "boundary" || f.geom !== "path") continue;
      const kind = f.props["type"] as BoundaryKind;
      if (!BOUNDARY_KINDS.includes(kind)) continue;
      const pair = f.props["plates"] as number[] | undefined;
      const down = f.props["downgoing"];
      const over =
        kind === "subduction" && pair && typeof down === "number"
          ? pair[0] === down
            ? pair[1]!
            : pair[0]!
          : -1;
      lines.push({
        kind,
        points: f.points,
        side: over >= 0 && plateRaster ? sideOf(grid, plateRaster, f.points, over) : 1,
        ...(pair && pair.length === 2 ? { plates: [pair[0]!, pair[1]!] as [number, number] } : {}),
      });
    }
  } else if (plateRaster && crustRaster) {
    const edges = classifyEdges(grid, plateRaster as Uint8Array, crustRaster as Uint8Array, {
      motions,
      rank: plates.map(() => 0),
      radiusKm: 6371,
    });
    for (const l of boundaryLines(grid, edges)) {
      const over =
        l.kind === "subduction" && l.down >= 0
          ? l.plates[0] === l.down
            ? l.plates[1]
            : l.plates[0]
          : -1;
      lines.push({
        kind: l.kind,
        points: l.points,
        side: over >= 0 ? sideOf(grid, plateRaster, l.points, over) : 1,
        plates: l.plates,
      });
    }
  }
  // One arrow per plate, from the middle of the plate in that step.
  const arrows: TectonicsDraw["arrows"] = [];
  if (plateRaster) {
    const sum = plates.map(() => [0, 0, 0] as Vec3);
    const cells = new Uint32Array(plates.length);
    for (let i = 0; i < grid.count; i++) {
      const p = plateRaster[i]!;
      if (p >= sum.length) continue;
      sum[p]![0] += grid.x[i]!;
      sum[p]![1] += grid.y[i]!;
      sum[p]![2] += grid.z[i]!;
      cells[p]!++;
    }
    plates.forEach((pl, k) => {
      const s = sum[k]!;
      const len = Math.hypot(s[0], s[1], s[2]);
      if (cells[k]! < 3 || len < 1e-9) return;
      const c: Vec3 = [s[0] / len, s[1] / len, s[2] / len];
      const v = eastNorthCmYr(c, motions[k]!);
      const speed = Math.hypot(v.e, v.n);
      if (speed < 0.05) return;
      const { east, north } = eastNorth(c);
      const direction: Vec3 = [
        (east[0] * v.e + north[0] * v.n) / speed,
        (east[1] * v.e + north[1] * v.n) / speed,
        (east[2] * v.e + north[2] * v.n) / speed,
      ];
      arrows.push({ position: c, direction, speed, share: cells[k]! / grid.count });
    });
  }
  const hotspots = frame.features
    .filter((f) => f.kind === "hotspot" && f.geom === "point")
    .map((f) => (f as Extract<Feature, { geom: "point" }>).position);
  const tracks = present
    ? frame.features.flatMap((f) =>
        f.kind === "hotspot-track" && f.geom === "path" ? [f.points] : [],
      )
    : [];
  // The open plate's outline is added by the page (see `plateOutline`), so opening a row does not
  // work the boundaries out again.
  return { lines, arrows, hotspots, tracks, outline: [] };
}

export { SNAPSHOT_STEPS };

const km = (n: number): string => `${Math.round(n).toLocaleString("en-US")} km`;

/** The length of each kind of boundary in a frame, in km. */
export function boundaryLengths(frame: Frame | null): Record<BoundaryKind, number> {
  const out: Record<BoundaryKind, number> = { subduction: 0, collision: 0, rift: 0, transform: 0 };
  for (const f of frame?.features ?? []) {
    if (f.kind !== "boundary") continue;
    const kind = f.props["type"] as BoundaryKind;
    const len = f.props["lengthKm"];
    if (BOUNDARY_KINDS.includes(kind) && typeof len === "number") out[kind] += len;
  }
  return out;
}

/** What the plates made, in a few plain lines for the panel. Empty before tectonics has run. */
export function tectonicsLines(frame: Frame | null): string[] {
  if (!frame) return [];
  const plates = platesOfFrame(frame);
  if (plates.length === 0) return [];
  const count = (kind: string): number => frame.features.filter((f) => f.kind === kind).length;
  const len = boundaryLengths(frame);
  const lines: string[] = [
    `${plates.length} plates. Where they meet: ${km(len.rift)} pull apart, ${km(len.subduction)} dive under, ${km(len.collision)} crush together, ${km(len.transform)} slide past.`,
  ];
  const hot = count("hotspot");
  if (hot > 0)
    lines.push(`${hot} hot spot${hot === 1 ? "" : "s"}, each leaving a line of islands.`);
  const ages = frame.features
    .filter((f) => f.kind === "orogen")
    .map((f) => f.props["ageMyr"])
    .filter((a): a is number => typeof a === "number");
  if (ages.length > 0) {
    lines.push(
      `${ages.length} mountain ranges, from ${Math.min(...ages)} to ${Math.max(...ages)} million years old.`,
    );
  }
  const basins = count("ancient-basin");
  if (basins > 0)
    lines.push(
      `${basins} old low basin${basins === 1 ? "" : "s"} where coal and oil may have formed.`,
    );
  return lines;
}

export interface LandChange {
  startShare: number;
  nowShare: number;
  startMasses: number;
  nowMasses: number;
  /** The line for the panel. */
  line: string;
  /** The continents broke up: land fell by more than a sixth, or the landmasses more than doubled. */
  broke: boolean;
}

/** In forward mode: the land at the start against the land today. Null in inferred mode or before a run. */
export function landChange(frame: Frame | null): LandChange | null {
  if (!frame || snapshotCount(frame) < 2) return null;
  const start = frame.rasters["crust.mask"] as Uint8Array | undefined;
  const now = frame.rasters["plates.crust"] as Uint8Array | undefined;
  if (!start || !now) return null;
  const grid = makeGrid(frame.n);
  const a = landSummary(grid, start);
  const b = landSummary(grid, now);
  const pct = (x: number): string => `${Math.round(x * 100)}%`;
  const masses = (n: number): string => `${n} landmass${n === 1 ? "" : "es"}`;
  return {
    startShare: a.share,
    nowShare: b.share,
    startMasses: a.landmasses,
    nowMasses: b.landmasses,
    line: `Land: ${pct(a.share)} of the planet at the start, ${pct(b.share)} today. Your ${masses(a.landmasses)} became ${b.landmasses}.`,
    broke: (a.share > 0 && (a.share - b.share) / a.share > 0.15) || b.landmasses > 2 * a.landmasses,
  };
}
