/**
 * The single WorldState of one celestial body, split the way the spec asks:
 *
 *   The only versioned truth is the INPUTS (parameters, seeds, edits, events). Everything else
 *   (rasters, features) is a cache that can be rebuilt from them, so it is never saved as truth.
 *
 * `WorldInputs` is plain JSON, validated by zod, and treated as immutable: change it by making a
 * new object (see `updateInputs`), never by writing into the old one, so undo history and change
 * detection by hash both work. `Rasters` and `Feature` are the derived cache types the pipeline
 * produces; see pipeline.ts for how they are built and kept.
 *
 * To add a setting for a stage, add the field to that stage's schema below with `.catch(default)`
 * (so old saved worlds still load), then read it in the stage's `inputsOf`.
 */
import { z } from "zod";
import type { Raster } from "./grid.ts";
import { NOISE_PRESETS, noiseLayerSchema } from "./noise.ts";
import { type Vec3, hashText } from "./util.ts";
import { defaultSystemFor, normaliseSystem } from "../system/link.ts";
import { systemSchema } from "../system/schema.ts";
import { regionsSchema } from "../region/schema.ts";
import { sitesSchema } from "../site/schema.ts";
import { spaceSchema } from "../space/schema.ts";
import { constraintSchema } from "../travel/schema.ts";
import { adoptSchema, auditSettingsSchema } from "../audit/schema.ts";

// ---- Stages -----------------------------------------------------------------------------------------

/** The 11 spec stages, in order. The id is what layer ids, edits and locks refer to. */
export const STAGE_IDS = [
  "crust",
  "plates",
  "height",
  "climate",
  "water",
  "erosion",
  "biomes",
  "resources",
  "landmarks",
  "life",
  "civilisations",
] as const;
export type StageId = (typeof STAGE_IDS)[number];
export const stageIdSchema = z.enum(STAGE_IDS);

// ---- Small schema helpers ---------------------------------------------------------------------------

/** A unit vector as [x, y, z]. */
export const vec3Schema = z.tuple([z.number(), z.number(), z.number()]);

const num = (def: number, min = -Infinity, max = Infinity) =>
  z.number().min(min).max(max).catch(def);
const bool = (def: boolean) => z.boolean().catch(def);

/** A section that may be missing or wrong: it becomes its defaults instead of failing the load. */
const section = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}), schema);

/** An array whose bad items are dropped instead of failing the whole load. */
const lenientArray = <T extends z.ZodTypeAny>(
  item: T,
): z.ZodType<z.output<T>[], z.ZodTypeDef, unknown> =>
  z.unknown().transform((arr): z.output<T>[] =>
    Array.isArray(arr)
      ? arr.flatMap((x) => {
          const r = item.safeParse(x);
          return r.success ? [r.data as z.output<T>] : [];
        })
      : [],
  );

// ---- The planet card -----------------------------------------------------------------------------------

/** The planet card: the one place a planet's physical values are kept (spec "single source"). */
export const planetSchema = z.object({
  /** Radius in Earth radii. (Down to 0.02, so a small round moon's card fits too.) */
  radiusEarth: num(1, 0.02, 20),
  /** Surface gravity in g (Earth = 1). Limits how tall mountains can be unless in myth mode. */
  gravityG: num(1, 0.005, 20),
  /** Axial tilt in degrees (0..180; above 90 the spin is retrograde in the other sense). */
  axialTiltDeg: num(23.4, 0, 180),
  /** Length of a day in hours. */
  dayHours: num(24, 0.5, 100000),
  /** Spin direction seen from the north: prograde is west to east, as Earth. */
  spin: z.enum(["prograde", "retrograde"]).catch("prograde"),
  /** Starlight at the planet, relative to Earth (1). */
  fluxEarth: num(1, 0, 50),
  /** Orbit eccentricity, 0 round .. <1. */
  eccentricity: num(0.017, 0, 0.95),
  /** Degrees Celsius added to every temperature by the atmosphere (greenhouse effect). */
  greenhouseOffsetC: num(0, -100, 400),
  /** Sea level in metres relative to the height datum. The coastline is heights meeting this. */
  seaLevelM: num(0, -20000, 20000),
  /** How much life has had: shapes what the biome stage may produce. */
  biosphere: z.enum(["none", "microbial", "complex"]).catch("complex"),
  /**
   * Tidally locked: one face always to the star (a permanent day side and night side). Worked out
   * by the solar system (system/derive.ts) and written here. Worlds saved without it fall back to
   * the old sign: a day of 50000 hours or more (see `isTidallyLocked` in the climate stage).
   */
  tidallyLocked: z.boolean().optional().catch(undefined),
  /** Length of the year in Earth days, from the orbit. Written by the solar system; display only. */
  yearDays: z.number().min(0).optional().catch(undefined),
  /**
   * How far the sea rises and falls between low and high tide at new and full moon, metres (open
   * sea; Earth about 0.55). Written by the solar system once its moons stage has been made or
   * edited; absent before, and then erosion takes no tide into account. Strong tides wear coasts.
   */
  tideRangeM: z.number().min(0).max(1000).optional().catch(undefined),
});
export type PlanetCard = z.infer<typeof planetSchema>;

