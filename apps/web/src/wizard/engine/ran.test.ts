import { describe, expect, it } from "vitest";
import { crustStage } from "../stages/crust.ts";
import { defaultInputs, updateInputs } from "../core/index.ts";
import { applyPatch, diffPatch, trimPatch } from "./ran.ts";

describe("what a stage last ran with, as a difference", () => {
  const now = defaultInputs(5);
  const old = updateInputs(now, (d) => {
    d.planet.seaLevelM = 120;
    d.seed = 9;
  });

  it("applying the difference to the inputs gives the old ones back", () => {
    const patch = diffPatch(now, old)!;
    expect(patch).toEqual({ seed: 9, planet: { seaLevelM: 120 } });
    expect(applyPatch(now, patch)).toEqual(old);
    // The inputs it was applied to are untouched.
    expect(now.planet.seaLevelM).toBe(0);
  });

  it("is null for equal inputs, and brings back an unset picture", () => {
    expect(diffPatch(now, now)).toBeNull();
    const withImport = updateInputs(now, (d) => {
      d.stages.crust.import = { kind: "landmask", assetId: "a", hash: "", name: "" } as never;
    });
    const patch = diffPatch(withImport, now)!;
    expect(applyPatch(withImport, patch).stages.crust.import ?? null).toBeNull();
  });

  it("is cut down to what the stage reads: the sea level means nothing to the land", () => {
    const patch = diffPatch(now, old)!;
    expect(trimPatch(patch, now, crustStage.inputsOf)).toEqual({ seed: 9 });
    const seaOnly = diffPatch(
      now,
      updateInputs(now, (d) => void (d.planet.seaLevelM = 120)),
    );
    expect(trimPatch(seaOnly, now, crustStage.inputsOf)).toBeNull();
  });
});
