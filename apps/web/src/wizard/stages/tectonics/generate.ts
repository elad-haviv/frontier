/**
 * Making the plates: where each one is, how big, and how it moves.
 *
 * The same seed, plate count and re-roll always make the same plates. The partition is a
 * weighted Voronoi split of the sphere whose boundaries are bent by two noise fields, so plates
 * are uneven, as real ones are. In both modes the plates are fitted to the crust of stage 1: each
 * big continent sits wholly inside plates of its own (a boundary may cross an ocean or hug a
 * coast, never cut a continent unless it is huge), and the rest of the plates fill the oceans. In
 * "inferred" mode the crust is today's and nothing moves; in "forward" mode it is the start, and the
 * continents then ride on their plates as wholes (they break up only where a boundary was put
 * through them: by a huge size, a brush stroke, or a plate pinned by hand).
 *
 * Motions are drawn several times and the most plausible draw is kept (some plates closing, some
 * opening, some sliding), because a random draw is often all one thing.
 */
import { type Grid, cellAt } from "../../core/grid.ts";
import { evalStack, layer } from "../../core/noise.ts";
import { type PlateOverride, type PlatesSettings } from "../../core/worldState.ts";
import { type Rng, type Vec3, dot, makeRng, normalise } from "../../core/util.ts";
import { type Dynamics, classifyEdges } from "./classify.ts";
import { type Motion, motionOf } from "./motion.ts";

const RAD = Math.PI / 180;

export interface Plate {
  index: number;
  name: string;
  centre: Vec3;
  motion: Motion;
  /** Which of two ocean plates dives under the other: the higher rank. */
  rank: number;
  locked: boolean;
}

export interface PlateSet {
  plates: Plate[];
  /** The plate each cell belongs to at the start (forward) or today (inferred). */
  start: Uint8Array;
}

const vecAt = (g: Grid, i: number): Vec3 => [g.x[i]!, g.y[i]!, g.z[i]!];
const angle = (a: Vec3, b: Vec3): number => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
const fromLatLonDeg = (lat: number, lon: number): Vec3 => {
  const c = Math.cos(lat * RAD);
  return [c * Math.sin(lon * RAD), Math.sin(lat * RAD), c * Math.cos(lon * RAD)];
};

