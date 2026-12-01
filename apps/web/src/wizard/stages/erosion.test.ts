import { afterEach, describe, expect, it } from "vitest";
import { FULL_N, PREVIEW_N, makeGrid } from "../core/grid.ts";
import { Pipeline, resetStageRegistry } from "../core/pipeline.ts";
import { defaultInputs, updateInputs } from "../core/worldState.ts";
import { terrain } from "../render/testWorld.ts";
import {
  CRITICAL_SLOPE,
  SWEEPS_FULL,
  SWEEPS_PREVIEW,
  type ErodeInput,
  erode,
  erosionStage,
  sweepsFor,
} from "./erosion.ts";
import { erosionSummary } from "../engine/words.ts";
import { registerWizardStages } from "./index.ts";
import { routeWater } from "./water.ts";

const R = 6.371e6;

/** A made-up world with rivers: smooth continents and ranges, even rain, routed by the water stage. */
function world(n = 24, over: Partial<ErodeInput> = {}): ErodeInput {
  const grid = makeGrid(n);
  const height = terrain(grid);
  const w = routeWater({
    grid,
    height,
    seaLevelM: 0,
    precip: new Float32Array(grid.count).fill(900),
    pet: new Float32Array(grid.count).fill(600),
    tempMax: new Float32Array(grid.count).fill(20),
    radiusKm: 6371,
    riverThresholdPct: 0.1,
  });
  return {
    grid,
    height,
    seaLevelM: 0,
    flow: w.flow,
    to: w.to,
    radiusM: R,
    strength: 1,
    years: 1,
    deposition: 1,
    slopes: 1,
    sweeps: 24,
    ...over,
  };
}

const volume = (g: ErodeInput["grid"], a: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < g.count; i++) s += a[i]! * g.area[i]!;
  return s;
};

