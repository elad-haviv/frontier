/**
 * The views of a world: each turns the rasters that exist into one RGBA colour per grid cell.
 * The satellite view is not a stage but a picture computed from every layer present, so it works
 * at every stage and looks better as stages are added. Every view degrades the same way: a layer
 * that is missing is simply not used, and a view with none of its layers shows flat grey.
 *
 * Pure: no DOM, safe in a worker. Colours here are per cell; `project.ts` puts them on screen.
 */
import { BIOME_KINDS } from "@frontier/schema";
import type { Grid, Raster } from "../core/grid.ts";
import { type AirlessInfo, airlessCells } from "./airless.ts";
import { clamp, smoothstep } from "../core/util.ts";
import { snowCover } from "../stages/ice.ts";
import { type SpeciesKind, SPECIES_RGB, isRangeLayer } from "../stages/lifeIds.ts";
import { RESOURCE_IDS, type ResourceId } from "../stages/resourceIds.ts";
import {
  type CivViewOptions,
  EMPTY_DENSITY,
  OWNER_PALETTE,
  civLayer,
  populationRgb,
} from "./civ.ts";
import {
  BARE_LAND,
  BIOME_RGB,
  ALGAE_RGB,
  FLAT_SEA,
  LIFE_RGB,
  ICE,
  LAKE_FRESH,
  LAKE_SALT,
  NO_DATA,
  RESOURCE_RGB,
  RIVER_RGB,
  SAT_BIOME_RGB,
  SEASONAL_SNOW,
  SEA_ICE,
  SNOW,
  WATER_OCEAN,
  type Rgb,
  type ViewId,
  VIEW_IDS,
  crustRgb,
  erosionRgb,
  heightRgb,
  plateRgb,
  plateSlots,
  iceThicknessRgb,
  oceanRgb,
  precipRgb,
  rampInto,
  resourceMix,
  tempRgb,
  windRgb,
} from "./palettes.ts";

export { VIEW_IDS };
export type { ViewId };

/** What a view reads from. `raster` returns undefined for a layer that has not been built. */
export interface RenderWorld {
  grid: Grid;
  raster(layerId: string): Raster | undefined;
  /** Sea level in the same metres as `height.v0`. */
  seaLevelM: number;
  /** A world with no air (a moon's surface): drawn bare, with no sea, snow or plants. */
  airless?: AirlessInfo | undefined;
}

export interface ViewOptions {
  /** 1..12, or "year" for the annual mean or total. */
  month: number | "year";
  /** Which resource the resources view shows (the first one that exists when left out). */
  resource?: ResourceId;
  /** The layer the Life view shows: a map of the world, or one species' range (vegetation when left out). */
  life?: string;
  /** The food-chain place of a species range, which sets its colour. */
  lifeRole?: SpeciesKind;
  /** The Plates view: which snapshot of the timeline (0 is the start); the present when left out. */
  step?: number;
  /** What the Civilisations view shows: the map, the moment, and the colours of its owners. */
  civ?: CivViewOptions;
}

/** A `RenderWorld` over a plain record of rasters (what a worker or a test has to hand). */
export function worldOf(
  grid: Grid,
  rasters: Readonly<Record<string, Raster | undefined>>,
  seaLevelM = 0,
  airless?: AirlessInfo,
): RenderWorld {
  return { grid, seaLevelM, raster: (id) => rasters[id], ...(airless ? { airless } : {}) };
}

export interface ViewDef {
  id: ViewId;
  title: string;
  /** Every layer the view may read ("MM" stands for a month 01..12). */
  uses: readonly string[];
  /** The view shows something once any one of these exists; empty means it always does. */
  needs: readonly string[];
}

