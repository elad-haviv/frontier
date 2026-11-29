/** Synthetic worlds for the render tests: smooth, deterministic and cheap. Not part of the app. */
import { type Grid, type Raster, makeGrid } from "../core/grid.ts";
import { type RenderWorld, worldOf } from "./views.ts";

/** A smooth fake terrain in metres: continents and ranges that cross cube-face edges. */
export function terrain(grid: Grid): Float32Array {
  const h = new Float32Array(grid.count);
  for (let i = 0; i < grid.count; i++) {
    const x = grid.x[i]!;
    const y = grid.y[i]!;
    const z = grid.z[i]!;
    h[i] =
      2500 * Math.sin(2.3 * x + 0.7) * Math.cos(1.9 * z - 0.4) +
      1800 * Math.sin(3.1 * y + 1.1 * x) +
      600;
  }
  return h;
}

/** Only the height raster, sea level 0. */
export function heightOnly(n = 24): RenderWorld {
  const grid = makeGrid(n);
  return worldOf(grid, { "height.v0": terrain(grid) }, 0);
}

/** Every layer of the contract, filled with plausible smooth numbers. */
export function fullWorld(n = 24): RenderWorld {
  const grid = makeGrid(n);
  const h = terrain(grid);
  const r: Record<string, Raster> = { "height.v0": h };
  const mask = new Uint8Array(grid.count);
  const biome = new Uint8Array(grid.count);
  const lake = new Uint8Array(grid.count);
  const river = new Uint8Array(grid.count);
  const flow = new Float32Array(grid.count);
  const field = new Float32Array(grid.count);
  const mean = new Float32Array(grid.count);
  const tmin = new Float32Array(grid.count);
  const tmax = new Float32Array(grid.count);
  const annual = new Float32Array(grid.count);
  for (let m = 1; m <= 12; m++) {
    const t = new Float32Array(grid.count);
    const p = new Float32Array(grid.count);
    const u = new Float32Array(grid.count);
    const v = new Float32Array(grid.count);
    const season = Math.cos(((m - 1) / 12) * 2 * Math.PI);
    for (let i = 0; i < grid.count; i++) {
      const lat = grid.lat[i]!;
      const lapse = Math.max(0, h[i]!) * 0.0065;
      t[i] = 28 * Math.cos(lat) - 12 - lapse + 10 * season * Math.sin(lat);
      p[i] = Math.max(0, 120 * Math.cos(3 * lat) + 20 + 30 * season * Math.sin(lat));
      u[i] = -8 * Math.cos(3 * lat);
      v[i] = 3 * Math.sin(2 * lat);
      mean[i] = mean[i]! + t[i]! / 12;
      annual[i] = annual[i]! + p[i]!;
    }
    const pad = String(m).padStart(2, "0");
    r[`climate.temp.${pad}`] = t;
    r[`climate.precip.${pad}`] = p;
    r[`climate.windU.${pad}`] = u;
    r[`climate.windV.${pad}`] = v;
  }
  for (let i = 0; i < grid.count; i++) {
    tmin[i] = mean[i]! - 8;
    tmax[i] = mean[i]! + 8;
    const land = h[i]! > 0;
    mask[i] = land ? 1 : 0;
    field[i] = Math.max(0, Math.min(1, 0.5 + h[i]! / 6000));
    flow[i] = land ? Math.abs(Math.sin(40 * grid.x[i]! + 20 * grid.z[i]!)) * 1000 : 0;
    river[i] = land ? Math.min(4, Math.floor(flow[i]! / 250)) : 0;
    lake[i] = land && i % 97 === 0 ? 1 + (i % 2) : 0;
    const warm = mean[i]! > 15;
    const wet = annual[i]! > 800;
    biome[i] = !land
      ? 0
      : mean[i]! < -5
        ? 2
        : mean[i]! < 3
          ? 3
          : warm
            ? wet
              ? 6
              : 10
            : wet
              ? 5
              : 7;
  }
  r["crust.mask"] = mask;
  r["crust.field"] = field;
  r["climate.temp.mean"] = mean;
  r["climate.temp.min"] = tmin;
  r["climate.temp.max"] = tmax;
  r["climate.precip.annual"] = annual;
  r["water.flow"] = flow;
  r["water.lake"] = lake;
  r["water.river"] = river;
  r["biomes.class"] = biome;
  return worldOf(grid, r, 0);
}
