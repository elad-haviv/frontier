/**
 * The built stages, registered with the pipeline. The stage files only define their `StageDef`;
 * whoever creates a `Pipeline` (the worker, the main-thread fallback, a test) calls
 * `registerWizardStages()` first so the pipeline finds them.
 */
import { registerStage } from "../core/pipeline.ts";
import { biomesStage } from "./biomes.ts";
import { climateStage } from "./climate.ts";
import { crustStage } from "./crust.ts";
import { erosionStage } from "./erosion.ts";
import { civilisationsStage } from "./civilisations.ts";
import { heightStage } from "./height.ts";
import { landmarksStage } from "./landmarks.ts";
import { lifeStage } from "./life.ts";
import { platesStage } from "./plates.ts";
import { resourcesStage } from "./resources.ts";
import { waterStage } from "./water.ts";

export {
  biomesStage,
  civilisationsStage,
  climateStage,
  crustStage,
  erosionStage,
  heightStage,
  landmarksStage,
  lifeStage,
  platesStage,
  resourcesStage,
  waterStage,
};

/** Registers crust, tectonic plates (optional), heights, climate, water, erosion, biomes, resources, landmarks, life and civilisations (settlement sites). Safe to call more than once (registering replaces the earlier entry, and it also puts the stages back after a test reset the registry). */
export function registerWizardStages(): void {
  for (const def of [
    crustStage,
    platesStage,
    heightStage,
    climateStage,
    waterStage,
    erosionStage,
    biomesStage,
    resourcesStage,
    landmarksStage,
    lifeStage,
    civilisationsStage,
  ]) {
    registerStage(def);
  }
}
