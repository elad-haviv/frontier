/**
 * Hotspots: plumes that stay put in the mantle while the plates drift over them. Each one burns
 * through whatever plate is above it and leaves a volcano; as the plate carries it away a new one
 * forms, so the volcanoes make a chain that gets older along the way the plate went. The chain is
 * therefore a small circle round the plate's Euler pole, with the active volcano at its young end.
 */
import { type Grid, cellAt } from "../../core/grid.ts";
import { type Rng, type Vec3, dot, hashInts } from "../../core/util.ts";
import { type PlateSet } from "./generate.ts";
import { moveFor } from "./motion.ts";

export interface Hotspot {
  index: number;
  /** Where the plume is (fixed in space), a unit vector. */
  position: Vec3;
  /** 0.5..1: how strong. */
  strength: number;
}

export interface TrackPoint {
  position: Vec3;
  /** Million years since the volcano was active. */
  ageMyr: number;
  /** 0..1: how much of it still stands (young is high). */
  standing: number;
  plate: number;
}

/** Volcanoes older than this are seamounts under the sea (Myr). */
export const TRACK_MAX_MYR = 90;

export function placeHotspots(
  grid: Grid,
  set: PlateSet,
  crust: Uint8Array,
  rng: Rng,
  count: number,
): Hotspot[] {
  const out: Hotspot[] = [];
  for (let k = 0; k < count; k++) {
    let pick: Vec3 | null = null;
    for (let t = 0; t < 40 && !pick; t++) {
      const v = rng.onSphere();
      const c = cellAt(grid, v[0], v[1], v[2]);
      // Mostly under the ocean, as most of the world's are; never on a plate boundary.
      if (crust[c] && rng.next() < 0.7) continue;
      let edge = false;
      for (let q = 0; q < 8 && !edge; q++) edge = set.start[grid.nbr8[c * 8 + q]!] !== set.start[c];
      if (edge) continue;
      if (out.some((h) => dot(h.position, v) > Math.cos(0.5))) continue;
      pick = v;
    }
    const strength = 0.55 + 0.45 * rng.next();
    out.push({ index: k, position: pick ?? rng.onSphere(), strength });
  }
  return out;
}

/**
 * The volcanoes a hotspot has made, young to old, where they are now. `plateAt(point, ago)` says
 * which plate lay over a point `ago` million years before today (or -1 when none did).
 */
export function trackOf(
  h: Hotspot,
  set: PlateSet,
  plateAt: (point: Vec3, agoMyr: number) => number,
  steps = 36,
  maxAge = TRACK_MAX_MYR,
): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (let j = 0; j <= steps; j++) {
    const age = (j / steps) * maxAge;
    const p = plateAt(h.position, age);
    if (p < 0) continue;
    const position = moveFor(h.position, set.plates[p]!.motion, age);
    const standing = h.strength * Math.pow(1 - age / maxAge, 1.3);
    out.push({ position, ageMyr: Math.round(age * 10) / 10, standing, plate: p });
  }
  return out;
}

/** A number in 0..1 that depends only on a place and a salt (for ages that must not change on a re-run). */
export function hash01(v: Vec3, salt: number): number {
  const q = (x: number) => Math.round(x * 40);
  return hashInts(q(v[0]), q(v[1]), q(v[2]), salt) / 4294967296;
}
