/**
 * What the plates leave in the ground at the end of the history (or, in inferred mode, today):
 * the mountains and their age, trenches, spreading ridges, how restless each place is, and the
 * basins that sank beside the mountains and along the rifts. All of it is worked out from the
 * plate map, the crust and the classified boundaries; in forward mode the mountains the plates
 * built along the way (carried to where they are now) are added.
 *
 * Every raster is 0..1 except the age, which is in millions of years.
 */
import { type Grid } from "../../core/grid.ts";
import { evalStack, layer } from "../../core/noise.ts";
import { type Vec3, dot, clamp, smoothstep } from "../../core/util.ts";
import { areaQuantileWhere } from "../crust.ts";
import { type Edge } from "./classify.ts";
import { hash01 } from "./hotspots.ts";
import { type Splat, bell, distanceFrom, spreadMax } from "./spread.ts";

/** How much of a range is left standing at an age: young ranges are tall, old ones worn down. */
export const ageFactor = (ageMyr: number): number =>
  0.3 + 0.7 * Math.exp(-Math.max(0, ageMyr) / 150);

/** Ranges older than this are "ancient" (Myr). */
export const ANCIENT_MYR = 120;

export interface PresentInput {
  grid: Grid;
  seed: number;
  plate: Uint8Array;
  crust: Uint8Array;
  edges: readonly Edge[];
  spanMyr: number;
  /** Forward mode: the crust each present cell came from, and what the start's cells went through. */
  history?: { src: Int32Array; time: Float32Array; strength: Float32Array } | undefined;
}

export interface PresentFields {
  uplift: Float32Array;
  /** Million years since the mountain building that raised each place (0 where none). */
  orogenyAge: Float32Array;
  trench: Float32Array;
  ridge: Float32Array;
  activity: Float32Array;
  basin: Float32Array;
  /** 1 foreland, 2 rift, 3 interior (0 none). */
  basinKind: Uint8Array;
}

/**
 * How far (radians of arc) a range reaches from the boundary that raised it: about 500 km either
 * side of a collision, 380 km behind a subduction zone. Wider ranges would put most of a continent
 * above the snow line.
 */
const COLLISION_RAD = 0.08;
const ARC_RAD = 0.06;
const ISLAND_ARC_RAD = 0.04;
const HISTORY_RAD = 0.05;
/** The most land (share of its area) that ranges raised along the way may cover. */
const HISTORY_LAND_SHARE = 0.06;
/** At most this share of the land stands above this uplift (about 3,000 m once the heights are built). */
const HIGH_LAND_SHARE = 0.09;
const HIGH_UPLIFT = 0.5;

const sameCrust = (crust: Uint8Array) => (j: number, source: number) => crust[j] === crust[source];

