/**
 * The region level: a finer map of a patch of the surface that stays true to the surface it came
 * from. Pure and deterministic: the same surface, world seed and region always give the same map.
 *
 * Stage 1 (base) takes the surface's heights, coast, climate, rivers, biomes, borders, roads and
 * settlements and cuts them to the patch. The heights are the surface's smoothed, plus detail from
 * noise that depends only on the world seed and the position on the sphere (so two regions that
 * overlap agree, and a region never contradicts itself), kept to zero mean inside each surface
 * cell so the coarse picture still adds up. The rivers of the surface are carved in as valleys and
 * fed in at the edge, and the small ones are found by draining the new heights. Borders and
 * biomes follow the surface's, edged by a little noise.
 *
 * Stage 2 adds villages where the land feeds them, stage 3 the roads that join them to the road
 * network (the surface's roads are re-routed over the finer ground), stage 4 fields and forests,
 * stage 5 forts on high ground by borders and roads. Stage 6 is the travel tool (see ../travel).
 *
 * The author's edits (move, delete, add, rename), locked places and locked stages are applied on
 * top, stage by stage, so a moved village is where the roads and fields of the next stages see it.
 */
import { BIOMES, BIOME_KINDS } from "@frontier/schema";
import { cellAt, makeGrid, sample, type Raster } from "../core/grid.ts";
import { fbm } from "../core/noise.ts";
import type { Feature, PathFeature, PointFeature, WorldInputs } from "../core/worldState.ts";
import { type Vec3, clamp, hashText, makeRng, normalise, smoothstep } from "../core/util.ts";
import {
  ALPINE,
  ALPINE_ALT_M,
  COAST,
  FOREST,
  GRASSLAND,
  ICE,
  JUNGLE,
  OCEAN,
  SAVANNA,
  SCRUB,
  TAIGA,
  WETLAND,
} from "../stages/biomes.ts";
import { fertilityOf } from "../stages/civ/habitat.ts";
import { MinHeap, Scratch, shortestPath, spreadFrom } from "../stages/civ/spatial.ts";
import { foodFallback, landEdgeCosts, landMask } from "../stages/civ/terrain.ts";
import { makeName } from "../features/names.ts";
import { type SurfaceData, monthlyFrom, placesOf } from "../travel/world.ts";
import type { TravelWorld } from "../travel/model.ts";
import { type LocalGrid, localCellAt, localNeighbourKm, localVec, makeLocalGrid } from "./local.ts";
import type { Frozen, RegionInput, RegionStageId } from "./schema.ts";

const EARTH_RADIUS_KM = 6371;
export const REGION_STAGE_KEY = "region";

/** What a cell is used for (the fourth stage). */
export const LAND_USES = ["wild", "forest", "field", "meadow", "built"] as const;
export type LandUse = (typeof LAND_USES)[number];
export const USE_WILD = 0;
export const USE_FOREST = 1;
export const USE_FIELD = 2;
export const USE_MEADOW = 3;
export const USE_BUILT = 4;

export interface RegionBuild {
  spec: RegionInput;
  grid: LocalGrid;
  radiusKm: number;
  seaLevelM: number;
  height: Float32Array;
  biome: Uint8Array;
  river: Uint8Array;
  lake: Uint8Array;
  /** The surface state that owns each cell (0 none), as the surface's `civilisations.state`. */
  state: Uint8Array;
  tempMean: Float32Array;
  precip: Float32Array;
  /** 0 none, 1 path, 2 secondary, 3 main. */
  road: Uint8Array;
  landuse: Uint8Array;
  /** Every place and road of the region, edits applied. */
  features: Feature[];
  /** What each stage made (after edits), for the pipeline panel. */
  made: Record<"villages" | "roads" | "forts", Feature[]>;
  /** How many of the places come from the surface. */
  carried: number;
  stateNames: Map<number, string>;
  /** The travel map of the region. */
  travel: TravelWorld;
}

// ---- Detail -------------------------------------------------------------------------------------------------------------

/** The wavelength of the largest detail, in radians (a bit more than a surface cell). */
const DETAIL_FREQ = 24;

/** How many octaves of detail a patch of this cell size can show (about 2.5 cells to the finest). */
export function detailOctaves(cellRad: number): number {
  const top = Math.log2(1 / DETAIL_FREQ / (2.5 * cellRad));
  return clamp(Math.floor(top) + 1, 3, 8);
}

/**
 * The detail noise at a point of the sphere, in [-1, 1]. It depends only on the world seed, the
 * point and how many octaves are asked for, so regions that overlap agree on the shared octaves.
 */
export function detailAt(seed: number, v: Vec3, octaves: number, ridged = 0): number {
  const s = seed ^ 0x5eed;
  const a = fbm(
    "simplex",
    v[0] * DETAIL_FREQ,
    v[1] * DETAIL_FREQ,
    v[2] * DETAIL_FREQ,
    s,
    octaves,
    2,
    0.5,
  );
  if (ridged <= 0) return a;
  const b = fbm(
    "ridged",
    v[0] * DETAIL_FREQ,
    v[1] * DETAIL_FREQ,
    v[2] * DETAIL_FREQ,
    s + 7,
    octaves,
    2,
    0.5,
  );
  return a + (b - a) * ridged;
}

/** How far the detail may move the surface height at a place, in metres. */
export function detailAmp(relM: number): number {
  return relM >= 0 ? Math.min(450, 25 + 0.12 * relM) : Math.min(120, 15 + 0.03 * -relM);
}

// ---- Helpers --------------------------------------------------------------------------------------------------------------

const idFor = (seed: number, kind: string, p: Vec3): string => {
  const q = (v: number) => Math.round(v * 20000);
  return `${kind}-${hashText(`${seed}|${kind}|${q(p[0])},${q(p[1])},${q(p[2])}`).slice(0, 8)}`;
};

const ROAD_NAMES: Record<string, number> = { main: 3, secondary: 2, path: 1 };

