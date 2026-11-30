import { beforeEach, describe, expect, it } from "vitest";
import { History, lockFeature, lockRegion, lockStage } from "./edits.ts";
import { FULL_N, PREVIEW_N, cellAt, makeGrid } from "./grid.ts";
import { evalStack, presetById } from "./noise.ts";
import {
  CancelledError,
  NotBuiltError,
  Pipeline,
  type StageDef,
  listStages,
  registerStage,
  resetStageRegistry,
} from "./pipeline.ts";
import { latLonToVec } from "./util.ts";
import {
  type BrushOp,
  type Feature,
  type StageId,
  defaultInputs,
  updateInputs,
} from "./worldState.ts";

/** Small working stand-ins for the MVP stages, with a counter of how often each really ran. */
const runs: Record<string, number> = {};
const bump = (id: string) => (runs[id] = (runs[id] ?? 0) + 1);

function fakeStages(): StageDef[] {
  const base = listStages();
  const built = (id: StageId, patch: Partial<StageDef>): StageDef => ({
    ...base.find((d) => d.id === id)!,
    built: true,
    ...patch,
  });
  return [
    built("crust", {
      run: (ctx) => {
        bump("crust");
        const s = ctx.inputs.stages.crust;
        const f = evalStack(presetById(s.presetId).stack, ctx.inputs.seed + s.seedOffset, ctx.grid);
        return { rasters: { "crust.mask": f }, features: [] };
      },
    }),
    built("height", {
      run: (ctx) => {
        bump("height");
        const crust = ctx.raster("crust.mask");
        const h = new Float32Array(ctx.grid.count);
        for (let i = 0; i < h.length; i++)
          h[i] = (crust[i]! - 0.5) * 2000 * ctx.inputs.stages.height.mountainScale;
        let top = 0;
        for (let i = 1; i < h.length; i++) if (h[i]! > h[top]!) top = i;
        const peak: Feature = {
          id: `peak-${Math.round(ctx.grid.lat[top]! * 20)}-${Math.round(ctx.grid.lon[top]! * 20)}`,
          kind: "peak",
          stage: "height",
          geom: "point",
          position: [ctx.grid.x[top]!, ctx.grid.y[top]!, ctx.grid.z[top]!],
          props: {},
        };
        return { rasters: { "height.v0": h }, features: [peak] };
      },
    }),
    built("climate", {
      run: (ctx) => {
        bump("climate");
        const h = ctx.raster("height.v0");
        const t = new Float32Array(ctx.grid.count);
        for (let i = 0; i < t.length; i++) {
          t[i] =
            30 * Math.cos(ctx.grid.lat[i]!) -
            Math.max(0, h[i]!) / 150 +
            ctx.inputs.stages.climate.tempOffsetC;
        }
        return { rasters: { "climate.temp.mean": t }, features: [] };
      },
    }),
    built("water", {
      run: (ctx) => {
        bump("water");
        const t = ctx.raster("climate.temp.mean");
        return { rasters: { "water.wet": t.map((v) => (v > 10 ? 1 : 0)) }, features: [] };
      },
    }),
    built("biomes", {
      run: (ctx) => {
        bump("biomes");
        const t = ctx.raster("climate.temp.mean");
        return {
          rasters: { "biomes.id": Uint8Array.from(t, (v) => (v > 15 ? 2 : 1)) },
          features: [],
        };
      },
    }),
  ];
}

const raise = (): BrushOp => ({
  op: "brush",
  id: "e1",
  stage: "height",
  layer: "height.v0",
  mode: "raise",
  centre: [0, 1, 0],
  radius: 0.4,
  strength: 1,
  edge: "hard",
  amount: 5000,
});

function make() {
  for (const k of Object.keys(runs)) delete runs[k];
  return new Pipeline(defaultInputs(7, "Test"), {
    stages: [
      ...fakeStages(),
      ...listStages().filter(
        (d) => !d.built && !["crust", "height", "climate", "water", "biomes"].includes(d.id),
      ),
    ],
  });
}

