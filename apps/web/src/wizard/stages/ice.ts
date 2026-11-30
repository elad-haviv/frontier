/**
 * Ice and snow, worked out from a year of temperature and rain. Pure functions over plain rasters,
 * so they are tested without the pipeline; the climate stage (stage 4) calls them and publishes:
 *
 *   climate.snow.MM       snow cover of the land in month MM, 0..100 (percent)
 *   climate.seaice.MM     sea ice cover of the sea in month MM, 0..100 (percent)
 *   climate.ice.thickness permanent land ice (ice sheets and glaciers) in metres, 0 where none
 *
 * Rules, kept simple on purpose:
 *  - Permanent land ice where even the warmest month is at or below freezing, in a cold region
 *    where at least `ICE_MIN_SNOW_MM` of rain a year falls as snow somewhere (the ice flows out
 *    over the dry middle of a sheet). A cold region where it never snows (a polar desert) stays bare.
 *  - Its thickness grows from the margin toward the middle like a dome, a little more where it snows more.
 *  - Seasonal snow lies on land whose month is colder than about freezing.
 *  - Sea ice covers sea whose month is colder than about the freezing point of sea water.
 *  - The sea level the ice holds back is its volume spread over the sea (`iceSeaEquivalentM`).
 */
import type { Grid } from "../core/grid.ts";
import { clamp } from "../core/util.ts";

/** The warmest month must be at or below this (deg C) for ice to last the year. */
export const ICE_TMAX_C = 0;
/** Snow (mm of water a year) needed to keep ice. */
export const ICE_MIN_SNOW_MM = 12;
/** Ice at its margin, and how much more the middle of a big sheet adds (metres). */
export const ICE_EDGE_M = 80;
export const ICE_DOME_M = 2200;
/** An ice sheet reaches its full dome this far (radians) from its margin. */
export const ICE_DOME_RAD = 0.2;
/** Ice is lighter than the water it came from. */
export const ICE_DENSITY = 0.917;

/** The share of precipitation that falls as snow at a monthly mean temperature: 1 at -1 C or colder, 0 at +3 C or warmer. */
export function snowShare(tempC: number): number {
  return clamp((3 - tempC) / 4, 0, 1);
}

/** Snow cover of land at a monthly mean temperature, 0..1: complete at -3 C or colder, none at +1 C. */
export function snowCover(tempC: number): number {
  return clamp((1 - tempC) / 4, 0, 1);
}

/** Sea ice cover at a monthly mean temperature, 0..1: complete at -12 C or colder, none at -4 C. */
export function seaIceCover(tempC: number): number {
  return clamp((-4 - tempC) / 8, 0, 1);
}

export interface IceInput {
  grid: Grid;
  /** 1 for land, 0 for sea. */
  land: Uint8Array;
  /** The warmest month, deg C. */
  tempMax: Float32Array;
  /** Snow that falls in a year, in mm of water. */
  snowMm: Float32Array;
}

/** Permanent land ice in metres (0 where there is none). */
export function landIce(input: IceInput): Float32Array {
  const { grid: g, land, tempMax, snowMm } = input;
  const out = new Float32Array(g.count);
  const has = new Uint8Array(g.count);
  // Cold land that gets snow is where ice builds; it spreads over the cold land joined to it, which
  // is how the dry middle of a sheet (a polar desert) is covered too.
  const cold = (i: number) => land[i] === 1 && tempMax[i]! <= ICE_TMAX_C;
  const spread: number[] = [];
  for (let i = 0; i < g.count; i++) {
    if (cold(i) && snowMm[i]! >= ICE_MIN_SNOW_MM) {
      has[i] = 1;
      spread.push(i);
    }
  }
  for (let q = 0; q < spread.length; q++) {
    const i = spread[q]!;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (!has[j] && cold(j)) {
        has[j] = 1;
        spread.push(j);
      }
    }
  }
  // Steps from the margin, over the four edge neighbours (a flood from the cells at the edge).
  const steps = new Int32Array(g.count).fill(-1);
  const queue: number[] = [];
  for (let i = 0; i < g.count; i++) {
    if (!has[i]) continue;
    for (let k = 0; k < 4; k++) {
      const j = g.nbr4[i * 4 + k]!;
      if (j !== i && !has[j]) {
        steps[i] = 0;
        queue.push(i);
        break;
      }
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]!;
    for (let k = 0; k < 4; k++) {
      const j = g.nbr4[i * 4 + k]!;
      if (has[j] && steps[j]! < 0) {
        steps[j] = steps[i]! + 1;
        queue.push(j);
      }
    }
  }
  for (let i = 0; i < g.count; i++) {
    if (!has[i]) continue;
    // A sheet that covers the whole world has no margin: give it the full dome.
    const d = steps[i]! < 0 ? ICE_DOME_RAD : steps[i]! * g.cellWidth;
    const dome = Math.sqrt(Math.min(1, d / ICE_DOME_RAD));
    const rich = clamp(0.6 + snowMm[i]! / 400, 0.6, 1.2);
    out[i] = (ICE_EDGE_M + ICE_DOME_M * dome) * rich;
  }
  return out;
}

/**
 * The metres of sea level the ice holds back: its volume as water, spread over the sea. `sea` is 1
 * for sea cells. 0 for a world with no sea.
 */
export function iceSeaEquivalentM(
  grid: Grid,
  thickness: ArrayLike<number>,
  sea: Uint8Array,
): number {
  let volume = 0;
  let ocean = 0;
  for (let i = 0; i < grid.count; i++) {
    if (sea[i] === 1) ocean += grid.area[i]!;
    volume += grid.area[i]! * thickness[i]! * ICE_DENSITY;
  }
  return ocean > 0 ? volume / ocean : 0;
}

/** How far an ice age (0..1) would lower the sea, in metres: the last glacial maximum was about 120 m. */
export const ICE_AGE_SEA_DROP_M = 120;
export const iceAgeSeaDropM = (strength: number): number =>
  Math.round(ICE_AGE_SEA_DROP_M * clamp(strength, 0, 1));
/** How much colder an ice age at full strength makes the whole world (deg C). */
export const ICE_AGE_COOLING_C = 6;
