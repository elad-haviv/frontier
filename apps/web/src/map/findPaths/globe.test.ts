import { describe, expect, it } from "vitest";
import { type Ground, surfaceFor } from "./cost.ts";
import { cellsPx, flatGrid, pxCell, sphereGrid, stepBetween } from "./grid.ts";
import { hoursAlong, search, type Terrain } from "./route.ts";

// A whole globe's plate, 2 pixels a degree: 72 × 36 cells of 10 pixels, 5° a cell.
const PW = 720;
const PH = 360;
const globe = sphereGrid(flatGrid(72, 36, 10), PW, PH, [-180, -90, 180, 90]);
const W = globe.w;
const at = (x: number, y: number) => y * W + x;

function land(paint: (g: Ground) => void = () => {}): Ground {
  const n = globe.w * globe.h;
  const g: Ground = {
    sea: new Uint8Array(n),
    forest: new Uint8Array(n),
    marsh: new Uint8Array(n),
    upland: new Float32Array(n),
    road: new Uint8Array(n),
    river: new Uint8Array(n),
    riverWide: new Uint8Array(n),
  };
  paint(g);
  return g;
}
const terrain = (): Terrain => ({
  grid: globe,
  heights: new Float32Array(globe.w * globe.h),
  kmPerCell: 1,
  rise: 1,
});

describe("a globe's grid", () => {
  it("wraps its columns, so the first and the last are neighbours", () => {
    const out = new Int32Array(8);
    const n = globe.neighbours(at(0, 18), out);
    expect([...out.slice(0, n)]).toContain(at(W - 1, 18));
    expect(stepBetween(globe, at(0, 18), at(W - 1, 18))).toBeCloseTo(
      stepBetween(globe, at(0, 18), at(1, 18)),
    );
  });

  it("makes an east-west step shorter towards the poles, by the cosine of the latitude", () => {
    // Row 18 is just south of the equator (2.5° S), row 2 at 77.5° N.
    expect(stepBetween(globe, at(10, 18), at(11, 18))).toBeCloseTo(Math.cos((2.5 * Math.PI) / 180));
    expect(stepBetween(globe, at(10, 2), at(11, 2))).toBeCloseTo(Math.cos((77.5 * Math.PI) / 180));
    // North-south steps are the same everywhere.
    expect(stepBetween(globe, at(10, 2), at(10, 3))).toBe(1);
  });

  it("carries a run of cells past the edge instead of jumping across the picture", () => {
    const pts = cellsPx(globe, [at(70, 18), at(71, 18), at(0, 18), at(1, 18)]);
    expect(pts.map((p) => p[0])).toEqual([704.5, 714.5, 724.5, 734.5]);
    // And a point past the edge is in the cell on the other side.
    expect(pxCell(globe, [724.5, 185])).toBe(at(0, 18));
  });
});

describe("a route on a globe", () => {
  it("goes the short way round, across the 180th meridian", () => {
    const t = terrain();
    const s = surfaceFor(land(), "foot", "fast");
    const found = search(t, s, at(68, 18), at(3, 18))!;
    // Seven columns over the edge, not sixty-five back across the plate.
    expect(found.cells.length).toBeLessThan(10);
    expect(found.cells).toContain(at(0, 18));
  });

  it("goes nearer the pole between two places far apart at the same latitude, as a great circle", () => {
    const t = terrain();
    const s = surfaceFor(land(), "foot", "fast");
    // 60° N, 90° apart: the great circle reaches about 67° N.
    const found = search(t, s, at(18, 5), at(36, 5))!;
    const north = Math.min(...found.cells.map((c) => (c / W) | 0));
    expect(north).toBeLessThan(5);
    // And it is quicker than the parallel.
    const parallel = hoursAlong(
      t,
      s,
      Array.from({ length: 19 }, (_, i) => at(18 + i, 5)),
    );
    expect(found.hours).toBeLessThan(parallel);
  });
});
