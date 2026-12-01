/**
 * Stages 3 to 6 of the site and the whole plan: districts and land use, walls and gates, the
 * landmarks, and the buildings. The plan is made once for the town at its largest; every object
 * carries a rank (when in the town's growth it comes) so the time stage can show any year.
 */
import { hashText } from "../core/util.ts";
import {
  Spots,
  chaikin,
  clipHalf,
  dist,
  fnoise,
  perp,
  pointInPoly,
  resample,
  roll,
  segCross,
  simplify,
  strSeed,
  toPath,
  toSegment,
  unit,
} from "./geom.ts";
import { type SiteGround, cellCentre, cellOf, relAt } from "./ground.ts";
import type { PlaceIntake } from "./intake.ts";
import { BUILDING_KIND, DISTRICT_KIND, type DistrictKind, buildingKind } from "./kinds.ts";
import type { P, SiteEdit, SiteInput, SiteMakingStage, SiteObject, SitePattern } from "./schema.ts";
import type { Sizing } from "./sizing.ts";
import {
  type Crossing,
  type PlanCtx,
  type Street,
  compassWord,
  makeStreets,
  shoreLine,
  widthOf,
} from "./streets.ts";

export interface PlanArgs {
  seed: number;
  site: SiteInput;
  ground: SiteGround;
  intake: PlaceIntake;
  sz: Sizing;
  pattern: SitePattern;
  hasWall: boolean;
}

