import { afterEach, describe, expect, it } from "vitest";
import { PREVIEW_N, makeGrid } from "../core/grid.ts";
import { Pipeline, resetStageRegistry } from "../core/pipeline.ts";
import { type WorldInputs, defaultInputs, updateInputs } from "../core/worldState.ts";
import { SAND } from "./biomes.ts";
import { registerWizardStages } from "./index.ts";
import {
  DEPOSIT_KINDS,
  RESOURCE_IDS,
  depositCount,
  findDeposits,
  resourceLayer,
  resourcePossible,
  resourcesStage,
} from "./resources.ts";

afterEach(() => resetStageRegistry());

async function build(
  edit: (d: WorldInputs) => void = () => {},
  n = PREVIEW_N,
  seed = 48213,
): Promise<Pipeline> {
  registerWizardStages();
  const p = new Pipeline(updateInputs(defaultInputs(seed), edit), { resolution: n });
  await p.runAll({ n });
  return p;
}

const meanWhere = (
  p: Pipeline,
  layer: string,
  keep: (i: number, h: number) => boolean,
  n = PREVIEW_N,
): number => {
  const g = makeGrid(n);
  const r = p.raster(layer, n)!;
  const h = p.raster("height.v0", n)!;
  let s = 0;
  let a = 0;
  for (let i = 0; i < g.count; i++) {
    if (!keep(i, h[i]!)) continue;
    s += r[i]! * g.area[i]!;
    a += g.area[i]!;
  }
  return a > 0 ? s / a : 0;
};

describe("resources: the contract", () => {
  it("is a built stage after biomes, with abundance, the biosphere and myth mode in its slice", () => {
    expect(resourcesStage.built).toBe(true);
    expect(resourcesStage.number).toBe(8);
    expect(resourcesStage.deps).toEqual(["height", "climate", "water", "biomes"]);
    expect(resourcesStage.optionalDeps).toEqual(["erosion", "plates"]);
    const base = defaultInputs(1);
    const hash = (i: typeof base) => JSON.stringify(resourcesStage.inputsOf(i));
    const changed = (patch: (d: typeof base) => void) =>
      hash(updateInputs(base, patch)) !== hash(base);
    expect(changed((d) => void (d.stages.resources.abundance = "rich"))).toBe(true);
    expect(changed((d) => void (d.planet.biosphere = "none"))).toBe(true);
    expect(changed((d) => void (d.mythMode = true))).toBe(true);
  });

  it("limits what a planet can have by its life, and myth mode lifts the limit", () => {
    expect(resourcePossible("metals", "none", false)).toBe(true);
    expect(resourcePossible("salt", "none", false)).toBe(true);
    expect(resourcePossible("coal", "none", false)).toBe(false);
    expect(resourcePossible("coal", "microbial", false)).toBe(false);
    expect(resourcePossible("oil", "microbial", false)).toBe(true);
    expect(resourcePossible("oil", "none", false)).toBe(false);
    expect(resourcePossible("fertile", "microbial", false)).toBe(false);
    expect(resourcePossible("fertile", "complex", false)).toBe(true);
    expect(resourcePossible("coal", "none", true)).toBe(true);
  });
});

