import { describe, expect, it } from "vitest";
import { makeGrid } from "../core/grid.ts";
import { Pipeline } from "../core/pipeline.ts";
import { distance } from "../core/grid.ts";
import { type Vec3, defaultInputs, updateInputs } from "../core/index.ts";
import { type Feature } from "../core/worldState.ts";
import { registerWizardStages } from "./index.ts";
import { SAND } from "./biomes.ts";
import {
  LANDMARK_KINDS,
  type Terrain,
  findLandmarks,
  landmarkCount,
  pickSpaced,
} from "./landmarks.ts";

registerWizardStages();

async function world(seed: number, edit?: (d: ReturnType<typeof defaultInputs>) => void, n = 32) {
  const inputs = updateInputs(defaultInputs(seed, "t"), (d) => edit?.(d));
  const p = new Pipeline(inputs, { resolution: n });
  await p.runAll();
  return p;
}
const landmarksOf = (p: Pipeline): Feature[] => p.outputs("landmarks")?.features ?? [];
const byKind = (fs: Feature[]) => {
  const m: Record<string, number> = {};
  for (const f of fs) m[f.kind] = (m[f.kind] ?? 0) + 1;
  return m;
};

describe("landmarks stage", () => {
  it("finds landmarks of several kinds, all points, all known kinds", async () => {
    const fs = landmarksOf(await world(11));
    expect(fs.length).toBeGreaterThan(5);
    for (const f of fs) {
      expect(f.geom).toBe("point");
      expect(f.stage).toBe("landmarks");
      expect(LANDMARK_KINDS[f.kind], f.kind).toBeDefined();
    }
    expect(new Set(fs.map((f) => f.id)).size).toBe(fs.length);
    expect(Object.keys(byKind(fs)).length).toBeGreaterThanOrEqual(4);
  });

  it("is deterministic from the seed", async () => {
    const a = landmarksOf(await world(5));
    const b = landmarksOf(await world(5));
    expect(b).toEqual(a);
    const c = landmarksOf(await world(6));
    expect(c.map((f) => f.id)).not.toEqual(a.map((f) => f.id));
  });

  it("keeps each kind within its count and well apart", async () => {
    const p = await world(11);
    const fs = landmarksOf(p);
    const g = makeGrid(32);
    for (const [kind, counts] of Object.entries(LANDMARK_KINDS)) {
      void counts;
      const same = fs.filter((f) => f.kind === kind);
      expect(same.length).toBeLessThanOrEqual(landmarkCount(kind, "normal"));
      for (let i = 0; i < same.length; i++) {
        for (let j = i + 1; j < same.length; j++) {
          const a = (same[i] as { position: Vec3 }).position;
          const b = (same[j] as { position: Vec3 }).position;
          const ang = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
          expect(ang, `${kind} ${i} ${j}`).toBeGreaterThan(0.05);
        }
      }
    }
    expect(g.count).toBeGreaterThan(0);
  });

  it("the amount setting changes how many", async () => {
    const few = landmarksOf(
      await world(11, (d) => {
        d.stages.landmarks.amount = "few";
      }),
    );
    const many = landmarksOf(
      await world(11, (d) => {
        d.stages.landmarks.amount = "many";
      }),
    );
    expect(many.length).toBeGreaterThan(few.length);
  });

  it("keeps ids across a re-run with a changed downstream-of-height setting", async () => {
    const p = await world(11);
    const before = landmarksOf(p);
    const ids = new Set(before.map((f) => f.id));
    p.setInputs(
      updateInputs(p.inputs, (d) => {
        d.stages.water.riverThresholdPct = 0.12;
      }),
    );
    await p.runFrom("water");
    const after = landmarksOf(p);
    const kept = after.filter((f) => ids.has(f.id));
    // The mountains, islands and biomes did not move: those keep their ids.
    expect(kept.length).toBeGreaterThanOrEqual(Math.floor(before.length * 0.5));
    const rangesBefore = before.filter((f) => f.kind === "range").map((f) => f.id);
    expect(after.filter((f) => f.kind === "range").map((f) => f.id)).toEqual(rangesBefore);
  });

  it("names the same places at the coarse and the full resolution (ids carry over)", async () => {
    const p = await world(11);
    const coarse = landmarksOf(p);
    await p.runAll({ n: 64 });
    const fine = p.outputs("landmarks", 64)?.features ?? [];
    const kept = fine.filter((f) => coarse.some((c) => c.id === f.id));
    expect(kept.length).toBeGreaterThanOrEqual(Math.floor(coarse.length * 0.6));
  });

  it("has no ranges on a flat world and still runs", () => {
    const g = makeGrid(16);
    const fs = findLandmarks(
      {
        grid: g,
        height: new Float32Array(g.count).fill(100),
        sea: 0,
        radiusKm: 6371,
        biome: null,
        river: null,
        flow: null,
        to: null,
        rivers: [],
      },
      1,
      "normal",
    );
    expect(fs.filter((f) => f.kind === "range")).toHaveLength(0);
  });

  it("pickSpaced respects the spacing", () => {
    const g = makeGrid(16);
    const cands = Array.from({ length: g.count }, (_, i) => ({ cell: i, score: i, props: {} }));
    const picks = pickSpaced(g, cands, 20, 0.5);
    for (let i = 0; i < picks.length; i++)
      for (let j = i + 1; j < picks.length; j++)
        expect(distance(g, picks[i]!.cell, picks[j]!.cell)).toBeGreaterThanOrEqual(0.5);
  });
});

