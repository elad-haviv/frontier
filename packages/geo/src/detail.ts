/**
 * How many points a line has (stage 61, docs/designs/stage-61-point-detail.md): fewer, keeping
 * the ones that matter most (Visvalingam's rule: the point that makes the smallest triangle with
 * its neighbours goes first), or more, put between the old ones on the straight sides, on a curve
 * through them, or pushed off the line by noise (Rough).
 *
 * A line is worked on as vectors: on a flat map [x, y, 0], on a globe the unit vector of each
 * place, so a shape near a pole or across the date line is treated as it looks. Points that are
 * kept come back as the very same positions; only new or moved ones are made afresh.
 */
import { catmullRom } from "./curve.js";
import type { Position } from "./space.js";

type Vector = [number, number, number];
export type DetailSpace = "flat" | "sphere";

const RAD = Math.PI / 180;

function toVector(kind: DetailSpace, [x, y]: Position): Vector {
  if (kind === "flat") return [x, y, 0];
  return [
    Math.cos(y * RAD) * Math.cos(x * RAD),
    Math.cos(y * RAD) * Math.sin(x * RAD),
    Math.sin(y * RAD),
  ];
}

/** A vector back to a place; on a globe its longitude is kept beside `near`'s, as the line runs. */
function toPosition(kind: DetailSpace, v: number[], near: Position): Position {
  if (kind === "flat") return [v[0]!, v[1]!];
  const lon = Math.atan2(v[1]!, v[0]!) / RAD;
  const lat = Math.atan2(v[2]!, Math.hypot(v[0]!, v[1]!)) / RAD;
  return [lon + 360 * Math.round((near[0] - lon) / 360), lat];
}

const sub = (a: number[], b: number[]): Vector => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
const cross = (a: number[], b: number[]): Vector => [
  a[1]! * b[2]! - a[2]! * b[1]!,
  a[2]! * b[0]! - a[0]! * b[2]!,
  a[0]! * b[1]! - a[1]! * b[0]!,
];
const size = (a: number[]) => Math.hypot(a[0]!, a[1]!, a[2]!);
const onSphere = (kind: DetailSpace, v: number[]): number[] => {
  if (kind === "flat") return v;
  const l = size(v) || 1;
  return v.map((x) => x / l);
};

/** A line to change: its points, whether it closes on itself, and the points that must stay. */
export interface DetailLine {
  points: readonly Position[];
  closed: boolean;
  /** Indices that are never taken away or moved: joins, a stretch's corners. */
  pinned?: ReadonlySet<number>;
}

/** The fewest points a line may keep. */
export const fewestOf = (line: DetailLine): number =>
  Math.max(line.closed ? 3 : 2, (line.pinned?.size ?? 0) + (line.closed ? 0 : 2));

/**
 * The order in which the points of a line would be taken away, least important first, as far as
 * the line may go (`fewestOf`). A path's ends and pinned points are never in it. Worked out once;
 * any number of points is then `fewer`.
 */
