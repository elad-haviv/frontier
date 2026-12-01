import { it } from "vitest";
import { makeGrid, type Grid } from "../core/grid.ts";
import { Pipeline } from "../core/pipeline.ts";
import { defaultInputs, updateInputs, type PointFeature } from "../core/worldState.ts";
import { registerWizardStages } from "./index.ts";
registerWizardStages();
const SEEDS = (process.env["SEEDS"] ?? "3,11,48213,77,1234,5,9,42").split(",").map(Number);
it("measure", async () => {
  const rows: string[] = [];
  let tot = 0;
  for (const seed of SEEDS) {
    const p = new Pipeline(
      updateInputs(defaultInputs(seed, "t"), () => undefined),
      { resolution: 96 },
    );
    const t0 = performance.now();
    await p.runAll();
    const ms = performance.now() - t0;
    const g: Grid = makeGrid(96);
    const pop = p.raster("civilisations.population") as Float32Array;
    const state = p.raster("civilisations.state") as Uint8Array;
    let peopled = 0,
      held = 0;
    for (let i = 0; i < g.count; i++) {
      if (pop[i]! < 2) continue;
      peopled += g.area[i]!;
      if (state[i]! > 0) held += g.area[i]!;
    }
    const feats = p.outputs("civilisations")!.features;
    const sites = feats.filter((f) => f.kind === "settlement") as PointFeature[];
    const living = sites.filter((f) => f.props["ruin"] !== true);
    const c = (s: string) => living.filter((f) => f.props["size"] === s).length;
    const ruins = sites.length - living.length;
    const nst = feats.filter((f) => f.kind === "state").length;
    tot += ms;
    rows.push(
      `seed ${seed}: share ${Math.round((held / peopled) * 100)}% states ${nst} living ${living.length} hamlet ${c("hamlet")} town ${c("town")} city ${c("city")} cap ${c("capital")} ruins ${ruins} ms(all stages) ${Math.round(ms)}`,
    );
  }
  console.info("MEASURE\n" + rows.join("\n"));
}, 900000);
