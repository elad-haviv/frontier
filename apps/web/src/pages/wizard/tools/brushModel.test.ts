import { describe, expect, it } from "vitest";
import {
  type EditOp,
  Pipeline,
  applyEdits,
  defaultInputs,
  hasEdits,
  makeGrid,
  updateInputs,
} from "../../../wizard/index.ts";
import type { StageRow } from "../../../wizard/engine/index.ts";
import {
  MAX_STAMPS_PER_STROKE,
  STAGE_BRUSHES,
  StrokeSampler,
  brushFor,
  clearAreaLocks,
  clearStageEdits,
  handWork,
  modeFor,
  newStrokeId,
  opposite,
  radiusRad,
  spacingFor,
  stampOp,
  DEFAULT_BRUSH,
  uses,
} from "./brushModel.ts";

const row = (id: string, over: Partial<StageRow> = {}): StageRow => ({
  id: id as StageRow["id"],
  number: 1,
  title: id[0]!.toUpperCase() + id.slice(1),
  deps: [],
  built: true,
  status: "generated",
  locked: false,
  hasOutputs: true,
  reason: null,
  ...over,
});
const has = () => true;

describe("brushFor", () => {
  it("offers the stage's own brush", () => {
    const a = brushFor("height", [row("height")], has);
    expect(a.ok && a.brush.layer).toBe("height.v0");
    const c = brushFor("crust", [row("crust")], has);
    expect(c.ok && c.brush.modes).toEqual(["land", "sea", "lock"]);
    const b = brushFor("biomes", [row("biomes")], has);
    expect(b.ok && b.brush.modes).toContain("paint");
  });

  it("says why there is none", () => {
    const why = (r: ReturnType<typeof brushFor>) => (r.ok ? "" : r.reason);
    expect(why(brushFor("planet", [], has))).toMatch(/stage/);
    expect(why(brushFor("climate", [row("climate")], has))).toMatch(/Climate cannot be painted/);
    expect(why(brushFor("water", [row("water")], has))).toMatch(/Rivers follow/);
    expect(
      why(brushFor("height", [row("height", { hasOutputs: false, status: "empty" })], has)),
    ).toMatch(/Run Height first/);
    expect(why(brushFor("height", [row("height")], () => false))).toMatch(/Run Height first/);
    expect(why(brushFor("height", [row("height", { locked: true })], has))).toMatch(/Unlock/);
    expect(why(brushFor("resources", [row("resources", { built: false })], has))).toMatch(
      /Resources cannot be painted/,
    );
    expect(why(brushFor("erosion", [row("erosion")], has))).toBe(
      "Erosion cannot be painted. Paint Heights instead.",
    );
  });
});

describe("modes", () => {
  it("falls back to the stage's first mode", () => {
    expect(modeFor(STAGE_BRUSHES.crust!, "raise")).toBe("land");
    expect(modeFor(STAGE_BRUSHES.height!, "smooth")).toBe("smooth");
  });
  it("Alt inverts raise and land", () => {
    expect(opposite("raise")).toBe("lower");
    expect(opposite("sea")).toBe("land");
    expect(opposite("smooth")).toBe("smooth");
  });
  it("shows only the controls a mode uses", () => {
    expect(uses("set")).toEqual({
      strength: true,
      height: true,
      biome: false,
      plate: false,
      edge: true,
    });
    expect(uses("paint").biome).toBe(true);
    expect(uses("lock").edge).toBe(false);
  });
  it("sizes the brush from kilometres on this planet", () => {
    expect(radiusRad(637.1, 1)).toBeCloseTo(0.1, 3);
    expect(radiusRad(637.1, 2)).toBeCloseTo(0.05, 3);
    expect(radiusRad(1e9, 1)).toBeLessThanOrEqual(1.2);
  });
});

describe("a stroke", () => {
  const along = (n: number, step: number): [number, number, number][] =>
    Array.from({ length: n }, (_, i) => [Math.sin(i * step), 0, Math.cos(i * step)]);

  it("stamps the first point, then only after the spacing", () => {
    const s = new StrokeSampler(0.1);
    expect(s.add([0, 0, 1])).toHaveLength(1);
    expect(s.add([Math.sin(0.04), 0, Math.cos(0.04)])).toHaveLength(0);
    expect(s.add([Math.sin(0.12), 0, Math.cos(0.12)])).toHaveLength(1);
  });

  it("fills in a fast flick evenly", () => {
    const s = new StrokeSampler(0.1);
    s.add([0, 0, 1]);
    const out = s.add([Math.sin(0.55), 0, Math.cos(0.55)]);
    expect(out).toHaveLength(5);
    expect(Math.acos(out[0]![2])).toBeCloseTo(0.1, 5);
    expect(Math.acos(out[4]![2])).toBeCloseTo(0.5, 5);
  });

  it("stops at the cap", () => {
    const s = new StrokeSampler(0.01, 5);
    let total = 0;
    for (const p of along(50, 0.02)) total += s.add(p).length;
    expect(total).toBe(5);
    expect(MAX_STAMPS_PER_STROKE).toBeGreaterThan(100);
  });

  it("spaces locks wider than paint", () => {
    expect(spacingFor("lock", 0.2)).toBeGreaterThan(spacingFor("raise", 0.2));
  });

  it("makes unique stroke ids", () => {
    expect(newStrokeId()).not.toBe(newStrokeId());
  });
});

