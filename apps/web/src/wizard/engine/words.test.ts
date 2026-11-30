import { describe, expect, it } from "vitest";
import type { PreviewSummary } from "./protocol.ts";
import { changedKeys, explainStale } from "./reasons.ts";
import { describePreview, layerWords } from "./words.ts";

const summary = (over: Partial<PreviewSummary> = {}): PreviewSummary => ({
  stage: "crust",
  n: 32,
  layers: [],
  featuresKept: 0,
  featuresAdded: 0,
  featuresRemoved: 0,
  ...over,
});
const layer = (l: string, c: number) => ({
  layer: l,
  changedFraction: c,
  meanAbsDelta: 0,
  maxAbsDelta: 0,
});

describe("saying what a re-run changed", () => {
  it("names layers the way people know them, and months as one", () => {
    expect(layerWords("climate.temp.03")).toBe("Temperature");
    expect(layerWords("crust.mask")).toBe("Land and sea");
    expect(layerWords("something.else")).toBe("Else");
    expect(layerWords("civilisations.habitability")).toBe("Habitability");
  });
  it("lists what changed, biggest first, and the features", () => {
    const w = describePreview(
      summary({
        layers: [layer("crust.mask", 0.5), layer("crust.field", 1), layer("height.v0", 0.02)],
        featuresAdded: 3,
        featuresRemoved: 1,
        featuresKept: 4,
      }),
    );
    expect(w.nothing).toBe(false);
    expect(w.lines[0]).toBe("Land and sea changed over 50% of the surface.");
    expect(w.lines[1]).toBe("Heights changed over 2.0% of the surface.");
    expect(w.lines[2]).toBe("Places: 4 kept, 3 new, 1 gone.");
  });
  it("says how big a climate change is, not how much of the surface it touches", () => {
    const month = (n: number, dT: number) => ({
      layer: `climate.temp.${String(n).padStart(2, "0")}`,
      changedFraction: 1,
      meanAbsDelta: Math.abs(dT),
      maxAbsDelta: Math.abs(dT),
      meanDelta: dT,
      meanBefore: 10,
    });
    const w = describePreview(summary({ layers: [month(1, 1), month(2, 1), month(3, 1)] }));
    expect(w.lines).toEqual(["Mean +1.0 °C; rain unchanged."]);
    const both = describePreview(
      summary({
        layers: [
          month(1, -2),
          {
            layer: "climate.precip.annual",
            changedFraction: 0.8,
            meanAbsDelta: 0,
            maxAbsDelta: 0,
            meanDelta: 120,
            meanBefore: 1000,
          },
        ],
      }),
    );
    expect(both.lines).toEqual(["Mean −2.0 °C; rainfall +12%."]);
  });
  it("says nothing changed when nothing did", () => {
    expect(describePreview(summary({ layers: [layer("crust.mask", 0)] })).nothing).toBe(true);
  });
  it("counts a layer that was not there before as wholly changed", () => {
    const w = describePreview(summary({ layers: [{ ...layer("water.river", NaN) }] }));
    expect(w.lines[0]).toContain("Rivers changed over 100%");
  });
});

describe("saying why a stage is stale", () => {
  it("finds the leaves that differ", () => {
    expect(
      changedKeys(
        { a: 1, planet: { seaLevelM: 0, spin: "x" } },
        { a: 1, planet: { seaLevelM: 5, spin: "x" } },
      ),
    ).toEqual(["seaLevelM"]);
    expect(changedKeys({ s: 1 }, { s: 1 })).toEqual([]);
  });
  const base = { before: {}, after: {}, seedBefore: 1, seedAfter: 1, upstream: [] as string[] };
  it("names the changed settings", () => {
    expect(explainStale({ ...base, before: { landFraction: 1 }, after: { landFraction: 2 } })).toBe(
      "The land's shape changed",
    );
  });
  it("names the seed first", () => {
    expect(
      explainStale({ ...base, seedAfter: 2, before: { roughness: 1 }, after: { roughness: 2 } }),
    ).toBe("World seed, roughness changed");
  });
  it("says myth mode was turned on or off, and names the land's shape once", () => {
    expect(explainStale({ ...base, before: { mythMode: false }, after: { mythMode: true } })).toBe(
      "Myth mode turned on",
    );
    expect(
      explainStale({
        ...base,
        before: { s: { mythMode: true } },
        after: { s: { mythMode: false } },
      }),
    ).toBe("Myth mode turned off");
    expect(
      explainStale({
        ...base,
        before: { source: 1, preset: 1, stack: [] },
        after: { source: 2, preset: 2, stack: [1] },
      }),
    ).toBe("The land's shape changed");
  });
  it("falls back to the upstream stage", () => {
    expect(explainStale({ ...base, upstream: ["Heights"] })).toBe("Heights changed");
    expect(explainStale({ ...base, edited: ["Heights"] })).toBe("Heights edited by hand");
    expect(explainStale(base)).toBeNull();
  });
});

describe("plain names for every layer", () => {
  it("no layer id of any registered stage appears raw in the sentences", async () => {
    const { Pipeline, defaultInputs } = await import("../core/index.ts");
    const { registerWizardStages } = await import("../stages/index.ts");
    registerWizardStages();
    const p = new Pipeline(defaultInputs(3), { resolution: 32 });
    await p.runAll();
    const ids = new Set<string>();
    for (const s of p.stages(32)) {
      for (const id of Object.keys(p.outputs(s.id, 32)?.rasters ?? {})) ids.add(id);
    }
    expect(ids.size).toBeGreaterThan(10);
    const layers = [...ids].map((id) => layer(id, 0.5));
    const lines = describePreview(summary({ layers })).lines.join("\n");
    for (const id of ids) {
      expect(lines, id).not.toContain(id);
      expect(layerWords(id), id).not.toContain(".");
    }
  });
});