/**
 * The tallest mountain the planet's gravity allows, in metres. Earth manages about 9000;
 * weaker gravity lets mountains grow taller, stronger gravity squashes them. Myth mode lifts the
 * limit (returns a very large number).
 */
export function maxMountainM(planet: PlanetCard, mythMode: boolean): number {
  if (mythMode) return 40000;
  return Math.round(9000 / planet.gravityG);
}

// ---- Imports -----------------------------------------------------------------------------------------------

/**
 * A reference to an imported picture (a height map or land mask). The pixels themselves are not
 * part of the inputs (too big); the host app keeps them and hands them to the pipeline through
 * its `resolveImport` option. `hash` is a content hash of the pixels, so changing the picture
 * changes the input hash and marks dependents stale.
 */
export const importRefSchema = z.object({
  /** What it is: a grey-scale height map or a land/sea mask. */
  kind: z.enum(["heightmap", "landmask"]),
  /** The key the host uses to find the pixels again. */
  assetId: z.string(),
  hash: z.string().default(""),
  name: z.string().default(""),
  /** The part of the globe the picture covers, in degrees. Default: the whole globe. */
  latMinDeg: z.number().default(-90),
  latMaxDeg: z.number().default(90),
  lonMinDeg: z.number().default(-180),
  lonMaxDeg: z.number().default(180),
  /** For a height map: the metres that the darkest and brightest pixels stand for. */
  minM: z.number().default(-8000),
  maxM: z.number().default(8000),
  /** Land mask: pixels above this (0..1) are land. */
  threshold: z.number().default(0.5),
  /** For a height map: the grey (0..1) that stands for the sea's surface, as the importer set it. */
  seaGrey: z.number().min(0).max(1).optional(),
  /** Blend between pixels. Left out: on for a height map, off for a mask. */
  smooth: z.boolean().optional(),
});
export type ImportRef = z.infer<typeof importRefSchema>;

/** A picture the host has decoded: one channel, values 0..1, row 0 at the top (north). */
export interface ImportedImage {
  width: number;
  height: number;
  pixels: ArrayLike<number>;
}

// ---- Per-stage settings ---------------------------------------------------------------------------------------

/** How many craters a moon's ground has: a few, a usual number, or many (a moon's Ground stage). */
export const CRATER_AMOUNTS = ["few", "normal", "many"] as const;
export type CraterAmount = (typeof CRATER_AMOUNTS)[number];

export const crustSettingsSchema = z.object({
  /** "preset": a gallery entry; "stack": the user's own noise stack; "import": a land mask. */
  source: z.enum(["preset", "stack", "import"]).catch("preset"),
  presetId: z.string().catch(NOISE_PRESETS[0]!.id),
  /** Used when source is "stack"; a copy of the preset's stack once the user edits it. */
  stack: z.array(noiseLayerSchema).catch([]),
  /** Share of the surface that is continental crust, 0..1. */
  landFraction: num(0.3, 0, 1),
  /** Added to the world seed for this stage only: "roll again" for the crust alone. */
  seedOffset: z.number().int().catch(0),
  import: importRefSchema.nullable().catch(null),
  /**
   * Only a moon's surface uses this: how cratered its ground is. Absent on a planet (and in every
   * world saved before moons had surfaces), where it changes nothing.
   */
  craters: z.enum(CRATER_AMOUNTS).optional().catch(undefined),
});
export type CrustSettings = z.infer<typeof crustSettingsSchema>;

