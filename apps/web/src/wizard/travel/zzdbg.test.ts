import { it } from "vitest";
import { builtSurface } from "../region/testSurface.ts";
import { planRoute } from "./model.ts";
import { travelWorldOfSurface } from "./world.ts";
it("dbg", async () => {
  let t = performance.now();
  const { inputs, surface } = await builtSurface(48213, 96);
  console.info("built", Math.round(performance.now() - t));
  const w = travelWorldOfSurface(surface, inputs)!;
  const g = w.grid;
  for (let k = 0; k < 6; k++) {
    const a = 1000 + k * 7000, b = 30000 + k * 3000;
    t = performance.now();
    const r = planRoute(w, { from: [g.x[a]!, g.y[a]!, g.z[a]!], to: [g.x[b]!, g.y[b]!, g.z[b]!], mode: "foot", season: "summer" });
    console.info("route", k, r.ok ? Math.round(r.days) : r.reason, Math.round(performance.now() - t), "ms");
  }
}, 120000);
