import { describe, expect, it } from "vitest";
import { homeAngleDeg, modelY, screenY } from "./mapMath.ts";

describe("space maps: north is up", () => {
  it("a place with y > 0 (north) is drawn above the middle (a smaller screen y)", () => {
    expect(screenY(5)).toBeLessThan(0);
    expect(screenY(-5)).toBeGreaterThan(0);
    expect(modelY(screenY(3.7))).toBeCloseTo(3.7, 12);
  });

  it("dragging home upwards gives an angle of 90 degrees, to the right 0, down 270", () => {
    expect(homeAngleDeg(0, -10)).toBeCloseTo(90, 9);
    expect(homeAngleDeg(10, 0)).toBeCloseTo(0, 9);
    expect(homeAngleDeg(0, 10)).toBeCloseTo(270, 9);
  });
});
