import { describe, expect, it } from "vitest";
import { BIOMES, BIOME_KINDS } from "@frontier/schema";
import { cellAtLatLon, makeGrid } from "../core/grid.ts";
import {
  BIOME_RGB,
  legendOf,
  precipRgb,
  rgbHex,
  tempRgb,
  VIEW_IDS,
  heightRgb,
} from "./palettes.ts";
import { fullWorld, heightOnly } from "./testWorld.ts";
import { VIEWS, colourCells, shade, viewHasData, worldOf } from "./views.ts";

function expectGood(c: Uint8ClampedArray, count: number): void {
  expect(c.length).toBe(count * 4);
  let bad = 0;
  for (let i = 0; i < count; i++) {
    // A NaN would be stored as 0; no palette colour is pure black.
    if (c[i * 4 + 3] !== 255 || c[i * 4]! + c[i * 4 + 1]! + c[i * 4 + 2]! === 0) bad++;
  }
  expect(bad).toBe(0);
}

describe("views", () => {
  it("lists every view id once", () => {
    expect(VIEWS.map((v) => v.id).sort()).toEqual([...VIEW_IDS].sort());
  });

  it("every view renders with only heights, and with everything, in every month", () => {
    const lone = heightOnly();
    const full = fullWorld();
    for (const v of VIEWS) {
      for (const month of ["year", 1, 7] as const) {
        expectGood(colourCells(v.id, lone, { month }), lone.grid.count);
        expectGood(colourCells(v.id, full, { month }), full.grid.count);
      }
    }
  });

  it("every view renders with nothing at all", () => {
    const grid = makeGrid(8);
    const empty = worldOf(grid, {});
    for (const v of VIEWS) expectGood(colourCells(v.id, empty, { month: 3 }), grid.count);
  });

  it("knows which views have data", () => {
    const lone = heightOnly();
    const has = (id: string) =>
      viewHasData(
        VIEWS.find((v) => v.id === id)!,
        lone,
      );
    expect(has("satellite")).toBe(true);
    expect(has("height")).toBe(true);
    expect(has("temperature")).toBe(false);
    expect(has("biomes")).toBe(false);
    expect(
      viewHasData(
        VIEWS.find((v) => v.id === "wind")!,
        fullWorld(),
      ),
    ).toBe(true);
  });

  it("satellite improves as layers arrive", () => {
    const lone = heightOnly();
    const full = fullWorld();
    const a = colourCells("satellite", lone, { month: 1 });
    const b = colourCells("satellite", full, { month: 1 });
    let differ = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) differ++;
    expect(differ).toBeGreaterThan(a.length / 4);
  });

  it("satellite shows sea ice at a frozen pole and none at a warm equator", () => {
    const grid = makeGrid(24);
    const n = grid.count;
    const h = new Float32Array(n).fill(-2500);
    const t = new Float32Array(n);
    for (let i = 0; i < n; i++) t[i] = 28 - 55 * Math.pow(Math.abs(Math.sin(grid.lat[i]!)), 2);
    const world = worldOf(grid, { "height.v0": h, "climate.temp.mean": t });
    const c = colourCells("satellite", world, { month: "year" });
    const pole = cellAtLatLon(grid, 1.5, 0.3);
    const eq = cellAtLatLon(grid, 0.02, 0.3);
    const lum = (i: number) => (c[i * 4]! + c[i * 4 + 1]! + c[i * 4 + 2]!) / 3;
    expect(t[pole]).toBeLessThan(-20);
    expect(lum(pole)).toBeGreaterThan(200);
    expect(lum(eq)).toBeLessThan(110);
    expect(c[eq * 4 + 2]).toBeGreaterThan(c[eq * 4]!);
  });

  it("satellite snows on cold high ground only in the cold month", () => {
    const grid = makeGrid(16);
    const n = grid.count;
    const h = new Float32Array(n).fill(1500);
    const winter = new Float32Array(n).fill(-15);
    const summer = new Float32Array(n).fill(18);
    const world = worldOf(grid, {
      "height.v0": h,
      "climate.temp.01": winter,
      "climate.temp.07": summer,
      "climate.temp.mean": new Float32Array(n).fill(2),
    });
    const w = colourCells("satellite", world, { month: 1 });
    const s = colourCells("satellite", world, { month: 7 });
    expect(w[0]).toBeGreaterThan(220);
    expect(s[0]).toBeLessThan(200);
  });

  it("draws lakes and large rivers on the satellite", () => {
    const grid = makeGrid(16);
    const n = grid.count;
    const lake = new Uint8Array(n);
    const river = new Uint8Array(n);
    lake[5] = 1;
    river[9] = 4;
    const base = worldOf(grid, { "height.v0": new Float32Array(n).fill(300) });
    const wet = worldOf(grid, {
      "height.v0": new Float32Array(n).fill(300),
      "water.lake": lake,
      "water.river": river,
    });
    const a = colourCells("satellite", base);
    const b = colourCells("satellite", wet);
    for (const i of [5, 9]) {
      expect(b[i * 4 + 2]).toBeGreaterThan(b[i * 4]!);
      expect(b[i * 4 + 2]).not.toBe(a[i * 4 + 2]);
    }
  });

  it("temperature, rainfall and biome views use their legend colours", () => {
    const grid = makeGrid(8);
    const n = grid.count;
    const world = worldOf(grid, {
      "climate.temp.mean": new Float32Array(n).fill(20),
      "climate.precip.annual": new Float32Array(n).fill(1000),
      "climate.precip.04": new Float32Array(n).fill(100),
      "biomes.class": new Uint8Array(n).fill(6),
    });
    const hex = (c: Uint8ClampedArray) => rgbHex([c[0]!, c[1]!, c[2]!]);
    expect(hex(colourCells("temperature", world))).toBe(rgbHex(tempRgb(20)));
    expect(hex(colourCells("precipitation", world))).toBe(rgbHex(precipRgb(1000, true)));
    expect(hex(colourCells("precipitation", world, { month: 4 }))).toBe(rgbHex(precipRgb(100)));
    expect(hex(colourCells("biomes", world))).toBe(rgbHex(BIOME_RGB[6]!));
  });
});