describe("resources: where they are, and why", () => {
  it("puts ores in the mountains and fresh water by the rivers, stone in the hills, and coal low and wet", async () => {
    const p = await build();
    const n = PREVIEW_N;
    expect(Object.keys(p.outputs("resources", n)!.rasters).sort()).toEqual(
      RESOURCE_IDS.map(resourceLayer).sort(),
    );
    const high = meanWhere(p, "resources.metals", (_, h) => h > 1800);
    const low = meanWhere(p, "resources.metals", (_, h) => h > 0 && h < 300);
    expect(high).toBeGreaterThan(4 * Math.max(low, 1));
    const hills = meanWhere(p, "resources.stone", (_, h) => h > 1500);
    const plains = meanWhere(p, "resources.stone", (_, h) => h > 0 && h < 150);
    expect(hills).toBeGreaterThan(2 * plains);
    // Coal needs lowland: none on high ground, and none at sea.
    expect(meanWhere(p, "resources.coal", (_, h) => h > 1200)).toBe(0);
    expect(meanWhere(p, "resources.coal", (_, h) => h <= 0)).toBe(0);
    // Fresh water is where the rivers and lakes are.
    const river = p.raster("water.river", n)!;
    expect(meanWhere(p, "resources.water", (i, h) => h > 0 && river[i]! >= 2)).toBeGreaterThan(
      meanWhere(p, "resources.water", (i, h) => h > 0 && river[i] === 0),
    );
    // Fish are in the water.
    expect(meanWhere(p, "resources.fish", (_, h) => h <= 0)).toBeGreaterThan(
      meanWhere(p, "resources.fish", (_, h) => h > 0),
    );
  }, 30_000);

  it("is not everywhere: each resource is rare enough to be worth finding", async () => {
    const p = await build();
    const g = makeGrid(PREVIEW_N);
    for (const id of ["metals", "coal", "oil", "salt"] as const) {
      const r = p.raster(resourceLayer(id), PREVIEW_N)!;
      let good = 0;
      for (let i = 0; i < g.count; i++) if (r[i]! >= 45) good += g.area[i]!;
      expect(good / (4 * Math.PI), id).toBeLessThan(0.15);
    }
  }, 30_000);

  it("finds salt in the dry basins and on salt lakes, fertile soil in good biomes, and none where it is wet", async () => {
    const p = await build();
    const n = PREVIEW_N;
    const lake = p.raster("water.lake", n)!;
    const salt = p.raster("resources.salt", n)!;
    for (let i = 0; i < lake.length; i++) if (lake[i] === 2) expect(salt[i]).toBe(100);
    const biome = p.raster("biomes.class", n)!;
    const soil = p.raster("resources.fertile", n)!;
    const g = makeGrid(n);
    let desert = 0;
    let da = 0;
    for (let i = 0; i < g.count; i++) {
      if (biome[i] === SAND) {
        desert += soil[i]! * g.area[i]!;
        da += g.area[i]!;
      }
    }
    const grass = meanWhere(p, "resources.fertile", (i, h) => h > 0 && biome[i] !== SAND);
    expect(grass).toBeGreaterThan(da > 0 ? desert / da : 0);
  }, 30_000);

  it("has no coal, oil, soil, timber, fish or game on a lifeless planet, but still ores, salt, stone and water", async () => {
    const p = await build((d) => void (d.planet.biosphere = "none"));
    const have = Object.keys(p.outputs("resources", PREVIEW_N)!.rasters).sort();
    expect(have).toEqual([
      "resources.metals",
      "resources.salt",
      "resources.stone",
      "resources.water",
    ]);
    const kinds = new Set(p.outputs("resources", PREVIEW_N)!.features.map((f) => f.kind));
    expect(kinds.has("coal-field")).toBe(false);
    expect(kinds.has("oil-field")).toBe(false);
    expect(kinds.has("fishing-ground")).toBe(false);
    expect(kinds.has("ore-deposit")).toBe(true);
    // Myth mode ignores the rule.
    const myth = await build((d) => {
      d.planet.biosphere = "none";
      d.mythMode = true;
    });
    expect(Object.keys(myth.outputs("resources", PREVIEW_N)!.rasters)).toHaveLength(
      RESOURCE_IDS.length,
    );
    // Microbes make oil but no coal or soil.
    const microbes = await build((d) => void (d.planet.biosphere = "microbial"));
    const m = Object.keys(microbes.outputs("resources", PREVIEW_N)!.rasters);
    expect(m).toContain("resources.oil");
    expect(m).not.toContain("resources.coal");
    expect(m).not.toContain("resources.fertile");
  }, 60_000);

  it("reads scarce lower and rich higher, and names fewer or more deposits", async () => {
    const scarce = await build((d) => void (d.stages.resources.abundance = "scarce"));
    const normal = await build();
    const rich = await build((d) => void (d.stages.resources.abundance = "rich"));
    const total = (p: Pipeline) => {
      const r = p.raster("resources.metals", PREVIEW_N)!;
      let s = 0;
      for (let i = 0; i < r.length; i++) s += r[i]!;
      return s;
    };
    expect(total(scarce)).toBeLessThan(total(normal));
    expect(total(normal)).toBeLessThan(total(rich));
    const count = (p: Pipeline) => p.outputs("resources", PREVIEW_N)!.features.length;
    expect(count(scarce)).toBeLessThan(count(normal));
    expect(count(normal)).toBeLessThan(count(rich));
  }, 90_000);
});

