/**
 * Stage 6, erosion: running water wears the land down and lays what it carries somewhere lower.
 * It reads the heights (`height.v0`) and the rivers of the water stage (`water.flow`, `water.to`)
 * and writes the refined heights (`erosion.height`), and how much was taken away and laid down in
 * each place (`erosion.removed`, `erosion.deposited`, metres, so the net change is the difference).
 *
 *  - Hydraulic: stream-power incision. Along each cell's way downstream (the way the water stage
 *    already routed it) the ground is cut toward the level of the cell below, by an amount that
 *    grows with the square root of the water that passes and the slope (solved implicitly, so a
 *    long run cannot overshoot). Rivers therefore deepen the valleys they already run in.
 *  - Deposition: what was cut is carried down the same way and laid down where the ground is
 *    gentle (floodplains, lakebeds that fill up), and at river mouths, where it builds a shelf
 *    of delta just under the sea (never new land: the coast is only ever eroded).
 *  - Thermal: slopes steeper than the critical slope crumble toward their lower neighbours, which
 *    rounds off crags and leaves talus aprons.
 *
 * Not simulated: glacial erosion (U-shaped valleys) and wind (sand seas and dunes); they are on
 * the list of what the spec adds later.
 *
 * Bounded and deterministic: a fixed number of sweeps over fixed arrays, no randomness. Nothing is
 * created from nothing: every metre removed is either laid down again or carried out to sea (the
 * `lost` volume), which the tests check.
 *
 * Whoever reads heights afterward (biomes, resources, landmarks, civilisations) reads
 * `erosion.height` when this stage has results and `height.v0` when it has none: see `heightsOf`.
 */
import { type Grid } from "../core/grid.ts";
import { type StageContext, type StageDef, listStages } from "../core/pipeline.ts";
import { clamp } from "../core/util.ts";
import { plateLayer } from "./plates.ts";

const EARTH_RADIUS_M = 6.371e6;
/** One unit of `water.flow` (mm x km2 a year) in cubic metres a second. */
const FLOW_TO_M3S = 1000 / (365.25 * 86400);
/**
 * How strongly water cuts. Chosen so that a large river (10,000 m3/s) at the preview's cell size
 * closes a sixth of the gap to the cell below it over a whole run at strength 1. At 900 (the first
 * value) seed 982908 reported a deepest cut of 2,795 m at the full size; the figures are now
 * hundreds of metres, as the work of a long run of a real river is.
 */
const K_CUT = 600;
/** Slope (rise over run) at which deposition has fallen to 1/e of its gentlest-ground value. */
const SLOPE_REF = 0.004;
/** The most deposition on any cell in one sweep, metres. */
const MAX_RISE_M = 25;
/** The share of what a river brings to the sea that settles as delta shelf. */
const DELTA_SHARE = 0.5;
/** Ground steeper than this (rise over run) crumbles. */
export const CRITICAL_SLOPE = 0.012;
/**
 * The share of the excess over the critical slope moved between two neighbours each sweep. It is
 * small, and each cell may shed only `THERMAL_CAP_M` in a run: a cell of the full grid is 100 km
 * wide, so one crag next to a plain is a drop of kilometres, and without the cap crumbling
 * flattened a whole summit (a loss of 1.2 km in seed 982908).
 */
const THERMAL_RATE = 0.02;
/** The most one cell sheds by crumbling in a whole run, metres (times `slopes`). */
const THERMAL_CAP_M = 250;
/**
 * Metres a coastal land cell loses to the tides over a whole run for an Earth-like tide (0.55 m),
 * and the tide that gives it. Twice the tide, twice the wear; capped at four times Earth's.
 */
const TIDE_CUT_M = 12;
const EARTH_TIDE_M = 0.55;
/** Sweeps at the full size and at the preview, for "how long" = 1. */
export const SWEEPS_FULL = 40;
export const SWEEPS_PREVIEW = 16;

