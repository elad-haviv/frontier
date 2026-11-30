/**
 * Stage 10, life: the plants and creatures of the world, worked out from the ground, the climate,
 * the water and the biomes that are already there, and what the people of stage 11 will need from
 * them. Everything is deterministic from the world seed.
 *
 * Maps (see `lifeIds.ts`):
 *   life.vegetation    how thickly plants (land) and algae (sea) cover each cell, 0..1
 *   life.habitability  how well people can live there, 0..1               (read by Civilisations)
 *   life.crops         farming potential, 0..1                             (read by Civilisations)
 *   life.pasture       grazing potential, 0..1                             (read by Civilisations)
 *   life.range.<id>    where one species lives, 0 or 30..100
 *
 * Species: each is a point feature (`flora`, `grazer`, `predator`) with a stable id, and a range
 * layer of its own. The wizard picks kinds of creature the world can hold (a grass where it is
 * grassland, a reef hunter where the shelf is warm), makes several species of each with ranges of
 * their own, and places them in a food chain: producers where the plants grow, grazers where there
 * is something to graze, predators where there are grazers, on land and in the sea. A species
 * spreads from where it began, through ground it can live on, so two continents with the same
 * climate hold different species. The planet's gravity changes the build of each.
 *
 * The biosphere limits all of it, as in Resources: a world with no life, or only microbes, has no
 * complex species and almost no cover, and so no people either. Myth mode lifts the limit.
 *
 * By hand: the author adds species with conditions (`stages.life.custom`), which the wizard places
 * wherever they hold; and paints any species' range with the brush (a `brush` edit on its range
 * layer, kept through re-runs because the species' id is). Hidden, renamed and locked species work
 * as every other place does.
 */
import { BIOME_KINDS } from "@frontier/schema";
import { type Grid } from "../core/grid.ts";
import { fbm } from "../core/noise.ts";
import { type StageContext, type StageDef, listStages } from "../core/pipeline.ts";
import { type Vec3, clamp, hashText, makeRng, smoothstep } from "../core/util.ts";
import {
  type CustomSpecies,
  type Feature,
  type LifeRichness,
  type SpeciesHabitat,
  type SpeciesRole,
} from "../core/worldState.ts";
import {
  ALPINE,
  FOREST,
  GRASSLAND,
  ICE,
  JUNGLE,
  OCEAN,
  ROCK,
  SAND,
  SAVANNA,
  SCRUB,
  SEA_ICE_C,
  TAIGA,
  TUNDRA,
  WASTELAND,
  WETLAND,
  whittakerKind,
} from "./biomes.ts";
import { heightsOf, neighbourDistances } from "./erosion.ts";
import {
  CROPS_LAYER,
  HABITABILITY_LAYER,
  PASTURE_LAYER,
  PRESENT_FROM,
  type SpeciesKind,
  VEGETATION_LAYER,
  rangeLayer,
} from "./lifeIds.ts";
import { ARCHETYPES, type Archetype, type SeaZone, archetypeByKey } from "./lifeSpecies.ts";
import { speciesNames } from "./lifeNames.ts";

export * from "./lifeIds.ts";
export { ARCHETYPES, archetypeByKey };

/** Whether the planet can have complex life (plants and animals), or myth mode ignores that. */
export const hasComplexLife = (
  biosphere: "none" | "microbial" | "complex",
  mythMode: boolean,
): boolean => mythMode || biosphere === "complex";

const RICHNESS_SCALE: Record<LifeRichness, number> = { sparse: 0.8, normal: 1, lush: 1.15 };
/** How far into a species' reach a range may spread, and how marginal a cell may be: by richness. */
const RANGE_THRESHOLD: Record<LifeRichness, number> = { sparse: 0.26, normal: 0.18, lush: 0.13 };

/** The sea this deep (metres below the surface) is the shelf, the open sea, then the deep. */
export const SHELF_M = 200;
export const DEEP_M = 2500;
/** The least a range may cover to be worth a species, as a share of the planet's surface. */
const MIN_RANGE_SHARE = 0.0012;
/** The least share of the surface a kind of creature must have room for to be picked. */
const MIN_VIABLE_SHARE = 0.003;

/** What `lifeMaps` and `makeSpecies` read: plain rasters, so they can be tested without the pipeline. */
export interface LifeInput {
  grid: Grid;
  height: Float32Array;
  seaLevelM: number;
  radiusM: number;
  gravityG: number;
  biome: Uint8Array;
  tempMean: Float32Array;
  tempMin: Float32Array;
  tempMax: Float32Array;
  /** Mean temperature of each month (twelve rasters), or null when not known. */
  tempMonths: readonly Float32Array[] | null;
  precip: Float32Array;
  lake: Uint8Array;
  river: Uint8Array;
  /** Metres of silt laid down by erosion, when it has run. */
  deposited: Float32Array | null;
  biosphere: "none" | "microbial" | "complex";
  mythMode: boolean;
  richness: LifeRichness;
  /** How many species the wizard makes. */
  speciesCount: number;
  custom: readonly CustomSpecies[];
  /** The world seed plus the stage's own roll. */
  seed: number;
}

// ---- The ground the species live on -------------------------------------------------------------------