describe("resources: deposits are features with stable ids", () => {
  it("are points of the six marker kinds, on ground that holds that resource, with facts", async () => {
    const p = await build();
    const out = p.outputs("resources", PREVIEW_N)!;
    expect(out.features.length).toBeGreaterThan(10);
    const g = makeGrid(PREVIEW_N);
    for (const f of out.features) {
      if (f.geom !== "point") throw new Error("a deposit is a point");
      expect(f.stage).toBe("resources");
      const def = DEPOSIT_KINDS[f.kind];
      expect(def, f.kind).toBeDefined();
      expect(f.props["resource"]).toBe(def!.resource);
      expect(["modest", "good", "rich"]).toContain(f.props["richness"]);
      expect(typeof f.props["reasons"]).toBe("string");
      // The richness and the reason say what it is; an area of "France" does not, so none is given.
      expect(f.props["areaKm2"]).toBeUndefined();
      expect(f.props["of"]).toBeGreaterThanOrEqual(1);
      const cell = out.rasters[resourceLayer(def!.resource)]!;
      let best = 0;
      let at = 0;
      for (let i = 0; i < g.count; i++) {
        const d = g.x[i]! * f.position[0] + g.y[i]! * f.position[1] + g.z[i]! * f.position[2];
        if (d > best) {
          best = d;
          at = i;
        }
      }
      expect(cell[at], `${f.kind} at ${at}`).toBeGreaterThanOrEqual(40);
    }
    expect(new Set(out.features.map((f) => f.id)).size).toBe(out.features.length);
  }, 30_000);

  it("keep their ids when the stage runs again, and when the world is built at full size", async () => {
    const p = await build();
    const ids = (n: number) =>
      p
        .outputs("resources", n)!
        .features.map((f) => f.id)
        .sort();
    const first = ids(PREVIEW_N);
    await p.run("resources", { n: PREVIEW_N, force: true });
    expect(ids(PREVIEW_N)).toEqual(first);
    // Changing the abundance and running again keeps the ids of the deposits that are still named.
    p.setInputs(updateInputs(p.inputs, (d) => void (d.stages.resources.abundance = "rich")));
    await p.run("resources", { n: PREVIEW_N });
    const richer = new Set(ids(PREVIEW_N));
    const kept = first.filter((id) => richer.has(id)).length;
    expect(kept).toBeGreaterThan(first.length * 0.6);
  }, 60_000);
});

describe("resources: settlement sites read them", () => {
  it("says fertile soil, fresh water or a deposit in the reasons once the stage has run, and not before", async () => {
    registerWizardStages();
    const withRes = new Pipeline(defaultInputs(48213), { resolution: PREVIEW_N });
    await withRes.runAll({ n: PREVIEW_N });
    const reasons = withRes
      .outputs("civilisations", PREVIEW_N)!
      .features.map((f) => String(f.props["reasons"]));
    expect(reasons.length).toBeGreaterThan(5);
    expect(reasons.some((r) => /fertile soil|fresh water|near (ore|coal|salt|stone)/.test(r))).toBe(
      true,
    );

    const without = new Pipeline(defaultInputs(48213), { resolution: PREVIEW_N });
    for (const id of ["crust", "height", "climate", "water", "biomes", "civilisations"] as const) {
      await without.run(id, { n: PREVIEW_N });
    }
    const plain = without
      .outputs("civilisations", PREVIEW_N)!
      .features.map((f) => String(f.props["reasons"]));
    expect(plain.every((r) => !/fertile soil|fresh water|near (ore|coal|salt|stone)/.test(r))).toBe(
      true,
    );
  }, 60_000);

  it("makes the settlements stale when the resources are run after them", async () => {
    registerWizardStages();
    const p = new Pipeline(defaultInputs(48213), { resolution: PREVIEW_N });
    for (const id of ["crust", "height", "climate", "water", "biomes", "civilisations"] as const) {
      await p.run(id, { n: PREVIEW_N });
    }
    expect(p.status("civilisations")).toBe("generated");
    await p.run("resources", { n: PREVIEW_N });
    expect(p.status("civilisations")).toBe("stale");
    await p.run("civilisations", { n: PREVIEW_N });
    expect(p.status("civilisations")).toBe("generated");
  }, 60_000);
});

describe("resources: how many deposits follow the abundance", () => {
  // Every cell is good ground, so there are far more separate deposits than any count names.
  const g = makeGrid(24);
  const rich = new Uint8Array(g.count).fill(90);
  const maps = { metals: rich, coal: rich, oil: rich, salt: rich, stone: rich, fish: rich };
  const named = {
    scarce: findDeposits(g, maps, 5, "scarce", 6371, null),
    normal: findDeposits(g, maps, 5, "normal", 6371, null),
    rich: findDeposits(g, maps, 5, "rich", 6371, null),
  };
  const count = (a: keyof typeof named, kind: string) => named[a].filter((f) => f.kind === kind);

  it("names 3, 6 or 10 of each kind, and says how many there are in all", () => {
    expect([depositCount("scarce"), depositCount("normal"), depositCount("rich")]).toEqual([
      3, 6, 10,
    ]);
    for (const kind of Object.keys(DEPOSIT_KINDS)) {
      expect(count("scarce", kind)).toHaveLength(3);
      expect(count("normal", kind)).toHaveLength(6);
      const many = count("rich", kind);
      expect(many).toHaveLength(10);
      // "Showing the 10 richest of N": N is the same whatever the abundance names.
      expect(many[0]!.props["of"]).toBeGreaterThan(10);
      expect(count("scarce", kind)[0]!.props["of"]).toBe(many[0]!.props["of"]);
    }
  });
  it("gives each a richness word and a reason, not an area", () => {
    for (const f of count("normal", "ore-deposit")) {
      expect(["modest", "good", "rich"]).toContain(f.props["richness"]);
      expect(f.props["richness"]).toBe("rich");
      expect(f.props["reasons"]).toBe("a mountain belt with steep ground");
      expect(f.props["areaKm2"]).toBeUndefined();
    }
  });
});
