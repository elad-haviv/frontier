/**
 * Stage 8, resources: where the things people want are likely to be, worked out from the world
 * that is already there. Without tectonic plates, the geology comes from the ranges and the
 * basins of the height map, the climate and the water, and (when the erosion stage has run) from
 * the rock it has exposed and the silt it has laid down.
 *
 * One raster per resource, `resources.<name>`, in percent (0 none .. 100 the best there is):
 *
 *   metals   ores (iron, copper, tin, gold): mountain belts and steep ground, more where rivers cut them open
 *   coal     old swamp forest buried in lowland basins that are wet                      (needs land plants)
 *   oil      oil and gas: shallow seas and deep lowland basins                          (needs life)
 *   salt     dry basins and salt lakes, hot dry coasts
 *   stone    building stone: hills and mountains
 *   fertile  fertile soil: the right biomes, river plains and silt                     (needs land plants)
 *   timber   forests, by biome and rain                                                (needs land plants)
 *   fish     shelf seas (richer when cold), lakes and big rivers                        (needs life)
 *   water    fresh water: rivers, lakes and rain
 *   game     hunting: grass, savanna, forest and tundra animals                         (needs animals)
 *
 * The biosphere limits what can exist, as the spec says: a world with no life has no coal, oil,
 * soil, timber, fish or game. Myth mode switches that rule off. `abundance` (scarce, normal, rich)
 * scales the maps and how many notable deposits are named.
 *
 * Notable deposits are point features with stable ids: `ore-deposit`, `coal-field`, `oil-field`,
 * `salt-flat`, `quarry` and `fishing-ground`.
 */
import { featureId } from "../core/edits.ts";
import { type Grid, distance } from "../core/grid.ts";
import { fbm } from "../core/noise.ts";
import { type StageContext, type StageDef, listStages } from "../core/pipeline.ts";
import { type Vec3, clamp, smoothstep } from "../core/util.ts";
import { type Feature, type ResourceAbundance } from "../core/worldState.ts";
import {
  ALPINE,
  FOREST,
  GRASSLAND,
  ICE,
  JUNGLE,
  SAVANNA,
  SCRUB,
  TAIGA,
  TUNDRA,
  WETLAND,
} from "./biomes.ts";
import { blurred } from "./climate.ts";
import { fertilityOf } from "./civilisations.ts";
import { heightsOf, neighbourDistances } from "./erosion.ts";
import { pickSpaced } from "./landmarks.ts";

export const RESOURCE_IDS = [
  "metals",
  "coal",
  "oil",
  "salt",
  "stone",
  "fertile",
  "timber",
  "fish",
  "water",
  "game",
] as const;
export type ResourceId = (typeof RESOURCE_IDS)[number];

export const RESOURCE_NAMES: Record<ResourceId, string> = {
  metals: "Metal ores",
  coal: "Coal",
  oil: "Oil and gas",
  salt: "Salt",
  stone: "Building stone",
  fertile: "Fertile soil",
  timber: "Timber",
  fish: "Fish",
  water: "Fresh water",
  game: "Game",
};

/** The layer id of a resource's raster. */
export const resourceLayer = (id: ResourceId): string => `resources.${id}`;

/** How much life a resource needs: 0 none, 1 microbes will do, 2 complex life (plants and animals). */
const LIFE_NEEDED: Record<ResourceId, 0 | 1 | 2> = {
  metals: 0,
  coal: 2,
  oil: 1,
  salt: 0,
  stone: 0,
  fertile: 2,
  timber: 2,
  fish: 2,
  water: 0,
  game: 2,
};

export const lifeLevel = (biosphere: "none" | "microbial" | "complex"): number =>
  biosphere === "none" ? 0 : biosphere === "microbial" ? 1 : 2;

/** Whether the planet can have this resource: its biosphere is enough, or myth mode ignores that. */
export function resourcePossible(
  id: ResourceId,
  biosphere: "none" | "microbial" | "complex",
  mythMode: boolean,
): boolean {
  return mythMode || lifeLevel(biosphere) >= LIFE_NEEDED[id];
}