/** What each cell is for life: its biome (lifted to a climate-made one in myth mode), its medium, its depth. */
interface Surface {
  /** 0 land, 1 lake, 2 sea. */
  medium: Uint8Array;
  /** The biome of a land cell as life sees it. */
  eb: Uint8Array;
  /** Metres of water over a sea cell. */
  depth: Float32Array;
  /** 0 shelf, 1 open, 2 deep, 3 under sea ice (sea cells). */
  zone: Uint8Array;
  slope: Float32Array;
  /** The cell or a neighbour is a river (class 1 or more) or a lake. */
  wet: Uint8Array;
  /** A land cell with sea next to it. */
  coast: Uint8Array;
}

const ZONES: readonly SeaZone[] = ["shelf", "open", "deep", "ice"];

function surfaceOf(input: LifeInput): Surface {
  const g = input.grid;
  const n = g.count;
  const sea = input.seaLevelM;
  const medium = new Uint8Array(n);
  const eb = new Uint8Array(n);
  const depth = new Float32Array(n);
  const zone = new Uint8Array(n);
  const lift = input.mythMode && input.biosphere !== "complex";
  for (let i = 0; i < n; i++) {
    if (input.height[i]! <= sea) {
      medium[i] = 2;
      depth[i] = sea - input.height[i]!;
      zone[i] =
        input.tempMax[i]! <= SEA_ICE_C ? 3 : depth[i]! < SHELF_M ? 0 : depth[i]! < DEEP_M ? 1 : 2;
      eb[i] = OCEAN;
      continue;
    }
    medium[i] = input.lake[i] ? 1 : 0;
    let b = input.biome[i]!;
    if (lift && (b === WASTELAND || b === ROCK)) {
      // Myth mode on a lifeless world: the biomes were made bare, so read the climate instead.
      b = whittakerKind({
        tMean: input.tempMean[i]!,
        tMin: input.tempMin[i]!,
        tMax: input.tempMax[i]!,
        precip: input.precip[i]!,
        altM: input.height[i]! - sea,
      });
    }
    eb[i] = b;
  }
  const nd = neighbourDistances(g, input.radiusM);
  const slope = new Float32Array(n);
  const wet = new Uint8Array(n);
  const coast = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    let w = input.river[i]! > 0 || input.lake[i]! > 0 ? 1 : 0;
    let c = 0;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (j === i) continue;
      m = Math.max(m, Math.abs(input.height[i]! - input.height[j]!) / nd[i * 8 + k]!);
      if (input.river[j]! > 0 || input.lake[j]! > 0) w = 1;
      if (medium[j] === 2 && medium[i] !== 2) c = 1;
    }
    slope[i] = m;
    wet[i] = w;
    coast[i] = c;
  }
  return { medium, eb, depth, zone, slope, wet, coast };
}

// ---- Plants, and what people need --------------------------------------------------------------------

/** How much of the ground each biome's plants cover at best. */
const COVER: Record<number, number> = {
  [JUNGLE]: 1,
  [FOREST]: 0.85,
  [WETLAND]: 0.8,
  [TAIGA]: 0.6,
  [GRASSLAND]: 0.55,
  [SAVANNA]: 0.5,
  [SCRUB]: 0.3,
  [TUNDRA]: 0.22,
  [ALPINE]: 0.16,
  [ROCK]: 0.05,
  [SAND]: 0.03,
  [WASTELAND]: 0.02,
  [ICE]: 0,
};
/** How good the soil of each biome is for crops. */
const SOIL: Record<number, number> = {
  [GRASSLAND]: 1,
  [FOREST]: 0.8,
  [SAVANNA]: 0.6,
  [JUNGLE]: 0.5,
  [WETLAND]: 0.45,
  [SCRUB]: 0.35,
  [TAIGA]: 0.25,
  [ALPINE]: 0.1,
  [TUNDRA]: 0.05,
  [SAND]: 0.04,
  [ROCK]: 0.03,
};
/** How much of each biome is grass or low plants that stock can graze. */
const GRAZING: Record<number, number> = {
  [GRASSLAND]: 1,
  [SAVANNA]: 0.9,
  [SCRUB]: 0.5,
  [ALPINE]: 0.45,
  [WETLAND]: 0.3,
  [FOREST]: 0.3,
  [TUNDRA]: 0.25,
  [TAIGA]: 0.1,
  [JUNGLE]: 0.05,
  [SAND]: 0.03,
  [ROCK]: 0.03,
};

/** Net primary production, grams of dry matter a square metre a year, by the Miami model. */
export function netPrimaryProduction(tempC: number, rainMm: number): number {
  const t = clamp(tempC, -20, 40);
  const byTemp = 3000 / (1 + Math.exp(1.315 - 0.119 * t));
  const byRain = 3000 * (1 - Math.exp(-0.000664 * Math.max(0, rainMm)));
  return Math.min(byTemp, byRain);
}

export interface LifeMaps {
  vegetation: Float32Array;
  habitability: Float32Array;
  crops: Float32Array;
  pasture: Float32Array;
}

