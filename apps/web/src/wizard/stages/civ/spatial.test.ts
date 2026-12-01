import { describe, expect, it } from "vitest";
import { type Grid, makeGrid } from "../../core/grid.ts";
import { Scratch, costFrom, shortestPath, spreadFrom } from "./spatial.ts";

/** A line of cells: cell i touches i-1 and i+1; the other six neighbours are the cell itself. */
function chain(n: number): { grid: Grid; edge: Float32Array } {
  const nbr8 = new Int32Array(n * 8);
  const edge = new Float32Array(n * 8).fill(Infinity);
  for (let i = 0; i < n; i++) {
    for (let m = 0; m < 8; m++) nbr8[i * 8 + m] = i;
    if (i > 0) {
      nbr8[i * 8] = i - 1;
      edge[i * 8] = 0.37 + 0.011 * ((i * 7) % 13);
    }
    if (i < n - 1) {
      nbr8[i * 8 + 1] = i + 1;
      edge[i * 8 + 1] = 0.37 + 0.011 * (((i + 1) * 7) % 13);
    }
  }
  return { grid: { count: n, nbr8 } as unknown as Grid, edge };
}

/** Edge costs that are the same in both directions, with values a Float32 cannot hold exactly. */
function symmetricGrid(n: number, scale = 1): { grid: Grid; edge: Float32Array } {
  const grid = makeGrid(n);
  const edge = new Float32Array(grid.count * 8).fill(Infinity);
  const w = (a: number, b: number) => {
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    return scale * (1 + ((((lo * 2654435761 + hi * 40503) >>> 0) % 9973) / 9973) * 3.3);
  };
  for (let i = 0; i < grid.count; i++)
    for (let m = 0; m < 8; m++) {
      const j = grid.nbr8[i * 8 + m]!;
      if (j !== i) edge[i * 8 + m] = w(i, j);
    }
  return { grid, edge };
}

/** Plain double-precision Dijkstra (a quadratic scan) to check the others against. */
function reference(grid: Grid, edge: Float32Array, from: number): Float64Array {
  const d = new Float64Array(grid.count).fill(Infinity);
  const done = new Uint8Array(grid.count);
  d[from] = 0;
  for (;;) {
    let best = -1;
    for (let i = 0; i < grid.count; i++)
      if (!done[i] && d[i]! < Infinity && (best < 0 || d[i]! < d[best]!)) best = i;
    if (best < 0) break;
    done[best] = 1;
    for (let m = 0; m < 8; m++) {
      const e = edge[best * 8 + m]!;
      const j = grid.nbr8[best * 8 + m]!;
      if (e === Infinity || j === best) continue;
      if (d[best]! + e < d[j]!) d[j] = d[best]! + e;
    }
  }
  return d;
}

describe("cost-distance searches", () => {
  it("reach every cell of a 200-cell chain, from either end", () => {
    const { grid, edge } = chain(200);
    const scratch = new Scratch(grid);
    for (const [from, last] of [
      [0, 199],
      [199, 0],
    ] as const) {
      const step = from < last ? 1 : -1;
      for (let to = from + step; to !== last + step; to += step) {
        const p = shortestPath(grid, edge, from, to, scratch);
        expect(p, `${from} to ${to}`).not.toBeNull();
        expect(p!.path.length).toBe(Math.abs(to - from) + 1);
      }
      const all = costFrom(grid, edge, from, scratch, Infinity);
      expect(Array.from(all).filter((v) => v === Infinity)).toHaveLength(0);
      const field = spreadFrom(grid, edge, [{ cell: from, reach: 1, label: 0 }], scratch, Infinity);
      expect(Array.from(field.label).filter((v) => v === -1)).toHaveLength(0);
    }
  });

  it.each([1, 0.037, 211.3])(
    "give the same cost in both directions on symmetric edges, and the true cost (scale %s)",
    (scale) => {
      const { grid, edge } = symmetricGrid(10, scale);
      const scratch = new Scratch(grid);
      const from = 3;
      const ref = reference(grid, edge, from);
      const all = costFrom(grid, edge, from, scratch, Infinity);
      let checked = 0;
      for (let to = 0; to < grid.count; to += 7) {
        if (to === from) continue;
        const ab = shortestPath(grid, edge, from, to, scratch);
        const ba = shortestPath(grid, edge, to, from, scratch);
        expect(ab, `${from} to ${to}`).not.toBeNull();
        expect(ba).not.toBeNull();
        const tol = 1e-6 + ref[to]! * 2e-6;
        expect(Math.abs(ab!.cost - ba!.cost)).toBeLessThan(tol);
        expect(Math.abs(ab!.cost - ref[to]!)).toBeLessThan(tol);
        expect(Math.abs(all[to]! - ref[to]!)).toBeLessThan(tol);
        checked++;
      }
      expect(checked).toBeGreaterThan(10);
      const field = spreadFrom(grid, edge, [{ cell: from, reach: 2, label: 5 }], scratch, Infinity);
      for (let i = 0; i < grid.count; i++) {
        expect(field.label[i]).toBe(5);
        expect(Math.abs(field.cost[i]! - ref[i]!)).toBeLessThan(1e-6 + ref[i]! * 2e-6);
      }
    },
  );
});
