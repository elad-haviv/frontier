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
import type { FoodMaps } from "../stages/civ/types.ts";
import { givenNamesOf } from "../features/model.ts";
import { makeName } from "../features/names.ts";
import { type SurfaceData, monthlyFrom, placesOf } from "../travel/world.ts";
import type { TravelWorld } from "../travel/model.ts";
import {
  type LocalGrid,
  localCellAt,
  localNeighbourKm,
  localPoint,
  localVec,
  makeLocalGrid,
} from "./local.ts";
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
  /** The villages and hamlets that have no name or entry: counted, and drawn as dots. */
  hamlets: Hamlets;
  /** Who lives where: in the surface's towns, in the named villages, in the hamlets; and what the surface says lives here. */
  people: { towns: number; named: number; hamlets: number; surface: number; total: number };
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
  /** What the land can feed (the Civilisations stage's food model on the finer ground). */
  food: FoodMaps;
  /** People living in each cell (land only), from the surface's population smoothed over the region. */
  people: Float32Array;
  /** The people of the surface over this patch, summed (the target the region must add up to). */
  surfacePeople: number;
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

  // Where the surface is read is moved about by a warp of four octaves, the coarsest as far as
  // a third of a surface cell: the surface's square cells then never show as straight edges.
  const wamp = 0.35 * sg.cellWidth;
  const wscale = 1 / (2.2 * sg.cellWidth);
  const warped = (v: Vec3): Vec3 => {
    const a = fbm("simplex", v[0] * wscale, v[1] * wscale, v[2] * wscale, seed + 11, 4, 2.1, 0.55);
    const b = fbm("simplex", v[0] * wscale, v[1] * wscale, v[2] * wscale, seed + 12, 4, 2.1, 0.55);
    const c = fbm("simplex", v[0] * wscale, v[1] * wscale, v[2] * wscale, seed + 13, 4, 2.1, 0.55);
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

  // The sideways wander of the surface's rivers (see below), by position only.
  const mscale = 1 / (1.1 * sg.cellWidth);
  const mamp = 0.11 * sg.cellWidth;
  const meander = (p: Vec3, a: Vec3, b: Vec3): Vec3 => {
    const tx = b[0] - a[0];
    const ty = b[1] - a[1];
    const tz = b[2] - a[2];
    // Sideways: perpendicular to the way and to the up of the sphere.
    let sx = p[1] * tz - p[2] * ty;
    let sy = p[2] * tx - p[0] * tz;
    let sz = p[0] * ty - p[1] * tx;
    const sl = Math.hypot(sx, sy, sz);
    if (sl < 1e-12) return p;
    sx /= sl;
    sy /= sl;
    sz /= sl;
    const n =
      fbm("simplex", p[0] * mscale, p[1] * mscale, p[2] * mscale, seed + 41, 3, 2.3, 0.5) +
      0.5 *
        fbm(
          "simplex",
          p[0] * mscale * 3.1,
          p[1] * mscale * 3.1,
          p[2] * mscale * 3.1,
          seed + 43,
          2,
          2,
          0.5,
        );
    return normalise([p[0] + sx * mamp * n, p[1] + sy * mamp * n, p[2] + sz * mamp * n]);
  };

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
        const p0 = normalise([
          a[0] + (b[0] - a[0]) * w,
          a[1] + (b[1] - a[1]) * w,
          a[2] + (b[2] - a[2]) * w,
        ]);
        // A river wanders: it is moved sideways by up to a tenth of a surface cell, by noise that
        // depends only on the place (so overlapping regions agree), the same at both its banks.
        const p = meander(p0, a, b);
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

  // Biomes, lakes and borders, read through the warp. A biome is chosen from the surface cell and
  // its eight neighbours by a weight that falls off with distance, with a little noise on each, so
  // the edge between two biomes is a curve and not the edge of a surface cell.
  const NB = BIOME_KINDS.length;
  const kernel = 0.62 * sg.cellWidth;
  const hiScale = 1 / (0.45 * sg.cellWidth);
  const smoothBiome = (v: Vec3, w: Vec3, sc: number, skipOcean: boolean): number => {
    const wt = new Float32Array(NB);
    for (let k = -1; k < 8; k++) {
      const j = k < 0 ? sc : sg.nbr8[sc * 8 + k]!;
      if (k >= 0 && j === sc) continue;
      const bj = sBiome[j]!;
      if (skipOcean && bj === OCEAN) continue;
      const dx = w[0] - sg.x[j]!;
      const dy = w[1] - sg.y[j]!;
      const dz = w[2] - sg.z[j]!;
      const d2 = (dx * dx + dy * dy + dz * dz) / (kernel * kernel);
      wt[bj] = wt[bj]! + Math.exp(-d2);
    }
    let best = -1;
    let most = 0;
    for (let b = 0; b < NB; b++) {
      if (wt[b]! <= 0) continue;
      const jitter =
        1 +
        0.45 *
          fbm(
            "simplex",
            v[0] * hiScale + b * 7.1,
            v[1] * hiScale,
            v[2] * hiScale,
            seed + 51 + b,
            2,
            2.2,
            0.5,
          );
      const x = wt[b]! * jitter;
      if (x > most) {
        most = x;
        best = b;
      }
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
    let b = smoothBiome(v, w, sc, false);
    if (b < 0) b = sBiome[sc]!;
    if (alt <= 0) b = OCEAN;
    else {
      if (b === OCEAN) {
        const land = smoothBiome(v, w, sc, true);
        b = land >= 0 ? land : GRASSLAND;
      }
      if (b === ALPINE && alt < 1100) {
        const land = smoothBiome(v, w, sc, true);
        b = land >= 0 && land !== ALPINE ? land : GRASSLAND;
      }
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

  // What the land feeds, and so how many people live on it: the surface's population, smoothed
  // across the patch and shared out by how good the finer land is, adding up to the surface's.
  const food = foodFallback({
    grid: g,
    land,
    tempMean,
    precip,
    biome,
    river,
    lake,
    fertility: fertilityOf,
  });
  const sPop = r["civilisations.population"] as Float32Array | undefined;
  const people = new Float32Array(n);
  let surfacePeople = 0;
  let landPeople = 0;
  let weightSum = 0;
  for (let i = 0; i < n; i++) {
    const d = sPop ? sample(sg, sPop, localVec(g, i)) : 6 * food.habit[i]!;
    surfacePeople += Math.max(0, d) * cellKm2;
    if (!land[i]) continue;
    landPeople += Math.max(0, d) * cellKm2;
    people[i] = Math.max(0, d) * (0.4 + food.habit[i]!);
    weightSum += people[i]!;
  }
  if (weightSum > 0) {
    const k = landPeople / weightSum;
    for (let i = 0; i < n; i++) people[i] = people[i]! * k;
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
    food,
    people,
    surfacePeople,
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

/**
 * Cells of a way, thinned for saving and drawing: the ends and every bend are kept, and a straight
 * run (the same step from cell to cell) is left to the line between its two ends, which crosses
 * exactly the cells the way did. So the road laid down from these points is the way itself, and a
 * walker on it is on a road. Over `cap` points the way is thinned evenly (and is then only close).
 */
function thin(cells: readonly number[], cap: number, side: number): number[] {
  if (cells.length <= 2) return [...cells];
  const out: number[] = [cells[0]!];
  let dx = (cells[1]! % side) - (cells[0]! % side);
  let dy = Math.floor(cells[1]! / side) - Math.floor(cells[0]! / side);
  for (let k = 1; k + 1 < cells.length; k++) {
    const ndx = (cells[k + 1]! % side) - (cells[k]! % side);
    const ndy = Math.floor(cells[k + 1]! / side) - Math.floor(cells[k]! / side);
    if (ndx !== dx || ndy !== dy) out.push(cells[k]!);
    dx = ndx;
    dy = ndy;
  }
  out.push(cells[cells.length - 1]!);
  if (out.length <= cap) return out;
  const even: number[] = [];
  for (let k = 0; k < cap; k++) even.push(out[Math.round((k * (out.length - 1)) / (cap - 1))]!);
  return even;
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

/** Good land (km2) that one named village or market town stands for, by amount. */
const NAMED_KM2 = { few: 800, normal: 400, many: 230 } as const;
/** The most named villages, by amount (a big region would otherwise have thousands to list). */
const NAMED_MAX = { few: 50, normal: 100, many: 150 } as const;
/** People in one unnamed village or hamlet. */
export const HAMLET_PEOPLE = 250;
/** No two unnamed villages are closer than this (km), and none is closer than 1.5 km to a named place. */
const HAMLET_SPACING_KM = 2.5;
/** The most unnamed villages drawn: more than this and each dot stands for several. */
export const MAX_HAMLET_DOTS = 6000;

/**
 * The villages of a region that have no name and no entry in the list: where they are (a unit
 * vector each), how many there are in all (the dots drawn may be fewer in a big region, see
 * `MAX_HAMLET_DOTS`), and the people in each.
 */
export interface Hamlets {
  count: number;
  positions: Float32Array;
  each: number;
}

export interface VillageMake {
  named: Feature[];
  hamlets: Hamlets;
  /** People in the surface's towns carried into the region, in the named villages and in the hamlets. */
  people: { towns: number; named: number; hamlets: number };
}

/** The names a region may not use: every name on the surface and in the world's other regions. */
type Namer = (id: string, kind: "settlement" | "fort") => string;

function makeVillages(b: Base, inputs: WorldInputs, spec: RegionInput, name: Namer): VillageMake {
  const g = b.grid;
  const n = g.count;
  const seed = inputs.seed;
  const rng = makeRng(seed, "villages", spec.id, spec.rolls["villages"] ?? 0);
  const food = b.food;
  const cellKm2 = g.cellKm * g.cellKm;
  let landKm2 = 0;
  let goodKm2 = 0;
  let allPeople = 0;
  for (let i = 0; i < n; i++) {
    if (!b.land[i]) continue;
    landKm2 += cellKm2;
    if (food.habit[i]! >= 0.3) goodKm2 += cellKm2;
    allPeople += b.people[i]!;
  }
  const townPeople = b.settlements.reduce(
    (sum, t) => sum + (typeof t.props["pop"] === "number" ? t.props["pop"] : 0),
    0,
  );
  const none: VillageMake = {
    named: [],
    hamlets: { count: 0, positions: new Float32Array(0), each: HAMLET_PEOPLE },
    people: { towns: townPeople, named: 0, hamlets: 0 },
  };
  if (landKm2 <= 0) return none;
  // Market towns and large villages: named and listed, one to every few hundred km2 of good land.
  const target = clamp(
    Math.round(goodKm2 / NAMED_KM2[spec.settings.villages]),
    spec.settings.villages === "few" ? 2 : 4,
    NAMED_MAX[spec.settings.villages],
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
  let namedPeople = 0;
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
    const pop = Math.round(250 + 1250 * food.habit[c]! * (0.4 + 0.6 * rng.next()));
    namedPeople += pop;
    out.push({
      id,
      kind: "settlement",
      stage: REGION_STAGE_KEY,
      geom: "point",
      position,
      props: {
        name: name(id, "settlement"),
        size: pop >= 900 ? "village" : "hamlet",
        scale: "village",
        pop,
        port: coast,
        state: b.state[c]!,
        reasons: why,
      },
    });
  }
  // Named places never hold more than two fifths of the country people.
  const rural = Math.max(0, allPeople - townPeople);
  if (namedPeople > 0.4 * rural && namedPeople > 0) {
    const k = (0.4 * rural) / namedPeople;
    namedPeople = 0;
    for (const f of out) {
      if (f.geom !== "point") continue;
      const pop = Math.max(60, Math.round(Number(f.props["pop"]) * k));
      f.props["pop"] = pop;
      namedPeople += pop;
    }
  }

  // The rest of the people live in villages and hamlets that are drawn but not named or listed.
  const hamletPeople = Math.max(0, allPeople - townPeople - namedPeople);
  const count = Math.round(hamletPeople / HAMLET_PEOPLE);
  const keep = Math.min(1, MAX_HAMLET_DOTS / Math.max(1, count));
  const cellsList: number[] = [];
  let weight = 0;
  for (let i = 0; i < n; i++) {
    if (b.land[i] && b.people[i]! > 0 && b.biome[i] !== ICE) {
      cellsList.push(i);
      weight += b.people[i]!;
    }
  }
  for (let k = cellsList.length - 1; k > 0; k--) {
    const j = Math.floor(rng.next() * (k + 1));
    [cellsList[k], cellsList[j]] = [cellsList[j]!, cellsList[k]!];
  }
  const hash = new Map<number, number[]>();
  const hk = (x: number, y: number): number =>
    Math.floor(x / HAMLET_SPACING_KM) * 4096 + Math.floor(y / HAMLET_SPACING_KM);
  const put = (x: number, y: number, r: number) => {
    const key = hk(x, y);
    const l = hash.get(key);
    if (l) l.push(x, y, r);
    else hash.set(key, [x, y, r]);
  };
  const clear = (x: number, y: number, r: number): boolean => {
    const cx = Math.floor(x / HAMLET_SPACING_KM);
    const cy = Math.floor(y / HAMLET_SPACING_KM);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const l = hash.get((cx + dx) * 4096 + (cy + dy));
        if (!l) continue;
        for (let q = 0; q < l.length; q += 3) {
          const need = Math.max(r, l[q + 2]!);
          if ((l[q]! - x) ** 2 + (l[q + 1]! - y) ** 2 < need * need) return false;
        }
      }
    return true;
  };
  const kmOf = (c: number): [number, number] => [
    ((c % g.side) + 0.5) * g.cellKm,
    (Math.floor(c / g.side) + 0.5) * g.cellKm,
  ];
  for (const f of [...b.settlements, ...out]) {
    if (f.geom !== "point") continue;
    const c = localCellAt(g, f.position as Vec3);
    if (c >= 0) {
      const [x, y] = kmOf(c);
      put(x, y, 1.5);
    }
  }
  const pos: number[] = [];
  if (count > 0 && weight > 0) {
    for (const c of cellsList) {
      const expected = (b.people[c]! / weight) * count * keep;
      const k = Math.floor(expected + rng.next());
      for (let t = 0; t < k; t++) {
        // A few tries at another spot in the cell when the first is too close to a neighbour.
        for (let attempt = 0; attempt < 4; attempt++) {
          const fx = (c % g.side) + rng.next();
          const fy = Math.floor(c / g.side) + rng.next();
          const x = fx * g.cellKm;
          const y = fy * g.cellKm;
          if (!clear(x, y, HAMLET_SPACING_KM)) continue;
          put(x, y, HAMLET_SPACING_KM);
          const v = localPoint(g, fx, fy);
          pos.push(v[0], v[1], v[2]);
          break;
        }
      }
    }
  }
  return {
    named: out,
    hamlets: { count, positions: new Float32Array(pos), each: HAMLET_PEOPLE },
    people: { towns: townPeople, named: namedPeople, hamlets: hamletPeople },
  };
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
        const pts2 = cellsToVecs(g, thin(way, 300, g.side));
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
  let todo = [...villages]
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
    // The cheapest few to join go together, off one picture of the network: with a hundred
    // villages, joining them one at a time would search the whole map a hundred times.
    const order = todo
      .map((t, idx) => ({ idx, cost: field.cost[t.cell]! }))
      .filter((x) => x.cost < Infinity)
      .sort((x, y) => x.cost - y.cost || x.idx - y.idx);
    if (order.length === 0) break;
    const take = Math.max(1, Math.min(12, Math.ceil(todo.length / 10)));
    const batch = order.slice(0, take);
    const gone = new Set(batch.map((x) => x.idx));
    for (const { idx } of batch) {
      const node = todo[idx]!;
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
      const pts2 = cellsToVecs(g, thin(p.path, 300, g.side));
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
    todo = todo.filter((_, i) => !gone.has(i));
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
  hamlets: Hamlets,
  road: Uint8Array,
): Uint8Array {
  const g = b.grid;
  const n = g.count;
  const seed = inputs.seed + (spec.rolls["land"] ?? 0) * 977;
  const out = new Uint8Array(n);
  const food = b.food;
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
  // Fields and meadows round the places, as far as the people there can work: out over the
  // ground (a river, a steep slope or a wood is a hindrance, a road is a help), not in a circle.
  const reach = FIELD_REACH[spec.settings.fields];
  const edge = new Float32Array(b.edge);
  for (let i = 0; i < n; i++) {
    if (!road[i]) continue;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (j !== i && road[j] && edge[i * 8 + k]! !== Infinity)
        edge[i * 8 + k] = edge[i * 8 + k]! * 0.6;
    }
  }
  const sources: { cell: number; reach: number; label: number }[] = [];
  for (const p of places) {
    const c = localCellAt(g, p.position as Vec3);
    if (c < 0) continue;
    const pop = typeof p.props["pop"] === "number" ? p.props["pop"] : 200;
    sources.push({
      cell: c,
      reach: clamp(4 + Math.sqrt(pop) * 0.5, 4, 30) * reach,
      label: sources.length,
    });
  }
  for (let k = 0; k + 2 < hamlets.positions.length; k += 3) {
    const c = localCellAt(g, [
      hamlets.positions[k]!,
      hamlets.positions[k + 1]!,
      hamlets.positions[k + 2]!,
    ]);
    if (c >= 0) sources.push({ cell: c, reach: 3.5 * reach, label: sources.length });
  }
  const field = spreadFrom(g, edge, sources, new Scratch(g), 1);
  for (let j = 0; j < n; j++) {
    const key = field.key[j]!;
    if (key > 1 || !b.land[j] || b.river[j]! >= 3) continue;
    const v = localVec(g, j);
    const t =
      0.5 + 0.5 * fbm("simplex", v[0] * 120, v[1] * 120, v[2] * 120, seed ^ 0xf1, 2, 2, 0.5);
    const near = 1 - key;
    // A wood is cleared near a place, and kept further off.
    if (out[j] === USE_FOREST && near < 0.55) continue;
    if (b.slope[j]! < 60 && food.crops[j]! >= 0.1 && t < 0.5 + 0.6 * near) out[j] = USE_FIELD;
    else if (food.pasture[j]! >= 0.25 && t < 0.25 + 0.6 * near && out[j] !== USE_FOREST)
      out[j] = USE_MEADOW;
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
  name: Namer,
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
    const base = name(id, "fort");
    out.push({
      id,
      kind: "fort",
      stage: REGION_STAGE_KEY,
      geom: "point",
      position,
      props: {
        name: `${base} ${chosen.length % 2 ? "Keep" : "Watch"}`,
        size: chosen.length % 3 === 0 ? "tower" : "keep",
        state: b.state[c]!,
        reasons: why,
      },
    });
  }
  return out;
}

// ---- The whole region ----------------------------------------------------------------------------------------------------------

// ---- Names --------------------------------------------------------------------------------------------------------------

/** Every name the surface already uses, for anything: places, rivers, states, the author's own. */
function surfaceNames(surface: SurfaceData, inputs: WorldInputs): Set<string> {
  const used = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === "string" && v.trim()) used.add(v.trim().toLowerCase());
  };
  for (const f of surface.features) {
    add(f.props["name"]);
    add(inputs.featureMeta[f.id]?.name);
  }
  // The names volcanoes show before the author stores one are in use too.
  for (const name of givenNamesOf(surface.features, inputs).values()) add(name);
  for (const u of inputs.userFeatures) add(u.props["name"]);
  for (const m of Object.values(inputs.featureMeta)) add(m?.name);
  for (const r of inputs.regions) add(r.name);
  return used;
}

/**
 * The names the places of the world's other regions have, by place id, so that a name is used
 * once in the whole world. A region keeps the names of the regions before it in the list (those
 * are made first, in order), so adding a region never renames a place in another. Built on
 * demand and kept while the surface and the regions are the same.
 */
const namesMemo = new WeakMap<SurfaceData, Map<string, Map<string, string>>>();

function otherNames(
  surface: SurfaceData,
  inputs: WorldInputs,
  spec: RegionInput,
): Map<string, string> {
  const at = inputs.regions.findIndex((r) => r.id === spec.id);
  const before =
    at < 0 ? inputs.regions.filter((r) => r.id !== spec.id) : inputs.regions.slice(0, at);
  const out = new Map<string, string>();
  let memo = namesMemo.get(surface);
  if (!memo) {
    memo = new Map();
    namesMemo.set(surface, memo);
  }
  for (let k = 0; k < before.length; k++) {
    const r = before[k]!;
    const key = `${inputs.seed}|${JSON.stringify(before.slice(0, k + 1))}|${JSON.stringify(inputs.featureMeta)}`;
    let names = memo.get(key);
    if (!names) {
      names = new Map();
      const built = buildRegion(surface, inputs, r);
      if (built)
        for (const f of built.features)
          if (
            f.geom === "point" &&
            typeof f.props["name"] === "string" &&
            f.props["scale"] !== "surface"
          )
            names.set(f.id, f.props["name"] as string);
      memo.set(key, names);
      if (memo.size > 12) memo.delete(memo.keys().next().value!);
    }
    for (const [id, name] of names) out.set(id, name);
  }
  return out;
}

/** Builds the region from the built surface. Null when the surface lacks what it needs (heights, climate, water and biomes). */
export function buildRegion(
  surface: SurfaceData,
  inputs: WorldInputs,
  spec: RegionInput,
): RegionBuild | null {
  const b = buildBase(surface, inputs, spec);
  if (!b) return null;
  const g = b.grid;
  const used = surfaceNames(surface, inputs);
  const others = otherNames(surface, inputs, spec);
  for (const name of others.values()) used.add(name.toLowerCase());
  // A name for a new place: made from its id, and not one the world has used. A place that another
  // region already named (the same place, in an overlapping region) keeps that name.
  const namer: Namer = (id, kind) => {
    const had = others.get(id);
    if (had) return kind === "fort" ? had.replace(/ (Keep|Watch)$/, "") : had;
    for (let roll = kind === "fort" ? 1 : 0; roll < 60; roll++) {
      const name = makeName({
        seed: inputs.seed,
        id,
        kind: "settlement",
        flavour: inputs.stages.landmarks.nameFlavour,
        roll,
        taken: used,
      });
      if (!used.has(name.toLowerCase())) {
        used.add(name.toLowerCase());
        return name;
      }
    }
    return makeName({
      seed: inputs.seed,
      id,
      kind: "settlement",
      flavour: inputs.stages.landmarks.nameFlavour,
      roll: 99,
    });
  };

  // Stage 2.
  const village = makeVillages(b, inputs, spec, namer);
  const made2 = settle(spec, "villages", village.named);
  const villages = made2.filter((f): f is PointFeature => f.geom === "point");
  const towns = b.settlements;
  // A village the author added has a made name at once, so no place is "unnamed".
  for (const v of villages) {
    if (typeof v.props["name"] === "string" && v.props["name"].trim()) continue;
    if (inputs.featureMeta[v.id]?.name?.trim()) continue;
    v.props = { ...v.props, name: namer(v.id, "settlement") };
  }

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
  const landuse = makeLandUse(b, inputs, spec, allPlaces, village.hamlets, road);

  // Stage 5.
  const made5 = settle(spec, "forts", makeForts(b, inputs, spec, road, namer));
  for (const f of made5) {
    if (f.geom !== "point" || typeof f.props["name"] === "string") continue;
    if (inputs.featureMeta[f.id]?.name?.trim()) continue;
    f.props = { ...f.props, name: `${namer(f.id, "fort")} Keep` };
  }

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
    hamlets: village.hamlets,
    people: {
      ...village.people,
      surface: b.surfacePeople,
      total: village.people.towns + village.people.named + village.people.hamlets,
    },
    stateNames: b.stateNames,
    travel,
  };
}

/** The name of a biome for the legend. */
export const biomeName = (b: number): string =>
  BIOMES[BIOME_KINDS[b] ?? "grassland"]?.name ?? "Land";
