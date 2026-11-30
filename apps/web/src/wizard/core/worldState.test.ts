import { describe, expect, it } from "vitest";
import {
  STAGE_IDS,
  appendEvent,
  defaultInputs,
  layerId,
  maxMountainM,
  monthLayerId,
  parseInputs,
  serialiseInputs,
  stageOfLayer,
  updateInputs,
} from "./worldState.ts";
import { stableHash } from "./util.ts";

describe("the surface settings", () => {
  it("has defaults for erosion, resources and the ice age, and old saved worlds without them still open", () => {
    const a = defaultInputs(1);
    expect(a.stages.erosion).toEqual({ strength: 1, years: 1, deposition: 1, slopes: 1 });
    expect(a.stages.resources.abundance).toBe("normal");
    expect(a.stages.climate.iceAge).toBe(0);
    const old = parseInputs({ seed: 3, stages: { climate: { tempOffsetC: 2 }, water: {} } });
    expect(old.stages.erosion.strength).toBe(1);
    expect(old.stages.resources.abundance).toBe("normal");
    expect(old.stages.climate.iceAge).toBe(0);
    expect(old.stages.climate.tempOffsetC).toBe(2);
  });

  it("keeps a bad value from failing the load", () => {
    const w = parseInputs({
      seed: 3,
      stages: {
        erosion: { strength: "x", years: 99 },
        resources: { abundance: "lots" },
        climate: { iceAge: 5 },
      },
    });
    expect(w.stages.erosion.strength).toBe(1);
    expect(w.stages.erosion.years).toBe(1);
    expect(w.stages.resources.abundance).toBe("normal");
    expect(w.stages.climate.iceAge).toBe(0);
    const ok = parseInputs({
      seed: 3,
      stages: {
        erosion: { strength: 2.5 },
        resources: { abundance: "rich" },
        climate: { iceAge: 0.5 },
      },
    });
    expect(ok.stages.erosion.strength).toBe(2.5);
    expect(ok.stages.resources.abundance).toBe("rich");
    expect(ok.stages.climate.iceAge).toBe(0.5);
  });
});

describe("WorldInputs", () => {
  it("has sensible defaults and round-trips through JSON", () => {
    const a = defaultInputs(48213, "Or-7 b");
    expect(a.seed).toBe(48213);
    expect(a.planet.gravityG).toBe(1);
    expect(a.stages.crust.source).toBe("preset");
    expect(a.edits).toEqual([]);
    const b = parseInputs(serialiseInputs(a));
    expect(b).toEqual(a);
    expect(stableHash(b)).toBe(stableHash(a));
  });

  it("is tolerant: missing and wrong fields fall back to defaults", () => {
    const loaded = parseInputs({
      seed: 5,
      planet: { gravityG: "heavy", axialTiltDeg: 40 },
      stages: { crust: { landFraction: 0.5, source: "nonsense" }, height: 7 },
      edits: [{ op: "bogus" }],
      events: "not a list",
    });
    expect(loaded.seed).toBe(5);
    expect(loaded.planet.gravityG).toBe(1);
    expect(loaded.planet.axialTiltDeg).toBe(40);
    expect(loaded.stages.crust.landFraction).toBe(0.5);
    expect(loaded.stages.crust.source).toBe("preset");
    expect(loaded.stages.height.mountainScale).toBe(1);
    expect(loaded.edits).toEqual([]);
    expect(loaded.events).toEqual([]);
    expect(parseInputs("{ not json").seed).toBe(1);
    expect(parseInputs(null).name).toBe("Untitled world");
  });

  it("keeps valid edits and drops only the bad ones", () => {
    const good = {
      op: "brush",
      id: "e1",
      stage: "height",
      layer: "height.v0",
      mode: "raise",
      centre: [1, 0, 0],
      radius: 0.2,
    };
    const loaded = parseInputs({ edits: [good, { op: "brush" }] });
    expect(loaded.edits).toHaveLength(1);
    expect(loaded.edits[0]).toMatchObject({ strength: 1, edge: "soft" });
  });

  it("updateInputs and appendEvent never touch the original", () => {
    const a = defaultInputs(1);
    const b = updateInputs(a, (d) => {
      d.planet.seaLevelM = 120;
    });
    expect(a.planet.seaLevelM).toBe(0);
    expect(b.planet.seaLevelM).toBe(120);
    const c = appendEvent(a, {
      id: "ev1",
      kind: "meteor-impact",
      time: -4e6,
      position: [0, 1, 0],
      payload: { km: 12 },
    });
    expect(a.events).toHaveLength(0);
    expect(c.events).toHaveLength(1);
  });

  it("names layers consistently", () => {
    expect(layerId("height", "v0")).toBe("height.v0");
    expect(monthLayerId("climate", "temp", 3)).toBe("climate.temp.03");
    expect(stageOfLayer("climate.temp.03")).toBe("climate");
    expect(stageOfLayer("bogus.x")).toBeUndefined();
    expect(STAGE_IDS).toHaveLength(11);
  });

  it("limits mountains by gravity unless in myth mode", () => {
    const p = defaultInputs(1).planet;
    expect(maxMountainM(p, false)).toBe(9000);
    expect(maxMountainM({ ...p, gravityG: 2 }, false)).toBe(4500);
    expect(maxMountainM({ ...p, gravityG: 2 }, true)).toBeGreaterThan(9000);
  });
});