export interface SitePlan {
  ctx: PlanCtx;
  /** What each stage made, with the author's edits and locks applied. */
  stages: Record<SiteMakingStage, SiteObject[]>;
  /** The wall's line (the outer one), or null. */
  wallRing: P[] | null;
  gates: P[];
  /** How many buildings the plots held room for, and how many the town needed. */
  room: { wanted: number; made: number };
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const angDiff = (a: number, b: number): number =>
  Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

// ---- The shape of the town --------------------------------------------------------------------------------

function edgePoint(ang: number, half: number): P {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const t = (half * 0.975) / Math.max(Math.abs(c), Math.abs(s), 1e-6);
  return [c * t, s * t];
}

export function makeCtx(a: PlanArgs): PlanCtx {
  const { ground: g, intake, sz, pattern } = a;
  const seed = a.seed ^ strSeed(a.site.id) ^ Math.imul(a.site.rolls["streets"] ?? 0, 7919);
  const rolls: Record<string, number> = {};
  for (const k of Object.keys(a.site.rolls)) rolls[k] = (a.site.rolls[k] ?? 0) * 1013;
  const H = g.half;
  const entries: PlanCtx["entries"] = g.entries.map((e) => ({
    at: e.at,
    dir: e.dir,
    cls: e.cls,
    synthetic: false,
    inside: e.inside,
  }));
  const landAt = (p: P): boolean => {
    const c = cellOf(g, p);
    return c >= 0 && g.water[c] === 0;
  };
  if (entries.length === 0) {
    // No road comes in (a hamlet, or the region's road ends at the place): a track from the neighbours.
    const want = sz.classId === "hamlet" ? 1 : 2;
    const base = roll(seed, 5) * Math.PI * 2;
    const coastAng = g.coast ? Math.atan2(g.coast.dir[1], g.coast.dir[0]) : null;
    for (let k = 0; k < 24 && entries.length < want; k++) {
      const ang = base + (k * Math.PI * 2 * 0.382 * 3) / 3 + k * 0.7;
      if (coastAng !== null && angDiff(ang, coastAng) < 1.1) continue;
      if (entries.some((e) => angDiff(Math.atan2(e.at[1], e.at[0]), ang) < 1.6)) continue;
      const at = edgePoint(ang, H);
      if (!landAt(at)) continue;
      entries.push({ at, dir: unit([-at[0], -at[1]]), cls: 1, synthetic: true, inside: [at] });
    }
  }
  // The middle: the place itself, a little inland of the water, off the river's bank, on level ground.
  let core: P = [0, 0];
  if (g.coast) {
    const d = g.coast.dir;
    for (let t = 0; t < H; t += g.cell) {
      if (!landAt([d[0] * t, d[1] * t])) {
        const back = Math.max(0, t - (45 + sz.rPeak * 0.12));
        core = [d[0] * back, d[1] * back];
        break;
      }
    }
  }
  const okCore = (p: P): boolean => {
    const c = cellOf(g, p);
    if (c < 0 || g.water[c] !== 0 || g.slope[c]! > 0.22) return false;
    return !g.river || g.riverDist[c]! > g.river.width / 2 + 16;
  };
  if (!okCore(core)) {
    search: for (let r = g.cell; r < H * 0.6; r += g.cell)
      for (let k = 0; k < 16; k++) {
        const ang = (k / 16) * Math.PI * 2 + roll(seed, 8, k) * 0.2;
        const p: P = [core[0] + Math.cos(ang) * r, core[1] + Math.sin(ang) * r];
        if (okCore(p)) {
          core = p;
          break search;
        }
      }
  }
  const amp = pattern === "fortified" ? 0.3 : 1;
  const coastAng = g.coast ? Math.atan2(g.coast.dir[1], g.coast.dir[0]) : null;
  const f = (ang: number): number => {
    let v = 0.16 * fnoise(Math.cos(ang) * 1.4 + 3, Math.sin(ang) * 1.4 + 7, seed, 2);
    for (const e of entries) {
      const d = angDiff(ang, Math.atan2(e.at[1] - core[1], e.at[0] - core[0]));
      v += 0.13 * (e.cls / 3) * Math.exp(-(d * d) / 0.32);
    }
    if (coastAng !== null) {
      const d = angDiff(ang, coastAng);
      v -= 0.26 * Math.exp(-(d * d) / 0.98);
    }
    return clamp(1 + amp * v, 0.7, 1.45);
  };
  const dp = (p: P): number =>
    Math.hypot(p[0] - core[0], p[1] - core[1]) / f(Math.atan2(p[1] - core[1], p[0] - core[0]));

  // A mine when there is something to dig near: a deposit, or metal, coal or stone to trade.
  let mine: P | null = null;
  const digs = intake.deposit !== null || intake.goods.some((x) => x === "metal" || x === "coal");
  if (digs && sz.classId !== "hamlet") {
    let ang = roll(seed, 12) * Math.PI * 2;
    let bestS = -1;
    for (let k = 0; k < 36; k++) {
      const aa = (k / 36) * Math.PI * 2;
      const p: P = [core[0] + Math.cos(aa) * H * 0.62, core[1] + Math.sin(aa) * H * 0.62];
      if (!landAt(p)) continue;
      const c = cellOf(g, p);
      const s = g.slope[c]! + 0.02 * (1 + roll(seed, 13, k));
      // The hillier ground, away from the roads in and the water.
      const away = Math.min(
        ...entries.map((e) => angDiff(aa, Math.atan2(e.at[1] - core[1], e.at[0] - core[0]))),
        3,
      );
      const sc = s + 0.05 * away;
      if (sc > bestS) {
        bestS = sc;
        ang = aa;
      }
    }
    for (let r = H * 0.7; r > H * 0.3; r -= g.cell * 2) {
      const p: P = [core[0] + Math.cos(ang) * r, core[1] + Math.sin(ang) * r];
      const c = cellOf(g, p);
      if (c >= 0 && g.water[c] === 0 && g.slope[c]! < 0.4) {
        mine = p;
        break;
      }
    }
  }
  let gridAngle = roll(seed, 15) * Math.PI;
  if (g.river) gridAngle = Math.atan2(g.river.flow[1], g.river.flow[0]);
  else if (entries[0]) gridAngle = Math.atan2(entries[0].dir[1], entries[0].dir[0]);
  // The wall runs where the town is about half its largest.
  const rW = sz.rPeak * Math.sqrt(0.55);
  return {
    seed,
    g,
    intake,
    sz,
    pattern,
    hasWall: a.hasWall,
    core,
    rW,
    f,
    dp,
    entries,
    mine,
    gridAngle,
    rolls,
  };
}

// ---- Ids ------------------------------------------------------------------------------------------------------

class Ids {
  private used = new Set<string>();
  constructor(private readonly key: string) {}
  of(kind: string, p: P, salt: string | number = ""): string {
    const base = `${kind}-${hashText(`${this.key}|${kind}|${Math.round(p[0] / 3)}|${Math.round(p[1] / 3)}|${salt}`).slice(0, 8)}`;
    let id = base;
    for (let k = 2; this.used.has(id); k++) id = `${base}-${k}`;
    this.used.add(id);
    return id;
  }
}

// ---- Walls and gates ---------------------------------------------------------------------------------------

function wallOf(
  ctx: PlanCtx,
  streets: readonly Street[],
  ids: Ids,
): { objs: SiteObject[]; ring: P[]; gates: P[] } {
  const g = ctx.g;
  const ring0: P[] = [];
  const H = g.half - 6;
  for (let a = 0; a < 96; a++) {
    const ang = (a / 96) * Math.PI * 2;
    let r = ctx.rW * ctx.f(ang);
    let p: P = [ctx.core[0] + Math.cos(ang) * r, ctx.core[1] + Math.sin(ang) * r];
    // Water: the wall stops at the shore, and a stretch of river is a wall on the bank.
    while (
      r > 10 &&
      ((c) => c < 0 || g.water[c] !== 0 || Math.abs(p[0]) > H || Math.abs(p[1]) > H)(cellOf(g, p))
    ) {
      r -= 4;
      p = [ctx.core[0] + Math.cos(ang) * r, ctx.core[1] + Math.sin(ang) * r];
    }
    ring0.push(p);
  }
  const ring = simplify(chaikin(ring0, 1, true), 0.7);
  const closed = [...ring, ring[0]!];
  const objs: SiteObject[] = [];
  const thick = 2.4 + 0.5 * ctx.sz.k;
  objs.push({
    id: ids.of("wall", ring[0]!, "outer"),
    kind: "wall",
    geom: "path",
    stage: "walls",
    points: closed,
    rank: 0,
    props: { name: "The town wall", closed: true, thickness: thick, ring: "outer" },
  });
  // Gates where the ways in cross: every road the region brings to the place, in every pattern. The
  // street that carries it, or failing that the road's own line, or at last the line from the edge to the middle.
  const gates: P[] = [];
  const names = new Set<string>();
  const crossRing = (pts: readonly P[]): { p: P; t: P } | null => {
    for (let i = 0; i + 1 < pts.length; i++) {
      for (let j = 0; j + 1 < closed.length; j++) {
        const x = segCross(pts[i]!, pts[i + 1]!, closed[j]!, closed[j + 1]!);
        if (x) {
          const a = pts[i]!;
          const b = pts[i + 1]!;
          return {
            p: [a[0] + (b[0] - a[0]) * x.t, a[1] + (b[1] - a[1]) * x.t],
            t: unit([b[0] - a[0], b[1] - a[1]]),
          };
        }
      }
    }
    return null;
  };
  const gateAt = (hit: { p: P; t: P }, entry: number): void => {
    if (gates.some((q) => dist(q, hit.p) < 12)) return;
    let nm = `${compassWord(ctx.core, hit.p)} Gate`;
    for (let k = 2; names.has(nm); k++) nm = `${compassWord(ctx.core, hit.p)} Gate ${k}`;
    names.add(nm);
    gates.push(hit.p);
    objs.push({
      id: ids.of("gate", hit.p),
      kind: "gate",
      geom: "point",
      stage: "walls",
      at: hit.p,
      angle: Math.atan2(hit.t[1], hit.t[0]),
      rank: 0,
      props: { name: nm, entry },
    });
  };
  for (const s of streets) {
    if (s.entry === undefined) continue;
    const hit = crossRing(s.pts);
    if (hit) gateAt(hit, s.entry);
  }
  ctx.entries.forEach((e, k) => {
    if (objs.some((o) => o.kind === "gate" && o.props["entry"] === k)) return;
    const hit = crossRing([...e.inside, ctx.core]) ?? crossRing([e.at, ctx.core]);
    if (hit) gateAt(hit, k);
  });
  // Towers: at the gates and along the wall.
  const towerAt = (p: P, why: string): void => {
    objs.push({
      id: ids.of("tower", p, why),
      kind: "tower",
      geom: "point",
      stage: "walls",
      at: p,
      rank: 0,
      props: { name: "Wall tower" },
    });
  };
  for (const gp of gates) {
    const near = toSegmentNearest(closed, gp);
    const t = unit(perp(near.t));
    const half = 8 + ctx.sz.k * 2;
    towerAt([gp[0] + t[0] * half, gp[1] + t[1] * half], "ga");
    towerAt([gp[0] - t[0] * half, gp[1] - t[1] * half], "gb");
  }
  const spacing = 55 + 10 * ctx.sz.k;
  for (const p of resample(closed, spacing).slice(0, -1)) {
    if (gates.some((q) => dist(q, p) < 22)) continue;
    towerAt(p, "w");
  }
  // Fortified: an inner wall round the citadel.
  if (ctx.pattern === "fortified") {
    const ri = Math.max(34, ctx.rW * 0.2);
    const inner: P[] = [];
    for (let a = 0; a <= 40; a++) {
      const ang = (a / 40) * Math.PI * 2;
      const rr = ri * (0.93 + 0.07 * Math.cos(ang * 4));
      inner.push([ctx.core[0] + Math.cos(ang) * rr, ctx.core[1] + Math.sin(ang) * rr]);
    }
    objs.push({
      id: ids.of("wall", ctx.core, "inner"),
      kind: "wall",
      geom: "path",
      stage: "walls",
      points: inner,
      rank: 0,
      props: { name: "The citadel wall", closed: true, thickness: thick * 1.2, ring: "inner" },
    });
    for (let a = 0; a < 6; a++) {
      const ang = (a / 6) * Math.PI * 2 + 0.3;
      towerAt([ctx.core[0] + Math.cos(ang) * ri, ctx.core[1] + Math.sin(ang) * ri], `i${a}`);
    }
  }
  return { objs, ring, gates };
}

function toSegmentNearest(pts: readonly P[], p: P): { t: P } {
  let best = Infinity;
  let t: P = [1, 0];
  for (let i = 0; i + 1 < pts.length; i++) {
    const d = toSegment(p, pts[i]!, pts[i + 1]!).d;
    if (d < best) {
      best = d;
      t = unit([pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1]]);
    }
  }
  return { t };
}

// ---- Districts ---------------------------------------------------------------------------------------------------

interface Seed {
  at: P;
  kind: DistrictKind;
  name: string;
}

const HERE = (n: number, i: number): number => (i + 0.5) / n;

function hull(points: readonly P[]): P[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: P, a: P, b: P): number =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: P[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0)
      lower.pop();
    lower.push(p);
  }
  const upper: P[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0)
      upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

