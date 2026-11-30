import { it } from "vitest";
import { Pipeline } from "./core/pipeline.ts";
import { defaultInputs, updateInputs } from "./core/worldState.ts";
import { registerWizardStages } from "./stages/index.ts";
registerWizardStages();
it("probe", async () => {
  for (const seed of [3, 48213, 7]) {
    const p = new Pipeline(updateInputs(defaultInputs(seed, "t"), (d) => { d.stages.civilisations.settlements = 12; d.stages.civilisations.aggressiveness = 1; d.stages.civilisations.years = 4000; }), { resolution: 32 });
    await p.runAll();
    const s = p.outputs("civilisations")!.features.filter((f) => f.kind === "settlement");
    console.log("PROBE", seed, s.length, s.filter((f) => f.props.ruin).length);
  }
}, 120000);
