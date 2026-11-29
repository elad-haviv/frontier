import { afterEach, describe, expect, it } from "vitest";
import {
  CancelledError,
  Pipeline,
  listStages,
  registerStage,
  resetStageRegistry,
} from "../core/pipeline.ts";
import type { StageContext } from "../core/pipeline.ts";
import { FULL_N, PREVIEW_N, areaMean, cellAtLatLon, makeGrid } from "../core/grid.ts";
import { makeRng } from "../core/util.ts";
import {
  type ClimateSettings,
  type PlanetCard,
  defaultInputs,
  monthLayerId,
  updateInputs,
} from "../core/worldState.ts";
import {
  TIDALLY_LOCKED_DAY_HOURS,
  circulationCells,
  climateStage,
  isTidallyLocked,
} from "./climate.ts";

const DEG = Math.PI / 180;
type HeightFn = (latDeg: number, lonDeg: number) => number;

/** Runs the climate stage by hand on a synthetic `height.v0` (no real height stage needed). */
function runWorld(
  n: number,
  heightAt: HeightFn,
  planet: Partial<PlanetCard> = {},
  settings: Partial<ClimateSettings> = {},
) {
  const grid = makeGrid(n);
  const h = new Float32Array(grid.count);
  for (let i = 0; i < grid.count; i++) h[i] = heightAt(grid.lat[i]! / DEG, grid.lon[i]! / DEG);
  const inputs = updateInputs(defaultInputs(1), (d) => {
    Object.assign(d.planet, planet);
    Object.assign(d.stages.climate, settings);
  });
  const ctx = {
    stage: "climate",
    grid,
    n,
    inputs,
    slice: null,
    rng: makeRng(1, "climate"),
    upstream: () => ({ rasters: { "height.v0": h }, features: [] }),
    raster: (id: string) => {
      if (id !== "height.v0") throw new Error(`undeclared ${id}`);
      return h;
    },
    progress: () => {},
    cancelled: false,
    throwIfCancelled: () => {},
    importField: () => null,
  } as unknown as StageContext;
  const out = climateStage.run(ctx) as { rasters: Record<string, Float32Array> };
  const at = (layer: string, lat: number, lon: number) =>
    out.rasters[layer]![cellAtLatLon(grid, lat * DEG, lon * DEG)]!;
  const month = (name: string, lat: number, lon: number) =>
    Array.from({ length: 12 }, (_, m) => at(monthLayerId("climate", name, m + 1), lat, lon));
  return { grid, h, r: out.rasters, at, month };
}

const OCEAN: HeightFn = () => -3000;
const LAND: HeightFn = () => 100;
/** A rough Earth: two big continents in the north-south direction with sea between. */
const EARTHISH: HeightFn = (la, lo) => {
  const americas = lo > -110 && lo < -35 && la > -55 && la < 70;
  const eurafrica = lo > -10 && lo < 150 && la > -35 && la < 70 && !(lo > 50 && lo < 100 && la < 5);
  return americas || eurafrica ? 200 : -3000;
};

/** Area-weighted mean of a layer over cells in a latitude band (optionally only where `keep`). */
function bandMean(
  w: ReturnType<typeof runWorld>,
  layer: string,
  lat0: number,
  lat1: number,
  keep: (la: number, lo: number, h: number) => boolean = () => true,
) {
  let s = 0;
  let a = 0;
  for (let i = 0; i < w.grid.count; i++) {
    const la = w.grid.lat[i]! / DEG;
    const lo = w.grid.lon[i]! / DEG;
    if (Math.abs(la) < lat0 || Math.abs(la) > lat1 || !keep(la, lo, w.h[i]!)) continue;
    s += w.r[layer]![i]! * w.grid.area[i]!;
    a += w.grid.area[i]!;
  }
  return s / a;
}

const range = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
const argmax = (xs: number[]) => xs.indexOf(Math.max(...xs));