export const VIEWS: readonly ViewDef[] = [
  {
    id: "satellite",
    title: "Satellite",
    uses: [
      "height.v0",
      "crust.mask",
      "biomes.class",
      "climate.temp.MM",
      "climate.temp.mean",
      "climate.precip.annual",
      "climate.snow.MM",
      "climate.seaice.MM",
      "water.lake",
      "water.river",
    ],
    needs: [],
  },
  {
    id: "crust",
    title: "Land and sea",
    uses: ["crust.mask", "crust.field", "height.v0"],
    needs: [],
  },
  { id: "height", title: "Height", uses: ["height.v0", "height.final"], needs: ["height.v0"] },
  {
    id: "temperature",
    title: "Temperature",
    uses: ["climate.temp.MM", "climate.temp.mean"],
    needs: ["climate.temp.mean", "climate.temp.01"],
  },
  {
    id: "precipitation",
    title: "Rainfall",
    uses: ["climate.precip.MM", "climate.precip.annual"],
    needs: ["climate.precip.annual", "climate.precip.01"],
  },
  {
    id: "wind",
    title: "Wind",
    uses: ["climate.windU.MM", "climate.windV.MM"],
    needs: ["climate.windU.01"],
  },
  {
    id: "water",
    title: "Water",
    uses: ["water.lake", "water.river", "water.flow", "height.v0"],
    needs: ["water.lake", "water.river", "water.flow"],
  },
  { id: "biomes", title: "Biomes", uses: ["biomes.class"], needs: ["biomes.class"] },
  {
    id: "ice",
    title: "Ice",
    uses: ["climate.ice.thickness", "climate.snow.MM", "climate.seaice.MM", "height.v0"],
    needs: ["climate.ice.thickness", "climate.snow.01", "climate.seaice.01"],
  },
  {
    id: "erosion",
    title: "Erosion",
    uses: ["erosion.removed", "erosion.deposited", "erosion.height"],
    needs: ["erosion.removed", "erosion.deposited"],
  },
  {
    id: "resources",
    title: "Resources",
    uses: RESOURCE_IDS.map((r) => `resources.${r}`),
    needs: RESOURCE_IDS.map((r) => `resources.${r}`),
  },
  {
    id: "life",
    title: "Life",
    uses: ["life.vegetation", "life.habitability", "life.crops", "life.pasture", "life.range.*"],
    needs: ["life.vegetation"],
  },
  {
    id: "civ",
    title: "Civilisations",
    uses: [
      "civilisations.state",
      "civilisations.population",
      "civilisations.culture",
      "civilisations.religion",
      "civilisations.people",
      "civilisations.*.kf1",
    ],
    needs: ["civilisations.state", "civilisations.population"],
  },
  {
    id: "plates",
    title: "Plates",
    uses: ["plates.id", "plates.crust", "plates.snap.plate.MM", "plates.snap.crust.MM"],
    needs: ["plates.id"],
  },
];

/** Whether the world has anything for a view to show. */
export function viewHasData(def: ViewDef, world: RenderWorld): boolean {
  return def.needs.length === 0 || def.needs.some((id) => world.raster(id) !== undefined);
}

// ---- Reading layers by month -----------------------------------------------------------------------

const mm = (month: number): string => String(Math.round(clamp(month, 1, 12))).padStart(2, "0");

function monthsOf(world: RenderWorld, base: string): Raster[] {
  const out: Raster[] = [];
  for (let m = 1; m <= 12; m++) {
    const r = world.raster(`${base}.${mm(m)}`);
    if (r) out.push(r);
  }
  return out;
}

function combine(grid: Grid, rasters: Raster[], mean: boolean): Float32Array | undefined {
  if (rasters.length === 0) return undefined;
  const out = new Float32Array(grid.count);
  for (const r of rasters) for (let i = 0; i < grid.count; i++) out[i] = out[i]! + r[i]!;
  if (mean) for (let i = 0; i < grid.count; i++) out[i] = out[i]! / rasters.length;
  return out;
}

/** Temperature in degrees C for the month (or the annual mean); falls back to the other. */
export function temperatureOf(world: RenderWorld, month: number | "year"): Raster | undefined {
  const mean = world.raster("climate.temp.mean");
  if (month !== "year") {
    const m = world.raster(`climate.temp.${mm(month)}`);
    if (m) return m;
  }
  return mean ?? combine(world.grid, monthsOf(world, "climate.temp"), true);
}

/** Rain in mm for the month (or the year); falls back to a twelfth of the year, or the reverse. */
export function precipitationOf(world: RenderWorld, month: number | "year"): Raster | undefined {
  const annual = world.raster("climate.precip.annual");
  if (month !== "year") {
    const m = world.raster(`climate.precip.${mm(month)}`);
    if (m) return m;
    if (annual) {
      const out = new Float32Array(annual.length);
      for (let i = 0; i < out.length; i++) out[i] = annual[i]! / 12;
      return out;
    }
  }
  return annual ?? combine(world.grid, monthsOf(world, "climate.precip"), false);
}

/** The wind (east, north) in m/s for the month, or the mean wind over the year. */
export function windOf(
  world: RenderWorld,
  month: number | "year",
): { u: Raster; v: Raster } | undefined {
  if (month !== "year") {
    const u = world.raster(`climate.windU.${mm(month)}`);
    const v = world.raster(`climate.windV.${mm(month)}`);
    if (u && v) return { u, v };
  }
  const u = combine(world.grid, monthsOf(world, "climate.windU"), true);
  const v = combine(world.grid, monthsOf(world, "climate.windV"), true);
  return u && v ? { u, v } : undefined;
}

/** The best heights there are: eroded when the erosion stage has run, else the first heights. */
export function bestHeights(world: RenderWorld): Raster | undefined {
  return (
    world.raster("erosion.height") ?? world.raster("height.final") ?? world.raster("height.v0")
  );
}

/**
 * Heights in metres relative to sea level, from the best layer there is. With no height raster
 * the continents (or failing that the biome raster) give flat land at 400 m and sea at 3000 m
 * deep, so the views still tell land from water.
 */
