import { describe, expect, it } from "vitest";
import { pullWeight, sizeAbout } from "../src/reshape.js";

describe("sizing about a point", () => {
  it("scales across and down on a flat map", () => {
    expect(sizeAbout("flat", [10, 10], [20, 30], 2, 0.5)).toEqual([30, 20]);
    expect(sizeAbout("flat", [10, 10], [20, 30], -1, 1)).toEqual([0, 30]);
  });

  it("keeps the bearing and scales the distance on a sphere", () => {
    const [lon, lat] = sizeAbout("sphere", [0, 0], [10, 0], 2, 2);
    expect(lon).toBeCloseTo(20);
    expect(lat).toBeCloseTo(0);
    const [lon2, lat2] = sizeAbout("sphere", [0, 0], [0, 10], 0.5, 0.5);
    expect(lon2).toBeCloseTo(0);
    expect(lat2).toBeCloseTo(5);
  });

  it("stretches only across the screen, as the screen is turned", () => {
    // North up: across is east, so a point north stays.
    const north = sizeAbout("sphere", [0, 0], [0, 10], 3, 1);
    expect(north[0]).toBeCloseTo(0);
    expect(north[1]).toBeCloseTo(10);
    // The screen's up is east: across is south, and a point east (up) stays.
    const east = sizeAbout("sphere", [0, 0], [10, 0], 3, 1, 90);
    expect(east[0]).toBeCloseTo(10);
    expect(east[1]).toBeCloseTo(0);
    const north2 = sizeAbout("sphere", [0, 0], [0, 10], 2, 1, 90);
    expect(north2[1]).toBeCloseTo(20);
  });

  it("flips across the centre on a sphere, and leaves the centre where it is", () => {
    const [lon, lat] = sizeAbout("sphere", [40, 0], [45, 0], -1, 1);
    expect(lon).toBeCloseTo(35);
    expect(lat).toBeCloseTo(0);
    expect(sizeAbout("sphere", [40, 0], [40, 0], 3, 3)).toEqual([40, 0]);
  });

  it("goes no further than the far side, and keeps longitudes by the centre", () => {
    const far = sizeAbout("sphere", [0, 0], [90, 0], 5, 5);
    expect(Math.abs(far[0])).toBeCloseTo(180);
    const [lon] = sizeAbout("sphere", [179, 0], [181, 0], 2, 2);
    expect(lon).toBeCloseTo(183);
  });
});

describe("pull neighbours", () => {
  it("is whole at the point, nothing at the reach, and smooth between", () => {
    expect(pullWeight(0, 10)).toBe(1);
    expect(pullWeight(10, 10)).toBe(0);
    expect(pullWeight(20, 10)).toBe(0);
    expect(pullWeight(5, 10)).toBeCloseTo(0.5);
    expect(pullWeight(1, 0)).toBe(0);
  });
});
