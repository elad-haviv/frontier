import { afterEach, describe, expect, it } from "vitest";
import { FULL_N, PREVIEW_N, makeGrid } from "../core/grid.ts";
import { Pipeline, resetStageRegistry } from "../core/pipeline.ts";
import {
  type BrushOp,
  type CustomSpecies,
  type WorldInputs,
  defaultInputs,
  parseInputs,
  serialiseInputs,
  updateInputs,
} from "../core/worldState.ts";
import { latLonToVec } from "../core/util.ts";
import { ICE, SAND } from "./biomes.ts";
import { civilisationsStage } from "./civilisations.ts";
import { registerWizardStages } from "./index.ts";
import {
  ARCHETYPES,
  CROPS_LAYER,
  HABITABILITY_LAYER,
  PASTURE_LAYER,
  PRESENT_FROM,
  VEGETATION_LAYER,
  bodyFor,
  hasComplexLife,
  lifeStage,
  netPrimaryProduction,
  rangeLayer,
} from "./life.ts";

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

const out = (p: Pipeline, n = PREVIEW_N) => p.outputs("life", n)!;
const species = (p: Pipeline, n = PREVIEW_N) =>
  out(p, n).features.filter((f) => f.stage === "life");
const prop = (f: { props: Record<string, unknown> }, k: string) => f.props[k];

/** The area-weighted mean of a layer over the cells that `keep` accepts. */
function meanOf(p: Pipeline, layer: string, keep: (i: number) => boolean, n = PREVIEW_N): number {
  const g = makeGrid(n);
  const r = p.raster(layer, n)!;
  let s = 0;
  let a = 0;
  for (let i = 0; i < g.count; i++) {
    if (!keep(i)) continue;
    s += r[i]! * g.area[i]!;
    a += g.area[i]!;
  }
  return a > 0 ? s / a : 0;
}

describe("life: the contract", () => {
  it("is a built stage between landmarks and civilisations, after biomes", () => {
    expect(lifeStage.built).toBe(true);
    expect(lifeStage.number).toBe(10);
    expect(lifeStage.deps).toEqual(["height", "climate", "water", "biomes"]);
    expect(lifeStage.optionalDeps).toEqual(["erosion"]);
  });

  it("has what it reads in its slice, and nothing about names", () => {
    const base = defaultInputs(1);
    const hash = (i: typeof base) => JSON.stringify(lifeStage.inputsOf(i));
    const changed = (patch: (d: typeof base) => void) =>
      hash(updateInputs(base, patch)) !== hash(base);
    expect(changed((d) => void (d.stages.life.richness = "lush"))).toBe(true);
    expect(changed((d) => void (d.stages.life.species = 10))).toBe(true);
    expect(changed((d) => void (d.stages.life.seedOffset = 1))).toBe(true);
    expect(changed((d) => void (d.planet.biosphere = "microbial"))).toBe(true);
    expect(changed((d) => void (d.mythMode = true))).toBe(true);
    expect(changed((d) => void (d.planet.gravityG = 2))).toBe(true);
    expect(
      changed(
        (d) =>
          void d.stages.life.custom.push({
            id: "my-1",
            role: "grazer",
            habitat: "land",
            origin: "native",
            originNote: "",
            tempMinC: 0,
            tempMaxC: 20,
            rainMinMm: 0,
            rainMaxMm: 1000,
            biomes: [],
          }),
      ),
    ).toBe(true);
    // A name given to a species is not an input of the stage.
    expect(changed((d) => void (d.featureMeta["sp-1"] = { name: "Anything" }))).toBe(false);
  });

  it("is read by Civilisations as an optional dependency", () => {
    expect(civilisationsStage.optionalDeps).toContain("life");
  });

  it("lets the limit go in myth mode, and says so in one place", () => {
    expect(hasComplexLife("complex", false)).toBe(true);
    expect(hasComplexLife("microbial", false)).toBe(false);
    expect(hasComplexLife("none", false)).toBe(false);
    expect(hasComplexLife("none", true)).toBe(true);
  });
});

