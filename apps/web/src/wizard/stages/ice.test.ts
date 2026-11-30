import { describe, expect, it } from "vitest";
import { makeGrid } from "../core/grid.ts";
import {
  ICE_AGE_SEA_DROP_M,
  ICE_DOME_M,
  ICE_EDGE_M,
  ICE_MIN_SNOW_MM,
  iceAgeSeaDropM,
  iceSeaEquivalentM,
  landIce,
  seaIceCover,
  snowCover,
  snowShare,
} from "./ice.ts";

describe("snow and ice rules", () => {
  it("makes snow of cold rain, and a cover of cold ground, smoothly", () => {
    expect(snowShare(-5)).toBe(1);
    expect(snowShare(5)).toBe(0);
    expect(snowShare(1)).toBeCloseTo(0.5, 5);
    expect(snowCover(-10)).toBe(1);
    expect(snowCover(3)).toBe(0);
    expect(snowCover(-1)).toBeGreaterThan(snowCover(0));
    expect(seaIceCover(-20)).toBe(1);
    expect(seaIceCover(0)).toBe(0);
    expect(seaIceCover(-8)).toBeCloseTo(0.5, 5);
  });

  const grid = makeGrid(24);
  const land = new Uint8Array(grid.count).fill(1);
  const snowy = new Float32Array(grid.count).fill(100);

  it("covers cold land with ice, thin at its margin and thicker inward, and leaves warm land bare", () => {
    const tmax = new Float32Array(grid.count);
    for (let i = 0; i < grid.count; i++) tmax[i] = grid.y[i]! > 0.8 ? -5 : 10;
    const ice = landIce({ grid, land, tempMax: tmax, snowMm: snowy });
    let rim = Infinity;
    let top = 0;
    for (let i = 0; i < grid.count; i++) {
      if (tmax[i]! > 0) expect(ice[i]).toBe(0);
      else {
        expect(ice[i]).toBeGreaterThan(0);
        rim = Math.min(rim, ice[i]!);
        top = Math.max(top, ice[i]!);
      }
    }
    expect(rim).toBeGreaterThanOrEqual(ICE_EDGE_M * 0.6);
    expect(rim).toBeLessThan(ICE_EDGE_M * 1.3);
    expect(top).toBeGreaterThan(rim);
    expect(top).toBeLessThan((ICE_EDGE_M + ICE_DOME_M) * 1.25);
  });

  it("leaves a cold place where it never snows bare, and ices the dry middle of a sheet", () => {
    const cold = new Float32Array(grid.count).fill(-10);
    const dry = new Float32Array(grid.count).fill(ICE_MIN_SNOW_MM / 4);
    expect(landIce({ grid, land, tempMax: cold, snowMm: dry }).every((v) => v === 0)).toBe(true);
    // Snow falls at the edge of the cold region only: the whole region is still ice.
    const rim = new Float32Array(grid.count).fill(1);
    for (let i = 0; i < grid.count; i++) if (grid.y[i]! > 0.9) rim[i] = 0;
    for (let i = 0; i < grid.count; i++) if (grid.y[i]! > 0.8 && grid.y[i]! <= 0.9) rim[i] = 50;
    const tmax = new Float32Array(grid.count);
    for (let i = 0; i < grid.count; i++) tmax[i] = grid.y[i]! > 0.8 ? -5 : 10;
    const ice = landIce({ grid, land, tempMax: tmax, snowMm: rim });
    for (let i = 0; i < grid.count; i++) if (grid.y[i]! > 0.95) expect(ice[i]).toBeGreaterThan(0);
  });

  it("puts no ice on the sea", () => {
    const sea = new Uint8Array(grid.count);
    const ice = landIce({
      grid,
      land: sea,
      tempMax: new Float32Array(grid.count).fill(-9),
      snowMm: snowy,
    });
    expect(ice.every((v) => v === 0)).toBe(true);
  });

  it("turns ice volume into metres of sea level", () => {
    // 1,000 m of ice everywhere on a half of the sphere, sea on the other half.
    const thick = new Float32Array(grid.count);
    const sea = new Uint8Array(grid.count);
    for (let i = 0; i < grid.count; i++) {
      if (grid.x[i]! > 0) thick[i] = 1000;
      else sea[i] = 1;
    }
    const m = iceSeaEquivalentM(grid, thick, sea);
    // The sea is about as big as the ice, so about 917 m of water.
    expect(m).toBeGreaterThan(800);
    expect(m).toBeLessThan(1050);
    expect(iceSeaEquivalentM(grid, thick, new Uint8Array(grid.count))).toBe(0);
  });

  it("says how far an ice age lowers the sea, from 0 to a glacial maximum", () => {
    expect(iceAgeSeaDropM(0)).toBe(0);
    expect(iceAgeSeaDropM(1)).toBe(ICE_AGE_SEA_DROP_M);
    expect(iceAgeSeaDropM(0.5)).toBe(ICE_AGE_SEA_DROP_M / 2);
    expect(iceAgeSeaDropM(7)).toBe(ICE_AGE_SEA_DROP_M);
  });
});