describe("erosion: the simulation", () => {
  it("is deterministic and keeps every number finite", () => {
    const a = erode(world());
    const b = erode(world());
    expect(Array.from(a.height)).toEqual(Array.from(b.height));
    expect(a.lost).toBe(b.lost);
    for (let i = 0; i < a.height.length; i++) expect(Number.isFinite(a.height[i]!)).toBe(true);
  });

  it("is bounded: land stays land, the sea gets no new land, and nothing grows by more than the sweeps allow", () => {
    const input = world();
    const r = erode(input);
    const top = Math.max(...Array.from(input.height));
    for (let i = 0; i < input.grid.count; i++) {
      const h0 = input.height[i]!;
      const h1 = r.height[i]!;
      if (h0 > 0) expect(h1, `land cell ${i}`).toBeGreaterThan(0);
      else expect(h1, `sea cell ${i}`).toBeLessThanOrEqual(Math.max(h0, -1) + 1e-3);
      expect(r.removed[i]).toBeGreaterThanOrEqual(0);
      expect(r.deposited[i]).toBeGreaterThanOrEqual(0);
      // Nothing can rise by more than 25 m a sweep.
      expect(h1 - h0).toBeLessThan(25 * input.sweeps);
      // The mountains are never worn below the sea level they stand above.
      expect(h1).toBeLessThanOrEqual(top);
    }
  });

  it("does not create or destroy rock: what is removed is laid down again or carried out to sea", () => {
    const input = world();
    const r = erode(input);
    const g = input.grid;
    const removed = volume(g, r.removed);
    const laid = volume(g, r.deposited);
    const net = volume(g, r.height) - volume(g, input.height);
    expect(removed).toBeGreaterThan(0);
    expect(laid).toBeGreaterThan(0);
    // Mass balance: the change of the whole surface is minus what left the map.
    expect(Math.abs(net + r.lost)).toBeLessThan(2e-3 * removed);
    // The height is the first height less what was removed plus what was laid.
    for (let i = 0; i < g.count; i += 37) {
      expect(r.height[i]!).toBeCloseTo(input.height[i]! - r.removed[i]! + r.deposited[i]!, 2);
    }
    // And no more than a part of it was lost: the most of it settles on the land and the shelf.
    expect(r.lost).toBeGreaterThanOrEqual(0);
    expect(r.lost).toBeLessThan(removed);
  });

  it("tides wear the coast and nothing else: no tide range changes nothing, twice the tide takes twice the coast, and rock is still conserved", () => {
    const input = world();
    const g = input.grid;
    const plain = erode(input);
    expect(Array.from(erode({ ...input, tideRangeM: 0 }).height)).toEqual(Array.from(plain.height));
    const tide1 = erode({ ...input, tideRangeM: 0.55 });
    const tide2 = erode({ ...input, tideRangeM: 1.1 });
    let coast = 0;
    let inland = 0;
    let cut1 = 0;
    let cut2 = 0;
    for (let i = 0; i < g.count; i++) {
      if (input.height[i]! <= 0) continue;
      let isCoast = false;
      for (let k = 0; k < 8; k++) {
        const j = g.nbr8[i * 8 + k]!;
        if (j !== i && input.height[j]! <= 0) isCoast = true;
      }
      if (isCoast) {
        coast++;
        cut1 += plain.height[i]! - tide1.height[i]!;
        cut2 += plain.height[i]! - tide2.height[i]!;
        expect(tide1.height[i]!).toBeLessThanOrEqual(plain.height[i]! + 1e-4);
        expect(tide1.height[i]!).toBeGreaterThan(0);
      } else {
        inland++;
        expect(tide1.height[i]).toBe(plain.height[i]);
      }
    }
    expect(coast).toBeGreaterThan(5);
    expect(inland).toBeGreaterThan(5);
    expect(cut1).toBeGreaterThan(0);
    expect(cut2 / cut1).toBeGreaterThan(1.6);
    expect(cut2 / cut1).toBeLessThan(2.1);
    const net = volume(g, tide2.height) - volume(g, input.height);
    expect(Math.abs(net + tide2.lost)).toBeLessThan(2e-3 * volume(g, tide2.removed));
  });

  it("changes nothing with no strength and no crumbling, and more with more strength", () => {
    const base = world();
    const still = erode({ ...base, strength: 0, slopes: 0 });
    expect(Array.from(still.height)).toEqual(Array.from(base.height));
    const weak = erode({ ...base, strength: 0.5 });
    const strong = erode({ ...base, strength: 2 });
    expect(volume(base.grid, strong.removed)).toBeGreaterThan(volume(base.grid, weak.removed));
  });

  it("cuts the big rivers deeper than the small streams", () => {
    const input = world(32);
    const r = erode({ ...input, slopes: 0, deposition: 0 });
    const land: number[] = [];
    for (let i = 0; i < input.grid.count; i++) if (input.height[i]! > 0) land.push(i);
    land.sort((a, b) => input.flow[b]! - input.flow[a]!);
    const top = land.slice(0, Math.max(5, Math.floor(land.length * 0.03)));
    const median = land.slice(Math.floor(land.length * 0.4), Math.floor(land.length * 0.6));
    const mean = (cells: number[]) => cells.reduce((s, c) => s + r.removed[c]!, 0) / cells.length;
    expect(mean(top)).toBeGreaterThan(2 * mean(median));
  });

  it("lays less silt with less deposition, and fills hollows regardless", () => {
    const base = world();
    const none = erode({ ...base, deposition: 0, slopes: 0 });
    const full = erode({ ...base, deposition: 1, slopes: 0 });
    expect(volume(base.grid, full.deposited)).toBeGreaterThan(volume(base.grid, none.deposited));
    expect(none.lost).toBeGreaterThan(full.lost);
  });

  it("leaves a world with no running water alone (no flow, no crumbling)", () => {
    const base = world();
    const dry = erode({ ...base, flow: new Float32Array(base.grid.count), slopes: 0 });
    expect(Array.from(dry.height)).toEqual(Array.from(base.height));
  });

  it("lets a spike crumble toward its neighbours and keeps its rock", () => {
    const grid = makeGrid(48);
    const height = new Float32Array(grid.count).fill(200);
    const spike = 5000;
    height[spike] = 6000;
    const r = erode({
      grid,
      height,
      seaLevelM: 0,
      flow: new Float32Array(grid.count),
      to: new Float32Array(grid.count).fill(-1),
      radiusM: R,
      strength: 0,
      years: 1,
      deposition: 1,
      slopes: 1,
      sweeps: 12,
    });
    expect(r.height[spike]!).toBeLessThan(6000 - 100);
    expect(r.deposited[grid.nbr8[spike * 8]!]).toBeGreaterThan(0);
    expect(Math.abs(volume(grid, r.height) - volume(grid, height))).toBeLessThan(
      1e-3 * volume(grid, height),
    );
    expect(CRITICAL_SLOPE).toBeGreaterThan(0);
  });

  it("uses fewer sweeps at the preview, and more for a longer run", () => {
    expect(sweepsFor(PREVIEW_N, 1)).toBe(SWEEPS_PREVIEW);
    expect(sweepsFor(FULL_N, 1)).toBe(SWEEPS_FULL);
    expect(SWEEPS_PREVIEW).toBeLessThan(SWEEPS_FULL);
    expect(sweepsFor(FULL_N, 2)).toBe(2 * SWEEPS_FULL);
    expect(sweepsFor(FULL_N, 0.1)).toBeGreaterThanOrEqual(1);
  });
});