describe("life: the maps people need", () => {
  it("makes vegetation, habitability, crops and pasture on every cell, all 0 to 1", async () => {
    const p = await build();
    const g = makeGrid(PREVIEW_N);
    for (const layer of [VEGETATION_LAYER, HABITABILITY_LAYER, CROPS_LAYER, PASTURE_LAYER]) {
      const r = p.raster(layer, PREVIEW_N)!;
      expect(r, layer).toBeInstanceOf(Float32Array);
      expect(r.length).toBe(g.count);
      let max = 0;
      for (let i = 0; i < r.length; i++) {
        expect(Number.isFinite(r[i]!), layer).toBe(true);
        expect(r[i]!, layer).toBeGreaterThanOrEqual(0);
        expect(r[i]!, layer).toBeLessThanOrEqual(1);
        max = Math.max(max, r[i]!);
      }
      expect(max, `${layer} has some good ground`).toBeGreaterThan(0.4);
    }
  }, 30_000);

  it("puts people, crops and pasture on land only, none on ice, and the best on watered mild ground", async () => {
    const p = await build();
    const n = PREVIEW_N;
    const h = p.raster("height.v0", n)!;
    const biome = p.raster("biomes.class", n)!;
    const river = p.raster("water.river", n)!;
    const t = p.raster("climate.temp.mean", n)!;
    for (const layer of [HABITABILITY_LAYER, CROPS_LAYER, PASTURE_LAYER]) {
      expect(
        meanOf(p, layer, (i) => h[i]! <= 0),
        layer,
      ).toBe(0);
      expect(
        meanOf(p, layer, (i) => biome[i] === ICE),
        layer,
      ).toBe(0);
      const sand = meanOf(p, layer, (i) => h[i]! > 0 && biome[i] === SAND);
      const mild = meanOf(p, layer, (i) => h[i]! > 0 && t[i]! > 8 && t[i]! < 22 && river[i]! > 0);
      expect(mild, `${layer}: watered mild ground beats the sand`).toBeGreaterThan(sand);
    }
    // People like mild ground near a river more than the same kind of ground without one.
    const near = meanOf(p, HABITABILITY_LAYER, (i) => h[i]! > 0 && river[i]! > 0);
    const far = meanOf(p, HABITABILITY_LAYER, (i) => h[i]! > 0 && river[i] === 0);
    expect(near).toBeGreaterThan(far);
    // High ground is poor farmland.
    const high = meanOf(p, CROPS_LAYER, (i) => h[i]! > 3500);
    const low = meanOf(p, CROPS_LAYER, (i) => h[i]! > 0 && h[i]! < 500);
    expect(high).toBeLessThan(low);
  }, 30_000);

  it("covers wet warm land thickly and dry cold land thinly, and the sea with algae", async () => {
    const p = await build();
    const n = PREVIEW_N;
    const h = p.raster("height.v0", n)!;
    const biome = p.raster("biomes.class", n)!;
    const sand = meanOf(p, VEGETATION_LAYER, (i) => h[i]! > 0 && biome[i] === SAND);
    const green = meanOf(
      p,
      VEGETATION_LAYER,
      (i) => h[i]! > 0 && biome[i] !== SAND && biome[i] !== ICE,
    );
    expect(green).toBeGreaterThan(3 * sand);
    expect(meanOf(p, VEGETATION_LAYER, (i) => h[i]! <= 0)).toBeGreaterThan(0.05);
    expect(netPrimaryProduction(26, 2500)).toBeGreaterThan(netPrimaryProduction(5, 600));
    expect(netPrimaryProduction(26, 100)).toBeLessThan(netPrimaryProduction(26, 1500));
  }, 30_000);

  it("reads sparse lower and lush higher", async () => {
    const sparse = await build((d) => void (d.stages.life.richness = "sparse"));
    const normal = await build();
    const lush = await build((d) => void (d.stages.life.richness = "lush"));
    const land = (p: Pipeline, layer: string) => {
      const h = p.raster("height.v0", PREVIEW_N)!;
      return meanOf(p, layer, (i) => h[i]! > 0);
    };
    for (const layer of [VEGETATION_LAYER, CROPS_LAYER]) {
      expect(land(sparse, layer), layer).toBeLessThan(land(normal, layer));
      expect(land(normal, layer), layer).toBeLessThan(land(lush, layer));
    }
  }, 60_000);

  it("reads the eroded heights and the silt when erosion has run", async () => {
    registerWizardStages();
    const p = new Pipeline(defaultInputs(48213), { resolution: PREVIEW_N });
    for (const id of ["crust", "height", "climate", "water", "biomes", "life"] as const) {
      await p.run(id);
    }
    expect(p.status("life")).toBe("generated");
    await p.run("erosion");
    expect(p.status("life")).toBe("stale");
    await p.runFrom("erosion");
    expect(p.status("life")).toBe("generated");
  }, 60_000);
});

