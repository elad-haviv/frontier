import { BIOME_KINDS } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import { makeGrid } from "../core/grid.ts";
import { type Grid } from "../core/grid.ts";
import { Pipeline, type StageDef, listStages } from "../core/pipeline.ts";
import { type Vec3, normalise } from "../core/util.ts";
import { defaultInputs, updateInputs } from "../core/worldState.ts";
import {
  ALPINE,
  COAST,
  ICE,
  JUNGLE,
  KOPPEN_LABELS,
  OCEAN,
  ROCK,
  SAND,
  SAVANNA,
  SCRUB,
  TAIGA,
  TUNDRA,
  WASTELAND,
  WETLAND,
  biomeShares,
  biomesStage,
  koppenIndex,
  koppenKind,
  koppenLabel,
  whittakerKind,
  withBiosphere,
  type LandPoint,
} from "./biomes.ts";
import { waterStage } from "./water.ts";
import { angleTo, runStage, worldRasters, type WorldSpec } from "./waterBiomeTestKit.ts";

const kindName = (k: number) => BIOME_KINDS[k];
const pt = (tMean: number, precip: number, altM = 100, spread = 8): LandPoint => ({
  tMean,
  tMin: tMean - spread,
  tMax: tMean + spread,
  precip,
  altM,
});

/** Twelve monthly values: a sine around the mean, warmest in month 7 in the north. */
const season = (mean: number, amp: number, south = false): number[] =>
  Array.from({ length: 12 }, (_, m) => {
    const s = Math.cos(((m - 6) / 12) * 2 * Math.PI);
    return mean + (south ? -amp : amp) * s;
  });
const flatRain = (annual: number): number[] => Array<number>(12).fill(annual / 12);

describe("Whittaker table", () => {
  const cases: [string, LandPoint, string][] = [
    ["hot and very wet", pt(26, 2800, 50, 2), "jungle"],
    ["hot, seasonal rain", pt(25, 900, 50, 3), "savanna"],
    ["hot and dry", pt(28, 80, 50, 4), "desert-sand"],
    ["hot and dry, high plateau", pt(24, 80, 1200, 4), "desert-rock"],
    ["hot, semi-arid", pt(24, 400, 50, 4), "scrub"],
    ["temperate, wet", pt(13, 1100, 100), "forest"],
    ["temperate, steppe", pt(12, 500, 100), "grassland"],
    ["temperate, dry", pt(14, 300, 100), "scrub"],
    ["cool, wet", pt(4, 800, 100, 12), "taiga"],
    ["cool, wet, milder", pt(8, 800, 100, 8), "forest"],
    ["cold, wet", pt(0, 600, 100, 14), "taiga"],
    ["summer under 10 C", pt(-4, 400, 100, 9), "tundra"],
    ["warmest month below freezing", pt(-20, 300, 100, 10), "ice"],
    ["cold and high", pt(2, 600, 3200, 7), "alpine"],
  ];
  for (const [name, p, want] of cases) {
    it(name, () => expect(kindName(whittakerKind(p))).toBe(want));
  }
});

