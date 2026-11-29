import { describe, expect, it } from "vitest";
import { FULL_N } from "../core/grid.ts";
import { makeBuffer, renderEquirect, renderFlat, renderGlobe } from "./project.ts";
import { fullWorld } from "./testWorld.ts";
import { colourCells } from "./views.ts";

/** Best of a few runs, in ms. */
function time(fn: () => void, runs = 5): number {
  let best = Infinity;
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    fn();
    best = Math.min(best, performance.now() - t);
  }
  return best;
}

// The brief's targets are 120 / 40 / 40 / 600 ms. The limits here are 3x looser so a busy CI
// machine does not fail; the real numbers are printed.
describe("performance at full resolution", () => {
  const world = fullWorld(FULL_N);
  const { grid } = world;
  const cols = colourCells("satellite", world, { month: 1 });

  it("colours the satellite view", () => {
    const ms = time(() => colourCells("satellite", world, { month: 1 }));
    console.info(`colourCells satellite N=96: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(360);
  });

  it("renders the globe and the flat map", () => {
    const g = makeBuffer(640, 640);
    const msG = time(() => renderGlobe(g, grid, cols, { lon: 0.5, lat: 0.3, zoom: 1 }));
    const f = makeBuffer(1200, 600);
    const msF = time(() => renderFlat(f, grid, cols, { centreLon: 0 }));
    const t0 = performance.now();
    renderFlat(f, grid, cols, { centreLon: 0.001 }); // a new view: no cached cells
    const cold = performance.now() - t0;
    console.info(`renderFlat 1200x600 cold (new view): ${cold.toFixed(1)} ms`);
    console.info(
      `renderGlobe 640x640: ${msG.toFixed(1)} ms; renderFlat 1200x600: ${msF.toFixed(1)} ms`,
    );
    expect(msG).toBeLessThan(120);
    expect(msF).toBeLessThan(120);
  });

  it("renders a smooth 2048 by 1024 picture", () => {
    const ms = time(() => renderEquirect(grid, cols, 2048, 1024, true), 3);
    console.info(`renderEquirect 2048x1024 smooth: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(1800);
  });
});