function isBorder(g: LocalGrid, i: number): boolean {
  const s = g.side;
  const c = i % s;
  const r = Math.floor(i / s);
  return c === 0 || r === 0 || c === s - 1 || r === s - 1;
}

/** The unit vector a flow path point `p` is nearest to, as a local cell (or -1). */
const cellOfVec = (g: LocalGrid, p: Vec3): number => localCellAt(g, p);

function slopeOf(g: LocalGrid, h: Float32Array): Float32Array {
  const out = new Float32Array(g.count);
  for (let i = 0; i < g.count; i++) {
    let m = 0;
    for (let k = 0; k < 4; k++) {
      const j = g.nbr4[i * 4 + k]!;
      if (j !== i) m = Math.max(m, Math.abs(h[i]! - h[j]!));
    }
    out[i] = m / g.cellKm;
  }
  return out;
}

/** Draining the heights: each cell's receiver and the rain-weighted flow into each cell. */
function drain(
  g: LocalGrid,
  h: Float32Array,
  seaM: number,
  weight: Float32Array,
): { acc: Float32Array; filled: Float32Array } {
  const n = g.count;
  const filled = new Float32Array(n);
  const recv = new Int32Array(n).fill(-1);
  const seen = new Uint8Array(n);
  const order = new Int32Array(n);
  let cnt = 0;
  const heap = new MinHeap(n);
  for (let i = 0; i < n; i++) {
    if (isBorder(g, i) || h[i]! <= seaM) {
      seen[i] = 1;
      filled[i] = h[i]!;
      heap.push(h[i]!, i);
    }
  }
  while (heap.size > 0) {
    const i = heap.topId;
    heap.pop();
    order[cnt++] = i;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (j === i || seen[j]) continue;
      seen[j] = 1;
      filled[j] = Math.max(h[j]!, filled[i]! + 0.001);
      recv[j] = i;
      heap.push(filled[j]!, j);
    }
  }
  const acc = new Float32Array(weight);
  for (let idx = cnt - 1; idx >= 0; idx--) {
    const i = order[idx]!;
    const r = recv[i]!;
    if (r >= 0) acc[r] = acc[r]! + acc[i]!;
  }
  return { acc, filled };
}

/** Rain-weighted flow (square km of a wet year) at which a river of each class begins. */
const RIVER_AT = [5000, 18000, 60000, 200000] as const;
/** What a surface river of each class brings in where it enters the patch. */
const RIVER_IN = [0, 6000, 20000, 65000, 210000] as const;

// ---- The five stages ----------------------------------------------------------------------------------------

interface Base {
  grid: LocalGrid;
  radiusKm: number;
  seaLevelM: number;
  height: Float32Array;
  biome: Uint8Array;
  river: Uint8Array;
  lake: Uint8Array;
  state: Uint8Array;
  tempMean: Float32Array;
  precip: Float32Array;
  slope: Float32Array;
  land: Uint8Array;
  km: Float32Array;
  edge: Float32Array;
  road: Uint8Array;
  /** The surface cell each local cell is in. */
  parent: Int32Array;
  settlements: PointFeature[];
  surfaceRoads: { cls: number; id: string; runs: Vec3[][] }[];
  stateNames: Map<number, string>;
  monthly: TravelWorld["monthly"];
}

