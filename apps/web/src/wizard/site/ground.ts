/**
 * Stage 1 of the site: the ground and the water. The region knows the heights, the sea, the lakes,
 * the rivers and the roads to about a cell (2 km on a province); the site is a few hundred metres
 * to a few kilometres across, so the region's ground is the base and the rest is detail, made from
 * the world seed and the place: finer relief, a coast that bends, a river that wanders, and the
 * roads of the region as the ways in.
 *
 * Where the region says there is water or a river beside the place but its coarse cells put it a
 * little beyond the edge of the map, the site brings it in (a coast on the side the sea lies, a river
 * in line with the river cells nearby): a harbour town gets its harbour and a river town its river.
 */
import type { Feature } from "../core/worldState.ts";
import { type Vec3, cross, dot, normalise } from "../core/util.ts";
import {
  ALPINE,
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
import { type RegionBuild, USE_FIELD, USE_FOREST, USE_MEADOW } from "../region/generate.ts";
import { dist, fnoise, pathLength, perp, toPath, toSegment, unit } from "./geom.ts";
import type { P } from "./schema.ts";

export const GROUND_N = 128;

export interface SiteFrame {
  centre: Vec3;
  east: Vec3;
  north: Vec3;
  /** The planet's radius in metres. */
  radiusM: number;
}

export function frameAt(centre: Vec3, radiusKm: number): SiteFrame {
  const c = normalise(centre);
  const pole = Math.abs(c[1]) > 0.9999;
  const east = normalise(cross(pole ? [0, 0, 1] : [0, 1, 0], c));
  const north = cross(c, east);
  return { centre: c, east, north, radiusM: radiusKm * 1000 };
}

/** Metres east and north of the site's middle for a point of the sphere. */
export function toLocal(f: SiteFrame, v: Vec3): P {
  const d = dot(v, f.centre);
  return [(f.radiusM * dot(v, f.east)) / d, (f.radiusM * dot(v, f.north)) / d];
}

/** The point of the sphere at a place on the map. */
export function fromLocal(f: SiteFrame, p: P): Vec3 {
  const u = p[0] / f.radiusM;
  const w = p[1] / f.radiusM;
  return normalise([
    f.centre[0] + u * f.east[0] + w * f.north[0],
    f.centre[1] + u * f.east[1] + w * f.north[1],
    f.centre[2] + u * f.east[2] + w * f.north[2],
  ]);
}

export interface SiteRoad {
  id: string;
  cls: 1 | 2 | 3;
  /** The whole road in metres from the middle of the map (it runs off the map). */
  points: P[];
}

export interface SiteEntry {
  roadId: string;
  cls: 1 | 2 | 3;
  /** Where the road crosses the edge of the map. */
  at: P;
  /** Which way it runs into the map (a unit vector). */
  dir: P;
  /** The road's own line inside the map, from the edge in. */
  inside: P[];
}

export interface SiteRiver {
  points: P[];
  width: number;
  cls: number;
  /** The way the water runs (a unit vector). */
  flow: P;
}

export interface SiteGround {
  frame: SiteFrame;
  widthM: number;
  half: number;
  n: number;
  /** Metres to a cell. */
  cell: number;
  /** Height above the sea in metres (negative under water). */
  rel: Float32Array;
  /** 0 land, 1 sea or lake (always joined to the region's own water), 2 river or its backwater, 3 marsh (a closed hollow: wet ground you can walk but not build on). */
  water: Uint8Array;
  /** 1 where the region itself puts a lake. */
  lake: Uint8Array;
  /** The steepest slope round a cell, metres per metre. */
  slope: Float32Array;
  /** How far each cell is from the river's line, in metres (large where there is none). */
  riverDist: Float32Array;
  /** The sea or lake on one side: which way it lies, as a unit vector, or null. */
  coast: { dir: P; synthetic: boolean } | null;
  /** The region has a sea or lake close by but off this map (metres from the middle), or null. */
  seaOffMap: number | null;
  river: SiteRiver | null;
  roads: SiteRoad[];
  entries: SiteEntry[];
  /** What the region says about the place. */
  biome: number;
  tempC: number;
  rainMm: number;
  /** The share of the map that is under water (sea, lakes, river). */
  waterShare: number;
  /** The share of the map that is marsh. */
  marshShare: number;
  /** How wooded the ground is, 0 to 1 (from the region's forests and biome). */
  wood: Float32Array;
  /** How well the ground grows crops, 0 to 1. */
  arable: Float32Array;
}

export const cellOf = (g: SiteGround, p: P): number => {
  const i = Math.floor(((p[0] + g.half) / g.widthM) * g.n);
  const j = Math.floor(((p[1] + g.half) / g.widthM) * g.n);
  return i < 0 || j < 0 || i >= g.n || j >= g.n ? -1 : j * g.n + i;
};
export const cellCentre = (g: SiteGround, i: number): P => [
  -g.half + ((i % g.n) + 0.5) * g.cell,
  -g.half + (Math.floor(i / g.n) + 0.5) * g.cell,
];
/** Whether a point is on dry land inside the map. */
export const isLand = (g: SiteGround, p: P): boolean => {
  const c = cellOf(g, p);
  return c >= 0 && g.water[c] === 0;
};
/** The height above the sea at a point, bilinear (the nearest edge cell off the map). */
export function relAt(g: SiteGround, p: P): number {
  const fx = Math.max(0, Math.min(g.n - 1.001, (p[0] + g.half) / g.cell - 0.5));
  const fy = Math.max(0, Math.min(g.n - 1.001, (p[1] + g.half) / g.cell - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const a = g.rel[y0 * g.n + x0]!;
  const b = g.rel[y0 * g.n + x0 + 1]!;
  const c = g.rel[(y0 + 1) * g.n + x0]!;
  const d = g.rel[(y0 + 1) * g.n + x0 + 1]!;
  return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
}
export const slopeAt = (g: SiteGround, p: P): number => {
  const c = cellOf(g, p);
  return c < 0 ? 0 : g.slope[c]!;
};

export interface GroundArgs {
  b: RegionBuild;
  centre: Vec3;
  widthM: number;
  seed: number;
  /** The place is by water (a port, a shore, a river mouth): the map must show it. */
  wantWater: boolean;
  /** The place is by a river. */
  wantRiver: boolean;
}

const roadClass = (f: Feature): 1 | 2 | 3 =>
  f.props["class"] === "main" ? 3 : f.props["class"] === "secondary" ? 2 : 1;

const thickCache = new WeakMap<RegionBuild, Uint8Array>();
/**
 * The region cells that are really sea or lake: water with water all round it. A river valley that dips
 * below the sea's level is water too in the region's own coarse terms, but a line one or two cells wide is not
 * a sea, and the harbour of a town must not be put on it.
 */
function thickSea(b: RegionBuild): Uint8Array {
  const had = thickCache.get(b);
  if (had) return had;
  const side = b.grid.side;
  const wet = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= side || y >= side) return true;
    const k = y * side + x;
    return !!b.lake[k] || b.biome[k] === OCEAN;
  };
  const out = new Uint8Array(side * side);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      let all = wet(x, y);
      for (let dy = -1; dy <= 1 && all; dy++)
        for (let dx = -1; dx <= 1 && all; dx++) if (!wet(x + dx, y + dy)) all = false;
      out[y * side + x] = all ? 1 : 0;
    }
  thickCache.set(b, out);
  return out;
}

