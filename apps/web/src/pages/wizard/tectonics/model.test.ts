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
  PLATE_LAND_HEX,
  colourCells,
  legendOf,
  makeGrid,
  plateRgb,
  plateSlots,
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
  type PlateInfo,
  boundaryLengths,
  landChange,
  plateAt,
  plateLabel,
  plateOutline,
  rowScroll,
  smoothRing,
  snapToLines,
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
    expect(stepWords(10, 11, 200)).toBe("Today");
    expect(stepWords(5, 11, 200)).toBe("100 million years ago");
    expect(stepWords(0, 11, 200)).toBe("Start, 200 million years ago");
    expect(stepWords(0, 1, 200)).toBe("Today");
    const lines = tectonicsLines(f);
    expect(lines[0]).toMatch(
      /^10 plates\. Where they meet: [\d,]+ km pull apart, [\d,]+ km dive under, [\d,]+ km crush together, [\d,]+ km slide past\.$/,
    );
    expect(lines.join(" ")).not.toMatch(/stretch/);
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

  it("finds the plate under a point of the map, and outlines the open plate at the step shown", async () => {
    const f = await frameOf("forward");
    const plates = platesOfFrame(f);
    // A point inside a plate reads as that plate, today and at the start of the history.
    for (const step of [null, 0]) {
      const map = (
        step === null ? f.rasters["plates.id"] : f.rasters["plates.snap.plate.00"]
      ) as Uint8Array;
      const grid = makeGrid(f.n);
      const cell = map.findIndex((v) => v === plates[2]!.index);
      const at: [number, number, number] = [grid.x[cell]!, grid.y[cell]!, grid.z[cell]!];
      expect(plateAt(f, step, at)).toBe(plates[2]!.index);
      const rings = plateOutline(f, step, plates[2]!.index);
      expect(rings.length).toBeGreaterThan(0);
      // Each ring is closed, so the line goes all the way round.
      for (const r of rings) expect(r[r.length - 1]).toEqual(r[0]);
    }
    // The outline moves with the plate over the history.
    expect(JSON.stringify(plateOutline(f, 0, plates[2]!.index))).not.toBe(
      JSON.stringify(plateOutline(f, null, plates[2]!.index)),
    );
    // The draw of the boundaries carries no outline of its own: the page adds the open plate's.
    expect(tectonicsDraw(f, null).outline).toEqual([]);
    expect(plateAt(null, null, [0, 0, 1])).toBeNull();
    expect(plateOutline(f, null, 99)).toEqual([]);
  });

  it("smooths an outline: a run of steps becomes a straight line, and the ring stays closed", () => {
    // A staircase of unit steps round a small square patch of the sphere, near the pole.
    const stairs: [number, number, number][] = [];
    const at = (x: number, y: number): [number, number, number] => {
      const len = Math.hypot(x, y, 1);
      return [x / len, y / len, 1 / len];
    };
    for (let k = 0; k < 6; k++) stairs.push(at(k * 0.01, k * 0.01), at((k + 1) * 0.01, k * 0.01));
    stairs.push(at(0.06, 0.2), at(0, 0.2));
    const smooth = smoothRing(stairs);
    expect(smooth[smooth.length - 1]).toEqual(smooth[0]);
    for (const p of smooth) expect(Math.hypot(...p)).toBeCloseTo(1, 9);
    // Along the staircase the smoothed points lie on one line (x - y is the same for all), where
    // the raw corners swing a whole step from side to side.
    const along = smooth
      .map((p) => [p[0] / p[2], p[1] / p[2]] as const)
      .filter(([x, y]) => x > 0.012 && x < 0.048 && y < 0.05);
    expect(along.length).toBeGreaterThan(6);
    const side = along.map(([x, y]) => x - y);
    expect(Math.max(...side) - Math.min(...side)).toBeLessThan(0.0005);
    const raw = stairs.slice(2, 10).map((p) => p[0] / p[2] - p[1] / p[2]);
    expect(Math.max(...raw) - Math.min(...raw)).toBeGreaterThan(0.009);
  });

  it("draws the open plate's outline onto the boundary lines that run along it", async () => {
    const f = await frameOf("inferred");
    const grid = makeGrid(f.n);
    const lines = tectonicsDraw(f, null).lines;
    const dist = (pt: readonly number[], ring: readonly (readonly number[])[]): number => {
      let best = 9;
      for (let i = 0; i + 1 < ring.length; i++) {
        for (let t = 0; t <= 1; t += 0.1) {
          const q = [0, 1, 2].map((k) => ring[i]![k]! * (1 - t) + ring[i + 1]![k]! * t);
          const m = Math.hypot(q[0]!, q[1]!, q[2]!);
          const d = (pt[0]! * q[0]! + pt[1]! * q[1]! + pt[2]! * q[2]!) / m;
          best = Math.min(best, Math.acos(Math.max(-1, Math.min(1, d))));
        }
      }
      return best;
    };
    // How far, in cells, the vertices of the lines along a plate lie from its outline.
    const apart = (index: number, drawn: typeof lines): number => {
      const rings = plateOutline(f, null, index, drawn);
      let worst = 0;
      for (const l of lines) {
        if (!l.plates?.includes(index)) continue;
        for (const v of l.points)
          worst = Math.max(worst, Math.min(...rings.map((r) => dist(v, r))) / grid.cellWidth);
      }
      return worst;
    };
    const plates = platesOfFrame(f);
    // The lines are simplified, so the plain outline strays from them by half a cell or more...
    const plain = Math.max(...plates.map((p) => apart(p.index, [])));
    expect(plain).toBeGreaterThan(0.4);
    // ...and drawn onto them it keeps within a fifth of a cell, for every plate.
    for (const p of plates) expect(apart(p.index, lines)).toBeLessThan(0.2);
    // A ring stays closed, and a line far from it leaves it as it was.
    for (const p of plates)
      for (const r of plateOutline(f, null, p.index, lines)) expect(r[r.length - 1]).toEqual(r[0]);
    const ring = plateOutline(f, null, plates[0]!.index);
    const far: [number, number, number][] = [
      [0, 0, 1],
      [0.001, 0, 1],
    ];
    expect(snapToLines(ring[0]!, [far], 0.001).slice(1, -1)).toEqual(ring[0]!.slice(1, -1));
  });

  it("brings an opened row into view only when the map stays in sight", () => {
    const view = { top: 0, bottom: 800 };
    // In view already: nothing to do.
    expect(rowScroll({ top: 300, bottom: 500 }, view, { top: 10, bottom: 400 })).toBe(0);
    // Below the fold, and the map scrolls with it: showing the row would cut the map, so stay.
    expect(rowScroll({ top: 900, bottom: 1300 }, view, { top: 10, bottom: 426 })).toBe(0);
    // A little below the fold with room above the map: scroll just enough.
    expect(rowScroll({ top: 700, bottom: 840 }, view, { top: 60, bottom: 476 })).toBe(40);
    expect(rowScroll({ top: 700, bottom: 840 }, view, { top: 30, bottom: 446 })).toBe(0);
    // The panel scrolls by itself (the map is not inside it): the row is always shown.
    expect(rowScroll({ top: 900, bottom: 1300 }, view, null)).toBe(500);
    expect(rowScroll({ top: -120, bottom: 80 }, view, null)).toBe(-120);
    // A row taller than the view shows its top.
    expect(rowScroll({ top: 400, bottom: 1500 }, view, null)).toBe(400);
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
    // Without a frame's numbers the key lists every kind; one swatch stands for every plate colour.
    const legend = legendOf("plates");
    expect(legend.stops.map((s) => s.label)).toEqual([
      "Each colour is one plate: light over land crust, dark over ocean crust",
      "Ocean plate dives under",
      "Plates crush together",
      "Plates pull apart",
      "Plates slide past each other",
      "Hot spot chain",
      "Plate's drift (longer is faster)",
    ]);
    expect(legend.stops.map((s) => s.mark)).toEqual([
      "plate",
      "line-subduction",
      "line-collision",
      "line-rift",
      "line-transform",
      "line-hotspot",
      "arrow",
    ]);
    // With the frame's numbers only the kinds that are there are listed, with their length.
    const lengths = boundaryLengths(f);
    const counted = legendOf("plates", {
      plates: { lengthKm: lengths, hotspots: 0 },
    }).stops.map((s) => s.label);
    expect(counted.some((l) => l.startsWith("Hot spot"))).toBe(false);
    for (const [word, km] of [
      ["Ocean plate dives under", lengths.subduction],
      ["Plates pull apart", lengths.rift],
    ] as const)
      expect(counted.find((l) => l.startsWith(word))).toBe(
        `${word} · ${Math.round(km).toLocaleString("en-US")} km`,
      );
    const none = legendOf("plates", {
      plates: { lengthKm: { subduction: 0, collision: 0, rift: 5, transform: 0 }, hotspots: 1 },
    }).stops.map((s) => s.label);
    expect(none.filter((l) => l.includes("km"))).toEqual(["Plates pull apart · 5 km"]);
  });

  it("gives neighbouring plates different fills, from one set of twelve that avoids the line colours", async () => {
    const f = await frameOf("inferred");
    const grid = makeGrid(PREVIEW_N);
    const plate = f.rasters["plates.id"] as Uint8Array;
    const slots = plateSlots(grid, plate);
    for (let i = 0; i < grid.count; i++)
      for (let q = 0; q < 4; q++) {
        const j = grid.nbr4[i * 4 + q]!;
        if (plate[i] !== plate[j]) expect(slots[plate[i]!]).not.toBe(slots[plate[j]!]);
      }
    expect(PLATE_LAND_HEX).toHaveLength(12);
    expect(new Set(PLATE_LAND_HEX).size).toBe(12);
    // Land crust is light, ocean crust dark, in the same hue family.
    const land = plateRgb(3, true);
    const sea = plateRgb(3, false);
    expect(land[0] + land[1] + land[2]).toBeGreaterThan((sea[0] + sea[1] + sea[2]) * 1.5);
    // The plates list reads the same slot the map paints.
    expect(platesOfFrame(f).map((p) => p.slot)).toEqual(
      platesOfFrame(f).map((p) => slots[p.index]),
    );
  });

  it("says what happened to the land in forward mode, and nothing in fitted mode", async () => {
    const f = await frameOf("forward");
    const c = landChange(f)!;
    expect(c.line).toMatch(
      /^Land: \d+% of the planet at the start, \d+% today\. Your \d+ landmasses? became \d+\.$/,
    );
    expect(c.startShare).toBeCloseTo(0.3, 1);
    expect(c.broke).toBe(false);
    expect(landChange(await frameOf("inferred"))).toBeNull();
    expect(landChange(null)).toBeNull();
  });

  it("names a plate by what is on it", () => {
    const base = platesOfFrame(null);
    expect(base).toEqual([]);
    const p = { name: "Plate 1", continental: 0.5, under: ["Tovik", "Hudal"] } as PlateInfo;
    expect(plateLabel(p)).toBe("Plate 1, under Tovik and Hudal");
    expect(plateLabel({ ...p, under: [], continental: 0 })).toBe("Plate 1, ocean");
    expect(plateLabel({ ...p, under: [] })).toBe("Plate 1, bare land");
  });

  it("knows which side of a subduction line the plate on top lies, for the teeth", async () => {
    const f = await frameOf("inferred");
    const d = tectonicsDraw(f, null);
    const sub = d.lines.filter((l) => l.kind === "subduction");
    expect(sub.length).toBeGreaterThan(0);
    for (const l of d.lines) expect([1, -1]).toContain(l.side);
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