export function buildBase(
  surface: SurfaceData,
  inputs: WorldInputs,
  spec: RegionInput,
): Base | null {
  const r = surface.rasters;
  const sHeight = (r["erosion.height"] ?? r["height.v0"]) as Float32Array | undefined;
  const sBiome = r["biomes.class"] as Uint8Array | undefined;
  const sRiver = r["water.river"] as Uint8Array | undefined;
  const sLake = r["water.lake"] as Uint8Array | undefined;
  const sTemp = r["climate.temp.mean"] as Float32Array | undefined;
  const sPrec = r["climate.precip.annual"] as Float32Array | undefined;
  if (!sHeight || !sBiome || !sRiver || !sLake || !sTemp || !sPrec) return null;
  const sState = r["civilisations.state"] as Uint8Array | undefined;
  const sg = makeGrid(surface.n);
  const seed = inputs.seed;
  const seaM = inputs.planet.seaLevelM;
  const radiusKm = EARTH_RADIUS_KM * inputs.planet.radiusEarth;
  const g = makeLocalGrid(spec.centre as Vec3, spec.widthKm, spec.n, radiusKm);
  const n = g.count;
  const oct = detailOctaves(g.cellKm / radiusKm);

  // A little wobble of where the surface is read, so its square cells do not show in the borders.
  const wamp = 0.35 * sg.cellWidth;
  const wscale = 1 / (2.2 * sg.cellWidth);
  const warped = (v: Vec3): Vec3 => {
    const a = fbm("simplex", v[0] * wscale, v[1] * wscale, v[2] * wscale, seed + 11, 2, 2, 0.5);
    const b = fbm("simplex", v[0] * wscale, v[1] * wscale, v[2] * wscale, seed + 12, 2, 2, 0.5);
    const c = fbm("simplex", v[0] * wscale, v[1] * wscale, v[2] * wscale, seed + 13, 2, 2, 0.5);
    return normalise([v[0] + wamp * a, v[1] + wamp * b, v[2] + wamp * c]);
  };

  // Heights: the surface's, smoothed, plus detail.
  const h0 = new Float32Array(n);
  const height = new Float32Array(n);
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const v = localVec(g, i);
    parent[i] = cellAt(sg, v[0], v[1], v[2]);
    const base = sample(sg, sHeight, v);
    h0[i] = base;
    const rel = base - seaM;
    const d = detailAt(seed, v, oct, smoothstep((rel - 600) / 1200));
    height[i] = base + detailAmp(rel) * d;
  }
  // Keep the surface cell's mean: the detail adds nothing on average.
  const sums = new Float64Array(sg.count);
  const counts = new Uint32Array(sg.count);
  for (let i = 0; i < n; i++) {
    sums[parent[i]!] = sums[parent[i]!]! + height[i]!;
    counts[parent[i]!] = counts[parent[i]!]! + 1;
  }
  const delta = new Float32Array(sg.count);
  for (let c = 0; c < sg.count; c++) {
    if (counts[c]! >= 4) delta[c] = sHeight[c]! - sums[c]! / counts[c]!;
  }
  for (let i = 0; i < n; i++) {
    const v = localVec(g, i);
    height[i] = height[i]! + sample(sg, delta, v);
  }

  // The surface's rivers: valleys carved along them, and what they bring in where they enter.
  const inflow = new Float32Array(n);
  const carve = new Float32Array(n);
  const riverSeeds: number[] = [];
  const seedClass = new Map<number, number>();
  const step = 0.5 * g.cellWidth;
  for (const f of surface.features) {
    if (f.kind !== "river" || f.geom !== "path" || f.points.length < 2) continue;
    let inside = false;
    for (let s = 0; s + 1 < f.points.length; s++) {
      const a = f.points[s]! as Vec3;
      const b = f.points[s + 1]! as Vec3;
      const len = Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
      const parts = Math.max(1, Math.ceil(len / step));
      for (let t = 0; t <= parts; t++) {
        const w = t / parts;
        const p = normalise([
          a[0] + (b[0] - a[0]) * w,
          a[1] + (b[1] - a[1]) * w,
          a[2] + (b[2] - a[2]) * w,
        ]);
        const c = cellOfVec(g, p);
        if (c < 0) {
          inside = false;
          continue;
        }
        if (height[c]! <= seaM) continue;
        if (!inside) {
          inside = true;
          const sc = cellAt(sg, p[0], p[1], p[2]);
          inflow[c] = Math.max(inflow[c]!, RIVER_IN[Math.max(1, Math.min(4, sRiver[sc]!))]!);
        }
        riverSeeds.push(c);
        seedClass.set(
          c,
          Math.max(
            seedClass.get(c) ?? 0,
            Math.max(1, Math.min(4, sRiver[cellAt(sg, p[0], p[1], p[2])]!)),
          ),
        );
        carve[c] = 1;
      }
    }
  }
  // Carve a valley of three cells' width along every seed.
  const carved = new Float32Array(n);
  for (const c of new Set(riverSeeds)) {
    carved[c] = Math.max(carved[c]!, 1);
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[c * 8 + k]!;
      if (j !== c) carved[j] = Math.max(carved[j]!, k < 4 ? 0.5 : 0.3);
    }
  }
  for (let i = 0; i < n; i++) if (carved[i]! > 0) height[i] = height[i]! - 90 * carved[i]!;

  // Climate: the surface's, with the cold of the extra height and the rain of the hills.
  const tempMean = new Float32Array(n);
  const precip = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = localVec(g, i);
    const up = height[i]! - h0[i]!;
    tempMean[i] = sample(sg, sTemp, v) - 0.0065 * up;
    precip[i] = Math.max(0, sample(sg, sPrec, v) * clamp(1 + 0.0004 * up, 0.4, 1.8));
  }

  // Biomes, lakes and borders, read through the wobble.
  const dominantLand = (sc: number): number => {
    const tally = new Map<number, number>();
    for (let k = -1; k < 8; k++) {
      const j = k < 0 ? sc : sg.nbr8[sc * 8 + k]!;
      const b = sBiome[j]!;
      if (b !== OCEAN && b !== ALPINE && b !== ICE) tally.set(b, (tally.get(b) ?? 0) + 1);
    }
    let best: number = GRASSLAND;
    let most = 0;
    for (const [b, c] of tally)
      if (c > most) {
        best = b;
        most = c;
      }
    return best;
  };
  const biome = new Uint8Array(n);
  const state = new Uint8Array(n);
  const lake = new Uint8Array(n);
  const lakeCells = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const v = localVec(g, i);
    const w = warped(v);
    const sc = cellAt(sg, w[0], w[1], w[2]);
    const alt = height[i]! - seaM;
    let b = sBiome[sc]!;
    if (alt <= 0) b = OCEAN;
    else {
      if (b === OCEAN) b = dominantLand(sc);
      if (b === ALPINE && alt < 1100) b = dominantLand(sc);
      if (alt > ALPINE_ALT_M && b !== ICE) b = ALPINE;
      if (sLake[sc]! > 0) {
        const l = lakeCells.get(sc);
        if (l) l.push(i);
        else lakeCells.set(sc, [i]);
      }
    }
    biome[i] = b;
    if (alt > 0 && sState) state[i] = sState[sc]!;
  }
  for (const [sc, cells] of lakeCells) {
    const hs = cells.map((c) => height[c]!).sort((a, b) => a - b);
    const cut = hs[Math.floor(hs.length * 0.35)]!;
    for (const c of cells) if (height[c]! <= cut) lake[c] = sLake[sc]!;
  }

  // Rivers: drain the new heights; rain on every cell, plus what the surface's rivers bring in.
  const cellKm2 = g.cellKm * g.cellKm;
  const weight = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    weight[i] = height[i]! > seaM ? (precip[i]! / 800) * cellKm2 + inflow[i]! : 0;
  }
  const { acc, filled } = drain(g, height, seaM, weight);
  const river = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (height[i]! <= seaM || lake[i]) continue;
    // Hollows that the draining had to fill are lakes, when deep enough to hold one.
    if (filled[i]! - height[i]! >= 12 && precip[i]! > 250) {
      lake[i] = 1;
      continue;
    }
    const a = acc[i]!;
    river[i] =
      a >= RIVER_AT[3] ? 4 : a >= RIVER_AT[2] ? 3 : a >= RIVER_AT[1] ? 2 : a >= RIVER_AT[0] ? 1 : 0;
  }

  // The surface's own rivers are rivers here too, wherever the finer ground would have sent the water.
  for (const [c, k] of seedClass) {
    if (height[c]! > seaM && !lake[c]) river[c] = Math.max(river[c]!, k);
  }
  const land = landMask(height, seaM, lake, biome);
  const km = localNeighbourKm(g);
  const slope = slopeOf(g, height);

  // The surface's roads and places inside the patch.
  const surfaceRoads: Base["surfaceRoads"] = [];
  for (const f of surface.features) {
    if (f.kind !== "road" || f.geom !== "path") continue;
    surfaceRoads.push({
      cls: ROAD_NAMES[String(f.props["class"])] ?? 1,
      id: f.id,
      runs: [f.points as Vec3[]],
    });
  }
  const settlements: PointFeature[] = [];
  const seenIds = new Set<string>();
  const take = (id: string, p: Vec3, props: Record<string, unknown>, stage: string) => {
    if (seenIds.has(id) || props["ruin"] === true) return;
    let c = localCellAt(g, p);
    if (c < 0) return;
    if (!land[c]) {
      // The coast moved with the detail: a place that was on land stays on the nearest land.
      let best = -1;
      let bestD = Infinity;
      const col = c % g.side;
      const row = Math.floor(c / g.side);
      for (let dr = -4; dr <= 4; dr++)
        for (let dc = -4; dc <= 4; dc++) {
          const cc = col + dc;
          const rr = row + dr;
          if (cc < 0 || rr < 0 || cc >= g.side || rr >= g.side) continue;
          const j = rr * g.side + cc;
          if (!land[j]) continue;
          const d = dc * dc + dr * dr;
          if (d < bestD) {
            bestD = d;
            best = j;
          }
        }
      if (best < 0) return;
      c = best;
    }
    seenIds.add(id);
    settlements.push({
      id,
      kind: "settlement",
      stage,
      geom: "point",
      position: localVec(g, c),
      props: { ...props, scale: "surface" },
    });
  };
  for (const f of surface.features) {
    if (f.kind === "settlement" && f.geom === "point")
      take(f.id, f.position as Vec3, f.props, f.stage);
  }
  for (const u of inputs.userFeatures) {
    if (u.kind === "settlement") take(u.id, u.position as Vec3, u.props, "landmarks");
  }
  const stateNames = new Map<number, string>();
  for (const f of surface.features) {
    if (f.kind === "state" && typeof f.props["index"] === "number")
      stateNames.set(f.props["index"], String(f.props["name"] ?? "State"));
  }

  // Ground costs for the roads and the travel tool.
  const edge = landEdgeCosts({ grid: g, height, seaLevelM: seaM, biome, river, lake, land, km });
  const road = new Uint8Array(n);
  return {
    grid: g,
    radiusKm,
    seaLevelM: seaM,
    height,
    biome,
    river,
    lake,
    state,
    tempMean,
    precip,
    slope,
    land,
    km,
    edge,
    road,
    parent,
    settlements,
    surfaceRoads,
    stateNames,
    monthly: regionMonthly(surface, sg, g, h0, height, seaM),
  };
}