export const heightSettingsSchema = z.object({
  /** Multiplies mountain height (1 = what gravity allows at full relief). */
  mountainScale: num(1, 0, 3),
  /** How rough the detail noise is, 0 smooth .. 2 very rough. */
  roughness: num(1, 0, 2),
  seedOffset: z.number().int().catch(0),
  import: importRefSchema.nullable().catch(null),
});
export type HeightSettings = z.infer<typeof heightSettingsSchema>;

export const climateSettingsSchema = z.object({
  /** Degrees added to all temperatures, on top of the planet card. */
  tempOffsetC: num(0, -60, 60),
  /** Multiplies precipitation (1 = as simulated). */
  precipScale: num(1, 0, 4),
  /**
   * An ice age, 0 (none) to 1 (a glacial maximum): the whole world is colder, so ice sheets grow.
   * It never moves the sea by itself: the stage shows how far the sea would fall and the author
   * sets the sea level on the planet card.
   */
  iceAge: num(0, 0, 1),
});
export type ClimateSettings = z.infer<typeof climateSettingsSchema>;

export const waterSettingsSchema = z.object({
  /**
   * The smallest catchment that counts as a river, as a percentage of the world's land area.
   * Lower gives more, smaller rivers.
   */
  riverThresholdPct: num(0.1, 0.001, 10),
});
export type WaterSettings = z.infer<typeof waterSettingsSchema>;

export const erosionSettingsSchema = z.object({
  /** How hard running water cuts into the ground (1 = usual). */
  strength: num(1, 0, 3),
  /** How long erosion runs (1 = usual); longer rounds mountains off. Not a time in world years. */
  years: num(1, 0.1, 3),
  /** How much of what is carried is laid down again in lowlands and deltas (1 = usual). */
  deposition: num(1, 0, 2),
  /** How strongly steep slopes crumble (1 = usual). */
  slopes: num(1, 0, 2),
});
export type ErosionSettings = z.infer<typeof erosionSettingsSchema>;

// ---- Tectonic plates (stage 2, optional) -------------------------------------------------------------

/** Forward: the crust is where the history starts and the plates move it. Inferred: the crust is today and the plates are fitted to it. */
export const PLATE_MODES = ["forward", "inferred"] as const;
export type PlateMode = (typeof PLATE_MODES)[number];

/**
 * What the author changed on one plate. Without it a plate is whatever the roll made. A plate's
 * motion is a turn about an Euler pole (a point on the sphere) at a rate in degrees per million
 * years. `locked` keeps the plate (its place, pole and rate) when the plates are rolled again.
 */
export const plateOverrideSchema = z.object({
  poleLat: z.number().min(-90).max(90).optional().catch(undefined),
  poleLon: z.number().min(-180).max(180).optional().catch(undefined),
  rateDegMyr: z.number().min(-3).max(3).optional().catch(undefined),
  /** Where the plate's heart is (kept for a locked plate, so a new roll does not move it). */
  centreLat: z.number().min(-90).max(90).optional().catch(undefined),
  centreLon: z.number().min(-180).max(180).optional().catch(undefined),
  locked: z.boolean().optional().catch(undefined),
});
export type PlateOverride = z.infer<typeof plateOverrideSchema>;

export const platesSettingsSchema = z.object({
  /** Tectonics is optional: a world that never turns it on is built without plates. */
  enabled: bool(false),
  mode: z.enum(PLATE_MODES).catch("inferred"),
  /** How many plates the roll makes. */
  count: z.number().int().min(3).max(24).catch(10),
  /** "Roll again" for the plates alone (named so it is not mistaken for the land's own roll). */
  reroll: z.number().int().catch(0),
  /** Forward mode: how many million years the plates move the crust. */
  spanMyr: num(100, 50, 600),
  /** How many hotspots (plumes under the plates that make island chains). */
  hotspots: z.number().int().min(0).max(10).catch(4),
  /** Per plate (by its number as text): what the author set by hand. */
  overrides: z.record(plateOverrideSchema).catch({}),
});
export type PlatesSettings = z.infer<typeof platesSettingsSchema>;

