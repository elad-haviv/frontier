import { describe, expect, it } from "vitest";
import { makeGrid } from "../core/grid.ts";
import { Pipeline, resetStageRegistry } from "../core/pipeline.ts";
import { defaultInputs } from "../core/worldState.ts";
import { registerWizardStages } from "../stages/index.ts";
import { RESOURCE_IDS } from "../stages/resourceIds.ts";
import { FLAT_SEA, erosionRgb, hexRgb, legendOf, VIEW_IDS } from "./palettes.ts";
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

describe("colours that can be told apart", () => {
  it("shows no change in erosion as a mid grey, not the white of snow", () => {
    const none = erosionRgb(0);
    for (const c of none) expect(c).toBeLessThan(150);
    // Rock worn away is brown, silt laid down is green.
    const worn = erosionRgb(-300);
    const silt = erosionRgb(300);
    expect(worn[0]).toBeGreaterThan(worn[2]);
    expect(silt[1]).toBeGreaterThan(silt[0]);
    expect(legendOf("erosion").title).toBe(
      "Rock worn away (\u2212) and silt laid down (+), metres",
    );
  });
  it("draws the sea flat in the ice and erosion views, with deposits under it on top", async () => {
    const w = await built();
    const g = w.grid;
    const h = w.raster("height.v0")!;
    const ice = colourCells("ice", w, { month: 7 });
    const ero = colourCells("erosion", w);
    const sea = FLAT_SEA;
    let deep = 0;
    for (let i = 0; i < g.count; i++) {
      // Open sea far from the poles (no sea ice) and from any delta: exactly the flat colour.
      if (h[i]! < -3000 && Math.abs(g.lat[i]!) < 0.6) {
        deep++;
        expect([ice[i * 4], ice[i * 4 + 1], ice[i * 4 + 2]]).toEqual([sea[0], sea[1], sea[2]]);
        expect([ero[i * 4], ero[i * 4 + 1], ero[i * 4 + 2]]).toEqual([sea[0], sea[1], sea[2]]);
      }
    }
    expect(deep).toBeGreaterThan(0);
  }, 60_000);
  it("gives the ice legend six colours that differ, and a pattern for snow and sea ice", () => {
    const l = legendOf("ice", { month: 7 });
    expect(l.title).toBe("Ice and snow in July");
    expect(l.stops.map((s) => s.colour)).toEqual([
      "#ffffff",
      "#bcd7ee",
      "#e9e4da",
      "#8fb8d8",
      "#7d776c",
      "#1b2433",
    ]);
    expect(l.stops.find((s) => s.label === "Seasonal snow")!.pattern).toBe("dots");
    expect(l.stops.find((s) => s.label === "Sea ice")!.pattern).toBe("hatch");
    expect(hexRgb(l.stops[5]!.colour)).toEqual([...FLAT_SEA]);
    expect(legendOf("ice", { month: "year" }).title).toBe("Ice and snow, average of the year");
  });
  it("does not leave a checker of two colours on satellite land", async () => {
    const w = await built();
    const g = w.grid;
    const base = colourCells("satellite", w, { month: "year" });
    // A checker of two biomes on land: the satellite picture blends neighbours, so no two
    // neighbouring land cells in the checker differ as much as the two biome colours did.
    const biome = new Uint8Array(g.count);
    for (let i = 0; i < g.count; i++) biome[i] = (i % 32) % 2 === 0 ? 5 : 10;
    const flat = worldOf(
      g,
      {
        ...(Object.fromEntries(["height.v0"].map((k) => [k, w.raster(k)])) as object),
        "biomes.class": biome,
      } as never,
      0,
    );
    const out = colourCells("satellite", flat, { month: "year" });
    expect(out.length).toBe(base.length);
    // Find a land cell with an east neighbour on the same row, both land.
    const h = w.raster("height.v0")!;
    let worst = 0;
    let pairs = 0;
    for (let i = 0; i < g.count; i++) {
      const j = g.nbr4[i * 4]!;
      if (h[i]! > 100 && h[j]! > 100 && h[i]! < 400 && h[j]! < 400) {
        pairs++;
        worst = Math.max(worst, Math.abs(out[i * 4 + 1]! - out[j * 4 + 1]!));
      }
    }
    expect(pairs).toBeGreaterThan(0);
    // Forest green 110 and desert sand 196 differ by 86 in green; blended, far less.
    expect(worst).toBeLessThan(60);
  }, 60_000);
});