describe("climate stage: contract", () => {
  it("is a built stage depending on height, with the planet and climate settings in its slice", () => {
    expect(climateStage.id).toBe("climate");
    expect(climateStage.built).toBe(true);
    expect(climateStage.deps).toEqual(["height"]);
    const base = defaultInputs(1);
    const hash = (i: typeof base) => JSON.stringify(climateStage.inputsOf(i));
    const changed = (patch: (d: typeof base) => void) =>
      hash(updateInputs(base, patch)) !== hash(base);
    expect(changed((d) => void (d.planet.seaLevelM = 50))).toBe(true);
    expect(changed((d) => void (d.planet.axialTiltDeg = 40))).toBe(true);
    expect(changed((d) => void (d.stages.climate.precipScale = 2))).toBe(true);
    expect(changed((d) => void (d.stages.climate.tempOffsetC = 3))).toBe(true);
    expect(changed((d) => void (d.planet.gravityG = 2))).toBe(false);
  });

  it("writes every layer, finite, at the grid size, deterministically", () => {
    const a = runWorld(PREVIEW_N, EARTHISH);
    const b = runWorld(PREVIEW_N, EARTHISH);
    const names = [
      "climate.temp.mean",
      "climate.temp.min",
      "climate.temp.max",
      "climate.precip.annual",
    ];
    for (let m = 1; m <= 12; m++)
      for (const nm of ["temp", "precip", "windU", "windV"])
        names.push(monthLayerId("climate", nm, m));
    expect(names).toContain("climate.windU.12");
    for (const id of names) {
      const ra = a.r[id]!;
      expect(ra, id).toBeDefined();
      expect(ra.length).toBe(a.grid.count);
      expect(ra.every(Number.isFinite), id).toBe(true);
      expect(Array.from(ra)).toEqual(Array.from(b.r[id]!));
    }
    for (let i = 0; i < a.grid.count; i++) {
      expect(a.r["climate.temp.min"]![i]!).toBeLessThanOrEqual(
        a.r["climate.temp.mean"]![i]! + 1e-4,
      );
      expect(a.r["climate.temp.max"]![i]!).toBeGreaterThanOrEqual(
        a.r["climate.temp.mean"]![i]! - 1e-4,
      );
    }
  });

  it("stays finite on awkward planets", () => {
    for (const p of [
      { axialTiltDeg: 90, eccentricity: 0.6, dayHours: 3 },
      { axialTiltDeg: 180, spin: "retrograde" as const, fluxEarth: 0 },
      { dayHours: 100000, fluxEarth: 3 },
      { radiusEarth: 8, dayHours: 400 },
    ]) {
      const w = runWorld(PREVIEW_N, EARTHISH, p);
      for (const v of Object.values(w.r)) expect(v.every(Number.isFinite)).toBe(true);
    }
  });

  it("honours cancellation", () => {
    const grid = makeGrid(PREVIEW_N);
    const h = new Float32Array(grid.count);
    let calls = 0;
    const ctx = {
      grid,
      n: PREVIEW_N,
      inputs: defaultInputs(1),
      raster: () => h,
      progress: () => {},
      throwIfCancelled: () => {
        if (++calls > 3) throw new CancelledError();
      },
    } as unknown as StageContext;
    expect(() => climateStage.run(ctx)).toThrow(CancelledError);
  });
});