function districtsOf(ctx: PlanCtx, ids: Ids, edits: readonly SiteEdit[]): SiteObject[] {
  const { g, sz, intake } = ctx;
  if (sz.pop < 1500) return [];
  const R = sz.rPeak;
  const total = sz.classId === "town" ? 4 : sz.classId === "city" ? 6 : 8;
  const seeds: Seed[] = [];
  const landNear = (p: P): P => {
    const c = cellOf(g, p);
    if (c >= 0 && g.water[c] === 0) return p;
    for (let r = g.cell; r < R; r += g.cell)
      for (let k = 0; k < 12; k++) {
        const q: P = [
          p[0] + Math.cos((k / 12) * Math.PI * 2) * r,
          p[1] + Math.sin((k / 12) * Math.PI * 2) * r,
        ];
        const cc = cellOf(g, q);
        if (cc >= 0 && g.water[cc] === 0) return q;
      }
    return ctx.core;
  };
  const polar = (r: number, ang: number): P =>
    landNear([ctx.core[0] + Math.cos(ang) * r, ctx.core[1] + Math.sin(ang) * r]);
  const fort = ctx.pattern === "fortified";
  const roam = roll(ctx.seed, 21 + (ctx.rolls["districts"] ?? 0)) * Math.PI * 2;
  if (fort) seeds.push({ at: ctx.core, kind: "military", name: "The citadel" });
  seeds.push({
    at: fort
      ? polar(
          R * 0.28,
          Math.atan2(
            (ctx.entries[0]?.at[1] ?? 1) - ctx.core[1],
            (ctx.entries[0]?.at[0] ?? 1) - ctx.core[0],
          ),
        )
      : ctx.core,
    kind: "market",
    name: "Market quarter",
  });
  const shore = g.coast ? shoreLine(ctx, R * 1.2) : [];
  if (shore.length > 0) {
    const mid = shore[Math.floor(shore.length / 2)]!;
    seeds.push({
      at: landNear([mid[0] - g.coast!.dir[0] * 25, mid[1] - g.coast!.dir[1] * 25]),
      kind: "harbour",
      name: "The harbour",
    });
  }
  if (ctx.mine)
    seeds.push({
      at: polar(R * 0.5, Math.atan2(ctx.mine[1] - ctx.core[1], ctx.mine[0] - ctx.core[0])),
      kind: "craft",
      name: "Miners' quarter",
    });
  else if (g.river) {
    const nearest = g.river.points.reduce(
      (b, p) => (dist(p, ctx.core) < dist(b, ctx.core) ? p : b),
      g.river.points[0]!,
    );
    seeds.push({
      at: landNear([ctx.core[0] * 0.4 + nearest[0] * 0.6, ctx.core[1] * 0.4 + nearest[1] * 0.6]),
      kind: "craft",
      name: "Millers' quarter",
    });
  } else seeds.push({ at: polar(R * 0.42, roam + 2), kind: "craft", name: "Craftsmen's quarter" });
  seeds.push({ at: polar(R * 0.3, roam), kind: "temple", name: "Temple quarter" });
  // The high ground for the rich, the low for the poor.
  let hi: P = polar(R * 0.5, roam + 1);
  let hv = -Infinity;
  let lo: P = polar(R * 0.8, roam + 4);
  let lv = Infinity;
  for (let k = 0; k < 24; k++) {
    const ang = (k / 24) * Math.PI * 2;
    for (const rf of [0.35, 0.55, 0.8]) {
      const p = polar(R * rf, ang);
      const h = relAt(g, p) - 0.01 * dist(p, ctx.core);
      const near = seeds.some((s) => dist(s.at, p) < R * 0.26);
      if (!near && h > hv && rf <= 0.55) {
        hv = h;
        hi = p;
      }
      if (!near && rf >= 0.55 && relAt(g, p) + 0.02 * dist(p, ctx.core) < lv) {
        lv = relAt(g, p) + 0.02 * dist(p, ctx.core);
        lo = p;
      }
    }
  }
  seeds.push({ at: hi, kind: "rich", name: "High Town" });
  if (seeds.length < total) seeds.push({ at: lo, kind: "poor", name: "Low Town" });
  const wards = ["North", "East", "South", "West", "Old", "New"];
  for (let k = 0; seeds.length < total && k < 10; k++) {
    const p = polar(R * (0.55 + 0.1 * (k % 2)), roam + 0.7 + k * 1.9);
    if (seeds.some((s) => dist(s.at, p) < R * 0.24)) continue;
    seeds.push({ at: p, kind: "residential", name: `${wards[k % wards.length]!} Ward` });
  }
  // Outside the wall: the suburbs along the roads.
  if (ctx.hasWall) {
    ctx.entries.slice(0, 2).forEach((e, k) => {
      const ang = Math.atan2(e.at[1] - ctx.core[1], e.at[0] - ctx.core[0]);
      const p = polar(R * 1.0 * ctx.f(ang), ang);
      if (!seeds.some((s) => dist(s.at, p) < R * 0.2))
        seeds.push({ at: p, kind: "suburb", name: `${compassWord(ctx.core, p)} suburb` });
      void k;
    });
  }
  // The area they share: the shape of the town, a little roomy, inside the map.
  const area: P[] = [];
  for (let a = 0; a < 48; a++) {
    const ang = (a / 48) * Math.PI * 2;
    const r = R * 1.16 * ctx.f(ang);
    area.push([
      clamp(ctx.core[0] + Math.cos(ang) * r, -g.half * 0.98, g.half * 0.98),
      clamp(ctx.core[1] + Math.sin(ang) * r, -g.half * 0.98, g.half * 0.98),
    ]);
  }
  const bound = hull(area);
  const out: SiteObject[] = [];
  // How far each cell of land is from the water, for putting a name where it reads on dry ground.
  const landDist = new Float32Array(g.n * g.n);
  for (let k = 0; k < g.n * g.n; k++) landDist[k] = g.water[k] === 0 ? 1e9 : 0;
  for (let pass = 0; pass < 2; pass++) {
    const rev = pass === 1;
    for (let jj = 0; jj < g.n; jj++)
      for (let ii = 0; ii < g.n; ii++) {
        const j = rev ? g.n - 1 - jj : jj;
        const i = rev ? g.n - 1 - ii : ii;
        const k = j * g.n + i;
        let m = landDist[k]!;
        const sg = rev ? 1 : -1;
        const xi = i + sg;
        const yj = j + sg;
        if (xi >= 0 && xi < g.n) m = Math.min(m, landDist[j * g.n + xi]! + 1);
        if (yj >= 0 && yj < g.n) m = Math.min(m, landDist[yj * g.n + i]! + 1);
        if (xi >= 0 && xi < g.n && yj >= 0 && yj < g.n)
          m = Math.min(m, landDist[yj * g.n + xi]! + 1.41);
        const xo = i - sg;
        if (xo >= 0 && xo < g.n && yj >= 0 && yj < g.n)
          m = Math.min(m, landDist[yj * g.n + xo]! + 1.41);
        landDist[k] = m;
      }
  }
  const poleOf = (ring: readonly P[], fallback: P): P => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const q of ring) {
      x0 = Math.min(x0, q[0]);
      y0 = Math.min(y0, q[1]);
      x1 = Math.max(x1, q[0]);
      y1 = Math.max(y1, q[1]);
    }
    let best = fallback;
    let bv = -Infinity;
    const lim = R * 1.1;
    for (let a = 0; a < 24; a++)
      for (let c = 0; c < 24; c++) {
        const q: P = [x0 + ((a + 0.5) / 24) * (x1 - x0), y0 + ((c + 0.5) / 24) * (y1 - y0)];
        if (!pointInPoly(q, ring) || ctx.dp(q) > lim) continue;
        const cc = cellOf(g, q);
        if (cc < 0 || g.water[cc] !== 0) continue;
        const v = Math.min(toPath(q, [...ring, ring[0]!]), landDist[cc]! * g.cell, lim - ctx.dp(q));
        if (v > bv) {
          bv = v;
          best = q;
        }
      }
    return best;
  };
  seeds.forEach((s, i) => {
    let cell: P[] = bound;
    for (let j = 0; j < seeds.length && cell.length >= 3; j++) {
      if (j === i) continue;
      const o = seeds[j]!;
      const nx = o.at[0] - s.at[0];
      const ny = o.at[1] - s.at[1];
      const c = (nx * (o.at[0] + s.at[0]) + ny * (o.at[1] + s.at[1])) / 2;
      cell = clipHalf(cell, [nx, ny], c);
    }
    if (cell.length < 3) return;
    const edit = edits.find(
      (e) => e.op === "district" && e.objectId === ids.of("district", s.at, s.kind),
    );
    const kind = edit && edit.op === "district" ? edit.kind : s.kind;
    const rank = i === 0 ? 0 : clamp(Math.pow(ctx.dp(s.at) / R, 2) * 0.9, 0.01, 0.95);
    out.push({
      id: ids.of("district", s.at, s.kind),
      kind: "district",
      geom: "polygon",
      stage: "districts",
      points: cell,
      at: s.at,
      rank,
      props: { district: kind, name: s.name, made: s.kind, label: poleOf(cell, s.at) },
    });
  });
  void intake;
  void HERE;
  return out;
}