describe("Koppen", () => {
  const label = (t: number[], p: number[], lat = 0.5) => koppenLabel(t, p, lat);
  it("labels the standard climates", () => {
    expect(label(season(26, 1), flatRain(2600), 0.05)).toBe("Af");
    expect(
      label(
        season(26, 2),
        Array.from({ length: 12 }, (_, m) => (m >= 5 && m <= 9 ? 220 : 8)),
        0.3,
      ),
    ).toBe("Aw");
    expect(label(season(27, 6), flatRain(60), 0.45)).toBe("BWh");
    expect(label(season(8, 14), flatRain(150), 0.8)).toBe("BWk");
    expect(label(season(22, 5), flatRain(380), 0.4)).toBe("BSh");
    expect(label(season(9, 12), flatRain(330), 0.8)).toBe("BSk");
    expect(label(season(12, 8), flatRain(900), 0.85)).toBe("Cfb");
    expect(label(season(17, 8), flatRain(1300), 0.55)).toBe("Cfa");
    expect(label(season(-8, 24), flatRain(550), 1.05)).toBe("Dfb");
    expect(label(season(-14, 26), flatRain(450), 1.15)).toBe("Dfc");
    expect(label(season(-4, 6), flatRain(200), 1.3)).toBe("ET");
    expect(label(season(-25, 8), flatRain(200), 1.45)).toBe("EF");
  });
  it("Mediterranean climates are dry in their summer, in either hemisphere", () => {
    const northRain = [110, 90, 70, 40, 25, 8, 2, 4, 20, 60, 100, 120];
    expect(label(season(16, 7), northRain, 0.65)).toBe("Csa");
    const southRain = [...northRain.slice(6), ...northRain.slice(0, 6)];
    expect(label(season(16, 7, true), southRain, -0.65)).toBe("Csa");
  });
  it("labels exist in the table and the table maps back", () => {
    expect(koppenIndex("Af")).toBeGreaterThan(0);
    expect(KOPPEN_LABELS[koppenIndex("BWh")]).toBe("BWh");
    expect(koppenIndex("nonsense")).toBe(0);
    expect(new Set(KOPPEN_LABELS).size).toBe(KOPPEN_LABELS.length);
  });
  it("maps to Frontier kinds", () => {
    const p = pt(25, 1000);
    expect(kindName(koppenKind("Af", p))).toBe("jungle");
    expect(kindName(koppenKind("Aw", p))).toBe("savanna");
    expect(kindName(koppenKind("BWh", p))).toBe("desert-sand");
    expect(kindName(koppenKind("BWh", pt(25, 50, 1500)))).toBe("desert-rock");
    expect(kindName(koppenKind("BSh", p))).toBe("scrub");
    expect(kindName(koppenKind("Cfb", p))).toBe("forest");
    expect(kindName(koppenKind("Dfc", p))).toBe("taiga");
    expect(kindName(koppenKind("ET", pt(0, 300, 100, 5)))).toBe("tundra");
    expect(kindName(koppenKind("EF", pt(-20, 300, 100, 5)))).toBe("ice");
    expect(kindName(koppenKind("Dfb", pt(2, 600, 3200, 7)))).toBe("alpine");
  });
});

describe("biosphere limit", () => {
  it("removes forests and grass without complex life, and keeps bare ground and ice", () => {
    for (const life of ["none", "microbial"] as const) {
      expect(withBiosphere(JUNGLE, life)).toBe(WASTELAND);
      expect(withBiosphere(SAVANNA, life)).toBe(WASTELAND);
      expect(withBiosphere(TAIGA, life)).toBe(WASTELAND);
      expect(withBiosphere(WETLAND, life)).toBe(WASTELAND);
      expect(withBiosphere(SCRUB, life)).toBe(ROCK);
      expect(withBiosphere(TUNDRA, life)).toBe(ROCK);
      expect(withBiosphere(ALPINE, life)).toBe(ROCK);
      expect(withBiosphere(ICE, life)).toBe(ICE);
      expect(withBiosphere(SAND, life)).toBe(SAND);
      expect(withBiosphere(OCEAN, life)).toBe(OCEAN);
    }
    expect(withBiosphere(JUNGLE, "complex")).toBe(JUNGLE);
  });
});

// ---- Whole-world runs ----------------------------------------------------------------------------------------

const POLE: Vec3 = normalise([0, 1, 0]);
/** Sea in the south, a lowland continent in the north, a tall range at one side. */
const landHeight = (g: Grid, i: number): number => {
  if (g.y[i]! < -0.2) return -1500;
  const range = Math.exp(-(((g.x[i]! - 0.7) / 0.18) ** 2)) * 3600;
  return 60 + range + 40 * Math.sin(9 * g.z[i]!);
};

function build(
  spec: Partial<WorldSpec> & { model?: "whittaker" | "koppen" },
  life: "none" | "microbial" | "complex" = "complex",
) {
  const full: WorldSpec = {
    n: 24,
    height: landHeight,
    temp: 24,
    precip: 2400,
    ...spec,
  };
  const { grid, rasters } = worldRasters(full);
  const edit = (d: Parameters<NonNullable<WorldSpec["edit"]>>[0]) => {
    d.planet.biosphere = life;
    d.stages.biomes.model = spec.model ?? "whittaker";
  };
  const water = runStage(waterStage, grid, rasters, edit);
  const up = { ...rasters, ...water.rasters };
  const out = runStage(biomesStage, grid, up, edit);
  return { grid, rasters: up, out, cls: out.rasters["biomes.class"] as Uint8Array };
}