/** The four maps of the whole world. All 0..1, all zero where the planet's life cannot make them. */
export function lifeMaps(input: LifeInput, surface: Surface = surfaceOf(input)): LifeMaps {
  const g = input.grid;
  const n = g.count;
  const { medium, eb, depth, zone, slope, wet, coast } = surface;
  const complex = hasComplexLife(input.biosphere, input.mythMode);
  const vegetation = new Float32Array(n);
  const habitability = new Float32Array(n);
  const crops = new Float32Array(n);
  const pasture = new Float32Array(n);
  const scale = RICHNESS_SCALE[input.richness];
  if (input.biosphere === "none" && !input.mythMode) {
    return { vegetation, habitability, crops, pasture };
  }
  if (!complex) {
    // Microbes: a thin film in the shallow sea and on lake beds, hardly anything on land.
    for (let i = 0; i < n; i++) {
      vegetation[i] =
        medium[i] === 2 && zone[i] === 0
          ? 0.1
          : medium[i] === 1
            ? 0.08
            : medium[i] === 2
              ? 0.03
              : 0.015;
    }
    return { vegetation, habitability, crops, pasture };
  }

  const months = input.tempMonths;
  for (let i = 0; i < n; i++) {
    const t = input.tempMean[i]!;
    // ---- The sea: algae, richest on the shelf and in cold water.
    if (medium[i] === 2) {
      if (zone[i] === 3) {
        vegetation[i] = 0.08 * scale;
        continue;
      }
      const base = zone[i] === 0 ? 0.62 : depth[i]! < 1000 ? 0.3 : 0.17;
      const cold = clamp((20 - t) / 20, 0, 1);
      vegetation[i] = clamp(base * (0.8 + 0.5 * cold) * scale, 0, 1);
      continue;
    }
    // ---- Lakes: a little water plant, nothing to farm or graze, a place to live by.
    if (medium[i] === 1) {
      vegetation[i] = 0.25 * scale;
      habitability[i] = 0.12;
      continue;
    }
    const b = eb[i]!;
    const npp = netPrimaryProduction(t, input.precip[i]!);
    const prod = clamp(npp / 2200, 0, 1);
    vegetation[i] = clamp((COVER[b] ?? 0.1) * (0.55 + 0.45 * prod) * scale, 0, 1);

    // The months warm enough to grow things (5 deg C or more).
    let warm = 0;
    if (months) {
      for (let m = 0; m < 12; m++) if (months[m]![i]! >= 5) warm++;
    } else {
      const span = Math.max(1, input.tempMax[i]! - input.tempMin[i]!);
      warm = Math.round(12 * clamp((input.tempMax[i]! - 5) / span, 0, 1));
    }
    const alt = input.height[i]! - input.seaLevelM;
    const flat = 1 - smoothstep(slope[i]! / 0.004);
    const low = 1 - smoothstep((alt - 1500) / 2000);
    const rain = input.precip[i]!;
    if (b === ICE) continue;

    // ---- Crops: a long enough warm season, water, good soil, level ground, not too high.
    const season = smoothstep((warm - 2) / 5);
    const rained = smoothstep((rain - 250) / 550);
    const irrigated = wet[i] && rain > 100 ? 0.75 : 0;
    const water = Math.max(rained, irrigated) * (rain > 3500 ? 0.85 : 1);
    const silt = input.deposited ? 0.35 * smoothstep(input.deposited[i]! / 30) : 0;
    const plain = input.river[i]! > 0 ? 0.2 * flat : 0;
    const soil = clamp((SOIL[b] ?? 0.05) + silt + plain, 0, 1);
    const hot = input.tempMax[i]! > 38 ? 0.6 : 1;
    const farm = clamp(season * water * soil * (0.25 + 0.75 * flat) * low * hot * scale, 0, 1);
    crops[i] = farm;

    // ---- Pasture: grass or low plants, a warm enough season, some rain, stock can climb a little.
    const grazeSeason = smoothstep((warm - 1) / 4);
    const grazeWater = smoothstep((rain - 150) / 400);
    const high = 1 - smoothstep((alt - 3500) / 1500);
    const graze = clamp(
      (GRAZING[b] ?? 0.05) *
        grazeSeason *
        Math.max(grazeWater, wet[i] ? 0.6 : 0) *
        (0.5 + 0.5 * flat) *
        high *
        scale,
      0,
      1,
    );
    pasture[i] = graze;

    // ---- People: water to drink, a mild year, food (crops, stock or the shore), and level, low ground.
    const fresh = Math.max(smoothstep((rain - 200) / 500), wet[i] ? 0.95 : 0);
    const comfort = Math.exp(-(((t - 14) / 16) ** 2));
    const extreme = input.tempMax[i]! > 40 || input.tempMin[i]! < -35 ? 0.5 : 1;
    const food = Math.max(farm, 0.8 * graze, coast[i] ? 0.5 : 0);
    const terrain = (0.4 + 0.6 * flat) * (1 - 0.9 * smoothstep((alt - 2200) / 2500));
    habitability[i] = clamp(
      (0.9 * comfort * extreme * (0.25 + 0.75 * fresh) * (0.2 + 0.8 * food) * terrain) / 0.9,
      0,
      1,
    );
  }
  return { vegetation, habitability, crops, pasture };
}

// ---- Body build: gravity ----------------------------------------------------------------------------------

export interface Build {
  /** Height of a plant, length of an animal, metres, at this planet's gravity. */
  sizeM: number;
  /** The same at Earth's gravity, for comparison. */
  sizeAt1gM: number;
  /** Kilograms (animals; 0 for plants). */
  massKg: number;
  /** How thick the limbs and trunks are against an Earth build: 1 is the same. */
  stoutness: number;
  /** In words. */
  build: string;
}

const sig2 = (v: number): number => (v === 0 ? 0 : Number(v.toPrecision(2)));

/**
 * What a creature of this archetype looks like under this gravity. Heavier pull makes everything
 * shorter and stouter (limbs and trunks must carry the weight): lengths go as g^-0.33 for
 * animals and g^-0.5 for plants, and mass keeps more bone and wood per length, as g^0.25. In the sea
 * the water holds the body up, so the effect is a quarter as strong. Light pull does the reverse.
 */