export function relativeHeights(world: RenderWorld): { rel: Float32Array; real: boolean } {
  const { grid, seaLevelM } = world;
  const rel = new Float32Array(grid.count);
  const h = bestHeights(world);
  if (h) {
    for (let i = 0; i < grid.count; i++) rel[i] = h[i]! - seaLevelM;
    return { rel, real: true };
  }
  const mask = world.raster("crust.mask");
  const biome = world.raster("biomes.class");
  for (let i = 0; i < grid.count; i++) {
    const land = mask ? mask[i]! > 0 : biome ? biome[i]! !== 0 : false;
    rel[i] = land ? 400 : -3000;
  }
  return { rel, real: false };
}

// ---- Hill-shading ------------------------------------------------------------------------------------

export interface ShadeOptions {
  /** How much steeper the relief looks than it is. Default 100. */
  exaggeration?: number;
  /** Planet radius in metres, to turn angles into distances. Default Earth's. */
  radiusM?: number;
}

/**
 * Hill-shading as one number per cell in about -1 (in shadow) to +1 (sunlit), 0 on flat ground,
 * with the light low in the north-west. The slope is fitted through all eight neighbours in the
 * cell's own east/north frame, so cube-face edges leave no seam. Water is treated as flat at
 * sea level.
 */
export function shade(
  grid: Grid,
  heights: Raster,
  seaLevelM: number,
  opts: ShadeOptions = {},
): Float32Array {
  const ex = opts.exaggeration ?? 100;
  const radius = opts.radiusM ?? 6.371e6;
  const out = new Float32Array(grid.count);
  // Light direction toward the sun in (east, north, up): from the north-west, 45 degrees up.
  const lx = -0.5;
  const ly = 0.5;
  const lz = Math.SQRT1_2;
  const flat = lz;
  for (let i = 0; i < grid.count; i++) {
    const px = grid.x[i]!;
    const py = grid.y[i]!;
    const pz = grid.z[i]!;
    // East = y_axis x p; north = p x east.
    let ex_ = pz;
    let ez_ = -px;
    const el = Math.hypot(ex_, ez_);
    if (el < 1e-6) {
      ex_ = 1;
      ez_ = 0;
    } else {
      ex_ /= el;
      ez_ /= el;
    }
    const nx = py * ez_;
    const ny = pz * ex_ - px * ez_;
    const nz = -py * ex_;
    const h0 = Math.max(heights[i]!, seaLevelM);
    let sxx = 0;
    let sxy = 0;
    let syy = 0;
    let sxh = 0;
    let syh = 0;
    for (let k = 0; k < 8; k++) {
      const j = grid.nbr8[i * 8 + k]!;
      if (j === i) continue;
      const dx3 = grid.x[j]! - px;
      const dy3 = grid.y[j]! - py;
      const dz3 = grid.z[j]! - pz;
      const dx = (dx3 * ex_ + dz3 * ez_) * radius;
      const dy = (dx3 * nx + dy3 * ny + dz3 * nz) * radius;
      const dh = Math.max(heights[j]!, seaLevelM) - h0;
      sxx += dx * dx;
      sxy += dx * dy;
      syy += dy * dy;
      sxh += dx * dh;
      syh += dy * dh;
    }
    const det = sxx * syy - sxy * sxy;
    if (det < 1e-6 * (sxx * syy + 1)) continue;
    const gx = (sxh * syy - syh * sxy) / det;
    const gy = (syh * sxx - sxh * sxy) / det;
    // Surface normal (-gx, -gy, 1) with the slope exaggerated.
    const ax = -gx * ex;
    const ay = -gy * ex;
    const inv = 1 / Math.sqrt(ax * ax + ay * ay + 1);
    const lambert = (ax * lx + ay * ly + lz) * inv;
    out[i] = clamp((lambert - flat) / flat, -1, 1);
  }
  return out;
}

// ---- Painting helpers ---------------------------------------------------------------------------------

const rgb: Rgb = [0, 0, 0];

function put(out: Uint8ClampedArray, i: number, r: number, g: number, b: number): void {
  const o = i * 4;
  out[o] = r;
  out[o + 1] = g;
  out[o + 2] = b;
  out[o + 3] = 255;
}

function mix(a: Rgb, b: Readonly<Rgb>, t: number): Rgb {
  a[0] = a[0] + (b[0] - a[0]) * t;
  a[1] = a[1] + (b[1] - a[1]) * t;
  a[2] = a[2] + (b[2] - a[2]) * t;
  return a;
}

function fillGrey(grid: Grid): Uint8ClampedArray {
  const out = new Uint8ClampedArray(grid.count * 4);
  for (let i = 0; i < grid.count; i++) put(out, i, NO_DATA[0], NO_DATA[1], NO_DATA[2]);
  return out;
}

// ---- The satellite view -------------------------------------------------------------------------------