export function presentFields(inp: PresentInput): PresentFields {
  const { grid, crust, edges, seed } = inp;
  const n = grid.count;
  const uplift = new Float32Array(n);
  const orogenyAge = new Float32Array(n);
  const trench = new Float32Array(n);
  const ridge = new Float32Array(n);
  const activity = new Float32Array(n);

  const collision: Splat[] = [];
  const arcs: Splat[] = [];
  const islandArcs: Splat[] = [];
  const trenches: Splat[] = [];
  const ridges: Splat[] = [];
  const active: Splat[] = [];
  const contRift: Splat[] = [];
  for (const e of edges) {
    const mag = Math.abs(e.closing);
    const age = 3 + 45 * hash01(e.mid, seed + 11);
    if (e.kind === "collision") {
      for (const c of [e.a, e.b])
        collision.push({ cell: c, value: clamp(mag / 5, 0.35, 1) * ageFactor(age), tag: age });
    } else if (e.kind === "subduction") {
      const downCell = e.pa === e.down ? e.a : e.b;
      const upCell = downCell === e.a ? e.b : e.a;
      if (crust[upCell])
        arcs.push({ cell: upCell, value: 0.8 * clamp(mag / 6, 0.4, 1) * ageFactor(age), tag: age });
      else
        islandArcs.push({
          cell: upCell,
          value: 0.6 * clamp(mag / 6, 0.4, 1) * ageFactor(age),
          tag: age,
        });
      trenches.push({ cell: downCell, value: clamp(mag / 6, 0.4, 1) });
    } else if (e.kind === "rift") {
      for (const c of [e.a, e.b]) {
        ridges.push({ cell: c, value: clamp(mag / 5, 0.4, 1) });
        if (crust[c]) contRift.push({ cell: c, value: clamp(mag / 4, 0.4, 1) });
      }
    }
    if (e.kind !== "rift") for (const c of [e.a, e.b]) active.push({ cell: c, value: 1 });
  }
  spreadMax(grid, uplift, collision, COLLISION_RAD, (j) => crust[j] === 1, orogenyAge);
  spreadMax(grid, uplift, arcs, ARC_RAD, sameCrust(crust), orogenyAge);
  spreadMax(grid, uplift, islandArcs, ISLAND_ARC_RAD, sameCrust(crust), orogenyAge);
  spreadMax(grid, trench, trenches, 0.07, (j) => crust[j] === 0);
  spreadMax(grid, ridge, ridges, 0.1, (j) => crust[j] === 0);
  spreadMax(grid, activity, active, 0.14);

  // What the plates built on the way here, carried to where it is now.
  if (inp.history) {
    const { src, time, strength } = inp.history;
    const hist: Splat[] = [];
    for (let i = 0; i < n; i++) {
      const s = src[i]!;
      if (s < 0 || strength[s]! <= 0) continue;
      const age = Math.max(1, inp.spanMyr - time[s]!);
      hist.push({ cell: i, value: clamp(strength[s]! * 0.5, 0.2, 1) * ageFactor(age), tag: age });
    }
    // Only the strongest few percent of the land keeps what the history raised, so ranges stay
    // ranges however much of a continent was caught up in the crush.
    const built = new Float32Array(n);
    const builtAge = new Float32Array(n);
    spreadMax(grid, built, hist, HISTORY_RAD, sameCrust(crust), builtAge);
    const cut = areaQuantileWhere(grid, built, crust, HISTORY_LAND_SHARE);
    for (let i = 0; i < n; i++) {
      if (built[i]! > 0 && built[i]! >= cut && built[i]! > uplift[i]!) {
        uplift[i] = built[i]!;
        orogenyAge[i] = builtAge[i]!;
      }
    }
  }

  // Old belts inside the continents: worn-down sutures from before the history began.
  const ridgeNoise = evalStack(
    [layer({ kind: "perlin", scale: 2.4, octaves: 4, warp: 0.6 })],
    seed + 4401,
    grid,
  );
  const belt = new Float32Array(n);
  for (let i = 0; i < n; i++) belt[i] = 1 - Math.abs(2 * ridgeNoise[i]! - 1);
  const cutB = areaQuantileWhere(grid, belt, crust, 0.1);
  const ageNoise = evalStack(
    [layer({ kind: "perlin", scale: 1.3, octaves: 2 })],
    seed + 4503,
    grid,
  );
  for (let i = 0; i < n; i++) {
    if (!crust[i] || belt[i]! < cutB) continue;
    const age = 250 + 350 * ageNoise[i]!;
    const v =
      0.55 * smoothstep(((belt[i]! - cutB) / Math.max(1e-6, 1 - cutB)) * 3) * ageFactor(age);
    if (v > uplift[i]!) {
      uplift[i] = v;
      orogenyAge[i] = age;
    }
  }
  // However the plates crushed the land, high ground stays a small share of it (about 5% on Earth):
  // if more than HIGH_LAND_SHARE of the land would stand above HIGH_UPLIFT, the ranges are lowered
  // together until that share is HIGH_LAND_SHARE.
  const top = areaQuantileWhere(grid, uplift, crust, HIGH_LAND_SHARE);
  if (top > HIGH_UPLIFT) {
    const k = HIGH_UPLIFT / top;
    for (let i = 0; i < n; i++) uplift[i] = uplift[i]! * k;
  }
  for (let i = 0; i < n; i++) if (uplift[i]! <= 0.005) orogenyAge[i] = 0;
  for (let i = 0; i < n; i++) orogenyAge[i] = Math.round(orogenyAge[i]!);

  // Basins: forelands beside the young ranges, rifts, and sags far inland.
  const basin = new Float32Array(n);
  const basinKind = new Uint8Array(n);
  const dRange = distanceFrom(
    grid,
    (i) => uplift[i]! >= 0.3 && orogenyAge[i]! < ANCIENT_MYR && crust[i] === 1,
    0.45,
  );
  const rifted = new Float32Array(n);
  spreadMax(grid, rifted, contRift, 0.12, (j) => crust[j] === 1);
  const dCoast = distanceFrom(grid, (i) => crust[i] === 0, 0.6);
  const sag = evalStack([layer({ kind: "perlin", scale: 1.7, octaves: 3 })], seed + 4607, grid);
  const sagCut = areaQuantileWhere(grid, sag, crust, 0.22);
  for (let i = 0; i < n; i++) {
    if (!crust[i] || uplift[i]! > 0.3) continue;
    let v = 0;
    let kind = 0;
    if (Number.isFinite(dRange[i]!)) {
      const w = 0.9 * Math.exp(-(((dRange[i]! - 0.17) / 0.08) ** 2));
      if (w > v) {
        v = w;
        kind = 1;
      }
    }
    if (rifted[i]! * 0.9 > v) {
      v = rifted[i]! * 0.9;
      kind = 2;
    }
    if (dCoast[i]! >= 0.1 && sag[i]! >= sagCut) {
      const w =
        0.75 *
        smoothstep(((sag[i]! - sagCut) / Math.max(1e-6, 1 - sagCut)) * 3) *
        smoothstep(dCoast[i]! / 0.25);
      if (w > v) {
        v = w;
        kind = 3;
      }
    }
    basin[i] = v;
    basinKind[i] = v > 0.05 ? kind : 0;
  }
  return { uplift, orogenyAge, trench, ridge, activity, basin, basinKind };
}