export function bodyFor(
  arch: Pick<Archetype, "body" | "sizeM" | "massKg" | "habitat">,
  gravityG: number,
): Build {
  const g = clamp(gravityG, 0.1, 8);
  const buoy = arch.habitat === "sea" ? 0.25 : 1;
  const lengthPow = (arch.body === "plant" ? -0.5 : -0.33) * buoy;
  const lengthK = Math.pow(g, lengthPow);
  const stoutness = Math.pow(g, 0.5 * buoy);
  const sizeM = arch.sizeM * lengthK;
  const massKg =
    arch.body === "animal" ? arch.massKg * Math.pow(lengthK, 3) * Math.pow(g, 0.25 * buoy) : 0;
  const s = stoutness;
  const build =
    s < 0.75
      ? "tall and slender"
      : s < 0.92
        ? "slender"
        : s <= 1.12
          ? "of an Earth-like build"
          : s <= 1.4
            ? "stocky"
            : "squat and heavily built";
  return {
    sizeM: sig2(sizeM),
    sizeAt1gM: sig2(arch.sizeM),
    massKg: sig2(massKg),
    stoutness: Number(stoutness.toFixed(2)),
    build,
  };
}

// ---- Species --------------------------------------------------------------------------------------------------

/** A species the stage made: its feature, and its range as a raster. */
export interface Species {
  id: string;
  role: SpeciesRole;
  habitat: SpeciesHabitat;
  feature: Feature;
  range: Uint8Array;
}

const KIND_OF_ROLE: Record<SpeciesRole, SpeciesKind> = {
  producer: "flora",
  grazer: "grazer",
  predator: "predator",
};

/** 1 inside [lo, hi], falling to 0 over `margin` outside it. */
const fit = (x: number, lo: number, hi: number, margin: number): number =>
  x >= lo && x <= hi ? 1 : clamp(1 - (x < lo ? lo - x : x - hi) / Math.max(1e-6, margin), 0, 1);

const biomeWord = (b: number): string => (BIOME_KINDS[b] ?? "ground").replace(/-/g, " ");
const ZONE_WORDS: Record<SeaZone, string> = {
  shelf: "shallow shelf seas",
  open: "the open sea",
  deep: "the deep ocean",
  ice: "the waters under sea ice",
};
const list = (items: string[]): string =>
  items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** How suited each cell is to a kind of creature at its plainest (no jitter): for picking kinds. */
function suitability(
  arch: Archetype,
  input: LifeInput,
  s: Surface,
  affinity: Readonly<Record<number, number>> | null,
  jitter: { dt: number; rain: number },
  out: Float32Array,
): void {
  const n = input.grid.count;
  const [t0, t1] = arch.tempC;
  const rain = arch.rainMm;
  for (let i = 0; i < n; i++) {
    const m = s.medium[i]!;
    if (arch.habitat === "sea") {
      if (m !== 2) {
        out[i] = 0;
        continue;
      }
      const z = arch.zones?.[ZONES[s.zone[i]!]!] ?? 0;
      out[i] = z * fit(input.tempMean[i]!, t0 + jitter.dt, t1 + jitter.dt, 4);
    } else {
      if (m !== 0) {
        out[i] = 0;
        continue;
      }
      const a = (affinity ?? arch.biomes ?? {})[s.eb[i]!] ?? 0;
      if (a <= 0) {
        out[i] = 0;
        continue;
      }
      let v = a * fit(input.tempMean[i]!, t0 + jitter.dt, t1 + jitter.dt, 5);
      if (rain && v > 0) {
        const lo = rain[0] * jitter.rain;
        const hi = rain[1] * jitter.rain;
        v *= fit(input.precip[i]!, lo, hi, 0.3 * (hi - lo) + 60);
      }
      out[i] = v;
    }
  }
}

const speciesIdOf = (seed: number, key: string, variant: number): string =>
  `sp-${hashText(`${seed}|${key}|${variant}`).slice(0, 8)}`;

/** Splits `total` over the shares (largest remainder), so the counts add up. */
function split(total: number, shares: readonly number[]): number[] {
  const sum = shares.reduce((a, b) => a + b, 0) || 1;
  const raw = shares.map((s) => (total * s) / sum);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, f: r - Math.floor(r) }))
    .sort((a, b) => b.f - a.f || a.i - b.i);
  for (const o of order) {
    if (left <= 0) break;
    out[o.i] = out[o.i]! + 1;
    left--;
  }
  return out;
}

