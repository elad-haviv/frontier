/**
 * Stage 2 of the site: the streets. The roads of the region come in at the edge of the map and
 * become the main streets, running to the middle by the cheapest way over the ground (round the sea
 * and the steep slopes, over a river where it is narrowest, which is where a bridge is). The rest
 * grows by the pattern of the town: lanes that branch from the streets and wind (organic), straight
 * blocks (grid), or spokes and rings round a citadel (fortified).
 */
import { MinHeap } from "../stages/civ/spatial.ts";
import {
  Spots,
  chaikin,
  dist,
  fnoise,
  perp,
  resample,
  roll,
  simplify,
  strSeed,
  toPath,
  unit,
} from "./geom.ts";
import { type SiteGround, cellCentre, cellOf, isLand } from "./ground.ts";
import type { PlaceIntake } from "./intake.ts";
import type { P, SitePattern } from "./schema.ts";
import type { Sizing } from "./sizing.ts";

export interface Street {
  pts: P[];
  cls: "main" | "street" | "lane";
  /** The entry it comes from, when it is a road coming in. */
  entry?: number;
  /** A name for the card, for a main street. */
  name?: string;
}
export interface Crossing {
  a: P;
  b: P;
  width: number;
}

export interface PlanCtx {
  seed: number;
  g: SiteGround;
  intake: PlaceIntake;
  sz: Sizing;
  pattern: SitePattern;
  hasWall: boolean;
  core: P;
  /** The radius of the wall's line before the shape of the town bends it. */
  rW: number;
  /** The way the town grows, by direction: 1 is round, more is longer. */
  f: (angle: number) => number;
  /** A distance from the middle that allows for the shape: equal along the wall's line. */
  dp: (p: P) => number;
  entries: { at: P; dir: P; cls: 1 | 2 | 3; synthetic: boolean; inside: P[] }[];
  mine: P | null;
  gridAngle: number;
  /** How many times each stage's dice were thrown again, as a number to mix into its rolls. */
  rolls: Record<string, number>;
}

export const widthOf = (cls: Street["cls"], k: number): number =>
  (cls === "main" ? 7 : cls === "street" ? 5 : 3.2) * (1 + 0.12 * (k - 1));

const NB: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];

export interface Router {
  (from: P, to: P, wiggle: number, salt?: number): P[];
}

/** The cheapest way over the ground between two points: A* on the ground's grid. */
export function makeRouter(ctx: PlanCtx): Router {
  const g = ctx.g;
  const n = g.n;
  const base = new Float64Array(n * n);
  const river = g.river ? 8 + g.river.width * 0.4 : 12;
  for (let i = 0; i < n * n; i++) {
    base[i] =
      g.water[i] === 1
        ? Infinity
        : 1 +
          Math.min(7, g.slope[i]! * 16) +
          (g.water[i] === 2 ? river : 0) +
          (g.water[i] === 3 ? 7 : 0);
  }
  const dist2 = new Float64Array(n * n);
  const prev = new Int32Array(n * n);
  const nearestLand = (c: number): number => {
    if (c >= 0 && base[c]! < Infinity) return c;
    const ci = c < 0 ? Math.floor(n / 2) : c % n;
    const cj = c < 0 ? Math.floor(n / 2) : Math.floor(c / n);
    for (let r = 1; r < n; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = ci + dx;
          const y = cj + dy;
          if (x < 0 || y < 0 || x >= n || y >= n) continue;
          if (base[y * n + x]! < Infinity) return y * n + x;
        }
    return -1;
  };
  return (from, to, wiggle, salt = 0) => {
    const clampCell = (p: P): number => {
      const i = Math.max(0, Math.min(n - 1, Math.floor(((p[0] + g.half) / g.widthM) * n)));
      const j = Math.max(0, Math.min(n - 1, Math.floor(((p[1] + g.half) / g.widthM) * n)));
      return j * n + i;
    };
    const s = nearestLand(clampCell(from));
    const t = nearestLand(clampCell(to));
    if (s < 0 || t < 0 || s === t) return [from, to];
    dist2.fill(Infinity);
    prev.fill(-1);
    const ti = t % n;
    const tj = Math.floor(t / n);
    const heap = new MinHeap(4096);
    dist2[s] = 0;
    heap.push(0, s);
    const wig = (i: number): number => {
      if (wiggle <= 0) return 0;
      const x = i % n;
      const y = Math.floor(i / n);
      return wiggle * (1 + fnoise(x / 5.5, y / 5.5, ctx.seed ^ (0x57 + salt * 13), 2));
    };
    let steps = 0;
    while (heap.size > 0 && steps++ < n * n * 8) {
      const key = heap.topKey;
      const i = heap.topId;
      heap.pop();
      if (i === t) break;
      const x = i % n;
      const y = Math.floor(i / n);
      // A stale entry: compare in one precision (the heap's keys are doubles, so are the costs).
      const here = dist2[i]! + Math.hypot(ti - x, tj - y);
      if (key > here + 1e-9) continue;
      for (const [dx, dy] of NB) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= n || yy >= n) continue;
        const q = yy * n + xx;
        if (base[q] === Infinity) continue;
        // A diagonal step may not cut a corner of water.
        if (
          dx !== 0 &&
          dy !== 0 &&
          (base[y * n + xx] === Infinity || base[yy * n + x] === Infinity)
        )
          continue;
        const len = dx !== 0 && dy !== 0 ? Math.SQRT2 : 1;
        const nd = dist2[i]! + len * (base[q]! + wig(q));
        if (nd < dist2[q]!) {
          dist2[q] = nd;
          prev[q] = i;
          heap.push(nd + Math.hypot(ti - xx, tj - yy), q);
        }
      }
    }
    if (prev[t] === -1) return [from, to];
    const cells: P[] = [];
    for (let c = t; c !== -1 && cells.length < n * n; c = prev[c]!) cells.push(cellCentre(g, c));
    cells.reverse();
    const line = [from, ...cells.slice(1, -1), to];
    return chaikin(simplify(line, g.cell * 0.55), 2);
  };
}

