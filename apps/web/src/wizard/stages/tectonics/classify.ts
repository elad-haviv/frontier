/**
 * Plate boundaries: where two plates meet, what they do to each other, and the lines that show it.
 *
 * Every pair of neighbouring cells that belong to different plates is one short stretch of
 * boundary. From the two plates' velocities at that spot the relative motion is split into the part
 * across the boundary and the part along it: apart is a rift, together is a collision (two
 * continents) or a subduction zone (an ocean plate dives), and along is a transform. The
 * definitions are the usual ones and every number here is in cm a year.
 */
import { type Grid, type Raster } from "../../core/grid.ts";
import { type Feature, type PathFeature } from "../../core/worldState.ts";
import { featureId } from "../../core/edits.ts";
import { type Vec3, dot, normalise } from "../../core/util.ts";
import { type Motion, velocityAt } from "./motion.ts";

/** The boundary kinds in the `plates.boundary` raster (0 is none). */
export const BOUNDARY = { none: 0, subduction: 1, collision: 2, rift: 3, transform: 4 } as const;
export type BoundaryKind = Exclude<keyof typeof BOUNDARY, "none">;
export const BOUNDARY_NAMES: Record<BoundaryKind, string> = {
  subduction: "Ocean plate dives under",
  collision: "Plates crush together",
  rift: "Plates pull apart",
  transform: "Plates slide past each other",
};
export const BOUNDARY_KINDS: readonly BoundaryKind[] = [
  "subduction",
  "collision",
  "rift",
  "transform",
];
export const boundaryKindOf = (code: number): BoundaryKind | null =>
  BOUNDARY_KINDS.find((k) => BOUNDARY[k] === code) ?? null;

/**
 * A stretch takes the kind most of the stretches within this distance (km, either side) have, so a
 * run of another kind shorter than twice this (about 600 km) is absorbed by the longer runs round it.
 */
const SETTLE_KM = 300;

/** Below this relative speed (cm a year) two plates are not really moving against each other. */
const STILL_CMYR = 0.35;
/** The share of the relative motion that has to be across the boundary to call it a rift or convergence. */
const ACROSS = 0.5;

export interface Edge {
  /** The two cells, in the plates `pa` and `pb`. */
  a: number;
  b: number;
  pa: number;
  pb: number;
  /** The middle of the stretch, a unit vector. */
  mid: Vec3;
  kind: BoundaryKind;
  /** Cm a year across the boundary: positive when the plates are coming together. */
  closing: number;
  /** Cm a year along it. */
  sliding: number;
  /** The plate that dives, for a subduction zone (else -1). */
  down: number;
}

export interface Dynamics {
  motions: readonly Motion[];
  /** Which of two ocean plates dives: the higher one. */
  rank: readonly number[];
  radiusKm: number;
}

/** The edges between plates of a partition, each classified. */
export function classifyEdges(
  grid: Grid,
  plate: Uint8Array,
  crust: Uint8Array,
  dyn: Dynamics,
): Edge[] {
  const out: Edge[] = [];
  const k = dyn.radiusKm * 0.1;
  const seen = new Set<number>();
  for (let i = 0; i < grid.count; i++) {
    const pa = plate[i]!;
    for (let q = 0; q < 4; q++) {
      const j = grid.nbr4[i * 4 + q]!;
      if (j === i) continue;
      const pb = plate[j]!;
      if (pa === pb) continue;
      const key = i < j ? i * grid.count + j : j * grid.count + i;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(edgeBetween(grid, i, j, pa, pb, crust, dyn, k));
    }
  }
  return settle(grid, out, crust, dyn);
}

/**
 * A boundary does not change its nature every cell: each stretch takes the kind most of the
 * stretches within a few cells of it (between the same two plates) have, so a line is not
 * chopped into dashes of rift and slide where the numbers are close to a threshold.
 */
function settle(grid: Grid, edges: Edge[], crust: Uint8Array, dyn: Dynamics): Edge[] {
  const groups = new Map<number, Edge[]>();
  for (const e of edges) {
    const key = Math.min(e.pa, e.pb) * 64 + Math.max(e.pa, e.pb);
    const list = groups.get(key);
    if (list) list.push(e);
    else groups.set(key, [e]);
  }
  const reach = Math.cos(Math.max(grid.cellWidth * 3.2, SETTLE_KM / dyn.radiusKm));
  for (const list of groups.values()) {
    if (list.length < 3) continue;
    const next = list.map((e) => {
      const votes: Record<string, number> = {};
      for (const o of list) {
        if (dot(e.mid, o.mid) < reach) continue;
        votes[o.kind] = (votes[o.kind] ?? 0) + 1;
      }
      let best = e.kind;
      let bestN = votes[e.kind] ?? 0;
      for (const k of BOUNDARY_KINDS) {
        if ((votes[k] ?? 0) > bestN) {
          best = k;
          bestN = votes[k]!;
        }
      }
      return best;
    });
    list.forEach((e, i) => (e.kind = next[i]!));
  }
  for (const e of edges) {
    e.down = -1;
    if (e.kind === "subduction") {
      const ca = crust[e.a]! === 1;
      const cb = crust[e.b]! === 1;
      e.down = ca !== cb ? (ca ? e.pb : e.pa) : dyn.rank[e.pa]! > dyn.rank[e.pb]! ? e.pa : e.pb;
    }
  }
  return edges;
}

