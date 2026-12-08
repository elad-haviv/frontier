import { describe, expect, it } from "vitest";
import { imagePoint, imageUV, turnAbout } from "../src/turn.js";

describe("turned images", () => {
  it("turns clockwise on a flat map, y down", () => {
    const [x, y] = turnAbout("flat", [0, 0], [0, -10], 90);
    expect(x).toBeCloseTo(10);
    expect(y).toBeCloseTo(0);
  });

  it("turns clockwise on a sphere: north goes east", () => {
    const [lon, lat] = turnAbout("sphere", [20, 0], [20, 10], 90);
    expect(lon).toBeCloseTo(30);
    expect(lat).toBeCloseTo(0);
  });

  it("keeps longitudes near the centre across the 180th meridian", () => {
    const [lon] = turnAbout("sphere", [179, 0], [179, 5], 90);
    expect(lon).toBeCloseTo(184);
  });

  it("finds a point of an image again from its place", () => {
    for (const kind of ["flat", "sphere"] as const) {
      const image = { extent: [10, 20, 40, 50] as [number, number, number, number], rotate: 33 };
      const p = imagePoint(kind, image, 0.2, 0.7);
      const [u, v] = imageUV(kind, image, p);
      expect(u).toBeCloseTo(0.2);
      expect(v).toBeCloseTo(0.7);
    }
  });

  it("leaves an image that is not turned where its extent says", () => {
    expect(imagePoint("flat", { extent: [0, 0, 100, 50] }, 1, 1)).toEqual([100, 50]);
    expect(imagePoint("sphere", { extent: [0, -10, 20, 10] }, 0, 0)).toEqual([0, 10]);
  });
});
