/**
 * Stage 2, "Tectonic plates": optional. The planet is split into plates, each turning about an
 * Euler pole; where they meet there are collisions, subduction zones, rifts and sliding faults,
 * and plumes under them leave chains of volcanic islands. A world that never turns this stage on
 * is built exactly as before: every later stage reads it only when it has been run.
 *
 * Two modes:
 *   forward   the crust of stage 1 is where the history starts, and the plates carry it for a span
 *             of millions of years. Snapshots every tenth of the span make the timeline; the last
 *             one is the frozen present, which the heights are built from.
 *   inferred  the crust is today's and does not move. The plates and boundaries are made up to
 *             fit it (labelled "inferred" on the screen), with the same records.
 *
 * Outputs (present unless a snapshot): plates.id (plate of each cell), plates.crust (the crust the
 * heights are built from), plates.start (the plate map the author can draw on), plates.vE /
 * plates.vN / plates.speed (cm a year), plates.boundary (kind of boundary), plates.uplift,
 * plates.orogenyAge, plates.trench, plates.ridge, plates.activity, plates.basin, plates.hot, and
 * for the timeline plates.snap.{plate,crust,edge}.NN. Features: plate (one point each), boundary
 * (classified paths), hotspot and hotspot-track, subduction-zone and rift-zone records,
 * ancient-basin, orogen (with its age).
 */
import { type Grid, type Raster, cellAt } from "../core/grid.ts";
import { applyEdits, editsOf, featureId } from "../core/edits.ts";
import { listStages, type StageContext, type StageDef } from "../core/pipeline.ts";
import { type Vec3, clamp, makeRng, vecToLatLon } from "../core/util.ts";
import {
  type Feature,
  type PlatesSettings,
  type StageOutputs,
  type WorldInputs,
  platesOf,
} from "../core/worldState.ts";
import {
  BOUNDARY,
  type Dynamics,
  type Edge,
  boundaryFeatures,
  boundaryLines,
  boundaryRaster,
  classifyEdges,
} from "./tectonics/classify.ts";
import { type PlateSet, generatePlates } from "./tectonics/generate.ts";
import { type Overlap, Timeline, overlapFront } from "./tectonics/history.ts";
import { TRACK_MAX_MYR, hash01, placeHotspots, trackOf } from "./tectonics/hotspots.ts";
import { eastNorthCmYr, headingAt, motionDegrees, speedCmYr } from "./tectonics/motion.ts";
import { ANCIENT_MYR, presentFields, regionsOf } from "./tectonics/present.ts";
import { spreadMax } from "./tectonics/spread.ts";

export * from "./tectonics/classify.ts";
export { ageFactor, ANCIENT_MYR } from "./tectonics/present.ts";
export {
  continents,
  generatePlates,
  landSummary,
  type Plate,
  type PlateSet,
} from "./tectonics/generate.ts";
export { Timeline, overlapFront } from "./tectonics/history.ts";
export * from "./tectonics/motion.ts";

const EARTH_RADIUS_KM = 6371;
/** How wide (radians, about 320 km) the strip along the front of an overlap is that counts as crushed. */
const FRONT_RAD = 0.05;
/** The timeline is this many steps long (so this many plus one snapshots). */
export const SNAPSHOT_STEPS = 10;
export const snapLayer = (what: "plate" | "crust" | "edge", k: number): string =>
  `plates.snap.${what}.${String(k).padStart(2, "0")}`;

/** Whether tectonics is on and has been built: the later stages read the plates only then. */
export function tectonicsActive(ctx: StageContext): boolean {
  return platesOf(ctx.inputs).enabled && ctx.has("plates") && hasRaster(ctx, "plates.id");
}

function hasRaster(ctx: StageContext, layer: string): boolean {
  try {
    ctx.raster(layer);
    return true;
  } catch {
    return false;
  }
}