describe("climate stage: temperature", () => {
  const ocean = runWorld(PREVIEW_N, OCEAN);

  it("is warmer at the equator than at 60 degrees, and than at the poles", () => {
    const eq = bandMean(ocean, "climate.temp.mean", 0, 5);
    const mid = bandMean(ocean, "climate.temp.mean", 57, 63);
    const pole = bandMean(ocean, "climate.temp.mean", 80, 90);
    expect(eq).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(pole);
    // Earth-like numbers.
    expect(eq).toBeGreaterThan(25);
    expect(eq).toBeLessThan(28.5);
    expect(Math.abs(mid)).toBeLessThan(5);
    expect(pole).toBeLessThan(-15);
  });

  it("is colder on a high plateau by about the lapse rate", () => {
    const w = runWorld(PREVIEW_N, (la, lo) =>
      Math.abs(la - 10) < 15 && lo > 0 && lo < 60 ? 4000 : 100,
    );
    const high = w.at("climate.temp.mean", 10, 30);
    const low = w.at("climate.temp.mean", 10, -60);
    expect(low - high).toBeGreaterThan(22);
    expect(low - high).toBeLessThan(30);
  });

  it("peaks in July in the north and January in the south, with positive tilt", () => {
    const w = runWorld(PREVIEW_N, LAND);
    expect(argmax(w.month("temp", 45, 10))).toBe(6);
    expect(argmax(w.month("temp", -45, 10))).toBe(0);
  });

  it("has almost no seasons with zero tilt and a round orbit", () => {
    const w = runWorld(PREVIEW_N, LAND, { axialTiltDeg: 0, eccentricity: 0 });
    expect(range(w.month("temp", 45, 10))).toBeLessThan(1);
    expect(range(w.month("temp", 10, 10))).toBeLessThan(1);
  });

  it("lets an eccentric orbit add a yearly swing at the equator", () => {
    const round = runWorld(PREVIEW_N, LAND, { axialTiltDeg: 0, eccentricity: 0 });
    const odd = runWorld(PREVIEW_N, LAND, { axialTiltDeg: 0, eccentricity: 0.3 });
    expect(range(odd.month("temp", 0, 10))).toBeGreaterThan(range(round.month("temp", 0, 10)) + 3);
  });

  it("makes the poles' warmest month warmer than the equator's at 60 degrees of tilt", () => {
    const w = runWorld(PREVIEW_N, LAND, { axialTiltDeg: 60 });
    const pole = Math.max(...w.month("temp", 88, 10), ...w.month("temp", -88, 10));
    const eq = Math.max(...w.month("temp", 0, 10));
    expect(pole).toBeGreaterThan(eq);
    // And the poles are warmer over the year, as the spec says above about 54 degrees.
    expect(w.at("climate.temp.mean", 88, 10)).toBeGreaterThan(w.at("climate.temp.mean", 0, 10));
  });

  it("swings 20-40 degrees deep inland at mid-latitudes and under 10 over open ocean", () => {
    const w = runWorld(PREVIEW_N, (_, lo) => (Math.abs(lo) < 70 ? 100 : -3000));
    const inland = range(w.month("temp", 45, 0));
    const sea = range(w.month("temp", 45, 180));
    expect(inland).toBeGreaterThan(20);
    expect(inland).toBeLessThan(40);
    expect(sea).toBeLessThan(10);
    expect(inland).toBeGreaterThan(sea * 2);
  });

  it("warms the whole globe with more flux, more greenhouse and a temperature offset", () => {
    const base = areaMean(ocean.grid, ocean.r["climate.temp.mean"]!);
    const flux = runWorld(PREVIEW_N, OCEAN, { fluxEarth: 1.08 });
    const green = runWorld(PREVIEW_N, OCEAN, { greenhouseOffsetC: 5 });
    const off = runWorld(PREVIEW_N, OCEAN, {}, { tempOffsetC: -4 });
    expect(areaMean(flux.grid, flux.r["climate.temp.mean"]!)).toBeGreaterThan(base + 2);
    expect(areaMean(green.grid, green.r["climate.temp.mean"]!)).toBeCloseTo(base + 5, 3);
    expect(areaMean(off.grid, off.r["climate.temp.mean"]!)).toBeCloseTo(base - 4, 3);
    for (let i = 0; i < ocean.grid.count; i += 97)
      expect(flux.r["climate.temp.mean"]![i]!).toBeGreaterThan(ocean.r["climate.temp.mean"]![i]!);
  });
});

describe("climate stage: wind", () => {
  /** Mean eastward wind in 10-degree latitude bins, south pole to north pole, for January. */
  function zonalProfile(w: ReturnType<typeof runWorld>) {
    const out: number[] = [];
    for (let b = -85; b <= 85; b += 10) {
      let s = 0;
      let a = 0;
      for (let i = 0; i < w.grid.count; i++) {
        if (Math.abs(w.grid.lat[i]! / DEG - b) > 5) continue;
        s += w.r["climate.windU.01"]![i]! * w.grid.area[i]!;
        a += w.grid.area[i]!;
      }
      out.push(s / a);
    }
    return out;
  }
  const reversals = (xs: number[]) =>
    xs.slice(1).filter((x, i) => Math.sign(x) !== Math.sign(xs[i]!)).length;

  it("chooses the number of cells from the rotation rate", () => {
    expect(circulationCells({ dayHours: 24, radiusEarth: 1 })).toBe(3);
    expect(circulationCells({ dayHours: 500, radiusEarth: 1 })).toBe(1);
    expect(circulationCells({ dayHours: 8, radiusEarth: 1 })).toBeGreaterThan(3);
  });

  it("has trades, westerlies and polar easterlies on an Earth-like planet", () => {
    const p = zonalProfile(runWorld(PREVIEW_N, OCEAN));
    const at = (lat: number) => p[(lat + 85) / 10]!;
    expect(at(15)).toBeLessThan(0);
    expect(at(45)).toBeGreaterThan(0);
    expect(at(75)).toBeLessThan(0);
    expect(at(-15)).toBeLessThan(0);
    expect(at(-45)).toBeGreaterThan(0);
  });

  it("has fewer wind reversals on a slow rotator than on an Earth-like planet", () => {
    const earth = reversals(zonalProfile(runWorld(PREVIEW_N, OCEAN)));
    const slow = reversals(zonalProfile(runWorld(PREVIEW_N, OCEAN, { dayHours: 500 })));
    const fast = reversals(zonalProfile(runWorld(PREVIEW_N, OCEAN, { dayHours: 8 })));
    expect(earth).toBeGreaterThanOrEqual(4);
    expect(slow).toBeLessThan(earth);
    expect(fast).toBeGreaterThan(earth);
  });

  it("reverses east-west winds when the spin is retrograde", () => {
    const pro = runWorld(PREVIEW_N, OCEAN);
    const ret = runWorld(PREVIEW_N, OCEAN, { spin: "retrograde" });
    expect(pro.at("climate.windU.01", 45, 0)).toBeGreaterThan(1);
    expect(ret.at("climate.windU.01", 45, 0)).toBeLessThan(-1);
    expect(ret.at("climate.windV.01", 45, 0)).toBeCloseTo(pro.at("climate.windV.01", 45, 0), 5);
  });

  it("moves the belts with the seasons", () => {
    const w = runWorld(PREVIEW_N, OCEAN);
    // Poleward flow at a latitude near the edge of the trades changes between the solstices.
    const jan = w.at("climate.windV.01", 25, 0);
    const jul = w.at("climate.windV.07", 25, 0);
    expect(jan).not.toBeCloseTo(jul, 1);
  });
});