export interface ErodeInput {
  grid: Grid;
  height: Float32Array;
  seaLevelM: number;
  /** Water leaving each cell, mm x km2 a year (`water.flow`). */
  flow: Float32Array;
  /** The way each land cell drains: the cell index, or -1 (`water.to`). */
  to: Float32Array;
  radiusM: number;
  strength: number;
  years: number;
  deposition: number;
  slopes: number;
  sweeps: number;
  /** The tide range at the planet's coasts, metres (spring tide, open sea). Absent: no tidal wear. */
  tideRangeM?: number;
  /**
   * Million years since the mountain building that raised each place (0 where none), from the
   * tectonics stage when it has run. Old ranges crumble more and at gentler slopes, so they end
   * lower and rounder than young ones. Absent: every range wears alike.
   */
  orogenyAgeMyr?: ArrayLike<number> | null;
}

/** How worn a range is: 0 for young (under a few tens of millions of years) up to 1 for ancient (300+). */
export const wornness = (ageMyr: number): number => clamp((ageMyr - 20) / 280, 0, 1);

export interface ErodeResult {
  height: Float32Array;
  /** Metres taken from each cell, 0 or more. */
  removed: Float32Array;
  /** Metres laid on each cell, 0 or more. */
  deposited: Float32Array;
  /** Rock carried off the map to the deep sea, as sr x metres (multiply by R2 for km2 x m). */
  lost: number;
}

/** The distance in metres from each cell to each of its eight neighbours (0 where there is none). */
export function neighbourDistances(grid: Grid, radiusM: number): Float32Array {
  const out = new Float32Array(grid.count * 8);
  for (let i = 0; i < grid.count; i++) {
    for (let k = 0; k < 8; k++) {
      const j = grid.nbr8[i * 8 + k]!;
      if (j === i) continue;
      const d = grid.x[i]! * grid.x[j]! + grid.y[i]! * grid.y[j]! + grid.z[i]! * grid.z[j]!;
      out[i * 8 + k] = Math.acos(clamp(d, -1, 1)) * radiusM;
    }
  }
  return out;
}