/** The plate settings of a world: what is stored, or the defaults for a world that never used tectonics. */
export function platesOf(inputs: {
  stages: { plates?: PlatesSettings | undefined };
}): PlatesSettings {
  return inputs.stages.plates ?? platesSettingsSchema.parse({});
}

/** How plentiful natural resources are: few and far between, as the world makes them, or many. */
export const RESOURCE_ABUNDANCE = ["scarce", "normal", "rich"] as const;
export type ResourceAbundance = (typeof RESOURCE_ABUNDANCE)[number];

export const resourceSettingsSchema = z.object({
  abundance: z.enum(RESOURCE_ABUNDANCE).catch("normal"),
});
export type ResourceSettings = z.infer<typeof resourceSettingsSchema>;

export const biomeSettingsSchema = z.object({
  model: z.enum(["whittaker", "koppen"]).catch("whittaker"),
});
export type BiomeSettings = z.infer<typeof biomeSettingsSchema>;

/** How many landmarks stage 9 picks out: a few of each kind, a usual number, or many. */
export const LANDMARK_AMOUNTS = ["few", "normal", "many"] as const;
export type LandmarkAmount = (typeof LANDMARK_AMOUNTS)[number];
/** The flavours of the name generator (see wizard/features/names.ts). */
export const NAME_FLAVOURS = ["soft", "northern", "southern", "eastern", "island"] as const;
export type NameFlavour = (typeof NAME_FLAVOURS)[number];

export const landmarkSettingsSchema = z.object({
  amount: z.enum(LANDMARK_AMOUNTS).catch("normal"),
  /** The sound of the names the Name button makes. It does not change the landmarks themselves. */
  nameFlavour: z.enum(NAME_FLAVOURS).catch("soft"),
});
export type LandmarkSettings = z.infer<typeof landmarkSettingsSchema>;

/** How far technology can go by the end of the history (stage 11): the era the world reaches. */
export const CIV_ERAS = ["tribal", "bronze", "iron", "medieval", "renaissance"] as const;
export type CivEra = (typeof CIV_ERAS)[number];

/** How rich the world's life is: thin and patchy, as the climate makes it, or lush and widespread. */
export const LIFE_RICHNESS = ["sparse", "normal", "lush"] as const;
export type LifeRichness = (typeof LIFE_RICHNESS)[number];
/** A species' place in the food chain: it makes its own food, eats the makers, or eats the eaters. */
export const SPECIES_ROLES = ["producer", "grazer", "predator"] as const;
export type SpeciesRole = (typeof SPECIES_ROLES)[number];
export const SPECIES_HABITATS = ["land", "sea"] as const;
export type SpeciesHabitat = (typeof SPECIES_HABITATS)[number];
/** Where a species comes from: this world's own life, a visitor from elsewhere, or someone's making. */
export const SPECIES_ORIGINS = ["native", "arrived", "created"] as const;
export type SpeciesOrigin = (typeof SPECIES_ORIGINS)[number];

/**
 * A species the author made up, with the conditions the wizard places it by: the climate it lives
 * in and, on land, the biomes. Its id is its own for good (`my-...`), so its name, its range
 * painting and its entry link survive every re-run.
 */
export const customSpeciesSchema = z.object({
  id: z.string().min(1).max(40),
  role: z.enum(SPECIES_ROLES).catch("grazer"),
  habitat: z.enum(SPECIES_HABITATS).catch("land"),
  origin: z.enum(SPECIES_ORIGINS).catch("native"),
  /** Who made it, or where it came from: a line of the author's. */
  originNote: z.string().max(300).catch(""),
  /** The yearly mean temperature it can live in, deg C. */
  tempMinC: num(-10, -80, 80),
  tempMaxC: num(30, -80, 80),
  /** The yearly rain it needs on land, mm. */
  rainMinMm: num(0, 0, 12000),
  rainMaxMm: num(6000, 0, 12000),
  /** Biome kinds (indexes into the biome list) it lives in; empty means any. Land only. */
  biomes: z.array(z.number().int().min(0).max(40)).max(40).catch([]),
});
export type CustomSpecies = z.infer<typeof customSpeciesSchema>;

