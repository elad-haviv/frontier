/** Small flat geometry for the site level: metres on a plane, x east and y north. Pure. */
import type { P } from "./schema.ts";

export const dist = (a: P, b: P): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
export const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]];
export const mul = (a: P, k: number): P => [a[0] * k, a[1] * k];
export const dotP = (a: P, b: P): number => a[0] * b[0] + a[1] * b[1];
export const unit = (a: P): P => {
  const l = Math.hypot(a[0], a[1]);
  return l < 1e-9 ? [1, 0] : [a[0] / l, a[1] / l];
};
export const perp = (a: P): P => [-a[1], a[0]];

// ---- Noise: smooth, seeded, cheap -------------------------------------------------------------------------

const lattice = (x: number, y: number, seed: number): number => {
  let h =
    (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2246822519)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5;
};

/** Smooth value noise in [-1, 1] at a point (lattice units). */
export function vnoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = lattice(x0, y0, seed);
  const b = lattice(x0 + 1, y0, seed);
  const c = lattice(x0, y0 + 1, seed);
  const d = lattice(x0 + 1, y0 + 1, seed);
  return 2 * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v);
}

/** Fractal value noise in about [-1, 1]. */
export function fnoise(x: number, y: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(x * f, y * f, seed + o * 101);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

/** A number in [0, 1) from a few integers: a repeatable roll that needs no generator state. */
export function roll(seed: number, a: number, b = 0): number {
  return lattice(a, b, seed) + 0.5;
}

/** A 32-bit number from a string, for seeding. */
export function strSeed(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

// ---- Polygons and lines --------------------------------------------------------------------------------------

export function pointInPoly(p: P, ring: readonly P[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (
      a[1] > p[1] !== b[1] > p[1] &&
      p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside;
  }
  return inside;
}

export function polyArea(ring: readonly P[]): number {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    s += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  return Math.abs(s) / 2;
}

/** Clips a ring to the half plane `n . p <= c`. */
export function clipHalf(ring: readonly P[], n: P, c: number): P[] {
  const out: P[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const da = dotP(n, a) - c;
    const db = dotP(n, b) - c;
    if (da <= 0) out.push(a);
    if (da < 0 !== db < 0 && Math.abs(da - db) > 1e-12) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/** The distance from a point to a segment, and where along it (0..1) the nearest point is. */
export function toSegment(p: P, a: P, b: P): { d: number; t: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t =
    l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return { d: Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t)), t };
}

export function toPath(p: P, pts: readonly P[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++)
    best = Math.min(best, toSegment(p, pts[i]!, pts[i + 1]!).d);
  return best;
}

export function pathLength(pts: readonly P[]): number {
  let s = 0;
  for (let i = 0; i + 1 < pts.length; i++) s += dist(pts[i]!, pts[i + 1]!);
  return s;
}

/** Where two segments cross, as the share along each, or null. */
export function segCross(a: P, b: P, c: P, d: P): { t: number; u: number } | null {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den;
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}

/** Corner cutting: a rounder line through the same points, ends kept. */
export function chaikin(pts: readonly P[], rounds = 2, closed = false): P[] {
  let cur = [...pts];
  for (let r = 0; r < rounds; r++) {
    if (cur.length < 3) break;
    const next: P[] = [];
    const n = cur.length;
    if (!closed) next.push(cur[0]!);
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = cur[i]!;
      const b = cur[(i + 1) % n]!;
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      next.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    if (!closed) next.push(cur[n - 1]!);
    cur = next;
  }
  return cur;
}

/** Points along a line at even steps (the end kept). Zero-length pieces are skipped. */
export function resample(pts: readonly P[], step: number): P[] {
  if (pts.length < 2 || !(step > 0)) return [...pts];
  const out: P[] = [pts[0]!];
  let carry = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const l = dist(a, b);
    if (!(l > 1e-9)) continue;
    let at = step - carry;
    while (at <= l) {
      const t = at / l;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      at += step;
    }
    carry = l - (at - step);
  }
  const last = pts[pts.length - 1]!;
  if (dist(out[out.length - 1]!, last) > step * 0.2) out.push(last);
  return out;
}

/** The line simplified: points closer than `tol` to the line between their neighbours are dropped. */
export function simplify(pts: readonly P[], tol: number): P[] {
  if (pts.length < 3) return [...pts];
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let worst = -1;
    let wd = tol;
    for (let i = s + 1; i < e; i++) {
      const d = toSegment(pts[i]!, pts[s]!, pts[e]!).d;
      if (d > wd) {
        wd = d;
        worst = i;
      }
    }
    if (worst >= 0) {
      keep[worst] = 1;
      stack.push([s, worst], [worst, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** A hash of circles for "is anything within r of here" in constant time. */
export class Spots {
  private cells = new Map<number, number[]>();
  private xs: number[] = [];
  private ys: number[] = [];
  private rs: number[] = [];
  private tags: number[] = [];
  constructor(private readonly cell: number) {}
  private key(i: number, j: number): number {
    return (i + 5000) * 10007 + (j + 5000);
  }
  add(x: number, y: number, r: number, tag = 0): void {
    const k = this.xs.length;
    this.xs.push(x);
    this.ys.push(y);
    this.rs.push(r);
    this.tags.push(tag);
    const c = this.cell;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++)
      for (let j = Math.floor((y - r) / c); j <= Math.floor((y + r) / c); j++) {
        const key = this.key(i, j);
        const list = this.cells.get(key);
        if (list) list.push(k);
        else this.cells.set(key, [k]);
      }
  }
  /** The stored circle nearest (x, y) that a circle of radius r there touches (not one with the tag `skip`). */
  near(x: number, y: number, r: number, skip = -1): { x: number; y: number; tag: number } | null {
    const c = this.cell;
    let best: { x: number; y: number; tag: number } | null = null;
    let bd = Infinity;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++)
      for (let j = Math.floor((y - r) / c); j <= Math.floor((y + r) / c); j++) {
        const list = this.cells.get(this.key(i, j));
        if (!list) continue;
        for (const k of list) {
          if (this.tags[k] === skip) continue;
          const dx = this.xs[k]! - x;
          const dy = this.ys[k]! - y;
          const d2 = dx * dx + dy * dy;
          const rr = this.rs[k]! + r;
          if (d2 < rr * rr && d2 < bd) {
            bd = d2;
            best = { x: this.xs[k]!, y: this.ys[k]!, tag: this.tags[k]! };
          }
        }
      }
    return best;
  }
  /** Whether a circle at (x, y) of radius r touches a stored one (not one with the tag `skip`). */
  hit(x: number, y: number, r: number, skip = -1): boolean {
    const c = this.cell;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++)
      for (let j = Math.floor((y - r) / c); j <= Math.floor((y + r) / c); j++) {
        const list = this.cells.get(this.key(i, j));
        if (!list) continue;
        for (const k of list) {
          if (this.tags[k] === skip) continue;
          const rr = this.rs[k]! + r;
          const dx = this.xs[k]! - x;
          const dy = this.ys[k]! - y;
          if (dx * dx + dy * dy < rr * rr) return true;
        }
      }
    return false;
  }
}

/** The corners of a footprint: centre, size (along, back), turned by an angle. */
export function footprint(at: P, size: P, angle: number): P[] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const hw = size[0] / 2;
  const hd = size[1] / 2;
  return (
    [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ] as P[]
  ).map(([x, y]) => [at[0] + x * c - y * s, at[1] + x * s + y * c] as P);
}