/** The monthly climate of the region, made when asked: the surface's, with the cold of height. */
function regionMonthly(
  surface: SurfaceData,
  sg: ReturnType<typeof makeGrid>,
  g: LocalGrid,
  h0: Float32Array,
  height: Float32Array,
  seaM: number,
): TravelWorld["monthly"] {
  const from = monthlyFrom(surface.rasters);
  const cache = new Map<string, Raster | undefined>();
  return (name, month) => {
    const key = `${name}:${month}`;
    if (cache.has(key)) return cache.get(key);
    const src = from(name, month);
    let out: Raster | undefined;
    if (src) {
      const isByte = src instanceof Uint8Array;
      const o = isByte ? new Uint8Array(g.count) : new Float32Array(g.count);
      for (let i = 0; i < g.count; i++) {
        const v = localVec(g, i);
        let x = isByte ? src[cellAt(sg, v[0], v[1], v[2])]! : sample(sg, src, v);
        const up = height[i]! - h0[i]!;
        if (name === "temp") x -= 0.0065 * up;
        else if (name === "snow" && height[i]! > seaM) x = clamp(x + up * 0.03, 0, 100);
        o[i] = x;
      }
      out = o;
    }
    cache.set(key, out);
    return out;
  };
}

// ---- Roads: the surface's, re-routed over the finer ground ---------------------------------------------------------------

/** Where a path crosses the patch: runs of points inside it, the ends clipped at the edge. */
function clipRuns(g: LocalGrid, pts: readonly Vec3[]): Vec3[][] {
  const runs: Vec3[][] = [];
  let cur: Vec3[] = [];
  const flush = () => {
    if (cur.length > 1) runs.push(cur);
    cur = [];
  };
  const inside = (p: Vec3) => localCellAt(g, p) >= 0;
  for (let s = 0; s < pts.length; s++) {
    const p = pts[s]!;
    if (inside(p)) {
      cur.push(p);
      continue;
    }
    // Leaving: walk toward the next point until the edge, to end at the patch's border.
    const prev = s > 0 ? pts[s - 1]! : null;
    if (prev && inside(prev)) {
      let last = prev;
      for (let t = 1; t <= 12; t++) {
        const w = t / 12;
        const q = normalise([
          prev[0] + (p[0] - prev[0]) * w,
          prev[1] + (p[1] - prev[1]) * w,
          prev[2] + (p[2] - prev[2]) * w,
        ]);
        if (!inside(q)) break;
        last = q;
      }
      cur.push(last);
    }
    flush();
    // Entering: start at the border.
    const next = pts[s + 1];
    if (next && inside(next)) {
      let first = next;
      for (let t = 1; t <= 12; t++) {
        const w = t / 12;
        const q = normalise([
          next[0] + (p[0] - next[0]) * w,
          next[1] + (p[1] - next[1]) * w,
          next[2] + (p[2] - next[2]) * w,
        ]);
        if (!inside(q)) break;
        first = q;
      }
      cur.push(first);
    }
  }
  flush();
  return runs;
}

function cellsToVecs(g: LocalGrid, cells: readonly number[]): Vec3[] {
  return cells.map((c) => localVec(g, c));
}

