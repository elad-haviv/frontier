/**
 * What the ground costs a traveller, per edge of the map, in terms that do not depend on how big a
 * cell is: effort per km for the kind of ground, metres climbed, a fixed delay for a crossing, and
 * which edges are a ferry. The Civilisations stage has its own per-edge costs (`landEdgeCosts`) that
 * were tuned for a 100 to 200 km cell; there a climb or a river costs the same whatever the length of
 * the edge, which is wrong for a 1.4 km cell, and a lake is priced as rough ground. Here a climb is
 * time by the metre (the rule of thumb of an hour for every 600 m up on foot), a river is a delay
 * (a ford or a ferry), and a lake is a boat.
 */
import type { Grid } from "../core/grid.ts";
import {
  ALPINE,
  FOREST,
  ICE,
  JUNGLE,
  ROCK,
  SAND,
  TAIGA,
  TUNDRA,
  WETLAND,
} from "../stages/biomes.ts";

/** Kilometres a day by ferry or hired boat on a lake. */
export const FERRY_KM_PER_DAY = 60;
/** Days to cross a big river on foot or horse (a ford, a ferry): paid on the way in and the way out. */
export const RIVER_CROSSING_DAYS = 0.5;
/** Days to get on and off a ferry: paid on the way in and the way out. */
export const FERRY_EMBARK_DAYS = 0.5;
/** Hours of travelling in a day on foot or horse. */
export const TRAVEL_HOURS_PER_DAY = 8;
/** Metres of climbing that cost an hour, on foot and by horse. */
export const CLIMB_M_PER_HOUR = { foot: 600, horse: 800 } as const;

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

export interface Ground {
  /** Effort per km on this edge, 1 on flat open ground; Infinity where there is no way. */
  factor: Float32Array;
  /** Metres climbed going along the edge (0 going down). */
  rise: Float32Array;
  /** Days of delay for the crossing the edge starts or ends (a big river, getting on or off a ferry). */
  cross: Float32Array;
  /** 1 where the edge is travelled by boat. */
  ferry: Uint8Array;
}

/** How hard a cell is to cross, as a multiple of flat open ground. */
function terrainFactor(biome: number, altM: number): number {
  let f = 1;
  if (altM > 1000) f += Math.min(5, (altM - 1000) / 600);
  switch (biome) {
    case SAND:
      return f * 2.2;
    case ROCK:
      return f * 2;
    case JUNGLE:
      return f * 1.9;
    case WETLAND:
      return f * 2.4;
    case FOREST:
    case TAIGA:
      return f * 1.5;
    case ICE:
      return f * 6;
    case TUNDRA:
    case ALPINE:
      return f * 1.5;
    default:
      return f;
  }
}

export function travelGround(s: TravelInput): Ground {
  const g = s.grid;
  const factor = new Float32Array(g.count * 8).fill(Infinity);
  const rise = new Float32Array(g.count * 8);
  const cross = new Float32Array(g.count * 8);
  const ferry = new Uint8Array(g.count * 8);
  const fac = new Float32Array(g.count);
  for (let i = 0; i < g.count; i++)
    fac[i] = s.land[i] ? terrainFactor(s.biome[i]!, s.height[i]! - s.seaLevelM) : 0;
  for (let i = 0; i < g.count; i++) {
    const iLake = s.lake[i]! > 0;
    if (!s.land[i] && !iLake) continue;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (j === i) continue;
      const jLake = s.lake[j]! > 0;
      if (!s.land[j] && !jLake) continue;
      const e = i * 8 + k;
      if (iLake || jLake) {
        factor[e] = 1;
        ferry[e] = 1;
        // Getting on or off: half the delay on each side.
        cross[e] = iLake !== jLake ? FERRY_EMBARK_DAYS / 2 : 0;
        continue;
      }
      factor[e] = 0.5 * (fac[i]! + fac[j]!);
      rise[e] = Math.max(0, s.height[j]! - s.height[i]!);
      const ri = s.river[i]!;
      const rj = s.river[j]!;
      if ((ri >= 3 && rj === 0) || (rj >= 3 && ri === 0)) cross[e] = RIVER_CROSSING_DAYS / 2;
    }
  }
  return { factor, rise, cross, ferry };
}