describe("landmarks stage: the full list", () => {
  const many = (d: ReturnType<typeof defaultInputs>) => void (d.stages.landmarks.amount = "many");

  it("derives glaciers, canyons, badlands, floodplains and oases, each with facts for its entry", async () => {
    const p = await world(48213, many, 48);
    const fs = landmarksOf(p);
    const kinds = byKind(fs);
    for (const k of ["glacier", "canyon", "badlands", "floodplain", "oasis"]) {
      expect(kinds[k], k).toBeGreaterThan(0);
      expect(LANDMARK_KINDS[k], k).toBeDefined();
    }
    const of = (k: string) => fs.filter((f) => f.kind === k);
    for (const f of of("glacier")) {
      expect(f.props["thicknessM"]).toBeGreaterThan(0);
      // A glacier is ice in a valley: far below one cell, so it is given no area.
      expect(f.props["areaKm2"]).toBeUndefined();
    }
    for (const f of of("canyon")) expect(f.props["depthM"]).toBeGreaterThanOrEqual(120);
    for (const f of of("badlands")) expect(f.props["areaKm2"]).toBeGreaterThan(0);
    for (const f of of("floodplain")) expect(f.props["areaKm2"]).toBeGreaterThan(0);
    // An oasis is a spring or a small lake in the sand: it says what feeds it and has no area.
    for (const f of of("oasis")) {
      expect(["lake", "spring"]).toContain(f.props["source"]);
      expect(f.props["areaKm2"]).toBeUndefined();
    }
  }, 60_000);

  it("puts glaciers on ice that is on mountains, and canyons on rivers that eroded", async () => {
    const p = await world(48213, many, 48);
    const g = makeGrid(48);
    const ice = p.raster("climate.ice.thickness", 48)!;
    const removed = p.raster("erosion.removed", 48)!;
    const river = p.raster("water.river", 48)!;
    const at = (pos: Vec3): number => {
      let best = 0;
      let cell = 0;
      for (let i = 0; i < g.count; i++) {
        const d = g.x[i]! * pos[0] + g.y[i]! * pos[1] + g.z[i]! * pos[2];
        if (d > best) {
          best = d;
          cell = i;
        }
      }
      return cell;
    };
    for (const f of landmarksOf(p)) {
      if (f.geom !== "point") continue;
      if (f.kind === "glacier") expect(ice[at(f.position)]).toBeGreaterThan(0);
      if (f.kind === "canyon") {
        expect(river[at(f.position)]).toBeGreaterThanOrEqual(2);
        expect(removed[at(f.position)]).toBeGreaterThanOrEqual(120);
      }
    }
  }, 60_000);

  it("makes no canyons without the erosion stage, and no wonders outside myth mode", async () => {
    registerWizardStages();
    const p = new Pipeline(updateInputs(defaultInputs(48213, "t"), many), { resolution: 32 });
    for (const id of ["crust", "height", "climate", "water", "biomes", "landmarks"] as const) {
      await p.run(id);
    }
    const kinds = byKind(landmarksOf(p));
    expect(kinds["canyon"] ?? 0).toBe(0);
    expect(kinds["badlands"] ?? 0).toBe(0);
    expect(kinds["wonder"] ?? 0).toBe(0);
    expect(kinds["glacier"]).toBeGreaterThan(0);
  }, 60_000);

  it("adds natural wonders in myth mode: the superlatives, drawn from what was found", async () => {
    const p = await world(48213, (d) => {
      many(d);
      d.mythMode = true;
    });
    const fs = landmarksOf(p);
    const wonders = fs.filter((f) => f.kind === "wonder");
    expect(wonders.length).toBeGreaterThanOrEqual(1);
    for (const w of wonders) expect(typeof w.props["what"]).toBe("string");
    expect(wonders.some((w) => /highest summit/.test(String(w.props["what"])))).toBe(true);
    expect(wonders.length).toBeLessThanOrEqual(landmarkCount("wonder", "many"));
  }, 60_000);

  it("keeps the new landmarks' ids when the stage runs again", async () => {
    const p = await world(48213, many, 48);
    const first = landmarksOf(p).map((f) => f.id);
    await p.run("landmarks", { n: 48, force: true });
    expect(landmarksOf(p).map((f) => f.id)).toEqual(first);
  }, 60_000);

  it("reads the eroded heights once erosion has run, so its canyons come with it", async () => {
    registerWizardStages();
    const p = new Pipeline(updateInputs(defaultInputs(48213, "t"), many), { resolution: 48 });
    for (const id of ["crust", "height", "climate", "water", "biomes", "landmarks"] as const) {
      await p.run(id, { n: 48 });
    }
    expect(p.status("landmarks")).toBe("generated");
    await p.run("erosion", { n: 48 });
    expect(p.status("landmarks")).toBe("stale");
    await p.runFrom("erosion", { n: 48 });
    expect(p.status("landmarks")).toBe("generated");
    expect(byKind(landmarksOf(p))["canyon"]).toBeGreaterThan(0);
  }, 60_000);
});