/** Cells of a way, thinned for saving and drawing (every cell is kept at the ends and the bends). */
function thin(cells: readonly number[], keep: number): number[] {
  if (cells.length <= keep) return [...cells];
  const out: number[] = [];
  for (let k = 0; k < keep; k++)
    out.push(cells[Math.round((k * (cells.length - 1)) / (keep - 1))]!);
  return out;
}

// ---- Applying the author's edits ------------------------------------------------------------------------------------------

function frozenOf(f: Feature): Frozen {
  return f.geom === "point"
    ? { id: f.id, kind: f.kind, geom: "point", position: f.position, props: f.props }
    : f.geom === "path"
      ? { id: f.id, kind: f.kind, geom: "path", points: f.points, props: f.props }
      : { id: f.id, kind: f.kind, geom: "point", position: [0, 0, 0], props: f.props };
}
export { frozenOf };

function fromFrozen(fz: Frozen, stage: string): Feature | null {
  if (fz.geom === "point" && fz.position)
    return {
      id: fz.id,
      kind: fz.kind,
      stage,
      geom: "point",
      position: fz.position,
      props: fz.props,
    };
  if (fz.geom === "path" && fz.points)
    return { id: fz.id, kind: fz.kind, stage, geom: "path", points: fz.points, props: fz.props };
  return null;
}

/** The generated features of a stage with the locks and the author's edits on top. */
function settle(spec: RegionInput, stage: RegionStageId, generated: Feature[]): Feature[] {
  const frozen = spec.frozen[stage];
  let list: Feature[] = frozen
    ? frozen.flatMap((x) => {
        const f = fromFrozen(x, REGION_STAGE_KEY);
        return f ? [f] : [];
      })
    : generated;
  const gone = new Set(spec.edits.flatMap((e) => (e.op === "delete" ? [e.featureId] : [])));
  const moved = new Map<string, Vec3>();
  for (const e of spec.edits) if (e.op === "move") moved.set(e.featureId, e.to as Vec3);
  list = list
    .filter((f) => !gone.has(f.id))
    .map((f) => {
      const p = spec.pinned[f.id];
      if (p) return fromFrozen(p, f.stage) ?? f;
      const to = moved.get(f.id);
      if (to && f.geom === "point") return { ...f, position: to };
      return f;
    });
  const have = new Set(list.map((f) => f.id));
  for (const e of spec.edits) {
    if (e.op === "add" && e.stage === stage && !have.has(e.feature.id) && !gone.has(e.feature.id)) {
      const f = fromFrozen(e.feature, REGION_STAGE_KEY);
      if (f) {
        list.push(f);
        have.add(f.id);
      }
    }
  }
  // A pinned place whose generated twin no longer exists stays where it was.
  for (const [id, p] of Object.entries(spec.pinned)) {
    if (have.has(id) || gone.has(id)) continue;
    if (stage === "villages" && p.kind === "settlement") {
      const f = fromFrozen(p, REGION_STAGE_KEY);
      if (f) list.push(f);
    } else if (stage === "forts" && p.kind === "fort") {
      const f = fromFrozen(p, REGION_STAGE_KEY);
      if (f) list.push(f);
    }
  }
  return list;
}

// ---- Stage 2: villages ----------------------------------------------------------------------------------------------------

const VILLAGE_AMOUNT = { few: 0.55, normal: 1, many: 1.7 } as const;

function makeVillages(
  b: Base,
  inputs: WorldInputs,
  spec: RegionInput,
  taken: Set<string>,
): Feature[] {
  const g = b.grid;
  const n = g.count;
  const seed = inputs.seed;
  const rng = makeRng(seed, "villages", spec.id, spec.rolls["villages"] ?? 0);
  const food = foodFallback({
    grid: g,
    land: b.land,
    tempMean: b.tempMean,
    precip: b.precip,
    biome: b.biome,
    river: b.river,
    lake: b.lake,
    fertility: fertilityOf,
  });
  let landKm2 = 0;
  let habit = 0;
  for (let i = 0; i < n; i++) {
    if (!b.land[i]) continue;
    landKm2 += g.cellKm * g.cellKm;
    habit += food.habit[i]!;
  }
  if (landKm2 <= 0) return [];
  const meanHabit = habit / (landKm2 / (g.cellKm * g.cellKm));
  const target = clamp(
    Math.round((VILLAGE_AMOUNT[spec.settings.villages] * landKm2 * meanHabit) / 1800),
    spec.settings.villages === "few" ? 2 : 4,
    150,
  );
  const spacing = Math.max(g.cellKm * 2, 0.6 * Math.sqrt(landKm2 / Math.max(1, target)));
  // Where a village may stand, best first, with some chance in it.
  const cand: { c: number; key: number }[] = [];
  for (let i = 0; i < n; i++) {
    if (!b.land[i] || b.biome[i] === ICE || b.lake[i] || b.river[i]! >= 4) continue;
    if (b.height[i]! - b.seaLevelM > 2200) continue;
    let near = b.river[i]! > 0 ? 0.5 : 0;
    let coast = 0;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (j === i) continue;
      if (b.river[j]! > 0 || b.lake[j]) near = Math.max(near, 0.45);
      if (!b.land[j]) coast = 0.3;
    }
    const s = food.habit[i]! * (1 + near + coast) * (1 - clamp(b.slope[i]! / 120, 0, 0.9));
    if (s <= 0.02) continue;
    cand.push({ c: i, key: s * (0.55 + 0.9 * rng.next()) });
  }
  cand.sort((a, c) => c.key - a.key || a.c - c.c);
  const chosen: number[] = [];
  const keepOut = b.settlements.map((s) => localCellAt(g, s.position as Vec3));
  const spacingCells = spacing / g.cellKm;
  const far = (c: number, others: readonly number[], r: number) => {
    const x = c % g.side;
    const y = Math.floor(c / g.side);
    for (const o of others) {
      const dx = (o % g.side) - x;
      const dy = Math.floor(o / g.side) - y;
      if (dx * dx + dy * dy < r * r) return false;
    }
    return true;
  };
  for (const { c } of cand) {
    if (chosen.length >= target) break;
    if (!far(c, chosen, spacingCells) || !far(c, keepOut, spacingCells * 0.7)) continue;
    chosen.push(c);
  }
  const out: Feature[] = [];
  for (const c of chosen) {
    const position = localVec(g, c);
    const id = idFor(seed, "settlement", position);
    const why: string[] = [];
    let river = b.river[c]! > 0;
    let coast = false;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[c * 8 + k]!;
      if (j === c) continue;
      if (b.river[j]! > 0 || b.lake[j]) river = true;
      if (!b.land[j]) coast = true;
    }
    if (river) why.push("fresh water");
    if (coast) why.push("the sea");
    if (food.crops[c]! >= 0.5) why.push("good farmland");
    else if (food.pasture[c]! >= 0.6) why.push("pasture");
    const name = makeName({
      seed,
      id,
      kind: "settlement",
      flavour: inputs.stages.landmarks.nameFlavour,
      roll: 0,
      taken,
    });
    taken.add(name.toLowerCase());
    out.push({
      id,
      kind: "settlement",
      stage: REGION_STAGE_KEY,
      geom: "point",
      position,
      props: {
        name,
        size: "hamlet",
        scale: "village",
        pop: Math.round(60 + 700 * food.habit[c]! * (0.4 + 0.6 * rng.next())),
        port: coast,
        state: b.state[c]!,
        reasons: why,
      },
    });
  }
  return out;
}

