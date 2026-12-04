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
});
