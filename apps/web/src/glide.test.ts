import { describe, expect, it } from "vitest";
import { between, inView } from "./glide.ts";

describe("the way between two cameras", () => {
  it("starts and ends where it should, for a pan and for a zoom", () => {
    for (const b of [
      { x: 300, y: 40, k: 1 },
      { x: 300, y: 40, k: 4 },
    ]) {
      const a = { x: 0, y: 0, k: 1 };
      const way = between(a, b, 800, 600);
      expect(way.at(0)).toEqual(a);
      expect(way.at(1)).toEqual(b);
      expect(way.ms).toBeGreaterThanOrEqual(220);
      expect(way.ms).toBeLessThanOrEqual(320);
    }
  });

  it("keeps one point of the picture still while it zooms", () => {
    const way = between({ x: 0, y: 0, k: 1 }, { x: 30, y: 0, k: 4 }, 800, 600);
    // The point that is at the same place on the screen in both views.
    const p = 40;
    for (const t of [0.2, 0.5, 0.9]) {
      const c = way.at(t);
      expect((p - c.x) * c.k).toBeCloseTo(40);
    }
  });

  it("jumps where it is too far to follow, or there is nowhere to go", () => {
    const a = { x: 0, y: 0, k: 1 };
    expect(between(a, { x: 5000, y: 0, k: 1 }, 800, 600).ms).toBe(0);
    expect(between(a, { x: 0, y: 0, k: 100 }, 800, 600).ms).toBe(0);
    expect(between(a, { ...a }, 800, 600).ms).toBe(0);
  });
});

it("a point near the edge is not comfortably in view", () => {
  expect(inView(400, 300, 800, 600)).toBe(true);
  expect(inView(20, 300, 800, 600)).toBe(false);
  expect(inView(400, 590, 800, 600)).toBe(false);
});