/** Connected groups of cells with `crust` 1 (8 neighbours), biggest first, with their area. */
export function continents(grid: Grid, crust: Uint8Array): { cells: number[]; area: number }[] {
  const seen = new Uint8Array(grid.count);
  const out: { cells: number[]; area: number }[] = [];
  for (let s = 0; s < grid.count; s++) {
    if (seen[s] || !crust[s]) continue;
    const cells: number[] = [];
    const stack = [s];
    seen[s] = 1;
    let area = 0;
    while (stack.length) {
      const i = stack.pop()!;
      cells.push(i);
      area += grid.area[i]!;
      for (let k = 0; k < 8; k++) {
        const j = grid.nbr8[i * 8 + k]!;
        if (!seen[j] && crust[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    out.push({ cells, area });
  }
  return out.sort((a, b) => b.area - a.area || a.cells[0]! - b.cells[0]!);
}

/** A landmass counts when it is at least this share of the planet: 20 cells of the full-size grid. */
const MIN_LANDMASS_SHARE = 20 / 55296;

/** How much of the planet is land (0..1) and how many landmasses there are (the tiny specks are not counted). */
export function landSummary(grid: Grid, crust: Uint8Array): { share: number; landmasses: number } {
  let land = 0;
  for (let i = 0; i < grid.count; i++) if (crust[i]) land += grid.area[i]!;
  const whole = 4 * Math.PI;
  const landmasses = continents(grid, crust).filter(
    (c) => c.area / whole >= MIN_LANDMASS_SHARE,
  ).length;
  return { share: land / whole, landmasses };
}

/** The point on the sphere farthest from all of `have`, out of `tries` random candidates. */
function farthest(rng: Rng, have: readonly Vec3[], tries: number, ok: (v: Vec3) => boolean): Vec3 {
  let best: Vec3 = rng.onSphere();
  let bestGap = -1;
  for (let t = 0; t < tries; t++) {
    const c = rng.onSphere();
    if (!ok(c)) continue;
    let gap = Math.PI;
    for (const h of have) gap = Math.min(gap, angle(c, h));
    if (gap > bestGap) {
      bestGap = gap;
      best = c;
    }
  }
  return best;
}

/** Where the plates' hearts go. Fixed ones (locked plates) come first and are never moved. */
function chooseCentres(
  grid: Grid,
  settings: PlatesSettings,
  crust: Uint8Array,
  rng: Rng,
): { centres: Vec3[]; fixed: boolean[]; owner: Int16Array | null } {
  const count = settings.count;
  const centres: (Vec3 | null)[] = new Array(count).fill(null);
  const fixed: boolean[] = new Array(count).fill(false);
  for (let i = 0; i < count; i++) {
    const o = settings.overrides[String(i)];
    if (o?.centreLat !== undefined && o.centreLon !== undefined) {
      centres[i] = fromLatLonDeg(o.centreLat, o.centreLon);
      fixed[i] = true;
    }
  }
  // owner[cell] = the continent's plates a continental cell may belong to (inferred mode), as a
  // bit set over plate numbers is too wide, so a continent number; -1 elsewhere.
  let owner: Int16Array | null = null;
  const free = (): number[] => centres.flatMap((c, i) => (c ? [] : [i]));
  {
    owner = new Int16Array(grid.count).fill(-1);
    const conts = continents(grid, crust);
    const mean = (4 * Math.PI) / count;
    let spare = free().length;
    const reserveOcean = count >= 5 ? 2 : 0;
    let c = 0;
    for (const cont of conts) {
      if (cont.area < mean * 0.08 || spare <= reserveOcean) break;
      const want = Math.max(1, Math.min(3, Math.round(cont.area / (mean * 1.6))));
      const take = Math.min(want, spare - reserveOcean);
      if (take <= 0) break;
      const seeds = seedInside(grid, cont.cells, take);
      const slots = free().slice(0, take);
      slots.forEach((slot, k) => (centres[slot] = seeds[k] ?? seeds[0]!));
      for (const cell of cont.cells) owner[cell] = c;
      spare -= take;
      c++;
    }
  }
  const have = (): Vec3[] => centres.filter((v): v is Vec3 => v !== null);
  for (const slot of free()) {
    const inOcean = (v: Vec3) => !crust[cellAt(grid, v[0], v[1], v[2])];
    centres[slot] = farthest(rng, have(), 40, inOcean);
  }
  return { centres: centres as Vec3[], fixed, owner };
}

/** `k` points spread inside a continent: its middle, then the farthest cells, settled by a few k-means steps. */
function seedInside(grid: Grid, cells: readonly number[], k: number): Vec3[] {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const c of cells) {
    sx += grid.x[c]! * grid.area[c]!;
    sy += grid.y[c]! * grid.area[c]!;
    sz += grid.z[c]! * grid.area[c]!;
  }
  const m = normalise([sx, sy, sz]);
  let first = cells[0]!;
  let bestDot = -2;
  for (const c of cells) {
    const d = dot(vecAt(grid, c), m);
    if (d > bestDot) {
      bestDot = d;
      first = c;
    }
  }
  let seeds: Vec3[] = [vecAt(grid, first)];
  while (seeds.length < k) {
    let pick = cells[0]!;
    let gap = -1;
    for (const c of cells) {
      const v = vecAt(grid, c);
      let g = Math.PI;
      for (const s of seeds) g = Math.min(g, angle(v, s));
      if (g > gap) {
        gap = g;
        pick = c;
      }
    }
    seeds.push(vecAt(grid, pick));
  }
  if (k > 1) {
    for (let it = 0; it < 3; it++) {
      const sum = seeds.map(() => [0, 0, 0] as Vec3);
      for (const c of cells) {
        const v = vecAt(grid, c);
        let at = 0;
        let best = -2;
        seeds.forEach((s, q) => {
          const d = dot(v, s);
          if (d > best) {
            best = d;
            at = q;
          }
        });
        sum[at]![0] += v[0];
        sum[at]![1] += v[1];
        sum[at]![2] += v[2];
      }
      seeds = seeds.map((s, q) => (Math.hypot(...sum[q]!) > 1e-9 ? normalise(sum[q]!) : s));
    }
  }
  return seeds;
}

/** The plate of every cell: nearest heart, weighted, with the boundaries bent by noise. */
function partition(
  grid: Grid,
  centres: readonly Vec3[],
  weights: readonly number[],
  bend: readonly [number, number][],
  fields: readonly [Float32Array, Float32Array],
  owner: Int16Array | null,
  ownerPlates: readonly number[][],
): Uint8Array {
  const out = new Uint8Array(grid.count);
  const A = 0.2;
  for (let i = 0; i < grid.count; i++) {
    const v = vecAt(grid, i);
    const allowed = owner && owner[i]! >= 0 ? ownerPlates[owner[i]!]! : null;
    const w1 = fields[0][i]! - 0.5;
    const w2 = fields[1][i]! - 0.5;
    let best = 0;
    let bestD = Infinity;
    const consider = (p: number) => {
      const d = angle(v, centres[p]!) / weights[p]! + A * (bend[p]![0] * w1 + bend[p]![1] * w2);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    };
    if (allowed) for (const p of allowed) consider(p);
    else for (let p = 0; p < centres.length; p++) consider(p);
    out[i] = best;
  }
  return out;
}

/** The share of boundary length that closes, opens and slides, and how good that mix is (0..1). */
function plausibility(
  grid: Grid,
  start: Uint8Array,
  crust: Uint8Array,
  dyn: Dynamics,
  edges: ReturnType<typeof classifyEdges> | null,
): number {
  const list = edges ?? classifyEdges(grid, start, crust, dyn);
  if (list.length === 0) return 0;
  const n = { closing: 0, opening: 0, sliding: 0 };
  let collisions = 0;
  for (const e of list) {
    if (e.kind === "transform") n.sliding++;
    else if (e.kind === "rift") n.opening++;
    else {
      n.closing++;
      if (e.kind === "collision") collisions++;
    }
  }
  const t = list.length;
  let score = 1;
  score -= Math.abs(n.closing / t - 0.35);
  score -= Math.abs(n.opening / t - 0.3);
  score -= 0.5 * Math.abs(n.sliding / t - 0.35);
  if (n.opening === 0) score -= 0.5;
  if (n.closing === 0) score -= 0.5;
  if (collisions === 0) score -= 0.05;
  return score;
}

function keepWhole(grid: Grid, crust: Uint8Array, owner: Int16Array, start: Uint8Array): void {
  for (const cont of continents(grid, crust)) {
    if (cont.cells.length < 2 || owner[cont.cells[0]!]! >= 0) continue;
    const share = new Map<number, number>();
    for (const c of cont.cells) share.set(start[c]!, (share.get(start[c]!) ?? 0) + grid.area[c]!);
    let best = start[cont.cells[0]!]!;
    let most = -1;
    for (const [p, a] of [...share].sort((x, y) => x[0] - y[0])) {
      if (a > most) {
        most = a;
        best = p;
      }
    }
    for (const c of cont.cells) start[c] = best;
  }
}

export interface PlateInput {
  settings: PlatesSettings;
  seed: number;
  /** Today's crust (inferred) or the crust at the start (forward). */
  crust: Uint8Array;
  radiusKm: number;
}

/** Makes the plates and their partition of the grid. Deterministic. */
export function generatePlates(grid: Grid, input: PlateInput): PlateSet {
  const { settings, crust } = input;
  const count = settings.count;
  const rng = makeRng(input.seed, "plates", settings.reroll);
  const { centres, owner } = chooseCentres(grid, settings, crust, rng.fork("centres"));
  const weights = centres.map(() => rng.range(0.75, 1.35));
  const bend = centres.map((): [number, number] => [rng.range(-1, 1), rng.range(-1, 1)]);
  const ranks = centres.map(() => rng.next());
  const fields: [Float32Array, Float32Array] = [
    evalStack([layer({ kind: "perlin", scale: 2.2, octaves: 3 })], input.seed + 9101, grid),
    evalStack([layer({ kind: "perlin", scale: 3.4, octaves: 2 })], input.seed + 9203, grid),
  ];
  // For each continent, the plates whose hearts lie in it.
  const ownerPlates: number[][] = [];
  if (owner) {
    centres.forEach((c, p) => {
      const o = owner[cellAt(grid, c[0], c[1], c[2])]!;
      if (o >= 0) (ownerPlates[o] ??= []).push(p);
    });
    for (let o = 0; o < ownerPlates.length; o++) ownerPlates[o] ??= [];
  }
  const start = partition(grid, centres, weights, bend, fields, owner, ownerPlates);
  // No continent that has no plate of its own (the small ones) is cut either: it goes to the plate
  // that held most of it.
  if (owner) keepWhole(grid, crust, owner, start);

  // Motions: several draws, the most plausible kept; hand-set poles and rates stay as set.
  const draw = (r: Rng): Motion[] =>
    centres.map((c, i) => {
      const o: PlateOverride = settings.overrides[String(i)] ?? {};
      const pole = r.onSphere();
      const sign = r.next() < 0.5 ? -1 : 1;
      const rate = sign * r.range(0.15, 0.8);
      const latLon = {
        lat: Math.asin(pole[1]) / RAD,
        lon: Math.atan2(pole[0], pole[2]) / RAD,
      };
      void c;
      return motionOf(o.poleLat ?? latLon.lat, o.poleLon ?? latLon.lon, o.rateDegMyr ?? rate);
    });
  let best: Motion[] = [];
  let bestScore = -Infinity;
  const tries = 10;
  for (let t = 0; t < tries; t++) {
    const motions = draw(rng.fork(`motion${t}`));
    const score = plausibility(
      grid,
      start,
      crust,
      { motions, rank: ranks, radiusKm: input.radiusKm },
      null,
    );
    if (score > bestScore) {
      bestScore = score;
      best = motions;
    }
  }
  const plates: Plate[] = centres.map((centre, index) => ({
    index,
    name: `Plate ${index + 1}`,
    centre,
    motion: best[index]!,
    rank: ranks[index]!,
    locked: settings.overrides[String(index)]?.locked === true,
  }));
  void count;
  return { plates, start };
}
