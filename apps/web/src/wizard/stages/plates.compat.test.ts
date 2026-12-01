/**
 * Worlds saved before the tectonic plates existed: the record has no `stages.plates`. They must
 * load, build every stage, and give exactly the surface they gave before (the digests in the
 * fixture were taken from the code as it was before the plates stage was added). Rasters are
 * compared as rounded values, since a Float32 cost can differ in its last bit.
 */
import { afterEach, describe, expect, it } from "vitest";
import golden from "./__golden/old-worlds.json" with { type: "json" };
import { PREVIEW_N } from "../core/grid.ts";
import { Pipeline, resetStageRegistry } from "../core/pipeline.ts";
import { parseInputs, serialiseInputs } from "../core/worldState.ts";
import { stableHash } from "../core/util.ts";
import { registerWizardStages } from "./index.ts";

afterEach(() => resetStageRegistry());

const fixture = golden as unknown as Record<
  string,
  { record: Record<string, unknown>; digests: Record<string, string> }
>;

describe("a world saved before tectonics", () => {
  for (const seed of Object.keys(fixture)) {
    it(`seed ${seed}: loads without plate settings, builds, and gives the same surface`, async () => {
      const { record, digests } = fixture[seed]!;
      expect((record["stages"] as Record<string, unknown>)["plates"]).toBeUndefined();
      const inputs = parseInputs(record);
      expect(inputs.stages.plates).toBeUndefined();
      // Saving it again adds nothing.
      expect(JSON.parse(serialiseInputs(inputs))["stages"]["plates"]).toBeUndefined();
      registerWizardStages();
      const p = new Pipeline(inputs, { resolution: PREVIEW_N });
      const report = await p.runAll({ n: PREVIEW_N });
      // Tectonics is off: running everything passes it by.
      expect(report.ran.map((r) => r.stage)).not.toContain("plates");
      expect(p.status("plates", PREVIEW_N)).toBe("empty");
      const got: Record<string, string> = {};
      for (const s of p.stages(PREVIEW_N)) {
        const o = p.outputs(s.id, PREVIEW_N);
        if (!o) continue;
        for (const [k, r] of Object.entries(o.rasters)) {
          got[k] = stableHash(
            Array.from(r as ArrayLike<number>, (v) => Math.round(v * 1000) / 1000),
          );
        }
        got[`${s.id}#features`] = stableHash(o.features.map((f) => [f.id, f.kind]));
      }
      expect(Object.keys(got).sort()).toEqual(Object.keys(digests).sort());
      for (const k of Object.keys(digests)) expect(got[k], k).toBe(digests[k]);
    }, 60000);
  }
});