/** Wears the land down along the given drainage. Pure and deterministic. */
export function erode(input: ErodeInput): ErodeResult {
  const { grid: g, seaLevelM: sea } = input;
  const n = g.count;
  const h0 = input.height;
  const hn = Float32Array.from(h0);
  const removed = new Float32Array(n);
  const deposited = new Float32Array(n);
  const land = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (h0[i]! > sea) land[i] = 1;

  // The way down: receivers, and an order that has every cell after all of those that drain to it.
  const rec = new Int32Array(n).fill(-1);
  const indeg = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    if (!land[i]) continue;
    const t = input.to[i]!;
    if (t >= 0 && t < n && t !== i) {
      rec[i] = t;
      if (land[t]) indeg[t] = indeg[t]! + 1;
    }
  }
  const up: number[] = [];
  for (let i = 0; i < n; i++) if (land[i] && indeg[i] === 0) up.push(i);
  for (let q = 0; q < up.length; q++) {
    const r = rec[up[q]!]!;
    if (r >= 0 && land[r]) {
      indeg[r] = indeg[r]! - 1;
      if (indeg[r] === 0) up.push(r);
    }
  }

  const dist = new Float32Array(n);
  const root = new Float32Array(n);
  const nd = neighbourDistances(g, input.radiusM);
  for (let i = 0; i < n; i++) {
    const r = rec[i]!;
    if (r < 0) continue;
    const d = g.x[i]! * g.x[r]! + g.y[i]! * g.y[r]! + g.z[i]! * g.z[r]!;
    dist[i] = Math.max(1, Math.acos(clamp(d, -1, 1)) * input.radiusM);
    root[i] = Math.sqrt(Math.max(0, input.flow[i]!) * FLOW_TO_M3S);
  }

  const sweeps = Math.max(0, Math.round(input.sweeps));
  const cutScale = (K_CUT * input.strength * input.years) / Math.max(1, sweeps);
  const cut = new Float32Array(n);
  const sediment = new Float64Array(n);
  const delta = new Float32Array(n);
  const shed = new Float32Array(n);
  let lost = 0;
  const addDeposit = (i: number, metres: number) => {
    hn[i] = hn[i]! + metres;
    deposited[i] = deposited[i]! + metres;
  };

  for (let sweep = 0; sweep < sweeps; sweep++) {
    // Downstream first: cut each cell toward the level of the one below it.
    cut.fill(0);
    if (input.strength > 0) {
      for (let k = up.length - 1; k >= 0; k--) {
        const i = up[k]!;
        const r = rec[i]!;
        if (r < 0) continue;
        const hr = land[r] ? hn[r]! : sea;
        const hi = hn[i]!;
        if (hi <= hr) continue;
        const f = (cutScale * root[i]!) / dist[i]!;
        const next = (hi + f * hr) / (1 + f);
        cut[i] = hi - next;
        hn[i] = next;
      }
    }
    // Upstream first: carry what was cut down the river, laying it down where the ground is gentle.
    sediment.fill(0);
    for (let k = 0; k < up.length; k++) {
      const i = up[k]!;
      const area = g.area[i]!;
      const volume = sediment[i]! + cut[i]! * area;
      removed[i] = removed[i]! + cut[i]!;
      const r = rec[i]!;
      if (r < 0) {
        lost += volume;
        continue;
      }
      if (volume <= 0) continue;
      const hr = land[r] ? hn[r]! : sea;
      const s = (hn[i]! - hr) / dist[i]!;
      let share: number;
      let cap: number;
      if (s <= 0) {
        // A hollow or a flat: it fills up to the level of the cell below.
        share = 1;
        cap = hr - hn[i]! + 2;
      } else {
        share = Math.min(0.9, input.deposition * Math.exp(-s / SLOPE_REF));
        cap = MAX_RISE_M;
      }
      const lay = Math.min((volume * share) / area, Math.max(0, cap));
      if (lay > 0) addDeposit(i, lay);
      let out = volume - lay * area;
      if (land[r]) sediment[r] = sediment[r]! + out;
      else {
        // A river mouth: part of the load settles as a delta shelf under the water, never above it.
        const room = Math.max(0, sea - 1 - hn[r]!);
        const put = Math.min(
          (out * DELTA_SHARE * Math.min(1, input.deposition)) / g.area[r]!,
          room,
        );
        if (put > 0) {
          addDeposit(r, put);
          out -= put * g.area[r]!;
        }
        lost += out;
      }
    }
    // Slopes that are too steep crumble toward their lower neighbours.
    if (input.slopes > 0) {
      const baseRate = Math.min(THERMAL_RATE * input.slopes, 0.1);
      const baseCap = THERMAL_CAP_M * input.slopes;
      const ages = input.orogenyAgeMyr ?? null;
      delta.fill(0);
      for (let i = 0; i < n; i++) {
        // An old range (from the tectonics stage) sheds more, from gentler slopes: lower and rounder.
        const worn = ages ? wornness(ages[i]!) : 0;
        const cap = baseCap * (1 + 3 * worn);
        const rate = Math.min(baseRate * (1 + 2 * worn), 0.2);
        const critical = CRITICAL_SLOPE * (1 - 0.5 * worn);
        if (!land[i] || shed[i]! >= cap) continue;
        for (let k = 0; k < 8; k++) {
          const j = g.nbr8[i * 8 + k]!;
          if (j === i || !land[j]) continue;
          const d = nd[i * 8 + k]!;
          const s = (hn[i]! - hn[j]!) / d;
          if (s <= critical) continue;
          const m = rate * (s - critical) * d;
          delta[i] = delta[i]! - m;
          delta[j] = delta[j]! + (m * g.area[i]!) / g.area[j]!;
        }
      }
      for (let i = 0; i < n; i++) {
        const d = delta[i]!;
        if (d === 0) continue;
        hn[i] = hn[i]! + d;
        if (d < 0) {
          removed[i] = removed[i]! - d;
          shed[i] = shed[i]! - d;
        } else deposited[i] = deposited[i]! + d;
      }
    }
  }
  // The tides wear the coast: land cells next to the sea lose a little, and it all goes to sea.
  const tide = input.tideRangeM ?? 0;
  if (tide > 0 && sweeps > 0) {
    const cutM = TIDE_CUT_M * Math.min(4, tide / EARTH_TIDE_M) * input.strength;
    for (let i = 0; i < n; i++) {
      if (!land[i]) continue;
      let coast = false;
      for (let k = 0; k < 8 && !coast; k++) {
        const j = g.nbr8[i * 8 + k]!;
        if (j !== i && !land[j]) coast = true;
      }
      if (!coast) continue;
      const take = Math.min(cutM, Math.max(0, hn[i]! - sea - 1));
      if (take <= 0) continue;
      hn[i] = hn[i]! - take;
      removed[i] = removed[i]! + take;
      lost += take * g.area[i]!;
    }
  }
  return { height: hn, removed, deposited, lost };
}

