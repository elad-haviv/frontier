/**
 * The magnetic lasso (stage 71): a line that sticks to the edges in a map's picture as the pointer
 * moves along them. The technique is "intelligent scissors" (live-wire): each pixel costs less the
 * stronger the edge through it, and the line from the last point to the pointer is the cheapest way
 * between them (Dijkstra, eight neighbours, over a window round the two). The pointer itself is
 * first moved to the strongest edge within reach. See docs/designs/stage-71-lasso-and-wand.md.
 *
 * Pure: the worker keeps one `EdgeGrid` for each picture it has looked at.
 */
import type { Px } from "./findAreas/contour.ts";
import type { LabPicture } from "./findAreas/lab.ts";

export interface EdgeGrid {
  w: number;
  h: number;
  /** How strong the edge through each pixel is, 0 (none) to 1. */
  edge: Float32Array;
  /** What a step onto each pixel costs: low on a strong edge or dark ink. */
  cost: Float32Array;
}

/** An edge is no edge below this strength: the pointer stays where it is. */
export const WEAKEST_EDGE = 0.15;

/** A 3×3 box blur, which takes off a picture's grain before its edges are measured. */
function blur(src: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let t = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          t += src[yy * w + xx]!;
          n++;
        }
      }
      out[y * w + x] = t / n;
    }
  }
  return out;
}

/**
 * The edges of a picture: the colour gradient (Sobel, in Lab, so an edge means what the eye sees)
 * scaled so that the strongest edges reach 1. Dark pixels cost a little less, so a line drawn in
 * ink is followed down its middle rather than along one side.
 */
export function edgeGrid(pic: LabPicture): EdgeGrid {
  const { w, h } = pic;
  const n = w * h;
  const L = blur(pic.L, w, h);
  const A = blur(pic.A, w, h);
  const B = blur(pic.B, w, h);
  const grad = new Float32Array(n);
  const at = (c: Float32Array, x: number, y: number) =>
    c[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]!;
  let top = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (const c of [L, A, B]) {
        const gx =
          at(c, x + 1, y - 1) +
          2 * at(c, x + 1, y) +
          at(c, x + 1, y + 1) -
          at(c, x - 1, y - 1) -
          2 * at(c, x - 1, y) -
          at(c, x - 1, y + 1);
        const gy =
          at(c, x - 1, y + 1) +
          2 * at(c, x, y + 1) +
          at(c, x + 1, y + 1) -
          at(c, x - 1, y - 1) -
          2 * at(c, x, y - 1) -
          at(c, x + 1, y - 1);
        s += gx * gx + gy * gy;
      }
      const g = Math.sqrt(s);
      grad[y * w + x] = g;
      if (g > top) top = g;
    }
  }
  // The scale: a strong edge, not the very strongest, reaches 1, so one dark blot does not make
  // every other edge faint. Found from a histogram of the gradient.
  const BINS = 256;
  const hist = new Uint32Array(BINS);
  if (top > 0)
    for (let i = 0; i < n; i++) hist[Math.min(BINS - 1, ((grad[i]! / top) * BINS) | 0)]!++;
  let seen = 0;
  let cap = top;
  for (let b = BINS - 1; b >= 0; b--) {
    seen += hist[b]!;
    if (seen >= n * 0.02) {
      cap = Math.max(1e-6, ((b + 1) / BINS) * top);
      break;
    }
  }
  const edge = new Float32Array(n);
  const cost = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const e = Math.min(1, grad[i]! / cap);
    edge[i] = e;
    const light = Math.max(0, Math.min(1, L[i]! / 100));
    cost[i] = 0.04 + 0.8 * (1 - e) * (1 - e) + 0.16 * light;
  }
  return { w, h, edge, cost };
}

/**
 * Where the pointer sticks: the strongest edge within `reach` pixels, a nearer one winning over a
 * slightly stronger one further off. The pointer's own pixel when no edge there is strong enough.
 */
export function strongestNear(g: EdgeGrid, [x0, y0]: Px, reach: number): Px {
  const cx = Math.round(x0);
  const cy = Math.round(y0);
  const r = Math.max(0, Math.round(reach));
  let best: Px = [clamp(cx, g.w), clamp(cy, g.h)];
  let score = -Infinity;
  let strength = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > r + 0.01) continue;
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= g.w || y >= g.h) continue;
      const e = g.edge[y * g.w + x]!;
      const s = e - (0.35 * d) / Math.max(1, r);
      if (s > score) {
        score = s;
        best = [x, y];
        strength = e;
      }
    }
  }
  return strength >= WEAKEST_EDGE ? best : [clamp(cx, g.w), clamp(cy, g.h)];
}

const clamp = (v: number, n: number) => Math.max(0, Math.min(n - 1, v));

/** The pixels on a straight line from a to b, both ends included. */
export function straightPx(a: Px, b: Px): Px[] {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))));
  const out: Px[] = [];
  for (let i = 0; i <= n; i++) {
    out.push([
      Math.round(a[0] + ((b[0] - a[0]) * i) / n),
      Math.round(a[1] + ((b[1] - a[1]) * i) / n),
    ]);
  }
  return out;
}

/** The most pixels a window may hold: beyond it the way is straight (and the pointer was flung). */
export const LARGEST_WINDOW = 600_000;

/**
 * The cheapest way from `from` to `to` through the grid, both ends included: Dijkstra over the
 * box round the two ends, `pad` pixels wider on each side, so the line can bow out along an edge.
 */