describe("stampOp", () => {
  const base = { id: "s1.0", centre: [0, 0, 1] as [number, number, number], radius: 0.1 };
  const op = (mode: Parameters<typeof stampOp>[0]["mode"], stage: "crust" | "height" | "biomes") =>
    stampOp({
      ...base,
      brush: STAGE_BRUSHES[stage]!,
      mode,
      settings: { ...DEFAULT_BRUSH, strength: 0.4 },
    });

  it("builds the ops each mode needs", () => {
    expect(op("land", "crust")).toMatchObject({
      layer: "crust.mask",
      mode: "land",
      value: 1,
      strength: 1,
    });
    expect(op("sea", "crust")).toMatchObject({ mode: "sea", value: 0 });
    expect(op("raise", "height")).toMatchObject({
      layer: "height.v0",
      mode: "raise",
      strength: 0.4,
    });
    expect(op("set", "height")).toMatchObject({ mode: "set", value: DEFAULT_BRUSH.heightM });
    expect(op("paint", "biomes")).toMatchObject({
      layer: "biomes.class",
      value: DEFAULT_BRUSH.biome,
    });
    expect(op("lock", "height")).toBeNull();
  });

  it("changes a raster the way the mode says", () => {
    const grid = makeGrid(16);
    const heights = { rasters: { "height.v0": new Float32Array(grid.count) }, features: [] };
    const raise = op("raise", "height")!;
    const out = applyEdits("height", heights, [raise], grid);
    const centre = Array.from(out.rasters["height.v0"]!).reduce((m, v) => Math.max(m, v), 0);
    expect(centre).toBeGreaterThan(5);
    const mask = { rasters: { "crust.mask": new Uint8Array(grid.count).fill(1) }, features: [] };
    const sea = applyEdits("crust", mask, [{ ...op("sea", "crust")!, edge: "hard" }], grid);
    expect(Array.from(sea.rasters["crust.mask"]!).some((v) => v === 0)).toBe(true);
  });
});

describe("a stage's hand work", () => {
  const withWork = () => {
    const inputs = updateInputs(defaultInputs(3), (d) => {
      const o = (id: string, stage: "crust" | "height") =>
        ({
          op: "brush",
          id,
          stage,
          layer: stage === "crust" ? "crust.mask" : "height.v0",
          mode: "raise",
          centre: [0, 0, 1],
          radius: 0.1,
          strength: 1,
          edge: "soft",
        }) satisfies EditOp;
      d.edits.push(o("a.0", "height"), o("a.1", "height"), o("b.0", "height"), o("c.0", "crust"));
      d.locks.push(
        {
          kind: "region",
          id: "l1.0",
          stage: "height",
          centre: [0, 0, 1],
          radius: 0.1,
          n: 32,
          layers: {},
        },
        {
          kind: "region",
          id: "l1.1",
          stage: "height",
          centre: [0, 0, 1],
          radius: 0.1,
          n: 32,
          layers: {},
        },
        { kind: "stage", id: "lock-stage-crust", stage: "crust" },
      );
    });
    return inputs;
  };

  it("counts strokes by their id prefix, and areas the same way", () => {
    const w = handWork(withWork(), "height");
    expect(w).toEqual({ strokes: 2, areas: 1, other: 0 });
    expect(handWork(withWork(), "crust")).toEqual({ strokes: 1, areas: 0, other: 0 });
  });

  it("clears one stage's edits and nothing else", () => {
    const next = updateInputs(withWork(), (d) => clearStageEdits(d, "height"));
    expect(next.edits.map((e) => e.stage)).toEqual(["crust"]);
    expect(hasEdits(next, "height")).toBe(true); // the areas are still there
  });

  it("unlocks areas but keeps a stage lock", () => {
    const next = updateInputs(withWork(), (d) => clearAreaLocks(d, "height"));
    expect(next.locks.map((l) => l.kind)).toEqual(["stage"]);
  });
});