/** The species of the world: made ones, then the author's. Ranges are in the order of `species`. */
export function makeSpecies(
  input: LifeInput,
  maps: LifeMaps,
  surface: Surface = surfaceOf(input),
): Species[] {
  if (!hasComplexLife(input.biosphere, input.mythMode)) return [];
  const g = input.grid;
  const n = g.count;
  const R_KM = input.radiusM / 1000;
  const total = 4 * Math.PI;
  const tIn = RANGE_THRESHOLD[input.richness];
  const out: Species[] = [];

  // How much room the planet has for each kind of creature.
  const scratch = new Float32Array(n);
  const room = new Map<string, number>();
  for (const a of ARCHETYPES) {
    suitability(a, input, surface, null, { dt: 0, rain: 1 }, scratch);
    let area = 0;
    for (let i = 0; i < n; i++)
      if (scratch[i]! >= tIn) area += g.area[i]! * Math.min(1, scratch[i]!);
    room.set(a.key, area / total);
  }

  // How many of each: sea in proportion to the sea, producers the most, predators the fewest.
  let seaArea = 0;
  for (let i = 0; i < n; i++) if (surface.medium[i] === 2) seaArea += g.area[i]!;
  const seaShare = clamp((seaArea / total) * 0.8, 0.12, 0.5);
  const wanted = Math.max(0, Math.round(input.speciesCount));
  const roles: SpeciesRole[] = ["producer", "grazer", "predator"];
  const roleShare = [0.4, 0.33, 0.27];
  const habitats: { h: SpeciesHabitat; share: number }[] = [
    { h: "land", share: 1 - seaShare },
    { h: "sea", share: seaShare },
  ];
  const usable = (h: SpeciesHabitat) =>
    ARCHETYPES.some((a) => a.habitat === h && (room.get(a.key) ?? 0) >= MIN_VIABLE_SHARE);
  const present = habitats.filter((x) => usable(x.h));
  const perHabitat = split(
    wanted,
    present.map((x) => x.share),
  );

  const uses = new Map<string, number>();
  const covered = new Map<string, Uint8Array>();
  // How many grazers live in each cell (and next to it), by habitat: what predators need.
  const grazers: Record<SpeciesHabitat, Uint8Array> = {
    land: new Uint8Array(n),
    sea: new Uint8Array(n),
  };
  const s = new Float32Array(n);
  const queue = new Int32Array(n);
  const seen = new Uint8Array(n);
  const noise = new Float32Array(n);

  /** One species of this kind, or null when the world has no corner big enough for it. */
  const build = (arch: Archetype, variant: number): Species | null => {
    const id = speciesIdOf(input.seed, arch.key, variant);
    const sr = makeRng(input.seed, "life", "species", id);
    // This species' own climate, a little off its kind's, and its own taste in biomes.
    const jitter = { dt: sr.range(-2.5, 2.5), rain: sr.range(0.85, 1.2) };
    const affinity: Record<number, number> = {};
    for (const [b, a] of Object.entries(arch.biomes ?? {})) {
      const drop = a < 0.5 && sr.next() < 0.35;
      affinity[Number(b)] = drop ? 0 : a * sr.range(0.75, 1);
    }
    suitability(arch, input, surface, affinity, jitter, s);
    // Patchy: low-frequency noise, so no range is a perfect copy of the climate.
    const nseed = Math.floor(sr.next() * 1e6);
    for (let i = 0; i < n; i++) {
      if (s[i]! <= 0) continue;
      const nz = fbm("simplex", g.x[i]! * 2.2, g.y[i]! * 2.2, g.z[i]! * 2.2, nseed, 2, 2, 0.5);
      noise[i] = nz;
      s[i] = s[i]! * (0.82 + 0.18 * clamp(nz * 0.5 + 0.5, 0, 1));
    }
    // The food chain: something to eat.
    const sea = arch.habitat === "sea";
    for (let i = 0; i < n; i++) {
      if (s[i]! <= 0) continue;
      if (arch.role === "grazer") s[i] = s[i]! * smoothstep((maps.vegetation[i]! - 0.03) / 0.15);
      else if (arch.role === "predator") {
        let prey = grazers[arch.habitat][i]!;
        for (let k = 0; k < 8 && prey === 0; k++) {
          const j = g.nbr8[i * 8 + k]!;
          if (j !== i) prey = grazers[arch.habitat][j]!;
        }
        s[i] = s[i]! * (prey > 0 ? 1 : 0);
      } else if (!sea) s[i] = s[i]! * smoothstep((maps.vegetation[i]! - 0.02) / 0.1);
    }

    const cover = covered.get(arch.key) ?? new Uint8Array(n);
    const range = new Uint8Array(n);
    let origin = -1;
    for (let attempt = 0; attempt < 4 && origin < 0; attempt++) {
      // Where it began: the best place nobody of its kind has taken, nudged by chance.
      let best = -1;
      let bestScore = 0;
      for (let i = 0; i < n; i++) {
        if (s[i]! < tIn) continue;
        const score =
          s[i]! * (1 - 0.65 * Math.min(1, cover[i]!)) * (0.8 + 0.2 * (noise[i]! * 0.5 + 0.5));
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
      if (best < 0) break;
      const reach = arch.reach * sr.range(0.75, 1.25);
      const cosR = Math.cos(Math.min(Math.PI, reach));
      const cx = g.x[best]!;
      const cy = g.y[best]!;
      const cz = g.z[best]!;
      const within = (j: number) => g.x[j]! * cx + g.y[j]! * cy + g.z[j]! * cz >= cosR;
      const tmp = new Uint8Array(n);
      let tmpArea = 0;
      if (arch.roams) {
        for (let j = 0; j < n; j++) {
          if (s[j]! >= tIn && within(j)) {
            tmp[j] = 1;
            tmpArea += g.area[j]!;
          }
        }
      } else {
        seen.fill(0);
        let head = 0;
        let tail = 0;
        queue[tail++] = best;
        seen[best] = 1;
        while (head < tail) {
          const i = queue[head++]!;
          tmp[i] = 1;
          tmpArea += g.area[i]!;
          for (let k = 0; k < 8; k++) {
            const j = g.nbr8[i * 8 + k]!;
            if (j === i || seen[j] || s[j]! < tIn || !within(j)) continue;
            seen[j] = 1;
            queue[tail++] = j;
          }
        }
      }
      if (tmpArea / total >= MIN_RANGE_SHARE) {
        origin = best;
        for (let j = 0; j < n; j++) if (tmp[j]) range[j] = Math.round(30 + 70 * clamp(s[j]!, 0, 1));
      } else {
        // Too small a corner: rule it out and try the next best place.
        for (let j = 0; j < n; j++) if (tmp[j]) s[j] = 0;
      }
    }
    if (origin < 0) return null;
    for (let i = 0; i < n; i++)
      if (range[i]! >= PRESENT_FROM) cover[i] = Math.min(250, cover[i]! + 1);
    covered.set(arch.key, cover);
    if (arch.role === "grazer") {
      for (let i = 0; i < n; i++) if (range[i]! >= PRESENT_FROM) grazers[arch.habitat][i] = 1;
    }
    return {
      id,
      role: arch.role,
      habitat: arch.habitat,
      range,
      feature: speciesFeature({ input, surface, id, arch, origin, range, radiusKm: R_KM }),
    };
  };

  // In the order of the food chain, so a grazer can look for plants and a predator for grazers.
  for (const role of roles) {
    present.forEach((hab, hi) => {
      const count = split(perHabitat[hi]!, roleShare)[roles.indexOf(role)]!;
      const pool = ARCHETYPES.filter(
        (a) => a.habitat === hab.h && a.role === role && (room.get(a.key) ?? 0) >= MIN_VIABLE_SHARE,
      );
      const pick = makeRng(input.seed, "life", "pick", hab.h, role);
      // The biggest ecosystems are always there (the first half, roomiest first); the rest are
      // chosen by chance, the roomier likelier, a kind already picked less so.
      const byRoom = [...pool].sort(
        (a, b) => room.get(b.key)! - room.get(a.key)! || (a.key < b.key ? -1 : 1),
      );
      const sure = Math.ceil(count / 2);
      const failed = new Set<string>();
      let made = 0;
      for (let k = 0; made < count && k < count + pool.length; k++) {
        const open = pool.filter((a) => !failed.has(a.key));
        if (open.length === 0) break;
        // A kind that spreads everywhere is made once, unless nothing else is left.
        const fresh = open.filter((a) => !(a.roams && (uses.get(a.key) ?? 0) >= 1));
        const from = fresh.length > 0 ? fresh : open;
        let chosen = from[0]!;
        if (made < sure) {
          chosen = byRoom.find((a) => from.includes(a) && (uses.get(a.key) ?? 0) === 0) ?? chosen;
        } else {
          const weights = from.map(
            (a) => Math.sqrt(room.get(a.key)!) / (1 + 2.5 * (uses.get(a.key) ?? 0) ** 1.5),
          );
          const sum = weights.reduce((x, y) => x + y, 0);
          let r = pick.next() * sum;
          chosen = from[from.length - 1]!;
          for (let q = 0; q < from.length; q++) {
            r -= weights[q]!;
            if (r <= 0) {
              chosen = from[q]!;
              break;
            }
          }
        }
        const variant = uses.get(chosen.key) ?? 0;
        const made1 = build(chosen, variant);
        if (!made1) {
          failed.add(chosen.key);
          continue;
        }
        uses.set(chosen.key, variant + 1);
        out.push(made1);
        made++;
      }
    });
  }

  // The author's own species: wherever their conditions hold.
  for (const c of input.custom) out.push(customSpecies(input, surface, c, R_KM));
  addFoodChain(out, g);
  nameSpecies(out, input.seed);
  return out;
}

/** Gives every made species a two-word name in `props.name` (the author's own are theirs to name). */
function nameSpecies(all: Species[], seed: number): void {
  const items = all
    .filter((sp) => sp.feature.props["custom"] !== true)
    .map((sp) => ({ id: sp.id, form: String(sp.feature.props["form"] ?? sp.role) }));
  const names = speciesNames(seed, items);
  for (const sp of all) {
    const name = names.get(sp.id);
    if (name) sp.feature.props["name"] = name;
  }
}

interface FeatureArgs {
  input: LifeInput;
  surface: Surface;
  id: string;
  arch: Archetype;
  origin: number;
  range: Uint8Array;
  radiusKm: number;
}

/** What a range says about itself: its area, and the climate and biomes it holds. */
function rangeFacts(input: LifeInput, surface: Surface, range: Uint8Array, sea: boolean) {
  const g = input.grid;
  let area = 0;
  const temps: number[] = [];
  const rains: number[] = [];
  const byBiome = new Map<number, number>();
  const byZone = new Map<number, number>();
  for (let i = 0; i < g.count; i++) {
    if (range[i]! < PRESENT_FROM) continue;
    area += g.area[i]!;
    temps.push(input.tempMean[i]!);
    if (sea) byZone.set(surface.zone[i]!, (byZone.get(surface.zone[i]!) ?? 0) + g.area[i]!);
    else {
      rains.push(input.precip[i]!);
      byBiome.set(surface.eb[i]!, (byBiome.get(surface.eb[i]!) ?? 0) + g.area[i]!);
    }
  }
  const q = (xs: number[], f: number) => {
    if (xs.length === 0) return 0;
    const s2 = [...xs].sort((a, b) => a - b);
    return s2[Math.min(s2.length - 1, Math.floor(f * s2.length))]!;
  };
  const top = (m: Map<number, number>) =>
    [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .filter(([, a], k) => k === 0 || a >= area * 0.12)
      .slice(0, 3)
      .map(([k]) => k);
  return {
    area,
    tempLo: Math.round(q(temps, 0.05)),
    tempHi: Math.round(q(temps, 0.95)),
    rainLo: Math.round(q(rains, 0.05) / 50) * 50,
    rainHi: Math.round(q(rains, 0.95) / 50) * 50,
    biomes: top(byBiome),
    zones: top(byZone),
  };
}

function whereWords(input: LifeInput, surface: Surface, range: Uint8Array, sea: boolean): string {
  const f = rangeFacts(input, surface, range, sea);
  if (f.area === 0) return "no place in this world suits it";
  const places = sea
    ? list(f.zones.map((z) => ZONE_WORDS[ZONES[z]!]))
    : list(f.biomes.map(biomeWord));
  const climate = `${f.tempLo} to ${f.tempHi} °C${sea ? "" : `, ${f.rainLo.toLocaleString("en")} to ${f.rainHi.toLocaleString("en")} mm of rain a year`}`;
  return `lives in ${places}, where the year averages ${climate}`;
}

function speciesFeature(a: FeatureArgs): Feature {
  const { input, surface, id, arch, origin, range } = a;
  const g = input.grid;
  const sea = arch.habitat === "sea";
  const build = bodyFor(arch, input.gravityG);
  const facts = rangeFacts(input, surface, range, sea);
  const position: Vec3 = [g.x[origin]!, g.y[origin]!, g.z[origin]!];
  return {
    id,
    kind: KIND_OF_ROLE[arch.role],
    stage: "life",
    geom: "point",
    position,
    props: {
      species: true,
      idFixed: true,
      archetype: arch.key,
      role: arch.role,
      habitat: arch.habitat,
      form: arch.form,
      sizeM: build.sizeM,
      sizeAt1gM: build.sizeAt1gM,
      ...(build.massKg > 0 ? { massKg: build.massKg } : {}),
      build: build.build,
      stoutness: build.stoutness,
      eats: arch.eats,
      ...(arch.domesticable ? { domesticable: true } : {}),
      areaKm2: Math.round((facts.area * a.radiusKm * a.radiusKm) / 100) * 100,
      reasons: whereWords(input, surface, range, sea),
      layer: rangeLayer(id),
      origin: "native",
    },
  };
}

/** The author's species: every cell where the conditions hold. */
function customSpecies(
  input: LifeInput,
  surface: Surface,
  c: CustomSpecies,
  radiusKm: number,
): Species {
  const g = input.grid;
  const n = g.count;
  const sea = c.habitat === "sea";
  const range = new Uint8Array(n);
  const lo = Math.min(c.tempMinC, c.tempMaxC);
  const hi = Math.max(c.tempMinC, c.tempMaxC);
  const rlo = Math.min(c.rainMinMm, c.rainMaxMm);
  const rhi = Math.max(c.rainMinMm, c.rainMaxMm);
  const wantBiomes = new Set(c.biomes);
  // Where it would be if the biomes did not matter, for a place to put it when nothing fits.
  let bestOff = -1;
  let bestOffScore = -1;
  for (let i = 0; i < n; i++) {
    const m = surface.medium[i]!;
    if (sea ? m !== 2 : m !== 0) continue;
    const t = input.tempMean[i]!;
    const tOk = t >= lo && t <= hi;
    const rOk = sea || (input.precip[i]! >= rlo && input.precip[i]! <= rhi);
    const bOk = sea || wantBiomes.size === 0 || wantBiomes.has(surface.eb[i]!);
    if (tOk && rOk && bOk) range[i] = 100;
    const score =
      (tOk ? 1 : 0) +
      (rOk ? 1 : 0) +
      (bOk ? 1 : 0) +
      0.001 * (1 - Math.abs(t - (lo + hi) / 2) / 100);
    if (score > bestOffScore) {
      bestOffScore = score;
      bestOff = i;
    }
  }
  // Anchor: the cell of its range nearest the middle of it, else the best near miss.
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (let i = 0; i < n; i++) {
    if (!range[i]) continue;
    sx += g.x[i]! * g.area[i]!;
    sy += g.y[i]! * g.area[i]!;
    sz += g.z[i]! * g.area[i]!;
  }
  let origin = bestOff >= 0 ? bestOff : 0;
  if (sx !== 0 || sy !== 0 || sz !== 0) {
    const len = Math.hypot(sx, sy, sz) || 1;
    let bestD = -2;
    for (let i = 0; i < n; i++) {
      if (!range[i]) continue;
      const d = (g.x[i]! * sx + g.y[i]! * sy + g.z[i]! * sz) / len;
      if (d > bestD) {
        bestD = d;
        origin = i;
      }
    }
  }
  const facts = rangeFacts(input, surface, range, sea);
  const base: Pick<Archetype, "body" | "sizeM" | "massKg" | "habitat"> = {
    body: c.role === "producer" ? "plant" : "animal",
    sizeM: c.role === "producer" ? 2 : c.role === "grazer" ? 1.2 : 1.6,
    massKg: c.role === "producer" ? 0 : c.role === "grazer" ? 150 : 90,
    habitat: c.habitat,
  };
  const build = bodyFor(base, input.gravityG);
  const position: Vec3 = [g.x[origin]!, g.y[origin]!, g.z[origin]!];
  return {
    id: c.id,
    role: c.role,
    habitat: c.habitat,
    range,
    feature: {
      id: c.id,
      kind: KIND_OF_ROLE[c.role],
      stage: "life",
      geom: "point",
      position,
      props: {
        species: true,
        idFixed: true,
        custom: true,
        role: c.role,
        habitat: c.habitat,
        form: c.role === "producer" ? "plant" : c.role === "grazer" ? "grazer" : "predator",
        build: build.build,
        stoutness: build.stoutness,
        areaKm2: Math.round((facts.area * radiusKm * radiusKm) / 100) * 100,
        reasons: sea
          ? `lives where the sea averages ${lo} to ${hi} °C`
          : `lives where the year averages ${lo} to ${hi} °C, with ${rlo.toLocaleString("en")} to ${rhi.toLocaleString("en")} mm of rain${wantBiomes.size ? ` in ${list([...wantBiomes].map(biomeWord))}` : ""}`,
        layer: rangeLayer(c.id),
        origin: c.origin,
        ...(c.originNote ? { originNote: c.originNote } : {}),
        ...(facts.area === 0 ? { empty: true } : {}),
      },
    },
  };
}

/** What each grazer and predator eats: the species of the link below whose ranges lie under its own. */
function addFoodChain(all: Species[], g: Grid): void {
  const areaOf = (r: Uint8Array, within?: Uint8Array): number => {
    let a = 0;
    for (let i = 0; i < g.count; i++) {
      if (r[i]! >= PRESENT_FROM && (!within || within[i]! >= PRESENT_FROM)) a += g.area[i]!;
    }
    return a;
  };
  for (const sp of all) {
    if (sp.role === "producer") continue;
    const below: SpeciesRole = sp.role === "grazer" ? "producer" : "grazer";
    const mine = areaOf(sp.range);
    if (mine === 0) continue;
    const eats = all
      .filter((o) => o.role === below && o.habitat === sp.habitat)
      .map((o) => ({ id: o.id, share: areaOf(sp.range, o.range) / mine }))
      .sort((a, b) => b.share - a.share || (a.id < b.id ? -1 : 1));
    // The ones it shares much of its range with; failing that, the one it shares most with.
    const chosen = eats.filter((o) => o.share >= 0.3).slice(0, 3);
    if (chosen.length === 0 && eats[0] && eats[0].share >= 0.05) chosen.push(eats[0]);
    if (chosen.length > 0) sp.feature.props["eatsIds"] = chosen.map((o) => o.id);
  }
}

// ---- The stage ---------------------------------------------------------------------------------------------------

const stub = listStages().find((d) => d.id === "life");

export const lifeStage: StageDef = {
  id: "life",
  number: stub?.number ?? 10,
  title: stub?.title ?? "Life",
  mvp: stub?.mvp ?? false,
  built: true,
  deps: ["height", "climate", "water", "biomes"],
  optionalDeps: ["erosion"],
  inputsOf: (i) => ({
    richness: i.stages.life.richness,
    species: Math.round(i.stages.life.species),
    seedOffset: i.stages.life.seedOffset,
    custom: i.stages.life.custom,
    biosphere: i.planet.biosphere,
    mythMode: i.mythMode,
    gravityG: i.planet.gravityG,
    seaLevelM: i.planet.seaLevelM,
    radiusEarth: i.planet.radiusEarth,
  }),
  run: (ctx: StageContext) => {
    ctx.progress(0, "Reading the world");
    const p = ctx.inputs.planet;
    const s = ctx.inputs.stages.life;
    const eroded = ctx.has("erosion");
    const months: Float32Array[] = [];
    for (let m = 1; m <= 12; m++) {
      months.push(ctx.raster(`climate.temp.${String(m).padStart(2, "0")}`) as Float32Array);
    }
    const input: LifeInput = {
      grid: ctx.grid,
      height: heightsOf(ctx),
      seaLevelM: p.seaLevelM,
      radiusM: 6.371e6 * p.radiusEarth,
      gravityG: p.gravityG,
      biome: ctx.raster("biomes.class") as Uint8Array,
      tempMean: ctx.raster("climate.temp.mean") as Float32Array,
      tempMin: ctx.raster("climate.temp.min") as Float32Array,
      tempMax: ctx.raster("climate.temp.max") as Float32Array,
      tempMonths: months,
      precip: ctx.raster("climate.precip.annual") as Float32Array,
      lake: ctx.raster("water.lake") as Uint8Array,
      river: ctx.raster("water.river") as Uint8Array,
      deposited: eroded ? (ctx.raster("erosion.deposited") as Float32Array) : null,
      biosphere: p.biosphere,
      mythMode: ctx.inputs.mythMode,
      richness: s.richness,
      speciesCount: s.species,
      custom: s.custom,
      seed: ctx.inputs.seed + s.seedOffset,
    };
    const surface = surfaceOf(input);
    const maps = lifeMaps(input, surface);
    ctx.throwIfCancelled();
    ctx.progress(0.4, "Placing the species");
    const species = makeSpecies(input, maps, surface);
    const rasters: Record<string, Float32Array | Uint8Array> = {
      [VEGETATION_LAYER]: maps.vegetation,
      [HABITABILITY_LAYER]: maps.habitability,
      [CROPS_LAYER]: maps.crops,
      [PASTURE_LAYER]: maps.pasture,
    };
    for (const sp of species) rasters[rangeLayer(sp.id)] = sp.range;
    ctx.progress(1);
    return { rasters, features: species.map((sp) => sp.feature) };
  },
};