function edgeBetween(
  grid: Grid,
  i: number,
  j: number,
  pa: number,
  pb: number,
  crust: Uint8Array,
  dyn: Dynamics,
  k: number,
): Edge {
  const xi: Vec3 = [grid.x[i]!, grid.y[i]!, grid.z[i]!];
  const xj: Vec3 = [grid.x[j]!, grid.y[j]!, grid.z[j]!];
  const mid = normalise([xi[0] + xj[0], xi[1] + xj[1], xi[2] + xj[2]]);
  const d: Vec3 = [xj[0] - xi[0], xj[1] - xi[1], xj[2] - xi[2]];
  const along = dot(d, mid);
  const n = normalise([d[0] - mid[0] * along, d[1] - mid[1] * along, d[2] - mid[2] * along]);
  const va = velocityAt(mid, dyn.motions[pa]!);
  const vb = velocityAt(mid, dyn.motions[pb]!);
  const rel: Vec3 = [vb[0] - va[0], vb[1] - va[1], vb[2] - va[2]];
  // Positive: b moves further along the normal than a does, so the two draw apart.
  const apart = dot(rel, n) * k;
  const total = Math.hypot(rel[0], rel[1], rel[2]) * k;
  const closing = -apart;
  const sliding = Math.sqrt(Math.max(0, total * total - apart * apart));
  let kind: BoundaryKind;
  let down = -1;
  if (total < STILL_CMYR || Math.abs(apart) < ACROSS * total) kind = "transform";
  else if (apart > 0) kind = "rift";
  else {
    const ca = crust[i]! === 1;
    const cb = crust[j]! === 1;
    if (ca && cb) kind = "collision";
    else {
      kind = "subduction";
      if (ca !== cb) down = ca ? pb : pa;
      else down = dyn.rank[pa]! > dyn.rank[pb]! ? pa : pb;
    }
  }
  return { a: i, b: j, pa, pb, mid, kind, closing, sliding, down };
}

/** A raster of the strongest boundary at each cell (a `BOUNDARY` code), 0 away from any. */
export function boundaryRaster(grid: Grid, edges: readonly Edge[]): Uint8Array {
  const out = new Uint8Array(grid.count);
  const strength = new Float64Array(grid.count);
  for (const e of edges) {
    const s = Math.abs(e.closing) + 0.01 * e.sliding + (e.kind === "transform" ? 0 : 1);
    for (const c of [e.a, e.b]) {
      if (s > strength[c]!) {
        strength[c] = s;
        out[c] = BOUNDARY[e.kind];
      }
    }
  }
  return out;
}

// ---- Lines ---------------------------------------------------------------------------------------------

/**
 * Turns scattered points that lie along lines into ordered polylines: points closer than `link`
 * are neighbours, the longest chain of each cluster is taken, and what is left over is chained
 * again. Deterministic: ties go to the lower index.
 */
export function chainPoints(points: readonly Vec3[], link: number, minPoints = 3): Vec3[][] {
  const cos = Math.cos(link);
  const alive = new Uint8Array(points.length).fill(1);
  const out: Vec3[][] = [];
  const near = (a: number, b: number) => dot(points[a]!, points[b]!) >= cos;
  for (;;) {
    // The cluster of the lowest remaining point, found by a breadth-first walk.
    const start = alive.indexOf(1);
    if (start < 0) break;
    const order: number[] = [];
    const mark = new Map<number, number>([[start, -1]]);
    const queue = [start];
    for (let h = 0; h < queue.length; h++) {
      const c = queue[h]!;
      order.push(c);
      for (let o = 0; o < points.length; o++) {
        if (alive[o] && !mark.has(o) && near(c, o)) {
          mark.set(o, c);
          queue.push(o);
        }
      }
    }
    // Two sweeps for the far ends of the cluster, then the chain between them.
    const far = (from: number): { last: number; parent: Map<number, number> } => {
      const parent = new Map<number, number>([[from, -1]]);
      const q = [from];
      for (let h = 0; h < q.length; h++) {
        const c = q[h]!;
        for (const o of order) {
          if (!parent.has(o) && near(c, o)) {
            parent.set(o, c);
            q.push(o);
          }
        }
      }
      return { last: q[q.length - 1]!, parent };
    };
    const first = far(start).last;
    const second = far(first);
    const chain: number[] = [];
    for (let c = second.last; c !== -1; c = second.parent.get(c)!) chain.push(c);
    for (const c of order) alive[c] = 0;
    // Points of the cluster that the chain passed by are chained again, so branches are not lost.
    const used = new Set(chain);
    for (const c of order) if (!used.has(c)) alive[c] = 1;
    // A point next to the chain is part of its width, not a branch of its own.
    for (const c of order) if (alive[c] && chain.some((u) => near(u, c))) alive[c] = 0;
    if (chain.length >= minPoints) out.push(smooth(chain.map((c) => points[c]!)));
  }
  return out;
}

