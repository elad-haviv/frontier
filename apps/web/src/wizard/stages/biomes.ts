/**
 * Stage 7, biomes: what the ground of each place is (a jungle, a sand desert, a taiga), worked out
 * from the year's warmth and rain, the height, and the water stage. Two models are offered, chosen
 * in the stage settings: Whittaker (the simple one: yearly mean temperature against yearly rain,
 * with height for alpine and the coldest and warmest months for ice and tundra) and Koppen (the
 * standard monthly rules). Both end on Frontier's own 15 biome kinds, so the raster can become
 * Frontier biome zones. `biomes.class` holds an index into `BIOME_KINDS`.
 *
 * Life limits the answer: a world with no biosphere, or only microbes, has bare ground and no
 * forests or grass.
 */
import { BIOME_KINDS, type BiomeKind } from "@frontier/schema";
import { type Grid, type Raster } from "../core/grid.ts";
import { type StageDef } from "../core/pipeline.ts";
import { monthLayerId } from "../core/worldState.ts";
import { heightsOf } from "./erosion.ts";
import { petMonthMm } from "./water.ts";

const kind = (k: BiomeKind): number => BIOME_KINDS.indexOf(k);
export const OCEAN = kind("ocean");
export const COAST = kind("coast");
export const ICE = kind("ice");
export const TUNDRA = kind("tundra");
export const TAIGA = kind("taiga");
export const FOREST = kind("forest");
export const JUNGLE = kind("jungle");
export const GRASSLAND = kind("grassland");
export const SAVANNA = kind("savanna");
export const SCRUB = kind("scrub");
export const SAND = kind("desert-sand");
export const ROCK = kind("desert-rock");
export const WETLAND = kind("wetland");
export const ALPINE = kind("alpine");
export const WASTELAND = kind("wasteland");

/** Metres above the sea from which cold ground is mountain rather than lowland. */
export const ALPINE_ALT_M = 1500;
/** Below this height above the sea, flat wet ground can be a marsh. */
export const WETLAND_ALT_M = 200;
/** Hot deserts are sand below this height and bare rock above it. */
export const SAND_ALT_M = 900;
/** The sea freezes over for the year when even its warmest month is this cold (deg C). */
export const SEA_ICE_C = -1.8;
/** Sea this much shallower than the datum plus sea level is shelf, which can be coast. */
export const SHELF_DEPTH_M = 200;
/** The coast band reaches this far out from land, in radians (about 320 km on Earth). */
export const COAST_BAND_RAD = 0.05;
/** A slope (rise over run) under which ground counts as flat. */
export const FLAT_SLOPE = 0.0005;

// ---- What a place's climate looks like to the models ------------------------------------------------

/** A land place as the Whittaker model sees it. */
export interface LandPoint {
  /** Yearly mean, coldest month and warmest month, deg C. */
  tMean: number;
  tMin: number;
  tMax: number;
  /** Rain in a year, mm. */
  precip: number;
  /** Height above sea level, metres. */
  altM: number;
}

const hotDesert = (altM: number): number => (altM < SAND_ALT_M ? SAND : ROCK);

/** The cold and high rules both models share: ice, then mountain tops. -1 if neither applies. */
function coldOrHigh(p: LandPoint): number {
  if (p.tMax < 0) return ICE;
  if (p.altM >= ALPINE_ALT_M && p.tMean < 10) return ALPINE;
  return -1;
}

/**
 * Whittaker: the biome of a land place from yearly mean temperature against yearly rain. Ice
 * where even the warmest month is below freezing, alpine on high cold ground, tundra where the
 * warmest month stays under 10 deg C (no summer for trees), then the temperature/rain table.
 */
export function whittakerKind(p: LandPoint): number {
  const shared = coldOrHigh(p);
  if (shared >= 0) return shared;
  if (p.tMax < 10) return TUNDRA;
  const t = p.tMean;
  const r = p.precip;
  if (t < 3) return r < 250 ? TUNDRA : TAIGA;
  if (t < 10) {
    if (r < 200) return ROCK;
    if (r < 400) return GRASSLAND;
    return t < 6 ? TAIGA : FOREST;
  }
  if (t < 20) {
    if (r < 200) return t >= 15 ? hotDesert(p.altM) : ROCK;
    if (r < 350) return SCRUB;
    if (r < 650) return GRASSLAND;
    return FOREST;
  }
  if (r < 250) return hotDesert(p.altM);
  if (r < 500) return SCRUB;
  if (r < 1400) return SAVANNA;
  return JUNGLE;
}