export function buildGround(a: GroundArgs): SiteGround {
  const { b, widthM, seed } = a;
  const n = GROUND_N;
  const half = widthM / 2;
  const cell = widthM / n;
  const frame = frameAt(a.centre, b.radiusKm);
  const rg = b.grid;
  const side = rg.side;
  const sea = b.seaLevelM;

  // Where a point of the map falls on the region's grid, in cells.
  const regionXY = (p: P): { fx: number; fy: number } => {
    const v = fromLocal(frame, p);
    const d = dot(v, rg.centre);
    const t = dot(v, rg.east) / d / rg.reach;
    const u = dot(v, rg.north) / d / rg.reach;
    return { fx: ((t + 1) / 2) * side - 0.5, fy: ((u + 1) / 2) * side - 0.5 };
  };
  const bil = (arr: ArrayLike<number>, fx: number, fy: number): number => {
    const x = Math.max(0, Math.min(side - 1.001, fx));
    const y = Math.max(0, Math.min(side - 1.001, fy));
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const tx = x - x0;
    const ty = y - y0;
    return (
      arr[y0 * side + x0]! * (1 - tx) * (1 - ty) +
      arr[y0 * side + x0 + 1]! * tx * (1 - ty) +
      arr[(y0 + 1) * side + x0]! * (1 - tx) * ty +
      arr[(y0 + 1) * side + x0 + 1]! * tx * ty
    );
  };

  const here = regionXY([0, 0]);
  const hc =
    Math.max(0, Math.min(side - 1, Math.round(here.fy))) * side +
    Math.max(0, Math.min(side - 1, Math.round(here.fx)));
  const baseRel = b.height[hc]! - sea;

  // The ground: the region's heights, smooth, with finer relief on top.
  const rel = new Float32Array(n * n);
  const baseArr = new Float32Array(n * n);
  const lakeMask = new Float32Array(n * n);
  const amp = Math.min(30, 2 + 0.012 * Math.max(0, baseRel) + widthM * 0.003);
  const wave = Math.max(220, widthM * 0.4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const p: P = [-half + (i + 0.5) * cell, -half + (j + 0.5) * cell];
      const { fx, fy } = regionXY(p);
      const k = j * n + i;
      const base = bil(b.height, fx, fy) - sea;
      baseArr[k] = base;
      const detail = fnoise(p[0] / wave, p[1] / wave, seed ^ 0x51e, 4) * amp;
      // Inland the detail is full; near the sea it fades so a flat shore stays a shore, not a swamp of puddles.
      rel[k] = base + detail * Math.min(1, Math.max(0, Math.abs(base) / 20));
      lakeMask[k] = bil(b.lake, fx, fy);
    }
  }

  // The region's own water: its sea and its lakes. Only this, and what joins it, is water on the map.
  const lake = new Uint8Array(n * n);
  const thickAt = new Float32Array(n * n);
  {
    const th = thickSea(b);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const { fx, fy } = regionXY([-half + (i + 0.5) * cell, -half + (j + 0.5) * cell]);
        thickAt[j * n + i] = bil(th, fx, fy);
      }
  }
  const regionWater = new Uint8Array(n * n);
  for (let k = 0; k < n * n; k++) {
    if (lakeMask[k]! > 0.5) lake[k] = 1;
    if (lake[k] || (baseArr[k]! <= 0 && thickAt[k]! > 0.5)) regionWater[k] = 1;
  }
  // How far each cell is from it, in metres (two passes of a chamfer).
  const toWater = new Float32Array(n * n);
  for (let k = 0; k < n * n; k++) toWater[k] = regionWater[k] ? 0 : 1e9;
  const D2 = Math.SQRT2;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      let m = toWater[k]!;
      if (i > 0) m = Math.min(m, toWater[k - 1]! + 1);
      if (j > 0) m = Math.min(m, toWater[k - n]! + 1);
      if (i > 0 && j > 0) m = Math.min(m, toWater[k - n - 1]! + D2);
      if (i < n - 1 && j > 0) m = Math.min(m, toWater[k - n + 1]! + D2);
      toWater[k] = m;
    }
  for (let j = n - 1; j >= 0; j--)
    for (let i = n - 1; i >= 0; i--) {
      const k = j * n + i;
      let m = toWater[k]!;
      if (i < n - 1) m = Math.min(m, toWater[k + 1]! + 1);
      if (j < n - 1) m = Math.min(m, toWater[k + n]! + 1);
      if (i < n - 1 && j < n - 1) m = Math.min(m, toWater[k + n + 1]! + D2);
      if (i > 0 && j < n - 1) m = Math.min(m, toWater[k + n - 1]! + D2);
      toWater[k] = m;
    }
  // The shore bends: relief of its own at the waterline, so a coast is not the straight line the region's coarse cells give.
  // It reaches only as far as the real shore does (full within 0.15 of the map's width, none beyond 0.3).
  const shoreAmp = Math.min(26, 6 + widthM * 0.003);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const dM = toWater[k]! * cell;
      const wgt = Math.max(0, Math.min(1, (0.3 * widthM - dM) / (0.15 * widthM)));
      const base = baseArr[k]!;
      let h = rel[k]!;
      if (wgt > 0) {
        const p: P = [-half + (i + 0.5) * cell, -half + (j + 0.5) * cell];
        const bend =
          fnoise(
            p[0] / Math.max(60, widthM * 0.07),
            p[1] / Math.max(60, widthM * 0.07),
            seed ^ 0x5ea,
            4,
          ) * shoreAmp;
        h += bend * wgt * Math.exp(-((base / (shoreAmp * 2)) ** 2));
      }
      // Ground the region holds above the sea stays above it (a river valley is not the sea).
      if (base > 3 && h < 0.4) h = 0.4;
      rel[k] = h;
    }

  // The sea: low ground that joins the region's own water. A lake of the region is water as it stands.
  const water = new Uint8Array(n * n);
  {
    const stack: number[] = [];
    for (let k = 0; k < n * n; k++)
      if (lake[k] || (regionWater[k] && rel[k]! <= 0)) {
        water[k] = 1;
        stack.push(k);
      }
    while (stack.length) {
      const k = stack.pop()!;
      const i = k % n;
      const j = Math.floor(k / n);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const x = i + dx;
        const y = j + dy;
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        const q = y * n + x;
        if (!water[q] && rel[q]! <= 0) {
          water[q] = 1;
          stack.push(q);
        }
      }
    }
  }
  // Water that touches nothing and is tiny is land again.
  dropPuddles(water, rel, n, 0.004);

  // Roads, in metres from the middle, and where they cross the edge of the map.
  const roads: SiteRoad[] = [];
  for (const f of b.features) {
    if (f.kind !== "road" || f.geom !== "path" || f.points.length < 2) continue;
    const pts = f.points.map((v) => toLocal(frame, v as Vec3));
    if (!pts.some((p) => Math.abs(p[0]) < half * 3 && Math.abs(p[1]) < half * 3)) continue;
    roads.push({ id: f.id, cls: roadClass(f), points: pts });
  }
  const entries = entriesOf(roads, half);

  // A coast the region puts just off the edge of the map but its coarse cells keep off it.
  let coast: SiteGround["coast"] = null;
  let seaOffMap: number | null = null;
  let water0 = 0;
  for (let k = 0; k < n * n; k++) water0 += water[k] === 1 ? 1 : 0;
  const cellM0 = b.grid.cellKm * 1000;
  if (water0 > 0.015 * n * n) {
    // The share of water on each side tells which way it lies.
    let sx = 0;
    let sy = 0;
    for (let k = 0; k < n * n; k++)
      if (water[k] === 1) {
        const c = cellCentre({ half, cell, n } as SiteGround, k);
        sx += c[0];
        sy += c[1];
      }
    coast = { dir: unit([sx, sy]), synthetic: false };
  } else if (a.wantWater) {
    // The nearest sea or lake cell of the region, within a few cells.
    const thick = thickSea(b);
    let best: P | null = null;
    let bd = Infinity;
    const r0 = Math.round(here.fy);
    const c0 = Math.round(here.fx);
    const R0 = Math.min(Math.floor(side / 2), 48);
    for (let dy = -R0; dy <= R0; dy++)
      for (let dx = -R0; dx <= R0; dx++) {
        const x = c0 + dx;
        const y = r0 + dy;
        if (x < 0 || y < 0 || x >= side || y >= side) continue;
        const k = y * side + x;
        // Only the region's real sea and lakes count: low ground by a river mouth is not the sea.
        if (!thick[k]) continue;
        const v: Vec3 = [rg.x[k]!, rg.y[k]!, rg.z[k]!];
        const p = toLocal(frame, v);
        const d = Math.hypot(p[0], p[1]);
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
    // A sea cell's centre is half a cell from its near edge, so 'just off the map' is 1.5 cells beyond it,
    // measured from the centre: two cells in all.
    if (best && bd <= half + 2 * cellM0) {
      const dir = unit(best);
      coast = { dir, synthetic: true };
      // The sea takes at most a quarter of the map: the shore is pushed out until it does.
      const shoreAt = (reach: number, p: P): number => {
        const bend = fnoise(p[0] / (widthM * 0.22) + 3, p[1] / (widthM * 0.22), seed ^ 0xc0a5, 3);
        return reach + bend * half * 0.14 + (perp(dir)[0] * p[0] + perp(dir)[1] * p[1]) * -0.05;
      };
      let reach = half * 0.5;
      for (let tries = 0; tries < 8; tries++) {
        let cnt = 0;
        for (let j = 0; j < n; j++)
          for (let i = 0; i < n; i++) {
            const p: P = [-half + (i + 0.5) * cell, -half + (j + 0.5) * cell];
            if (p[0] * dir[0] + p[1] * dir[1] > shoreAt(reach, p)) cnt++;
          }
        if (cnt <= 0.25 * n * n) break;
        reach += half * 0.06;
      }
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const p: P = [-half + (i + 0.5) * cell, -half + (j + 0.5) * cell];
          const along = p[0] * dir[0] + p[1] * dir[1];
          const shore = shoreAt(reach, p);
          const k = j * n + i;
          if (along > shore) {
            water[k] = 1;
            rel[k] = Math.min(rel[k]!, -2 - (along - shore) * 0.04);
          } else if (along > shore - half * 0.25) {
            // The ground runs down to the water.
            const t = (along - (shore - half * 0.25)) / (half * 0.25);
            rel[k] = Math.min(rel[k]!, 1.2 + (1 - t) * Math.max(0, rel[k]! - 1.2));
          }
        }
    } else if (best) seaOffMap = Math.hypot(best[0], best[1]);
  }

  // The river: the region's river cells near the place, as one wandering line through the map.
  let river: SiteRiver | null = null;
  const riverDist = new Float32Array(n * n).fill(1e6);
  const rcells: { p: P; w: number }[] = [];
  const cellM = b.grid.cellKm * 1000;
  // Only a river that runs by the place counts: within a few cells, not across the province.
  const reachCells = 3;
  for (let dy = -reachCells; dy <= reachCells; dy++)
    for (let dx = -reachCells; dx <= reachCells; dx++) {
      const x = Math.round(here.fx) + dx;
      const y = Math.round(here.fy) + dy;
      if (x < 0 || y < 0 || x >= side || y >= side) continue;
      const k = y * side + x;
      const cls = b.river[k]!;
      if (cls <= 0 || b.lake[k] || b.height[k]! <= sea) continue;
      const p = toLocal(frame, [rg.x[k]!, rg.y[k]!, rg.z[k]!]);
      const d = Math.hypot(p[0], p[1]);
      if (d > (reachCells + 0.4) * cellM) continue;
      rcells.push({ p, w: (1 + cls) / (1 + (d / cellM) ** 2) });
    }
  rcells.sort((x, y) => y.w - x.w);
  rcells.length = Math.min(rcells.length, 10);
  const wet = a.wantRiver || rcells.length > 0;
  if (rcells.length > 0 && wet) {
    let tw = 0;
    let mx = 0;
    let my = 0;
    let top = 0;
    for (const c of rcells) {
      tw += c.w;
      mx += c.p[0] * c.w;
      my += c.p[1] * c.w;
    }
    mx /= tw;
    my /= tw;
    let sxx = 0;
    let sxy = 0;
    let syy = 0;
    for (const c of rcells) {
      const dx = c.p[0] - mx;
      const dy = c.p[1] - my;
      sxx += c.w * dx * dx;
      sxy += c.w * dx * dy;
      syy += c.w * dy * dy;
    }
    let axis: P;
    if (rcells.length >= 3 && sxx + syy > cellM * cellM * 0.5) {
      const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      axis = [Math.cos(ang), Math.sin(ang)];
    } else axis = unit(perp(unit([mx, my]))); // one cell: the river runs past the place
    for (const c of rcells) {
      const q = regionXY(c.p);
      top = Math.max(top, b.river[Math.round(q.fy) * side + Math.round(q.fx)]!);
    }
    // Which side of the middle the line passes, and how far: inside the map, not through the middle.
    const nrm = perp(axis);
    let off = mx * nrm[0] + my * nrm[1];
    const minOff = half * 0.12;
    const maxOff = half * 0.5;
    const sgn = off === 0 ? (seed & 1 ? 1 : -1) : Math.sign(off);
    off = sgn * Math.max(minOff, Math.min(maxOff, Math.abs(off)));
    // The way it runs: downhill along the axis, by the region's own heights.
    const ends: P[] = [
      [axis[0] * half, axis[1] * half],
      [-axis[0] * half, -axis[1] * half],
    ];
    const hh = ends.map((e) => {
      const q = regionXY([e[0] + nrm[0] * off, e[1] + nrm[1] * off]);
      return bil(b.height, q.fx, q.fy);
    });
    const flow: P = hh[0]! <= hh[1]! ? axis : [-axis[0], -axis[1]];
    const wRiver = [4, 7, 14, 30, 55][Math.min(4, top)] ?? 14;
    const pts: P[] = [];
    const wave2 = Math.max(160, widthM * 0.3);
    const span = half * 1.7;
    for (let s = -span; s <= span; s += Math.max(12, cell * 0.8)) {
      const m = fnoise(s / wave2, 7.5, seed ^ 0x7a1e, 3) * half * (0.12 + 0.02 * top);
      pts.push([axis[0] * s + nrm[0] * (off + m), axis[1] * s + nrm[1] * (off + m)]);
    }
    // The river runs to the sea and is never cut by anything else: the longest run on land, carried a
    // little way into the sea so its mouth opens into it.
    const stepLen = Math.max(12, cell * 0.8);
    const cg = { half, widthM, n } as SiteGround;
    const state = pts.map((q) => {
      const c = cellOf(cg, q);
      return c < 0 ? -1 : water[c] === 1 ? 1 : 0;
    });
    let bestA = 0;
    let bestB = -1;
    for (let i = 0; i < pts.length;) {
      if (state[i] !== 0) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < pts.length && state[j + 1] === 0) j++;
      if (j - i > bestB - bestA) {
        bestA = i;
        bestB = j;
      }
      i = j + 1;
    }
    let lo = bestA;
    let hi = bestB;
    const into = Math.ceil((wRiver * 1.2) / stepLen) + 1;
    while (hi >= 0 && hi + 1 < pts.length && state[hi + 1] === 1 && hi - bestB < into) hi++;
    while (lo > 0 && state[lo - 1] === 1 && bestA - lo < into) lo--;
    const dry = hi - lo >= 1 ? pts.slice(lo, hi + 1) : pts.filter((_, i) => state[i] !== -1);
    river = { points: dry.length >= 2 ? dry : pts, width: wRiver, cls: top, flow };
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const p: P = [-half + (i + 0.5) * cell, -half + (j + 0.5) * cell];
        const d = toPath(p, pts);
        riverDist[k] = d;
        const edge =
          wRiver / 2 + fnoise(p[0] / 40, p[1] / 40, seed ^ 0x9e, 2) * Math.min(3, wRiver * 0.15);
        if (d < Math.max(edge, cell * 0.45) && !water[k]) {
          water[k] = 2;
        }
      }
  }

  settleHollows(water, rel, n);

  // The slope: the steepest drop to a neighbour, over its distance.
  const slope = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      let m = 0;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const x = i + dx;
        const y = j + dy;
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        m = Math.max(m, Math.abs(rel[k]! - rel[y * n + x]!) / cell);
      }
      slope[k] = m;
    }
  let wsum = 0;
  let msum = 0;
  for (let k = 0; k < n * n; k++) {
    if (water[k] === 1 || water[k] === 2) wsum++;
    else if (water[k] === 3) msum++;
  }

  const wood = new Float32Array(n * n);
  const arable = new Float32Array(n * n);
  const forestish = new Float32Array(rg.count);
  const farmish = new Float32Array(rg.count);
  for (let k = 0; k < rg.count; k++) {
    const bi = b.biome[k]!;
    const u = b.landuse[k]!;
    forestish[k] =
      u === USE_FOREST
        ? 1
        : bi === FOREST || bi === TAIGA || bi === JUNGLE
          ? 0.7
          : bi === SCRUB || bi === WETLAND
            ? 0.25
            : 0.08;
    farmish[k] =
      u === USE_FIELD || u === USE_MEADOW
        ? 1
        : bi === GRASSLAND || bi === SAVANNA
          ? 0.85
          : bi === FOREST
            ? 0.55
            : bi === ICE || bi === ALPINE || bi === TAIGA
              ? 0.12
              : 0.4;
  }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const p: P = [-half + (i + 0.5) * cell, -half + (j + 0.5) * cell];
      const q = regionXY(p);
      const clump =
        0.5 + 0.5 * fnoise(p[0] / (widthM * 0.12) + 9, p[1] / (widthM * 0.12), seed ^ 0xf0, 3);
      wood[k] = Math.max(0, Math.min(1, bil(forestish, q.fx, q.fy) * (0.35 + clump * 0.9)));
      arable[k] =
        water[k] === 3
          ? 0
          : Math.max(0, Math.min(1, bil(farmish, q.fx, q.fy) * (1 - slope[k]! * 3.5)));
    }

  return {
    wood,
    arable,
    frame,
    widthM,
    half,
    n,
    cell,
    rel,
    water,
    lake,
    slope,
    riverDist,
    coast,
    seaOffMap,
    river,
    roads,
    entries,
    biome: b.biome[hc]!,
    tempC: b.tempMean[hc]!,
    rainMm: b.precip[hc]!,
    waterShare: wsum / (n * n),
    marshShare: msum / (n * n),
  };
}

