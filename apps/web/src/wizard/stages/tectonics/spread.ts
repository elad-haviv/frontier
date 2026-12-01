/**
 * Small field helpers for the tectonics stage: distances over the grid, and splatting a value
 * around a cell. Distances are kept in Float64 and compared as they are (no Float32 ties).
 */
import { type Grid } from "../../core/grid.ts";

/** Arc distance (radians) to the nearest `source` cell, up to `limit` (Infinity beyond). */
export function distanceFrom(
  grid: Grid,
  source: Uint8Array | ((i: number) => boolean),
  limit: number,
): Float64Array {
  const n = grid.count;
  const dist = new Float64Array(n).fill(Infinity);
  const is = typeof source === "function" ? source : (i: number) => source[i] === 1;
  const hk: number[] = [];
  const hv: number[] = [];
  const push = (k: number, v: number) => {
    let i = hk.length;
    hk.push(k);
    hv.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hk[p]! <= k) break;
      hk[i] = hk[p]!;
      hv[i] = hv[p]!;
      i = p;
    }
    hk[i] = k;
    hv[i] = v;
  };
  const pop = (): void => {
    const k = hk.pop()!;
    const v = hv.pop()!;
    const size = hk.length;
    if (size === 0) return;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= size) break;
      if (c + 1 < size && hk[c + 1]! < hk[c]!) c++;
      if (hk[c]! >= k) break;
      hk[i] = hk[c]!;
      hv[i] = hv[c]!;
      i = c;
    }
    hk[i] = k;
    hv[i] = v;
  };
  for (let i = 0; i < n; i++) {
    if (is(i)) {
      dist[i] = 0;
      push(0, i);
    }
  }
  while (hk.length > 0) {
    const d = hk[0]!;
    const i = hv[0]!;
    pop();
    if (d > dist[i]!) continue;
    for (let k = 0; k < 8; k++) {
      const j = grid.nbr8[i * 8 + k]!;
      if (j === i) continue;
      const step = Math.hypot(
        grid.x[i]! - grid.x[j]!,
        grid.y[i]! - grid.y[j]!,
        grid.z[i]! - grid.z[j]!,
      );
      const nd = d + step;
      if (nd < dist[j]! && nd <= limit) {
        dist[j] = nd;
        push(nd, j);
      }
    }
  }
  return dist;
}

/** A bell, 1 at the middle and 0 at `radius`. */
export const bell = (d: number, radius: number): number => {
  if (d >= radius) return 0;
  return 0.5 + 0.5 * Math.cos((Math.PI * d) / radius);
};

export interface Splat {
  cell: number;
  value: number;
  /** An extra number carried to the cells this splat wins (an age). */
  tag?: number;
}

/**
 * Spreads each splat's value round its cell out to `radius` radians, keeping at every cell the
 * strongest. `only` limits where it spreads (the same crust as the source, say). Returns the tag
 * of the winning splat per cell when `tags` is given.
 */
export function spreadMax(
  grid: Grid,
  out: Float32Array,
  splats: readonly Splat[],
  radius: number,
  only?: (cell: number, source: number) => boolean,
  tags?: Float32Array,
): void {
  const stamp = new Int32Array(grid.count);
  const cos = Math.cos(radius);
  let mark = 0;
  for (const s of splats) {
    if (s.value <= 0) continue;
    mark++;
    const c = s.cell;
    const cx = grid.x[c]!;
    const cy = grid.y[c]!;
    const cz = grid.z[c]!;
    const queue = [c];
    stamp[c] = mark;
    for (let h = 0; h < queue.length; h++) {
      const i = queue[h]!;
      const d = Math.acos(
        Math.max(-1, Math.min(1, grid.x[i]! * cx + grid.y[i]! * cy + grid.z[i]! * cz)),
      );
      const v = s.value * bell(d, radius);
      if (v > out[i]!) {
        out[i] = v;
        if (tags && s.tag !== undefined) tags[i] = s.tag;
      }
      for (let k = 0; k < 8; k++) {
        const j = grid.nbr8[i * 8 + k]!;
        if (stamp[j] === mark) continue;
        if (grid.x[j]! * cx + grid.y[j]! * cy + grid.z[j]! * cz < cos) continue;
        if (only && !only(j, c)) continue;
        stamp[j] = mark;
        queue.push(j);
      }
    }
  }
}