describe("life: the biosphere limits everything", () => {
  it("has no species, no cover and nobody to live there on a lifeless planet", async () => {
    const p = await build((d) => void (d.planet.biosphere = "none"));
    expect(species(p)).toHaveLength(0);
    for (const layer of [VEGETATION_LAYER, HABITABILITY_LAYER, CROPS_LAYER, PASTURE_LAYER]) {
      const r = p.raster(layer, PREVIEW_N)!;
      expect(Math.max(...Array.from(r)), layer).toBe(0);
    }
    expect(Object.keys(out(p).rasters).filter((l) => l.startsWith("life.range."))).toHaveLength(0);
  }, 30_000);

  it("has only a thin film of microbes, no complex species and no farmland on a microbial one", async () => {
    const p = await build((d) => void (d.planet.biosphere = "microbial"));
    expect(species(p)).toHaveLength(0);
    expect(Math.max(...Array.from(p.raster(VEGETATION_LAYER, PREVIEW_N)!))).toBeLessThan(0.15);
    expect(Math.max(...Array.from(p.raster(CROPS_LAYER, PREVIEW_N)!))).toBe(0);
    expect(Math.max(...Array.from(p.raster(HABITABILITY_LAYER, PREVIEW_N)!))).toBe(0);
  }, 30_000);

  it("lifts the limit in myth mode: species and farmland on a lifeless planet", async () => {
    const p = await build((d) => {
      d.planet.biosphere = "none";
      d.mythMode = true;
    });
    expect(species(p).length).toBeGreaterThan(8);
    expect(Math.max(...Array.from(p.raster(CROPS_LAYER, PREVIEW_N)!))).toBeGreaterThan(0.3);
    expect(Math.max(...Array.from(p.raster(HABITABILITY_LAYER, PREVIEW_N)!))).toBeGreaterThan(0.3);
  }, 30_000);
});