// ---- Records ------------------------------------------------------------------------------------------------

export interface Region {
  cells: number[];
  area: number;
  centre: Vec3;
  centreCell: number;
}

/** Connected groups (8 neighbours) of cells where `pick` is true, biggest first. */
export function regionsOf(
  grid: Grid,
  pick: (i: number) => boolean,
  weight: (i: number) => number,
): Region[] {
  const seen = new Uint8Array(grid.count);
  const out: Region[] = [];
  for (let s = 0; s < grid.count; s++) {
    if (seen[s] || !pick(s)) continue;
    const cells: number[] = [];
    const stack = [s];
    seen[s] = 1;
    let area = 0;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    while (stack.length) {
      const i = stack.pop()!;
      cells.push(i);
      area += grid.area[i]!;
      const w = Math.max(1e-6, weight(i)) * grid.area[i]!;
      sx += grid.x[i]! * w;
      sy += grid.y[i]! * w;
      sz += grid.z[i]! * w;
      for (let k = 0; k < 8; k++) {
        const j = grid.nbr8[i * 8 + k]!;
        if (j !== i && !seen[j] && pick(j)) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    const len = Math.hypot(sx, sy, sz) || 1;
    const centre: Vec3 = [sx / len, sy / len, sz / len];
    let best = cells[0]!;
    let bd = -2;
    for (const c of cells) {
      const d = grid.x[c]! * centre[0] + grid.y[c]! * centre[1] + grid.z[c]! * centre[2];
      if (d > bd || (d === bd && c < best)) {
        bd = d;
        best = c;
      }
    }
    out.push({
      cells,
      area,
      centre: [grid.x[best]!, grid.y[best]!, grid.z[best]!],
      centreCell: best,
    });
  }
  return out.sort((a, b) => b.area - a.area || a.centreCell - b.centreCell);
}

export { bell, dot };