/** The runs of a line that lie on dry land, and the places it crosses a river. */
export function cutAtWater(
  g: SiteGround,
  pts: readonly P[],
  step: number,
): { runs: P[][]; crossings: Crossing[] } {
  const dense = resample(pts, step);
  const runs: P[][] = [];
  const crossings: Crossing[] = [];
  let run: P[] = [];
  let wet: P[] = [];
  for (const p of dense) {
    const c = cellOf(g, p);
    const w = c < 0 ? 1 : g.water[c]!;
    if (w === 1) {
      if (run.length > 1) runs.push(run);
      run = [];
      wet = [];
    } else if (w === 2) {
      wet.push(p);
      run.push(p);
    } else {
      if (wet.length > 0 && run.length > 0) {
        crossings.push({ a: wet[0]!, b: p, width: g.river?.width ?? 8 });
        wet = [];
      }
      run.push(p);
    }
  }
  if (run.length > 1) runs.push(run);
  return { runs, crossings };
}

/** The shore of the sea or a lake near the middle: land touching water, in order along the coast. */
export function shoreLine(ctx: PlanCtx, within: number): P[] {
  const g = ctx.g;
  if (!g.coast) return [];
  const n = g.n;
  const side = perp(g.coast.dir);
  const found: { p: P; t: number }[] = [];
  for (let j = 1; j < n - 1; j++)
    for (let i = 1; i < n - 1; i++) {
      const k = j * n + i;
      if (g.water[k] !== 0) continue;
      if (
        g.water[k + 1] !== 1 &&
        g.water[k - 1] !== 1 &&
        g.water[k + n] !== 1 &&
        g.water[k - n] !== 1
      )
        continue;
      const p = cellCentre(g, k);
      if (dist(p, ctx.core) > within) continue;
      found.push({ p, t: (p[0] - ctx.core[0]) * side[0] + (p[1] - ctx.core[1]) * side[1] });
    }
  found.sort((a, b) => a.t - b.t);
  // One point to every few metres across the coast: the one nearest the middle of the town.
  const bin = Math.max(g.cell * 1.5, 6);
  const out: P[] = [];
  let lastBin = NaN;
  let best: { p: P; d: number } | null = null;
  const flush = (): void => {
    if (best) out.push(best.p);
    best = null;
  };
  for (const f of found) {
    const b = Math.floor(f.t / bin);
    if (b !== lastBin) {
      flush();
      lastBin = b;
    }
    const d = dist(f.p, ctx.core);
    if (!best || d < best.d) best = { p: f.p, d };
  }
  flush();
  // Smooth the stairs.
  const sm = out.map((p, i) => {
    const a = out[Math.max(0, i - 2)]!;
    const b = out[Math.min(out.length - 1, i + 2)]!;
    return [(a[0] + p[0] * 2 + b[0]) / 4, (a[1] + p[1] * 2 + b[1]) / 4] as P;
  });
  return sm;
}

