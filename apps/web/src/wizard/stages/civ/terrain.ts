/**
 * What the land offers and what it costs to cross: food fields (from the Life stage when it has
 * run, else from soil, fresh water and climate), carrying capacity at a technology level, and the
 * per-edge travel cost used by territory, roads and armies. Pure functions on plain rasters.
 */
import { type Grid } from "../../core/grid.ts";
import { clamp } from "../../core/util.ts";
import {
  ALPINE,
  COAST,
  FOREST,
  GRASSLAND,
  ICE,
  JUNGLE,
  OCEAN,
  ROCK,
  SAND,
  SAVANNA,
  SCRUB,
  TAIGA,
  TUNDRA,
  WETLAND,
} from "../biomes.ts";
import { type CivInput, type FoodMaps } from "./types.ts";

const clamp01 = (v: number): number => clamp(v, 0, 1);
const smooth01 = (t: number): number => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

/** How good a biome's grass is for herds, 0..1. */
const PASTURE: Record<number, number> = {
  [GRASSLAND]: 1,
  [SAVANNA]: 0.9,
  [SCRUB]: 0.5,
  [COAST]: 0.5,
  [FOREST]: 0.35,
  [WETLAND]: 0.3,
  [ALPINE]: 0.3,
  [TUNDRA]: 0.25,
  [TAIGA]: 0.2,
  [JUNGLE]: 0.15,
  [SAND]: 0.08,
  [ROCK]: 0.05,
};

/** The inputs `foodFallback` reads. */
export interface FoodFallbackInput {
  grid: Grid;
  land: Uint8Array;
  tempMean: Float32Array;
  precip: Float32Array;
  biome: Uint8Array;
  river: Uint8Array;
  lake: Uint8Array;
  fertility: (biome: number) => number;
  /** Percent maps of the resources stage, where it has run. */
  fertile?: Uint8Array | undefined;
  freshWater?: Uint8Array | undefined;
}

/** Food from soil, fresh water and climate, when the Life stage has not run. All 0..1. */
export function foodFallback(s: FoodFallbackInput): FoodMaps {
  const n = s.grid.count;
  const crops = new Float32Array(n);
  const pasture = new Float32Array(n);
  const habit = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!s.land[i]) continue;
    const b = s.biome[i]!;
    if (b === ICE || b === OCEAN) continue;
    const t = s.tempMean[i]!;
    const p = s.precip[i]!;
    const mild = clamp01(1 - Math.abs(t - 16) / 24);
    const soil = s.fertile ? s.fertile[i]! / 100 : s.fertility(b);
    let wet = clamp01(p / 700);
    // Fresh water at hand: a river or a lake beside the cell makes dry ground farmable.
    let nearWater = s.river[i]! > 0 || s.lake[i]! > 0;
    if (!nearWater) {
      for (let k = 0; k < 8; k++) {
        const j = s.grid.nbr8[i * 8 + k]!;
        if (s.river[j]! > 0 || s.lake[j]! > 0) {
          nearWater = true;
          break;
        }
      }
    }
    const fresh = s.freshWater ? s.freshWater[i]! / 100 : nearWater ? 0.8 : wet;
    if (nearWater) wet = Math.max(wet, 0.45 + 0.3 * (s.river[i]! >= 3 ? 1 : 0.5));
    const frost = t < -2 ? 0 : clamp01((t + 2) / 8);
    crops[i] = clamp01(soil * Math.pow(mild, 0.7) * wet * frost);
    pasture[i] = clamp01((PASTURE[b] ?? 0.1) * (0.3 + 0.7 * mild) * clamp01(p / 300));
    habit[i] = clamp01(0.5 * Math.max(crops[i]!, pasture[i]!) + 0.3 * fresh + 0.2 * mild);
  }
  return { crops, pasture, habit };
}

/** Where people can live and walk: land that is neither sea nor lake. */
export function landMask(
  height: Float32Array,
  seaLevelM: number,
  lake: Uint8Array,
  biome: Uint8Array,
): Uint8Array {
  const out = new Uint8Array(height.length);
  for (let i = 0; i < height.length; i++) {
    out[i] = height[i]! > seaLevelM && !lake[i] && biome[i] !== OCEAN ? 1 : 0;
  }
  return out;
}

