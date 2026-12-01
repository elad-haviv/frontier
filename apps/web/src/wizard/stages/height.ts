/**
 * Stage 3, "Heights": the first full height map, `height.v0`, in metres relative to the datum.
 *
 * Built from the crust (stage 1) the way a real planet is. Continental crust is light and floats,
 * so it starts as lowland; oceanic crust is heavy and sits low. Between them the margin steps down
 * through a shelf and a slope. With plates deferred, mountain ranges come from ridged noise inside
 * broad belts (so ranges form belts, not speckle), and are rougher the higher they are. Gravity
 * limits how tall a mountain can get, unless myth mode lifts the limit.
 *
 * Land is wherever `height.v0 > planet.seaLevelM`. This stage deliberately never reads the sea
 * level: moving it floods shelves, exposes land bridges and makes inland seas with no rerun here.
 * The crust edge sits near 0 m, so at the default sea level the coast roughly follows the crust.
 */
import {
  type Feature,
  type Grid,
  type Raster,
  type StageContext,
  type StageDef,
  type StageOutputs,
  type Vec3,
  clamp,
  distance,
  evalStack,
  featureId,
  layer,
  maxMountainM,
  smoothstep,
} from "../core/index.ts";
import { areaQuantileWhere } from "./crust.ts";
import { plateLayer } from "./plates.ts";

// ---- Helpers other code will want ----------------------------------------------------------------------

/** 1 where the ground is above the sea level (strictly), 0 elsewhere. */
export function landMask(heights: Raster, seaLevelM: number): Uint8Array {
  const out = new Uint8Array(heights.length);
  for (let i = 0; i < heights.length; i++) out[i] = heights[i]! > seaLevelM ? 1 : 0;
  return out;
}

/** The area-weighted median of `values` over the cells where `pick` is true (NaN if none). */
function weightedMedian(grid: Grid, values: Float32Array, pick: Uint8Array): number {
  const cells: number[] = [];
  let total = 0;
  for (let i = 0; i < grid.count; i++) {
    if (pick[i]) {
      cells.push(i);
      total += grid.area[i]!;
    }
  }
  if (cells.length === 0) return Number.NaN;
  cells.sort((a, b) => values[a]! - values[b]!);
  let got = 0;
  for (const i of cells) {
    got += grid.area[i]!;
    if (got >= total / 2) return values[i]!;
  }
  return values[cells[cells.length - 1]!]!;
}

export interface Hypsometry {
  /** Share of the sphere's area above sea level, 0..1. */
  landShare: number;
  /** Median elevation above sea level of land cells, metres (area weighted). */
  medianLandM: number;
  /** Highest point above sea level, metres. */
  peakM: number;
  /** Median elevation above sea level of land cells that touch the sea, metres. */
  medianCoastM: number;
}

/** The numbers that say whether a height map looks like a world: land share, typical and top heights. */
export function hypsometry(grid: Grid, heights: Raster, seaLevelM: number): Hypsometry {
  const up = new Float32Array(grid.count);
  const land = new Uint8Array(grid.count);
  const coast = new Uint8Array(grid.count);
  let landArea = 0;
  let peak = -Infinity;
  for (let i = 0; i < grid.count; i++) {
    up[i] = heights[i]! - seaLevelM;
    if (up[i]! > 0) {
      land[i] = 1;
      landArea += grid.area[i]!;
      if (up[i]! > peak) peak = up[i]!;
    }
  }
  for (let i = 0; i < grid.count; i++) {
    if (!land[i]) continue;
    for (let k = 0; k < 8; k++) {
      const j = grid.nbr8[i * 8 + k]!;
      if (j !== i && !land[j]) {
        coast[i] = 1;
        break;
      }
    }
  }
  return {
    landShare: landArea / (4 * Math.PI),
    medianLandM: weightedMedian(grid, up, land),
    peakM: land.some((v) => v) ? peak : Number.NaN,
    medianCoastM: weightedMedian(grid, up, coast),
  };
}

// ---- Distance from the crust edge ----------------------------------------------------------------------

/**
 * Signed great-circle distance (radians) from each cell to the crust edge: positive on continental
 * crust, negative on oceanic. The edge runs midway between a cell and its differing neighbour, so a
 * coastal cell is half a cell step from it, at any resolution.
 */
