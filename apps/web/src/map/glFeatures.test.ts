import type { Point, Position } from "@frontier/geo";
import { describe, expect, it } from "vitest";
import { flatTriangles, globeTriangles, rgbaOf, trianglesOf, wholeInView } from "./glFeatures.ts";

/** The area of the triangles, summed. */
const covered = (points: readonly Point[], triangles: readonly number[]) => {
  let sum = 0;
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = [
      points[triangles[i]!]!,
      points[triangles[i + 1]!]!,
      points[triangles[i + 2]!]!,
    ];
    sum += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
  }
  return sum;
};

describe("WebGL features (stage 59, part C)", () => {
  it("reads hex colours, with alpha and opacity, and nothing else", () => {
    expect(rgbaOf("#ff8000")).toEqual([1, 128 / 255, 0, 1]);
    expect(rgbaOf("#00000080", 0.5)).toEqual([0, 0, 0, (128 / 255) * 0.5]);
    expect(rgbaOf("red")).toBeNull();
    expect(rgbaOf("rgb(1, 2, 3)")).toBeNull();
  });

  it("cuts a concave ring into triangles that cover it exactly", () => {
    // An L shape of area 3.
    const ring: Point[] = [
      [0, 0],
      [2, 0],
      [2, 1],
      [1, 1],
      [1, 2],
      [0, 2],
      [0, 0],
    ];
    expect(covered(ring, trianglesOf(ring))).toBeCloseTo(3);
  });

  it("keeps a flat ring's triangles with the ring", () => {
    const ring: Position[] = [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
      [0, 0],
    ];
    expect(flatTriangles(ring)).toBe(flatTriangles(ring));
    expect(covered(ring as Point[], flatTriangles(ring))).toBeCloseTo(16);
  });

  it("makes a globe ring's triangles only when it reaches less than a quarter of the way round", () => {
    const small: Position[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ];
    const triangles = globeTriangles(small)!;
    expect(triangles.length).toBe(2 * 3);
    expect(globeTriangles(small)).toBe(triangles);
    const band: Position[] = [
      [-170, 0],
      [-60, 0],
      [60, 0],
      [170, 0],
      [170, 10],
      [-170, 10],
      [-170, 0],
    ];
    expect(globeTriangles(band)).toBeNull();
  });

  it("tells a ring wholly on the side of the ball in view", () => {
    const small: Position[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ];
    expect(wholeInView(small, 5, 5)).toBe(true);
    expect(wholeInView(small, 75, 0)).toBe(true);
    expect(wholeInView(small, 90, 0)).toBe(false);
    expect(wholeInView(small, 180, 0)).toBe(false);
  });
});
