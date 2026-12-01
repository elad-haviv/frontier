import { describe, expect, it } from "vitest";
import { makeGrid } from "../core/grid.ts";
import { Pipeline, resetStageRegistry } from "../core/pipeline.ts";
import { defaultInputs } from "../core/worldState.ts";
import { registerWizardStages } from "../stages/index.ts";
import { RESOURCE_IDS } from "../stages/resourceIds.ts";
import { FLAT_SEA, erosionRgb, hexRgb, legendOf, VIEW_IDS } from "./palettes.ts";
import {
  colourCells,
  relativeHeights,
  resourceShown,
  viewHasData,
  VIEWS,
  worldOf,
} from "./views.ts";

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
    expect(VIEW_IDS.slice(-6)).toEqual(["ice", "erosion", "resources", "life", "civ", "plates"]);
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
    expect(legendOf("ice", { month: "year" }).title).toMatch(/average of the year/);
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
    const { rel } = relativeHeights(w);
    const ice = colourCells("ice", w, { month: 7 });
    const ero = colourCells("erosion", w);
    const laid = w.raster("erosion.deposited")!;
    const cut = w.raster("erosion.removed")!;
    const sea = FLAT_SEA;
    let deep = 0;
    for (let i = 0; i < g.count; i++) {
      // Open sea far from the poles (no sea ice) and from any delta: exactly the flat colour.
      if (rel[i]! < -3000 && Math.abs(g.lat[i]!) < 0.6) {
        deep++;
        expect([ice[i * 4], ice[i * 4 + 1], ice[i * 4 + 2]]).toEqual([sea[0], sea[1], sea[2]]);
        const net = (laid[i] ?? 0) - (cut[i] ?? 0);
        if (Math.abs(net) < 2) {
          expect([ero[i * 4], ero[i * 4 + 1], ero[i * 4 + 2]]).toEqual([sea[0], sea[1], sea[2]]);
        }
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
  it("does not leave a checker of two colours on satellite land", () => {
    const g = makeGrid(24);
    // Flat land at 200 m under a checker of forest and desert, with no climate: nothing but the
    // two ground colours (and no lighting) for the picture to show.
    const height = new Float32Array(g.count).fill(200);
    const biome = new Uint8Array(g.count);
    for (let i = 0; i < g.count; i++) biome[i] = (i % 24) % 2 === 0 ? 5 : 10;
    const out = colourCells(
      "satellite",
      worldOf(g, { "height.v0": height, "biomes.class": biome }, 0),
      { month: "year" },
    );
    let worst = 0;
    let pairs = 0;
    for (let i = 0; i < g.count; i++) {
      if (Math.abs(g.lat[i]!) > 0.5) continue;
      const j = g.nbr4[i * 4]!;
      pairs++;
      worst = Math.max(worst, Math.abs(out[i * 4 + 1]! - out[j * 4 + 1]!));
    }
    expect(pairs).toBeGreaterThan(0);
    // Forest and desert sand differ by 86 in green; neighbours now differ by about a third of that.
    expect(worst).toBeGreaterThan(5);
    expect(worst).toBeLessThan(45);
  });
});

describe("the life view", () => {
  const grid = makeGrid(8);
  const n = grid.count;
  const ground = new Float32Array(n).fill(500);
  for (let i = 0; i < n; i += 3) ground[i] = -2000;
  const range = new Uint8Array(n);
  for (let i = 0; i < n; i += 5) range[i] = 90;
  const veg = new Float32Array(n).fill(0.8);
  const w = worldOf(
    grid,
    { "height.v0": ground, "life.vegetation": veg, "life.range.sp-1": range },
    0,
  );

  it("needs the vegetation, and shows it unless asked for something else", () => {
    const empty = worldOf(grid, {}, 0);
    const def = VIEWS.find((v) => v.id === "life")!;
    expect(viewHasData(def, empty)).toBe(false);
    expect(viewHasData(def, w)).toBe(true);
    expect(
      same(
        colourCells("life", w),
        colourCells("life", w, { month: "year", life: "life.vegetation" }),
      ),
    ).toBe(true);
  });

  it("draws a species' range in the colour of its place in the food chain, only where it lives", () => {
    const g = colourCells("life", w, {
      month: "year",
      life: "life.range.sp-1",
      lifeRole: "predator",
    });
    const f = colourCells("life", w, { month: "year", life: "life.range.sp-1", lifeRole: "flora" });
    expect(same(g, f)).toBe(false);
    const at = (c: Uint8ClampedArray, i: number) => [c[i * 4]!, c[i * 4 + 1]!, c[i * 4 + 2]!];
    // A land cell in the range is redder than one outside it (a predator is drawn red).
    const inside = [...Array(n).keys()].find((i) => range[i] && ground[i]! > 0)!;
    const outside = [...Array(n).keys()].find((i) => !range[i] && ground[i]! > 0)!;
    expect(at(g, inside)[0]! - at(g, inside)[1]!).toBeGreaterThan(
      at(g, outside)[0]! - at(g, outside)[1]! + 30,
    );
  });

  it("falls back to the vegetation when the layer asked for is not there", () => {
    expect(
      same(
        colourCells("life", w, { month: "year", life: "life.range.gone" }),
        colourCells("life", w),
      ),
    ).toBe(true);
  });

  it("has a legend for the world's maps and for one species", () => {
    expect(legendOf("life").title).toMatch(/Plants on land, algae at sea/);
    expect(legendOf("life", { life: "life.habitability" }).title).toMatch(/Where people can live/);
    const sp = legendOf("life", {
      life: "life.range.sp-1",
      lifeName: "Dune runner",
      lifeRole: "grazer",
    });
    expect(sp.title).toMatch(/Dune runner/);
    expect(sp.stops.length).toBeGreaterThan(2);
  });
});
