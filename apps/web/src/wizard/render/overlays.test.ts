import { describe, expect, it } from "vitest";
import { makeGrid } from "../core/grid.ts";
import type { Feature } from "../core/worldState.ts";
import { featurePoints, graticule, riverPolylines, windArrows } from "./overlays.ts";

describe("windArrows", () => {
  const grid = makeGrid(16);
  const u = new Float32Array(grid.count).fill(5);
  const v = new Float32Array(grid.count);

  it("spaces arrows evenly and points them east", () => {
    const arrows = windArrows(grid, u, v, 15);
    expect(arrows.length).toBeGreaterThan(100);
    expect(arrows.length).toBeLessThan(600);
    for (const a of arrows) {
      expect(Math.hypot(...a.position)).toBeCloseTo(1, 6);
      expect(Math.hypot(...a.direction)).toBeCloseTo(1, 6);
      // Tangent to the sphere.
      const d =
        a.position[0] * a.direction[0] +
        a.position[1] * a.direction[1] +
        a.position[2] * a.direction[2];
      expect(Math.abs(d)).toBeLessThan(1e-6);
      expect(a.speed).toBeCloseTo(5);
      expect(a.direction[1]).toBeCloseTo(0, 6);
    }
    const dense = windArrows(grid, u, v, 8);
    expect(dense.length).toBeGreaterThan(arrows.length * 2);
  });

  it("points north for a northward wind", () => {
    const arrows = windArrows(
      grid,
      new Float32Array(grid.count),
      new Float32Array(grid.count).fill(3),
      30,
    );
    for (const a of arrows) expect(a.direction[1]).toBeGreaterThan(0);
  });
});

const path = (id: string, kind: string, flow: number): Feature => ({
  id,
  kind,
  stage: "water",
  geom: "path",
  props: { flow },
  points: [
    [0, 0, 1],
    [0.1, 0, 0.995],
    [0.2, 0, 0.98],
  ],
});

describe("riverPolylines and featurePoints", () => {
  const features: Feature[] = [
    path("r1", "river", 10),
    path("r2", "river", 500),
    path("c1", "coastline", 999),
    { id: "p1", kind: "peak", stage: "height", geom: "point", props: {}, position: [0, 1, 0] },
    {
      id: "l1",
      kind: "lake",
      stage: "water",
      geom: "point",
      props: { name: "x" },
      position: [1, 0, 0],
    },
    {
      id: "l2",
      kind: "lake",
      stage: "water",
      geom: "polygon",
      props: {},
      rings: [
        [
          [1, 0, 0],
          [0, 0, 1],
          [0, 1, 0],
        ],
      ],
    },
  ];

  it("filters rivers by flow", () => {
    expect(riverPolylines(features, 0).map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(riverPolylines(features, 100).map((r) => r.id)).toEqual(["r2"]);
  });

  it("gives one marker per feature of the kinds asked for", () => {
    expect(featurePoints(features, ["peak"]).map((f) => f.id)).toEqual(["p1"]);
    const lakes = featurePoints(features, ["lake"]);
    expect(lakes.map((f) => f.id)).toEqual(["l1", "l2"]);
    expect(Math.hypot(...lakes[1]!.position)).toBeCloseTo(1, 6);
  });
});

describe("graticule", () => {
  it("makes parallels and meridians", () => {
    const g = graticule(30);
    expect(g.filter((l) => l.kind === "parallel")).toHaveLength(5);
    expect(g.filter((l) => l.kind === "meridian")).toHaveLength(12);
    expect(
      g
        .filter((l) => l.major)
        .map((l) => l.kind)
        .sort(),
    ).toEqual(["meridian", "parallel"]);
    for (const l of g) for (const p of l.points) expect(Math.hypot(...p)).toBeCloseTo(1, 6);
  });
});