/** Bare rock by height above sea level, for a world with heights and nothing else. */
const ROCK_STOPS = [
  [0, 156, 140, 114],
  [1200, 146, 128, 106],
  [3000, 124, 112, 102],
  [5000, 172, 168, 164],
] as const;
/** Ground cover by annual rainfall in mm, for a world with climate but no biomes. */
const COVER_STOPS = [
  [0, 222, 196, 140],
  [300, 190, 170, 110],
  [600, 150, 164, 86],
  [1200, 72, 110, 58],
  [2200, 30, 86, 48],
] as const;
const TUNDRA: Rgb = [140, 142, 120];
const ROCK_HIGH: Rgb = [132, 120, 108];

function satellite(world: RenderWorld, opts: ViewOptions): Uint8ClampedArray {
  const { grid } = world;
  const { rel } = relativeHeights(world);
  const heights = bestHeights(world);
  const temp = temperatureOf(world, opts.month);
  const tempYear = temperatureOf(world, "year");
  const rain = precipitationOf(world, "year");
  const biome = world.raster("biomes.class");
  const lake = world.raster("water.lake");
  const river = world.raster("water.river");
  const light = heights ? shade(grid, heights, world.seaLevelM) : undefined;
  const snowIn = coverOf(world, "climate.snow", opts.month);
  const seaIceIn = coverOf(world, "climate.seaice", opts.month);
  const out = new Uint8ClampedArray(grid.count * 4);
  const c: Rgb = [0, 0, 0];
  const w: Rgb = [0, 0, 0];

  // The ground's colour first, for all the land, then blended with its neighbours: biomes that
  // alternate cell by cell (a checker of two colours) would otherwise show as a dotted pattern.
  const open = new Uint8Array(grid.count);
  const cover = new Float32Array(grid.count * 3);
  for (let i = 0; i < grid.count; i++) {
    const h = rel[i]!;
    if (h <= 0 && !(lake ? lake[i]! > 0 : false)) {
      open[i] = 1;
      continue;
    }
    // Ground cover: biome, else climate, else bare rock.
    if (biome) {
      const b = SAT_BIOME_RGB[Math.min(biome[i]!, SAT_BIOME_RGB.length - 1)]!;
      c[0] = b[0];
      c[1] = b[1];
      c[2] = b[2];
    } else if (tempYear && rain) {
      rampInto(COVER_STOPS as unknown as readonly [number, number, number, number][], rain[i]!, c);
      mix(c, TUNDRA, smoothstep((6 - tempYear[i]!) / 12));
    } else {
      rampInto(ROCK_STOPS as unknown as readonly [number, number, number, number][], h, c);
    }
    // High ground turns to rock.
    if (h > 2500) mix(c, ROCK_HIGH, 0.6 * smoothstep((h - 2500) / 2500));
    cover[i * 3] = c[0];
    cover[i * 3 + 1] = c[1];
    cover[i * 3 + 2] = c[2];
  }
  const blended = new Float32Array(cover.length);
  for (let i = 0; i < grid.count; i++) {
    if (open[i]) continue;
    let r = 2 * cover[i * 3]!;
    let g = 2 * cover[i * 3 + 1]!;
    let b = 2 * cover[i * 3 + 2]!;
    let weight = 2;
    for (let k = 0; k < 4; k++) {
      const j = grid.nbr4[i * 4 + k]!;
      if (j === i || open[j]) continue;
      r += cover[j * 3]!;
      g += cover[j * 3 + 1]!;
      b += cover[j * 3 + 2]!;
      weight++;
    }
    blended[i * 3] = r / weight;
    blended[i * 3 + 1] = g / weight;
    blended[i * 3 + 2] = b / weight;
  }

  for (let i = 0; i < grid.count; i++) {
    const h = rel[i]!;
    const t = temp ? temp[i]! : NaN;
    if (open[i]) {
      oceanRgb(h, c);
      if (seaIceIn) mix(c, ICE, seaIceIn[i]! / 100);
      else if (temp) mix(c, ICE, smoothstep((-1.5 - t) / 3));
      put(out, i, c[0], c[1], c[2]);
      continue;
    }
    c[0] = blended[i * 3]!;
    c[1] = blended[i * 3 + 1]!;
    c[2] = blended[i * 3 + 2]!;

    // Hill-shading, then snow on top (snow hides most of the relief colour but not its form).
    const s = light ? light[i]! : 0;
    let snow: number;
    if (snowIn) snow = smoothstep(snowIn[i]! / 100);
    else if (temp) snow = smoothstep((0.5 - t) / 5);
    else {
      const sl = grid.y[i]!;
      snow = smoothstep((h - (5200 - 5000 * sl * sl)) / 600);
    }
    const lit = 1 + 0.5 * s;
    c[0] *= lit;
    c[1] *= lit;
    c[2] *= lit;
    if (snow > 0) {
      const sn = SNOW;
      const f = 1 + 0.25 * s;
      mix(c, [sn[0] * f, sn[1] * f, sn[2] * f], snow);
    }

    // Lakes and rivers drawn over the land.
    const lk = lake ? lake[i]! : 0;
    let wet = 0;
    if (lk > 0) {
      const lc = lk === 2 ? LAKE_SALT : LAKE_FRESH;
      w[0] = lc[0];
      w[1] = lc[1];
      w[2] = lc[2];
      wet = 1;
    } else if (river) {
      const cls = river[i]!;
      if (cls >= 2) {
        const rc = RIVER_RGB[Math.min(4, cls)]!;
        w[0] = rc[0] * 0.8 + 20;
        w[1] = rc[1] * 0.8 + 20;
        w[2] = rc[2] * 0.8 + 30;
        wet = 0.4 + 0.15 * cls;
      }
    }
    if (wet > 0) {
      if (snowIn) mix(w, ICE, smoothstep(snowIn[i]! / 100));
      else if (temp) mix(w, ICE, smoothstep((-1.5 - t) / 3));
      mix(c, w, wet);
    }
    put(out, i, c[0], c[1], c[2]);
  }
  return out;
}