const ABUNDANCE_SCALE: Record<ResourceAbundance, number> = { scarce: 0.7, normal: 1, rich: 1.3 };
/** Notable deposits named per resource. */
const DEPOSIT_COUNT: Record<ResourceAbundance, number> = { scarce: 3, normal: 6, rich: 10 };

/** The deposit feature kinds, and the resource each one marks. */
export const DEPOSIT_KINDS: Record<string, { resource: ResourceId; singular: string; plural: string }> =
  {
    "ore-deposit": { resource: "metals", singular: "Ore deposit", plural: "Ore deposits" },
    "coal-field": { resource: "coal", singular: "Coal field", plural: "Coal fields" },
    "oil-field": { resource: "oil", singular: "Oil and gas field", plural: "Oil and gas fields" },
    "salt-flat": { resource: "salt", singular: "Salt flat", plural: "Salt flats" },
    quarry: { resource: "stone", singular: "Quarry", plural: "Quarries" },
    "fishing-ground": { resource: "fish", singular: "Fishing ground", plural: "Fishing grounds" },
  };

/** The least value (percent, before abundance) a place needs to be named as a deposit. */
const DEPOSIT_MIN = 45;

/** What `resourceMaps` reads: plain rasters, so it can be tested without the pipeline. */
export interface ResourceInput {
  grid: Grid;
  height: Float32Array;
  seaLevelM: number;
  radiusM: number;
  biome: Uint8Array;
  tempMean: Float32Array;
  precip: Float32Array;
  lake: Uint8Array;
  river: Uint8Array;
  /** Metres of silt laid down and of rock removed by erosion, when it has run. */
  deposited: Float32Array | null;
  removed: Float32Array | null;
  biosphere: "none" | "microbial" | "complex";
  mythMode: boolean;
  abundance: ResourceAbundance;
  seed: number;
}

const BIOME_TIMBER: Record<number, number> = {
  [FOREST]: 1,
  [JUNGLE]: 0.9,
  [TAIGA]: 0.8,
  [WETLAND]: 0.3,
  [SAVANNA]: 0.25,
  [SCRUB]: 0.15,
  [GRASSLAND]: 0.08,
};
const BIOME_GAME: Record<number, number> = {
  [SAVANNA]: 1,
  [GRASSLAND]: 0.9,
  [FOREST]: 0.7,
  [WETLAND]: 0.6,
  [JUNGLE]: 0.5,
  [TAIGA]: 0.5,
  [TUNDRA]: 0.4,
  [SCRUB]: 0.4,
  [ALPINE]: 0.2,
};

/** Patchiness: 0.25 where nothing gathers, up to 1 where a deposit sits. Deterministic from the seed. */
function patches(grid: Grid, seed: number, salt: number, scale: number): Float32Array {
  const out = new Float32Array(grid.count);
  for (let i = 0; i < grid.count; i++) {
    const n = fbm(
      "simplex",
      grid.x[i]! * scale,
      grid.y[i]! * scale,
      grid.z[i]! * scale,
      seed * 31 + salt,
      3,
      2,
      0.5,
    );
    out[i] = 0.25 + 0.75 * smoothstep((n + 0.15) / 0.8);
  }
  return out;
}