describe("climate stage: precipitation", () => {
  // A symmetric world: land from -80 to 80 degrees of longitude with a north-south range at 0.
  const ranged: HeightFn = (_, lo) => (Math.abs(lo) > 80 ? -3000 : Math.abs(lo) < 4 ? 3500 : 100);
  const side = (w: ReturnType<typeof runWorld>, lo0: number, lo1: number) =>
    bandMean(w, "climate.precip.annual", 38, 52, (_, lo) => lo > lo0 && lo < lo1);

  it("gives a rain shadow: windward wetter than the lee, and reversing spin swaps them", () => {
    const pro = runWorld(PREVIEW_N, ranged);
    const west = side(pro, -30, -6);
    const east = side(pro, 6, 30);
    expect(west).toBeGreaterThan(east * 1.5);
    const ret = runWorld(PREVIEW_N, ranged, { spin: "retrograde" });
    expect(side(ret, 6, 30)).toBeGreaterThan(side(ret, -30, -6) * 1.5);
  });

  it("has a wet equatorial belt, dry subtropics, wetter west coasts and dry poles", () => {
    const w = runWorld(PREVIEW_N, EARTHISH);
    const land = (_: number, __: number, h: number) => h > 0;
    expect(bandMean(w, "climate.precip.annual", 0, 4, land)).toBeGreaterThan(1500);
    expect(bandMean(w, "climate.precip.annual", 0, 4, land)).toBeLessThan(3200);
    expect(
      bandMean(w, "climate.precip.annual", 24, 32, (la, lo, h) => h > 0 && lo > -10 && lo < 110),
    ).toBeLessThan(400);
    // Mid-latitude: west coast of Eurafrica wetter than the interior.
    const westCoast = bandMean(
      w,
      "climate.precip.annual",
      40,
      50,
      (_, lo, h) => h > 0 && lo > -10 && lo < 5,
    );
    const interior = bandMean(
      w,
      "climate.precip.annual",
      40,
      50,
      (_, lo, h) => h > 0 && lo > 60 && lo < 110,
    );
    expect(westCoast).toBeGreaterThan(interior * 1.4);
    expect(bandMean(w, "climate.precip.annual", 66, 90)).toBeLessThan(300);
  });

  it("brings the wet belt over land in summer: a monsoon", () => {
    const w = runWorld(PREVIEW_N, (_, lo) => (Math.abs(lo) < 40 ? 100 : -3000));
    const m = w.month("precip", 12, 0);
    // Rain at 12N is heavier in northern summer than in northern winter.
    expect(Math.max(m[5]!, m[6]!, m[7]!)).toBeGreaterThan(Math.max(m[11]!, m[0]!, m[1]!) * 1.5);
  });

  it("scales with the precipScale setting", () => {
    const one = runWorld(PREVIEW_N, EARTHISH);
    const two = runWorld(PREVIEW_N, EARTHISH, {}, { precipScale: 2 });
    const zero = runWorld(PREVIEW_N, EARTHISH, {}, { precipScale: 0 });
    const m1 = areaMean(one.grid, one.r["climate.precip.annual"]!);
    expect(areaMean(two.grid, two.r["climate.precip.annual"]!)).toBeCloseTo(m1 * 2, 3);
    expect(areaMean(zero.grid, zero.r["climate.precip.annual"]!)).toBe(0);
  });

  it("sums the months into the annual layer", () => {
    const w = runWorld(PREVIEW_N, EARTHISH);
    const i = cellAtLatLon(w.grid, 5 * DEG, 20 * DEG);
    let s = 0;
    for (let m = 1; m <= 12; m++) s += w.r[monthLayerId("climate", "precip", m)]![i]!;
    expect(w.r["climate.precip.annual"]![i]!).toBeCloseTo(s, 2);
  });
});