/** The connected landmasses (8-neighbour), numbered from 1; 0 for sea. Returns the ids and the count. */
export function landmasses(grid: Grid, land: Uint8Array): { id: Uint16Array; count: number } {
  const id = new Uint16Array(grid.count);
  let count = 0;
  const stack: number[] = [];
  for (let s = 0; s < grid.count; s++) {
    if (!land[s] || id[s]) continue;
    count++;
    id[s] = count;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      for (let k = 0; k < 8; k++) {
        const j = grid.nbr8[i * 8 + k]!;
        if (j !== i && land[j] && !id[j]) {
          id[j] = count;
          stack.push(j);
        }
      }
    }
  }
  return { id, count };
}

/** Square kilometres of every cell. */
export function cellAreaKm2(grid: Grid, radiusKm: number): Float32Array {
  const out = new Float32Array(grid.count);
  for (let i = 0; i < grid.count; i++) out[i] = grid.area[i]! * radiusKm * radiusKm;
  return out;
}

/** The distance in km from each cell to each of its eight neighbours (0 where there is none). */
export function neighbourKm(grid: Grid, radiusKm: number): Float32Array {
  const out = new Float32Array(grid.count * 8);
  for (let i = 0; i < grid.count; i++) {
    for (let k = 0; k < 8; k++) {
      const j = grid.nbr8[i * 8 + k]!;
      if (j === i) continue;
      const d = grid.x[i]! * grid.x[j]! + grid.y[i]! * grid.y[j]! + grid.z[i]! * grid.z[j]!;
      out[i * 8 + k] = Math.acos(clamp(d, -1, 1)) * radiusKm;
    }
  }
  return out;
}

/** Per-cell fixed bonuses to what the land feeds. */
export interface Bonuses {
  /** 1 .. 1.35: rivers feed (fish, silt, water). */
  river: Float32Array;
  /** 1 .. 1.25: coasts feed (fish, salt). */
  coast: Float32Array;
}

export function bonusesOf(grid: Grid, land: Uint8Array, river: Uint8Array): Bonuses {
  const rb = new Float32Array(grid.count).fill(1);
  const cb = new Float32Array(grid.count).fill(1);
  for (let i = 0; i < grid.count; i++) {
    if (!land[i]) continue;
    let nearRiver = river[i]! > 0;
    let coast = false;
    for (let k = 0; k < 8; k++) {
      const j = grid.nbr8[i * 8 + k]!;
      if (j === i) continue;
      if (river[j]! > 0) nearRiver = true;
      if (!land[j]) coast = true;
    }
    if (river[i]! > 0) rb[i] = river[i]! >= 3 ? 1.35 : 1.2;
    else if (nearRiver) rb[i] = 1.1;
    if (coast) cb[i] = 1.2;
  }
  return { river: rb, coast: cb };
}

/**
 * People per square kilometre the land can feed at technology `tech` (0..1), for a cell with these
 * food values: foragers on whatever grows, farmers on crops once agriculture is known, herders on
 * pasture. Magic (0..1) adds to what the technology yields.
 */
export function capacityDensity(
  crops: number,
  pasture: number,
  habit: number,
  tech: number,
  magic = 0,
): number {
  const t = clamp01(tech + magic * 0.18 * (0.3 + tech));
  const forage = 0.3 * habit;
  const farm = smooth01((t - 0.1) / 0.2) * crops * (4 + 22 * t);
  const herd = smooth01((t - 0.08) / 0.2) * pasture * (1 + 3.5 * t);
  return (forage + farm + herd) * (1 + 0.25 * magic * t);
}

/** Terrain data the travel costs are built from. */
export interface TravelInput {
  grid: Grid;
  height: Float32Array;
  seaLevelM: number;
  biome: Uint8Array;
  river: Uint8Array;
  lake: Uint8Array;
  land: Uint8Array;
  km: Float32Array;
}

/** How hard a cell is to cross, as a multiple of flat open ground. */
function terrainFactor(i: number, s: TravelInput): number {
  const b = s.biome[i]!;
  const alt = s.height[i]! - s.seaLevelM;
  let f = 1;
  if (alt > 1000) f += Math.min(5, (alt - 1000) / 600);
  switch (b) {
    case SAND:
      f *= 2.2;
      break;
    case ROCK:
      f *= 2;
      break;
    case JUNGLE:
      f *= 1.9;
      break;
    case WETLAND:
      f *= 2.4;
      break;
    case FOREST:
    case TAIGA:
      f *= 1.3;
      break;
    case ICE:
      f *= 6;
      break;
    case TUNDRA:
    case ALPINE:
      f *= 1.5;
      break;
    default:
      break;
  }
  return f;
}

