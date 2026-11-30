/**
 * Stage 11, civilisations: one simulation that runs forward in time from the first settlement to
 * the present (see `civ/sim.ts`). People grow and spread over the land by what it can feed (the
 * Life stage's crops, pasture and habitability when it has run, else soil, fresh water and
 * climate), found settlements that grow from hamlet to town to city, and peoples found states whose
 * territory spreads by cost distance, so ridges, deserts and seas stop it and rivers carry it.
 * Then routes and trade, a tree of cultures, religions that spread and split, and a history of
 * dated events (foundings, wars, conquests, falls, splits, plagues, voyages).
 *
 * Rasters (layer ids): `civilisations.habitability` (how well a cell suits a settlement),
 * `.population` (people per km2), `.capacity` (what the land could feed at the end), and the
 * ownership maps `.state`, `.culture`, `.religion`, `.people` (0 = none, otherwise the `index` of
 * the feature of that kind), `.road` (1 path, 2 secondary, 3 main). `.state`, `.culture`,
 * `.religion` and `.population` also exist at five keyframes before the present, `.kf1` .. `.kf5`
 * (`keyframeYears` gives their years).
 *
 * Features: `settlement`, `state`, `people`, `culture`, `religion`, `holy-site`, `road`, `sea-lane`,
 * `portal`, `event`, `battle`, `campaign` (see `civ/features.ts`).
 *
 * A world with no biosphere has no one to settle it: the stage makes nothing there (see
 * `settlementsSkipped`), unless myth mode is on.
 */
import { type Grid, cellAt } from "../core/grid.ts";
import { type StageContext, type StageDef, listStages } from "../core/pipeline.ts";
import { type PointFeature, type WorldInputs } from "../core/worldState.ts";
import { heightsOf } from "./erosion.ts";
import { outputsOf } from "./civ/features.ts";
import { fertilityOf, scoreSites, settlementsSkipped } from "./civ/habitat.ts";
import { simulate } from "./civ/sim.ts";
import { foodFallback, landMask } from "./civ/terrain.ts";
import { type CivInput, type FoodMaps, type ForcedSite, type LandmarkSite } from "./civ/types.ts";

export {
  SETTLE_HIGH_ALT_M,
  SETTLE_MAX_ALT_M,
  SETTLE_MIN_SCORE,
  fertilityOf,
  scoreSites,
  settlementsSkipped,
} from "./civ/habitat.ts";
export type { Site, SiteInput } from "./civ/habitat.ts";
export { CIV_KINDS, sizeOfSettlement } from "./civ/features.ts";
export { simulate } from "./civ/sim.ts";
export { ERA_CAP, KEYFRAMES, keyframeYears } from "./civ/types.ts";
export type { CivInput, CivResult } from "./civ/types.ts";

const EARTH_RADIUS_KM = 6371;
const CIV_EVENT_KINDS = new Set(["invasion", "plague", "famine", "meteor-impact"]);