// ---- Stage 3: roads --------------------------------------------------------------------------------------------------------

function makeRoads(
  b: Base,
  inputs: WorldInputs,
  spec: RegionInput,
  towns: readonly PointFeature[],
  villages: readonly PointFeature[],
): { features: Feature[]; roadRaster: Uint8Array } {
  const g = b.grid;
  const n = g.count;
  const seed = inputs.seed;
  const scratch = new Scratch(g);
  const roadRaster = new Uint8Array(n);
  const features: PathFeature[] = [];
  const mark = (cells: readonly number[], cls: number) => {
    for (const c of cells) if (roadRaster[c]! < cls) roadRaster[c] = cls;
  };
  const rivalEdge = (): Float32Array => {
    // Cells on a road are cheaper to follow, so new roads join old ones.
    const e = new Float32Array(b.edge);
    // A road does not run along a river bed: undo the ground costs' liking for rivers.
    for (let i = 0; i < n; i++) {
      if (!b.river[i]) continue;
      for (let k = 0; k < 8; k++) {
        const j = g.nbr8[i * 8 + k]!;
        if (j !== i && b.river[j] && e[i * 8 + k]! !== Infinity) e[i * 8 + k] = e[i * 8 + k]! * 2.2;
      }
    }
    for (let i = 0; i < n; i++) {
      if (!roadRaster[i]) continue;
      for (let k = 0; k < 8; k++) {
        const j = g.nbr8[i * 8 + k]!;
        if (j !== i && roadRaster[j] && e[i * 8 + k]! !== Infinity)
          e[i * 8 + k] = e[i * 8 + k]! * 0.45;
      }
    }
    return e;
  };

  // The surface's roads, re-routed over the finer ground between their own bends.
  for (const road of b.surfaceRoads) {
    for (const pts of road.runs) {
      for (const run of clipRuns(g, pts)) {
        const waypoints: number[] = [];
        for (const p of run) {
          const c = localCellAt(g, p);
          if (c >= 0 && waypoints[waypoints.length - 1] !== c) waypoints.push(c);
        }
        const way: number[] = [];
        for (let s = 0; s + 1 < waypoints.length; s++) {
          const a = waypoints[s]!;
          const z = waypoints[s + 1]!;
          if (!b.land[a] || !b.land[z]) continue;
          const direct =
            Math.hypot(
              (a % g.side) - (z % g.side),
              Math.floor(a / g.side) - Math.floor(z / g.side),
            ) * g.cellKm;
          const p = shortestPath(g, rivalEdge(), a, z, scratch, direct * 6);
          if (p) way.push(...(way.length ? p.path.slice(1) : p.path));
        }
        if (way.length < 2) continue;
        mark(way, road.cls);
        const pts2 = cellsToVecs(g, thin(way, 80));
        features.push({
          id: `${road.id}@${spec.id}`,
          kind: "road",
          stage: REGION_STAGE_KEY,
          geom: "path",
          points: pts2,
          props: {
            class: road.cls === 3 ? "main" : road.cls === 2 ? "secondary" : "path",
            scale: "surface",
            name: roadNameOf(road.id, inputs),
          },
        });
      }
    }
  }

  // Each village is joined to the network: the cheapest to join goes first, so the network grows outward.
  const todo = [...villages]
    .map((f) => ({
      id: f.id,
      name: String(f.props["name"] ?? "Village"),
      cell: localCellAt(g, f.position as Vec3),
    }))
    .filter((v) => v.cell >= 0);
  const joined = new Set<number>();
  for (let i = 0; i < n; i++) if (roadRaster[i]) joined.add(i);
  for (const t of towns) {
    const c = localCellAt(g, t.position as Vec3);
    if (c >= 0) joined.add(c);
  }
  if (joined.size === 0 && todo.length > 0) joined.add(todo.shift()!.cell);
  const use = new Uint8Array(n);
  while (todo.length > 0) {
    const e = rivalEdge();
    const field = spreadFrom(
      g,
      e,
      [...joined].map((c) => ({ cell: c, reach: 1, label: c })),
      scratch,
      Infinity,
    );
    let best = -1;
    let bestCost = Infinity;
    for (let t = 0; t < todo.length; t++) {
      const cost = field.cost[todo[t]!.cell]!;
      if (cost < bestCost) {
        bestCost = cost;
        best = t;
      }
    }
    if (best < 0) break;
    const node = todo.splice(best, 1)[0]!;
    const p = shortestPath(g, e, node.cell, field.label[node.cell]!, scratch);
    if (!p || p.path.length < 2) {
      joined.add(node.cell);
      continue;
    }
    for (const c of p.path) {
      joined.add(c);
      use[c] = Math.min(255, use[c]! + 1);
    }
    mark(p.path, 1);
    const pts2 = cellsToVecs(g, thin(p.path, 40));
    const mid = pts2[Math.floor(pts2.length / 2)]!;
    features.push({
      id: idFor(seed, "road", mid),
      kind: "road",
      stage: REGION_STAGE_KEY,
      geom: "path",
      points: pts2,
      props: { class: "path", scale: "village", name: `${node.name} road`, fromId: node.id },
    });
  }
  // Where several ways share a stretch it is a better road.
  for (let i = 0; i < n; i++) if (use[i]! >= 3 && roadRaster[i]! < 2) roadRaster[i] = 2;
  for (const f of features) {
    if (f.props["scale"] !== "village") continue;
    const mid = localCellAt(g, f.points[Math.floor(f.points.length / 2)]! as Vec3);
    if (mid >= 0 && roadRaster[mid]! >= 2) f.props["class"] = "secondary";
  }
  return { features, roadRaster };
}

