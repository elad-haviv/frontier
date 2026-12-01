import { describe, expect, it } from "vitest";
import { NOW_X, TL_W, labelWidth, placeLabels, timeTicks, timeX } from "./timeScale.ts";

const U = 13.8e9;

describe("cosmic timeline scale", () => {
  it("puts the universe's start at the left edge, now in the gap, and the far future at the right", () => {
    expect(timeX(U, U)).toBeCloseTo(0, 6);
    expect(timeX(0, U)).toBe(NOW_X);
    expect(timeX(-1e10, U)).toBeCloseTo(350, 6);
    expect(timeX(-1e12, U)).toBeLessThanOrEqual(350);
  });

  it("is monotonic: later is further right", () => {
    const ys = [U, 1e9, 1e6, 1e3, 10, 1, 0, -1, -1e3, -1e9];
    const xs = ys.map((y) => timeX(y, U));
    for (let i = 1; i < xs.length; i++) expect(xs[i]!).toBeGreaterThan(xs[i - 1]!);
  });

  it("gives the world's recent history room: 10,000 years ago is well to the left of now", () => {
    expect(NOW_X - timeX(1e4, U)).toBeGreaterThan(60);
  });

  it("writes the ticks out in full and keeps a billion years, now and a billion years ahead on a phone", () => {
    const ticks = timeTicks(U);
    const labels = ticks.map((t) => t.label);
    expect(labels).toEqual([
      "1 billion years ago",
      "1 million years ago",
      "1,000 years ago",
      "now",
      "in 1,000 years",
      "in 1 million years",
      "in 1 billion years",
    ]);
    expect(ticks.filter((t) => !t.minor).map((t) => t.label)).toEqual([
      "1 billion years ago",
      "now",
      "in 1 billion years",
    ]);
  });

  it("stacks event names in rows so that none overlaps another in its row", () => {
    const items = [100, 104, 108, 112, 300].map((x) => ({
      x,
      width: labelWidth("A long name", 6),
    }));
    const rows = placeLabels(items);
    expect(rows[0]).toBe(0);
    expect(rows[1]).toBe(1);
    expect(rows[4]).toBe(0);
    for (const r of rows) expect(r).toBeLessThan(4);
    // Inside the view even at the edges.
    expect(placeLabels([{ x: 0, width: 40 }], 4, TL_W)).toEqual([0]);
  });
});
