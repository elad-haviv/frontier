import { describe, expect, it } from "vitest";
import {
  type ImportRef,
  type ImportedImage,
  Pipeline,
  type StageDef,
  areaMean,
  areaQuantile,
  cellAt,
  cellAtLatLon,
  defaultInputs,
  importRefSchema,
  latLonToVec,
  listStages,
  makeGrid,
  maxMountainM,
  presetById,
  updateInputs,
  type WorldInputs,
} from "../core/index.ts";
import { crustStage } from "./crust.ts";
import { heightStage, hypsometry, landMask } from "./height.ts";

const swap = (d: StageDef) => (d.id === "crust" ? crustStage : d.id === "height" ? heightStage : d);

function pipeline(inputs: WorldInputs, n = 32, images: Record<string, ImportedImage> = {}) {
  return new Pipeline(inputs, {
    stages: listStages().map(swap),
    resolution: n,
    resolveImport: (ref: ImportRef) => images[ref.assetId],
  });
}

async function build(inputs: WorldInputs, n = 32, images: Record<string, ImportedImage> = {}) {
  const p = pipeline(inputs, n, images);
  await p.run("height");
  return { p, h: p.raster("height.v0") as Float32Array, g: makeGrid(n) };
}

const world = (seed: number, preset = "continents", edit?: (d: WorldInputs) => void) =>
  updateInputs(defaultInputs(seed), (d) => {
    d.stages.crust.presetId = preset;
    d.stages.crust.landFraction = presetById(preset).landFraction;
    edit?.(d);
  });

/** The median elevation of ocean cells (negative), area weighted. */
function oceanMedian(g: ReturnType<typeof makeGrid>, h: Float32Array): number {
  const depth = new Float32Array(g.count);
  let oceanShare = 0;
  for (let i = 0; i < g.count; i++) {
    depth[i] = h[i]! <= 0 ? -h[i]! : -1e9;
    if (h[i]! <= 0) oceanShare += g.area[i]! / (4 * Math.PI);
  }
  return -areaQuantile(g, depth, oceanShare / 2);
}

function p90Land(g: ReturnType<typeof makeGrid>, h: Float32Array): number {
  const land = new Float32Array(g.count);
  let share = 0;
  for (let i = 0; i < g.count; i++) {
    land[i] = h[i]! > 0 ? h[i]! : -1e9;
    if (h[i]! > 0) share += g.area[i]! / (4 * Math.PI);
  }
  return areaQuantile(g, land, share * 0.1);
}

const SEEDS = [1, 7, 42, 2024];
const PRESETS = ["continents", "pangaea", "two-worlds"];

describe("height stage: determinism and shape", () => {
  it("is deterministic per seed, and seeds differ", async () => {
    const a = await build(world(5));
    const b = await build(world(5));
    const c = await build(world(6));
    expect(Array.from(a.h)).toEqual(Array.from(b.h));
    expect(Array.from(a.h)).not.toEqual(Array.from(c.h));
    expect(a.p.features().map((f) => f.id)).toEqual(b.p.features().map((f) => f.id));
  });

  it("puts the coast on the crust edge when the sea is at the datum", async () => {
    const { p, h } = await build(world(3));
    const mask = p.raster("crust.mask") as Uint8Array;
    let crustSea = 0;
    let oceanLand = 0;
    let oceanCells = 0;
    for (let i = 0; i < h.length; i++) {
      if (mask[i] && h[i]! <= 0) crustSea++;
      if (!mask[i]) {
        oceanCells++;
        if (h[i]! > 0) oceanLand++;
      }
    }
    expect(crustSea).toBe(0);
    // Only a few sparse islands rise over oceanic crust.
    expect(oceanLand / oceanCells).toBeLessThan(0.03);
  });

  it("does not read the sea level, so moving it never makes the heights stale", async () => {
    const inputs = world(3);
    const p = pipeline(inputs);
    await p.run("height");
    p.setInputs(
      updateInputs(inputs, (d) => {
        d.planet.seaLevelM = 300;
      }),
    );
    expect(p.statuses().height).toBe("generated");
    expect(p.statuses().crust).toBe("generated");
  });
});

