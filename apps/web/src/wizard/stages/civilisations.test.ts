import { describe, expect, it } from "vitest";
import { type Grid, cellAt, distance, makeGrid } from "../core/grid.ts";
import { Pipeline } from "../core/pipeline.ts";
import { type Feature, type WorldInputs, defaultInputs, updateInputs } from "../core/worldState.ts";
import { ICE, OCEAN } from "./biomes.ts";
import { SETTLE_MAX_ALT_M, settlementsSkipped, sizeOf } from "./civilisations.ts";
import { registerWizardStages } from "./index.ts";

registerWizardStages();

async function build(seed: number, edit?: (d: WorldInputs) => void, n = 32) {
  const p = new Pipeline(
    updateInputs(defaultInputs(seed, "t"), (d) => edit?.(d)),
    { resolution: n },
  );
  await p.runAll();
  return p;
}
const sites = (p: Pipeline): Feature[] => p.outputs("civilisations")?.features ?? [];
const cellOf = (g: Grid, f: Feature) => {
  if (f.geom !== "point") throw new Error("point");
  return cellAt(g, f.position[0], f.position[1], f.position[2]);
};

describe("civilisations stage (settlement sites)", () => {
  it("is built, and says what it does", async () => {
    const { listStages } = await import("../core/pipeline.ts");
    const def = listStages().find((d) => d.id === "civilisations")!;
    expect(def.built).toBe(true);
  });

  it("picks the asked number of settlement points with reasons, sizes and a score", async () => {
    const fs = sites(await build(3));
    expect(fs.length).toBeGreaterThan(5);
    expect(fs.length).toBeLessThanOrEqual(14);
    for (const f of fs) {
      expect(f.kind).toBe("settlement");
      expect(f.geom).toBe("point");
      expect(["town", "city", "capital-candidate"]).toContain(f.props["size"]);
      expect(String(f.props["reasons"]).length).toBeGreaterThan(0);
    }
    expect(fs.some((f) => f.props["size"] === "capital-candidate")).toBe(true);
    expect(fs.some((f) => f.props["size"] === "town")).toBe(true);
  });

  it("follows the count setting", async () => {
    const few = sites(
      await build(3, (d) => {
        d.stages.civilisations.settlements = 4;
      }),
    );
    expect(few.length).toBeLessThanOrEqual(4);
    expect(few.length).toBeGreaterThan(0);
  });

  it("is deterministic and well spaced", async () => {
    const a = sites(await build(8));
    const b = sites(await build(8));
    expect(b).toEqual(a);
    const g = makeGrid(32);
    for (let i = 0; i < a.length; i++)
      for (let j = i + 1; j < a.length; j++)
        expect(distance(g, cellOf(g, a[i]!), cellOf(g, a[j]!))).toBeGreaterThanOrEqual(0.05);
  });

  it("keeps clear of the sea, ice and high mountains", async () => {
    const p = await build(8);
    const g = makeGrid(32);
    const height = p.raster("height.v0") as Float32Array;
    const biome = p.raster("biomes.class") as Uint8Array;
    const sea = p.inputs.planet.seaLevelM;
    for (const f of sites(p)) {
      const c = cellOf(g, f);
      expect(height[c]!).toBeGreaterThan(sea);
      expect(height[c]! - sea).toBeLessThanOrEqual(SETTLE_MAX_ALT_M);
      expect(biome[c]).not.toBe(ICE);
      expect(biome[c]).not.toBe(OCEAN);
    }
  });

  it("keeps its ids when what is downstream of height changes", async () => {
    const p = await build(8);
    const before = sites(p).map((f) => f.id);
    p.setInputs(
      updateInputs(p.inputs, (d) => {
        d.stages.climate.precipScale = 1.05;
      }),
    );
    await p.runFrom("climate");
    const after = sites(p).map((f) => f.id);
    const kept = after.filter((id) => before.includes(id));
    expect(kept.length).toBeGreaterThanOrEqual(Math.floor(before.length / 2));
  });

  it("makes none on a world with no life, unless myth mode is on", async () => {
    const dead = await build(8, (d) => {
      d.planet.biosphere = "none";
    });
    expect(sites(dead)).toHaveLength(0);
    expect(settlementsSkipped(dead.inputs)).toMatch(/no life/);
    const myth = await build(8, (d) => {
      d.planet.biosphere = "none";
      d.mythMode = true;
    });
    expect(settlementsSkipped(myth.inputs)).toBeNull();
    expect(sites(myth).length).toBeGreaterThan(0);
  });

  it("sizes: a few capitals, then cities, then towns", () => {
    const sizes = Array.from({ length: 16 }, (_, r) => sizeOf(r, 16));
    expect(sizes.filter((s) => s === "capital-candidate")).toHaveLength(2);
    expect(sizes[0]).toBe("capital-candidate");
    expect(sizes[15]).toBe("town");
    expect(sizeOf(0, 1)).toBe("capital-candidate");
  });
});