describe("landmarks: naming by what a place is", () => {
  // All land (300 m) under a polar ice cap; one cell of ice high in the mountains; a lake of one
  // cell in a desert, and a lake of many cells in the same desert.
  const g = makeGrid(24);
  const height = new Float32Array(g.count).fill(300);
  const ice = new Float32Array(g.count);
  const lake = new Uint8Array(g.count);
  const biome = new Uint8Array(g.count).fill(SAND);
  const near = (lat: number, lon: number): number => {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < g.count; i++) {
      const d = (g.lat[i]! - lat) ** 2 + (g.lon[i]! - lon) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };
  for (let i = 0; i < g.count; i++) if (g.lat[i]! > 1.25) ice[i] = 800;
  const alpine = near(0.2, 0.5);
  height[alpine] = 2500;
  ice[alpine] = 500;
  const small = near(-0.3, 2.0);
  lake[small] = 1;
  const bigLake = new Set<number>();
  for (let i = 0; i < g.count; i++) {
    if (Math.abs(g.lat[i]!) < 0.2 && Math.abs(g.lon[i]! + 2) < 0.5) {
      lake[i] = 1;
      bigLake.add(i);
    }
  }
  const t: Terrain = {
    grid: g,
    height,
    sea: 0,
    radiusKm: 6371,
    biome,
    river: null,
    flow: null,
    to: null,
    rivers: [],
    ice,
    lake,
    precip: new Float32Array(g.count).fill(100),
  };
  const found = findLandmarks(t, 3, "many");
  const of = (k: string) => found.filter((f) => f.kind === k);

  it("calls ice over 50,000 km² an ice cap and the rest on mountains a glacier", () => {
    expect(of("ice-cap")).toHaveLength(1);
    expect(of("ice-cap")[0]!.props["areaKm2"]).toBeGreaterThan(50_000);
    const glaciers = of("glacier");
    expect(glaciers).toHaveLength(1);
    // A glacier is ice in a valley: it is given no area, only how thick the ice is.
    expect(glaciers[0]!.props["areaKm2"]).toBeUndefined();
    expect(glaciers[0]!.props["thicknessM"]).toBe(500);
  });
  it("names an oasis only for a small lake or a spring in a desert, with no area", () => {
    const oases = of("oasis");
    expect(oases.length).toBeGreaterThan(0);
    for (const o of oases) {
      expect(o.props["source"]).toBe("lake");
      expect(o.props["areaKm2"]).toBeUndefined();
      expect(bigLake.size).toBeGreaterThan(3);
    }
    // The big lake is not an oasis: no oasis sits in it.
    for (const o of oases) {
      if (o.geom !== "point") continue;
      let c = 0;
      let best = -2;
      for (let i = 0; i < g.count; i++) {
        const d = g.x[i]! * o.position[0] + g.y[i]! * o.position[1] + g.z[i]! * o.position[2];
        if (d > best) {
          best = d;
          c = i;
        }
      }
      expect(bigLake.has(c)).toBe(false);
    }
  });
});