export const lifeSettingsSchema = z.object({
  richness: z.enum(LIFE_RICHNESS).catch("normal"),
  /** How many species the wizard makes (plants, grazers and predators, on land and in the sea). */
  species: num(24, 0, 60),
  /** "Roll again" for the species alone: added to the world seed for this stage. */
  seedOffset: z.number().int().catch(0),
  /** The species the author added by hand. */
  custom: lenientArray(customSpeciesSchema),
});
export type LifeSettings = z.infer<typeof lifeSettingsSchema>;

export const civilisationSettingsSchema = z.object({
  /** How many settlements the simulation may found (hamlets, towns, cities and capitals together). */
  settlements: num(36, 1, 80),
  /** How many peoples start, each in a homeland of its own. */
  peoples: num(4, 1, 12),
  /** How many years of history are simulated, from the first settlement to the present (year 0). */
  years: num(2400, 300, 8000),
  /** The technology the world reaches by the end. */
  era: z.enum(CIV_ERAS).catch("medieval"),
  /** 0 a peaceful world .. 1 a world at war all the time. */
  aggressiveness: num(0.5, 0, 1),
  /** Magic as technology: 0 none .. 1 it feeds, arms and carries whole peoples. */
  magic: num(0, 0, 1),
  /** How much trade matters to growth (0 little, 1 a great deal). */
  trade: num(0.5, 0, 1),
});
export type CivilisationSettings = z.infer<typeof civilisationSettingsSchema>;

// ---- Features ------------------------------------------------------------------------------------------------------

/** Free-form, JSON-safe properties a stage attaches to a feature (width, area, kind of boundary...). */
export type Props = Record<string, unknown>;

const featureBase = {
  id: z.string(),
  /** What it is: "coastline", "river", "lake", "ridge", "settlement", "landmark"... */
  kind: z.string(),
  /** Which stage made it (so each stage's features form one toggleable layer). */
  stage: z.string(),
  props: z.record(z.unknown()).default({}),
  /** Existence period in world years (null = open ended); the frozen present is 0. */
  span: z.tuple([z.number().nullable(), z.number().nullable()]).optional(),
};

/** A feature on the sphere. Positions are unit vectors; use `vecToLatLon` to show them. */
export const featureSchema = z.discriminatedUnion("geom", [
  z.object({ ...featureBase, geom: z.literal("point"), position: vec3Schema }),
  z.object({ ...featureBase, geom: z.literal("path"), points: z.array(vec3Schema) }),
  z.object({ ...featureBase, geom: z.literal("polygon"), rings: z.array(z.array(vec3Schema)) }),
]);
export type Feature = z.infer<typeof featureSchema>;
export type PointFeature = Extract<Feature, { geom: "point" }>;
export type PathFeature = Extract<Feature, { geom: "path" }>;
export type PolygonFeature = Extract<Feature, { geom: "polygon" }>;

/** What a stage produces: layered rasters plus features. */
export type Rasters = Record<string, Raster>;
export interface StageOutputs {
  rasters: Rasters;
  features: Feature[];
}

/**
 * Layer ids are `<stage>.<name>` or `<stage>.<name>.<variant>`, for example `crust.mask`,
 * `height.v0`, `height.final`, `climate.temp.01` (month 01..12), `climate.precip.mean`,
 * `water.flow`. The first segment is always the stage that owns the layer.
 */
export function layerId(stage: StageId, name: string, variant?: string | number): string {
  return variant === undefined ? `${stage}.${name}` : `${stage}.${name}.${variant}`;
}

/** The layer id of a month (1..12) of a monthly layer: `monthLayerId("climate","temp",3)` = `climate.temp.03`. */
export function monthLayerId(stage: StageId, name: string, month: number): string {
  return layerId(stage, name, String(month).padStart(2, "0"));
}

/** The stage a layer id belongs to, or undefined if it is not one of ours. */
export function stageOfLayer(id: string): StageId | undefined {
  const head = id.split(".")[0];
  return (STAGE_IDS as readonly string[]).includes(head ?? "") ? (head as StageId) : undefined;
}