describe("the stage registry", () => {
  beforeEach(resetStageRegistry);

  it("lists all 11 stages in spec order, unbuilt, with a clear marker", async () => {
    const all = listStages();
    expect(all.map((s) => s.id)).toEqual([
      "crust",
      "plates",
      "height",
      "climate",
      "water",
      "erosion",
      "biomes",
      "resources",
      "landmarks",
      "life",
      "civilisations",
    ]);
    expect(all.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(all.every((s) => !s.built)).toBe(true);
    expect(all.filter((s) => s.mvp).map((s) => s.id)).toEqual([
      "crust",
      "height",
      "climate",
      "water",
      "biomes",
    ]);
    const p = new Pipeline(defaultInputs(1));
    await expect(p.run("crust")).rejects.toBeInstanceOf(NotBuiltError);
    const report = await p.runAll();
    expect(report.ran).toEqual([]);
    expect(report.skipped).toHaveLength(11);
  });

  it("registerStage swaps in a real implementation", async () => {
    registerStage({
      ...listStages().find((d) => d.id === "crust")!,
      built: true,
      run: (ctx) => ({
        rasters: { "crust.mask": new Float32Array(ctx.grid.count).fill(1) },
        features: [],
      }),
    });
    const p = new Pipeline(defaultInputs(1));
    expect(p.def("crust").built).toBe(true);
    await p.run("crust");
    expect(p.status("crust")).toBe("generated");
    expect(p.raster("crust.mask")![0]).toBe(1);
  });
});

describe("statuses", () => {
  it("goes empty -> generated -> stale (only dependants) -> generated", async () => {
    const p = make();
    expect(p.status("crust")).toBe("empty");
    await p.runAll();
    for (const id of ["crust", "height", "climate", "water", "biomes"] as const)
      expect(p.status(id)).toBe("generated");
    expect(p.status("plates")).toBe("empty");

    // Climate setting: climate, water, biomes (and later stages) go stale; crust and height do not.
    p.setInputs(updateInputs(p.inputs, (d) => void (d.stages.climate.tempOffsetC = 5)));
    expect(p.status("crust")).toBe("generated");
    expect(p.status("height")).toBe("generated");
    expect(p.status("climate")).toBe("stale");
    expect(p.status("water")).toBe("stale");
    expect(p.status("biomes")).toBe("stale");

    // A river-threshold change touches only water and what reads it.
    await p.runAll();
    p.setInputs(updateInputs(p.inputs, (d) => void (d.stages.water.riverThresholdPct = 1)));
    expect(p.status("height")).toBe("generated");
    expect(p.status("climate")).toBe("generated");
    expect(p.status("water")).toBe("stale");
    expect(p.status("biomes")).toBe("stale"); // reads water

    // Sea level moves the coast, so climate (and all after it) goes stale, but not the heights.
    await p.runAll();
    p.setInputs(updateInputs(p.inputs, (d) => void (d.planet.seaLevelM = 50)));
    expect(p.status("crust")).toBe("generated");
    expect(p.status("height")).toBe("generated");
    expect(p.status("climate")).toBe("stale");
    expect(p.status("biomes")).toBe("stale");
  });

  it("an upstream change makes everything downstream stale, and runFrom rebuilds just those", async () => {
    const p = make();
    await p.runAll();
    const before = { ...runs };
    p.setInputs(updateInputs(p.inputs, (d) => void (d.stages.height.mountainScale = 2)));
    expect(p.statuses()).toMatchObject({
      crust: "generated",
      height: "stale",
      climate: "stale",
      water: "stale",
      biomes: "stale",
    });
    const report = await p.runFrom("height");
    expect(report.ran.map((r) => r.stage)).toEqual(["height", "climate", "water", "biomes"]);
    expect(runs["crust"]).toBe(before["crust"]);
    expect(runs["height"]).toBe(before["height"]! + 1);
    expect(p.status("biomes")).toBe("generated");
  });

  it("the seed changes everything; running one stage runs its missing dependencies", async () => {
    const p = make();
    await p.run("climate");
    expect(p.status("crust")).toBe("generated");
    expect(p.status("height")).toBe("generated");
    expect(p.status("water")).toBe("empty");
    p.setInputs(updateInputs(p.inputs, (d) => void (d.seed = 99)));
    expect(p.status("crust")).toBe("stale");
    expect(p.status("climate")).toBe("stale");
  });

  it("running a stage with a stale upstream leaves it stale until the upstream is rebuilt", async () => {
    const p = make();
    await p.runAll();
    p.setInputs(updateInputs(p.inputs, (d) => void (d.stages.height.roughness = 2)));
    await p.run("climate");
    expect(p.status("climate")).toBe("stale");
    await p.runFrom("height");
    expect(p.status("climate")).toBe("generated");
  });

  it("keeps resolutions separate", async () => {
    const p = make();
    await p.run("height", { n: PREVIEW_N });
    expect(p.status("height", PREVIEW_N)).toBe("generated");
    expect(p.status("height", FULL_N)).toBe("empty");
    await p.run("height", { n: FULL_N });
    expect(p.raster("height.v0", FULL_N)!.length).toBe(makeGrid(FULL_N).count);
    expect(p.resolutions()).toEqual([PREVIEW_N, FULL_N]);
  });
});

describe("edits and locks in the pipeline", () => {
  it("edited status; the edit is applied on top of generation and survives regeneration", async () => {
    const p = make();
    await p.runAll();
    const g = makeGrid(PREVIEW_N);
    const top = cellAt(g, 0, 1, 0);
    const generated = p.baseOutputs("height")!.rasters["height.v0"]![top]!;
    p.setInputs(updateInputs(p.inputs, (d) => void d.edits.push(raise())));
    expect(p.status("height")).toBe("edited");
    expect(p.raster("height.v0")![top]).toBeCloseTo(generated + 5000, 2);
    // Downstream saw a different height: stale, not regenerated behind the user's back.
    expect(p.status("climate")).toBe("stale");
    const heightRuns = runs["height"];
    expect(heightRuns).toBe(1);

    // Regenerate with a different seed: the edit is still there, on the new base.
    p.setInputs(updateInputs(p.inputs, (d) => void (d.seed = 1234)));
    await p.runFrom("crust");
    expect(p.status("height")).toBe("edited");
    const regenerated = p.baseOutputs("height")!.rasters["height.v0"]![top]!;
    expect(regenerated).not.toBe(generated);
    expect(p.raster("height.v0")![top]).toBeCloseTo(regenerated + 5000, 2);

    // And at the other resolution.
    await p.runFrom("crust", { n: FULL_N });
    const gf = makeGrid(FULL_N);
    const topF = cellAt(gf, 0, 1, 0);
    expect(p.raster("height.v0", FULL_N)![topF]).toBeCloseTo(
      p.baseOutputs("height", FULL_N)!.rasters["height.v0"]![topF]! + 5000,
      2,
    );
  });

  it("removing the edits re-applies instantly without regenerating", async () => {
    const p = make();
    await p.runAll();
    p.setInputs(updateInputs(p.inputs, (d) => void d.edits.push(raise())));
    p.setInputs(updateInputs(p.inputs, (d) => void (d.edits = [])));
    expect(p.status("height")).toBe("generated");
    expect(runs["height"]).toBe(1);
  });

  it("a region lock keeps its values through regeneration", async () => {
    const p = make();
    await p.runAll();
    const g = makeGrid(PREVIEW_N);
    const lock = lockRegion(g, p.outputs("height")!, "height", ["height.v0"], [1, 0, 0], 0.4);
    const c = cellAt(g, 1, 0, 0);
    const locked = p.raster("height.v0")![c]!;
    p.setInputs(updateInputs(p.inputs, (d) => void d.locks.push(lock)));
    expect(p.status("height")).toBe("edited");
    p.setInputs(
      updateInputs(p.inputs, (d) => void ((d.seed = 31337), (d.stages.height.mountainScale = 3))),
    );
    await p.runFrom("crust");
    expect(p.raster("height.v0")![c]).toBe(locked);
    expect(p.baseOutputs("height")!.rasters["height.v0"]![c]).not.toBe(locked);
  });

  it("a locked stage survives regeneration and never goes stale", async () => {
    const p = make();
    await p.runAll();
    const kept = p.outputs("height")!;
    p.setInputs(updateInputs(p.inputs, (d) => void d.locks.push(lockStage("height"))));
    expect(p.status("height")).toBe("locked");
    p.setInputs(
      updateInputs(p.inputs, (d) => void ((d.seed = 5), (d.stages.height.mountainScale = 2))),
    );
    expect(p.status("height")).toBe("locked");
    expect(p.status("crust")).toBe("stale");
    const report = await p.runAll();
    expect(report.skipped).toContainEqual({ stage: "height", reason: "locked" });
    expect(p.outputs("height")).toBe(kept);
    expect(runs["height"]).toBe(1);
    // Unlock: now it is stale like everything else.
    p.setInputs(updateInputs(p.inputs, (d) => void (d.locks = [])));
    expect(p.status("height")).toBe("stale");
  });

  it("feature ids stay stable and a locked feature stays put", async () => {
    const p = make();
    await p.runAll();
    const firstId = p.outputs("height")!.features[0]!.id;
    const lock = lockFeature({ ...p.outputs("height")!.features[0]!, props: { name: "Kept" } });
    p.setInputs(updateInputs(p.inputs, (d) => void d.locks.push(lock)));
    p.setInputs(updateInputs(p.inputs, (d) => void (d.stages.crust.seedOffset = 3)));
    await p.runFrom("crust");
    const f = p.outputs("height")!.features.find((x) => x.id === firstId)!;
    expect(f.props.name).toBe("Kept");
  });
});

describe("preview, commit, discard", () => {
  it("shows old and new without committing, then commits or discards", async () => {
    const p = make();
    await p.runAll();
    const old = p.outputs("height")!;
    p.setInputs(updateInputs(p.inputs, (d) => void (d.stages.height.mountainScale = 2)));
    const pv = await p.preview("height");
    expect(pv.before).toBe(old);
    expect(pv.after).not.toBe(old);
    const diff = pv.layers.find((l) => l.layer === "height.v0")!;
    expect(diff.changedFraction).toBeGreaterThan(0.5);
    expect(diff.maxAbsDelta).toBeGreaterThan(100);
    expect(p.outputs("height")).toBe(old);
    expect(p.status("height")).toBe("stale");
    expect(p.previews()).toEqual(["height"]);

    p.discard("height");
    expect(p.previews()).toEqual([]);
    expect(p.outputs("height")).toBe(old);

    await p.preview("height");
    expect(p.commit("height")).toEqual(["height"]);
    expect(p.outputs("height")).toBe(pv.after === old ? old : p.outputs("height"));
    expect(p.outputs("height")).not.toBe(old);
    expect(p.status("height")).toBe("generated");
    expect(p.status("climate")).toBe("stale");
  });

  it("a preview of an empty stage has no 'before', and an out-of-date preview cannot commit", async () => {
    const p = make();
    const pv = await p.preview("crust");
    expect(pv.before).toBeNull();
    expect(p.status("crust")).toBe("empty");
    p.commit("crust");
    expect(p.status("crust")).toBe("generated");

    const pv2 = await p.preview("crust", { force: true });
    expect(pv2.featuresKept).toBe(0);
    p.setInputs(updateInputs(p.inputs, (d) => void (d.seed = 2)));
    expect(p.previews()).toEqual([]); // dropped by the input change
    expect(p.commit("crust")).toEqual([]);
  });
});

describe("running", () => {
  it("reports progress and can be cancelled", async () => {
    const p = make();
    const seen: number[] = [];
    await p.runAll({ onProgress: (e) => seen.push(e.overall) });
    expect(seen.length).toBeGreaterThan(0);
    expect(Math.max(...seen)).toBeLessThanOrEqual(1);

    const q = make();
    const signal = { aborted: false };
    const run = q.runAll({
      signal,
      onProgress: (e) => {
        if (e.stage === "height") signal.aborted = true;
      },
    });
    await expect(run).rejects.toBeInstanceOf(CancelledError);
    expect(q.status("crust")).toBe("generated");
    expect(q.status("height")).toBe("empty");
  });

  it("guards stage authors: wrong raster size and undeclared dependencies", async () => {
    const bad = new Pipeline(defaultInputs(1), {
      stages: listStages().map((d) =>
        d.id === "crust"
          ? {
              ...d,
              built: true,
              run: () => ({ rasters: { "crust.mask": new Float32Array(3) }, features: [] }),
            }
          : d,
      ),
    });
    await expect(bad.run("crust")).rejects.toThrow(/expected/);
    const sneaky = new Pipeline(defaultInputs(1), {
      stages: listStages().map((d) => {
        if (d.id === "crust")
          return {
            ...d,
            built: true,
            run: (c: Parameters<StageDef["run"]>[0]) => ({
              rasters: { "crust.mask": new Float32Array(c.grid.count) },
              features: [],
            }),
          };
        if (d.id === "water")
          return {
            ...d,
            built: true,
            deps: ["crust" as const],
            run: (c: Parameters<StageDef["run"]>[0]) => (
              c.upstream("height"),
              { rasters: {}, features: [] }
            ),
          };
        return d;
      }),
    });
    await expect(sneaky.run("water")).rejects.toThrow(/did not declare/);
  });

  it("undo through History brings the earlier results back without recomputing", async () => {
    const p = make();
    const h = new History(p.inputs);
    await p.runAll();
    h.apply("more mountains", (d) => void (d.stages.height.mountainScale = 2));
    p.setInputs(h.current);
    await p.runFrom("height");
    expect(runs["height"]).toBe(2);
    p.setInputs(h.undo()!);
    expect(p.status("height")).toBe("stale");
    await p.runFrom("height");
    expect(p.status("biomes")).toBe("generated");
    expect(runs["height"]).toBe(2); // recovered from the archive, not recomputed
    expect(runs["biomes"]).toBe(2);
  });

  it("lists the stages with their statuses for the panel", async () => {
    const p = make();
    await p.run("crust");
    const rows = p.stages();
    expect(rows[0]).toMatchObject({ id: "crust", number: 1, status: "generated", built: true });
    expect(rows[1]).toMatchObject({ id: "plates", status: "empty", built: false });
    expect(p.dependents("height")).toEqual([
      "climate",
      "water",
      "erosion",
      "biomes",
      "resources",
      "landmarks",
      "life",
      "civilisations",
    ]);
  });

  it("changes a placed feature with no regeneration (user features stay inputs)", () => {
    const i = updateInputs(defaultInputs(1), (d) => {
      d.userFeatures.push({
        id: "u1",
        kind: "settlement",
        position: latLonToVec(0.1, 0.2),
        props: {},
      });
    });
    expect(i.userFeatures).toHaveLength(1);
  });
});

describe("optional dependencies", () => {
  beforeEach(() => {
    resetStageRegistry();
    for (const k of Object.keys(runs)) delete runs[k];
  });

  /** Heights (A) that a stage (B) reads when they have been run, a stage (C) after B. */
  function stages(): StageDef[] {
    const base = listStages();
    const mk = (id: StageId, patch: Partial<StageDef>): StageDef => ({
      ...base.find((d) => d.id === id)!,
      built: true,
      ...patch,
    });
    return [
      mk("crust", {
        deps: [],
        inputsOf: () => null,
        run: (ctx) => ({
          rasters: { "crust.mask": new Float32Array(ctx.grid.count).fill(1) },
          features: [],
        }),
      }),
      mk("height", {
        deps: ["crust"],
        inputsOf: (i) => i.stages.height,
        run: (ctx) => ({
          rasters: { "height.v0": new Float32Array(ctx.grid.count).fill(10) },
          features: [],
        }),
      }),
      mk("erosion", {
        deps: ["height"],
        inputsOf: (i) => i.stages.erosion,
        run: (ctx) => ({
          rasters: { "erosion.height": new Float32Array(ctx.grid.count).fill(7) },
          features: [],
        }),
      }),
      mk("biomes", {
        deps: ["height"],
        optionalDeps: ["erosion"],
        inputsOf: () => null,
        run: (ctx) => {
          bump("biomes");
          const eroded = ctx.has("erosion");
          const h = eroded ? ctx.raster("erosion.height") : ctx.raster("height.v0");
          return {
            rasters: { "biomes.class": new Uint8Array(ctx.grid.count).fill(h[0]!) },
            features: [],
          };
        },
      }),
    ];
  }

  it("reads the optional stage when it has results and does without when it has none, never running it", async () => {
    const p = new Pipeline(defaultInputs(1), { stages: stages() });
    await p.run("biomes");
    expect(p.outputs("erosion")).toBeNull();
    expect(p.raster("biomes.class")![0]).toBe(10);
    expect(p.status("biomes")).toBe("generated");
    await p.run("erosion");
    expect(p.status("biomes")).toBe("stale");
    await p.run("biomes");
    expect(p.raster("biomes.class")![0]).toBe(7);
    expect(p.status("biomes")).toBe("generated");
  });

  it("makes the reader stale when the optional stage's own inputs change, and puts the optional stage first", async () => {
    const p = new Pipeline(defaultInputs(1), { stages: stages() });
    await p.run("erosion");
    await p.run("biomes");
    p.setInputs(updateInputs(p.inputs, (d) => void (d.stages.erosion.strength = 2)));
    expect(p.status("erosion")).toBe("stale");
    expect(p.status("biomes")).toBe("stale");
    expect(p.dependents("erosion")).toContain("biomes");
    const order = p.stages().map((s) => s.id);
    expect(order.indexOf("erosion")).toBeLessThan(order.indexOf("biomes"));
    // The panel counts it as upstream.
    expect(p.stages().find((s) => s.id === "biomes")!.deps).toEqual(["height", "erosion"]);
  });

  it("does not run the optional stage when asked to run the reader, and stays up to date after a re-run", async () => {
    const p = new Pipeline(defaultInputs(1), { stages: stages() });
    const report = await p.runFrom("height");
    expect(report.ran.map((r) => r.stage)).toEqual(["height", "erosion", "biomes"]);
    const again = await p.run("biomes", { force: true });
    expect(again.action).toBe("generated");
    expect(p.status("erosion")).toBe("generated");
    expect(p.status("biomes")).toBe("generated");
  });

  it("is a stage hash like any other when there are no optional stages: nothing changes for them", async () => {
    const withOptional = stages();
    const without = withOptional.map((d) => (d.id === "biomes" ? { ...d, optionalDeps: [] } : d));
    const a = new Pipeline(defaultInputs(1), { stages: withOptional });
    const b = new Pipeline(defaultInputs(1), { stages: without });
    await a.run("biomes");
    await b.run("biomes");
    expect(a.status("biomes")).toBe("generated");
    expect(b.status("biomes")).toBe("generated");
  });

  it("copes with an optional stage that is not in the pipeline at all", async () => {
    const list = stages().filter((d) => d.id !== "erosion");
    const p = new Pipeline(defaultInputs(1), { stages: list });
    await p.run("biomes");
    expect(p.raster("biomes.class")![0]).toBe(10);
  });
});