export function dropOrder(kind: DetailSpace, line: DetailLine): Int32Array {
  const pts = line.points;
  const n = pts.length;
  const fewest = fewestOf(line);
  if (n <= fewest) return new Int32Array(0);
  const v = pts.map((p) => toVector(kind, p));
  const prev = new Int32Array(n);
  const next = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    prev[i] = i - 1 < 0 ? (line.closed ? n - 1 : -1) : i - 1;
    next[i] = i + 1 >= n ? (line.closed ? 0 : -1) : i + 1;
  }
  const fixed = (i: number) => line.pinned?.has(i) || (!line.closed && (i === 0 || i === n - 1));
  const area = (i: number) => {
    const a = prev[i]!;
    const b = next[i]!;
    if (a < 0 || b < 0) return Infinity;
    return size(cross(sub(v[i]!, v[a]!), sub(v[b]!, v[a]!))) / 2;
  };
  // A binary heap of points by their triangle's area; a point's entry goes stale when its
  // neighbour is taken and it is pushed again (its `stamp` tells the fresh one).
  const heap: [number, number, number][] = [];
  const stamp = new Int32Array(n);
  const push = (e: [number, number, number]) => {
    heap.push(e);
    let i = heap.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up]![0] <= e[0]) break;
      heap[i] = heap[up]!;
      i = up;
    }
    heap[i] = e;
  };
  const pop = () => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= heap.length) break;
        const r = l + 1;
        const c = r < heap.length && heap[r]![0] < heap[l]![0] ? r : l;
        if (heap[c]![0] >= last[0]) break;
        heap[i] = heap[c]!;
        i = c;
      }
      heap[i] = last;
    }
    return top;
  };
  for (let i = 0; i < n; i++) if (!fixed(i)) push([area(i), i, 0]);
  const order: number[] = [];
  const gone = new Uint8Array(n);
  let left = n;
  let floor = 0;
  while (heap.length > 0 && left > fewest) {
    const [a, i, s] = pop();
    if (gone[i] || s !== stamp[i]) continue;
    // A point's importance never falls below the last one taken, so a small wiggle on a big
    // bend does not jump the queue (Visvalingam and Whyatt's rule).
    floor = Math.max(floor, a);
    gone[i] = 1;
    order.push(i);
    left--;
    const p = prev[i]!;
    const q = next[i]!;
    if (p >= 0) next[p] = q;
    if (q >= 0) prev[q] = p;
    for (const j of [p, q]) {
      if (j < 0 || gone[j] || fixed(j)) continue;
      stamp[j]!++;
      push([Math.max(area(j), floor), j, stamp[j]!]);
    }
  }
  return Int32Array.from(order);
}

/** Which points stay when the line keeps `count` of them: true for each kept. */
export function keptMask(n: number, order: Int32Array, count: number): Uint8Array {
  const keep = new Uint8Array(n).fill(1);
  const drop = Math.max(0, Math.min(order.length, n - count));
  for (let k = 0; k < drop; k++) keep[order[k]!] = 0;
  return keep;
}

/** The line with only the points the mask keeps. */
export function fewer(points: readonly Position[], keep: Uint8Array): Position[] {
  return points.filter((_, i) => keep[i]);
}

/** How the new points of `more` lie: on the old straight sides, on a curve, or pushed off. */
export type DetailMode = "keep" | "round" | "rough";

/** Rough's settings: how far (0–1), smooth to spiky (0–1), and the seed of its pattern. */
export interface RoughSettings {
  far: number;
  scale: number;
  seed: string;
}