// ---- Edits, locks, user features, events ----------------------------------------------------------------------------------

export const BRUSH_MODES = ["raise", "lower", "smooth", "set", "land", "sea", "paint"] as const;
export type BrushMode = (typeof BRUSH_MODES)[number];

/** A brush stroke on one raster layer. Centre and radius are on the sphere, so it works at any resolution. */
export const brushOpSchema = z.object({
  op: z.literal("brush"),
  id: z.string(),
  stage: stageIdSchema,
  /** The layer id it paints on, e.g. "height.v0". */
  layer: z.string(),
  mode: z.enum(BRUSH_MODES),
  centre: vec3Schema,
  /** Radians of arc (radius in km = this * planet radius in km). */
  radius: z.number().positive(),
  /** 0..1, how firmly the brush acts. */
  strength: z.number().min(0).max(1).default(1),
  edge: z.enum(["soft", "hard"]).default("soft"),
  /** For raise/lower: the change in layer units at full strength. */
  amount: z.number().optional(),
  /** For set/paint: the value to move toward. land and sea use 1 and 0 unless given. */
  value: z.number().optional(),
});
export type BrushOp = z.infer<typeof brushOpSchema>;

export const featureAddOpSchema = z.object({
  op: z.literal("feature-add"),
  id: z.string(),
  stage: stageIdSchema,
  feature: featureSchema,
});
export const featureMoveOpSchema = z.object({
  op: z.literal("feature-move"),
  id: z.string(),
  stage: stageIdSchema,
  featureId: z.string(),
  /** Where the feature's anchor (a point's position, or the middle of a path or polygon) goes. */
  to: vec3Schema,
});
export const featureDeleteOpSchema = z.object({
  op: z.literal("feature-delete"),
  id: z.string(),
  stage: stageIdSchema,
  featureId: z.string(),
});
export const featureRenameOpSchema = z.object({
  op: z.literal("feature-rename"),
  id: z.string(),
  stage: stageIdSchema,
  featureId: z.string(),
  name: z.string(),
});

/** One non-destructive manual edit. They are replayed, in order, on top of every generation. */
export const editOpSchema = z.discriminatedUnion("op", [
  brushOpSchema,
  featureAddOpSchema,
  featureMoveOpSchema,
  featureDeleteOpSchema,
  featureRenameOpSchema,
]);
export type EditOp = z.infer<typeof editOpSchema>;

/** A locked region: the values it had when locked, stored sparsely (only the cells inside). */
export const regionLockSchema = z.object({
  kind: z.literal("region"),
  id: z.string(),
  stage: stageIdSchema,
  centre: vec3Schema,
  radius: z.number().positive(),
  /** The grid size (cells per face edge) the values were captured on. */
  n: z.number().int(),
  /** Per layer id: the captured cell indices and values, side by side. */
  layers: z.record(z.object({ cells: z.array(z.number().int()), values: z.array(z.number()) })),
});
export const featureLockSchema = z.object({
  kind: z.literal("feature"),
  id: z.string(),
  stage: stageIdSchema,
  featureId: z.string(),
  /** The feature as it was when locked. */
  snapshot: featureSchema,
});
export const stageLockSchema = z.object({
  kind: z.literal("stage"),
  id: z.string(),
  stage: stageIdSchema,
});
export const lockSchema = z.discriminatedUnion("kind", [
  regionLockSchema,
  featureLockSchema,
  stageLockSchema,
]);
export type Lock = z.infer<typeof lockSchema>;
export type RegionLock = z.infer<typeof regionLockSchema>;
export type FeatureLock = z.infer<typeof featureLockSchema>;

/** A name, encyclopedia link and note the user gave a feature, kept by its stable feature id. */
export const featureMetaSchema = z.object({
  name: z.string().optional(),
  /** The encyclopedia entry this feature links to. */
  entryId: z.string().optional(),
  /** The path of that entry in the project library: what the link is remembered by. */
  entryPath: z.string().optional(),
  /** How many times the Name button has made a new name here: the same roll gives the same name. */
  nameRoll: z.number().int().optional(),
  note: z.string().optional(),
});
export type FeatureMeta = z.infer<typeof featureMetaSchema>;