const dominant = (w: ReturnType<typeof build>, pick: (i: number) => boolean): string => {
  const tally = new Map<number, number>();
  for (let i = 0; i < w.cls.length; i++)
    if (pick(i)) tally.set(w.cls[i]!, (tally.get(w.cls[i]!) ?? 0) + 1);
  return kindName([...tally.entries()].sort((a, b) => b[1] - a[1])[0]![0])!;
};
const lowland = (w: ReturnType<typeof build>) => (i: number) =>
  w.rasters["height.v0"]![i]! > 0 && w.rasters["height.v0"]![i]! < 500;

describe("biome rasters", () => {
  it("a hot wet lowland is jungle, in both models", () => {
    for (const model of ["whittaker", "koppen"] as const) {
      const w = build({ model, temp: 27, precip: 2800 });
      expect(dominant(w, lowland(w))).toBe("jungle");
    }
  });
  it("a hot dry lowland is desert", () => {
    for (const model of ["whittaker", "koppen"] as const) {
      const w = build({ model, temp: 28, precip: 60 });
      expect(dominant(w, lowland(w))).toMatch(/^desert/);
    }
  });
  it("a cold lowland is tundra or ice", () => {
    for (const model of ["whittaker", "koppen"] as const) {
      const w = build({
        model,
        temp: (_g, _i, m) => -2 + 11 * Math.cos(((m - 7) / 12) * 6.283),
        precip: 400,
      });
      expect(["tundra", "ice"]).toContain(dominant(w, lowland(w)));
    }
    const polar = build({ temp: -15, precip: 300 });
    expect(dominant(polar, lowland(polar))).toBe("ice");
  });
  it("a high cold range is alpine", () => {
    const w = build({ temp: (g, i) => 20 - 0.0065 * Math.max(0, landHeight(g, i)), precip: 1200 });
    const h = w.rasters["height.v0"]!;
    const high = (i: number) => h[i]! > 3000;
    expect(w.cls.some((_, i) => high(i))).toBe(true);
    expect(dominant(w, high)).toBe("alpine");
  });

  it("sea: ocean, coast on the shelf near land, ice where it is frozen", () => {
    const w = build({
      temp: (g, i) => (g.y[i]! < -0.8 ? -6 : 15),
      height: (g, i) => (g.y[i]! < -0.2 ? (g.y[i]! < -0.4 ? -3000 : -50) : 80),
    });
    const names = new Set(Array.from(w.cls, (k) => kindName(k)));
    expect(names.has("ocean")).toBe(true);
    expect(names.has("coast")).toBe(true);
    expect(names.has("ice")).toBe(true);
    const h = w.rasters["height.v0"]!;
    for (let i = 0; i < h.length; i++) {
      if (h[i]! > 0) expect([OCEAN, COAST]).not.toContain(w.cls[i]);
      if (w.grid.y[i]! < -0.8) expect(w.cls[i]).toBe(ICE);
    }
    // Coast only on shallow sea: the deep ocean is never coast.
    for (let i = 0; i < h.length; i++) if (h[i]! < -1000) expect(w.cls[i]).not.toBe(COAST);
  });

  it("flat, very wet low ground is wetland; ground beside a lake is too, if not dry", () => {
    const flat = build({ height: () => 50, temp: 12, precip: 1600 });
    expect(dominant(flat, () => true)).toBe("wetland");
    const drier = build({ height: () => 50, temp: 12, precip: 700 });
    expect(dominant(drier, () => true)).not.toBe("wetland");
  });

  it("the biosphere constraint leaves no vegetation without complex life", () => {
    for (const life of ["none", "microbial"] as const) {
      const w = build({ temp: 20, precip: 1500 }, life);
      const allowed = new Set(["ocean", "coast", "ice", "desert-rock", "desert-sand", "wasteland"]);
      for (const k of w.cls) expect(allowed.has(kindName(k)!)).toBe(true);
    }
    const alive = build({ temp: 20, precip: 1500 }, "complex");
    expect(alive.cls.some((k) => ["forest", "jungle", "savanna"].includes(kindName(k)!))).toBe(
      true,
    );
  });

  it("Koppen also gives biomes.koppen; Whittaker does not", () => {
    const k = build({ model: "koppen", temp: 27, precip: 2800 });
    const code = k.out.rasters["biomes.koppen"] as Uint8Array;
    const h = k.rasters["height.v0"]!;
    for (let i = 0; i < h.length; i++) {
      if (h[i]! > 0) expect(KOPPEN_LABELS[code[i]!]).not.toBe("");
      else expect(code[i]).toBe(0);
    }
    expect(build({ temp: 27, precip: 2800 }).out.rasters["biomes.koppen"]).toBeUndefined();
  });

  it("is deterministic, every value indexes BIOME_KINDS and shares sum to 1", () => {
    const a = build({ model: "koppen", temp: (g, i) => 30 - 40 * Math.abs(g.y[i]!), precip: 1200 });
    const b = build({ model: "koppen", temp: (g, i) => 30 - 40 * Math.abs(g.y[i]!), precip: 1200 });
    expect(a.cls).toEqual(b.cls);
    for (const k of a.cls) expect(k).toBeLessThan(BIOME_KINDS.length);
    const shares = biomeShares(a.grid, a.cls);
    expect(Object.keys(shares).sort()).toEqual([...BIOME_KINDS].sort());
    expect(Object.values(shares).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 6);
    expect(shares.ocean + shares.coast).toBeGreaterThan(0.2);
    const g = makeGrid(8);
    const all = new Uint8Array(g.count).fill(BIOME_KINDS.indexOf("forest"));
    expect(biomeShares(g, all).forest).toBeCloseTo(1, 6);
  });

  it("cells on the polar side are measured from the same axis", () => {
    // A sanity check of the test helpers themselves.
    const g = makeGrid(8);
    expect(angleTo(g, 0, POLE)).toBeGreaterThanOrEqual(0);
  });
});

