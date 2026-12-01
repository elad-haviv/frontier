import { describe, expect, it } from "vitest";
import {
  curvePoint,
  distToSegment,
  labelAbove,
  labelBox,
  portalCurve,
  portalDot,
  type Pt,
} from "./planesGeometry.ts";

describe("planes diagram: lines avoid planes", () => {
  const a: Pt = [10, 30];
  const b: Pt = [90, 30];

  it("a portal line stays straight when no plane is near it", () => {
    expect(portalCurve(a, b, [[50, 5]], 5).ctrl).toBeNull();
  });

  it("a line through another plane bends away from it, clear of its body and name", () => {
    const mid: Pt = [50, 32];
    const c = portalCurve(a, b, [mid], 5);
    expect(c.ctrl).not.toBeNull();
    // The middle of the curve is more than the plane's radius plus its label away.
    const m = curvePoint(a, b, c, 0.5);
    expect(Math.hypot(m[0] - mid[0], m[1] - mid[1])).toBeGreaterThan(5 + 4);
    // And it bends the other way when the plane lies on the other side.
    const up = portalCurve(a, b, [[50, 28]], 5);
    expect(up.ctrl![1]).toBeGreaterThan(30);
    expect(c.ctrl![1]).toBeLessThan(30);
  });

  it("two portals between the same planes are drawn apart", () => {
    const one = portalCurve(a, b, [], 5, -3).ctrl!;
    const two = portalCurve(a, b, [], 5, 3).ctrl!;
    expect(Math.abs(one[1] - two[1])).toBeGreaterThan(8);
  });

  it("the dot slides along the line when a name is in the way", () => {
    const c = portalCurve(a, b, [], 5);
    const middle = curvePoint(a, b, c, 0.5);
    const box = { x: middle[0] - 4, y: middle[1] - 3, w: 8, h: 6 };
    const p = portalDot(a, b, c, [box]);
    expect(p[0]).not.toBeCloseTo(middle[0], 3);
    expect(distToSegment(p, a, b)).toBeCloseTo(0, 6);
  });

  it("a name goes on the side with fewer lines", () => {
    expect(
      labelAbove(
        [50, 30],
        [
          [10, 50],
          [90, 55],
        ],
      ),
    ).toBe(true);
    expect(labelAbove([50, 30], [[10, 5]])).toBe(false);
    const above = labelBox([50, 30], 5, "This universe", 2, true);
    const below = labelBox([50, 30], 5, "This universe", 2, false);
    expect(above.y + above.h).toBeLessThan(30);
    expect(below.y).toBeGreaterThan(30);
  });
});
