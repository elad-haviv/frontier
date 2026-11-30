import { describe, expect, it } from "vitest";
import { makeGrid } from "../core/grid.ts";
import { Pipeline, resetStageRegistry } from "../core/pipeline.ts";
import { defaultInputs } from "../core/worldState.ts";
import { registerWizardStages } from "../stages/index.ts";
import { RESOURCE_IDS } from "../stages/resourceIds.ts";
import { erosionRgb, legendOf, VIEW_IDS } from "./palettes.ts";
import { colourCells, resourceShown, viewHasData, VIEWS, worldOf } from "./views.ts";

async function built() {
  registerWizardStages();
  const p = new Pipeline(defaultInputs(48213), { resolution: 32 });
  await p.runAll();
  const rasters: Record<string, ArrayLike<number>> = {};
  for (const s of p.stages(32)) Object.assign(rasters, p.outputs(s.id, 32)?.rasters ?? {});
  resetStageRegistry();
  return worldOf(makeGrid(32), rasters as never, 0);
}

const same = (a: Uint8ClampedArray, b: Uint8ClampedArray): boolean => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

describe("the ice, erosion and resources views", () => {
  it("are in the layer list, after biomes, and need their stage's layers", async () => {
    expect(VIEW_IDS.slice(-3)).toEqual(["ice", "erosion", "resources"]);
    const empty = worldOf(makeGrid(8), {}, 0);
    for (const id of ["ice", "erosion", "resources"] as const) {
      expect(
        viewHasData(
          VIEWS.find((v) => v.id === id)!,
          empty,
        ),
      ).toBe(false);
    }
    const w = await built();
    for (const id of ["ice", "erosion", "resources"] as const) {
      expect(
        viewHasData(
          VIEWS.find((v) => v.id === id)!,
          w,
        ),
        id,
      ).toBe(true);
    }
  }, 60_000);

  it("shows the ice differently in winter and summer, on land and on the sea", async () => {
    const w = await built();
    const jan = colourCells("ice", w, { month: 1 });
    const jul = colourCells("ice", w, { month: 7 });
    expect(same(jan, jul)).toBe(false);
    // The year is neither of them.
    expect(same(colourCells("ice", w, { month: "year" }), jan)).toBe(false);
    // The satellite picture follows the months too.
    expect(
      same(colourCells("satellite", w, { month: 1 }), colourCells("satellite", w, { month: 7 })),
    ).toBe(false);
  }, 60_000);

  it("paints ice white at the poles and not at the equator", async () => {
    const w = await built();
    const c = colourCells("ice", w, { month: 1 });
    const g = w.grid;
    const thick = w.raster("climate.ice.thickness")!;
    let iceCells = 0;
    for (let i = 0; i < g.count; i++) {
      if (thick[i]! > 500) {
        iceCells++;
        expect(Math.abs(g.lat[i]!), "ice sheet latitude").toBeGreaterThan(0.35);
        // White-blue: the blue and green channels are high.
        expect(c[i * 4 + 2]!).toBeGreaterThan(200);
      }
    }
    expect(iceCells).toBeGreaterThan(0);
  }, 60_000);

  it("paints rock removed warm and silt laid down cool, and open sea nothing happened to dark", () => {
    const removed = erosionRgb(-200);
    const laid = erosionRgb(120);
    expect(removed[0]).toBeGreaterThan(removed[2]);
    expect(laid[2]).toBeGreaterThan(laid[0]);
    const none = erosionRgb(0);
    expect(Math.abs(none[0] - none[2])).toBeLessThan(40);
    const legend = legendOf("erosion");
    expect(legend.stops.length).toBeGreaterThan(4);
    expect(legend.title).toMatch(/worn away/);
  });

  it("draws each resource in its own colour, and the one asked for", async () => {
    const w = await built();
    const shown = new Set<string>();
    for (const r of RESOURCE_IDS) {
      if (!w.raster(`resources.${r}`)) continue;
      shown.add(
        String(
          Array.from(colourCells("resources", w, { month: "year", resource: r }).slice(0, 4000)),
        ),
      );
      expect(resourceShown(w, r)).toBe(r);
    }
    expect(shown.size).toBeGreaterThan(5);
    // A resource the world does not have falls back to the first one it has.
    expect(resourceShown(w, undefined)).toBe("metals");
    const noCoal = worldOf(w.grid, { "resources.metals": w.raster("resources.metals")! }, 0);
    expect(resourceShown(noCoal, "coal")).toBe("metals");
    expect(legendOf("resources", { resource: "coal" }).title).toMatch(/Coal/);
    expect(legendOf("resources", { resource: "fish" }).title).toMatch(/Fish/);
    expect(legendOf("ice", { month: 1 }).title).toBe("Ice and snow in January");
    expect(legendOf("ice", { month: "year" }).title).toBe("Ice and snow, average of the year");
    expect(legendOf("ice", { month: "year" }).title).toMatch(/yearly/);
  }, 60_000);
});
