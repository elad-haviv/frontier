import { describe, expect, it } from "vitest";
import type { PreviewSummary } from "./protocol.ts";
import { changedKeys, explainStale } from "./reasons.ts";
import { makeGrid } from "../core/grid.ts";
import {
  describePreview,
  erosionLines,
  erosionSentence,
  erosionSummary,
  layerWords,
  stageLine,
} from "./words.ts";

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
    expect(layerWords("life.range.sp-1a2b3c4d")).toBe("Species ranges");
    expect(layerWords("life.vegetation")).toBe("Plant and algae cover");
    expect(layerWords("life.habitability")).toBe("Where people can live");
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

describe("grammar of the sizes", () => {
  it("says under 1% of the surface without 'over'", () => {
    const w = describePreview(summary({ layers: [layer("water.lake", 0.003)] }));
    expect(w.lines[0]).toBe("Lakes changed on under 1% of the surface.");
    const big = describePreview(summary({ layers: [layer("water.lake", 0.36)] }));
    expect(big.lines[0]).toBe("Lakes changed over 36% of the surface.");
  });
});

describe("what erosion did, in metres", () => {
  const g = makeGrid(4);
  // Land everywhere at 1000 m (sea 0), one peak of 3000 m; erosion lowers every land cell by 14 m
  // and the peak by 190 m, cuts one cell 420 m deep and lays 65 m of silt on another.
  const before = new Float32Array(g.count).fill(1000);
  before[0] = 3000;
  const after = Float32Array.from(before, (h, i) => h - (i === 0 ? 190 : 14));
  const removed = new Float32Array(g.count);
  const laid = new Float32Array(g.count);
  removed[5] = 420;
  laid[7] = 65;
  const layers: Record<string, Float32Array> = {
    "height.v0": before,
    "erosion.height": after,
    "erosion.removed": removed,
    "erosion.deposited": laid,
  };
  const sum = erosionSummary(g, (l) => layers[l], 0)!;

  it("reads the four figures from the heights and the two erosion layers", () => {
    expect(sum.deepestCutM).toBe(420);
    expect(sum.mostSiltM).toBe(65);
    expect(sum.summitBeforeM).toBe(3000);
    expect(sum.summitAfterM).toBe(2810);
    // The area-weighted mean: 14 m everywhere but one cell of 190 m.
    expect(sum.meanLandChangeM).toBeLessThan(-13);
    expect(sum.meanLandChangeM).toBeGreaterThan(-18);
    expect(erosionSummary(g, () => undefined, 0)).toBeNull();
  });
  it("says it in the four lines and in one sentence", () => {
    const lines = erosionLines({ ...sum, meanLandChangeM: -14, summitAfterM: 2810 });
    expect(lines).toEqual([
      "Deepest cut: 420 m",
      "Most silt laid down: 65 m",
      "Highest summit: 3,000 m \u2192 2,810 m",
      "Land on average: 14 m lower",
    ]);
    expect(erosionSentence({ ...sum, meanLandChangeM: -14 })).toBe(
      "Valleys up to 420 m deeper; summits up to 190 m lower; silt up to 65 m; land on average 14 m lower.",
    );
    expect(erosionLines({ ...sum, meanLandChangeM: 0 })[3]).toBe("Land on average: about the same");
  });
});

describe("one line per stage for a run of several", () => {
  const climate = (t: number, rainBefore = 1000, rainDelta = -10) =>
    summary({
      stage: "climate",
      layers: [
        { ...layer("climate.temp.01", 1), meanDelta: t },
        { ...layer("climate.precip.annual", 1), meanDelta: rainDelta, meanBefore: rainBefore },
      ],
    });
  it("climate: the temperature and the rain", () => {
    expect(stageLine({ stage: "climate", title: "Climate", summary: climate(-0.2) }).line).toBe(
      "Climate: 0.2 \u00b0C cooler, rain \u22121.0%.",
    );
  });
  it("water, resources and landmarks: what is new and what is gone", () => {
    const add = { featuresAdded: 21, featuresRemoved: 22 };
    expect(
      stageLine({ stage: "water", title: "Water", summary: summary({ stage: "water", ...add }) })
        .line,
    ).toBe("Water: 21 new places, 22 gone.");
    expect(
      stageLine({
        stage: "resources",
        title: "Resources",
        summary: summary({ stage: "resources", featuresAdded: 5, featuresRemoved: 23 }),
      }).line,
    ).toBe("Resources: 5 new deposits, 23 gone.");
    expect(
      stageLine({
        stage: "landmarks",
        title: "Landmarks",
        summary: summary({ stage: "landmarks", featuresAdded: 25, featuresRemoved: 26 }),
      }).line,
    ).toBe("Landmarks: 25 new, 26 gone.");
  });
  it("erosion: the valleys and the summits; biomes: a share of the land", () => {
    const e = { ...erosionSummary };
    void e;
    expect(
      stageLine({
        stage: "erosion",
        title: "Erosion",
        summary: summary({ stage: "erosion" }),
        erosion: {
          deepestCutM: 420,
          mostSiltM: 65,
          summitBeforeM: 6982,
          summitAfterM: 6810,
          meanLandChangeM: -14,
        },
      }).line,
    ).toBe("Erosion: valleys up to 420 m deeper, summits up to 172 m lower.");
    expect(
      stageLine({
        stage: "biomes",
        title: "Biomes",
        summary: summary({ stage: "biomes", layers: [layer("biomes.class", 0.1)] }),
        landShare: 0.3,
      }).line,
    ).toBe("Biomes: 33% of the land changed.");
  });
  it("says a stage that did not change did not, and a world with no life has no settlements", () => {
    expect(stageLine({ stage: "water", title: "Water", summary: summary() })).toEqual({
      line: "Water: no change.",
      changed: false,
    });
    expect(
      stageLine({
        stage: "civilisations",
        title: "Civilisations",
        summary: summary({ stage: "civilisations", featuresRemoved: 14 }),
        noLife: true,
      }).line,
    ).toBe("Civilisations: no life, so no settlements.");
  });
  it("says what a new history did to the maps, not how many events it has", () => {
    const line = stageLine({
      stage: "civilisations",
      title: "Civilisations",
      summary: summary({
        stage: "civilisations",
        featuresAdded: 200,
        featuresRemoved: 190,
        layers: [layer("civilisations.state", 0.2), layer("civilisations.population", 0.3)],
      }),
    });
    expect(line.changed).toBe(true);
    expect(line.line).toBe(
      "Civilisations: borders changed over 20% of the surface, population changed over 30% of the surface.",
    );
    expect(line.line).not.toMatch(/new|gone/);
  });
});

describe("saying why, for the star and the orbit", () => {
  const base = { before: {}, after: {}, seedBefore: 1, seedAfter: 1, upstream: [] as string[] };
  it("names the star, the orbit, or the starlight, and says each the same way every time", () => {
    const flux = (v: number) => ({ planet: { fluxEarth: v, star: "a", orbit: "x" } });
    expect(
      explainStale({
        ...base,
        before: flux(1),
        after: { planet: { fluxEarth: 2, star: "b", orbit: "x" } },
      }),
    ).toBe("The star changed");
    expect(
      explainStale({
        ...base,
        before: flux(1),
        after: { planet: { fluxEarth: 2, star: "a", orbit: "y" } },
      }),
    ).toBe("This world's orbit changed");
    expect(
      explainStale({
        ...base,
        before: { planet: { fluxEarth: 1 } },
        after: { planet: { fluxEarth: 2 } },
      }),
    ).toBe("Starlight changed");
  });
});