describe("shade", () => {
  it("is zero on flat ground and lights north-west slopes", () => {
    const grid = makeGrid(48);
    const flat = shade(grid, new Float32Array(grid.count).fill(500), 0);
    for (let i = 0; i < grid.count; i++) expect(Math.abs(flat[i]!)).toBeLessThan(1e-6);

    const hill = new Float32Array(grid.count);
    for (let i = 0; i < grid.count; i++) {
      const d2 = grid.lat[i]! ** 2 + grid.lon[i]! ** 2;
      hill[i] = 4000 * Math.exp(-d2 / (2 * 0.15 ** 2));
    }
    const s = shade(grid, hill, -1);
    expect(s[cellAtLatLon(grid, 0, -0.15)]).toBeGreaterThan(0.1);
    expect(s[cellAtLatLon(grid, 0, 0.15)]).toBeLessThan(-0.1);
    expect(s[cellAtLatLon(grid, 0.15, 0)]).toBeGreaterThan(0);
    expect(s[cellAtLatLon(grid, -0.15, 0)]).toBeLessThan(0);
  });

  it("has no jumps at cube-face edges", () => {
    const grid = makeGrid(32);
    const h = new Float32Array(grid.count);
    for (let i = 0; i < grid.count; i++) {
      h[i] = 3000 * Math.sin(3 * grid.x[i]! + 2 * grid.y[i]!) * Math.cos(2.5 * grid.z[i]!);
    }
    const s = shade(grid, h, -5000);
    let worst = 0;
    for (let i = 0; i < grid.count; i++) {
      for (let k = 0; k < 4; k++)
        worst = Math.max(worst, Math.abs(s[i]! - s[grid.nbr4[i * 4 + k]!]!));
    }
    expect(worst).toBeLessThan(0.25);
  });

  it("treats water as flat", () => {
    const grid = makeGrid(16);
    const s = shade(grid, new Float32Array(grid.count).fill(-3000), 0);
    expect(Math.max(...s.map(Math.abs))).toBeLessThan(1e-6);
  });
});

describe("legends", () => {
  it("match the palettes", () => {
    const h = legendOf("height");
    expect(h.stops.length).toBeGreaterThan(5);
    for (const s of h.stops) expect(s.colour).toBe(rgbHex(heightRgb(s.value!)));
    expect(h.stops.map((s) => s.label)).toContain("+1500");
    for (const s of legendOf("temperature").stops) expect(s.colour).toBe(rgbHex(tempRgb(s.value!)));
    for (const s of legendOf("precipitation", { month: 3 }).stops) {
      expect(s.colour).toBe(rgbHex(precipRgb(s.value!, false)));
    }
    for (const s of legendOf("precipitation", { month: "year" }).stops) {
      expect(s.colour).toBe(rgbHex(precipRgb(s.value!, true)));
    }
    expect(legendOf("precipitation", { month: 3 }).title).toContain("month");
  });

  it("names every biome with the schema's name", () => {
    const b = legendOf("biomes");
    expect(b.stops).toHaveLength(BIOME_KINDS.length);
    BIOME_KINDS.forEach((k, i) => {
      expect(b.stops[i]!.label).toBe(BIOMES[k].name);
      expect(b.stops[i]!.colour).toBe(rgbHex(BIOME_RGB[i]!));
    });
  });

  it("has a title and stops for every view", () => {
    for (const id of VIEW_IDS) {
      const l = legendOf(id, { seaLevelM: 0, month: 5 });
      expect(l.title.length).toBeGreaterThan(0);
      expect(l.stops.length).toBeGreaterThan(1);
      for (const s of l.stops) expect(s.colour).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
