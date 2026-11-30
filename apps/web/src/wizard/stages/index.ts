/**
 * The built stages, registered with the pipeline. The stage files only define their `StageDef`;
 * whoever creates a `Pipeline` (the worker, the main-thread fallback, a test) calls
 * `registerWizardStages()` first so the pipeline finds them.
 */
import { registerStage } from "../core/pipeline.ts";
import { biomesStage } from "./biomes.ts";
import { climateStage } from "./climate.ts";
import { crustStage } from "./crust.ts";
import { heightStage } from "./height.ts";
import { waterStage } from "./water.ts";

export { biomesStage, climateStage, crustStage, heightStage, waterStage };

/** Registers crust, heights, climate, water and biomes. Safe to call more than once (registering replaces the earlier entry, and it also puts the stages back after a test reset the registry). */
export function registerWizardStages(): void {
  for (const def of [crustStage, heightStage, climateStage, waterStage, biomesStage]) {
    registerStage(def);
  }
}
