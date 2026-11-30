/**
 * How well each cell of the world suits a settlement (fresh water near, a river mouth or a
 * confluence, a navigable river, a sheltered coast, a mild climate, fertile ground, not too high),
 * and why. This was the whole of stage 11 before the simulation; now it is where the simulation
 * looks for places to found settlements, and the reasons it gives each one.
 */
import { type Grid } from "../../core/grid.ts";
import { type WorldInputs } from "../../core/worldState.ts";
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
} from "../biomes.ts";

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
  /**
   * The resource maps (percent) of the resources stage, when it has run: fertile soil, fresh
   * water and the deposits that make a site worth having. Without them the biome says all there is.
   */
  resources?: Partial<
    Record<"fertile" | "water" | "metals" | "coal" | "salt" | "stone", Uint8Array>
  >;
}

/** A deposit within a cell or its neighbours counts at this percent or more. */
const NEAR_DEPOSIT_PCT = 55;
const DEPOSIT_WORDS = {
  metals: "near ore",
  coal: "near coal",
  salt: "near salt",
  stone: "near stone",
} as const;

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
    const res = s.resources;
    // The biome's fertility, made more exact by the soil map when the resources stage has run.
    const soil = res?.fertile ? res.fertile[i]! / 100 : null;
    const fertile = soil === null ? fertilityOf(b) : 0.35 * fertilityOf(b) + 0.65 * soil;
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
    if (res?.water && res.water[i]! >= 60)
      water.push({ v: 0.25 + 0.5 * (res.water[i]! / 100), why: "fresh water" });
    if (water.length === 0) continue;
    water.sort((a, b2) => b2.v - a.v);
    const best = water[0]!;
    const bonus = Math.min(0.2, 0.07 * (water.length - 1));
    const waterScore = Math.min(1, best.v + bonus);

    const high =
      alt > SETTLE_HIGH_ALT_M
        ? 1 - (alt - SETTLE_HIGH_ALT_M) / (SETTLE_MAX_ALT_M - SETTLE_HIGH_ALT_M)
        : 1;
    // A deposit close by (ore, coal, salt or stone) makes a site worth more, and is said so.
    let deposit: string | null = null;
    if (res) {
      for (const [key, words] of Object.entries(DEPOSIT_WORDS)) {
        const map = res[key as keyof typeof DEPOSIT_WORDS];
        if (!map) continue;
        let best = map[i]!;
        for (let k = 0; k < 8; k++) {
          const j = g.nbr8[i * 8 + k]!;
          if (j !== i) best = Math.max(best, map[j]!);
        }
        // The first of ore, coal, salt and stone that is there: the rarer ones are named first.
        if (best >= NEAR_DEPOSIT_PCT && deposit === null) {
          deposit = words;
        }
      }
    }
    const depositBonus = deposit ? 1.12 : 1;
    score[i] = Math.min(
      1,
      waterScore * (0.35 + 0.65 * mild) * (0.15 + 0.85 * fertile) * clamp01(high) * depositBonus,
    );
    const why = water.slice(0, 2).map((w) => w.why);
    if (mild >= 0.6) why.push("mild");
    if (fertile >= 0.6) why.push(soil !== null ? "fertile soil" : "fertile");
    if (deposit) why.push(deposit);
    if (alt < 300) why.push("low ground");
    reasons[i] = why;
  }
  return { score, reasons };
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