/** Streets for the whole site, by the pattern. */
export function makeStreets(ctx: PlanCtx): {
  streets: Street[];
  crossings: Crossing[];
  cost: Router;
} {
  const route = makeRouter(ctx);
  const g = ctx.g;
  const streets: Street[] = [];
  const crossings: Crossing[] = [];
  const spots = new Spots(24);
  const rural = ctx.sz.classId === "hamlet" || ctx.sz.classId === "village";
  const gap = (rural ? 46 : ctx.pattern === "grid" ? 38 : 29) * Math.sqrt(ctx.sz.k);
  const addLine = (pts: P[], cls: Street["cls"], extra: Partial<Street> = {}): Street | null => {
    // Split at water; a river crossing stays in one piece with its bridge.
    const { runs, crossings: cx } = cutAtWater(g, pts, 5);
    crossings.push(...cx);
    let first: Street | null = null;
    for (const run of runs) {
      if (run.length < 2 || dist(run[0]!, run[run.length - 1]!) < 6) continue;
      const s: Street = { pts: simplify(run, 0.6), cls, ...extra };
      streets.push(s);
      for (const q of resample(run, 6)) spots.add(q[0], q[1], 0.5, streets.length - 1);
      first ??= s;
    }
    return first;
  };

  const R = ctx.sz.rPeak;
  const { core } = ctx;
  const entryDirs = ctx.entries;

  // 1. The ways in.
  if (ctx.pattern === "grid") {
    const u: P = [Math.cos(ctx.gridAngle), Math.sin(ctx.gridAngle)];
    const v: P = perp(u);
    const reach = g.half * 0.985;
    for (const axis of [u, v]) {
      const a: P = [core[0] - axis[0] * reach, core[1] - axis[1] * reach];
      const b: P = [core[0] + axis[0] * reach, core[1] + axis[1] * reach];
      const line: P[] = [];
      for (let t = -1; t <= 1.0001; t += 0.02)
        line.push([a[0] + (b[0] - a[0]) * ((t + 1) / 2), a[1] + (b[1] - a[1]) * ((t + 1) / 2)]);
      addLine(line, "main");
    }
    entryDirs.forEach((e, idx) => {
      // The road joins whichever axis it is nearer to.
      const proj = (axis: P): P => {
        const t = (e.at[0] - core[0]) * axis[0] + (e.at[1] - core[1]) * axis[1];
        return [core[0] + axis[0] * t, core[1] + axis[1] * t];
      };
      const pa = proj(u);
      const pb = proj(v);
      const target = dist(e.at, pa) < dist(e.at, pb) ? pa : pb;
      if (dist(e.at, target) > 10) addLine(route(e.at, target, 0.05, idx), "main", { entry: idx });
      else addLine([e.at, target], "main", { entry: idx });
    });
  } else {
    entryDirs.forEach((e, idx) => {
      const wiggle = ctx.pattern === "fortified" ? 0.12 : 0.9;
      const line = route(e.at, core, wiggle, idx);
      addLine(line, "main", { entry: idx });
    });
  }

  // 2. A road to the mine, and a street along the river and the shore.
  if (ctx.mine) addLine(route(core, ctx.mine, 0.5, 91), "street", { name: "Mine road" });
  if (g.coast && ctx.sz.classId !== "hamlet") {
    const shore = shoreLine(ctx, R * 1.15);
    if (shore.length >= 4) {
      const inland: P[] = shore.map((p) => [
        p[0] - g.coast!.dir[0] * 9,
        p[1] - g.coast!.dir[1] * 9,
      ]);
      addLine(inland, "street", { name: "Quay street" });
    }
  }
  if (g.river && ctx.sz.classId !== "hamlet") {
    // The street on the town's side of the river, a little back from the bank.
    const side =
      Math.sign(
        (core[0] - g.river.points[0]![0]) * perp(g.river.flow)[0] +
          (core[1] - g.river.points[0]![1]) * perp(g.river.flow)[1],
      ) || 1;
    const nrm = perp(g.river.flow);
    const off = g.river.width / 2 + 9;
    const bank: P[] = g.river.points
      .filter((p) => ctx.dp(p) < (1.1 * R) / Math.max(0.5, 1))
      .map((p) => [p[0] + nrm[0] * off * side, p[1] + nrm[1] * off * side]);
    if (bank.length >= 4) addLine(bank, "lane", { name: "River street" });
  }

  // 3. The pattern.
  const limit = R * 1.22;
  if (ctx.pattern === "grid") {
    const s = gap;
    const u: P = [Math.cos(ctx.gridAngle), Math.sin(ctx.gridAngle)];
    const v: P = perp(u);
    const m = Math.ceil(limit / s) + 1;
    for (const [axis, across] of [
      [u, v],
      [v, u],
    ] as const) {
      for (let i = -m; i <= m; i++) {
        if (i === 0) continue;
        const run: P[] = [];
        const flush = (): void => {
          if (run.length >= 3) {
            const line = [run[0]!, run[run.length - 1]!];
            addLine(line.length === 2 ? resample(line, 8) : line, "street");
          }
          run.length = 0;
        };
        for (let t = -limit; t <= limit; t += 6) {
          const p: P = [
            core[0] + axis[0] * t + across[0] * i * s,
            core[1] + axis[1] * t + across[1] * i * s,
          ];
          const c = cellOf(g, p);
          const ok = c >= 0 && g.water[c] === 0 && g.slope[c]! < 0.22 && ctx.dp(p) <= 1.17 * R;
          if (ok) run.push(p);
          else flush();
        }
        flush();
      }
    }
  } else if (ctx.pattern === "fortified") {
    // Spokes to the wall between the roads, and rings.
    const angles = entryDirs.map((e) => Math.atan2(e.at[1] - core[1], e.at[0] - core[0]));
    const want = Math.max(0, 6 - entryDirs.length);
    for (let k = 0; k < want; k++) {
      let best = 0;
      let bestGap = -1;
      for (let a = 0; a < 24; a++) {
        const ang = (a / 24) * Math.PI * 2 + roll(ctx.seed, 77, k) * 0.2;
        const gapA = Math.min(
          ...angles.map((x) => Math.abs(Math.atan2(Math.sin(ang - x), Math.cos(ang - x)))),
          3,
        );
        if (gapA > bestGap) {
          bestGap = gapA;
          best = ang;
        }
      }
      angles.push(best);
      const reach = ctx.rW * ctx.f(best) * 0.97;
      addLine(
        route(
          core,
          [core[0] + Math.cos(best) * reach, core[1] + Math.sin(best) * reach],
          0.1,
          40 + k,
        ),
        "street",
      );
    }
    const rings = ctx.sz.classId === "town" ? [0.62] : [0.3, 0.62, 0.93];
    rings.forEach((rf, ri) => {
      let run: P[] = [];
      const flush = (): void => {
        if (run.length >= 3) addLine(chaikin(run, 1), "street");
        run = [];
      };
      for (let a = 0; a <= 72; a++) {
        const ang = (a / 72) * Math.PI * 2;
        const rr = ctx.rW * rf * ctx.f(ang) - (ri === rings.length - 1 && rf > 0.9 ? 4 : 0);
        const p: P = [core[0] + Math.cos(ang) * rr, core[1] + Math.sin(ang) * rr];
        const c = cellOf(g, p);
        if (c >= 0 && g.water[c] === 0 && g.slope[c]! < 0.25) run.push(p);
        else flush();
      }
      flush();
    });
  }

  // 4. Lanes that branch off and wind, until the built-up part has all the frontage it needs.
  const maxLen = Math.max(50, Math.min(230, gap * 4.2));
  const baseCount = streets.length;
  const growFrom = (from: number, to: number, depth: number): void => {
    const seeds: { p: P; t: P; si: number; r: number }[] = [];
    for (let si = from; si < to; si++) {
      const s = streets[si]!;
      if (s.cls === "lane" && depth === 0) continue;
      const step = gap * (depth === 0 ? 1.0 : 1.15);
      for (const p of resample(s.pts, step * (0.9 + 0.2 * roll(ctx.seed, si, 31)))) {
        if (ctx.dp(p) > limit) continue;
        seeds.push({ p, t: nearestTangent(s.pts, p), si, r: ctx.dp(p) });
      }
    }
    seeds.sort((a, b) => a.r - b.r);
    let count = 0;
    for (const sd of seeds) {
      for (const side of [1, -1]) {
        if (
          roll(ctx.seed, Math.round(sd.p[0] * 3), Math.round(sd.p[1] * 3) + side * 7919) <
          (ctx.pattern === "fortified" ? 0.2 : 0.07)
        )
          continue;
        const lane = growLane(
          ctx,
          spots,
          sd.p,
          perp(sd.t),
          side,
          gap,
          maxLen,
          limit,
          sd.si,
          depth,
          count++,
        );
        if (lane) {
          const { runs, crossings: cx } = cutAtWater(g, lane, 5);
          crossings.push(...cx);
          for (const run of runs) {
            if (run.length < 3) continue;
            streets.push({ pts: simplify(run, 0.5), cls: "lane" });
            for (const q of resample(run, 6)) spots.add(q[0], q[1], 0.5, streets.length - 1);
          }
        }
      }
    }
  };
  if (ctx.pattern !== "grid") {
    growFrom(0, baseCount, 0);
    const afterFirst = streets.length;
    growFrom(baseCount, afterFirst, 1);
    if (ctx.sz.classId !== "hamlet" && ctx.sz.classId !== "village")
      growFrom(afterFirst, streets.length, 2);
  }
  return { streets, crossings, cost: route };
}