/**
 * Closed hollows: low ground (height 0 or less) that joins no sea. The river takes the ones it touches
 * (a backwater, water 2); the small ones (0.4% of the map or less) are raised to dry land; the rest are
 * marsh (water 3), at most 8% of the map in all, lowest first, and what does not fit is raised too.
 */
export function settleHollows(water: Uint8Array, rel: Float32Array, n: number): void {
  const seen = new Uint8Array(n * n);
  const hollows: { cells: number[]; mean: number }[] = [];
  const stack: number[] = [];
  for (let s0 = 0; s0 < n * n; s0++) {
    if (seen[s0] || water[s0] === 1 || rel[s0]! > 0) continue;
    const cells: number[] = [];
    let wet = false;
    let sum = 0;
    stack.push(s0);
    seen[s0] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      cells.push(k);
      sum += rel[k]!;
      if (water[k] === 2) wet = true;
      const i = k % n;
      const j = Math.floor(k / n);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const x = i + dx;
        const y = j + dy;
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        const q = y * n + x;
        if (seen[q] || water[q] === 1 || rel[q]! > 0) continue;
        seen[q] = 1;
        stack.push(q);
      }
    }
    if (wet) for (const k of cells) water[k] = 2;
    else if (cells.length <= 0.004 * n * n) for (const k of cells) rel[k] = Math.max(rel[k]!, 0.4);
    else hollows.push({ cells, mean: sum / cells.length });
  }
  hollows.sort((x, y) => x.mean - y.mean);
  let marsh = 0;
  for (const h of hollows) {
    if (marsh + h.cells.length <= 0.08 * n * n) {
      marsh += h.cells.length;
      for (const k of h.cells) water[k] = 3;
    } else for (const k of h.cells) rel[k] = Math.max(rel[k]!, 0.4);
  }
}

