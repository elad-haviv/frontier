import { it } from "vitest";
import { appendFileSync } from "node:fs";
import { cellAt, makeGrid, sample } from "../core/grid.ts";
import { type Vec3 } from "../core/util.ts";
import { builtSurface } from "./testSurface.ts";
import { makeLocalGrid } from "./local.ts";
const log = (...a: unknown[]) => appendFileSync("/tmp/pop.log", a.join(" ") + "\n");
it("pop", async () => {
  const { inputs, surface } = await builtSurface(48213, 96);
  const sg = makeGrid(96);
  const pop = surface.rasters["civilisations.population"] as Float32Array;
  let tot = 0, land = 0, max = 0;
  for (let i = 0; i < sg.count; i++) { tot += pop[i]! * sg.area[i]! * 6371 * 6371 * inputs.planet.radiusEarth ** 2; }
  log("world pop (density*area):", Math.round(tot), "radiusEarth", inputs.planet.radiusEarth, "cellkm", 6371 * inputs.planet.radiusEarth * sg.cellWidth);
  const sorted = Array.from(pop).sort((a, b) => b - a);
  log("density p50/p90/p99/max", sorted[Math.floor(sorted.length * 0.5)], sorted[Math.floor(sorted.length * 0.1)], sorted[Math.floor(sorted.length * 0.01)], sorted[0]);
  const towns = surface.features.filter((f) => f.kind === "settlement" && f.geom === "point");
  const sum = towns.reduce((s, f) => s + Number(f.props["pop"] ?? 0), 0);
  log("settlements", towns.length, "sum pop", Math.round(sum));
  for (const t of towns.slice(0, 8)) {
    const c = t.position as Vec3;
    for (const km of [200, 500]) {
      const g = makeLocalGrid(c, km, 40, 6371 * inputs.planet.radiusEarth);
      let p = 0, l = 0;
      for (let i = 0; i < g.count; i++) { const d = sample(sg, pop, [g.x[i]!, g.y[i]!, g.z[i]!]); p += d * (km / 40) ** 2; if (d > 0) l++; }
      const inside = towns.filter((f) => { const q = f.position as Vec3; return Math.abs((q[0]-c[0])) < 0.05 }).length;
      log(t.props["name"], t.props["pop"], t.props["size"], km, "region people", Math.round(p), "cells>0", l);
    }
  }
}, 100000);