describe("life: the species", () => {
  it("makes the number asked for, on land and in the sea, with a range layer each", async () => {
    const p = await build((d) => void (d.stages.life.species = 24));
    const sp = species(p);
    expect(sp.length).toBeGreaterThanOrEqual(18);
    expect(sp.length).toBeLessThanOrEqual(24);
    expect(new Set(sp.map((f) => f.id)).size).toBe(sp.length);
    const kinds = new Set(sp.map((f) => f.kind));
    expect([...kinds].sort()).toEqual(["flora", "grazer", "predator"]);
    expect(sp.some((f) => prop(f, "habitat") === "sea")).toBe(true);
    expect(sp.some((f) => prop(f, "habitat") === "land")).toBe(true);
    for (const f of sp) {
      expect(f.id).toMatch(/^sp-[0-9a-f]{8}$/);
      expect(f.geom).toBe("point");
      expect(prop(f, "idFixed")).toBe(true);
      expect(prop(f, "layer")).toBe(rangeLayer(f.id));
      const r = out(p).rasters[rangeLayer(f.id)]!;
      expect(r).toBeInstanceOf(Uint8Array);
      let cells = 0;
      for (let i = 0; i < r.length; i++) {
        if (r[i]! >= PRESENT_FROM) cells++;
        else expect(r[i]).toBe(0);
      }
      expect(cells, f.id).toBeGreaterThan(5);
    }
    const none = await build((d) => void (d.stages.life.species = 0));
    expect(species(none)).toHaveLength(0);
  }, 60_000);

  it("keeps land species on land and sea species in the sea, and plants where plants grow", async () => {
    const p = await build();
    const h = p.raster("height.v0", PREVIEW_N)!;
    const veg = p.raster(VEGETATION_LAYER, PREVIEW_N)!;
    for (const f of species(p)) {
      const r = out(p).rasters[rangeLayer(f.id)]!;
      for (let i = 0; i < r.length; i++) {
        if (r[i]! < PRESENT_FROM) continue;
        if (prop(f, "habitat") === "sea") expect(h[i]! <= 0, f.id).toBe(true);
        else {
          expect(h[i]! > 0, f.id).toBe(true);
          if (f.kind === "flora") expect(veg[i]!, f.id).toBeGreaterThan(0.01);
        }
      }
    }
  }, 30_000);

  it("puts them in a food chain: grazers where there are plants, predators only where there are grazers", async () => {
    const p = await build();
    const g = makeGrid(PREVIEW_N);
    const sp = species(p);
    for (const habitat of ["land", "sea"]) {
      const grazing = new Uint8Array(g.count);
      for (const f of sp.filter((s) => s.kind === "grazer" && prop(s, "habitat") === habitat)) {
        const r = out(p).rasters[rangeLayer(f.id)]!;
        for (let i = 0; i < g.count; i++) if (r[i]! >= PRESENT_FROM) grazing[i] = 1;
      }
      for (const f of sp.filter((s) => s.kind === "predator" && prop(s, "habitat") === habitat)) {
        const r = out(p).rasters[rangeLayer(f.id)]!;
        for (let i = 0; i < g.count; i++) {
          if (r[i]! < PRESENT_FROM) continue;
          let prey = grazing[i]!;
          for (let k = 0; k < 8; k++) prey |= grazing[g.nbr8[i * 8 + k]!]!;
          expect(prey, `${f.id} at ${i}`).toBe(1);
        }
      }
    }
    // A grazer or predator says what it eats, from the species of the link below it.
    const ids = new Map(sp.map((f) => [f.id, f]));
    let linked = 0;
    for (const f of sp.filter((s) => s.kind !== "flora")) {
      const eats = (prop(f, "eatsIds") ?? []) as string[];
      for (const id of eats) {
        const prey = ids.get(id)!;
        expect(prey.kind).toBe(f.kind === "grazer" ? "flora" : "grazer");
        expect(prop(prey, "habitat")).toBe(prop(f, "habitat"));
      }
      if (eats.length > 0) linked++;
    }
    expect(linked).toBeGreaterThan(3);
  }, 30_000);

  it("gives species of one kind ranges of their own, and the same species the same range each run", async () => {
    const p = await build((d) => void (d.stages.life.species = 40));
    const sp = species(p);
    // Two species made from the same kind of creature do not share one range.
    const by = new Map<string, string[]>();
    for (const f of sp)
      by.set(String(prop(f, "archetype")), [...(by.get(String(prop(f, "archetype"))) ?? []), f.id]);
    const pair = [...by.values()].find((ids) => ids.length >= 2);
    if (pair) {
      expect(Array.from(out(p).rasters[rangeLayer(pair[0]!)]!)).not.toEqual(
        Array.from(out(p).rasters[rangeLayer(pair[1]!)]!),
      );
    }
    const before = sp.map((f) => f.id);
    await p.run("life", { n: PREVIEW_N, force: true });
    expect(species(p).map((f) => f.id)).toEqual(before);
    const again = await build((d) => void (d.stages.life.species = 40));
    for (const f of sp) {
      expect(Array.from(out(again).rasters[rangeLayer(f.id)]!)).toEqual(
        Array.from(out(p).rasters[rangeLayer(f.id)]!),
      );
    }
  }, 60_000);

  it("keeps the ids it gives when more species are asked for, and when the world is built at full size", async () => {
    const few = await build((d) => void (d.stages.life.species = 16));
    const many = await build((d) => void (d.stages.life.species = 30));
    const fewIds = species(few).map((f) => f.id);
    const manyIds = new Set(species(many).map((f) => f.id));
    expect(fewIds.filter((id) => manyIds.has(id)).length).toBeGreaterThan(fewIds.length * 0.6);
    const full = await build(() => {}, FULL_N);
    const small = await build();
    const fullIds = new Set(species(full, FULL_N).map((f) => f.id));
    const smallIds = species(small).map((f) => f.id);
    expect(smallIds.filter((id) => fullIds.has(id)).length).toBeGreaterThan(smallIds.length * 0.6);
  }, 120_000);

  it("gives every made species a two-word name of its own, kept from the preview to the full size", async () => {
    const small = await build();
    const full = await build(() => {}, FULL_N);
    const names = (p: Pipeline, n: number) =>
      new Map(species(p, n).map((f) => [f.id, String(prop(f, "name") ?? "")]));
    const a = names(small, PREVIEW_N);
    expect(a.size).toBeGreaterThan(18);
    for (const [id, name] of a) {
      expect(name, id).toMatch(/^\S+ \S+$/);
      expect(name, id).toMatch(/^\p{Lu}/u);
    }
    expect(new Set([...a.values()].map((v) => v.toLowerCase())).size).toBe(a.size);
    // A grazer or hunter is named by its form ("... burrower"), a plant by its own.
    for (const f of species(small, PREVIEW_N)) {
      const noun = String(prop(f, "form")).split(" ").pop()!;
      expect(String(prop(f, "name")).toLowerCase()).toContain(noun.toLowerCase());
    }
    const b = names(full, FULL_N);
    const shared = [...a].filter(([id]) => b.has(id));
    expect(shared.length).toBeGreaterThan(10);
    expect(shared.filter(([id, name]) => b.get(id) === name).length).toBeGreaterThan(
      shared.length * 0.7,
    );
    // The same world made again has the same names.
    const again = await build();
    expect([...names(again, PREVIEW_N)]).toEqual([...a]);
  }, 120_000);

  it("lets the food web say what eats what, by name, in plain figures", async () => {
    const p = await build();
    const { rowsOf } = await import("../features/model.ts");
    const { speciesFacts } = await import("../export/facts.ts");
    const rows = rowsOf(out(p).features, p.inputs);
    const hunters = rows.filter((r) => r.kind === "predator" && Array.isArray(r.props["eatsIds"]));
    expect(hunters.length).toBeGreaterThan(0);
    for (const h of hunters) {
      const lines = speciesFacts(h, rows);
      expect(lines.some((l) => l.startsWith("Eats: "))).toBe(true);
      const range = lines.find((l) => l.startsWith("Range: about "))!;
      // Two figures at most: "9 million km²", "45,000 km²", never "9,027,100".
      const digits = range.replace(/[^0-9]/g, "").replace(/0+$/, "");
      expect(digits.length, range).toBeLessThanOrEqual(2);
      expect(lines[0]).toMatch(/^An? /);
      expect(lines.some((l) => /^Size: .* (long|tall), /.test(l))).toBe(true);
    }
  }, 60_000);

  it("is made in under a second and a half at full size", async () => {
    const p = await build(() => {}, FULL_N);
    const t = performance.now();
    await p.run("life", { n: FULL_N, force: true });
    expect(performance.now() - t).toBeLessThan(1500);
    expect(species(p, FULL_N).length).toBeGreaterThan(18);
  }, 60_000);

  it("rolls a different set of species when asked, with ids of their own", async () => {
    const a = await build();
    const b = await build((d) => void (d.stages.life.seedOffset = 1));
    const ids = new Set(species(a).map((f) => f.id));
    const same = species(b).filter((f) => ids.has(f.id)).length;
    expect(same).toBeLessThan(species(b).length * 0.5);
  }, 60_000);
});