function roadNameOf(id: string, inputs: WorldInputs): string {
  return inputs.featureMeta[id]?.name ?? "Road";
}

// ---- Stage 4: forests and fields ------------------------------------------------------------------------------------

const FOREST_COVER: Record<number, number> = {
  [FOREST]: 0.8,
  [TAIGA]: 0.75,
  [JUNGLE]: 0.95,
  [WETLAND]: 0.2,
  [GRASSLAND]: 0.07,
  [SAVANNA]: 0.1,
  [SCRUB]: 0.1,
  [COAST]: 0.1,
};
const FIELD_REACH = { few: 0.6, normal: 1, many: 1.6 } as const;

function makeLandUse(
  b: Base,
  inputs: WorldInputs,
  spec: RegionInput,
  places: readonly PointFeature[],
  road: Uint8Array,
): Uint8Array {
  const g = b.grid;
  const n = g.count;
  const seed = inputs.seed + (spec.rolls["land"] ?? 0) * 977;
  const out = new Uint8Array(n);
  const food = foodFallback({
    grid: g,
    land: b.land,
    tempMean: b.tempMean,
    precip: b.precip,
    biome: b.biome,
    river: b.river,
    lake: b.lake,
    fertility: fertilityOf,
  });
  // Forest: the biome says how much, noise says where.
  const oct = 3;
  for (let i = 0; i < n; i++) {
    if (!b.land[i]) continue;
    const cover = FOREST_COVER[b.biome[i]!] ?? 0;
    if (cover <= 0) continue;
    const v = localVec(g, i);
    const t = 0.5 + 0.5 * fbm("simplex", v[0] * 70, v[1] * 70, v[2] * 70, seed ^ 0xf0, oct, 2, 0.5);
    const wet = clamp(b.precip[i]! / 900, 0.4, 1.2);
    if (t < cover * wet * 1.1 && b.slope[i]! < 180) out[i] = USE_FOREST;
  }
  // Fields and meadows around the places, as far as the people there can work.
  const reach = FIELD_REACH[spec.settings.fields];
  for (const p of places) {
    const c = localCellAt(g, p.position as Vec3);
    if (c < 0) continue;
    const pop = typeof p.props["pop"] === "number" ? p.props["pop"] : 200;
    const km = clamp(4 + Math.sqrt(pop) * 0.5, 4, 30) * reach;
    const cells = Math.ceil(km / g.cellKm);
    const cx = c % g.side;
    const cy = Math.floor(c / g.side);
    for (let dy = -cells; dy <= cells; dy++) {
      for (let dx = -cells; dx <= cells; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= g.side || y >= g.side) continue;
        const j = y * g.side + x;
        if (!b.land[j] || b.river[j]! >= 3) continue;
        const d = Math.hypot(dx, dy) * g.cellKm;
        if (d > km) continue;
        const v = localVec(g, j);
        const t =
          0.5 + 0.5 * fbm("simplex", v[0] * 120, v[1] * 120, v[2] * 120, seed ^ 0xf1, 2, 2, 0.5);
        const near = 1 - d / km;
        if (b.slope[j]! < 60 && food.crops[j]! >= 0.1 && t < 0.5 + 0.6 * near) out[j] = USE_FIELD;
        else if (food.pasture[j]! >= 0.25 && t < 0.25 + 0.6 * near && out[j] !== USE_FOREST)
          out[j] = USE_MEADOW;
      }
    }
  }
  for (const p of places) {
    const c = localCellAt(g, p.position as Vec3);
    if (c >= 0) out[c] = USE_BUILT;
  }
  for (let i = 0; i < n; i++)
    if (road[i] && out[i] === USE_FOREST && road[i]! >= 2) out[i] = USE_WILD;
  return out;
}

// ---- Stage 5: forts -------------------------------------------------------------------------------------------------------------

const FORT_PER_KM2 = { none: 0, few: 1 / 60000, normal: 1 / 25000, many: 1 / 12000 } as const;