/** Water that is not the sea, a lake or the edge of the map, and is tiny, is a puddle: land again. */
function dropPuddles(water: Uint8Array, rel: Float32Array, n: number, share: number): void {
  const seen = new Uint8Array(n * n);
  const stack: number[] = [];
  for (let s = 0; s < n * n; s++) {
    if (!water[s] || seen[s]) continue;
    const comp: number[] = [];
    let edge = false;
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      comp.push(k);
      const i = k % n;
      const j = Math.floor(k / n);
      if (i === 0 || j === 0 || i === n - 1 || j === n - 1) edge = true;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const x = i + dx;
        const y = j + dy;
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        const q = y * n + x;
        if (water[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    if (!edge && comp.length < share * n * n) {
      for (const k of comp) {
        water[k] = 0;
        rel[k] = Math.max(rel[k]!, 0.4);
      }
    }
  }
}

/** The places where the roads cross the edge of the square map, coming in. */
export function entriesOf(roads: readonly SiteRoad[], half: number): SiteEntry[] {
  const inside = (p: P): boolean => Math.abs(p[0]) <= half && Math.abs(p[1]) <= half;
  const out: SiteEntry[] = [];
  for (const r of roads) {
    const pts = r.points;
    for (let s = 0; s + 1 < pts.length; s++) {
      const a = pts[s]!;
      const c = pts[s + 1]!;
      if (inside(a) === inside(c)) continue;
      const [o, i] = inside(a) ? [c, a] : [a, c];
      // Where the segment from the outside point to the inside one meets the square.
      let t = 1;
      for (const [axis, lim] of [
        [0, half],
        [0, -half],
        [1, half],
        [1, -half],
      ] as const) {
        const d = i[axis] - o[axis];
        if (Math.abs(d) < 1e-9) continue;
        const tt = (lim - o[axis]) / d;
        if (tt >= 0 && tt <= 1) {
          const q: P = [o[0] + (i[0] - o[0]) * tt, o[1] + (i[1] - o[1]) * tt];
          if (inside([q[0] * 0.9999, q[1] * 0.9999])) t = Math.min(t, tt);
        }
      }
      const at: P = [o[0] + (i[0] - o[0]) * t, o[1] + (i[1] - o[1]) * t];
      const dir = unit([i[0] - o[0], i[1] - o[1]]);
      // The road's own line inside, from the edge to where it ends or leaves again.
      const insidePts: P[] = [at];
      const ia = inside(a);
      let q = ia ? s : s + 1;
      const step = ia ? -1 : 1;
      while (q >= 0 && q < pts.length && inside(pts[q]!)) {
        insidePts.push(pts[q]!);
        q += step;
      }
      out.push({ roadId: r.id, cls: r.cls, at, dir, inside: insidePts });
    }
  }
  // Ways that come in side by side are one way in: the better road keeps the place.
  out.sort((x, y) => y.cls - x.cls);
  const kept: SiteEntry[] = [];
  for (const e of out) if (!kept.some((k) => dist(k.at, e.at) < half * 0.32)) kept.push(e);
  return kept.slice(0, 6);
}

/** Where a road line runs, for drawing the way in beyond the first street. */
export const roadLength = (r: SiteRoad): number => pathLength(r.points);
export { toSegment };
