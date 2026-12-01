import { afterEach, describe, expect, it } from "vitest";
import { PREVIEW_N } from "../../../wizard/core/grid.ts";
import { Pipeline, resetStageRegistry } from "../../../wizard/core/pipeline.ts";
import {
  defaultInputs,
  platesSettingsSchema,
  updateInputs,
} from "../../../wizard/core/worldState.ts";
import type { Frame, StageRow } from "../../../wizard/engine/index.ts";
import {
  colourCells,
  legendOf,
  makeGrid,
  viewHasData,
  VIEWS,
  worldOf,
} from "../../../wizard/index.ts";
import { registerWizardStages } from "../../../wizard/stages/index.ts";
import {
  MODE_LABELS,
  STAGE_BRUSHES,
  brushFor,
  stampOp,
  DEFAULT_BRUSH,
} from "../tools/brushModel.ts";
import { staleChain } from "../viewModel.ts";
import { PLATES_LATER } from "./Controls.tsx";
import {
  NO_TECTONICS,
  platesOfFrame,
  presentStep,
  snapshotCount,
  stepWords,
  tectonicsDraw,
  tectonicsLines,
} from "./model.ts";

afterEach(() => resetStageRegistry());

async function frameOf(mode: "forward" | "inferred"): Promise<Frame> {
  registerWizardStages();
  const inputs = updateInputs(defaultInputs(48213), (d) => {
    d.stages.plates = platesSettingsSchema.parse({ enabled: true, mode });
  });
  const p = new Pipeline(inputs, { resolution: PREVIEW_N });
  await p.run("plates", { n: PREVIEW_N });
  const rasters: Frame["rasters"] = {};
  for (const id of ["crust", "plates"] as const) Object.assign(rasters, p.outputs(id)!.rasters);
  return { n: PREVIEW_N, version: "t", rasters, features: p.outputs("plates")!.features };
}

describe("the screen's tectonics", () => {
  it("reads the plates, the timeline and its words from a frame", async () => {
    const f = await frameOf("forward");
    expect(platesOfFrame(f)).toHaveLength(10);
    expect(platesOfFrame(null)).toEqual([]);
    expect(snapshotCount(f)).toBe(11);
    expect(presentStep(f)).toBe(10);
    expect(stepWords(10, 11, 200)).toBe("Present");
    expect(stepWords(5, 11, 200)).toBe("100 Myr ago");
    expect(stepWords(0, 11, 200)).toBe("Start, 200 Myr ago");
    expect(stepWords(0, 1, 200)).toBe("Present");
    const lines = tectonicsLines(f);
    expect(lines[0]).toMatch(/^10 plates meet along \d+ stretches of boundary/);
    expect(tectonicsLines(null)).toEqual([]);
  });

  it("draws boundaries, one arrow per plate and the hotspots, at the present and at an earlier step", async () => {
    const f = await frameOf("forward");
    const now = tectonicsDraw(f, null);
    expect(now.lines.length).toBeGreaterThan(3);
    expect(now.arrows.length).toBeGreaterThan(5);
    expect(now.hotspots.length).toBeGreaterThan(0);
    expect(now.tracks.length).toBeGreaterThan(0);
    const start = tectonicsDraw(f, 0);
    expect(start.lines.length).toBeGreaterThan(3);
    // The plates have moved: the lines are not the same ones.
    expect(JSON.stringify(start.lines)).not.toBe(JSON.stringify(now.lines));
    // The present step is the same as asking for the present.
    expect(tectonicsDraw(f, 10).lines.length).toBe(now.lines.length);
    expect(tectonicsDraw(null, null)).toBe(NO_TECTONICS);
    const inferred = tectonicsDraw(await frameOf("inferred"), null);
    expect(inferred.lines.length).toBeGreaterThan(3);
  });

  it("is a layer with a key, shown where there is data, and drawn from the plates and their crust", async () => {
    const f = await frameOf("forward");
    const grid = makeGrid(PREVIEW_N);
    const world = worldOf(grid, f.rasters, 0);
    const def = VIEWS.find((v) => v.id === "plates")!;
    expect(viewHasData(def, world)).toBe(true);
    expect(viewHasData(def, worldOf(grid, {}, 0))).toBe(false);
    const present = colourCells("plates", world, { month: "year" });
    const start = colourCells("plates", world, { month: "year", step: 0 });
    expect(present.length).toBe(grid.count * 4);
    expect(Array.from(present)).not.toEqual(Array.from(start));
    for (let i = 0; i < grid.count; i++) expect(present[i * 4 + 3]).toBe(255);
    const legend = legendOf("plates");
    expect(legend.stops.map((s) => s.label)).toEqual(
      expect.arrayContaining([
        "Subduction zone",
        "Collision",
        "Rift or spreading ridge",
        "Hotspot",
      ]),
    );
    // Light over continental crust, dark over ocean crust.
    expect(legend.stops[0]!.colour).not.toBe(legend.stops[1]!.colour);
  });

  it("has a brush that draws a plate, and lists what is coming later", () => {
    expect(STAGE_BRUSHES.plates).toMatchObject({
      stage: "plates",
      layer: "plates.start",
      modes: ["plate"],
    });
    expect(MODE_LABELS.plate).toBe("Draw a plate");
    const op = stampOp({
      id: "s.0",
      brush: STAGE_BRUSHES.plates!,
      mode: "plate",
      settings: { ...DEFAULT_BRUSH, plate: 3 },
      centre: [0, 0, 1],
      radius: 0.1,
    });
    expect(op).toMatchObject({
      op: "brush",
      stage: "plates",
      layer: "plates.start",
      mode: "paint",
      value: 3,
    });
    const row = {
      id: "plates",
      built: true,
      locked: false,
      hasOutputs: true,
      title: "Tectonic plates",
    } as StageRow;
    expect(brushFor("plates", [row], (l) => l === "plates.start").ok).toBe(true);
    expect(brushFor("plates", [{ ...row, hasOutputs: false }], () => false)).toMatchObject({
      ok: false,
    });
    expect(PLATES_LATER.length).toBeGreaterThanOrEqual(4);
  });

  it("does not put an optional stage that is off in the chain a stage runs first", () => {
    const row = (id: string, deps: string[], extra: Partial<StageRow> = {}): StageRow =>
      ({
        id,
        number: 1,
        title: id,
        deps,
        built: true,
        status: "empty",
        locked: false,
        hasOutputs: false,
        reason: null,
        ...extra,
      }) as StageRow;
    const rows = [
      row("crust", [], { status: "generated", hasOutputs: true }),
      row("plates", ["crust"], { optional: true, off: true }),
      row("height", ["crust", "plates"]),
    ];
    expect(staleChain(rows, "height").map((r) => r.id)).toEqual([]);
    // Turned on, and never run, it is part of what runs first.
    rows[1] = { ...rows[1]!, off: false };
    expect(staleChain(rows, "height").map((r) => r.id)).toEqual(["plates"]);
  });
});