// ---- Land use ------------------------------------------------------------------------------------------------------

/** Whether two rotated rectangles (centre, long-axis angle, half length, half width) overlap. */
export function rectsOverlap(
  a: { c: P; ang: number; hl: number; hw: number },
  b: { c: P; ang: number; hl: number; hw: number },
): boolean {
  const axes: P[] = [
    [Math.cos(a.ang), Math.sin(a.ang)],
    [-Math.sin(a.ang), Math.cos(a.ang)],
    [Math.cos(b.ang), Math.sin(b.ang)],
    [-Math.sin(b.ang), Math.cos(b.ang)],
  ];
  const rad = (r: typeof a, ax: P): number =>
    r.hl * Math.abs(Math.cos(r.ang) * ax[0] + Math.sin(r.ang) * ax[1]) +
    r.hw * Math.abs(-Math.sin(r.ang) * ax[0] + Math.cos(r.ang) * ax[1]);
  for (const ax of axes) {
    const d = Math.abs((a.c[0] - b.c[0]) * ax[0] + (a.c[1] - b.c[1]) * ax[1]);
    if (d > rad(a, ax) + rad(b, ax)) return false;
  }
  return true;
}

function landUseOf(ctx: PlanCtx, ways: Spots, ids: Ids, streets: readonly Street[]): SiteObject[] {
  const { g, sz } = ctx;
  const out: SiteObject[] = [];
  const R = sz.rPeak;
  // Fields are strips: long narrow plots laid side by side along a road, their long side at right
  // angles to it, sharing their edges. They start beyond the town's edge and run out to 2.5 times its
  // largest radius, and never cross a road, the water or marshy ground.
  const sw = clamp(Math.sqrt(sz.areaPer) * 0.9, 20, 40);
  const farm = Math.min(sz.pop * 3400, Math.PI * (g.half * 0.95) ** 2 * 0.5);
  const maxParcels = Math.min(520, Math.round(farm / (sw * 150)));
  const rf = Math.max(R * 1.05, 1);
  const placed: { c: P; ang: number; hl: number; hw: number }[] = [];
  const roads = streets
    .filter((s) => s.cls !== "lane")
    .sort((x, y) => (y.cls === "main" ? 1 : 0) - (x.cls === "main" ? 1 : 0));
  const cand: { c: P; ang: number; len: number; near: number; p0: P; i: number }[] = [];
  let seq = 0;
  for (const r of roads) {
    const pts = resample(r.pts, sw);
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k]!;
      const q = pts[Math.min(pts.length - 1, k + 1)]!;
      const o = pts[Math.max(0, k - 1)]!;
      const t = unit([q[0] - o[0], q[1] - o[1]]);
      const d = ctx.dp(p);
      if (d < R * 0.15 || d > R * 2.5 + 60) continue;
      for (const side of [-1, 1] as const) {
        const nrm: P = [-t[1] * side, t[0] * side];
        const len = clamp(100 + 150 * roll(ctx.seed, seq, 7), 100, 250);
        cand.push({
          c: [0, 0],
          ang: Math.atan2(nrm[1], nrm[0]),
          len,
          near: d,
          p0: [
            p[0] + nrm[0] * (widthOf(r.cls, sz.k) / 2 + 3),
            p[1] + nrm[1] * (widthOf(r.cls, sz.k) / 2 + 3),
          ],
          i: seq,
        });
        seq++;
      }
    }
  }
  cand.sort((a, c) => a.near - c.near || a.i - c.i);
  let n = 0;
  for (const c of cand) {
    if (n >= maxParcels) break;
    const dir: P = [Math.cos(c.ang), Math.sin(c.ang)];
    // How far it can run before a road, the water, wet or steep ground, or the edge of the map.
    let usable = 0;
    let wetNear = false;
    for (let s = 0; s <= c.len; s += 5) {
      const q: P = [c.p0[0] + dir[0] * s, c.p0[1] + dir[1] * s];
      const cc = cellOf(g, q);
      if (
        cc < 0 ||
        g.water[cc] !== 0 ||
        g.slope[cc]! > 0.14 ||
        g.arable[cc]! < 0.25 ||
        (s >= 14 && ways.hit(q[0], q[1], 3)) ||
        Math.abs(q[0]) > g.half - 4 ||
        Math.abs(q[1]) > g.half - 4
      )
        break;
      if (g.slope[cc]! > 0.08 || (g.river && g.riverDist[cc]! < 60)) wetNear = true;
      usable = s;
    }
    if (usable < 60) continue;
    const len = Math.min(c.len, usable);
    const mid: P = [c.p0[0] + (dir[0] * len) / 2, c.p0[1] + (dir[1] * len) / 2];
    const rect = { c: mid, ang: c.ang, hl: len / 2, hw: sw / 2 - 0.2 };
    if (
      placed.some(
        (o2) =>
          Math.hypot(o2.c[0] - mid[0], o2.c[1] - mid[1]) < o2.hl + len / 2 + sw &&
          rectsOverlap(rect, o2),
      )
    )
      continue;
    placed.push(rect);
    const ang = c.ang;
    const crop = wetNear ? "meadow" : "grain";
    const dN = Math.max(0, c.near - 25);
    out.push({
      id: ids.of("field", mid),
      kind: "field",
      geom: "point",
      stage: "districts",
      at: mid,
      size: [len, sw - 0.4],
      angle: ang,
      rank: clamp(0.01 + 0.45 * (c.near / (rf * 2.2)), 0.01, 0.6),
      props: {
        crop,
        strip: true,
        coverRank: dN < rf ? clamp(Math.pow(dN / R, 2) * 0.92, 0.02, 1) : 2,
      },
    });
    n++;
  }
  const fieldSpots = new Spots(40);
  for (const f of out)
    if (f.at && f.size)
      for (let s = -f.size[0] / 2; s <= f.size[0] / 2; s += 20)
        fieldSpots.add(
          f.at[0] + Math.cos(f.angle ?? 0) * s,
          f.at[1] + Math.sin(f.angle ?? 0) * s,
          f.size[1] * 0.6,
        );
  // Trees: where the ground is wooded, in clumps, cleared as the town grows over them.
  const rt = clamp(g.widthM * 0.007, 3.5, 11);
  let want = 0;
  for (let k = 0; k < g.n * g.n; k++)
    if (g.water[k] === 0) want += g.wood[k]! * g.cell * g.cell * 0.5;
  const per = Math.PI * rt * rt;
  const scale = Math.min(1, 1500 / Math.max(1, want / per));
  let t = 0;
  for (let k = 0; k < g.n * g.n; k++) {
    if (g.water[k] !== 0 || g.wood[k]! < 0.12) continue;
    const exp = ((g.wood[k]! * g.cell * g.cell * 0.5) / per) * scale;
    const cnt = Math.floor(exp + roll(ctx.seed, k, 41));
    const c0 = cellCentre(g, k);
    for (let q = 0; q < cnt; q++) {
      const p: P = [
        c0[0] + (roll(ctx.seed, k, 50 + q) - 0.5) * g.cell,
        c0[1] + (roll(ctx.seed, k, 90 + q) - 0.5) * g.cell,
      ];
      if (ways.hit(p[0], p[1], rt * 0.8)) continue;
      const d = ctx.dp(p);
      if (fieldSpots.hit(p[0], p[1], rt * 0.6)) continue;
      out.push({
        id: ids.of("tree", p, t),
        kind: "tree",
        geom: "point",
        stage: "districts",
        at: p,
        size: [rt * (0.8 + 0.5 * roll(ctx.seed, k, 120 + q)), rt],
        rank: 0,
        props: { coverRank: d < R * 1.05 ? clamp(Math.pow(d / R, 2) * 0.95, 0.02, 1) : 2 },
      });
      t++;
    }
  }
  return out;
}

