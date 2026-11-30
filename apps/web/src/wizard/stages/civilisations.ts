/**
 * Stage 11, civilisations: settlement sites only for now. Every land cell is scored for how well
 * people could live there (fresh water near, a river mouth or a confluence, a navigable river, a
 * sheltered coast, a mild climate, fertile ground, not too high), and well-spaced sites are picked
 * from the best. Each is a `settlement` point sized `town`, `city` or `capital-candidate`, and
 * keeps why it was chosen in `props.reasons` ("river mouth, mild, fertile") so the author can see.
 *
 * A world with no biosphere has no one to settle it: the stage makes nothing there (see
 * `settlementsSkipped`), unless myth mode is on.
 */
import { featureId } from "../core/edits.ts";
import { type Grid } from "../core/grid.ts";
import { type StageDef, listStages } from "../core/pipeline.ts";
import { type Vec3 } from "../core/util.ts";
import { type Feature, type WorldInputs } from "../core/worldState.ts";
import {
  ALPINE,
  COAST,
  FOREST,
  GRASSLAND,
  ICE,
  JUNGLE,
  OCEAN,
  SAVANNA,
  SCRUB,
  TAIGA,
  TUNDRA,
  WETLAND,
} from "./biomes.ts";
import { pickSpaced } from "./landmarks.ts";

/** Ground higher than this above the sea is never a settlement site (metres). */
export const SETTLE_MAX_ALT_M = 2500;
/** From here up the ground counts against a site. */
export const SETTLE_HIGH_ALT_M = 1200;
/** Sites scoring under this are not worth settling. */
export const SETTLE_MIN_SCORE = 0.12;

/** The reason the stage makes nothing, in words, or null when it does make settlements. */
export function settlementsSkipped(inputs: WorldInputs): string | null {
  if (inputs.planet.biosphere === "none" && !inputs.mythMode) {
    return "This planet has no life (its biosphere is none), so there is no one to settle it. Turn on myth mode, or give it a biosphere, to place settlements.";
  }
  return null;
}

/** How fertile the ground of a biome is, 0..1. */
const FERTILITY: Record<number, number> = {
  [GRASSLAND]: 1,
  [FOREST]: 0.85,
  [SAVANNA]: 0.75,
  [COAST]: 0.6,
  [JUNGLE]: 0.55,
  [WETLAND]: 0.45,
  [SCRUB]: 0.35,
  [TAIGA]: 0.35,
  [TUNDRA]: 0.12,
  [ALPINE]: 0.1,
};
export const fertilityOf = (biome: number): number => FERTILITY[biome] ?? 0.04;

export interface Site {
  cell: number;
  score: number;
  reasons: string[];
}

/** What `scoreSites` reads: plain rasters. */
export interface SiteInput {
  grid: Grid;
  height: Float32Array;
  seaLevelM: number;
  tempMean: Float32Array;
  precip: Float32Array;
  biome: Uint8Array;
  river: Uint8Array;
  to: Float32Array;
  lake: Uint8Array;
}

/** The habitability of every cell, 0..1 (0 for sea, ice, lakes and high mountains), and the reasons for it. */
export function scoreSites(s: SiteInput): { score: Float32Array; reasons: string[][] } {
  const g = s.grid;
  const score = new Float32Array(g.count);
  const reasons: string[][] = new Array<string[]>(g.count).fill([]);
  const land = (i: number) => s.height[i]! > s.seaLevelM;
  // How many river cells flow into each cell: two or more is a confluence.
  const feeders = new Uint8Array(g.count);
  for (let i = 0; i < g.count; i++) {
    const j = s.to[i]!;
    if (s.river[i] && j >= 0 && j !== i && j < g.count && s.river[j]) {
      feeders[j] = Math.min(255, feeders[j]! + 1);
    }
  }
  for (let i = 0; i < g.count; i++) {
    if (!land(i) || s.lake[i]) continue;
    const alt = s.height[i]! - s.seaLevelM;
    const b = s.biome[i]!;
    if (alt > SETTLE_MAX_ALT_M || b === ICE || b === OCEAN) continue;
    const t = s.tempMean[i]!;
    const mild = clamp01(1 - Math.abs(t - 15) / 22);
    const fertile = fertilityOf(b);
    if (fertile <= 0.04 && mild < 0.2) continue;

    let coast = false;
    let lakeShore = false;
    let nearRiver = false;
    let sheltered = false;
    let landN = 0;
    let all = 0;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (j === i) continue;
      all++;
      if (land(j)) landN++;
      else coast = true;
      if (s.lake[j]) lakeShore = true;
      if (s.river[j]) nearRiver = true;
    }
    sheltered = coast && landN >= all * 0.6 && landN < all;
    const onRiver = s.river[i]! > 0;
    const toCell = s.to[i]!;
    const mouth = onRiver && toCell >= 0 && toCell < g.count && !land(toCell);
    const confluence = feeders[i]! >= 2;
    const navigable = s.river[i]! >= 3;

    const water: { v: number; why: string }[] = [];
    if (mouth) water.push({ v: 1, why: "river mouth" });
    if (confluence) water.push({ v: 0.85, why: "confluence" });
    if (onRiver && navigable) water.push({ v: 0.8, why: "navigable river" });
    if (onRiver) water.push({ v: 0.65, why: "on a river" });
    else if (nearRiver) water.push({ v: 0.55, why: "by a river" });
    if (lakeShore) water.push({ v: 0.7, why: "lake shore" });
    if (sheltered) water.push({ v: 0.75, why: "sheltered coast" });
    else if (coast) water.push({ v: 0.5, why: "coast" });
    if (s.precip[i]! > 600) water.push({ v: 0.3, why: "rain" });
    if (water.length === 0) continue;
    water.sort((a, b2) => b2.v - a.v);
    const best = water[0]!;
    const bonus = Math.min(0.2, 0.07 * (water.length - 1));
    const waterScore = Math.min(1, best.v + bonus);

    const high =
      alt > SETTLE_HIGH_ALT_M
        ? 1 - (alt - SETTLE_HIGH_ALT_M) / (SETTLE_MAX_ALT_M - SETTLE_HIGH_ALT_M)
        : 1;
    score[i] = waterScore * (0.35 + 0.65 * mild) * (0.15 + 0.85 * fertile) * clamp01(high);
    const why = water.slice(0, 2).map((w) => w.why);
    if (mild >= 0.6) why.push("mild");
    if (fertile >= 0.6) why.push("fertile");
    if (alt < 300) why.push("low ground");
    reasons[i] = why;
  }
  return { score, reasons };
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