/** The raster of each resource that this planet can have, in percent. */
export function resourceMaps(input: ResourceInput): Partial<Record<ResourceId, Uint8Array>> {
  const { grid: g, height: h, seaLevelM: sea } = input;
  const n = g.count;
  const nd = neighbourDistances(g, input.radiusM);
  const alt = new Float32Array(n);
  for (let i = 0; i < n; i++) alt[i] = h[i]! - sea;
  // Steepest step to a neighbour (rise over run), and how far below the surroundings a cell lies.
  const slope = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (j === i) continue;
      m = Math.max(m, Math.abs(h[i]! - h[j]!) / nd[i * 8 + k]!);
    }
    slope[i] = m;
  }
  const around = blurred(g, alt, 0.14);
  const basin = new Float32Array(n);
  for (let i = 0; i < n; i++) basin[i] = smoothstep((around[i]! - alt[i]!) / 400);
  const near = (cells: Uint8Array, i: number, atLeast = 1): boolean => {
    if (cells[i]! >= atLeast) return true;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (j !== i && cells[j]! >= atLeast) return true;
    }
    return false;
  };
  const flat = new Float32Array(n);
  for (let i = 0; i < n; i++) flat[i] = 1 - smoothstep(slope[i]! / 0.004);

  const scale = ABUNDANCE_SCALE[input.abundance];
  const out: Partial<Record<ResourceId, Uint8Array>> = {};
  const make = (id: ResourceId, value: (i: number) => number) => {
    if (!resourcePossible(id, input.biosphere, input.mythMode)) return;
    const r = new Uint8Array(n);
    for (let i = 0; i < n; i++) r[i] = Math.round(100 * clamp(value(i) * scale, 0, 1));
    out[id] = r;
  };
  const isLand = (i: number) => alt[i]! > 0;
  const biome = input.biome;
  const rain = input.precip;

  const metalPatch = patches(g, input.seed, 11, 3);
  make("metals", (i) => {
    if (!isLand(i)) return 0;
    const high = smoothstep((alt[i]! - 300) / 1400) * (1 - 0.5 * smoothstep((alt[i]! - 4500) / 2500));
    const steep = smoothstep((slope[i]! - 0.001) / 0.005);
    const opened = input.removed ? smoothstep((input.removed[i]! - 20) / 180) : 0;
    const base = 0.55 * high + 0.35 * steep + 0.25 * opened;
    return clamp(base, 0, 1) * metalPatch[i]! * (biome[i] === ICE ? 0.4 : 1);
  });

  const coalPatch = patches(g, input.seed, 23, 2.5);
  make("coal", (i) => {
    if (!isLand(i) || alt[i]! > 800) return 0;
    const wet = smoothstep((rain[i]! - 450) / 1000);
    const lowland = 1 - smoothstep((alt[i]! - 200) / 600);
    return (0.55 + 0.45 * basin[i]!) * (0.3 + 0.7 * wet) * lowland * (0.15 + 0.85 * coalPatch[i]!) * 1.1;
  });

  const oilPatch = patches(g, input.seed, 37, 2);
  make("oil", (i) => {
    if (alt[i]! <= 0) {
      // Shallow seas lay down the richest basins; the deep ocean floor has none.
      const shelf = 1 - smoothstep((-alt[i]! - 100) / 700);
      return alt[i]! < -1500 ? 0 : shelf * (0.4 + 0.6 * oilPatch[i]!) * 0.9;
    }
    if (alt[i]! > 700) return 0;
    const silt = input.deposited ? smoothstep(input.deposited[i]! / 40) : 0;
    return (0.7 * basin[i]! + 0.3 * silt) * oilPatch[i]! * 0.85;
  });

  const saltPatch = patches(g, input.seed, 41, 2.5);
  const saltLake = new Uint8Array(n);
  for (let i = 0; i < n; i++) saltLake[i] = input.lake[i] === 2 ? 1 : 0;
  const saltNear = blurred(g, Float32Array.from(saltLake), 0.08);
  make("salt", (i) => {
    if (!isLand(i)) return 0;
    if (saltLake[i]) return 1;
    const dry = 1 - smoothstep((rain[i]! - 150) / 350);
    const hot = smoothstep((input.tempMean[i]! - 5) / 15);
    const pan = (0.2 + 0.8 * basin[i]!) * flat[i]! * dry * (0.4 + 0.6 * hot) * saltPatch[i]!;
    const shore = clamp(saltNear[i]! * 4, 0, 1) * dry;
    return clamp(Math.max(pan * 0.85, shore), 0, 1);
  });

  make("stone", (i) => {
    if (!isLand(i)) return 0;
    const hills = smoothstep((alt[i]! - 250) / 1000);
    const steep = smoothstep((slope[i]! - 0.001) / 0.005);
    return clamp(0.04 + 0.6 * hills + 0.4 * steep * (0.3 + 0.7 * hills), 0, 1) * (biome[i] === ICE ? 0.3 : 1);
  });

  make("fertile", (i) => {
    if (!isLand(i)) return 0;
    const soil = fertilityOf(biome[i]!);
    const silt = input.deposited ? smoothstep((input.deposited[i]! - 2) / 30) : 0;
    const plain = near(input.river, i, 2) ? 0.35 * flat[i]! : 0;
    const low = 1 - smoothstep((alt[i]! - 1200) / 1800);
    return clamp(0.75 * soil + 0.25 * silt + plain, 0, 1) * low;
  });

  make("timber", (i) => {
    if (!isLand(i)) return 0;
    const t = BIOME_TIMBER[biome[i]!] ?? 0;
    return t * (0.4 + 0.6 * smoothstep((rain[i]! - 300) / 900));
  });

  make("fish", (i) => {
    if (alt[i]! <= 0) {
      if (biome[i] === ICE) return 0.05;
      const shelf = 1 - smoothstep((-alt[i]! - 60) / 340);
      const cold = clamp((22 - input.tempMean[i]!) / 14, 0, 1);
      return 0.05 + shelf * (0.35 + 0.6 * cold);
    }
    if (input.lake[i] === 1) return 0.6;
    if (input.river[i]! >= 3) return 0.5;
    return 0;
  });

  make("water", (i) => {
    if (!isLand(i)) return 0;
    if (input.lake[i] === 1) return 1;
    if (input.lake[i] === 2) return 0.1;
    const rainy = 0.6 * smoothstep((rain[i]! - 100) / 900);
    const river = input.river[i]! > 0 ? 0.3 + 0.1 * input.river[i]! : near(input.river, i) ? 0.3 : 0;
    const lakeShore = near(input.lake, i) ? 0.4 : 0;
    const ice = biome[i] === ICE ? 0.25 : 0;
    return clamp(Math.max(rainy + river * 0.7, lakeShore, ice), 0, 1);
  });

  make("game", (i) => {
    if (!isLand(i)) return 0;
    return (BIOME_GAME[biome[i]!] ?? 0.05) * (0.5 + 0.5 * smoothstep((rain[i]! - 150) / 500));
  });
  return out;
}

