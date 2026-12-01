/** A built surface for the region tests: a real world through the real stages, made once. */
import { Pipeline } from "../core/pipeline.ts";
import { type Feature, type WorldInputs, defaultInputs } from "../core/worldState.ts";
import type { Raster } from "../core/grid.ts";
import { registerWizardStages } from "../stages/index.ts";
import type { SurfaceData } from "../travel/world.ts";

registerWizardStages();

export interface TestSurface {
  inputs: WorldInputs;
  surface: SurfaceData;
}

const cache = new Map<string, Promise<TestSurface>>();

export function builtSurface(seed = 48213, n = 64): Promise<TestSurface> {
  const key = `${seed}:${n}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      const inputs = defaultInputs(seed, "t");
      const pipeline = new Pipeline(inputs, { resolution: n });
      await pipeline.runAll();
      const rasters: Record<string, Raster> = {};
      for (const s of pipeline.stages(n))
        Object.assign(rasters, pipeline.outputs(s.id, n)?.rasters ?? {});
      const features: Feature[] = pipeline.features(n);
      return { inputs, surface: { n, rasters, features } };
    })();
    cache.set(key, p);
  }
  return p;
}
