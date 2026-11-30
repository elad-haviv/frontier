import { describe, expect, it } from "vitest";
import { makeGrid } from "../core/grid.ts";
import { Pipeline } from "../core/pipeline.ts";
import { distance } from "../core/grid.ts";
import { type Vec3, defaultInputs, updateInputs } from "../core/index.ts";
import { type Feature } from "../core/worldState.ts";
import { registerWizardStages } from "./index.ts";
import { LANDMARK_KINDS, findLandmarks, landmarkCount, pickSpaced } from "./landmarks.ts";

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