describe("height stage: hypsometry targets at defaults (N=32)", () => {
  for (const preset of PRESETS) {
    for (const seed of SEEDS) {
      it(`${preset} seed ${seed}`, async () => {
        const inputs = world(seed, preset);
        const { h, g } = await build(inputs);
        const want = presetById(preset).landFraction;
        const y = hypsometry(g, h, 0);
        const cap = maxMountainM(inputs.planet, false);
        expect(Math.abs(y.landShare - want)).toBeLessThan(0.06);
        expect(y.medianLandM).toBeGreaterThan(200);
        expect(y.medianLandM).toBeLessThan(700);
        expect(p90Land(g, h)).toBeLessThan(2500);
        expect(y.peakM).toBeGreaterThan(3000);
        expect(y.peakM).toBeLessThanOrEqual(cap);
        expect(y.medianCoastM).toBeLessThan(250);
        expect(oceanMedian(g, h)).toBeLessThan(-2500);
      });
    }
  }

  it("holds at full resolution (N=96) and agrees with the preview on land share", async () => {
    for (const [seed, preset] of [
      [1, "continents"],
      [42, "pangaea"],
    ] as const) {
      const inputs = world(seed, preset);
      const lo = await build(inputs, 32);
      const hi = await build(inputs, 96);
      const yl = hypsometry(lo.g, lo.h, 0);
      const yh = hypsometry(hi.g, hi.h, 0);
      expect(Math.abs(yl.landShare - yh.landShare)).toBeLessThan(0.05);
      expect(Math.abs(yh.landShare - presetById(preset).landFraction)).toBeLessThan(0.06);
      expect(yh.medianLandM).toBeGreaterThan(200);
      expect(yh.medianLandM).toBeLessThan(700);
      expect(p90Land(hi.g, hi.h)).toBeLessThan(2500);
      expect(yh.peakM).toBeGreaterThan(3000);
      expect(yh.medianCoastM).toBeLessThan(250);
      expect(oceanMedian(hi.g, hi.h)).toBeLessThan(-2500);
    }
  }, 30000);

  it("an archipelago is mostly shore: low and shallow-rimmed, but the ocean is still deep", async () => {
    const { h, g } = await build(world(7, "archipelago"));
    const y = hypsometry(g, h, 0);
    expect(Math.abs(y.landShare - 0.15)).toBeLessThan(0.06);
    expect(y.peakM).toBeGreaterThan(3000);
    expect(oceanMedian(g, h)).toBeLessThan(-2500);
  });
});

describe("height stage: sea level", () => {
  it("floods more of the world as the sea rises, monotonically", async () => {
    const { h, g } = await build(world(7));
    const levels = [-300, -100, 0, 100, 300, 1000, 3000];
    const shares = levels.map((l) => hypsometry(g, h, l).landShare);
    for (let i = 1; i < shares.length; i++) expect(shares[i]!).toBeLessThanOrEqual(shares[i - 1]!);
    expect(shares[0]! - shares[2]!).toBeGreaterThan(0.01); // a lower sea exposes shelf
    expect(shares[2]! - shares[4]!).toBeGreaterThan(0.01); // a higher one drowns lowland
    expect(shares[6]!).toBeLessThan(shares[2]! * 0.5);
  });

  it("raising the sea cuts off basins that are not connected to the ocean (inland seas)", async () => {
    const { h, g } = await build(world(7));
    /** Cells that are water at this sea level but that the open ocean cannot reach through water. */
    const enclosed = (sea: number) => {
      const water = (i: number) => h[i]! <= sea;
      const seen = new Uint8Array(g.count);
      const stack: number[] = [];
      for (let i = 0; i < g.count; i++) {
        if (h[i]! < -3000) {
          seen[i] = 1;
          stack.push(i);
        }
      }
      while (stack.length) {
        const c = stack.pop()!;
        for (let k = 0; k < 4; k++) {
          const j = g.nbr4[c * 4 + k]!;
          if (water(j) && !seen[j]) {
            seen[j] = 1;
            stack.push(j);
          }
        }
      }
      let n = 0;
      for (let i = 0; i < g.count; i++) if (water(i) && !seen[i] && h[i]! > 0) n++;
      return n;
    };
    // Counting only cells that were dry at the datum: lakes and seas the higher sea has made.
    expect(enclosed(0)).toBe(0);
    expect(enclosed(300)).toBeGreaterThan(0); // about 18 cells here
  });

  it("a lower sea exposes shelf: everything dry at 0 stays dry, and more is added", async () => {
    const { h, g } = await build(world(7));
    const dry = (sea: number) => landMask(h, sea).reduce((a, v) => a + v, 0);
    // Every land cell at 0 is still land at -200, and shelf cells are added.
    expect(dry(-200)).toBeGreaterThan(dry(0));
    const at0 = landMask(h, 0);
    const atLow = landMask(h, -200);
    for (let i = 0; i < g.count; i++) if (at0[i]) expect(atLow[i]).toBe(1);
  });
});

