import { describe, expect, it } from "vitest";
import {
  dab,
  distanceGrid,
  fromGreys,
  gridSize,
  heatPixels,
  niceRange,
  rampAt,
  sayValue,
  spreadMarkers,
  toGreys,
  valueAt,
} from "./heat.ts";
import { greyPng, readGreyPng } from "./terrainHints/png.ts";
import type { MapFile } from "@frontier/schema";
import { distanceFrom, fromMarkers, heatFrame, stretchOf, toCell } from "./heatSources.ts";

const range: [number, number] = [0, 100];
const brush = { mode: "raise" as const, radius: 3, strength: 1, softness: 0.5, value: 50 };

describe("heat maps (stage 57)", () => {
  it("keeps values as 16-bit greys and reads them back, in and out of a PNG", async () => {
    const values = new Float32Array([0, 12.5, 50, 99.99, 100, 37.123]);
    const greys = toGreys(values, range);
    const png = await greyPng(greys, 3, 2);
    const read = await readGreyPng(png);
    expect(read).not.toBeNull();
    expect([read!.w, read!.h]).toEqual([3, 2]);
    const back = fromGreys(read!.grey, range);
    for (let i = 0; i < values.length; i++) expect(back[i]).toBeCloseTo(values[i]!, 2);
  });

  it("draws values through a ramp, smooth or in bands", () => {
    expect(rampAt(["#000000", "#ffffff"], 0.5).map(Math.round)).toEqual([128, 128, 128]);
    expect(rampAt(["#000000", "#ffffff"], 0.4, 2)).toEqual([0, 0, 0]);
    expect(rampAt(["#000000", "#ffffff"], 0.6, 2)).toEqual([255, 255, 255]);
    const px = heatPixels(new Float32Array([0, 100]), 2, 1, { ramp: "greys", range });
    expect(Array.from(px)).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
  });

  it("sizes the grid by the map: half the picture, at most 2048 a side; a plate on a globe", () => {
    expect(gridSize({ kind: "flat", width: 1000, height: 500 })).toEqual({ w: 500, h: 250 });
    expect(gridSize({ kind: "flat", width: 8192, height: 4096 })).toEqual({ w: 2048, h: 1024 });
    expect(gridSize({ kind: "sphere" })).toEqual({ w: 2048, h: 1024 });
    expect(gridSize({ kind: "flat", width: 16, height: 8 })).toEqual({ w: 1024, h: 512 });
  });

  it("reads a value between cells", () => {
    const v = new Float32Array([0, 10, 20, 30]);
    expect(valueAt(v, 2, 2, 0.5, 0.5)).toBeCloseTo(15);
    expect(valueAt(v, 2, 2, 0, 0)).toBe(0);
    expect(valueAt(v, 2, 2, 1.2, 0.5)).toBeNull();
  });

  it("raises, lowers, sets, smooths and erases under the brush, within the range", () => {
    const w = 20;
    const v = new Float32Array(w * w).fill(10);
    dab(v, w, w, 10, 10, brush, range);
    expect(v[10 * w + 10]).toBeGreaterThan(10);
    expect(v[0]).toBe(10);
    for (let k = 0; k < 200; k++) dab(v, w, w, 10, 10, brush, range);
    expect(v[10 * w + 10]).toBe(100);
    dab(v, w, w, 10, 10, { ...brush, mode: "set", value: 40 }, range);
    expect(v[10 * w + 10]).toBeCloseTo(40, 0);
    const before = v[10 * w + 12]!;
    dab(v, w, w, 10, 10, { ...brush, mode: "smooth" }, range);
    expect(v[10 * w + 12]).not.toBe(before);
    for (let k = 0; k < 5; k++) dab(v, w, w, 10, 10, { ...brush, mode: "erase" }, range);
    expect(v[10 * w + 10]).toBeCloseTo(0, 1);
    dab(v, w, w, 10, 10, { ...brush, mode: "lower" }, range);
    expect(v[10 * w + 10]).toBe(0);
  });

  it("makes a dab wider east-west on a globe laid flat, and wraps it round", () => {
    const w = 40;
    const v = new Float32Array(w * 10);
    dab(v, w, 10, 1, 5, brush, range, 2, true);
    expect(v[5 * w + 39]).toBeGreaterThan(0);
    expect(v[5 * w + 4]).toBeGreaterThan(0);
    expect(v[1 * w + 1]).toBe(0);
  });

  it("shares a marker's number over its disc", () => {
    const g = spreadMarkers(20, 20, [{ x: 10, y: 10, value: 500 }], 4);
    const total = g.reduce((s, x) => s + x, 0);
    expect(total).toBeCloseTo(500, 1);
    expect(g[10 * 20 + 10]).toBeGreaterThan(g[10 * 20 + 13]!);
    expect(g[0]).toBe(0);
  });

  it("measures the distance from the nearest seed", () => {
    const w = 30;
    const seeds = new Uint8Array(w * w);
    seeds[0] = 1;
    const d = distanceGrid(w, w, seeds);
    expect(d[0]).toBe(0);
    expect(d[10]).toBeCloseTo(10);
    expect(d[20 * w + 20]).toBeGreaterThan(28.28 * 0.97);
    expect(d[20 * w + 20]).toBeLessThan(28.28 * 1.03);
  });

  it("rounds ranges and says values plainly", () => {
    expect(niceRange(3, 487)).toEqual([0, 500]);
    expect(sayValue(912.4, "mm a year")).toBe("912 mm a year");
    expect(sayValue(12345, "people")).toBe("12,350 people");
  });
});

describe("heat map sources (stage 57)", () => {
  const flatMap = {
    space: { kind: "flat", width: 1000, height: 500, scale: null, unit: "" },
    layers: [{ id: "roads", name: "Roads", visible: true, color: "#333333" }],
    features: [
      {
        id: "m1",
        kind: "marker",
        layer: "roads",
        at: [500, 250],
        entry: null,
        label: null,
        child: null,
      },
    ],
    images: [],
  } as unknown as MapFile;

  it("lays a flat map's places on the grid, and a globe's from the north-west", () => {
    const flat = heatFrame(flatMap);
    expect([flat.w, flat.h]).toEqual([500, 250]);
    expect(toCell(flat, [500, 250])).toEqual([250, 125]);
    const globe = heatFrame({
      ...flatMap,
      space: { kind: "sphere", radius: null, unit: "" },
    } as never);
    expect(toCell(globe, [-180, 90])).toEqual([0, 0]);
    expect(toCell(globe, [0, 0])).toEqual([1024, 512]);
    expect(stretchOf(globe)(0)).toBeGreaterThan(10);
    expect(stretchOf(globe)(511)).toBeCloseTo(1, 2);
  });

  it("measures the distance from a layer's marker in the map's units", () => {
    const made = distanceFrom(heatFrame(flatMap), flatMap, "roads")!;
    expect(made.perKm).toBe(false);
    const frame = heatFrame(flatMap);
    // 100 units east of the marker: 50 cells of 2 units.
    expect(made.values[125 * frame.w + 300]).toBeCloseTo(100, -1);
    expect(distanceFrom(frame, flatMap, "nothing")).toBeNull();
  });

  it("spreads markers' numbers as a density whose sum over the area is the total", () => {
    const frame = heatFrame(flatMap);
    const made = fromMarkers(frame, [{ at: [500, 250], value: 4000 }], 50);
    const cellArea = 2 * 2;
    const total = made.values.reduce((s, v) => s + v * cellArea, 0);
    expect(total).toBeCloseTo(4000, 0);
  });
});