function nearestTangent(pts: readonly P[], p: P): P {
  let best = Infinity;
  let t: P = [1, 0];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-9) continue;
    const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
    const d = Math.hypot(p[0] - (a[0] + dx * u), p[1] - (a[1] + dy * u));
    if (d < best) {
      best = d;
      t = unit([dx, dy]);
    }
  }
  return t;
}

/** One lane: starts beside a street and winds on until it meets another street, the water, the edge or its length. */
function growLane(
  ctx: PlanCtx,
  spots: Spots,
  from: P,
  normal: P,
  side: number,
  gap: number,
  maxLen: number,
  limit: number,
  parent: number,
  depth: number,
  salt: number,
): P[] | null {
  const g = ctx.g;
  const step = Math.max(5, gap * 0.28);
  let dir = unit([normal[0] * side, normal[1] * side]);
  const turn = (roll(ctx.seed, parent * 7 + depth, salt) - 0.5) * 0.35;
  const c0 = Math.cos(turn);
  const s0 = Math.sin(turn);
  dir = [dir[0] * c0 - dir[1] * s0, dir[0] * s0 + dir[1] * c0];
  const insideStart = ctx.dp(from) < ctx.rW;
  let pos: P = [from[0] + dir[0] * 2, from[1] + dir[1] * 2];
  const pts: P[] = [from];
  // The start must have room: no other street close by the first step.
  const probe: P = [from[0] + dir[0] * gap * 0.55, from[1] + dir[1] * gap * 0.55];
  if (spots.near(probe[0], probe[1], gap * 0.45, parent)) return null;
  let wander = 0;
  for (let i = 0; i < maxLen / step; i++) {
    wander = wander * 0.7 + fnoise(pos[0] / 90, pos[1] / 90, ctx.seed ^ 0xa11e, 2) * 0.1;
    const ang = Math.atan2(dir[1], dir[0]) + wander * (ctx.pattern === "fortified" ? 0.3 : 1);
    dir = [Math.cos(ang), Math.sin(ang)];
    pos = [pos[0] + dir[0] * step, pos[1] + dir[1] * step];
    const c = cellOf(g, pos);
    if (c < 0 || g.water[c] === 1 || g.water[c] === 3 || g.slope[c]! > 0.3) break;
    if (ctx.dp(pos) > limit) break;
    if (ctx.hasWall) {
      const d = ctx.dp(pos);
      if (insideStart ? d > ctx.rW - 10 : d < ctx.rW + 12) break;
    }
    // Close to another street (not the one it came from, early on): join it and stop.
    const hit = spots.near(pos[0], pos[1], gap * 0.42, parent);
    if (hit) {
      if (i < 2) return null;
      pts.push([hit.x, hit.y]);
      return pts.length >= 3 ? pts : null;
    }
    pts.push(pos);
  }
  return pts.length >= 4 &&
    Math.hypot(pts[pts.length - 1]![0] - from[0], pts[pts.length - 1]![1] - from[1]) >= 18
    ? pts
    : null;
}

/** The point of a line nearest another, for "where does this street meet that wall". */
export const nearestOn = (pts: readonly P[], p: P): number => toPath(p, pts);

/** A compass word for where a point lies from the middle: "North", "South-east". */
export function compassWord(from: P, p: P): string {
  const a = Math.atan2(p[1] - from[1], p[0] - from[0]);
  const names = [
    "East",
    "North-east",
    "North",
    "North-west",
    "West",
    "South-west",
    "South",
    "South-east",
  ];
  const k = ((Math.round((a / (Math.PI * 2)) * 8) % 8) + 8) % 8;
  return names[k]!;
}

export { isLand, strSeed };