export type SettlementSize = "town" | "city" | "capital-candidate";

/** The size of the site that ranks `rank` (0 best) among `count`: a few capitals, some cities, towns. */
export function sizeOf(rank: number, count: number): SettlementSize {
  const capitals = Math.max(1, Math.round(count / 8));
  if (rank < capitals) return "capital-candidate";
  if (rank < capitals + Math.round(count * 0.3)) return "city";
  return "town";
}

/** Picks well-spaced sites, best first. */
export function pickSites(
  grid: Grid,
  scored: { score: Float32Array; reasons: string[][] },
  count: number,
  landAreaSr: number,
): Site[] {
  const candidates = [];
  for (let i = 0; i < grid.count; i++) {
    if (scored.score[i]! >= SETTLE_MIN_SCORE) {
      candidates.push({ cell: i, score: scored.score[i]!, props: {} });
    }
  }
  const apart = Math.max(0.05, 0.55 * Math.sqrt(landAreaSr / Math.max(1, count)));
  return pickSpaced(grid, candidates, count, apart).map((c) => ({
    cell: c.cell,
    score: c.score,
    reasons: scored.reasons[c.cell]!,
  }));
}

const stub = listStages().find((d) => d.id === "civilisations")!;

export const civilisationsStage: StageDef = {
  ...stub,
  id: "civilisations",
  number: 11,
  title: "Civilisations",
  deps: ["height", "climate", "water", "biomes"],
  built: true,
  mvp: true,
  inputsOf: (i) => ({
    count: i.stages.civilisations.settlements,
    skipped: settlementsSkipped(i) !== null,
    seaLevelM: i.planet.seaLevelM,
  }),
  run: (ctx) => {
    if (settlementsSkipped(ctx.inputs)) return { rasters: {}, features: [] };
    ctx.progress(0, "Scoring where people could live");
    const g = ctx.grid;
    const sea = ctx.inputs.planet.seaLevelM;
    const height = ctx.raster("height.v0") as Float32Array;
    const scored = scoreSites({
      grid: g,
      height,
      seaLevelM: sea,
      tempMean: ctx.raster("climate.temp.mean") as Float32Array,
      precip: ctx.raster("climate.precip.annual") as Float32Array,
      biome: ctx.raster("biomes.class") as Uint8Array,
      river: ctx.raster("water.river") as Uint8Array,
      to: ctx.raster("water.to") as Float32Array,
      lake: ctx.raster("water.lake") as Uint8Array,
    });
    ctx.throwIfCancelled();
    ctx.progress(0.7, "Choosing sites");
    let landArea = 0;
    for (let i = 0; i < g.count; i++) if (height[i]! > sea) landArea += g.area[i]!;
    const sites = pickSites(g, scored, ctx.inputs.stages.civilisations.settlements, landArea);
    const used = new Set<string>();
    const features = sites.map((site, rank): Feature => {
      const position: Vec3 = [g.x[site.cell]!, g.y[site.cell]!, g.z[site.cell]!];
      let id = featureId(ctx.inputs.seed, "settlement", position);
      for (let k = 2; used.has(id); k++)
        id = `${featureId(ctx.inputs.seed, "settlement", position)}-${k}`;
      used.add(id);
      return {
        id,
        kind: "settlement",
        stage: "civilisations",
        geom: "point",
        position,
        props: {
          size: sizeOf(rank, sites.length),
          score: Math.round(site.score * 100) / 100,
          reasons: site.reasons.join(", "),
          rank: rank + 1,
        },
      };
    });
    ctx.progress(1);
    return { rasters: { "civilisations.habitability": scored.score }, features };
  },
};