function edgeDistance(grid: Grid, mask: Uint8Array): Float32Array {
  const n = grid.count;
  const dist = new Float64Array(n).fill(Infinity);
  // Chord length between neighbours: within a hair of the arc, and cheaper than an arccosine.
  const step = (i: number, j: number) =>
    Math.hypot(grid.x[i]! - grid.x[j]!, grid.y[i]! - grid.y[j]!, grid.z[i]! - grid.z[j]!);
  // A binary min-heap of (distance, cell) with lazy deletion.
  const hk: number[] = [];
  const hv: number[] = [];
  const push = (k: number, v: number) => {
    let i = hk.length;
    hk.push(k);
    hv.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hk[p]! <= k) break;
      hk[i] = hk[p]!;
      hv[i] = hv[p]!;
      i = p;
    }
    hk[i] = k;
    hv[i] = v;
  };
  const pop = (): void => {
    const k = hk.pop()!;
    const v = hv.pop()!;
    const size = hk.length;
    if (size === 0) return;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= size) break;
      if (c + 1 < size && hk[c + 1]! < hk[c]!) c++;
      if (hk[c]! >= k) break;
      hk[i] = hk[c]!;
      hv[i] = hv[c]!;
      i = c;
    }
    hk[i] = k;
    hv[i] = v;
  };
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 8; k++) {
      const j = grid.nbr8[i * 8 + k]!;
      if (j !== i && mask[j] !== mask[i]) {
        const d = 0.5 * step(i, j);
        if (d < dist[i]!) dist[i] = d;
      }
    }
    if (dist[i]! < Infinity) push(dist[i]!, i);
  }
  while (hk.length > 0) {
    const d = hk[0]!;
    const i = hv[0]!;
    pop();
    if (d > dist[i]!) continue;
    for (let k = 0; k < 8; k++) {
      const j = grid.nbr8[i * 8 + k]!;
      if (j === i) continue;
      const nd = d + step(i, j);
      if (nd < dist[j]!) {
        dist[j] = nd;
        push(nd, j);
      }
    }
  }
  const out = new Float32Array(n);
  const allSame = !Number.isFinite(dist[0]!); // no edge anywhere: all land or all sea
  for (let i = 0; i < n; i++) {
    const d = allSame ? 3 : dist[i]!;
    out[i] = mask[i] ? d : -d;
  }
  return out;
}

// ---- The model ------------------------------------------------------------------------------------------

/** Mountains are never taller than this share of what gravity allows at mountainScale 1. */
const FULL_RELIEF = 0.9;
/** With plates: the share of full relief a range at full uplift reaches, and the height it cannot pass (the top of the height key is 5,500 m). */
const TECT_RELIEF = 0.9;
const TECT_PEAK_M = 5400;
/** Land stays at least this high and open sea at least this low, so the shore stays on the crust edge. */
const LAND_FLOOR_M = 5;
const OCEAN_CEIL_M = -5;
const ABYSS_M = -4000;

/** One smooth noise field, 0..1, from a single perlin layer. */
function noise(grid: Grid, seed: number, scale: number, octaves: number, warp = 0): Float32Array {
  return evalStack([layer({ kind: "perlin", scale, octaves, warp })], seed, grid);
}

/**
 * Turns a smooth 0..1 field into ridge lines: 1 along the contour where it crosses 0.5, falling
 * to 0 either side. Built from smooth noise rather than the "ridged" kind because that kind
 * flattens its peaks to a plateau of equal values, which makes a share-of-area cut ambiguous.
 */
function ridgeOf(f: Float32Array): Float32Array {
  const out = new Float32Array(f.length);
  for (let i = 0; i < f.length; i++) out[i] = 1 - Math.abs(2 * f[i]! - 1);
  return out;
}

/** Squeezes anything above `knee` towards `cap` smoothly, so nothing ever exceeds `cap`. */
function softCap(v: number, cap: number): number {
  const knee = 0.8 * cap;
  if (v <= knee) return v;
  return knee + (cap - knee) * Math.tanh((v - knee) / (cap - knee));
}

/** What the tectonic plates give the heights, when that stage has been run (each 0..1, same grid). */
interface Tectonic {
  uplift: Raster;
  trench: Raster;
  ridge: Raster;
  activity: Raster;
  basin: Raster;
  hot: Raster;
}

function tectonicOf(ctx: StageContext): Tectonic | null {
  const uplift = plateLayer(ctx, "plates.uplift");
  const trench = plateLayer(ctx, "plates.trench");
  const ridge = plateLayer(ctx, "plates.ridge");
  const activity = plateLayer(ctx, "plates.activity");
  const basin = plateLayer(ctx, "plates.basin");
  const hot = plateLayer(ctx, "plates.hot");
  return uplift && trench && ridge && activity && basin && hot
    ? { uplift, trench, ridge, activity, basin, hot }
    : null;
}