// ---- Buildings ---------------------------------------------------------------------------------------------------------

const MIX: Record<string, [string, number][]> = {
  market: [
    ["townhouse", 0.36],
    ["house", 0.2],
    ["workshop", 0.1],
    ["inn", 0.05],
    ["warehouse", 0.05],
    ["manor", 0.03],
    ["smithy", 0.03],
    ["cottage", 0.1],
    ["granary", 0.02],
    ["stable", 0.06],
  ],
  residential: [
    ["house", 0.42],
    ["cottage", 0.3],
    ["townhouse", 0.1],
    ["workshop", 0.05],
    ["barn", 0.05],
    ["granary", 0.02],
    ["stable", 0.06],
  ],
  craft: [
    ["workshop", 0.38],
    ["smithy", 0.12],
    ["house", 0.17],
    ["cottage", 0.12],
    ["warehouse", 0.08],
    ["granary", 0.05],
    ["stable", 0.08],
  ],
  harbour: [
    ["warehouse", 0.26],
    ["townhouse", 0.16],
    ["house", 0.16],
    ["workshop", 0.12],
    ["inn", 0.1],
    ["cottage", 0.1],
    ["granary", 0.06],
    ["stable", 0.04],
  ],
  temple: [
    ["house", 0.34],
    ["townhouse", 0.2],
    ["cottage", 0.2],
    ["manor", 0.1],
    ["workshop", 0.06],
    ["inn", 0.05],
    ["granary", 0.05],
  ],
  rich: [
    ["manor", 0.3],
    ["townhouse", 0.34],
    ["house", 0.24],
    ["stable", 0.06],
    ["granary", 0.03],
    ["inn", 0.03],
  ],
  poor: [
    ["cottage", 0.62],
    ["house", 0.24],
    ["workshop", 0.06],
    ["barn", 0.04],
    ["stable", 0.04],
  ],
  military: [
    ["barracks", 0.2],
    ["stable", 0.16],
    ["workshop", 0.12],
    ["smithy", 0.12],
    ["house", 0.2],
    ["granary", 0.1],
    ["cottage", 0.1],
  ],
  suburb: [
    ["cottage", 0.34],
    ["house", 0.3],
    ["barn", 0.12],
    ["workshop", 0.08],
    ["stable", 0.06],
    ["granary", 0.05],
    ["inn", 0.03],
    ["smithy", 0.02],
  ],
  village: [
    ["cottage", 0.42],
    ["house", 0.32],
    ["barn", 0.12],
    ["granary", 0.04],
    ["stable", 0.05],
    ["workshop", 0.03],
    ["smithy", 0.02],
  ],
};
const POOR_TECH = new Set(["townhouse", "manor", "warehouse", "barracks"]);

function pickKind(mix: [string, number][], r: number, lowTech: boolean): string {
  const items = lowTech ? mix.filter(([k]) => !POOR_TECH.has(k)) : mix;
  const sum = items.reduce((s, [, w]) => s + w, 0);
  let t = r * sum;
  for (const [k, w] of items) {
    t -= w;
    if (t <= 0) return k;
  }
  return items[0]![0];
}

interface Cand {
  p: P;
  heading: number;
  side: 1 | -1;
  d: number;
  street: number;
  halfW: number;
}

export interface Built {
  buildings: SiteObject[];
  landmarks: SiteObject[];
  wanted: number;
}

/** Whether a footprint of this size at this spot is clear: dry, level, off the water's edge, off the streets and the others. */
function clearFor(
  ctx: PlanCtx,
  blocks: Spots,
  ways: Spots,
  at: P,
  w: number,
  d: number,
  wall: P[] | null,
  allowWet = false,
): boolean {
  const g = ctx.g;
  const c = cellOf(g, at);
  if (c < 0 || g.water[c] !== 0 || g.slope[c]! > (ctx.pattern === "grid" ? 0.2 : 0.3)) return false;
  const edge = g.half - 4;
  if (Math.abs(at[0]) > edge || Math.abs(at[1]) > edge) return false;
  if (!allowWet && g.river && g.riverDist[c]! < g.river.width / 2 + 7 + Math.min(w, d) * 0.4)
    return false;
  const r = Math.hypot(w, d) * 0.5 * 0.8;
  if (blocks.hit(at[0], at[1], r)) return false;
  if (ways.hit(at[0], at[1], Math.min(w, d) * 0.42)) return false;
  if (wall && toPath(at, wall) < 7 + Math.min(w, d) * 0.5) return false;
  return true;
}