// ---- Koppen ---------------------------------------------------------------------------------------------------

/**
 * The Koppen codes this stage can produce. Index 0 is "no class" (the sea); `biomes.koppen` holds
 * an index into this list. Letters: A tropical, B dry (BW desert, BS steppe; h hot, k cold),
 * C temperate, D cold, E polar (ET tundra, EF ice cap); second letter f wet all year, s dry
 * summer, w dry winter; third a hot summer, b warm summer, c cool summer, d very cold winter.
 */
export const KOPPEN_LABELS = [
  "",
  "Af",
  "Am",
  "Aw",
  "BWh",
  "BWk",
  "BSh",
  "BSk",
  "Csa",
  "Csb",
  "Csc",
  "Cwa",
  "Cwb",
  "Cwc",
  "Cfa",
  "Cfb",
  "Cfc",
  "Dsa",
  "Dsb",
  "Dsc",
  "Dsd",
  "Dwa",
  "Dwb",
  "Dwc",
  "Dwd",
  "Dfa",
  "Dfb",
  "Dfc",
  "Dfd",
  "ET",
  "EF",
] as const;
export type KoppenLabel = (typeof KOPPEN_LABELS)[number];

/** The index of a Koppen label in `KOPPEN_LABELS` (0 if unknown). */
export function koppenIndex(label: string): number {
  const i = (KOPPEN_LABELS as readonly string[]).indexOf(label);
  return i < 0 ? 0 : i;
}

const sum = (a: ArrayLike<number>): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]!;
  return s;
};

/**
 * The Koppen-Geiger label of a place from its twelve monthly temperatures (deg C) and rains (mm),
 * January first, and its latitude in radians (which decides which half of the year is summer).
 */
export function koppenLabel(
  temp: ArrayLike<number>,
  precip: ArrayLike<number>,
  latRad: number,
): KoppenLabel {
  let tMin = Infinity;
  let tMax = -Infinity;
  let warm = 0;
  let pMin = Infinity;
  for (let m = 0; m < 12; m++) {
    const t = temp[m]!;
    tMin = Math.min(tMin, t);
    tMax = Math.max(tMax, t);
    if (t >= 10) warm++;
    pMin = Math.min(pMin, precip[m]!);
  }
  const tAnn = sum(temp) / 12;
  const pAnn = sum(precip);
  if (tMax < 10) return tMax < 0 ? "EF" : "ET";

  // Summer is April to September in the north, October to March in the south.
  let ps = 0;
  let pw = 0;
  let psMin = Infinity;
  let psMax = 0;
  let pwMin = Infinity;
  let pwMax = 0;
  for (let m = 0; m < 12; m++) {
    const northSummer = m >= 3 && m <= 8;
    const summer = latRad >= 0 ? northSummer : !northSummer;
    const p = precip[m]!;
    if (summer) {
      ps += p;
      psMin = Math.min(psMin, p);
      psMax = Math.max(psMax, p);
    } else {
      pw += p;
      pwMin = Math.min(pwMin, p);
      pwMax = Math.max(pwMax, p);
    }
  }
  // Dry climates: the rain that would be lost to the air, set by the season the rain falls in.
  const threshold =
    pAnn > 0 && pw >= 0.7 * pAnn
      ? 20 * tAnn
      : pAnn > 0 && ps >= 0.7 * pAnn
        ? 20 * tAnn + 280
        : 20 * tAnn + 140;
  if (pAnn < threshold) {
    const hot = tAnn >= 18;
    if (pAnn < threshold / 2) return hot ? "BWh" : "BWk";
    return hot ? "BSh" : "BSk";
  }
  if (tMin >= 18) {
    if (pMin >= 60) return "Af";
    return pMin >= 100 - pAnn / 25 ? "Am" : "Aw";
  }
  const second = psMin < 40 && psMin < pwMax / 3 ? "s" : pwMin < psMax / 10 ? "w" : "f";
  const third = tMax >= 22 ? "a" : warm >= 4 ? "b" : tMin <= -38 ? "d" : "c";
  const group = tMin > -3 ? "C" : "D";
  const label = `${group}${second}${third}`;
  return (KOPPEN_LABELS as readonly string[]).includes(label)
    ? (label as KoppenLabel)
    : group === "C"
      ? "Cfb"
      : "Dfb";
}

