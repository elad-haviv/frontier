import { describe, expect, it } from "vitest";
import type { LabPicture } from "./findAreas/lab.ts";
import {
  cheapestWay,
  edgeGrid,
  settleAt,
  simplifyLine,
  straightPx,
  strongestNear,
} from "./magnetic.ts";

/** A picture of paper with a dark ring of ink round its middle, `r` pixels out. */
function ringPicture(w: number, h: number, r: number): LabPicture {
  const n = w * h;
  const L = new Float32Array(n).fill(92);
  const A = new Float32Array(n);
  const B = new Float32Array(n).fill(12);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - w / 2, y - h / 2);
      if (Math.abs(d - r) < 1.5) L[y * w + x] = 20;
    }
  }
  return { w, h, L, A, B };
}

describe("the magnetic lasso", () => {
  const g = edgeGrid(ringPicture(120, 120, 40));
  const onRing = ([x, y]: [number, number]) => Math.abs(Math.hypot(x - 60, y - 60) - 40);

  it("finds the ink as the strongest edge", () => {
    let most = 0;
    for (let i = 0; i < g.edge.length; i++) most = Math.max(most, g.edge[i]!);
    expect(most).toBeCloseTo(1, 5);
    // On paper far from the ring there is no edge.
    expect(g.edge[5 * 120 + 5]).toBeLessThan(0.05);
  });

  it("moves the pointer to the edge within reach, and leaves it alone with none near", () => {
    const stuck = strongestNear(g, [60 + 46, 60], 10);
    expect(onRing(stuck)).toBeLessThan(3);
    expect(strongestNear(g, [8, 8], 6)).toEqual([8, 8]);
  });

  it("follows the ring between two points rather than cutting across", () => {
    const from: [number, number] = [100, 60];
    const to: [number, number] = [60, 100];
    const way = cheapestWay(g, from, to);
    expect(way[0]).toEqual(from);
    expect(way[way.length - 1]).toEqual(to);
    const off = Math.max(...way.map(onRing));
    expect(off).toBeLessThan(3.5);
    // A straight line would cut the corner by about 12 pixels.
    expect(Math.max(...straightPx(from, to).map(onRing))).toBeGreaterThan(10);
  });

  it("goes straight when the window would be too large", () => {
    const big = edgeGrid({
      w: 1000,
      h: 1000,
      L: new Float32Array(1e6).fill(50),
      A: new Float32Array(1e6),
      B: new Float32Array(1e6),
    });
    expect(cheapestWay(big, [0, 0], [999, 999]).length).toBe(1000);
  });

  it("keeps few points of a straight run", () => {
    const line = straightPx([0, 0], [50, 20]);
    expect(simplifyLine(line, 1)).toEqual([
      [0, 0],
      [50, 20],
    ]);
  });

  it("lays a point down by itself once the live line is long", () => {
    expect(
      settleAt([
        [0, 0],
        [30, 0],
        [60, 0],
      ]),
    ).toBeNull();
    const long = Array.from({ length: 11 }, (_, i): [number, number] => [i * 10, 0]);
    expect(settleAt(long)).toBe(6);
  });
});