describe("life: gravity changes the build", () => {
  const grazer = { body: "animal", sizeM: 1.4, massKg: 300, habitat: "land" } as const;
  const tree = { body: "plant", sizeM: 28, massKg: 0, habitat: "land" } as const;

  it("makes animals and trees shorter and stouter under heavy gravity, taller and slighter under light", () => {
    const earth = bodyFor(grazer, 1);
    expect(earth.sizeM).toBe(1.4);
    expect(earth.massKg).toBe(300);
    expect(earth.build).toBe("of an Earth-like build");
    const heavy = bodyFor(grazer, 2);
    expect(heavy.sizeM).toBeLessThan(earth.sizeM);
    expect(heavy.stoutness).toBeGreaterThan(1.3);
    expect(heavy.build).toMatch(/stocky|squat/);
    const light = bodyFor(grazer, 0.4);
    expect(light.sizeM).toBeGreaterThan(earth.sizeM);
    expect(light.stoutness).toBeLessThan(0.8);
    expect(light.build).toMatch(/slender/);
    expect(bodyFor(tree, 2).sizeM).toBeLessThan(28);
    expect(bodyFor(tree, 0.4).sizeM).toBeGreaterThan(28);
    expect(bodyFor(tree, 1).massKg).toBe(0);
  });

  it("changes the sea much less, because the water holds a body up", () => {
    const sea = { body: "animal", sizeM: 4, massKg: 600, habitat: "sea" } as const;
    const land = { ...sea, habitat: "land" } as const;
    const seaShift = Math.abs(bodyFor(sea, 2).sizeM / 4 - 1);
    const landShift = Math.abs(bodyFor(land, 2).sizeM / 4 - 1);
    expect(seaShift).toBeLessThan(landShift / 2);
  });

  it("is on every species of a world, with the same species at a different size", async () => {
    const earth = await build();
    const heavy = await build((d) => void (d.planet.gravityG = 2));
    const e = new Map(species(earth).map((f) => [f.id, f]));
    let compared = 0;
    for (const f of species(heavy)) {
      const same = e.get(f.id);
      if (!same || prop(f, "habitat") !== "land" || !(Number(prop(f, "sizeAt1gM")) > 0.5)) continue;
      expect(Number(prop(f, "sizeM")), f.id).toBeLessThan(Number(prop(same, "sizeM")));
      expect(typeof prop(f, "build")).toBe("string");
      compared++;
    }
    expect(compared).toBeGreaterThan(3);
  }, 60_000);

  it("knows how big a kind of creature is only at Earth's gravity", () => {
    for (const a of ARCHETYPES) {
      expect(a.sizeM, a.key).toBeGreaterThan(0);
      expect(a.role === "producer" ? a.massKg === 0 : a.massKg > 0, a.key).toBe(true);
    }
    expect(new Set(ARCHETYPES.map((a) => a.key)).size).toBe(ARCHETYPES.length);
  });
});