/**
 * Cover in percent from a monthly layer pair of the climate stage (`climate.snow.MM` or
 * `climate.seaice.MM`): the month's own, or the mean of the months for a year. Undefined when the
 * layer was not made.
 */
function coverOf(world: RenderWorld, base: string, month: number | "year"): Raster | undefined {
  if (month !== "year") return world.raster(`${base}.${mm(month)}`);
  const all = monthsOf(world, base);
  return all.length > 0 ? combine(world.grid, all, true) : undefined;
}

// ---- Ice, erosion and resources -------------------------------------------------------------------------

function iceView(world: RenderWorld, opts: ViewOptions): Uint8ClampedArray {
  const { grid } = world;
  const thick = world.raster("climate.ice.thickness");
  let snow = coverOf(world, "climate.snow", opts.month);
  let seaIce = coverOf(world, "climate.seaice", opts.month);
  const temp = temperatureOf(world, opts.month);
  if (!thick && !snow && !seaIce && !temp) return fillGrey(grid);
  // Without the ice layers, the temperature alone says where it would lie.
  const { rel } = relativeHeights(world);
  const heights = bestHeights(world);
  const light = heights ? shade(grid, heights, world.seaLevelM) : undefined;
  const out = new Uint8ClampedArray(grid.count * 4);
  const c: Rgb = [0, 0, 0];
  if (!snow && temp) {
    const s = new Float32Array(grid.count);
    for (let i = 0; i < grid.count; i++) s[i] = 100 * snowCover(temp[i]!);
    snow = s;
  }
  if (!seaIce && temp) {
    const s = new Float32Array(grid.count);
    for (let i = 0; i < grid.count; i++) s[i] = 100 * clamp((-1 - temp[i]!) / 6, 0, 1);
    seaIce = s;
  }
  const n = grid.n;
  for (let i = 0; i < grid.count; i++) {
    // Face-local column and row, for the patterns that tell the pale colours apart.
    const ix = i % n;
    const iy = Math.floor(i / n) % n;
    if (rel[i]! <= 0) {
      // Open sea is one flat colour (no shallows glow); sea ice is hatched on diagonals.
      c[0] = FLAT_SEA[0];
      c[1] = FLAT_SEA[1];
      c[2] = FLAT_SEA[2];
      if (seaIce) {
        const k = seaIce[i]! / 100;
        mix(c, SEA_ICE, k);
        if (k > 0.3 && (ix + iy) % 3 === 0) mix(c, FLAT_SEA, 0.3);
      }
      put(out, i, c[0], c[1], c[2]);
      continue;
    }
    const lit = 1 + 0.3 * (light ? light[i]! : 0);
    const t = thick ? thick[i]! : 0;
    if (t > 0) {
      iceThicknessRgb(t, c);
    } else {
      c[0] = BARE_LAND[0];
      c[1] = BARE_LAND[1];
      c[2] = BARE_LAND[2];
      if (snow) {
        const k = smoothstep(snow[i]! / 100);
        mix(c, SEASONAL_SNOW, k);
        // Seasonal snow is dotted: every other cell in every other row is a little darker.
        if (k > 0.3 && ix % 2 === 0 && iy % 2 === 0) mix(c, BARE_LAND, 0.3);
      }
    }
    put(out, i, c[0] * lit, c[1] * lit, c[2] * lit);
  }
  return out;
}