export const heightStage: StageDef = {
  id: "height",
  number: 3,
  title: "Heights",
  deps: ["crust"],
  // The plates, when tectonics has been run: ranges at collisions, trenches, shelves, island chains.
  optionalDeps: ["plates"],
  built: true,
  mvp: true,
  // The sea level is deliberately absent: heights are relative to the datum, the coast is derived.
  inputsOf: (i) => ({
    s: i.stages.height,
    g: i.planet.gravityG,
    myth: i.mythMode,
  }),
  run(ctx) {
    const { grid, inputs } = ctx;
    const n = grid.count;
    const s = inputs.stages.height;
    const seed = inputs.seed + s.seedOffset;
    const tect = tectonicOf(ctx);
    // With tectonics the crust the heights stand on is the present's: where the plates left it.
    const mask = (tect ? plateLayer(ctx, "plates.crust") : ctx.raster("crust.mask")) as Uint8Array;
    const cap = maxMountainM(inputs.planet, inputs.mythMode);
    // What mountains are built to (the gravity limit even in myth mode: myth only lifts the cap).
    const relief = FULL_RELIEF * maxMountainM(inputs.planet, false);
    // Plate-built ranges are narrow and full height, so they are scaled to top out where the height
    // key does (a Mountain scale above 1 lifts the top).
    const topM = tect ? Math.min(cap, TECT_PEAK_M * Math.max(1, s.mountainScale)) : cap;
    const reliefM = tect ? relief * TECT_RELIEF : relief;

    ctx.progress(0.02, "margins");
    const d = edgeDistance(grid, mask);
    ctx.throwIfCancelled();

    ctx.progress(0.15, "noise");
    const belt = noise(grid, seed + 101, 1.3, 3, 0.5);
    const ridge = ridgeOf(noise(grid, seed + 211, 2.6, 5));
    const upland = noise(grid, seed + 307, 1.0, 3);
    const basin = noise(grid, seed + 401, 1.8, 3);
    const detail = noise(grid, seed + 503, 7, 4);
    const seam = ridgeOf(noise(grid, seed + 601, 2.0, 3));
    const trench = ridgeOf(noise(grid, seed + 701, 3.0, 2));
    const isle = noise(grid, seed + 809, 5.0, 3);
    ctx.throwIfCancelled();

    // Cut-offs by share of the whole sphere's area, so the look does not depend on resolution, and
    // painting crust elsewhere does not move the mountains.
    ctx.progress(0.55, "shaping");
    const cut = (f: Float32Array, fractionAbove: number) =>
      areaQuantileWhere(grid, f, null, fractionAbove);
    const beltHi = cut(belt, 0.16);
    const beltLo = cut(belt, 0.42);
    const basinHi = cut(basin, 0.14);
    const basinLo = cut(basin, 0.4);
    const seamHi = cut(seam, 0.1);
    const trenchHi = cut(trench, 0.03);
    const isleHi = cut(isle, 0.01);

    // Mountain shape: belt weight times sharpened ridges. Scaled by the strongest spot anywhere on
    // the sphere (not just on land), so a small land is not stretched to full height.
    const shape = new Float32Array(n);
    let shapeMax = 1e-6;
    for (let i = 0; i < n; i++) {
      const w = smoothstep((belt[i]! - beltLo) / Math.max(1e-6, beltHi - beltLo));
      const v = tect
        ? Math.min(1.2, tect.uplift[i]! * (0.5 + 0.9 * Math.pow(ridge[i]!, 2)))
        : w * (0.04 + Math.pow(ridge[i]!, 5));
      shape[i] = v;
      if (v > shapeMax) shapeMax = v;
    }

    const h = new Float32Array(n);
    const rough = s.roughness;
    for (let i = 0; i < n; i++) {
      const e = d[i]!;
      const grain = (detail[i]! - 0.5) * 2;
      if (mask[i]) {
        const inland = smoothstep(e / 0.2);
        const rise = smoothstep(e / 0.1);
        // Land begins as lowland: a few tens of metres at the shore rising to about 400 m inland.
        let base = 50 + 400 * (1 - Math.exp(-e / 0.09));
        base += 500 * Math.pow(upland[i]!, 1.4) * rise;
        // Low basins inside the land: these are what a rising sea fills first.
        base *=
          1 - 0.75 * smoothstep((basin[i]! - basinLo) / Math.max(1e-6, basinHi - basinLo)) * inland;
        const taper = tect ? 0.55 + 0.45 * inland : 0.3 + 0.7 * inland; // shores stay low
        // Tectonic ranges are already 0..1 of full relief: they are not stretched to the strongest spot.
        const shaped = tect ? shape[i]! : shape[i]! / shapeMax;
        if (tect) {
          base -= 260 * tect.basin[i]! * inland;
          base += 500 * tect.hot[i]!;
        }
        const mountain = softCap(shaped * taper * reliefM * s.mountainScale, topM);
        // Rougher the higher it is: the detail grows with the ground it sits on.
        const amp = rough * (25 + 0.18 * mountain + 0.05 * base) * (0.4 + 0.6 * inland);
        h[i] = Math.max(LAND_FLOOR_M, softCap(base + mountain + grain * amp, topM));
      } else {
        const out = -e;
        // Shelf, then slope down to the abyssal plain. Where the plates meet at a coast the shelf is
        // narrow and steep; on a quiet margin it is wide.
        const act = tect ? tect.activity[i]! : 0.5;
        const shelfW = tect ? 0.03 + 0.03 * (1 - act) : 0.03;
        const slopeAt = tect ? 0.02 + 0.03 * (1 - act) : 0.02;
        const slopeW = tect ? 0.045 - 0.015 * act : 0.045;
        let v = -(15 + 115 * smoothstep(out / shelfW));
        v += (ABYSS_M + 130) * smoothstep((out - slopeAt) / slopeW);
        const deep = smoothstep((out - 0.065) / 0.04);
        v += grain * 250 * rough * deep;
        // Mid-ocean ridges rise out of the abyss; trenches cut near the margins.
        if (tect) {
          v += 1800 * deep * Math.pow(tect.ridge[i]!, 0.8);
          v -= 3600 * tect.trench[i]! * smoothstep((out - 0.01) / 0.02);
          // Seamounts along a hotspot's chain, and islands where it still stands high.
          const hot = tect.hot[i]!;
          v += 2800 * smoothstep(hot / 0.5) * smoothstep((out - 0.03) / 0.03);
        } else if (seam[i]! >= seamHi) {
          const x = (seam[i]! - seamHi) / Math.max(1e-6, 1 - seamHi);
          v += 1700 * deep * smoothstep(x * 2.5);
        }
        if (!tect && trench[i]! >= trenchHi) {
          const trenchW = smoothstep((out - 0.03) / 0.03) * (1 - smoothstep((out - 0.1) / 0.08));
          v -= 2200 * trenchW * ((trench[i]! - trenchHi) / Math.max(1e-6, 1 - trenchHi));
        }
        // Islands: ridged noise breaking the surface, sparingly, away from the margin.
        const far = smoothstep((out - (tect ? 0.04 : 0.07)) / 0.03);
        const cone = tect
          ? smoothstep((tect.hot[i]! - 0.4) / 0.2) * far
          : smoothstep((isle[i]! - (isleHi - 0.07)) / 0.07) * far;
        if (cone > 0) {
          const u = tect
            ? clamp((tect.hot[i]! - 0.4) / 0.6, 0, 1)
            : clamp((isle[i]! - isleHi) / Math.max(1e-6, 1 - isleHi), 0, 1);
          v += (-v + 30 + (tect ? 900 : 500) * u * u) * cone;
        }
        // Open sea stays under the datum; only a full island cone may break it.
        h[i] = cone >= 0.999 ? v : Math.min(OCEAN_CEIL_M, v);
      }
    }

    // An imported height map replaces the generated heights where it covers; elsewhere they stay.
    const ref = s.import;
    if (ref) {
      const imp = ctx.importField(ref);
      if (imp) {
        for (let i = 0; i < n; i++) {
          const p = imp[i]!;
          if (!Number.isNaN(p)) h[i] = ref.minM + clamp(p, 0, 1) * (ref.maxM - ref.minM);
        }
      }
    }
    ctx.throwIfCancelled();

    ctx.progress(0.9, "peaks");
    const outputs: StageOutputs = {
      rasters: { "height.v0": h },
      features: peakFeatures(grid, h, inputs.seed),
    };
    ctx.progress(1);
    return outputs;
  },
};

