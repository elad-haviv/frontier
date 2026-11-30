import { describe, expect, it } from "vitest";
import {
  type ImportRef,
  type ImportedImage,
  Pipeline,
  type StageDef,
  areaMean,
  cellAtLatLon,
  defaultInputs,
  importRefSchema,
  latLonToVec,
  layer,
  listStages,
  makeGrid,
  presetById,
  updateInputs,
  type WorldInputs,
} from "../core/index.ts";
import { areaQuantileWhere, crustStage } from "./crust.ts";

const swap = (d: StageDef) => (d.id === "crust" ? crustStage : d);

function pipeline(inputs: WorldInputs, n = 32, images: Record<string, ImportedImage> = {}) {
  return new Pipeline(inputs, {
    stages: listStages().map(swap),
    resolution: n,
    resolveImport: (ref: ImportRef) => images[ref.assetId],
  });
}

async function crustOf(inputs: WorldInputs, n = 32, images: Record<string, ImportedImage> = {}) {
  const p = pipeline(inputs, n, images);
  await p.run("crust");
  return { p, mask: p.raster("crust.mask") as Uint8Array, field: p.raster("crust.field")! };
}

const share = (n: number, mask: Uint8Array) => {
  const g = makeGrid(n);
  return areaMean(g, Float32Array.from(mask));
};