export function buildingsOf(
  ctx: PlanCtx,
  streets: readonly Street[],
  districts: readonly SiteObject[],
  ways: Spots,
  landmarks: SiteObject[],
  wall: P[] | null,
  ids: Ids,
  innerWall: P[] | null,
): Built {
  const { g, sz, intake } = ctx;
  const blocks = new Spots(20);
  for (const l of landmarks) {
    if (l.geom === "point" && l.at && l.size)
      blocks.add(l.at[0], l.at[1], Math.hypot(l.size[0], l.size[1]) * 0.5 * 0.9);
    else if (l.kind === "square" && l.at) blocks.add(l.at[0], l.at[1], (l.size?.[0] ?? 20) * 0.5);
  }
  const lowTech = intake.tech < 0.24;
  const scale = Math.sqrt(sz.k);
  // Raw spots along the frontage of every street.
  const cands: Cand[] = [];
  streets.forEach((s, si) => {
    const half = widthOf(s.cls, sz.k) / 2;
    const step = 7 * scale;
    const pts = resample(s.pts, step);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      const q = pts[Math.min(pts.length - 1, i + 1)]!;
      const o = pts[Math.max(0, i - 1)]!;
      const heading = Math.atan2(q[1] - o[1], q[0] - o[0]);
      for (const side of [1, -1] as const)
        cands.push({
          p,
          heading,
          side,
          d: ctx.dp(p) * (1 + 0.06 * (roll(ctx.seed, si * 311 + i, side) - 0.5)),
          street: si,
          halfW: half,
        });
    }
  });
  cands.sort((a, b) => a.d - b.d);
  // Which district a point is in: the nearest seed.
  const dseeds = districts.filter((d) => d.at);
  const districtAt = (p: P): string => {
    if (dseeds.length === 0) return "village";
    let best = dseeds[0]!;
    let bd = Infinity;
    for (const d of dseeds) {
      const dd = dist(d.at!, p);
      if (dd < bd) {
        bd = dd;
        best = d;
      }
    }
    if (ctx.hasWall && ctx.dp(p) > ctx.rW + 10 && best.props["district"] !== "harbour")
      return "suburb";
    return String(best.props["district"]);
  };
  const out: SiteObject[] = [];
  const wanted = sz.n;
  // What the place must have: a smith, inns, granaries, scaled to its people.
  const need: string[] = [];
  if (sz.pop >= 80) need.push("smithy");
  for (let k = 0; k < Math.floor(sz.pop / 1100) + (sz.pop >= 250 ? 1 : 0); k++) need.push("inn");
  for (let k = 0; k < Math.floor(sz.pop / 900); k++) need.push("granary");
  for (let k = 0; k < Math.floor(sz.pop / 600); k++) need.push("smithy");
  let needAt = 0;
  const nextNeed = 3 + Math.floor(wanted / Math.max(1, need.length + 1));
  for (const c of cands) {
    if (out.length >= wanted) break;
    const dist0 = districtAt(c.p);
    const idx = out.length;
    let kind: string;
    if (needAt < need.length && idx > 0 && idx % nextNeed === 2) kind = need[needAt++]!;
    else
      kind = pickKind(
        MIX[dist0] ?? MIX["residential"]!,
        roll(ctx.seed, idx + (ctx.rolls["buildings"] ?? 0), 61),
        lowTech,
      );
    const attempts = [kind, "house", "cottage"];
    for (const kk of attempts) {
      const bk = buildingKind(kk);
      const w = bk.w * scale * (0.92 + 0.16 * roll(ctx.seed, idx, 71));
      const d = bk.d * scale * (0.92 + 0.16 * roll(ctx.seed, idx, 72));
      const off = c.halfW + 1.6 + d / 2;
      const nx = -Math.sin(c.heading) * c.side;
      const ny = Math.cos(c.heading) * c.side;
      const at: P = [c.p[0] + nx * off, c.p[1] + ny * off];
      const mill = kk === "mill" || kk === "warehouse";
      if (!clearFor(ctx, blocks, ways, at, w, d, wall, mill)) continue;
      if (innerWall && toPath(at, innerWall) < 6 + Math.min(w, d) * 0.5) continue;
      if (
        innerWall &&
        pointInPoly(at, innerWall) &&
        !["barracks", "stable", "smithy", "workshop", "granary"].includes(kk)
      )
        continue;
      blocks.add(at[0], at[1], Math.hypot(w, d) * 0.5 * 0.8);
      // The front door faces the street: the back (depth) runs away from it.
      out.push({
        id: ids.of(kk, at),
        kind: kk,
        geom: "point",
        stage: "buildings",
        at,
        size: [w, d],
        angle: c.heading,
        rank: 0,
        props: { district: dist0, street: c.street },
      });
      break;
    }
  }
  // Ranks by the order they stand in the town's growth (nearest the middle first).
  out.sort(
    (a, b) =>
      ctx.dp(a.at!) * (1 + 0.05 * (roll(ctx.seed, strSeed(a.id), 3) - 0.5)) -
      ctx.dp(b.at!) * (1 + 0.05 * (roll(ctx.seed, strSeed(b.id), 3) - 0.5)),
  );
  out.forEach((o, i) => {
    // The first few homes stand from the founding: a place of thirty people is not empty.
    o.rank =
      i < 6
        ? 0.0005 * (i + 1)
        : clamp(0.03 + (0.96 * (i + 0.5)) / Math.max(1, out.length), 0.03, 0.999);
  });
  // The special ones are never the last: a smith or an inn comes by the time the town has a few houses.
  void g;
  return { buildings: out, landmarks, wanted };
}

// ---- Landmarks --------------------------------------------------------------------------------------------------

function headingAt(streets: readonly Street[], p: P): number {
  let best = Infinity;
  let h = 0;
  for (const s of streets)
    for (let i = 0; i + 1 < s.pts.length; i++) {
      const d = toSegment(p, s.pts[i]!, s.pts[i + 1]!).d;
      if (d < best) {
        best = d;
        h = Math.atan2(s.pts[i + 1]![1] - s.pts[i]![1], s.pts[i + 1]![0] - s.pts[i]![0]);
      }
    }
  return h;
}