describe("height stage: gravity and myth mode", () => {
  const peak = async (edit: (d: WorldInputs) => void) => {
    const { h, g } = await build(world(42, "highlands", edit));
    return hypsometry(g, h, 0).peakM;
  };

  it("stronger gravity lowers the cap, weaker gravity raises it", async () => {
    const normal = await peak(() => {});
    const heavy = await peak((d) => {
      d.planet.gravityG = 2;
    });
    const light = await peak((d) => {
      d.planet.gravityG = 0.5;
    });
    expect(heavy).toBeLessThanOrEqual(4500);
    expect(heavy).toBeLessThan(normal);
    expect(light).toBeGreaterThan(normal);
    expect(light).toBeLessThanOrEqual(18000);
  });

  it("never exceeds the cap, even when mountains are scaled up", async () => {
    const big = await peak((d) => {
      d.stages.height.mountainScale = 3;
    });
    expect(big).toBeLessThanOrEqual(9000);
    expect(big).toBeGreaterThan(8000);
  });

  it("myth mode lifts the cap", async () => {
    const edit = (d: WorldInputs) => {
      d.stages.height.mountainScale = 3;
    };
    const capped = await peak(edit);
    const myth = await peak((d) => {
      edit(d);
      d.mythMode = true;
    });
    expect(myth).toBeGreaterThan(capped);
    expect(myth).toBeGreaterThan(9000);
    expect(myth).toBeLessThanOrEqual(40000);
  });

  it("mountainScale 0 leaves lowlands and hills only; roughness 0 is smoother", async () => {
    const flat = await build(world(42, "highlands", (d) => (d.stages.height.mountainScale = 0)));
    expect(hypsometry(flat.g, flat.h, 0).peakM).toBeLessThan(2000);
    const smooth = await build(
      world(42, "highlands", (d) => {
        d.stages.height.mountainScale = 0;
        d.stages.height.roughness = 0;
      }),
    );
    const rough = await build(
      world(42, "highlands", (d) => {
        d.stages.height.mountainScale = 0;
        d.stages.height.roughness = 2;
      }),
    );
    const bumpiness = (r: { h: Float32Array; g: ReturnType<typeof makeGrid> }) => {
      let sum = 0;
      for (let i = 0; i < r.g.count; i++) {
        if (r.h[i]! <= 0) continue;
        sum += Math.abs(r.h[i]! - r.h[r.g.nbr4[i * 4]!]!);
      }
      return sum;
    };
    expect(bumpiness(smooth)).toBeLessThan(bumpiness(rough));
  });
});

describe("height stage: import", () => {
  const ref = (over: Partial<ImportRef> = {}) =>
    importRefSchema.parse({ kind: "heightmap", assetId: "dem", minM: -1000, maxM: 3000, ...over });
  const withImport = (r: ImportRef) =>
    world(9, "continents", (d) => {
      d.stages.height.import = r;
    });

  it("maps a covering height map to metres", async () => {
    const pixels = new Float32Array(16 * 8).fill(0.25); // 0.25 of -1000..3000 = 0 m
    const { h } = await build(withImport(ref()), 32, { dem: { width: 16, height: 8, pixels } });
    for (const v of h) expect(v).toBeCloseTo(0, 3);
  });

  it("uses the picture where it covers and the generated heights elsewhere", async () => {
    const generated = await build(world(9));
    // The picture covers the northern hemisphere only, and is all at 2000 m.
    const pixels = new Float32Array(16 * 4).fill(0.75);
    const r = ref({ latMinDeg: 0, latMaxDeg: 90 });
    const { h, g, p } = await build(withImport(r), 32, { dem: { width: 16, height: 4, pixels } });
    let covered = 0;
    let kept = 0;
    for (let i = 0; i < g.count; i++) {
      if (g.lat[i]! > 0.1) {
        expect(h[i]).toBeCloseTo(2000, 2);
        covered++;
      } else if (g.lat[i]! < -0.1) {
        expect(h[i]).toBe(generated.h[i]);
        kept++;
      }
    }
    expect(covered).toBeGreaterThan(100);
    expect(kept).toBeGreaterThan(100);
    expect(p.statuses().height).toBe("generated");
  });

  it("falls back to generated heights when the host has no picture", async () => {
    const generated = await build(world(9));
    const { h } = await build(withImport(ref()), 32, {});
    expect(Array.from(h)).toEqual(Array.from(generated.h));
  });

  it("goes stale when the picture changes", async () => {
    const p = pipeline(withImport(ref({ hash: "a" })));
    await p.run("height");
    p.setInputs(withImport(ref({ hash: "b" })));
    expect(p.statuses().height).toBe("stale");
  });
});