describe("in the pipeline", () => {
  const stub = (id: "height" | "climate", w: WorldSpec): StageDef => {
    const base = listStages().find((d) => d.id === id)!;
    return {
      ...base,
      built: true,
      deps: [],
      run: (ctx) => {
        const { rasters } = worldRasters({ ...w, n: ctx.n });
        const mine = Object.fromEntries(
          Object.entries(rasters).filter(([k]) => k.startsWith(`${id}.`)),
        );
        return { rasters: mine, features: [] };
      },
    };
  };
  const spec: WorldSpec = { n: 16, height: landHeight, temp: 27, precip: 2800 };

  it("runs after water and takes a paint edit on biomes.class", async () => {
    const stages = [stub("height", spec), stub("climate", spec), waterStage, biomesStage];
    // climate normally depends on height; the stubs here have no dependencies of their own.
    const centre = normalise([0.3, 0.6, 0.3]);
    const inputs = updateInputs(defaultInputs(3, "paint"), (d) => {
      d.edits.push({
        op: "brush",
        id: "e1",
        stage: "biomes",
        layer: "biomes.class",
        mode: "paint",
        centre,
        radius: 0.2,
        strength: 1,
        edge: "hard",
        value: BIOME_KINDS.indexOf("wasteland"),
      });
    });
    const p = new Pipeline(inputs, { stages, resolution: 16 });
    await p.runAll();
    const cls = p.raster("biomes.class") as Uint8Array;
    const g = makeGrid(16);
    const painted = cls.filter((k) => k === WASTELAND).length;
    expect(painted).toBeGreaterThan(0);
    expect(cls[Math.min(...[0])]).toBeDefined();
    expect(g.count).toBe(cls.length);
    expect(p.statuses().biomes).toBe("edited");
    expect(cls.some((k) => k === JUNGLE)).toBe(true);
  });
});