export function landmarksOf(
  ctx: PlanCtx,
  streets: readonly Street[],
  ways: Spots,
  ids: Ids,
  wall: P[] | null,
  innerWall: P[] | null,
): SiteObject[] {
  const { g, sz, intake } = ctx;
  const R = sz.rPeak;
  const out: SiteObject[] = [];
  const blocks = new Spots(20);
  const scale = Math.sqrt(sz.k);
  const place = (
    kind: string,
    target: P,
    o: {
      rank: number;
      name: string;
      maxR?: number;
      angle?: number;
      props?: Record<string, unknown>;
      wet?: boolean;
    },
  ): SiteObject | null => {
    const bk = buildingKind(kind);
    const w = bk.w * scale;
    const d = bk.d * scale;
    const maxR = o.maxR ?? R * 0.5;
    for (let r = 0; r <= maxR; r += 5) {
      const steps = Math.max(1, Math.round((r * Math.PI * 2) / 12));
      for (let k = 0; k < steps; k++) {
        const ang = (k / steps) * Math.PI * 2 + roll(ctx.seed, strSeed(kind), r) * 0.5;
        const at: P = [target[0] + Math.cos(ang) * r, target[1] + Math.sin(ang) * r];
        if (!clearFor(ctx, blocks, ways, at, w, d, wall, o.wet === true)) continue;
        if (innerWall && kind !== "keep" && kind !== "barracks" && pointInPoly(at, innerWall))
          continue;
        blocks.add(at[0], at[1], Math.hypot(w, d) * 0.5 * 0.85);
        const obj: SiteObject = {
          id: ids.of(kind, at),
          kind,
          geom: "point",
          stage: "landmarks",
          at,
          size: [w, d],
          angle: o.angle ?? headingAt(streets, at),
          rank: o.rank,
          props: { name: o.name, landmark: true, ...(o.props ?? {}) },
        };
        out.push(obj);
        return obj;
      }
    }
    return null;
  };
  const polarT = (r: number, ang: number): P => [
    ctx.core[0] + Math.cos(ang) * r,
    ctx.core[1] + Math.sin(ang) * r,
  ];
  const roam = roll(ctx.seed, 33 + (ctx.rolls["landmarks"] ?? 0)) * Math.PI * 2;
  const fort = ctx.pattern === "fortified";
  const cls = sz.classId;

  // The open middle: a well, a green or a square.
  const sqR =
    cls === "hamlet" ? 7 : cls === "village" ? 11 : cls === "town" ? 17 : cls === "city" ? 24 : 32;
  const sqCentre: P = fort
    ? polarT(
        R * 0.28,
        Math.atan2(
          (ctx.entries[0]?.at[1] ?? 1) - ctx.core[1],
          (ctx.entries[0]?.at[0] ?? 1) - ctx.core[0],
        ),
      )
    : ctx.core;
  const cSq = cellOf(g, sqCentre);
  if (cSq >= 0 && g.water[cSq] === 0) {
    out.push({
      id: ids.of("square", sqCentre),
      kind: "square",
      geom: "point",
      stage: "landmarks",
      at: sqCentre,
      size: [sqR * 2, sqR * 2],
      angle: ctx.pattern === "grid" ? ctx.gridAngle : roll(ctx.seed, 4) * 0.6,
      rank: 0,
      props: {
        name: cls === "hamlet" || cls === "village" ? "The green" : "Market square",
        round: ctx.pattern !== "grid",
      },
    });
    blocks.add(sqCentre[0], sqCentre[1], sqR * 1.05);
    out.push({
      id: ids.of("well", sqCentre),
      kind: "well",
      geom: "point",
      stage: "landmarks",
      at: sqCentre,
      size: [3, 3],
      rank: 0,
      props: {
        name: cls === "hamlet" || cls === "village" ? "The village well" : "The town fountain",
        landmark: true,
      },
    });
  }
  // The citadel, or the lord's keep.
  const bigCapital = intake.capital && sz.pop >= 2000;
  if (fort || (sz.pop > 6000 && ctx.hasWall && intake.tech >= 0.4) || bigCapital) {
    place("keep", fort ? ctx.core : polarT(R * 0.2, roam + 3), {
      rank: fort ? 0.01 : 0.12,
      name: fort ? "The citadel keep" : "The keep",
      maxR: R * 0.35,
      props: { about: "The strongest place in the town, and the last refuge in a siege." },
    });
    if (fort || bigCapital)
      place("barracks", polarT(R * 0.16, roam + 4.2), {
        rank: 0.1,
        name: "Barracks",
        maxR: R * 0.4,
      });
  }
  // A capital that has shrunk to a few hundred people keeps a hall, not a keep and barracks.
  if (intake.capital && !bigCapital && !fort)
    place("town-hall", polarT(sqR + 16, roam + 4), {
      rank: 0.2,
      name: "The headman's hall",
      maxR: R * 0.3,
    });
  if (intake.capital && sz.pop > 4000)
    place("palace", polarT(R * 0.24, roam + 1.4), {
      rank: 0.3,
      name: "The palace",
      maxR: R * 0.45,
    });
  // The holy place.
  const faith = intake.religionName ? ` of ${intake.religionName}` : "";
  if (cls === "village")
    place("chapel", polarT(R * 0.3, roam + 0.4), {
      rank: 0.06,
      name: "The chapel",
      maxR: R * 0.6,
      props: {
        about: intake.religionName
          ? `A chapel of ${intake.religionName}.`
          : "A small place of worship.",
      },
    });
  if (cls === "town" || cls === "city" || cls === "great") {
    place("temple", polarT(R * 0.26, roam), {
      rank: 0.07,
      name: "The great temple",
      maxR: R * 0.5,
      props: { about: `The temple${faith}.` },
    });
    place("market-hall", polarT(sqR + 14, roam + 2.4), {
      rank: 0.04,
      name: "The market hall",
      maxR: R * 0.3,
    });
    if (sz.pop >= 3000)
      place("town-hall", polarT(sqR + 16, roam + 4), {
        rank: 0.2,
        name: "The town hall",
        maxR: R * 0.3,
      });
  }
  if (cls === "city" || cls === "great") {
    place("guildhall", polarT(R * 0.2, roam + 5.1), {
      rank: 0.32,
      name: "The guildhall",
      maxR: R * 0.4,
    });
    if (sz.pop >= 15000)
      place("temple", polarT(R * 0.55, roam + 2), {
        rank: 0.5,
        name: "The lesser temple",
        maxR: R * 0.5,
        props: { about: `A second temple${faith}.` },
      });
  }
  if (cls === "village" || cls === "town" || cls === "city" || cls === "great") {
    // A mill on the river, where the water runs past and there is room.
    if (g.river) {
      const mills = Math.min(3, 1 + Math.floor(sz.pop / 4000));
      for (let m = 0; m < mills; m++) {
        const nearest = resample(g.river.points, 14).filter(
          (p) => ctx.dp(p) < R * 1.1 && ctx.dp(p) > R * (0.15 + 0.2 * m),
        );
        const at = nearest[Math.floor(roll(ctx.seed, 90 + m) * nearest.length)];
        if (!at) continue;
        const nrm = perp(g.river.flow);
        const toward =
          Math.sign((ctx.core[0] - at[0]) * nrm[0] + (ctx.core[1] - at[1]) * nrm[1]) || 1;
        const tgt: P = [
          at[0] + nrm[0] * toward * (g.river.width / 2 + 12),
          at[1] + nrm[1] * toward * (g.river.width / 2 + 12),
        ];
        place("mill", tgt, {
          rank: 0.1 + 0.15 * m,
          name: m === 0 ? "The mill" : `Mill ${m + 1}`,
          maxR: 40,
          wet: true,
          angle: Math.atan2(g.river.flow[1], g.river.flow[0]),
        });
      }
    }
  }
  // The mine.
  if (ctx.mine) {
    const kind = intake.deposit?.kind;
    const title =
      kind === "quarry"
        ? "The quarry"
        : kind === "coal-field"
          ? "The coal pit"
          : kind === "salt-flat"
            ? "The salt works"
            : "The mine";
    const head = place("mine-head", ctx.mine, {
      rank: 0.03,
      name: title,
      maxR: 50,
      props: {
        about: intake.deposit
          ? `Dug into ${intake.deposit.name}.`
          : "Dug where the hill gives ore.",
      },
    });
    if (head && cls !== "village")
      place(
        "smelter",
        [
          ctx.mine[0] + (ctx.core[0] - ctx.mine[0]) * 0.18,
          ctx.mine[1] + (ctx.core[1] - ctx.mine[1]) * 0.18,
        ],
        { rank: 0.1, name: "The smelter", maxR: 70 },
      );
  }
  // The harbour: only where the sea is really at this place and the place is a port or by the sea.
  const seaTown = intake.port || /coast|shore|mouth|sheltered/.test(intake.reasons.join(" "));
  if (g.coast && seaTown) {
    const shore = shoreLine(ctx, R * 1.25);
    if (shore.length >= 3) {
      const len = Math.min(
        shore.length,
        Math.max(4, Math.round((60 + sz.rPeak * 0.6) / Math.max(6, g.cell * 1.5))),
      );
      const mid = Math.floor(shore.length / 2);
      const quay = shore.slice(
        Math.max(0, mid - Math.floor(len / 2)),
        Math.max(0, mid - Math.floor(len / 2)) + len,
      );
      if (quay.length >= 2) {
        out.push({
          id: ids.of("quay", quay[0]!),
          kind: "quay",
          geom: "path",
          stage: "landmarks",
          points: quay,
          rank: 0.02,
          props: { name: "The quay", landmark: true },
        });
        const piers = clamp(Math.round(sz.pop / 2500), 1, 5);
        const tips: P[] = [];
        for (let k = 0; k < piers; k++) {
          const at =
            quay[Math.min(quay.length - 1, Math.floor(((k + 0.5) / piers) * quay.length))]!;
          const dir = g.coast.dir;
          const lenP = 24 + 22 * roll(ctx.seed, 140 + k) * scale;
          const tip: P = [at[0] + dir[0] * lenP, at[1] + dir[1] * lenP];
          out.push({
            id: ids.of("pier", at, k),
            kind: "pier",
            geom: "path",
            stage: "landmarks",
            points: [at, tip],
            rank: 0.03 + 0.08 * k,
            props: { name: piers > 1 ? `Pier ${k + 1}` : "The pier", landmark: true, width: 4.5 },
          });
          tips.push(tip);
          const nb = clamp(Math.round(sz.pop / 1800) + 1, 1, 4);
          for (let b = 0; b < nb; b++) {
            const side = perp(dir);
            const o = (b - (nb - 1) / 2) * 11 + 9 * (roll(ctx.seed, 150 + k, b) - 0.5);
            const bp: P = [
              tip[0] + dir[0] * (6 + 10 * roll(ctx.seed, 160 + k, b)) + side[0] * o,
              tip[1] + dir[1] * (6 + 10 * roll(ctx.seed, 160 + k, b)) + side[1] * o,
            ];
            const c = cellOf(g, bp);
            if (c < 0 || g.water[c] !== 1) continue;
            out.push({
              id: ids.of("boat", bp, k * 10 + b),
              kind: "boat",
              geom: "point",
              stage: "landmarks",
              at: bp,
              size: [9 * scale, 3.4 * scale],
              angle: Math.atan2(dir[1], dir[0]) + 1.5708 + (roll(ctx.seed, 170 + k, b) - 0.5) * 0.4,
              rank: 0.05 + 0.12 * roll(ctx.seed, 180 + k, b),
              props: { name: "A boat" },
            });
          }
        }
        if (
          tips.length > 0 &&
          (cls === "city" || cls === "great" || (cls === "town" && sz.pop > 4000))
        ) {
          const tip = tips[tips.length - 1]!;
          out.push({
            id: ids.of("lighthouse", tip),
            kind: "lighthouse",
            geom: "point",
            stage: "landmarks",
            at: tip,
            size: [9, 9],
            angle: 0,
            rank: 0.3,
            props: { name: "The lighthouse", landmark: true },
          });
        }
      }
    }
  }
  // A river town with no sea at its doorstep gets a landing on the bank, not piers.
  const riverTown = intake.port || /river|confluence/.test(intake.reasons.join(" "));
  if (g.river && riverTown && !(g.coast && seaTown) && cls !== "hamlet") {
    const near = resample(g.river.points, 10)
      .filter((p) => ctx.dp(p) < R * 1.2)
      .sort((p, q) => ctx.dp(p) - ctx.dp(q))[0];
    if (near) {
      const nrm = perp(g.river.flow);
      const toward =
        Math.sign((ctx.core[0] - near[0]) * nrm[0] + (ctx.core[1] - near[1]) * nrm[1]) || 1;
      const off = g.river.width / 2 + 2;
      const a0: P = [near[0] + nrm[0] * toward * off, near[1] + nrm[1] * toward * off];
      const fl = g.river.flow;
      const stage: P[] = [
        [a0[0] - fl[0] * 10, a0[1] - fl[1] * 10],
        [a0[0] + fl[0] * 10, a0[1] + fl[1] * 10],
      ];
      out.push({
        id: ids.of("quay", a0),
        kind: "quay",
        geom: "path",
        stage: "landmarks",
        points: stage,
        rank: 0.02,
        props: { name: "The landing", landmark: true, landing: true },
      });
    }
  }
  void wall;
  return out;
}