export function cheapestWay(g: EdgeGrid, from: Px, to: Px, pad = 32): Px[] {
  const a: Px = [clamp(Math.round(from[0]), g.w), clamp(Math.round(from[1]), g.h)];
  const b: Px = [clamp(Math.round(to[0]), g.w), clamp(Math.round(to[1]), g.h)];
  if (a[0] === b[0] && a[1] === b[1]) return [a];
  const x0 = Math.max(0, Math.min(a[0], b[0]) - pad);
  const x1 = Math.min(g.w - 1, Math.max(a[0], b[0]) + pad);
  const y0 = Math.max(0, Math.min(a[1], b[1]) - pad);
  const y1 = Math.min(g.h - 1, Math.max(a[1], b[1]) + pad);
  const W = x1 - x0 + 1;
  const H = y1 - y0 + 1;
  const N = W * H;
  if (N > LARGEST_WINDOW) return straightPx(a, b);
  const dist = new Float32Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const heap = new MinHeap(Math.min(N * 2, 1 << 20));
  const s = (a[1] - y0) * W + (a[0] - x0);
  const t = (b[1] - y0) * W + (b[0] - x0);
  dist[s] = 0;
  heap.push(s, 0);
  while (heap.size > 0) {
    const i = heap.pop();
    if (done[i]) continue;
    done[i] = 1;
    if (i === t) break;
    const x = i % W;
    const y = (i - x) / W;
    for (let k = 0; k < 8; k++) {
      const nx = x + STEPS[k * 3]!;
      const ny = y + STEPS[k * 3 + 1]!;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (done[j]) continue;
      const c = dist[i]! + g.cost[(ny + y0) * g.w + nx + x0]! * STEPS[k * 3 + 2]!;
      if (c < dist[j]!) {
        dist[j] = c;
        prev[j] = i;
        heap.push(j, c);
      }
    }
  }
  if (prev[t] === -1) return straightPx(a, b);
  const out: Px[] = [];
  for (let i = t; i !== -1; i = prev[i]!) {
    out.push([(i % W) + x0, Math.floor(i / W) + y0]);
    if (i === s) break;
  }
  return out.reverse();
}

const STEPS = [
  1,
  0,
  1,
  -1,
  0,
  1,
  0,
  1,
  1,
  0,
  -1,
  1,
  1,
  1,
  Math.SQRT2,
  1,
  -1,
  Math.SQRT2,
  -1,
  1,
  Math.SQRT2,
  -1,
  -1,
  Math.SQRT2,
];

/** A binary heap of indices by cost, growing when it must. */
class MinHeap {
  private idx: Int32Array;
  private key: Float32Array;
  size = 0;
  constructor(cap: number) {
    this.idx = new Int32Array(Math.max(16, cap));
    this.key = new Float32Array(Math.max(16, cap));
  }
  push(i: number, k: number) {
    if (this.size === this.idx.length) {
      const idx = new Int32Array(this.idx.length * 2);
      const key = new Float32Array(this.key.length * 2);
      idx.set(this.idx);
      key.set(this.key);
      this.idx = idx;
      this.key = key;
    }
    let p = this.size++;
    while (p > 0) {
      const q = (p - 1) >> 1;
      if (this.key[q]! <= k) break;
      this.idx[p] = this.idx[q]!;
      this.key[p] = this.key[q]!;
      p = q;
    }
    this.idx[p] = i;
    this.key[p] = k;
  }
  pop(): number {
    const top = this.idx[0]!;
    const n = --this.size;
    const i = this.idx[n]!;
    const k = this.key[n]!;
    let p = 0;
    for (;;) {
      const l = 2 * p + 1;
      if (l >= n) break;
      const r = l + 1;
      const m = r < n && this.key[r]! < this.key[l]! ? r : l;
      if (this.key[m]! >= k) break;
      this.idx[p] = this.idx[m]!;
      this.key[p] = this.key[m]!;
      p = m;
    }
    this.idx[p] = i;
    this.key[p] = k;
    return top;
  }
}

/** Douglas–Peucker on an open line: fewer points, none more than `eps` off the line kept. */
export function simplifyLine(p: readonly Px[], eps: number): Px[] {
  if (p.length < 3) return [...p];
  const keep = new Uint8Array(p.length);
  keep[0] = 1;
  keep[p.length - 1] = 1;
  const stack: [number, number][] = [[0, p.length - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = p[a]!;
    const [bx, by] = p[b]!;
    const dx = bx - ax;
    const dy = by - ay;
    const l = dx * dx + dy * dy;
    let far = -1;
    let most = eps;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = p[i]!;
      const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
      const d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
      if (d > most) {
        most = d;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return p.filter((_, i) => keep[i]);
}

/** How long, on the screen, the live line may grow before a point is laid down by itself. */
export const SETTLE_AFTER = 72;

/**
 * Where a point is laid down by itself: on a live line longer than `SETTLE_AFTER` (measured on
 * the screen by `length`), the point three fifths of the way along. Null while it is shorter.
 * Behind the pointer the line rarely changes any more, so fixing it there loses nothing.
 */
export function settleAt(screen: readonly [number, number][]): number | null {
  let total = 0;
  for (let i = 1; i < screen.length; i++) {
    total += Math.hypot(screen[i]![0] - screen[i - 1]![0], screen[i]![1] - screen[i - 1]![1]);
  }
  if (total <= SETTLE_AFTER || screen.length < 3) return null;
  let run = 0;
  for (let i = 1; i < screen.length; i++) {
    run += Math.hypot(screen[i]![0] - screen[i - 1]![0], screen[i]![1] - screen[i - 1]![1]);
    if (run >= total * 0.6) return Math.min(i, screen.length - 2);
  }
  return null;
}