/** A point the user placed themselves (landmark, settlement...). Not touched by regeneration. */
export const userFeatureSchema = z.object({
  id: z.string(),
  kind: z.string(),
  position: vec3Schema,
  props: z.record(z.unknown()).default({}),
});
export type UserFeature = z.infer<typeof userFeatureSchema>;

/**
 * An entry in the append-only event log: something that happened at a place and time (a meteor
 * impact, a subduction zone, a hotspot). Later stages read these. Add with `appendEvent`; never
 * edit or remove one (record a correcting event instead).
 */
export const worldEventSchema = z.object({
  id: z.string(),
  /** "meteor-impact", "subduction", "hotspot", "volcanic-eruption", "ancient-basin", ... */
  kind: z.string(),
  /** World years: 0 is the frozen present, negative is the past. */
  time: z.number(),
  position: vec3Schema.nullable().default(null),
  payload: z.record(z.unknown()).default({}),
});
export type WorldEvent = z.infer<typeof worldEventSchema>;

// ---- A moon's surface ---------------------------------------------------------------------------------------------

/**
 * What the author did on a moon that has been opened as a world: its own settings for the stages
 * that run on a moon (Ground, Heights, Heat and cold, Landmarks) and the hand work on its map. It
 * lives inside the planet's saved world (`WorldInputs.moonWorlds`, by the moon's id), so one record,
 * one undo list and one save hold both surfaces. Everything physical (size, gravity, day, the
 * starlight) is read from the moon in the solar system each time (see wizard/moon), never kept here.
 */
export const moonWorldSchema = z.object({
  /** Added to the moon's own seed: "roll again" for the whole surface. */
  seedOffset: z.number().int().catch(0),
  stages: section(
    z.object({
      crust: section(crustSettingsSchema),
      height: section(heightSettingsSchema),
      climate: section(climateSettingsSchema),
      landmarks: section(landmarkSettingsSchema),
    }),
  ),
  edits: lenientArray(editOpSchema),
  locks: lenientArray(lockSchema),
  featureMeta: z.record(featureMetaSchema).catch({}),
  userFeatures: lenientArray(userFeatureSchema),
});
export type MoonWorld = z.infer<typeof moonWorldSchema>;

/**
 * Which body the inputs describe, when it is not the planet itself. Only the working view of an
 * opened moon carries it (see `moonViewOf`); it is never saved with a world.
 */
export const bodyViewSchema = z.object({
  kind: z.literal("moon"),
  moonId: z.string(),
  hostId: z.string(),
  type: z.enum(["rocky", "icy", "volcanic"]).catch("rocky"),
  radiusKm: z.number(),
  /** Hours from one sunrise to the next on the moon (its day against the star). */
  solarDayHours: z.number(),
  /** Heat from the planet's pull, W per square metre. */
  heatingWm2: z.number(),
});
export type BodyView = z.infer<typeof bodyViewSchema>;

// ---- The inputs --------------------------------------------------------------------------------------------------------------

export const WORLD_INPUTS_VERSION = 1;

const stagesSchema = z.object({
  crust: section(crustSettingsSchema),
  height: section(heightSettingsSchema),
  climate: section(climateSettingsSchema),
  water: section(waterSettingsSchema),
  erosion: section(erosionSettingsSchema),
  /** Absent in a world that never used tectonics (and in every world saved before it existed). */
  plates: z.preprocess(
    (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : undefined),
    platesSettingsSchema.optional(),
  ),
  biomes: section(biomeSettingsSchema),
  resources: section(resourceSettingsSchema),
  landmarks: section(landmarkSettingsSchema),
  life: section(lifeSettingsSchema),
  civilisations: section(civilisationSettingsSchema),
});