const mine = (over: Partial<CustomSpecies> = {}): CustomSpecies => ({
  id: "my-test1",
  role: "grazer",
  habitat: "land",
  origin: "native",
  originNote: "",
  tempMinC: 15,
  tempMaxC: 28,
  rainMinMm: 800,
  rainMaxMm: 3000,
  biomes: [],
  ...over,
});

describe("life: a species by hand", () => {
  it("is placed wherever its conditions hold, and nowhere else", async () => {
    const p = await build((d) => void d.stages.life.custom.push(mine()));
    const f = species(p).find((s) => s.id === "my-test1")!;
    expect(f).toBeDefined();
    expect(f.kind).toBe("grazer");
    expect(prop(f, "custom")).toBe(true);
    expect(prop(f, "idFixed")).toBe(true);
    const r = out(p).rasters[rangeLayer("my-test1")]!;
    const t = p.raster("climate.temp.mean", PREVIEW_N)!;
    const rain = p.raster("climate.precip.annual", PREVIEW_N)!;
    const h = p.raster("height.v0", PREVIEW_N)!;
    const lake = p.raster("water.lake", PREVIEW_N)!;
    let cells = 0;
    for (let i = 0; i < r.length; i++) {
      const fits =
        h[i]! > 0 && !lake[i] && t[i]! >= 15 && t[i]! <= 28 && rain[i]! >= 800 && rain[i]! <= 3000;
      expect(r[i]! > 0, `cell ${i}`).toBe(fits);
      if (fits) cells++;
    }
    expect(cells).toBeGreaterThan(5);
    expect(Number(prop(f, "areaKm2"))).toBeGreaterThan(0);
    expect(prop(f, "empty")).toBeUndefined();
  }, 30_000);

  it("can be tied to biomes, and to the sea", async () => {
    // The land biome with the most ground in this world.
    const base = await build();
    const g = makeGrid(PREVIEW_N);
    const bio = base.raster("biomes.class", PREVIEW_N)!;
    const h0 = base.raster("height.v0", PREVIEW_N)!;
    const area = new Map<number, number>();
    for (let i = 0; i < g.count; i++) {
      if (h0[i]! > 0) area.set(bio[i]!, (area.get(bio[i]!) ?? 0) + g.area[i]!);
    }
    const biggest = [...area.entries()].sort((a, b) => b[1] - a[1])[0]![0];
    const p = await build((d) => {
      d.stages.life.custom.push(
        mine({ id: "my-b", biomes: [biggest], tempMinC: -50, tempMaxC: 60 }),
      );
      d.stages.life.custom.push(
        mine({ id: "my-s", habitat: "sea", role: "predator", tempMinC: 15, tempMaxC: 40 }),
      );
    });
    const biome = p.raster("biomes.class", PREVIEW_N)!;
    const h = p.raster("height.v0", PREVIEW_N)!;
    const b = out(p).rasters[rangeLayer("my-b")]!;
    const s = out(p).rasters[rangeLayer("my-s")]!;
    let any = 0;
    for (let i = 0; i < b.length; i++) {
      if (b[i]) {
        expect(biome[i]).toBe(biggest);
        any++;
      }
      if (s[i]) expect(h[i]! <= 0).toBe(true);
    }
    expect(any).toBeGreaterThan(0);
    expect(Math.max(...Array.from(s))).toBe(100);
  }, 30_000);

  it("says so when no place fits, and still exists to be painted", async () => {
    const p = await build(
      (d) => void d.stages.life.custom.push(mine({ tempMinC: 70, tempMaxC: 80 })),
    );
    const f = species(p).find((s) => s.id === "my-test1")!;
    expect(prop(f, "empty")).toBe(true);
    expect(Math.max(...Array.from(out(p).rasters[rangeLayer("my-test1")]!))).toBe(0);
  }, 30_000);

  it("is not placed on a planet without complex life, and is placed in myth mode", async () => {
    const none = await build((d) => {
      d.planet.biosphere = "none";
      d.stages.life.custom.push(mine());
    });
    expect(species(none)).toHaveLength(0);
    const myth = await build((d) => {
      d.planet.biosphere = "none";
      d.mythMode = true;
      d.stages.life.custom.push(mine());
    });
    expect(species(myth).some((f) => f.id === "my-test1")).toBe(true);
  }, 60_000);

  it("keeps the range the author painted through every run, for their species and the made ones", async () => {
    const p = await build((d) => void d.stages.life.custom.push(mine()));
    const made = species(p).find((f) => f.id !== "my-test1" && prop(f, "habitat") === "land")!;
    const g = makeGrid(PREVIEW_N);
    // A spot where neither species lives, in the sea (the brush may add a range anywhere).
    const centre = latLonToVec(-1.2, 2.5);
    const op = (layer: string, value: number, id: string): BrushOp => ({
      op: "brush",
      id,
      stage: "life",
      layer,
      mode: "paint",
      centre,
      radius: 0.3,
      strength: 1,
      edge: "hard",
      value,
    });
    const at = (r: ArrayLike<number>) => {
      let n = 0;
      for (let i = 0; i < g.count; i++) {
        const d = g.x[i]! * centre[0] + g.y[i]! * centre[1] + g.z[i]! * centre[2];
        if (d > Math.cos(0.2) && r[i]! >= PRESENT_FROM) n++;
      }
      return n;
    };
    expect(at(out(p).rasters[rangeLayer("my-test1")]!)).toBe(0);
    p.setInputs(
      updateInputs(p.inputs, (d) => {
        d.edits.push(op(rangeLayer("my-test1"), 100, "s1.0"), op(rangeLayer(made.id), 100, "s2.0"));
      }),
    );
    expect(p.status("life")).toBe("edited");
    await p.run("life", { n: PREVIEW_N });
    expect(at(out(p).rasters[rangeLayer("my-test1")]!)).toBeGreaterThan(3);
    expect(at(out(p).rasters[rangeLayer(made.id)]!)).toBeGreaterThan(3);
    // Run again from scratch: the same species gets the same painting.
    await p.run("life", { n: PREVIEW_N, force: true });
    expect(at(out(p).rasters[rangeLayer("my-test1")]!)).toBeGreaterThan(3);
    expect(at(out(p).rasters[rangeLayer(made.id)]!)).toBeGreaterThan(3);
    // Taking a range away works as well.
    p.setInputs(
      updateInputs(p.inputs, (d) => {
        d.edits.push(op(rangeLayer("my-test1"), 0, "s3.0"));
      }),
    );
    await p.run("life", { n: PREVIEW_N });
    expect(at(out(p).rasters[rangeLayer("my-test1")]!)).toBe(0);
  }, 90_000);

  it("can be named, hidden, locked and renamed like any place, by its stable id", async () => {
    const p = await build((d) => {
      d.stages.life.custom.push(mine());
      d.featureMeta["my-test1"] = { name: "Dune runner" };
    });
    const f = species(p).find((s) => s.id === "my-test1")!;
    expect(p.inputs.featureMeta[f.id]?.name).toBe("Dune runner");
    p.setInputs(
      updateInputs(p.inputs, (d) => {
        d.edits.push({ op: "feature-delete", id: "h1", stage: "life", featureId: "my-test1" });
      }),
    );
    await p.run("life", { n: PREVIEW_N });
    expect(species(p).some((s) => s.id === "my-test1")).toBe(false);
  }, 60_000);
});

