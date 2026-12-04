import { describe, expect, it } from "vitest";
import { makeGrid } from "../core/grid.ts";
import { airlessLegend, airlessOf } from "./airless.ts";
import { colourCells, worldOf } from "./views.ts";

describe("an airless world is drawn bare", () => {
  const grid = makeGrid(8);
  const h = new Float32Array(grid.count).map((_, i) => (i % 2 ? 2000 : -1500));
  const mask = new Uint8Array(grid.count).map((_, i) => (i % 3 ? 1 : 0));
  const airless = airlessOf({ "height.v0": h });
  const world = worldOf(grid, { "height.v0": h, "crust.mask": mask }, -20000, airless);

  it("reads its scale from its heights, to a round number", () => {
    expect(airless.reliefM).toBe(2000);
  });
  it("paints no sea, however low the datum", () => {
    const px = colourCells("satellite", world);
    for (let i = 0; i < grid.count; i++) {
      // Grey ground: red, green and blue close together (the ocean is strongly blue).
      expect(Math.abs(px[i * 4]! - px[i * 4 + 2]!)).toBeLessThan(40);
    }
  });
  it("leaves the layers a moon does not have grey", () => {
    const px = colourCells("biomes", world);
    expect([px[0], px[1], px[2]]).toEqual([58, 61, 66]);
  });
  it("keys the height layer in metres from the average ground", () => {
    const l = airlessLegend("height", airless);
    expect(l.stops.map((s) => s.label)).toEqual(["-2,000", "-1,000", "0", "+1,000", "+2,000"]);
  });

  it("shows noon and midnight in the place of the months, and says which", () => {
    const hot = new Float32Array(grid.count).fill(100);
    const cold = new Float32Array(grid.count).fill(-180);
    const mean = new Float32Array(grid.count).fill(-40);
    const w = worldOf(
      grid,
      { "climate.temp.max": hot, "climate.temp.min": cold, "climate.temp.mean": mean },
      0,
      airless,
    );
    const at = (month: number | "year") => colourCells("temperature", w, { month });
    const [noon, night, avg] = [at(1), at(2), at("year")];
    // Hot is red-ish, cold is blue-ish, and the three differ.
    expect(noon[0]!).toBeGreaterThan(noon[2]!);
    expect(night[2]!).toBeGreaterThan(night[0]!);
    expect([...noon.slice(0, 3)]).not.toEqual([...avg.slice(0, 3)]);
    expect([...night.slice(0, 3)]).not.toEqual([...avg.slice(0, 3)]);
    expect(airlessLegend("temperature", airless, 1).title).toMatch(/Noon/);
    expect(airlessLegend("temperature", airless, 2).title).toMatch(/Midnight/);
    expect(airlessLegend("temperature", airless, "year").title).toMatch(/Average/);
  });
  it("softens the edge between highland and plain: a plain cell beside highland is lighter", () => {
    const one = new Uint8Array(grid.count);
    one.fill(1);
    one[0] = 0;
    const w = worldOf(grid, { "crust.mask": one }, 0, airless);
    const px = colourCells("crust", w);
    const far = [...px.slice((grid.count - 1) * 4, (grid.count - 1) * 4 + 3)];
    const plain = [...px.slice(0, 3)];
    expect(plain).not.toEqual(far);
    // A lone plain cell among highland is blended most of the way to highland, not a hard hole.
    const lone = plain.reduce((a, v, k) => a + Math.abs(v - far[k]!), 0);
    const fullGap = (() => {
      const all0 = new Uint8Array(grid.count);
      const p0 = colourCells("crust", worldOf(grid, { "crust.mask": all0 }, 0, airless));
      return [0, 1, 2].reduce((a, k) => a + Math.abs(p0[k]! - far[k]!), 0);
    })();
    expect(lone).toBeLessThan(fullGap * 0.8);
  });
});