// ---- Features --------------------------------------------------------------------------------------------

/** How many of the highest peaks to name as features. */
const PEAK_COUNT = 10;
/** Peaks closer than this (radians) are the same mountain. */
const PEAK_SEPARATION = 0.12;
/** Below this a summit is not worth a marker, metres. */
const PEAK_MIN_M = 1500;

function peakFeatures(grid: Grid, h: Raster, seed: number): Feature[] {
  const tops: number[] = [];
  for (let i = 0; i < grid.count; i++) {
    const v = h[i]!;
    if (v < PEAK_MIN_M) continue;
    let top = true;
    for (let k = 0; k < 8; k++) {
      const j = grid.nbr8[i * 8 + k]!;
      if (j !== i && (h[j]! > v || (h[j]! === v && j < i))) {
        top = false;
        break;
      }
    }
    if (top) tops.push(i);
  }
  tops.sort((a, b) => h[b]! - h[a]! || a - b);
  const chosen: number[] = [];
  for (const i of tops) {
    if (chosen.length >= PEAK_COUNT) break;
    if (chosen.every((j) => distance(grid, i, j) >= PEAK_SEPARATION)) chosen.push(i);
  }
  return chosen.map((i): Feature => {
    const position: Vec3 = [grid.x[i]!, grid.y[i]!, grid.z[i]!];
    return {
      id: featureId(seed, "peak", position),
      kind: "peak",
      stage: "height",
      geom: "point",
      position,
      props: { heightM: Math.round(h[i]!) },
    };
  });
}