describe("life: worlds saved before it existed", () => {
  it("opens with the stage empty and the defaults filled in", async () => {
    const old = JSON.parse(serialiseInputs(defaultInputs(5)));
    delete old.stages.life;
    const inputs = parseInputs(old);
    expect(inputs.stages.life.richness).toBe("normal");
    expect(inputs.stages.life.species).toBe(24);
    expect(inputs.stages.life.custom).toEqual([]);
    registerWizardStages();
    const p = new Pipeline(inputs, { resolution: PREVIEW_N });
    expect(p.status("life")).toBe("empty");
    expect(p.outputs("life", PREVIEW_N)).toBeNull();
    // And with nothing in the stages section at all.
    delete old.stages;
    expect(parseInputs(old).stages.life.custom).toEqual([]);
  });

  it("drops a damaged species of one's own instead of failing the load", () => {
    const inputs = parseInputs({
      ...JSON.parse(serialiseInputs(defaultInputs(5))),
      stages: { life: { custom: [{ id: "my-x", role: "wizard", tempMinC: "hot" }, 7, null] } },
    });
    // The first one is kept with its mistakes put right; the rest are not species.
    expect(inputs.stages.life.custom).toHaveLength(1);
    expect(inputs.stages.life.custom[0]!.role).toBe("grazer");
    expect(inputs.stages.life.custom[0]!.tempMinC).toBe(-10);
  });
});