/** The Frontier biome kind for a Koppen label at a height (metres above the sea). */
export function koppenKind(label: KoppenLabel, p: LandPoint): number {
  const shared = coldOrHigh(p);
  if (shared >= 0) return shared;
  switch (label) {
    case "Af":
    case "Am":
      return JUNGLE;
    case "Aw":
      return SAVANNA;
    case "BWh":
      return hotDesert(p.altM);
    case "BWk":
      return ROCK;
    case "BSh":
      return SCRUB;
    case "BSk":
      return GRASSLAND;
    case "Csa":
    case "Csb":
    case "Dsa":
    case "Dsb":
      return SCRUB;
    case "Csc":
    case "Cwc":
    case "Cfc":
    case "Dsc":
    case "Dsd":
    case "Dwc":
    case "Dwd":
    case "Dfc":
    case "Dfd":
      return TAIGA;
    case "ET":
      return TUNDRA;
    case "EF":
      return ICE;
    default:
      return FOREST;
  }
}

// ---- Shared finishing rules ---------------------------------------------------------------------------------

/** Kinds that need living plants. */
const VEGETATED = new Set([
  TUNDRA,
  TAIGA,
  FOREST,
  JUNGLE,
  GRASSLAND,
  SAVANNA,
  SCRUB,
  WETLAND,
  ALPINE,
]);
/** Of those, the ones that were wet and green: with no life they become wasteland, not clean rock. */
const WET_GREEN = new Set([TAIGA, FOREST, JUNGLE, GRASSLAND, SAVANNA, WETLAND]);

/**
 * The biosphere limit: with no life, or only microbes, land has no forests or grass. Plant kinds
 * become bare rock (dry or sparse ones) or wasteland (the ones that would have been lush); ice
 * and bare desert stay as they are.
 */
export function withBiosphere(biome: number, biosphere: "none" | "microbial" | "complex"): number {
  if (biosphere === "complex" || !VEGETATED.has(biome)) return biome;
  return WET_GREEN.has(biome) ? WASTELAND : ROCK;
}

/** Flat, low, wet or watered ground is marsh instead of what its climate alone gives. */
export function isWetland(p: LandPoint, flat: boolean, nearWater: boolean, biome: number): boolean {
  if (biome === ICE || biome === ALPINE || biome === TUNDRA) return false;
  if (!flat || p.altM >= WETLAND_ALT_M || p.tMean < 3) return false;
  // "Very wet" is relative to how thirsty the air is: twice what it could take, not just a lot.
  const thirst = 12 * petMonthMm(p.tMean);
  return (p.precip >= 800 && p.precip >= 2 * thirst) || (nearWater && p.precip >= 400);
}

/** The share of the sphere's area in each biome kind. They sum to 1. */
export function biomeShares(grid: Grid, classRaster: Raster): Record<BiomeKind, number> {
  const out = {} as Record<BiomeKind, number>;
  for (const k of BIOME_KINDS) out[k] = 0;
  let total = 0;
  for (let i = 0; i < grid.count; i++) {
    const k = BIOME_KINDS[classRaster[i]!];
    const a = grid.area[i]!;
    total += a;
    if (k) out[k] += a;
  }
  if (total > 0) for (const k of BIOME_KINDS) out[k] /= total;
  return out;
}

// ---- The stage -------------------------------------------------------------------------------------------