/** A number from any text, for a seed. */
export function seedNumber(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Numbers from 0 to 1 that follow from the seed (mulberry32). */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The line with `count` points: new ones between the old, more on the longer sides. `curved`
 * lines (and Round) get them on the curve through the old points, so a curved shape looks the
 * same; Rough then pushes the whole line off (`roughen`). Pinned points come back pinned, at
 * their new indices, in `pinned`.
 */
export function more(
  kind: DetailSpace,
  line: DetailLine,
  count: number,
  mode: DetailMode,
  curved: boolean,
  rough?: RoughSettings,
): { points: Position[]; pinned: Set<number> } {
  const pts = line.points;
  const n = pts.length;
  const sides = line.closed ? n : n - 1;
  const v = pts.map((p) => toVector(kind, p));
  const lengths = Array.from({ length: sides }, (_, i) => size(sub(v[(i + 1) % n]!, v[i]!)));
  const total = lengths.reduce((s, l) => s + l, 0);
  const extra = Math.max(0, count - n);
  // Each side's share of the new points, by its length; the remainders go to the largest.
  const share = lengths.map((l) => (total > 0 ? (l / total) * extra : extra / sides));
  const each = share.map((s) => Math.floor(s));
  let left = extra - each.reduce((s, k) => s + k, 0);
  const byRest = share.map((s, i) => [s - Math.floor(s), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0 && sides > 0; k = (k + 1) % sides, left--) each[byRest[k]![1]]!++;
  const onCurve = mode === "round" || (mode === "keep" && curved);
  const at = (i: number) => {
    if (line.closed) return v[((i % n) + n) % n]!;
    return v[Math.max(0, Math.min(n - 1, i))]!;
  };
  const out: Position[] = [];
  const pinned = new Set<number>();
  for (let i = 0; i < n; i++) {
    if (line.pinned?.has(i)) pinned.add(out.length);
    out.push(pts[i]!);
    if (i >= sides) continue;
    const k = each[i]!;
    if (k === 0) continue;
    const a = v[i]!;
    const b = at(i + 1);
    const steps: number[][] = onCurve
      ? catmullRom(at(i - 1), a, b, at(i + 2), k + 1).slice(0, k)
      : Array.from({ length: k }, (_, s) => {
          const t = (s + 1) / (k + 1);
          return a.map((x, c) => x * (1 - t) + b[c]! * t);
        });
    for (const s of steps) out.push(toPosition(kind, onSphere(kind, s), out[out.length - 1]!));
  }
  if (mode !== "rough" || !rough) return { points: out, pinned };
  return {
    points: roughen(kind, { points: out, closed: line.closed, pinned }, rough),
    pinned,
  };
}

/**
 * Rough: every point is pushed sideways off the line by noise along its length, big slow bends
 * and small quick ones together. `far` sets how far (as a share of the shape's size), `scale`
 * how they move against each other: low is a few long, soft bends; high is many short, sharp
 * ones. The same seed gives the same line. A path's ends and pinned points stay, and the
 * push fades in away from them.
 */
export function roughen(kind: DetailSpace, line: DetailLine, rough: RoughSettings): Position[] {
  const pts = line.points;
  const n = pts.length;
  if (n < 2 || rough.far <= 0) return pts.slice();
  const v = pts.map((p) => toVector(kind, p));
  // How far along the line each point is.
  const along = new Float64Array(n);
  for (let i = 1; i < n; i++) along[i] = along[i - 1]! + size(sub(v[i]!, v[i - 1]!));
  const length = along[n - 1]! + (line.closed ? size(sub(v[0]!, v[n - 1]!)) : 0);
  if (length <= 0) return pts.slice();
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of v)
    for (let c = 0; c < 3; c++) {
      lo[c] = Math.min(lo[c]!, p[c]!);
      hi[c] = Math.max(hi[c]!, p[c]!);
    }
  const across = size(sub(hi, lo));
  const reach = rough.far * across * 0.05;

  const scale = Math.max(0, Math.min(1, rough.scale));
  const rand = random(seedNumber(rough.seed));
  const base = Math.round(3 + 14 * scale);
  const keep = 0.3 + 0.6 * scale;
  const sharp = scale > 0.6;
  const octaves: { waves: number; values: Float64Array; amp: number }[] = [];
  let sum = 0;
  for (let o = 0; o < 6; o++) {
    const waves = Math.round(base * Math.pow(2.1, o));
    const values = new Float64Array(waves).map(() => rand() * 2 - 1);
    const amp = Math.pow(keep, o);
    sum += amp;
    octaves.push({ waves, values, amp });
  }
  const noise = (u: number) => {
    let z = 0;
    for (const { waves, values, amp } of octaves) {
      const x = u * waves;
      const k = Math.floor(x);
      const f = x - k;
      const g = sharp ? f : f * f * (3 - 2 * f);
      const a = values[((k % waves) + waves) % waves]!;
      const b = values[(((k + 1) % waves) + waves) % waves]!;
      z += amp * (a + (b - a) * g);
    }
    return (z / sum) * 1.6;
  };

  // The push fades in over a little of the line's length from each fixed point.
  const fade = length * 0.06;
  const fixedAt: number[] = [...(line.pinned ?? [])].map((i) => along[i]!);
  if (!line.closed) fixedAt.push(0, along[n - 1]!);
  const weight = (s: number) => {
    let w = 1;
    for (const f of fixedAt) {
      let d = Math.abs(s - f);
      if (line.closed) d = Math.min(d, length - d);
      w = Math.min(w, d / fade);
    }
    return Math.min(1, w);
  };

  return pts.map((p, i) => {
    if (line.pinned?.has(i)) return p;
    const w = weight(along[i]!);
    if (w <= 0) return p;
    const a = i > 0 ? v[i - 1]! : line.closed ? v[n - 1]! : v[i]!;
    const b = i < n - 1 ? v[i + 1]! : line.closed ? v[0]! : v[i]!;
    const t = sub(b, a);
    const side = kind === "flat" ? [-t[1], t[0], 0] : cross(v[i]!, t);
    const l = size(side);
    if (l === 0) return p;
    const k = (noise(along[i]! / length) * reach * w) / l;
    const q = onSphere(
      kind,
      v[i]!.map((x, c) => x + side[c]! * k),
    );
    return toPosition(kind, q, p);
  });
}