/**
 * Per-edge cost in km of effort for people on foot or horse (`count * 8`): ground costs by
 * terrain and by climb, a river carries travellers along its own cells (cheap) and a big river is
 * a barrier to cross, a lake is a ferry, the sea is closed. Infinity = cannot be crossed.
 */
export function landEdgeCosts(s: TravelInput): Float32Array {
  const g = s.grid;
  const out = new Float32Array(g.count * 8).fill(Infinity);
  const fac = new Float32Array(g.count);
  for (let i = 0; i < g.count; i++) fac[i] = s.land[i] ? terrainFactor(i, s) : 0;
  for (let i = 0; i < g.count; i++) {
    const iLand = s.land[i]! > 0;
    const iLake = s.lake[i]! > 0;
    if (!iLand && !iLake) continue;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (j === i) continue;
      const jLand = s.land[j]! > 0;
      const jLake = s.lake[j]! > 0;
      if (!jLand && !jLake) continue;
      const km = s.km[i * 8 + k]!;
      let f: number;
      if (iLake || jLake) {
        f = 3.5;
      } else {
        const dh = Math.abs(s.height[i]! - s.height[j]!);
        const climb = Math.min(5, dh / 250);
        f = 0.5 * (fac[i]! + fac[j]!) + climb;
        const ri = s.river[i]!;
        const rj = s.river[j]!;
        if (ri > 0 && rj > 0) f *= ri >= 3 && rj >= 3 ? 0.3 : 0.5;
        else if ((ri >= 3 && rj === 0) || (rj >= 3 && ri === 0)) f += 0.7;
      }
      out[i * 8 + k] = km * f;
    }
  }
  return out;
}

/** Per-edge cost of sailing between sea cells: cheap, a little dearer under sea ice. */
export function seaEdgeCosts(
  grid: Grid,
  sea: Uint8Array,
  biome: Uint8Array,
  km: Float32Array,
): Float32Array {
  const out = new Float32Array(grid.count * 8).fill(Infinity);
  for (let i = 0; i < grid.count; i++) {
    if (!sea[i]) continue;
    for (let k = 0; k < 8; k++) {
      const j = grid.nbr8[i * 8 + k]!;
      if (j === i || !sea[j]) continue;
      const ice = biome[i] === ICE || biome[j] === ICE;
      out[i * 8 + k] = km[i * 8 + k]! * (ice ? 4 : 0.45);
    }
  }
  return out;
}

/** Open water the ships can use: neither land nor lake. */
export function seaMask(land: Uint8Array, lake: Uint8Array): Uint8Array {
  const out = new Uint8Array(land.length);
  for (let i = 0; i < land.length; i++) out[i] = !land[i] && !lake[i] ? 1 : 0;
  return out;
}

/** A land cell beside the sea is a coast; returns a sea cell next to it or -1. */
export function seaNeighbour(grid: Grid, i: number, sea: Uint8Array): number {
  for (let k = 0; k < 4; k++) {
    const j = grid.nbr8[i * 8 + k]!;
    if (j !== i && sea[j]) return j;
  }
  for (let k = 4; k < 8; k++) {
    const j = grid.nbr8[i * 8 + k]!;
    if (j !== i && sea[j]) return j;
  }
  return -1;
}

/** The world as the simulation needs it, built once from the inputs. */
export interface Terrain {
  land: Uint8Array;
  sea: Uint8Array;
  isle: Uint16Array;
  isleCount: number;
  km: Float32Array;
  areaKm2: Float32Array;
  edge: Float32Array;
  bonus: Bonuses;
  landAreaKm2: number;
}

export function buildTerrain(inp: CivInput): Terrain {
  const g = inp.grid;
  const land = landMask(inp.height, inp.seaLevelM, inp.lake, inp.biome);
  const km = neighbourKm(g, inp.radiusKm);
  const { id: isle, count: isleCount } = landmasses(g, land);
  const areaKm2 = cellAreaKm2(g, inp.radiusKm);
  let landAreaKm2 = 0;
  for (let i = 0; i < g.count; i++) if (land[i]) landAreaKm2 += areaKm2[i]!;
  return {
    land,
    sea: seaMask(land, inp.lake),
    isle,
    isleCount,
    km,
    areaKm2,
    edge: landEdgeCosts({
      grid: g,
      height: inp.height,
      seaLevelM: inp.seaLevelM,
      biome: inp.biome,
      river: inp.river,
      lake: inp.lake,
      land,
      km,
    }),
    bonus: bonusesOf(g, land, inp.river),
    landAreaKm2,
  };
}