describe("climate stage: tidally locked planets", () => {
  it("is selected by a day length at or above the sentinel", () => {
    expect(isTidallyLocked({ dayHours: TIDALLY_LOCKED_DAY_HOURS })).toBe(true);
    expect(isTidallyLocked({ dayHours: 24 })).toBe(false);
  });

  it("has a hot day side, a cold night side, no seasons, and wind toward the sub-stellar point", () => {
    const w = runWorld(PREVIEW_N, LAND, { dayHours: TIDALLY_LOCKED_DAY_HOURS });
    const day = w.at("climate.temp.mean", 0, 0);
    const night = w.at("climate.temp.mean", 0, 180);
    expect(day - night).toBeGreaterThan(30);
    expect(range(w.month("temp", 30, 0))).toBeLessThan(0.1);
    // East of the sub-stellar point the air flows west toward it; west of it, east.
    expect(w.at("climate.windU.01", 0, 60)).toBeLessThan(-1);
    expect(w.at("climate.windU.01", 0, -60)).toBeGreaterThan(1);
  });
});

describe("climate stage: resolution and speed", () => {
  it("agrees between preview and full resolution", () => {
    const lo = runWorld(PREVIEW_N, EARTHISH);
    const hi = runWorld(FULL_N, EARTHISH);
    const t = (w: typeof lo) => areaMean(w.grid, w.r["climate.temp.mean"]!);
    expect(Math.abs(t(lo) - t(hi))).toBeLessThan(1.5);
    const landMean = (w: typeof lo) => {
      let s = 0;
      let a = 0;
      for (let i = 0; i < w.grid.count; i++)
        if (w.h[i]! > 0) {
          s += w.r["climate.precip.annual"]![i]! * w.grid.area[i]!;
          a += w.grid.area[i]!;
        }
      return s / a;
    };
    expect(Math.abs(landMean(lo) / landMean(hi) - 1)).toBeLessThan(0.2);
  });

  it("is fast enough (targets: 250 ms at N=32, 3 s at N=96; limits here allow for coverage)", () => {
    runWorld(PREVIEW_N, EARTHISH); // warm up
    const t0 = performance.now();
    runWorld(PREVIEW_N, EARTHISH);
    const t1 = performance.now();
    runWorld(FULL_N, EARTHISH);
    const t2 = performance.now();
    expect(t1 - t0).toBeLessThan(750);
    expect(t2 - t1).toBeLessThan(9000);
  });
});

describe("climate stage: in the pipeline", () => {
  afterEach(() => resetStageRegistry());

  it("runs after a stub height stage and produces its layers", async () => {
    const stub = (id: "height" | "crust") => listStages().find((d) => d.id === id)!;
    registerStage({
      ...stub("height"),
      built: true,
      deps: [],
      inputsOf: () => null,
      run: (ctx) => {
        const h = new Float32Array(ctx.grid.count);
        for (let i = 0; i < h.length; i++)
          h[i] = EARTHISH(ctx.grid.lat[i]! / DEG, ctx.grid.lon[i]! / DEG);
        return { rasters: { "height.v0": h }, features: [] };
      },
    });
    registerStage(climateStage);
    const p = new Pipeline(defaultInputs(3));
    await p.run("height");
    await p.run("climate");
    expect(p.statuses().climate).toBe("generated");
    expect(p.raster("climate.temp.mean")?.length).toBe(makeGrid(PREVIEW_N).count);
    expect(p.raster("climate.precip.annual")).toBeDefined();
    // Sea level is in its slice, so moving it makes climate stale.
    p.setInputs(updateInputs(p.inputs, (d) => void (d.planet.seaLevelM = 500)));
    expect(p.statuses().climate).toBe("stale");
  });
});