/** A layer of the plates stage, or null. */
export function plateLayer(ctx: StageContext, layer: string): Raster | null {
  if (!tectonicsActive(ctx)) return null;
  try {
    return ctx.raster(layer);
  } catch {
    return null;
  }
}

/** The records of the plates stage, or none. */
export function plateFeatures(ctx: StageContext): Feature[] {
  return tectonicsActive(ctx) ? ctx.upstream("plates").features : [];
}

const vec = (g: Grid, i: number): Vec3 => [g.x[i]!, g.y[i]!, g.z[i]!];

/** The settings a stage's hash reads: with tectonics off, nothing but the switch. */
export function platesSlice(i: WorldInputs): unknown {
  const s = platesOf(i);
  if (!s.enabled) return { enabled: false };
  return {
    ...s,
    radius: i.planet.radiusEarth,
    paint: editsOf(i, "plates").ops,
  };
}

interface Built {
  set: PlateSet;
  present: { plate: Uint8Array; crust: Uint8Array };
  frames: { plate: Uint8Array; crust: Uint8Array; myr: number }[];
  hist: { src: Int32Array; time: Float32Array; strength: Float32Array } | undefined;
  timeline: Timeline | null;
  start: Uint8Array;
}

/** The plates and (forward mode) their history. Pure; used by the stage and by tests. */
export function buildTectonics(
  grid: Grid,
  inputs: WorldInputs,
  crust0: Uint8Array,
  onProgress: (f: number, label: string) => void = () => {},
  cancel: () => void = () => {},
): Built {
  const s = platesOf(inputs);
  const radiusKm = EARTH_RADIUS_KM * inputs.planet.radiusEarth;
  onProgress(0.05, "plates");
  const generated = generatePlates(grid, {
    settings: s,
    seed: inputs.seed,
    crust: crust0,
    radiusKm,
  });
  // Plates the author drew: brush strokes on the plate map, painted with the plate's number.
  const ops = editsOf(inputs, "plates").ops;
  let start = generated.start;
  if (ops.length > 0) {
    const painted = applyEdits(
      "plates",
      { rasters: { "plates.start": start }, features: [] },
      ops,
      grid,
    );
    const r = painted.rasters["plates.start"] as Uint8Array;
    start = new Uint8Array(r.length);
    for (let i = 0; i < r.length; i++) start[i] = Math.min(s.count - 1, r[i]!);
  }
  const set: PlateSet = { plates: generated.plates, start };
  cancel();
  if (s.mode === "inferred") {
    return {
      set,
      present: { plate: start, crust: crust0 },
      frames: [{ plate: start, crust: crust0, myr: 0 }],
      hist: undefined,
      timeline: null,
      start,
    };
  }
  const timeline = new Timeline(grid, set, crust0);
  const n = grid.count;
  const time = new Float32Array(n).fill(-1);
  const strength = new Float32Array(n);
  const frames: Built["frames"] = [];
  let last = timeline.frameAt(0);
  frames.push({ plate: last.plate, crust: last.crust, myr: 0 });
  for (let k = 1; k <= SNAPSHOT_STEPS; k++) {
    onProgress(0.1 + (0.5 * k) / SNAPSHOT_STEPS, "moving the plates");
    cancel();
    const myr = (s.spanMyr * k) / SNAPSHOT_STEPS;
    const overlaps: Overlap[] = [];
    last = timeline.frameAt(myr, (o) => overlaps.push(o));
    // Where one plate rides over another the crust is crushed: but only the strip along the front
    // of the overlap is mountain-building at this moment (the rest is the plate simply lying on
    // the other, as a continent that has crossed an ocean plate does), so only that strip is marked.
    const band = overlapFront(grid, overlaps, Math.max(1, Math.round(FRONT_RAD / grid.cellWidth)));
    for (const o of overlaps) {
      if (!band.has(o.cell)) continue;
      const wc = crust0[o.winnerSrc]! === 1;
      const lc = crust0[o.loserSrc]! === 1;
      const mark = (src: number, v: number) => {
        strength[src] = Math.min(3, strength[src]! + v);
        time[src] = myr;
      };
      // Only continent meeting continent raises ranges along the way; an ocean plate going under a
      // continent makes its arc at the boundary (the present's), and leaves nothing behind it.
      if (wc && lc) {
        mark(o.winnerSrc, 1);
        mark(o.loserSrc, 1);
      }
    }
    frames.push({ plate: last.plate, crust: last.crust, myr });
  }
  return {
    set,
    present: { plate: last.plate, crust: last.crust },
    frames,
    hist: { src: last.src, time, strength },
    timeline,
    start,
  };
}