const chainLength = (line: readonly Vec3[]): number => {
  let sum = 0;
  for (let i = 1; i < line.length; i++)
    sum += Math.acos(Math.max(-1, Math.min(1, dot(line[i - 1]!, line[i]!))));
  return sum;
};

/** The angle from `p` to the great circle through `a` and `b` (to the nearer end beyond the segment). */
function offLine(p: Vec3, a: Vec3, b: Vec3): number {
  const n: Vec3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = Math.hypot(n[0], n[1], n[2]);
  const ang = (u: Vec3, v: Vec3) => Math.acos(Math.max(-1, Math.min(1, dot(u, v))));
  if (len < 1e-9) return ang(p, a);
  const across = Math.abs(Math.asin(Math.max(-1, Math.min(1, dot(p, n) / len))));
  // Past either end of the segment the distance is to that end.
  const ab = ang(a, b);
  return ang(p, a) > ab || ang(p, b) > ab ? Math.min(ang(p, a), ang(p, b)) : across;
}

/** Douglas-Peucker: drops the points of a line that lie within `tol` radians of the line through the kept ones. */
export function simplify(line: readonly Vec3[], tol: number): Vec3[] {
  if (line.length < 3) return [...line];
  const keep = new Uint8Array(line.length);
  keep[0] = 1;
  keep[line.length - 1] = 1;
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop()!;
    let worst = -1;
    let at = -1;
    for (let i = lo + 1; i < hi; i++) {
      const d = offLine(line[i]!, line[lo]!, line[hi]!);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at >= 0 && worst > tol) {
      keep[at] = 1;
      stack.push([lo, at], [at, hi]);
    }
  }
  return line.filter((_, i) => keep[i] === 1);
}

/** A light smoothing of a polyline's inside points (the ends stay put). */
function smooth(line: Vec3[]): Vec3[] {
  if (line.length < 4) return line;
  return line.map((p, i) => {
    if (i === 0 || i === line.length - 1) return p;
    const a = line[i - 1]!;
    const b = line[i + 1]!;
    return normalise([a[0] + 2 * p[0] + b[0], a[1] + 2 * p[1] + b[1], a[2] + 2 * p[2] + b[2]]);
  });
}

export interface BoundaryLine {
  kind: BoundaryKind;
  plates: [number, number];
  points: Vec3[];
  /** Mean closing speed along the line, cm a year (negative when it opens). */
  closing: number;
  sliding: number;
  down: number;
}

/** The classified boundary lines of a partition: one per kind, plate pair and connected stretch. */
export function boundaryLines(grid: Grid, edges: readonly Edge[]): BoundaryLine[] {
  const groups = new Map<string, Edge[]>();
  for (const e of edges) {
    const key = `${e.kind}|${Math.min(e.pa, e.pb)}|${Math.max(e.pa, e.pb)}`;
    const list = groups.get(key);
    if (list) list.push(e);
    else groups.set(key, [e]);
  }
  const lines: BoundaryLine[] = [];
  for (const key of [...groups.keys()].sort()) {
    const list = groups.get(key)!;
    const first = list[0]!;
    const chains = chainPoints(
      list.map((e) => e.mid),
      grid.cellWidth * 1.7,
      4,
    )
      .filter((c) => chainLength(c) >= grid.cellWidth * 3.5)
      .map((c) => simplify(c, grid.cellWidth * 0.6));
    const closing = list.reduce((s, e) => s + e.closing, 0) / list.length;
    const sliding = list.reduce((s, e) => s + e.sliding, 0) / list.length;
    for (const points of chains) {
      lines.push({
        kind: first.kind,
        plates: [Math.min(first.pa, first.pb), Math.max(first.pa, first.pb)],
        points,
        closing,
        sliding,
        down: first.down,
      });
    }
  }
  return lines;
}

/** The lines as features of the plates stage (a kind of path with its numbers). */
export function boundaryFeatures(
  lines: readonly BoundaryLine[],
  seed: number,
  radiusKm: number,
  extra: Record<string, unknown> = {},
): PathFeature[] {
  return lines.map((l): PathFeature => {
    const mid = l.points[Math.floor(l.points.length / 2)]!;
    let length = 0;
    for (let i = 1; i < l.points.length; i++) {
      const a = l.points[i - 1]!;
      const b = l.points[i]!;
      length += Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * radiusKm;
    }
    return {
      id: featureId(seed, `boundary-${l.kind}`, mid),
      kind: "boundary",
      stage: "plates",
      geom: "path",
      points: l.points,
      props: {
        type: l.kind,
        plates: l.plates,
        closingCmYr: Math.round(l.closing * 10) / 10,
        slidingCmYr: Math.round(l.sliding * 10) / 10,
        lengthKm: Math.round(length),
        ...(l.down >= 0 ? { downgoing: l.down } : {}),
        ...extra,
      },
    };
  });
}

/** Whether a feature is a plate boundary line. */
export const isBoundary = (f: Feature): f is PathFeature =>
  f.kind === "boundary" && f.geom === "path";
export type { Raster };