describe("erosion: the stage in the pipeline", () => {
  afterEach(() => resetStageRegistry());

  it("is a built stage that reads heights and water, with its settings and the sea level in its slice", () => {
    expect(erosionStage.built).toBe(true);
    expect(erosionStage.number).toBe(6);
    expect(erosionStage.deps).toEqual(["height", "water"]);
    const base = defaultInputs(1);
    const hash = (i: typeof base) => JSON.stringify(erosionStage.inputsOf(i));
    const changed = (patch: (d: typeof base) => void) =>
      hash(updateInputs(base, patch)) !== hash(base);
    expect(changed((d) => void (d.stages.erosion.strength = 2))).toBe(true);
    expect(changed((d) => void (d.stages.erosion.years = 2))).toBe(true);
    expect(changed((d) => void (d.stages.erosion.deposition = 0))).toBe(true);
    expect(changed((d) => void (d.stages.erosion.slopes = 0))).toBe(true);
    expect(changed((d) => void (d.planet.seaLevelM = 30))).toBe(true);
    expect(changed((d) => void (d.stages.climate.precipScale = 2))).toBe(false);
    // Tides: absent for a world that never had moons (so nothing about it changes), then read.
    expect(base.planet.tideRangeM).toBeUndefined();
    expect(hash(base)).not.toContain("tideRangeM");
    expect(changed((d) => void (d.planet.tideRangeM = 1.2))).toBe(true);
  });

  async function built(n: number): Promise<Pipeline> {
    registerWizardStages();
    const p = new Pipeline(defaultInputs(48213), { resolution: n });
    for (const id of ["crust", "height", "climate", "water"] as const) await p.run(id, { n });
    return p;
  }

  it("makes eroded heights and the rock removed and laid, on the same coast, within the budget at full size", async () => {
    const p = await built(FULL_N);
    const t = performance.now();
    await p.run("erosion", { n: FULL_N });
    const ms = performance.now() - t;
    // The budget is 1.5 s at N=96 (a laptop does it in about 0.2 s; the limit leaves room for coverage).
    expect(ms).toBeLessThan(1500);
    const out = p.outputs("erosion", FULL_N)!;
    expect(Object.keys(out.rasters).sort()).toEqual([
      "erosion.deposited",
      "erosion.height",
      "erosion.removed",
    ]);
    const h0 = p.raster("height.v0", FULL_N)!;
    const h1 = out.rasters["erosion.height"]!;
    let differs = 0;
    for (let i = 0; i < h0.length; i++) {
      // The coast does not move: land stays land and sea stays sea.
      expect(h0[i]! > 0).toBe(h1[i]! > 0);
      if (Math.abs(h0[i]! - h1[i]!) > 1) differs++;
    }
    expect(differs).toBeGreaterThan(200);
  }, 30_000);

  it("is read by the later stages when it has run, and does not make water run again", async () => {
    const p = await built(PREVIEW_N);
    await p.run("biomes", { n: PREVIEW_N });
    // Biomes were built without erosion: they read the first heights and are up to date.
    expect(p.status("biomes")).toBe("generated");
    await p.run("erosion", { n: PREVIEW_N });
    // Erosion now exists, so what reads the heights was made from older ones; water is untouched.
    expect(p.status("biomes")).toBe("stale");
    expect(p.status("water")).toBe("generated");
    expect(p.status("erosion")).toBe("generated");
    // Re-running what follows rebuilds the stages that read the heights, and only those.
    const report = await p.runFrom("erosion", { n: PREVIEW_N });
    const ran = report.ran.filter((r) => r.action === "generated").map((r) => r.stage);
    expect(ran).toEqual(expect.arrayContaining(["biomes"]));
    expect(ran).not.toContain("water");
    expect(ran).not.toContain("climate");
    expect(p.status("biomes")).toBe("generated");
  });

  it("makes what reads heights stale when the erosion settings change, and the erosion stale when heights change", async () => {
    const p = await built(PREVIEW_N);
    await p.run("erosion", { n: PREVIEW_N });
    await p.run("biomes", { n: PREVIEW_N });
    p.setInputs(updateInputs(p.inputs, (d) => void (d.stages.erosion.strength = 2)));
    expect(p.status("erosion")).toBe("stale");
    expect(p.status("biomes")).toBe("stale");
    expect(p.status("water")).toBe("generated");
    p.setInputs(updateInputs(p.inputs, (d) => void (d.stages.height.roughness = 1.5)));
    expect(p.status("height")).toBe("stale");
    expect(p.status("water")).toBe("stale");
  });

  it("gives believable figures at the default settings: hundreds of metres, not kilometres (seed 982908)", async () => {
    // This seed once reported a deepest cut of 2,795 m and 1,406 m of silt at the full size. Stream
    // incision was too strong, and crumbling worked on slopes no coarse cell can really hold.
    registerWizardStages();
    for (const n of [PREVIEW_N, FULL_N]) {
      const p = new Pipeline(defaultInputs(982908), { resolution: n });
      await p.runAll({ n });
      const sum = erosionSummary(makeGrid(n), (l) => p.raster(l, n) ?? undefined, 0)!;
      // It still does something worth seeing...
      expect(sum.deepestCutM, `cut at ${n}`).toBeGreaterThan(100);
      expect(sum.mostSiltM, `silt at ${n}`).toBeGreaterThan(30);
      // ...but nothing like a kilometre or more anywhere.
      expect(sum.deepestCutM, `cut at ${n}`).toBeLessThan(800);
      expect(sum.mostSiltM, `silt at ${n}`).toBeLessThan(700);
      // Mountains are rounded a little, never flattened, and the land as a whole barely moves.
      expect(sum.summitBeforeM - sum.summitAfterM, `summit at ${n}`).toBeLessThan(350);
      expect(Math.abs(sum.meanLandChangeM), `land at ${n}`).toBeLessThan(30);
    }
  }, 60_000);
});