export const worldInputsSchema = z.object({
  v: z.literal(WORLD_INPUTS_VERSION).catch(WORLD_INPUTS_VERSION),
  id: z.string().catch("world"),
  name: z.string().catch("Untitled world"),
  /** The world seed: with everything else in the inputs it fixes every generated value. */
  seed: z.number().int().catch(1),
  planet: section(planetSchema),
  /**
   * The solar system this world is a planet of (see wizard/system). Null in a record saved before
   * it existed: `parseInputs` then builds a default one around the planet card, so this is only
   * null for objects that did not come through `parseInputs` / `defaultInputs`.
   */
  system: systemSchema.nullable().catch(null),
  /** Myth mode: physics constraints off (flat worlds, huge mountains, young worlds). */
  mythMode: bool(false),
  stages: section(stagesSchema),
  edits: lenientArray(editOpSchema),
  locks: lenientArray(lockSchema),
  featureMeta: z.record(featureMetaSchema).catch({}),
  userFeatures: lenientArray(userFeatureSchema),
  events: lenientArray(worldEventSchema),
  /** The story statements the surface must satisfy (see wizard/travel). */
  story: lenientArray(constraintSchema),
  /** The regions the author opened on the surface: where, how big, and what they did there. */
  regions: regionsSchema,
  /** The sites the author opened from places on the map: each a town, village or hamlet with its years. */
  sites: sitesSchema,
  /**
   * The space level: the universe, the galaxy, the stars around home, the sky, routes, planes and
   * events (see wizard/space). Absent in a world saved before it existed: it is then read as the
   * skeleton (`spaceOf`), which changes nothing.
   */
  space: spaceSchema.optional().catch(undefined),
  /**
   * What the author set aside in the audit (findings marked intentional or accepted) and the rules
   * switched off. Absent in a world saved before the audit existed: every rule on, nothing set aside.
   */
  audit: auditSettingsSchema.optional().catch(undefined),
  /** What the author brought when adopting an existing world: marked given, and places waiting for a position. */
  adopt: adoptSchema.optional().catch(undefined),
  /**
   * The surfaces of moons the author opened as worlds, by the moon's id (see `moonWorldSchema`).
   * Absent in a world with none (and in every world saved before moons had surfaces).
   */
  moonWorlds: z.record(moonWorldSchema).optional().catch(undefined),
  /** Set only on the working view of an opened moon: what body these inputs describe. Never saved. */
  body: bodyViewSchema.optional().catch(undefined),
});
export type WorldInputs = z.infer<typeof worldInputsSchema>;

/** A new world with every setting at its default, ready to run. */
export function defaultInputs(seed: number, name = "Untitled world"): WorldInputs {
  const inputs = {
    ...worldInputsSchema.parse({ seed, name }),
    id: `world-${hashText(`${seed}:${name}`).slice(0, 8)}`,
  };
  inputs.system = defaultSystemFor(inputs.planet, name);
  return inputs;
}

/**
 * Reads saved inputs, from JSON text or an already parsed object. Tolerant: anything missing or
 * wrong falls back to its default, so worlds saved by older versions still open.
 */
export function parseInputs(json: unknown): WorldInputs {
  let raw: unknown = json;
  if (typeof json === "string") {
    try {
      raw = JSON.parse(json);
    } catch {
      raw = {};
    }
  }
  const inputs = worldInputsSchema.parse(raw && typeof raw === "object" ? raw : {});
  // A world saved before the solar system existed: a skeleton built around its own planet card.
  if (inputs.system && inputs.system.planets.length === 0) inputs.system = null;
  inputs.system ??= defaultSystemFor(inputs.planet, inputs.name);
  normaliseSystem(inputs.system);
  return inputs;
}

/** The inputs as JSON text, with a stable key order so equal inputs save as equal text. */
export function serialiseInputs(inputs: WorldInputs): string {
  return JSON.stringify(worldInputsSchema.parse(inputs));
}

/**
 * A changed copy of the inputs: `fn` may write into the draft freely, the original is untouched.
 * This is the one way to edit inputs, so history snapshots and hashes stay correct.
 */
export function updateInputs(inputs: WorldInputs, fn: (draft: WorldInputs) => void): WorldInputs {
  const draft = structuredClone(inputs);
  fn(draft);
  return draft;
}

/** A copy of the inputs with an event added at the end of the log. */
export function appendEvent(inputs: WorldInputs, event: WorldEvent): WorldInputs {
  return updateInputs(inputs, (d) => {
    d.events.push(worldEventSchema.parse(event));
  });
}

/** The stage-specific unit vector type, re-exported for convenience. */
export type { Vec3 };
