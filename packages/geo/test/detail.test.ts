import { describe, expect, it } from "vitest";
import {
  dropOrder,
  fewer,
  keptMask,
  more,
  type Position,
  roughen,
  seedNumber,
} from "../src/index.js";

/** A wiggly island: a circle with bumps, `n` points. */
function island(n: number): Position[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const r = 100 * (1 + 0.2 * Math.sin(5 * a) + 0.03 * Math.sin(41 * a));
    return [r * Math.cos(a), r * Math.sin(a)];
  });
}

describe("fewer points (stage 61)", () => {
  it("keeps the points that matter most, as the same positions", () => {
    const pts = island(200);
    const order = dropOrder("flat", { points: pts, closed: true });
    expect(order.length).toBe(197);
    const kept = fewer(pts, keptMask(pts.length, order, 40));
    expect(kept.length).toBe(40);
    for (const p of kept) expect(pts).toContain(p);
    // The five big bumps survive: the kept outline still reaches out to about 120.
    expect(Math.max(...kept.map((p) => Math.hypot(p[0], p[1])))).toBeGreaterThan(115);
  });

  it("never takes a path's ends or pinned points, nor goes below the fewest", () => {
    const pts: Position[] = Array.from({ length: 50 }, (_, i) => [i, Math.sin(i / 3)]);
    const order = dropOrder("flat", { points: pts, closed: false, pinned: new Set([20]) });
    expect(order).not.toContain(0);
    expect(order).not.toContain(49);
    expect(order).not.toContain(20);
    const kept = fewer(pts, keptMask(50, order, 2));
    expect(kept).toEqual([pts[0], pts[20], pts[49]]);
  });

  it("works on a globe across the date line", () => {
    const pts: Position[] = [];
    for (let i = 0; i < 60; i++) pts.push([170 + i * 0.4, 10 + Math.sin(i) * 0.05]);
    const order = dropOrder("sphere", { points: pts, closed: false });
    const kept = fewer(pts, keptMask(60, order, 5));
    expect(kept.length).toBe(5);
  });
});

describe("more points (stage 61)", () => {
  const square: Position[] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];

  it("puts new points on the straight sides, keeping the shape", () => {
    const { points } = more("flat", { points: square, closed: true }, 12, "keep", false);
    expect(points.length).toBe(12);
    expect(points[0]).toBe(square[0]);
    for (const [x, y] of points) expect(x === 0 || x === 10 || y === 0 || y === 10).toBe(true);
  });

  it("rounds a square off when asked", () => {
    const { points } = more("flat", { points: square, closed: true }, 16, "round", false);
    expect(points.length).toBe(16);
    // A point off the sides: the curve bulges past the square's edge between corners.
    expect(points.some(([x, y]) => x < -0.1 || y < -0.1 || x > 10.1 || y > 10.1)).toBe(true);
  });

  it("keeps pinned points pinned at their new places", () => {
    const line: Position[] = [
      [0, 0],
      [10, 0],
      [20, 0],
    ];
    const { points, pinned } = more(
      "flat",
      { points: line, closed: false, pinned: new Set([1]) },
      9,
      "keep",
      false,
    );
    expect(points.length).toBe(9);
    expect(points[[...pinned][0]!]).toBe(line[1]);
  });

  it("on a globe, new points lie between their neighbours", () => {
    const line: Position[] = [
      [179, 0],
      [-179, 0],
    ];
    const { points } = more("sphere", { points: line, closed: false }, 3, "keep", false);
    expect(points[1]![0]).toBeCloseTo(180, 5);
    expect(points[1]![1]).toBeCloseTo(0, 5);
  });
});

describe("rough (stage 61)", () => {
  const line: Position[] = Array.from({ length: 200 }, (_, i) => [i, 0]);
  const rough = { far: 0.6, scale: 0.4, seed: "saltmarsh" };

  it("moves the points sideways, the same way for the same seed", () => {
    const a = roughen("flat", { points: line, closed: false }, rough);
    const b = roughen("flat", { points: line, closed: false }, rough);
    expect(a).toEqual(b);
    expect(a.some(([, y]) => Math.abs(y) > 1)).toBe(true);
    expect(a.every(([x], i) => x === line[i]![0])).toBe(true);
    // The ends stay.
    expect(a[0]).toBe(line[0]);
    expect(a[199]).toBe(line[199]);
    const c = roughen("flat", { points: line, closed: false }, { ...rough, seed: "other" });
    expect(c).not.toEqual(a);
  });

  it("goes further with far, and bends more often when spiky", () => {
    const turns = (p: Position[]) => {
      let k = 0;
      for (let i = 2; i < p.length; i++) {
        const d1 = p[i - 1]![1] - p[i - 2]![1];
        const d2 = p[i]![1] - p[i - 1]![1];
        if (d1 * d2 < 0) k++;
      }
      return k;
    };
    const near = roughen("flat", { points: line, closed: false }, { ...rough, far: 0.2 });
    const far = roughen("flat", { points: line, closed: false }, { ...rough, far: 1 });
    const most = (p: Position[]) => Math.max(...p.map(([, y]) => Math.abs(y)));
    expect(most(far)).toBeGreaterThan(most(near) * 3);
    const smooth = roughen("flat", { points: line, closed: false }, { ...rough, scale: 0 });
    const spiky = roughen("flat", { points: line, closed: false }, { ...rough, scale: 1 });
    expect(turns(spiky)).toBeGreaterThan(turns(smooth) * 2);
  });

  it("gives a number for any seed text", () => {
    expect(seedNumber("a")).not.toBe(seedNumber("b"));
    expect(seedNumber("")).toBeGreaterThan(0);
  });
});