describe("edits survive a re-run", () => {
  it("a stroke is replayed on top of a regenerated stage, and clearing it brings the stage back", async () => {
    const { registerWizardStages } = await import("../../../wizard/stages/index.ts");
    registerWizardStages();
    const inputs = defaultInputs(11);
    const p = new Pipeline(inputs);
    await p.runAll();
    const before = Float32Array.from(p.raster("height.v0")!);
    const stroke = stampOp({
      id: "t.0",
      brush: STAGE_BRUSHES.height!,
      mode: "raise",
      settings: { ...DEFAULT_BRUSH, strength: 1 },
      centre: [0, 0, 1],
      radius: 0.3,
    })!;
    p.setInputs(updateInputs(inputs, (d) => void d.edits.push(stroke)));
    expect(p.status("height")).toBe("edited");
    expect(p.status("climate")).toBe("stale");
    const raised = Float32Array.from(p.raster("height.v0")!);
    expect(raised.some((v, i) => v !== before[i])).toBe(true);
    await p.run("height", { force: true });
    expect(Array.from(p.raster("height.v0")!)).toEqual(Array.from(raised));
    p.setInputs(updateInputs(p.inputs, (d) => clearStageEdits(d, "height")));
    expect(Array.from(p.raster("height.v0")!)).toEqual(Array.from(before));
  });

  it("a locked area keeps its values when the crust is made from another preset", async () => {
    const { registerWizardStages } = await import("../../../wizard/stages/index.ts");
    const { lockRegion } = await import("../../../wizard/index.ts");
    registerWizardStages();
    const inputs = defaultInputs(21);
    const p = new Pipeline(inputs);
    await p.runAll();
    const grid = makeGrid(p.resolution);
    const out = p.outputs("crust")!;
    const centre: [number, number, number] = [0, 0, 1];
    const lock = lockRegion(grid, out, "crust", Object.keys(out.rasters), centre, 0.5, "k.0");
    const locked = lock.layers["crust.mask"]!.cells;
    const kept = locked.map((c) => out.rasters["crust.mask"]![c]);
    p.setInputs(
      updateInputs(inputs, (d) => {
        d.locks.push(lock);
        d.stages.crust.presetId = "archipelago";
        d.stages.crust.landFraction = 0.12;
      }),
    );
    await p.run("crust", { force: true });
    const after = p.outputs("crust")!.rasters["crust.mask"]!;
    expect(locked.map((c) => after[c])).toEqual(kept);
    // ...while elsewhere the new preset made a different world.
    const base = out.rasters["crust.mask"]!;
    let differs = 0;
    for (let i = 0; i < after.length; i++)
      if (!locked.includes(i) && after[i] !== base[i]) differs++;
    expect(differs).toBeGreaterThan(0);
  });
});

describe("the Life brush paints one species' range", () => {
  const life = [row("life")];
  const layer = "life.range.sp-1a2b3c4d";

  it("needs a species picked, and then paints its range layer", () => {
    const none = brushFor("life", life, has);
    expect(none.ok).toBe(false);
    expect(none.ok ? "" : none.reason).toMatch(/Pick a species/);
    const a = brushFor("life", life, has, layer);
    expect(a.ok && a.brush.layer).toBe(layer);
    expect(a.ok && a.brush.modes).toEqual(["include", "exclude"]);
    expect(STAGE_BRUSHES.life!.layer).toBe("");
    expect(brushFor("life", life, () => false, layer).ok).toBe(false);
  });

  it("adds to a range by painting 100 and takes from it by painting 0, and Alt does the opposite", () => {
    const a = brushFor("life", life, has, layer);
    if (!a.ok) throw new Error("no brush");
    const common = {
      id: "s.0",
      brush: a.brush,
      settings: DEFAULT_BRUSH,
      centre: [0, 0, 1] as [number, number, number],
      radius: 0.1,
    };
    const add = stampOp({ ...common, mode: "include" })!;
    expect(add).toMatchObject({ stage: "life", layer, mode: "paint", value: 100, strength: 1 });
    expect(stampOp({ ...common, mode: "exclude" })).toMatchObject({ layer, value: 0 });
    expect(opposite("include")).toBe("exclude");
    expect(opposite("exclude")).toBe("include");
    expect(uses("include")).toMatchObject({
      strength: false,
      height: false,
      biome: false,
      edge: true,
    });
  });

  it("counts a range painted by hand as the stage's own hand work", () => {
    const a = brushFor("life", life, has, layer);
    if (!a.ok) throw new Error("no brush");
    const op = stampOp({
      id: "s9.0",
      brush: a.brush,
      mode: "include",
      settings: DEFAULT_BRUSH,
      centre: [0, 0, 1],
      radius: 0.1,
    })!;
    const d = updateInputs(defaultInputs(1), (w) => void w.edits.push(op));
    expect(handWork(d, "life")).toEqual({ strokes: 1, areas: 0, other: 0 });
    expect(updateInputs(d, (w) => clearStageEdits(w, "life")).edits).toEqual([]);
  });
});