/** Sweeps for a grid size: fewer at the preview, scaled by how long the author asked for. */
export function sweepsFor(n: number, years: number): number {
  return Math.max(1, Math.round((n >= 64 ? SWEEPS_FULL : SWEEPS_PREVIEW) * years));
}

/**
 * The heights later stages read: the eroded ones when the erosion stage has results (and the
 * stage declared it as an optional dependency), otherwise the first heights.
 */
export function heightsOf(ctx: StageContext): Float32Array {
  return (
    ctx.has("erosion") ? ctx.raster("erosion.height") : ctx.raster("height.v0")
  ) as Float32Array;
}

const stub = listStages().find((d) => d.id === "erosion");

export const erosionStage: StageDef = {
  id: "erosion",
  number: stub?.number ?? 6,
  title: stub?.title ?? "Erosion",
  mvp: stub?.mvp ?? false,
  built: true,
  deps: ["height", "water"],
  // The age of the ranges, when tectonics has been run.
  optionalDeps: ["plates"],
  inputsOf: (i) => ({
    settings: i.stages.erosion,
    seaLevelM: i.planet.seaLevelM,
    radiusEarth: i.planet.radiusEarth,
    // Only when the solar system has made tides: before that nothing changes.
    ...(i.planet.tideRangeM !== undefined ? { tideRangeM: i.planet.tideRangeM } : {}),
  }),
  run: (ctx) => {
    ctx.progress(0, "Reading heights and rivers");
    const s = ctx.inputs.stages.erosion;
    const r = erode({
      grid: ctx.grid,
      height: ctx.raster("height.v0") as Float32Array,
      seaLevelM: ctx.inputs.planet.seaLevelM,
      flow: ctx.raster("water.flow") as Float32Array,
      to: ctx.raster("water.to") as Float32Array,
      radiusM: EARTH_RADIUS_M * ctx.inputs.planet.radiusEarth,
      strength: s.strength,
      years: s.years,
      deposition: s.deposition,
      slopes: s.slopes,
      sweeps: sweepsFor(ctx.n, s.years),
      orogenyAgeMyr: plateLayer(ctx, "plates.orogenyAge"),
      ...(ctx.inputs.planet.tideRangeM !== undefined
        ? { tideRangeM: ctx.inputs.planet.tideRangeM }
        : {}),
    });
    ctx.progress(1);
    return {
      rasters: {
        "erosion.height": r.height,
        "erosion.removed": r.removed,
        "erosion.deposited": r.deposited,
      },
      features: [],
    };
  },
};
