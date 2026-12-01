/**
 * Cost-distance on the grid: a binary heap, a multi-source Dijkstra with a reach per source (how
 * territory spreads), and a one-pair shortest path (roads, sea lanes, army marches). Costs are
 * kilometres of effort, taken from a precomputed per-edge array (`count * 8`, Infinity where an edge
 * cannot be crossed), so mountains, seas and rivers are all just numbers in that array.
 *
 * The costs are kept in Float32Arrays, so every candidate cost is rounded to Float32 before it is
 * compared, stored and pushed. A heap key left as a full double and compared with a stored float is
 * "greater" about half the time, and the cell is then never searched from; a candidate compared
 * unrounded can be "better" than the stored value yet store as the same number, and be pushed again
 * for ever.
 */
import { type Grid } from "../../core/grid.ts";

/** A min-heap of (key, id) pairs with lazy deletion (stale entries are skipped by the caller). */
export class MinHeap {
  private keys: Float64Array;
  private ids: Int32Array;
  size = 0;
  constructor(capacity = 1024) {
    this.keys = new Float64Array(capacity);
    this.ids = new Int32Array(capacity);
  }
  clear(): void {
    this.size = 0;
  }
  push(key: number, id: number): void {
    if (this.size === this.keys.length) {
      const k = new Float64Array(this.size * 2);
      k.set(this.keys);
      this.keys = k;
      const d = new Int32Array(this.size * 2);
      d.set(this.ids);
      this.ids = d;
    }
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p]! <= key) break;
      this.keys[i] = this.keys[p]!;
      this.ids[i] = this.ids[p]!;
      i = p;
    }
    this.keys[i] = key;
    this.ids[i] = id;
  }
  /** Removes the smallest; read it with `topKey` / `topId` first. */
  get topKey(): number {
    return this.keys[0]!;
  }
  get topId(): number {
    return this.ids[0]!;
  }
  pop(): void {
    const n = --this.size;
    if (n <= 0) return;
    const key = this.keys[n]!;
    const id = this.ids[n]!;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && this.keys[c + 1]! < this.keys[c]!) c++;
      if (this.keys[c]! >= key) break;
      this.keys[i] = this.keys[c]!;
      this.ids[i] = this.ids[c]!;
      i = c;
    }
    this.keys[i] = key;
    this.ids[i] = id;
  }
}

export interface Source {
  cell: number;
  /** The reach: a cell is taken while its cost from this source divided by `reach` is at most `maxKey`. */
  reach: number;
  /** Index handed back in `label`. */
  label: number;
}

export interface FieldResult {
  /** cost / reach of the best source, Infinity where none got there. */
  key: Float32Array;
  /** The `label` of the best source, -1 where none. */
  label: Int32Array;
  /** The raw cost from that source in km. */
  cost: Float32Array;
}

/** Reusable buffers for the searches (one per simulation). */
export class Scratch {
  readonly heap = new MinHeap(1 << 14);
  readonly key: Float32Array;
  readonly label: Int32Array;
  readonly cost: Float32Array;
  readonly prev: Int32Array;
  constructor(readonly grid: Grid) {
    this.key = new Float32Array(grid.count);
    this.label = new Int32Array(grid.count);
    this.cost = new Float32Array(grid.count);
    this.prev = new Int32Array(grid.count);
  }
}

/**
 * Every source spreads outward at once; each cell goes to the source it is cheapest to reach
 * relative to that source's reach. Cells whose best key is above `maxKey` stay unclaimed. Returns
 * fresh arrays (callers keep them).
 */
export function spreadFrom(
  grid: Grid,
  edge: Float32Array,
  sources: readonly Source[],
  scratch: Scratch,
  maxKey: number,
): FieldResult {
  const n = grid.count;
  const key = new Float32Array(n).fill(Infinity);
  const label = new Int32Array(n).fill(-1);
  const cost = new Float32Array(n).fill(Infinity);
  const heap = scratch.heap;
  heap.clear();
  for (const s of sources) {
    if (s.reach <= 0) continue;
    if (label[s.cell] === -1) {
      key[s.cell] = 0;
      label[s.cell] = s.label;
      cost[s.cell] = 0;
      heap.push(0, s.cell);
    }
  }
  // Source reach by label for the inner loop.
  const reachOf = new Map<number, number>();
  for (const s of sources) reachOf.set(s.label, s.reach);
  const nbr = grid.nbr8;
  while (heap.size > 0) {
    const k = heap.topKey;
    const i = heap.topId;
    heap.pop();
    if (k > key[i]!) continue;
    const lab = label[i]!;
    const reach = reachOf.get(lab)!;
    const ci = cost[i]!;
    for (let m = 0; m < 8; m++) {
      const e = edge[i * 8 + m]!;
      if (e === Infinity) continue;
      const j = nbr[i * 8 + m]!;
      if (j === i) continue;
      // Round to what the arrays hold before comparing, so a better value is a different stored one.
      const cj = Math.fround(ci + e);
      const kj = Math.fround(cj / reach);
      if (kj > maxKey || kj >= key[j]!) continue;
      key[j] = kj;
      label[j] = lab;
      cost[j] = cj;
      heap.push(kj, j);
    }
  }
  return { key, label, cost };
}

/**
 * The cheapest way from one cell to another (cells in order, both ends included), or null if there
 * is none within `maxCost`. Uses the scratch buffers.
 */
export function shortestPath(
  grid: Grid,
  edge: Float32Array,
  from: number,
  to: number,
  scratch: Scratch,
  maxCost = Infinity,
): { path: number[]; cost: number } | null {
  if (from === to) return { path: [from], cost: 0 };
  const { cost, prev, heap } = scratch;
  cost.fill(Infinity);
  prev.fill(-1);
  heap.clear();
  cost[from] = 0;
  heap.push(0, from);
  const nbr = grid.nbr8;
  while (heap.size > 0) {
    const k = heap.topKey;
    const i = heap.topId;
    heap.pop();
    if (k > cost[i]!) continue;
    if (i === to) break;
    if (k > maxCost) return null;
    for (let m = 0; m < 8; m++) {
      const e = edge[i * 8 + m]!;
      if (e === Infinity) continue;
      const j = nbr[i * 8 + m]!;
      if (j === i) continue;
      const c = Math.fround(k + e);
      if (c >= cost[j]! || c > maxCost) continue;
      cost[j] = c;
      prev[j] = i;
      heap.push(c, j);
    }
  }
  if (cost[to]! === Infinity) return null;
  const path: number[] = [];
  for (let c = to; c !== -1; c = prev[c]!) path.push(c);
  path.reverse();
  return { path, cost: cost[to]! };
}

/** Cost from one cell to every cell within `maxCost` (a fresh array, Infinity elsewhere). */
export function costFrom(
  grid: Grid,
  edge: Float32Array,
  from: number,
  scratch: Scratch,
  maxCost: number,
): Float32Array {
  const out = new Float32Array(grid.count).fill(Infinity);
  const heap = scratch.heap;
  heap.clear();
  out[from] = 0;
  heap.push(0, from);
  const nbr = grid.nbr8;
  while (heap.size > 0) {
    const k = heap.topKey;
    const i = heap.topId;
    heap.pop();
    if (k > out[i]!) continue;
    for (let m = 0; m < 8; m++) {
      const e = edge[i * 8 + m]!;
      if (e === Infinity) continue;
      const j = nbr[i * 8 + m]!;
      if (j === i) continue;
      const c = Math.fround(k + e);
      if (c >= out[j]! || c > maxCost) continue;
      out[j] = c;
      heap.push(c, j);
    }
  }
  return out;
}