function makeForts(
  b: Base,
  inputs: WorldInputs,
  spec: RegionInput,
  road: Uint8Array,
  taken: Set<string>,
): Feature[] {
  const g = b.grid;
  const n = g.count;
  const seed = inputs.seed;
  const amount = FORT_PER_KM2[spec.settings.forts];
  if (amount <= 0) return [];
  const rng = makeRng(seed, "forts", spec.id, spec.rolls["forts"] ?? 0);
  const target = clamp(Math.round(spec.widthKm * spec.widthKm * amount), 1, 40);
  const reach = Math.max(2, Math.round(30 / g.cellKm));
  const cand: { c: number; key: number; why: string[] }[] = [];
  for (let i = 0; i < n; i++) {
    if (!b.land[i] || b.lake[i] || b.biome[i] === ICE) continue;
    const x = i % g.side;
    const y = Math.floor(i / g.side);
    if (x < reach || y < reach || x >= g.side - reach || y >= g.side - reach) continue;
    // A hill: higher than the ground round about.
    let sum = 0;
    let cnt = 0;
    let foreign = false;
    let onRoad = false;
    for (let dy = -3; dy <= 3; dy += 3)
      for (let dx = -3; dx <= 3; dx += 3) {
        if (dx === 0 && dy === 0) continue;
        const j = (y + dy) * g.side + (x + dx);
        sum += b.height[j]!;
        cnt++;
        if (b.state[j]! !== b.state[i]! && b.land[j]) foreign = true;
        if (road[j]) onRoad = true;
      }
    const rise = b.height[i]! - sum / cnt;
    if (rise < 15) continue;
    const why: string[] = [];
    let key = Math.min(rise, 150) / 150;
    if (foreign && b.state[i]!) {
      key += 1;
      why.push("guards the border");
    }
    if (onRoad || road[i]) {
      key += 0.7;
      why.push("watches the road");
    }
    if (b.river[i]! > 0) {
      key += 0.3;
      why.push("covers a river");
    }
    if (why.length === 0) why.push("holds the high ground");
    cand.push({ c: i, key: key * (0.7 + 0.6 * rng.next()), why });
  }
  cand.sort((a, c) => c.key - a.key || a.c - c.c);
  const chosen: number[] = [];
  const spacing = Math.max(
    3,
    Math.round((0.6 * Math.sqrt((spec.widthKm * spec.widthKm) / Math.max(1, target))) / g.cellKm),
  );
  const out: Feature[] = [];
  for (const { c, why } of cand) {
    if (chosen.length >= target) break;
    const x = c % g.side;
    const y = Math.floor(c / g.side);
    if (chosen.some((o) => Math.hypot((o % g.side) - x, Math.floor(o / g.side) - y) < spacing))
      continue;
    chosen.push(c);
    const position = localVec(g, c);
    const id = idFor(seed, "fort", position);
    const name = makeName({
      seed,
      id,
      kind: "settlement",
      flavour: inputs.stages.landmarks.nameFlavour,
      roll: 1,
      taken,
    });
    taken.add(name.toLowerCase());
    out.push({
      id,
      kind: "fort",
      stage: REGION_STAGE_KEY,
      geom: "point",
      position,
      props: {
        name: `${name} ${chosen.length % 2 ? "Keep" : "Watch"}`,
        size: chosen.length % 3 === 0 ? "tower" : "keep",
        state: b.state[c]!,
        reasons: why,
      },
    });
  }
  return out;
}

// ---- The whole region ----------------------------------------------------------------------------------------------------------

/** Builds the region from the built surface. Null when the surface lacks what it needs (heights, climate, water, biomes). */
export function buildRegion(
  surface: SurfaceData,
  inputs: WorldInputs,
  spec: RegionInput,
): RegionBuild | null {
  const b = buildBase(surface, inputs, spec);
  if (!b) return null;
  const g = b.grid;
  const taken = new Set<string>(
    b.settlements.map((s) => String(s.props["name"] ?? "").toLowerCase()),
  );

  // Stage 2.
  const made2 = settle(spec, "villages", makeVillages(b, inputs, spec, taken));
  const villages = made2.filter((f): f is PointFeature => f.geom === "point");
  const towns = b.settlements;

  // Stage 3.
  const roads = makeRoads(b, inputs, spec, towns, villages);
  const made3 = settle(spec, "roads", roads.features);
  const road = new Uint8Array(g.count);
  for (const f of made3) {
    if (f.geom !== "path") continue;
    const cls = ROAD_NAMES[String(f.props["class"])] ?? 1;
    for (let s = 0; s + 1 < f.points.length; s++) {
      const a = localCellAt(g, f.points[s]! as Vec3);
      const z = localCellAt(g, f.points[s + 1]! as Vec3);
      if (a < 0 || z < 0) continue;
      // Between two samples of a thinned way: the cells on the straight line between them.
      const ax = a % g.side;
      const ay = Math.floor(a / g.side);
      const zx = z % g.side;
      const zy = Math.floor(z / g.side);
      const steps = Math.max(Math.abs(zx - ax), Math.abs(zy - ay), 1);
      for (let t = 0; t <= steps; t++) {
        const x = Math.round(ax + ((zx - ax) * t) / steps);
        const y = Math.round(ay + ((zy - ay) * t) / steps);
        const c = y * g.side + x;
        if (b.land[c] && road[c]! < cls) road[c] = cls;
      }
    }
  }

  // Stage 4.
  const allPlaces: PointFeature[] = [...towns, ...villages];
  const landuse = makeLandUse(b, inputs, spec, allPlaces, road);

  // Stage 5.
  const made5 = settle(spec, "forts", makeForts(b, inputs, spec, road, taken));

  const features: Feature[] = [...towns, ...made2, ...made3, ...made5];
  const places = placesOf(features, inputs);
  const travel: TravelWorld = {
    grid: g,
    radiusKm: b.radiusKm,
    seaLevelM: b.seaLevelM,
    height: b.height,
    biome: b.biome,
    river: b.river,
    lake: b.lake,
    road,
    monthly: b.monthly,
    cellAt: (v) => localCellAt(g, v),
    places,
  };
  return {
    spec,
    grid: g,
    radiusKm: b.radiusKm,
    seaLevelM: b.seaLevelM,
    height: b.height,
    biome: b.biome,
    river: b.river,
    lake: b.lake,
    state: b.state,
    tempMean: b.tempMean,
    precip: b.precip,
    road,
    landuse,
    features,
    made: { villages: made2, roads: made3, forts: made5 },
    carried: towns.length,
    stateNames: b.stateNames,
    travel,
  };
}

/** The name of a biome for the legend. */
export const biomeName = (b: number): string =>
  BIOMES[BIOME_KINDS[b] ?? "grassland"]?.name ?? "Land";