function erosionView(world: RenderWorld): Uint8ClampedArray {
  const { grid } = world;
  const removed = world.raster("erosion.removed");
  const laid = world.raster("erosion.deposited");
  if (!removed && !laid) return fillGrey(grid);
  const heights = bestHeights(world);
  const light = heights ? shade(grid, heights, world.seaLevelM) : undefined;
  const { rel } = relativeHeights(world);
  const out = new Uint8ClampedArray(grid.count * 4);
  const c: Rgb = [0, 0, 0];
  const w: Rgb = [0, 0, 0];
  for (let i = 0; i < grid.count; i++) {
    const net = (laid ? laid[i]! : 0) - (removed ? removed[i]! : 0);
    if (rel[i]! <= 0) {
      // The sea is one flat dark colour; silt laid down under it is drawn on top, at 80%.
      c[0] = FLAT_SEA[0];
      c[1] = FLAT_SEA[1];
      c[2] = FLAT_SEA[2];
      if (Math.abs(net) >= 2) {
        const e = erosionRgb(net, w);
        mix(c, e, 0.8);
      }
      put(out, i, c[0], c[1], c[2]);
      continue;
    }
    erosionRgb(net, c);
    const f = 1 + 0.2 * (light ? light[i]! : 0);
    put(out, i, c[0] * f, c[1] * f, c[2] * f);
  }
  return out;
}

/** The resource the view shows: the one asked for, else the first that exists. */
export function resourceShown(world: RenderWorld, wanted?: ResourceId): ResourceId | undefined {
  if (wanted && world.raster(`resources.${wanted}`)) return wanted;
  return RESOURCE_IDS.find((r) => world.raster(`resources.${r}`) !== undefined);
}

function resourcesView(world: RenderWorld, opts: ViewOptions): Uint8ClampedArray {
  const { grid } = world;
  const id = resourceShown(world, opts.resource);
  const wanted = opts.resource ?? "metals";
  const field = id ? world.raster(`resources.${id}`) : undefined;
  const hi = RESOURCE_RGB[id ?? wanted];
  const { rel, real } = relativeHeights(world);
  if (!real && !field) return fillGrey(grid);
  const heights = bestHeights(world);
  const light = heights ? shade(grid, heights, world.seaLevelM) : undefined;
  const out = new Uint8ClampedArray(grid.count * 4);
  const c: Rgb = [0, 0, 0];
  for (let i = 0; i < grid.count; i++) {
    // The ground in muted greys, so the colour of the resource is what stands out.
    if (rel[i]! <= 0) {
      c[0] = 27;
      c[1] = 36;
      c[2] = 51;
    } else {
      const f = 1 + 0.25 * (light ? light[i]! : 0);
      c[0] = 96 * f;
      c[1] = 98 * f;
      c[2] = 100 * f;
    }
    const v = field ? field[i]! / 100 : 0;
    if (v > 0.04) {
      const k = smoothstep((v - 0.04) / 0.8);
      const m = resourceMix(c, hi, 0.15 + 0.85 * k);
      put(out, i, m[0], m[1], m[2]);
    } else put(out, i, c[0], c[1], c[2]);
  }
  return out;
}

/** The layer the Life view shows: the one asked for if the world has it, else the vegetation. */
export function lifeShown(world: RenderWorld, wanted?: string): string | undefined {
  if (wanted && world.raster(wanted)) return wanted;
  return world.raster("life.vegetation") ? "life.vegetation" : undefined;
}

function lifeView(world: RenderWorld, opts: ViewOptions): Uint8ClampedArray {
  const { grid } = world;
  const layer = lifeShown(world, opts.life);
  const field = layer ? world.raster(layer) : undefined;
  const { rel, real } = relativeHeights(world);
  if (!real && !field) return fillGrey(grid);
  const range = !!layer && isRangeLayer(layer);
  const byte = field instanceof Uint8Array;
  const hi: Readonly<Rgb> = range
    ? SPECIES_RGB[opts.lifeRole ?? "flora"]
    : (LIFE_RGB[layer ?? "life.vegetation"] ?? LIFE_RGB["life.vegetation"]!);
  const heights = bestHeights(world);
  const light = heights ? shade(grid, heights, world.seaLevelM) : undefined;
  const out = new Uint8ClampedArray(grid.count * 4);
  const c: Rgb = [0, 0, 0];
  for (let i = 0; i < grid.count; i++) {
    const v = field ? (byte ? field[i]! / 100 : field[i]!) : 0;
    const sea = rel[i]! <= 0;
    if (sea) {
      c[0] = 27;
      c[1] = 36;
      c[2] = 51;
    } else {
      const f = 1 + 0.25 * (light ? light[i]! : 0);
      c[0] = 96 * f;
      c[1] = 98 * f;
      c[2] = 100 * f;
    }
    // A range is a place or not (the value is how well it suits); a map is a ramp from the ground.
    const there = range ? v >= 0.3 : v > 0.03;
    if (there) {
      const k = range
        ? 0.35 + 0.65 * smoothstep((v - 0.3) / 0.7)
        : 0.12 + 0.88 * smoothstep(v / 0.9);
      const m = resourceMix(c, sea && !range && layer === "life.vegetation" ? ALGAE_RGB : hi, k);
      put(out, i, m[0], m[1], m[2]);
    } else put(out, i, c[0], c[1], c[2]);
  }
  return out;
}