// ---- The whole plan -------------------------------------------------------------------------------------------------------

export function makePlan(a: PlanArgs): SitePlan {
  const ctx = makeCtx(a);
  const site = a.site;
  const ids = new Ids(`${a.seed}|${site.placeId}`);
  const frozen = site.frozen;
  const settle = (stage: SiteMakingStage, made: SiteObject[]): SiteObject[] => {
    const fz = frozen[stage];
    return fz ? fz.map((o) => ({ ...o })) : made;
  };

  // 2. Streets.
  const st = makeStreets(ctx);
  const streetObjs: SiteObject[] = [];
  const streetIds = new Ids(`${a.seed}|${site.placeId}|s`);
  void streetIds;
  const mainNames = new Map<number, string>();
  st.streets.forEach((s, i) => {
    if (s.cls === "main" && s.entry !== undefined && !s.name) {
      const e = ctx.entries[s.entry];
      if (e) mainNames.set(i, `${compassWord(ctx.core, e.at)} Road`);
    }
  });
  st.streets.forEach((s, i) => {
    const mid = s.pts[Math.floor(s.pts.length / 2)]!;
    streetObjs.push({
      id: ids.of("street", mid, `${s.pts.length}`),
      kind: "street",
      geom: "path",
      stage: "streets",
      points: s.pts,
      rank: 0,
      props: {
        class: s.cls,
        width: widthOf(s.cls, ctx.sz.k),
        name: s.name ?? mainNames.get(i) ?? "",
        ...(s.entry !== undefined ? { entry: s.entry } : {}),
      },
    });
  });
  // Bridges (or fords) where a street crosses the river.
  const crossings = dedupeCrossings(st.crossings);
  const stone = ctx.sz.classId !== "hamlet" && ctx.intake.tech >= 0.3 && ctx.sz.pop >= 800;
  crossings.forEach((c, i) => {
    const mid: P = [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2];
    streetObjs.push({
      id: ids.of(stone ? "bridge" : "ford", mid),
      kind: stone ? "bridge" : "ford",
      geom: "path",
      stage: "streets",
      points: [c.a, c.b],
      rank: 0.02 + 0.03 * i,
      props: {
        name:
          crossings.length > 1
            ? `${stone ? "Bridge" : "Ford"} ${i + 1}`
            : stone
              ? "The bridge"
              : "The ford",
        width: 5 + (c.width > 20 ? 3 : 0),
        material: stone ? "stone" : "wood",
      },
    });
  });
  const streetsMade = settle("streets", streetObjs);

  // The streets as the next stages see them (a locked stage may differ from the one just grown).
  const flat: Street[] = streetsMade
    .filter((o) => o.kind === "street" && o.points)
    .map((o) => ({
      pts: o.points!,
      cls: (o.props["class"] as Street["cls"]) ?? "lane",
      ...(typeof o.props["entry"] === "number" ? { entry: o.props["entry"] } : {}),
    }));
  const ways = new Spots(14);
  for (const s of flat)
    for (const q of resample(s.pts, 3)) ways.add(q[0], q[1], widthOf(s.cls, ctx.sz.k) / 2 + 0.8);

  // 4. Walls and gates (made before the buildings so they keep clear of them).
  let wallObjs: SiteObject[] = [];
  let ring: P[] | null = null;
  let gates: P[] = [];
  if (ctx.hasWall) {
    const w = wallOf(ctx, flat, ids);
    wallObjs = w.objs;
    ring = w.ring;
    gates = w.gates;
  }
  const wallsMade = settle("walls", wallObjs);
  const outer = wallsMade.find((o) => o.kind === "wall" && o.props["ring"] === "outer");
  const innerObj = wallsMade.find((o) => o.kind === "wall" && o.props["ring"] === "inner");
  if (outer?.points) ring = outer.points.slice(0, -1);
  gates = wallsMade.filter((o) => o.kind === "gate" && o.at).map((o) => o.at!);

  // 3. Districts and land use.
  const districtObjs = districtsOf(ctx, ids, site.edits);
  const landUse = landUseOf(ctx, ways, ids, flat);
  const districtsMade = settle("districts", [...districtObjs, ...landUse]);

  // 6. Landmarks, then 5. buildings round them.
  const landmarkObjs = landmarksOf(ctx, flat, ways, ids, ring, innerObj?.points ?? null);
  const landmarksMade = settle("landmarks", landmarkObjs);
  const built = buildingsOf(
    ctx,
    flat,
    districtsMade.filter((o) => o.kind === "district"),
    ways,
    landmarksMade,
    ring,
    ids,
    innerObj?.points ?? null,
  );
  const buildingsMade = settle("buildings", built.buildings);

  // Streets are there from when their first building is.
  const firstOn = new Map<number, number>();
  for (const b of built.buildings) {
    const si = b.props["street"];
    if (typeof si === "number") firstOn.set(si, Math.min(firstOn.get(si) ?? 1, b.rank));
  }
  let k = 0;
  for (const o of streetsMade) {
    if (o.kind !== "street") continue;
    const cls = o.props["class"];
    const idx = flat.findIndex((s) => s.pts === o.points);
    const byBuilding = firstOn.get(idx >= 0 ? idx : k);
    const mid = o.points![Math.floor(o.points!.length / 2)]!;
    const byDist = clamp(Math.pow(ctx.dp(mid) / ctx.sz.rPeak, 2), 0, 1);
    o.rank = cls === "main" ? 0 : clamp((byBuilding ?? byDist) - 0.004, 0.01, 1);
    k++;
  }
  // A street no building fronts, that is not a named way, is left off: the lattice and the lanes the
  // town never grew to.
  const keep = streetsMade.filter((o) => {
    if (o.kind !== "street") return true;
    if (o.props["class"] === "main" || o.props["name"]) return true;
    const idx = flat.findIndex((s) => s.pts === o.points);
    return idx >= 0 && firstOn.has(idx);
  });
  return {
    ctx,
    stages: {
      streets: keep,
      districts: districtsMade,
      walls: wallsMade,
      buildings: buildingsMade,
      landmarks: landmarksMade,
    },
    wallRing: ring,
    gates,
    room: { wanted: built.wanted, made: built.buildings.length },
  };
}

function dedupeCrossings(list: readonly Crossing[]): Crossing[] {
  const out: Crossing[] = [];
  for (const c of list) if (!out.some((o) => dist(o.a, c.a) < 14)) out.push(c);
  return out;
}

export { BUILDING_KIND, DISTRICT_KIND };