const WHY: Record<string, (props: { opened: boolean }) => string> = {
  "ore-deposit": ({ opened }) =>
    opened ? "mountain belt, cut open by rivers" : "mountain belt with steep ground",
  "coal-field": () => "a wet lowland basin where swamp forest was buried",
  "oil-field": () => "a basin of shallow sea and sediment",
  "salt-flat": () => "a dry basin where water drains in and evaporates",
  quarry: () => "hills of hard rock",
  "fishing-ground": () => "shallow, rich water",
};

/** The notable deposits: the best, well apart, of each resource that has a marker kind. */
export function findDeposits(
  grid: Grid,
  maps: Partial<Record<ResourceId, Uint8Array>>,
  seed: number,
  abundance: ResourceAbundance,
  radiusKm: number,
  removed: Float32Array | null,
): Feature[] {
  const features: Feature[] = [];
  const used = new Set<string>();
  for (const [kind, def] of Object.entries(DEPOSIT_KINDS)) {
    const raster = maps[def.resource];
    if (!raster) continue;
    const cands = [];
    for (let i = 0; i < grid.count; i++) {
      if (raster[i]! >= DEPOSIT_MIN * (abundance === "rich" ? 0.9 : 1))
        cands.push({ cell: i, score: raster[i]!, props: {} as Record<string, unknown> });
    }
    const picks = pickSpaced(grid, cands, DEPOSIT_COUNT[abundance], 0.14);
    picks.forEach((c, rank) => {
      // How far the good ground reaches: connected cells holding at least 60% of the peak.
      const floor = raster[c.cell]! * 0.6;
      const seen = new Set<number>([c.cell]);
      const queue = [c.cell];
      let area = 0;
      for (let q = 0; q < queue.length && q < 600; q++) {
        const i = queue[q]!;
        area += grid.area[i]!;
        for (let k = 0; k < 8; k++) {
          const j = grid.nbr8[i * 8 + k]!;
          if (!seen.has(j) && raster[j]! >= floor && distance(grid, c.cell, j) < 0.3) {
            seen.add(j);
            queue.push(j);
          }
        }
      }
      const position: Vec3 = [grid.x[c.cell]!, grid.y[c.cell]!, grid.z[c.cell]!];
      let id = featureId(seed, kind, position);
      for (let k = 2; used.has(id); k++) id = `${featureId(seed, kind, position)}-${k}`;
      used.add(id);
      const strength = raster[c.cell]!;
      features.push({
        id,
        kind,
        stage: "resources",
        geom: "point",
        position,
        props: {
          resource: def.resource,
          strength,
          richness: strength >= 85 ? "great" : strength >= 65 ? "rich" : "modest",
          areaKm2: Math.round(area * radiusKm * radiusKm),
          reasons: WHY[kind]!({ opened: !!removed && removed[c.cell]! > 60 }),
          rank: rank + 1,
        },
      });
    });
  }
  return features;
}