/**
 * The Civilisations view: the ground in muted greys with the shown map over it. States, cultures
 * and religions are filled with their owner's colour; population is a ramp. A picked place's
 * territory is kept at full strength and everything else is dimmed.
 */
function civView(world: RenderWorld, opts: ViewOptions): Uint8ClampedArray {
  const { grid } = world;
  const civ = opts.civ ?? { map: "states" as const, step: 5 };
  const field = world.raster(civLayer(civ.map, civ.step));
  const { rel, real } = relativeHeights(world);
  if (!real && !field) return fillGrey(grid);
  const heights = bestHeights(world);
  const light = heights ? shade(grid, heights, world.seaLevelM) : undefined;
  const mask = civ.highlight ? world.raster(civ.highlight.layer) : undefined;
  let inside = 0;
  if (mask && civ.highlight) {
    for (let i = 0; i < grid.count; i++) if (mask[i] === civ.highlight.index) inside++;
  }
  const dim = inside > 0;
  const out = new Uint8ClampedArray(grid.count * 4);
  const c: Rgb = [0, 0, 0];
  const o: Rgb = [0, 0, 0];
  for (let i = 0; i < grid.count; i++) {
    const sea = rel[i]! <= 0;
    if (sea) {
      c[0] = 30;
      c[1] = 40;
      c[2] = 54;
    } else {
      const f = 1 + 0.25 * (light ? light[i]! : 0);
      c[0] = 112 * f;
      c[1] = 114 * f;
      c[2] = 112 * f;
    }
    const v = field ? field[i]! : 0;
    let paint = false;
    if (!sea && v > 0) {
      if (civ.map === "population") {
        if (v >= EMPTY_DENSITY) {
          populationRgb(v, o);
          paint = true;
        }
      } else {
        // Without chosen colours (a comparison) an owner takes the palette's colour by its number.
        const col = civ.colours
          ? civ.colours.get(v)
          : OWNER_PALETTE[(v - 1) % OWNER_PALETTE.length];
        if (col) {
          o[0] = col[0];
          o[1] = col[1];
          o[2] = col[2];
          paint = true;
        }
      }
    }
    if (paint) {
      const f = 1 + 0.12 * (light ? light[i]! : 0);
      let k = civ.map === "population" ? 0.55 + 0.4 * Math.min(1, v / 20) : 0.68;
      if (dim && mask![i] !== civ.highlight!.index) k *= 0.3;
      mix(c, [o[0] * f, o[1] * f, o[2] * f], k);
    } else if (dim && !sea) {
      mix(c, [70, 72, 72], 0.4);
    }
    put(out, i, c[0], c[1], c[2]);
  }
  return out;
}

// ---- Other views --------------------------------------------------------------------------------------

function crustView(world: RenderWorld): Uint8ClampedArray {
  const { grid } = world;
  const mask = world.raster("crust.mask");
  const field = world.raster("crust.field");
  const h = mask ? undefined : relativeHeights(world);
  if (!mask && !field && !h?.real) return fillGrey(grid);
  const out = new Uint8ClampedArray(grid.count * 4);
  for (let i = 0; i < grid.count; i++) {
    const land = mask ? mask[i]! > 0 : h?.real ? h.rel[i]! > 0 : field![i]! > 0.5;
    crustRgb(land, field ? field[i]! : 0.5, rgb);
    put(out, i, rgb[0], rgb[1], rgb[2]);
  }
  return out;
}

function heightView(world: RenderWorld): Uint8ClampedArray {
  const { grid } = world;
  const { rel, real } = relativeHeights(world);
  if (!real) return world.raster("crust.mask") ? crustView(world) : fillGrey(grid);
  const heights = bestHeights(world)!;
  const light = shade(grid, heights, world.seaLevelM);
  const out = new Uint8ClampedArray(grid.count * 4);
  for (let i = 0; i < grid.count; i++) {
    heightRgb(rel[i]!, rgb);
    const f = rel[i]! > 0 ? 1 + 0.35 * light[i]! : 1;
    put(out, i, rgb[0] * f, rgb[1] * f, rgb[2] * f);
  }
  return out;
}

function scalarView(
  grid: Grid,
  field: Raster | undefined,
  colour: (v: number, out: Rgb) => Rgb,
): Uint8ClampedArray {
  if (!field) return fillGrey(grid);
  const out = new Uint8ClampedArray(grid.count * 4);
  for (let i = 0; i < grid.count; i++) {
    colour(field[i]!, rgb);
    put(out, i, rgb[0], rgb[1], rgb[2]);
  }
  return out;
}

function windView(world: RenderWorld, opts: ViewOptions): Uint8ClampedArray {
  const wind = windOf(world, opts.month);
  if (!wind) return fillGrey(world.grid);
  const speed = new Float32Array(world.grid.count);
  for (let i = 0; i < speed.length; i++) speed[i] = Math.hypot(wind.u[i]!, wind.v[i]!);
  return scalarView(world.grid, speed, windRgb);
}