describe("height stage: edits follow the layers", () => {
  it("height brush edits survive regeneration", async () => {
    const g = makeGrid(32);
    const spot = cellAtLatLon(g, -0.3, 1);
    const base = world(12);
    const clean = await build(base);
    const inputs = updateInputs(base, (d) => {
      d.edits.push({
        op: "brush",
        id: "r1",
        stage: "height",
        layer: "height.v0",
        mode: "raise",
        centre: latLonToVec(-0.3, 1),
        radius: 0.2,
        strength: 1,
        edge: "soft",
        amount: 1500,
      });
    });
    const { p, h } = await build(inputs);
    expect(h[spot]! - clean.h[spot]!).toBeGreaterThan(1000);
    expect(p.statuses().height).toBe("edited");
    p.setInputs(
      updateInputs(inputs, (d) => {
        d.stages.height.seedOffset = 2;
      }),
    );
    await p.run("height");
    const again = p.raster("height.v0")!;
    const rolled = await build(
      updateInputs(base, (d) => {
        d.stages.height.seedOffset = 2;
      }),
    );
    expect(again[spot]! - rolled.h[spot]!).toBeGreaterThan(1000);
  });

  it("a crust brush shows through in the heights", async () => {
    const g = makeGrid(32);
    const spot = cellAtLatLon(g, 0.2, 2.8);
    const base = world(12);
    const inputs = updateInputs(base, (d) => {
      d.edits.push({
        op: "brush",
        id: "c1",
        stage: "crust",
        layer: "crust.mask",
        mode: "land",
        centre: latLonToVec(0.2, 2.8),
        radius: 0.4,
        strength: 1,
        edge: "hard",
      });
    });
    const { h } = await build(inputs);
    expect(h[spot]).toBeGreaterThan(0);
    // Land, from the sea's point of view: the whole painted disc is above the datum.
    const mask = landMask(h, 0);
    expect(areaMean(g, Float32Array.from(mask))).toBeGreaterThan(0.29);
  });
});

describe("peak features", () => {
  it("lists the highest peaks with stable ids, heights from the raster, and spacing", async () => {
    const { p, h, g } = await build(world(42, "highlands"));
    const peaks = p.features().filter((f) => f.kind === "peak");
    expect(peaks.length).toBeGreaterThan(2);
    expect(peaks.length).toBeLessThanOrEqual(10);
    const heights = peaks.map((f) => f.props.heightM as number);
    expect([...heights].sort((a, b) => b - a)).toEqual(heights);
    expect(heights[0]).toBe(Math.round(Math.max(...h)));
    for (const f of peaks) {
      expect(f.stage).toBe("height");
      expect(f.geom).toBe("point");
      if (f.geom === "point") {
        const c = cellAt(g, f.position[0], f.position[1], f.position[2]);
        expect(Math.abs(h[c]! - (f.props.heightM as number))).toBeLessThanOrEqual(1);
      }
    }
    expect(new Set(peaks.map((f) => f.id)).size).toBe(peaks.length);
    // Rebuilding keeps the ids.
    await p.run("height", { force: true });
    expect(
      p
        .features()
        .filter((f) => f.kind === "peak")
        .map((f) => f.id),
    ).toEqual(peaks.map((f) => f.id));
  });
});

describe("helpers", () => {
  it("landMask is strictly above the sea level", () => {
    const m = landMask(Float32Array.from([-10, 0, 0.5, 100]), 0);
    expect(Array.from(m)).toEqual([0, 0, 1, 1]);
    expect(Array.from(landMask(Float32Array.from([-10, 0, 0.5, 100]), 50))).toEqual([0, 0, 0, 1]);
  });

  it("hypsometry reports share, median, peak and coast, relative to the sea", () => {
    const g = makeGrid(8);
    const h = new Float32Array(g.count);
    for (let i = 0; i < g.count; i++) h[i] = g.lat[i]! > 0 ? 500 : -3000;
    h[cellAtLatLon(g, 1.2, 0.3)] = 4000;
    const y = hypsometry(g, h, 0);
    expect(y.landShare).toBeCloseTo(0.5, 1);
    expect(y.medianLandM).toBe(500);
    expect(y.peakM).toBe(4000);
    expect(y.medianCoastM).toBe(500);
    const raised = hypsometry(g, h, 200);
    expect(raised.medianLandM).toBe(300);
    expect(raised.peakM).toBe(3800);
    expect(Number.isNaN(hypsometry(g, h, 9000).peakM)).toBe(true);
  });
});