describe("crust stage", () => {
  it("outputs a 0..1 field and a 0/1 mask of the right size", async () => {
    const { mask, field } = await crustOf(defaultInputs(5));
    const g = makeGrid(32);
    expect(mask).toBeInstanceOf(Uint8Array);
    expect(mask.length).toBe(g.count);
    expect(field.length).toBe(g.count);
    expect(Math.min(...field)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...field)).toBeLessThanOrEqual(1);
    expect(new Set(mask)).toEqual(new Set([0, 1]));
  });

  it("is deterministic per seed, and different seeds differ", async () => {
    const a = await crustOf(defaultInputs(11));
    const b = await crustOf(defaultInputs(11));
    const c = await crustOf(defaultInputs(12));
    expect(Array.from(a.mask)).toEqual(Array.from(b.mask));
    expect(Array.from(a.field)).toEqual(Array.from(b.field));
    expect(Array.from(a.mask)).not.toEqual(Array.from(c.mask));
  });

  it("seedOffset rolls the crust alone", async () => {
    const a = await crustOf(defaultInputs(3));
    const b = await crustOf(
      updateInputs(defaultInputs(3), (d) => {
        d.stages.crust.seedOffset = 4;
      }),
    );
    expect(Array.from(a.mask)).not.toEqual(Array.from(b.mask));
  });

  it.each([
    ["continents", 0.3],
    ["archipelago", 0.15],
    ["pangaea", 0.35],
    ["inland-seas", 0.58],
    ["water-world", 0.05],
  ])("cuts %s to its land fraction at both resolutions", async (presetId, f) => {
    const inputs = updateInputs(defaultInputs(21), (d) => {
      d.stages.crust.presetId = presetId;
      d.stages.crust.landFraction = f;
    });
    const lo = await crustOf(inputs, 32);
    const hi = await crustOf(inputs, 96);
    expect(Math.abs(share(32, lo.mask) - f)).toBeLessThan(0.02);
    expect(Math.abs(share(96, hi.mask) - f)).toBeLessThan(0.01);
  });

  it("handles land fractions of 0 and 1", async () => {
    for (const f of [0, 1]) {
      const { mask } = await crustOf(
        updateInputs(defaultInputs(2), (d) => {
          d.stages.crust.landFraction = f;
        }),
      );
      expect(new Set(mask)).toEqual(new Set([f]));
    }
  });

  it("uses the user's own stack for source 'stack', and the preset when it is empty", async () => {
    const withStack = (stack: ReturnType<typeof layer>[]) =>
      updateInputs(defaultInputs(8), (d) => {
        d.stages.crust.source = "stack";
        d.stages.crust.stack = stack;
      });
    const preset = await crustOf(defaultInputs(8));
    const empty = await crustOf(withStack([]));
    const mine = await crustOf(withStack([layer({ kind: "simplex", scale: 4, octaves: 3 })]));
    expect(Array.from(empty.mask)).toEqual(Array.from(preset.mask));
    expect(Array.from(mine.mask)).not.toEqual(Array.from(preset.mask));
    expect(Math.abs(share(32, mine.mask) - 0.3)).toBeLessThan(0.02);
  });

  it("does not go stale when an unused source changes", async () => {
    const base = defaultInputs(8);
    const p = pipeline(base);
    await p.run("crust");
    p.setInputs(
      updateInputs(base, (d) => {
        d.stages.crust.stack = [layer({ kind: "value" })];
      }),
    );
    expect(p.statuses().crust).toBe("generated");
  });

  it("does not go stale when 'my own stack' starts as a copy of the preset, nor when its ids differ", async () => {
    const base = defaultInputs(8);
    const p = pipeline(base);
    await p.run("crust");
    const preset = presetById(base.stages.crust.presetId);
    const copy = updateInputs(base, (d) => {
      d.stages.crust.source = "stack";
      d.stages.crust.stack = preset.stack.map((l, k) => ({ ...l, id: `layer-${k}` }));
    });
    p.setInputs(copy);
    expect(p.statuses().crust).toBe("generated");
    // A real change to the stack does.
    p.setInputs(
      updateInputs(copy, (d) => {
        d.stages.crust.stack = d.stages.crust.stack.map((l, k) =>
          k === 0 ? { ...l, scale: l.scale + 1 } : l,
        );
      }),
    );
    expect(p.statuses().crust).toBe("stale");
    // And so does going back to a different preset.
    p.setInputs(
      updateInputs(base, (d) => {
        d.stages.crust.presetId = "archipelago";
      }),
    );
    expect(p.statuses().crust).toBe("stale");
  });

  describe("import", () => {
    const ref = (over: Partial<ImportRef> = {}) =>
      importRefSchema.parse({ kind: "landmask", assetId: "m", ...over });
    const inputsFor = (r: ImportRef) =>
      updateInputs(defaultInputs(4), (d) => {
        d.stages.crust.source = "import";
        d.stages.crust.import = r;
      });
    /** A 64x32 picture: bright where longitude is east of 0 and latitude is north of 0. */
    const quadrant = (): ImportedImage => {
      const width = 64;
      const height = 32;
      const pixels = new Float32Array(width * height);
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) pixels[y * width + x] = x >= 32 && y < 16 ? 1 : 0;
      return { width, height, pixels };
    };

    it("honours a land mask that covers the globe", async () => {
      const { mask } = await crustOf(inputsFor(ref()), 32, { m: quadrant() });
      const g = makeGrid(32);
      const at = (lat: number, lon: number) => mask[cellAtLatLon(g, lat, lon)];
      expect(at(0.7, 1.5)).toBe(1);
      expect(at(-0.7, 1.5)).toBe(0);
      expect(at(0.7, -1.5)).toBe(0);
      // A quarter of a quarter-globe in longitude, half in latitude: an eighth of the area.
      expect(share(32, mask)).toBeGreaterThan(0.2);
      expect(share(32, mask)).toBeLessThan(0.3);
    });

    it("keeps generated crust where the picture does not reach", async () => {
      // Only the northern half is covered, and it is all sea.
      const sea: ImportedImage = { width: 8, height: 4, pixels: new Float32Array(32) };
      const r = ref({ latMinDeg: 0, latMaxDeg: 90 });
      const { mask, field } = await crustOf(inputsFor(r), 32, { m: sea });
      const g = makeGrid(32);
      let northLand = 0;
      let southLand = 0;
      let southArea = 0;
      for (let i = 0; i < g.count; i++) {
        if (g.lat[i]! > 0.05) northLand += mask[i]!;
        else if (g.lat[i]! < -0.05) {
          southLand += mask[i]! * g.area[i]!;
          southArea += g.area[i]!;
        }
      }
      expect(northLand).toBe(0);
      // The south is generated and cut to the land fraction of the uncovered area.
      expect(southLand / southArea).toBeGreaterThan(0.27);
      expect(southLand / southArea).toBeLessThan(0.33);
      // One cut separates land from sea in the combined field.
      for (let i = 0; i < g.count; i++) {
        if (mask[i]) expect(field[i]).toBeGreaterThanOrEqual(0.5);
        else expect(field[i]).toBeLessThanOrEqual(0.5);
      }
    });

    it("falls back to the generated crust when the host cannot supply the picture", async () => {
      const a = await crustOf(inputsFor(ref()), 32, {});
      const b = await crustOf(defaultInputs(4));
      expect(Array.from(a.mask)).toEqual(Array.from(b.mask));
    });

    it("goes stale when the picture's hash changes", async () => {
      const p = pipeline(inputsFor(ref({ hash: "a" })), 32, { m: quadrant() });
      await p.run("crust");
      p.setInputs(inputsFor(ref({ hash: "b" })));
      expect(p.statuses().crust).toBe("stale");
    });
  });

  describe("brush edits", () => {
    const brush = (mode: "land" | "sea", edge: "hard" | "soft", at: [number, number]) => ({
      op: "brush" as const,
      id: `b-${mode}-${edge}`,
      stage: "crust" as const,
      layer: "crust.mask",
      mode,
      centre: latLonToVec(at[0], at[1]),
      radius: 0.3,
      strength: 1,
      edge,
    });

    it("paints land and sea on the mask, and keeps them through regeneration", async () => {
      const g = makeGrid(32);
      const base = defaultInputs(9);
      const clean = await crustOf(base);
      const land = brush("land", "hard", [0.4, 0.5]);
      const sea = brush("sea", "soft", [-0.6, -2]);
      const inputs = updateInputs(base, (d) => {
        d.edits.push(land, sea);
      });
      const { p, mask } = await crustOf(inputs);
      const a = cellAtLatLon(g, 0.4, 0.5);
      const b = cellAtLatLon(g, -0.6, -2);
      expect(mask[a]).toBe(1);
      expect(mask[b]).toBe(0);
      expect(p.statuses().crust).toBe("edited");
      expect(Array.from(mask)).not.toEqual(Array.from(clean.mask));
      // Regenerating (here with a rolled seed offset) re-applies the edit on top.
      p.setInputs(
        updateInputs(inputs, (d) => {
          d.stages.crust.seedOffset = 3;
        }),
      );
      await p.run("crust");
      const again = p.raster("crust.mask") as Uint8Array;
      expect(again[a]).toBe(1);
      expect(again[b]).toBe(0);
    });
  });

  it("areaQuantileWhere counts only the included cells", () => {
    const g = makeGrid(8);
    const f = new Float32Array(g.count);
    const include = new Uint8Array(g.count);
    for (let i = 0; i < g.count; i++) {
      f[i] = (i % 100) / 100;
      include[i] = g.lat[i]! > 0 ? 1 : 0;
    }
    const q = areaQuantileWhere(g, f, include, 0.25);
    let above = 0;
    let total = 0;
    for (let i = 0; i < g.count; i++) {
      if (!include[i]) continue;
      total += g.area[i]!;
      if (f[i]! >= q) above += g.area[i]!;
    }
    expect(above / total).toBeGreaterThanOrEqual(0.25);
    expect(above / total).toBeLessThan(0.4);
    expect(areaQuantileWhere(g, f, new Uint8Array(g.count), 0.5)).toBe(0.5);
  });
});
