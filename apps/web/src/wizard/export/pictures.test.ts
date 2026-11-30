import { describe, expect, it } from "vitest";
import { Pipeline, defaultInputs } from "../index.ts";
import { registerWizardStages } from "../stages/index.ts";
import { heightPicture, heightRange, satellitePicture } from "./pictures.ts";

registerWizardStages();

describe("pictures", () => {
  it("paints the satellite view and the height map at 2:1, from a built world", async () => {
    const p = new Pipeline(defaultInputs(2, "t"), { resolution: 24 });
    await p.runAll();
    const rasters: Record<string, Float32Array | Uint8Array> = {};
    for (const s of p.stages()) {
      for (const [k, v] of Object.entries(p.outputs(s.id)?.rasters ?? {})) rasters[k] = v;
    }
    const source = { n: 24, rasters, seaLevelM: 0 };
    const sat = satellitePicture(source, 96);
    expect([sat.width, sat.height]).toEqual([96, 48]);
    expect(sat.data.some((v, i) => i % 4 !== 3 && v > 0)).toBe(true);
    expect(sat.data[3]).toBe(255);

    const h = heightPicture(source, 96)!;
    expect([h.pixels.width, h.pixels.height]).toEqual([96, 48]);
    // Erosion has run in this world, so the height map is of the eroded heights.
    expect(rasters["erosion.height"]).toBeDefined();
    const range = heightRange(rasters["erosion.height"]!);
    expect(range.highM).toBeLessThan(heightRange(rasters["height.v0"]!).highM);
    expect(h.lowM).toBe(range.lowM);
    expect(h.highM).toBe(range.highM);
    expect(h.highM).toBeGreaterThan(h.lowM);
    expect(h.seaLevel).toBeGreaterThan(0);
    expect(h.seaLevel).toBeLessThan(1);
    // Grey: the three channels agree, and both ends of the range are used.
    const greys = new Set<number>();
    for (let i = 0; i < h.pixels.data.length; i += 4) {
      expect(h.pixels.data[i]).toBe(h.pixels.data[i + 1]);
      greys.add(h.pixels.data[i]!);
    }
    expect(Math.max(...greys)).toBeGreaterThan(150);
    expect(Math.min(...greys)).toBeLessThan(100);
  });

  it("has no height map without heights", () => {
    expect(heightPicture({ n: 8, rasters: {}, seaLevelM: 0 }, 32)).toBeNull();
  });
});
