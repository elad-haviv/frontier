import { describe, expect, it } from "vitest";
import { NOISE_PRESETS, defaultInputs } from "../../../wizard/index.ts";
import { createEngine } from "../../../wizard/engine/index.ts";
import { THUMB_N, THUMB_PX, seedsFor, thumbPixels, withSeedAndPreset } from "./quickStart.ts";

describe("seedsFor", () => {
  it("gives eight distinct seeds, the same ones every time, and different ones per preset and page", () => {
    const a = seedsFor("continents", 0);
    expect(a).toHaveLength(8);
    expect(new Set(a).size).toBe(8);
    expect(seedsFor("continents", 0)).toEqual(a);
    expect(seedsFor("continents", 1)).not.toEqual(a);
    expect(seedsFor(NOISE_PRESETS[1]!.id, 0)).not.toEqual(a);
    for (const s of a) expect(s).toBeGreaterThan(0);
  });
});

describe("withSeedAndPreset", () => {
  it("sets seed and preset, drops hand work and imports, keeps the planet", () => {
    const base = defaultInputs(5);
    base.planet.seaLevelM = 120;
    base.edits.push({
      op: "brush",
      id: "s.0",
      stage: "crust",
      layer: "crust.mask",
      mode: "land",
      centre: [0, 0, 1],
      radius: 0.1,
      strength: 1,
      edge: "soft",
    });
    base.stages.crust.import = {
      kind: "landmask",
      assetId: "x.png",
      hash: "",
      name: "",
      latMinDeg: -90,
      latMaxDeg: 90,
      lonMinDeg: -180,
      lonMaxDeg: 180,
      minM: -8000,
      maxM: 8000,
      threshold: 0.5,
    };
    const preset = NOISE_PRESETS[2]!;
    const next = withSeedAndPreset(base, 777, preset.id);
    expect(next.seed).toBe(777);
    expect(next.stages.crust.presetId).toBe(preset.id);
    expect(next.stages.crust.landFraction).toBe(preset.landFraction);
    expect(next.stages.crust.import).toBeNull();
    expect(next.edits).toEqual([]);
    expect(next.planet.seaLevelM).toBe(120);
    expect(base.seed).toBe(5);
  });
});

describe("a thumbnail", () => {
  it("is built by the real stages at a tiny grid and shows both land and sea", async () => {
    const engine = createEngine({ mode: "inline" });
    try {
      const inputs = withSeedAndPreset(
        defaultInputs(1),
        seedsFor("continents", 0)[0]!,
        "continents",
      );
      await engine.setInputs(inputs);
      await engine.run({ scope: "all", n: THUMB_N });
      const frame = await engine.frame(THUMB_N);
      expect(frame.n).toBe(THUMB_N);
      expect(frame.rasters["height.v0"]).toBeDefined();
      const px = thumbPixels(frame, 0);
      expect(px.length).toBe(THUMB_PX * THUMB_PX * 4);
      // The globe's middle is opaque, its corner is empty space.
      const mid = (THUMB_PX / 2) * THUMB_PX + THUMB_PX / 2;
      expect(px[mid * 4 + 3]).toBe(255);
      expect(px[3]).toBe(0);
      const blue = new Set<boolean>();
      for (let i = 0; i < THUMB_PX * THUMB_PX; i++) {
        if (px[i * 4 + 3] === 255) blue.add(px[i * 4 + 2]! > px[i * 4]!);
      }
      expect(blue.size).toBe(2);
    } finally {
      engine.dispose();
    }
  });
});