const stub = listStages().find((d) => d.id === "resources");

export const resourcesStage: StageDef = {
  id: "resources",
  number: stub?.number ?? 8,
  title: stub?.title ?? "Resources",
  mvp: stub?.mvp ?? false,
  built: true,
  deps: ["height", "climate", "water", "biomes"],
  optionalDeps: ["erosion"],
  inputsOf: (i) => ({
    abundance: i.stages.resources.abundance,
    biosphere: i.planet.biosphere,
    mythMode: i.mythMode,
    seaLevelM: i.planet.seaLevelM,
    radiusEarth: i.planet.radiusEarth,
  }),
  run: (ctx: StageContext) => {
    ctx.progress(0, "Reading the world");
    const p = ctx.inputs.planet;
    const grid = ctx.grid;
    const eroded = ctx.has("erosion");
    const maps = resourceMaps({
      grid,
      height: heightsOf(ctx),
      seaLevelM: p.seaLevelM,
      radiusM: 6.371e6 * p.radiusEarth,
      biome: ctx.raster("biomes.class") as Uint8Array,
      tempMean: ctx.raster("climate.temp.mean") as Float32Array,
      precip: ctx.raster("climate.precip.annual") as Float32Array,
      lake: ctx.raster("water.lake") as Uint8Array,
      river: ctx.raster("water.river") as Uint8Array,
      deposited: eroded ? (ctx.raster("erosion.deposited") as Float32Array) : null,
      removed: eroded ? (ctx.raster("erosion.removed") as Float32Array) : null,
      biosphere: p.biosphere,
      mythMode: ctx.inputs.mythMode,
      abundance: ctx.inputs.stages.resources.abundance,
      seed: ctx.inputs.seed,
    });
    ctx.throwIfCancelled();
    ctx.progress(0.7, "Naming the notable deposits");
    const features = findDeposits(
      grid,
      maps,
      ctx.inputs.seed,
      ctx.inputs.stages.resources.abundance,
      6371 * p.radiusEarth,
      eroded ? (ctx.raster("erosion.removed") as Float32Array) : null,
    );
    const rasters: Record<string, Uint8Array> = {};
    for (const [id, r] of Object.entries(maps)) rasters[resourceLayer(id as ResourceId)] = r;
    ctx.progress(1);
    return { rasters, features };
  },
};