export const biomesStage: StageDef = {
  id: "biomes",
  number: 7,
  title: "Biomes",
  deps: ["height", "climate", "water"],
  optionalDeps: ["erosion"],
  built: true,
  mvp: true,
  inputsOf: (i) => ({
    settings: i.stages.biomes,
    biosphere: i.planet.biosphere,
    seaLevelM: i.planet.seaLevelM,
    radiusEarth: i.planet.radiusEarth,
  }),
  run: (ctx) => {
    const { grid } = ctx;
    const count = grid.count;
    const nbr = grid.nbr8;
    const sea = ctx.inputs.planet.seaLevelM;
    const biosphere = ctx.inputs.planet.biosphere;
    const model = ctx.inputs.stages.biomes.model;
    const height = heightsOf(ctx);
    const tMean = ctx.raster("climate.temp.mean");
    const tMinR = ctx.raster("climate.temp.min");
    const tMaxR = ctx.raster("climate.temp.max");
    const pAnnual = ctx.raster("climate.precip.annual");
    const lakeR = ctx.raster("water.lake");
    const riverR = ctx.raster("water.river");
    const toR = ctx.raster("water.to");
    const tMonth: Raster[] = [];
    const pMonth: Raster[] = [];
    if (model === "koppen") {
      for (let m = 1; m <= 12; m++) {
        tMonth.push(ctx.raster(monthLayerId("climate", "temp", m)));
        pMonth.push(ctx.raster(monthLayerId("climate", "precip", m)));
      }
    }
    const land = (i: number) => height[i]! > sea;

    // Cells beside a lake or at a river's mouth: marshes gather there.
    const wet = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      if (lakeR[i]) wet[i] = 1;
      if (riverR[i]) {
        const d = toR[i]!;
        if (d < 0 || !land(d)) {
          wet[i] = 1;
        }
      }
    }
    const nearWater = new Uint8Array(count);
    const slopeLimit = FLAT_SLOPE * grid.cellWidth * 6.371e6 * ctx.inputs.planet.radiusEarth;
    const flat = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      let near = wet[i]! && !lakeR[i] ? 1 : 0;
      let rise = 0;
      for (let k = 0; k < 8; k++) {
        const j = nbr[i * 8 + k]!;
        if (j === i) continue;
        if (wet[j]) near = 1;
        rise = Math.max(rise, Math.abs(height[j]! - height[i]!));
      }
      nearWater[i] = near;
      flat[i] = rise <= slopeLimit ? 1 : 0;
    }

    // How far each sea cell is from land, in rings, up to the coast band.
    const rings = Math.max(1, Math.round(COAST_BAND_RAD / grid.cellWidth));
    const ring = new Uint8Array(count);
    let frontier: number[] = [];
    for (let i = 0; i < count; i++) {
      if (land(i)) {
        ring[i] = 255;
        frontier.push(i);
      }
    }
    for (let r = 1; r <= rings; r++) {
      const next: number[] = [];
      for (const i of frontier) {
        for (let k = 0; k < 8; k++) {
          const j = nbr[i * 8 + k]!;
          if (j !== i && ring[j] === 0 && !land(j)) {
            ring[j] = r;
            next.push(j);
          }
        }
      }
      frontier = next;
    }

    const cls = new Uint8Array(count);
    const koppen = model === "koppen" ? new Uint8Array(count) : null;
    const t12 = new Float64Array(12);
    const p12 = new Float64Array(12);
    for (let i = 0; i < count; i++) {
      if (!land(i)) {
        if (tMaxR[i]! <= SEA_ICE_C) cls[i] = ICE;
        else if (ring[i]! > 0 && height[i]! > sea - SHELF_DEPTH_M) cls[i] = COAST;
        else cls[i] = OCEAN;
        continue;
      }
      const pt: LandPoint = {
        tMean: tMean[i]!,
        tMin: tMinR[i]!,
        tMax: tMaxR[i]!,
        precip: pAnnual[i]!,
        altM: height[i]! - sea,
      };
      let biome: number;
      if (koppen) {
        for (let m = 0; m < 12; m++) {
          t12[m] = tMonth[m]![i]!;
          p12[m] = pMonth[m]![i]!;
        }
        const label = koppenLabel(t12, p12, grid.lat[i]!);
        koppen[i] = koppenIndex(label);
        biome = koppenKind(label, pt);
      } else {
        biome = whittakerKind(pt);
      }
      if (isWetland(pt, flat[i] === 1, nearWater[i] === 1, biome)) biome = WETLAND;
      cls[i] = withBiosphere(biome, biosphere);
    }
    return {
      rasters: koppen ? { "biomes.class": cls, "biomes.koppen": koppen } : { "biomes.class": cls },
      features: [],
    };
  },
};