function waterView(world: RenderWorld): Uint8ClampedArray {
  const { grid } = world;
  const { rel, real } = relativeHeights(world);
  const heights = bestHeights(world);
  const light = heights ? shade(grid, heights, world.seaLevelM) : undefined;
  const lake = world.raster("water.lake");
  let river = world.raster("water.river");
  if (!river) {
    const flow = world.raster("water.flow");
    if (flow) {
      let max = 0;
      for (let i = 0; i < flow.length; i++) max = Math.max(max, flow[i]!);
      const cls = new Uint8Array(grid.count);
      const top = Math.log1p(max) || 1;
      for (let i = 0; i < cls.length; i++) {
        const t = Math.log1p(flow[i]!) / top;
        cls[i] = t > 0.85 ? 4 : t > 0.7 ? 3 : t > 0.55 ? 2 : t > 0.4 ? 1 : 0;
      }
      river = cls;
    }
  }
  if (!lake && !river && !real) return fillGrey(grid);
  const out = new Uint8ClampedArray(grid.count * 4);
  for (let i = 0; i < grid.count; i++) {
    const lk = lake ? lake[i]! : 0;
    const cls = river ? river[i]! : 0;
    const land = rel[i]! > 0 || !real;
    if (lk > 0) {
      const c = lk === 2 ? LAKE_SALT : LAKE_FRESH;
      put(out, i, c[0], c[1], c[2]);
    } else if (land && cls > 0) {
      const c = RIVER_RGB[Math.min(4, cls)]!;
      put(out, i, c[0], c[1], c[2]);
    } else if (land) {
      const f = 1 + 0.3 * (light ? light[i]! : 0);
      put(out, i, 226 * f, 222 * f, 208 * f);
    } else {
      put(out, i, WATER_OCEAN[0], WATER_OCEAN[1], WATER_OCEAN[2]);
    }
  }
  return out;
}

/** The plates and their crust at a step of the timeline (the present when `step` is left out). */
function platesView(world: RenderWorld, opts: ViewOptions): Uint8ClampedArray {
  const { grid } = world;
  const snap = opts.step === undefined ? undefined : mm0(opts.step);
  const plate = (snap && world.raster(`plates.snap.plate.${snap}`)) || world.raster("plates.id");
  const crust =
    (snap && world.raster(`plates.snap.crust.${snap}`)) ||
    world.raster("plates.crust") ||
    world.raster("crust.mask");
  if (!plate) return fillGrey(grid);
  const slots = plateSlots(grid, plate as Uint8Array);
  const out = new Uint8ClampedArray(grid.count * 4);
  for (let i = 0; i < grid.count; i++) {
    plateRgb(slots[plate[i]!] ?? plate[i]!, crust ? crust[i]! > 0 : true, rgb);
    put(out, i, rgb[0], rgb[1], rgb[2]);
  }
  return out;
}
const mm0 = (k: number): string => String(Math.max(0, Math.round(k))).padStart(2, "0");

function biomeView(world: RenderWorld): Uint8ClampedArray {
  const { grid } = world;
  const biome = world.raster("biomes.class");
  if (!biome) return fillGrey(grid);
  const out = new Uint8ClampedArray(grid.count * 4);
  const top = Math.min(BIOME_RGB.length, BIOME_KINDS.length) - 1;
  for (let i = 0; i < grid.count; i++) {
    const c = BIOME_RGB[Math.min(biome[i]!, top)]!;
    put(out, i, c[0], c[1], c[2]);
  }
  return out;
}

/**
 * One RGBA colour (4 bytes, full alpha) per grid cell for a view. Layers that do not exist are
 * skipped; a view with nothing to show is flat grey. Handy for the UI to hand to `renderGlobe`.
 */
export function colourCells(
  view: ViewId,
  world: RenderWorld,
  opts: ViewOptions = { month: "year" },
): Uint8ClampedArray {
  if (world.airless) return airlessCells(view, world, opts, shade);
  switch (view) {
    case "satellite":
      return satellite(world, opts);
    case "crust":
      return crustView(world);
    case "height":
      return heightView(world);
    case "temperature":
      return scalarView(world.grid, temperatureOf(world, opts.month), tempRgb);
    case "precipitation": {
      const annual = opts.month === "year";
      return scalarView(world.grid, precipitationOf(world, opts.month), (v, o) =>
        precipRgb(v, annual, o),
      );
    }
    case "wind":
      return windView(world, opts);
    case "water":
      return waterView(world);
    case "biomes":
      return biomeView(world);
    case "ice":
      return iceView(world, opts);
    case "erosion":
      return erosionView(world);
    case "resources":
      return resourcesView(world, opts);
    case "life":
      return lifeView(world, opts);
    case "civ":
      return civView(world, opts);
    case "plates":
      return platesView(world, opts);
  }
}