/** The author's settlements the simulation must keep: placed by hand, added as edits, or locked. */
export function forcedSettlements(
  inputs: WorldInputs,
): { id: string; position: [number, number, number]; source: ForcedSite["source"] }[] {
  const out = new Map<
    string,
    { id: string; position: [number, number, number]; source: ForcedSite["source"] }
  >();
  const removed = new Set(
    inputs.edits.flatMap((o) =>
      o.op === "feature-delete" && o.stage === "civilisations" ? [o.featureId] : [],
    ),
  );
  for (const u of inputs.userFeatures) {
    if (u.kind === "settlement") out.set(u.id, { id: u.id, position: u.position, source: "user" });
  }
  for (const o of inputs.edits) {
    if (
      o.op === "feature-add" &&
      o.stage === "civilisations" &&
      o.feature.kind === "settlement" &&
      o.feature.geom === "point" &&
      !removed.has(o.feature.id)
    ) {
      out.set(o.feature.id, { id: o.feature.id, position: o.feature.position, source: "edit" });
    }
  }
  for (const l of inputs.locks) {
    if (
      l.kind === "feature" &&
      l.stage === "civilisations" &&
      l.snapshot.kind === "settlement" &&
      l.snapshot.geom === "point"
    ) {
      out.set(l.featureId, { id: l.featureId, position: l.snapshot.position, source: "lock" });
    }
  }
  return [...out.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** The raster of a layer, or undefined if the stage that makes it did not. */
function optionalRaster(ctx: StageContext, layer: string): Float32Array | Uint8Array | undefined {
  try {
    return ctx.raster(layer);
  } catch {
    return undefined;
  }
}

/** A 0..1 map read from the Life stage: floats as they are, percent bytes scaled. */
function unit(r: Float32Array | Uint8Array, count: number): Float32Array {
  const out = new Float32Array(count);
  let max = 0;
  for (let i = 0; i < count; i++) max = Math.max(max, r[i]!);
  const k = r instanceof Uint8Array && max > 1 ? 1 / 100 : 1;
  for (let i = 0; i < count; i++) out[i] = Math.max(0, Math.min(1, r[i]! * k));
  return out;
}

/** What the simulation reads, taken from the upstream stages of a pipeline run. */
export function inputOf(ctx: StageContext): CivInput {
  const g = ctx.grid;
  const inputs = ctx.inputs;
  const sea = inputs.planet.seaLevelM;
  const height = heightsOf(ctx);
  const tempMean = ctx.raster("climate.temp.mean") as Float32Array;
  const precip = ctx.raster("climate.precip.annual") as Float32Array;
  const biome = ctx.raster("biomes.class") as Uint8Array;
  const river = ctx.raster("water.river") as Uint8Array;
  const lake = ctx.raster("water.lake") as Uint8Array;
  const resources: NonNullable<CivInput["resources"]> = {};
  if (ctx.has("resources")) {
    for (const k of [
      "fertile",
      "water",
      "metals",
      "coal",
      "salt",
      "stone",
      "timber",
      "fish",
      "game",
    ] as const) {
      const r = optionalRaster(ctx, `resources.${k}`);
      if (r instanceof Uint8Array) resources[k] = r;
    }
  }
  const scored = scoreSites({
    grid: g,
    height,
    seaLevelM: sea,
    tempMean,
    precip,
    biome,
    river,
    to: ctx.raster("water.to") as Float32Array,
    lake,
    resources,
  });
  const land = landMask(height, sea, lake, biome);
  let food: FoodMaps;
  const crops = ctx.has("life") ? optionalRaster(ctx, "life.crops") : undefined;
  const pasture = ctx.has("life") ? optionalRaster(ctx, "life.pasture") : undefined;
  const habit = ctx.has("life") ? optionalRaster(ctx, "life.habitability") : undefined;
  if (crops && pasture && habit) {
    food = {
      crops: unit(crops, g.count),
      pasture: unit(pasture, g.count),
      habit: unit(habit, g.count),
    };
    for (let i = 0; i < g.count; i++) {
      if (!land[i]) {
        food.crops[i] = 0;
        food.pasture[i] = 0;
        food.habit[i] = 0;
      }
    }
    // Where the Life stage says people can hardly live, a site is worth less.
    for (let i = 0; i < g.count; i++)
      scored.score[i] = scored.score[i]! * (0.4 + 0.6 * food.habit[i]!);
  } else {
    food = foodFallback({
      grid: g,
      land,
      tempMean,
      precip,
      biome,
      river,
      lake,
      fertility: fertilityOf,
      fertile: resources.fertile,
      freshWater: resources.water,
    });
  }
  const landmarks: LandmarkSite[] = [];
  if (ctx.has("landmarks")) {
    for (const f of ctx.upstream("landmarks").features) {
      if (f.geom === "point") {
        landmarks.push({
          id: f.id,
          kind: f.kind,
          position: (f as PointFeature).position,
          ...(typeof f.props["name"] === "string" ? { name: f.props["name"] } : {}),
        });
      }
    }
  }
  const forced: ForcedSite[] = [];
  for (const f of forcedSettlements(inputs)) {
    const cell = cellAt(g, f.position[0], f.position[1], f.position[2]);
    // On the sea, a lake or ice there is nothing for the simulation to settle.
    if (land[cell]) forced.push({ id: f.id, cell, source: f.source });
  }
  return {
    grid: g,
    seed: inputs.seed,
    radiusKm: EARTH_RADIUS_KM * inputs.planet.radiusEarth,
    seaLevelM: sea,
    settings: inputs.stages.civilisations,
    height,
    tempMean,
    precip,
    biome,
    river,
    lake,
    food,
    score: scored.score,
    reasons: scored.reasons,
    resources,
    landmarks,
    worldEvents: inputs.events.filter((e) => CIV_EVENT_KINDS.has(e.kind)),
    forced,
    mythMode: inputs.mythMode,
  };
}

const stub = listStages().find((d) => d.id === "civilisations")!;

export const civilisationsStage: StageDef = {
  ...stub,
  id: "civilisations",
  number: 11,
  title: "Civilisations",
  deps: ["height", "climate", "water", "biomes"],
  optionalDeps: ["erosion", "resources", "landmarks", "life"],
  built: true,
  mvp: true,
  inputsOf: (i) => ({
    s: i.stages.civilisations,
    skipped: settlementsSkipped(i) !== null,
    seaLevelM: i.planet.seaLevelM,
    radiusEarth: i.planet.radiusEarth,
    forced: forcedSettlements(i).map((f) => ({
      id: f.id,
      p: f.position.map((v) => Math.round(v * 1e4)),
      source: f.source,
    })),
    events: i.events.filter((e) => CIV_EVENT_KINDS.has(e.kind)),
  }),
  run: (ctx) => {
    if (settlementsSkipped(ctx.inputs)) return { rasters: {}, features: [] };
    ctx.progress(0, "Reading the land");
    const input = inputOf(ctx);
    ctx.throwIfCancelled();
    const result = simulate(input, {
      progress: (f, label) => ctx.progress(0.05 + 0.9 * f, label),
      check: () => ctx.throwIfCancelled(),
    });
    ctx.progress(0.97, "Drawing borders");
    const out = outputsOf(result, ctx.grid as Grid, ctx.inputs.seed);
    out.rasters["civilisations.habitability"] = input.score;
    ctx.progress(1);
    return out;
  },
};