function plateStats(grid: Grid, built: Built, dyn: Dynamics) {
  const { set, present } = built;
  const n = set.plates.length;
  const sum = Array.from({ length: n }, () => [0, 0, 0]);
  const area = new Float64Array(n);
  const cont = new Float64Array(n);
  for (let i = 0; i < grid.count; i++) {
    const p = present.plate[i]!;
    const a = grid.area[i]!;
    sum[p]![0]! += grid.x[i]! * a;
    sum[p]![1]! += grid.y[i]! * a;
    sum[p]![2]! += grid.z[i]! * a;
    area[p]! += a;
    if (present.crust[i]) cont[p]! += a;
  }
  return set.plates.map((pl, p) => {
    const len = Math.hypot(sum[p]![0]!, sum[p]![1]!, sum[p]![2]!);
    const centre: Vec3 =
      len > 1e-9 ? [sum[p]![0]! / len, sum[p]![1]! / len, sum[p]![2]! / len] : pl.centre;
    return {
      plate: pl,
      centre,
      share: area[p]! / (4 * Math.PI),
      continental: area[p]! > 0 ? cont[p]! / area[p]! : 0,
      dyn,
    };
  });
}

export const platesStage: StageDef = {
  ...listStages().find((d) => d.id === "plates")!,
  id: "plates",
  number: 2,
  title: "Tectonic plates",
  deps: ["crust"],
  built: true,
  mvp: false,
  skipWhen: (i) => !platesOf(i).enabled,
  inputsOf: platesSlice,
  run(ctx): StageOutputs {
    const { grid, inputs } = ctx;
    const s = platesOf(inputs);
    if (!s.enabled) return { rasters: {}, features: [] };
    const crust0 = ctx.raster("crust.mask") as Uint8Array;
    const radiusKm = EARTH_RADIUS_KM * inputs.planet.radiusEarth;
    const built = buildTectonics(
      grid,
      inputs,
      crust0,
      (f, label) => ctx.progress(f, label),
      () => ctx.throwIfCancelled(),
    );
    const { set, present } = built;
    const dyn: Dynamics = {
      motions: set.plates.map((p) => p.motion),
      rank: set.plates.map((p) => p.rank),
      radiusKm,
    };
    ctx.progress(0.65, "boundaries");
    const edges = classifyEdges(grid, present.plate, present.crust, dyn);
    const fields = presentFields({
      grid,
      seed: inputs.seed,
      plate: present.plate,
      crust: present.crust,
      edges,
      spanMyr: s.mode === "forward" ? s.spanMyr : 0,
      history: built.hist,
    });
    ctx.throwIfCancelled();

    const n = grid.count;
    const vE = new Float32Array(n);
    const vN = new Float32Array(n);
    const speed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const m = dyn.motions[present.plate[i]!]!;
      const v = eastNorthCmYr(vec(grid, i), m, radiusKm);
      vE[i] = v.e;
      vN[i] = v.n;
      speed[i] = Math.hypot(v.e, v.n);
    }

    // Hotspots and the chains they make.
    ctx.progress(0.8, "hotspots");
    const hotRng = makeRng(inputs.seed, "hotspots", s.reroll);
    const spots = placeHotspots(grid, set, present.crust, hotRng, s.hotspots);
    const hot = new Float32Array(n);
    const features: Feature[] = [];
    const plateAt = (pt: Vec3, ago: number): number =>
      built.timeline
        ? built.timeline.plateAtPoint(pt, Math.max(0, s.spanMyr - ago))
        : set.start[cellAt(grid, pt[0], pt[1], pt[2])]!;
    for (const h of spots) {
      const track = trackOf(h, set, plateAt, 36, TRACK_MAX_MYR);
      if (track.length === 0) continue;
      spreadMax(
        grid,
        hot,
        track.map((t) => ({
          cell: cellAt(grid, t.position[0], t.position[1], t.position[2]),
          value: t.standing,
        })),
        grid.cellWidth * 1.6 + 0.02,
      );
      const head = track[0]!;
      features.push({
        id: featureId(inputs.seed, "hotspot", head.position),
        kind: "hotspot",
        stage: "plates",
        geom: "point",
        position: head.position,
        props: {
          strength: Math.round(h.strength * 100) / 100,
          plate: head.plate,
          trackAgeMyr: TRACK_MAX_MYR,
        },
      });
      if (track.length >= 3) {
        features.push({
          id: featureId(
            inputs.seed,
            "hotspot-track",
            track[Math.floor(track.length / 2)]!.position,
          ),
          kind: "hotspot-track",
          stage: "plates",
          geom: "path",
          points: track.map((t) => t.position),
          props: { agesMyr: track.map((t) => t.ageMyr), plate: head.plate },
        });
      }
    }
    ctx.throwIfCancelled();

    // Boundary lines and the records made from them.
    ctx.progress(0.9, "records");
    const lines = boundaryLines(grid, edges);
    features.push(...boundaryFeatures(lines, inputs.seed, radiusKm));
    // Records: the longest zones of each kind (short stretches are part of a longer one).
    const lengthOf = (l: (typeof lines)[number]): number =>
      Number(boundaryFeatures([l], inputs.seed, radiusKm)[0]!.props["lengthKm"]);
    const records = ["subduction", "rift"].flatMap((k) =>
      lines
        .filter((l) => l.kind === k && lengthOf(l) >= 1200)
        .sort((a, b) => lengthOf(b) - lengthOf(a))
        .slice(0, 10),
    );
    for (const l of records) {
      const mid = l.points[Math.floor(l.points.length / 2)]!;
      const since = Math.round(20 + 130 * hash01(mid, inputs.seed + 31));
      const length = boundaryFeatures([l], inputs.seed, radiusKm)[0]!.props["lengthKm"];
      features.push({
        id: featureId(inputs.seed, l.kind === "subduction" ? "subduction-zone" : "rift-zone", mid),
        kind: l.kind === "subduction" ? "subduction-zone" : "rift-zone",
        stage: "plates",
        geom: "point",
        position: mid,
        props: {
          lengthKm: length,
          rateCmYr: Math.round(Math.abs(l.closing) * 10) / 10,
          sinceMyr: since,
          ...(l.kind === "subduction"
            ? { downgoing: l.down, overriding: l.plates[0] === l.down ? l.plates[1] : l.plates[0] }
            : {}),
        },
      });
    }
    // Ranges, with the age of the mountain building that raised each.
    const radiusKm2 = radiusKm * radiusKm;
    for (const r of regionsOf(
      grid,
      (i) => fields.uplift[i]! >= 0.12,
      (i) => fields.uplift[i]!,
    ).slice(0, 12)) {
      if (r.cells.length < 2) continue;
      let ageSum = 0;
      let w = 0;
      for (const c of r.cells) {
        ageSum += fields.orogenyAge[c]! * fields.uplift[c]!;
        w += fields.uplift[c]!;
      }
      const age = w > 0 ? Math.round(ageSum / w) : 0;
      features.push({
        id: featureId(inputs.seed, "orogen", r.centre),
        kind: "orogen",
        stage: "plates",
        geom: "point",
        position: r.centre,
        props: {
          ageMyr: age,
          areaKm2: Math.round(r.area * radiusKm2),
          origin:
            age >= ANCIENT_MYR
              ? "ancient"
              : edges.some((e) => e.kind === "collision" && dist(grid, e.a, r.centreCell) < 0.4)
                ? "collision"
                : "arc",
        },
      });
    }
    // Basins that sank and filled: where coal and oil may lie.
    const BASIN_WORDS = ["foreland", "rift", "interior"] as const;
    for (const r of regionsOf(
      grid,
      (i) => fields.basin[i]! >= 0.35,
      (i) => fields.basin[i]!,
    ).slice(0, 10)) {
      if (r.cells.length < 2) continue;
      const kind = fields.basinKind[r.centreCell]!;
      const age = Math.round(
        (kind === 3 ? 250 : kind === 2 ? 100 : 40) + 200 * hash01(r.centre, inputs.seed + 53),
      );
      features.push({
        id: featureId(inputs.seed, "ancient-basin", r.centre),
        kind: "ancient-basin",
        stage: "plates",
        geom: "point",
        position: r.centre,
        props: {
          ageMyr: age,
          areaKm2: Math.round(r.area * radiusKm2),
          origin: BASIN_WORDS[Math.max(0, kind - 1)],
        },
      });
    }
    // One point per plate, with its motion.
    for (const st of plateStats(grid, built, dyn)) {
      const m = st.plate.motion;
      const d = motionDegrees(m);
      const h = headingAt(st.plate.centre, m, radiusKm);
      const centreLL = vecToLatLon(st.plate.centre);
      features.push({
        id: `plate-${st.plate.index}`,
        kind: "plate",
        stage: "plates",
        geom: "point",
        position: st.centre,
        props: {
          index: st.plate.index,
          name: st.plate.name,
          poleLat: Math.round(d.poleLat * 10) / 10,
          poleLon: Math.round(d.poleLon * 10) / 10,
          rateDegMyr: Math.round(d.rateDegMyr * 1000) / 1000,
          centreLat: Math.round(centreLL.lat * (180 / Math.PI) * 10) / 10,
          centreLon: Math.round(centreLL.lon * (180 / Math.PI) * 10) / 10,
          speedCmYr: Math.round(speedCmYr(st.plate.centre, m, radiusKm) * 10) / 10,
          headingDeg: Math.round(h.azimuthDeg),
          share: Math.round(st.share * 1000) / 1000,
          continental: Math.round(st.continental * 100) / 100,
          locked: st.plate.locked,
        },
      });
    }

    const rasters: Record<string, Raster> = {
      "plates.id": present.plate,
      "plates.crust": present.crust,
      "plates.start": built.start,
      "plates.vE": vE,
      "plates.vN": vN,
      "plates.speed": speed,
      "plates.boundary": boundaryRaster(grid, edges),
      "plates.uplift": fields.uplift,
      "plates.orogenyAge": fields.orogenyAge,
      "plates.trench": fields.trench,
      "plates.ridge": fields.ridge,
      "plates.activity": fields.activity,
      "plates.basin": fields.basin,
      "plates.hot": hot,
    };
    if (s.mode === "forward") {
      built.frames.forEach((f, k) => {
        rasters[snapLayer("plate", k)] = f.plate;
        rasters[snapLayer("crust", k)] = f.crust;
        const e =
          k === built.frames.length - 1 ? edges : classifyEdges(grid, f.plate, f.crust, dyn);
        rasters[snapLayer("edge", k)] = boundaryRaster(grid, e);
      });
    }
    ctx.progress(1);
    return { rasters, features };
  },
};

const dist = (g: Grid, a: number, b: number): number =>
  Math.acos(clamp(g.x[a]! * g.x[b]! + g.y[a]! * g.y[b]! + g.z[a]! * g.z[b]!, -1, 1));

export type { Edge, PlatesSettings };
export { BOUNDARY };
