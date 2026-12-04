import { describe, expect, it } from "vitest";
import {
  WINDOW_MARGIN,
  landUseShare,
  planKey,
  WINDOW_MAX_PIXELS,
  pictureSize,
  planWindow,
  regionColours,
  regionPicture,
  regionRows,
} from "./render.ts";
import { buildRegion } from "./generate.ts";
import { builtSurface } from "./testSurface.ts";
import type { RegionBuild } from "./generate.ts";
import { type PointFeature, updateInputs } from "../core/worldState.ts";
import { addRegionIn, regionById } from "./edits.ts";
import type { Vec3 } from "../core/util.ts";

const base = { side: 96, cx: 0.5, cy: 0.5, cssW: 800, cssH: 500, dpr: 2 };

describe("the map of a region is drawn at the resolution of the zoom", () => {
  it("has a pixel for every screen pixel zoomed in, where the whole-region picture has far too few", () => {
    const fit = 700 * 6; // zoom 6 on a 700 px map
    const small = { ...base, cssW: 400, cssH: 300 };
    const plan = planWindow({ ...small, fit })!;
    expect(plan).not.toBeNull();
    // The picture of the part shown is as many pixels across as the screen's: 800 x 500 at 2x,
    // and a margin round it.
    const shownW = 400 * 2;
    expect(plan.width).toBeGreaterThanOrEqual(shownW);
    expect(plan.pixelsPerPixel).toBe(1);
    // The whole-region picture stretched to this zoom has only this many pixels to a screen pixel.
    expect(pictureSize(96) / (fit * 2)).toBeLessThan(0.2);
  });

  it("is not needed zoomed out, where the whole picture has a pixel for each", () => {
    expect(planWindow({ ...base, fit: 400, dpr: 1 })).toBeNull();
    expect(planWindow({ ...base, fit: 500, dpr: 1 })).toBeNull();
  });

  it("covers the screen and a margin, never beyond the region", () => {
    const fit = 700 * 4;
    const plan = planWindow({ ...base, fit, cx: 0.3, cy: 0.5 })!;
    const w = plan.window;
    expect(w.x0).toBeLessThanOrEqual(0.3 - 400 / fit);
    expect(w.x1).toBeGreaterThanOrEqual(0.3 + 400 / fit);
    expect(w.x1 - w.x0).toBeCloseTo((800 / fit) * (1 + 2 * WINDOW_MARGIN), 3);
    const edge = planWindow({ ...base, fit, cx: 0.05, cy: 0.97 })!;
    expect(edge.window.x0).toBe(0);
    expect(edge.window.y1).toBe(1);
  });

  it("is made coarser, not larger, when it would be too many pixels", () => {
    const plan = planWindow({ ...base, fit: 700 * 12, cssW: 1400, cssH: 900, dpr: 3 })!;
    expect(plan.width * plan.height).toBeLessThanOrEqual(WINDOW_MAX_PIXELS * 1.01);
    expect(plan.pixelsPerPixel).toBeLessThan(1);
  });
});

describe("a window of the picture is the picture, in more pixels", () => {
  let b: RegionBuild;
  const setup = async () => {
    if (b) return b;
    const { inputs, surface } = await builtSurface();
    const town = surface.features.find(
      (f): f is PointFeature => f.kind === "settlement" && f.geom === "point",
    )!;
    let id = "";
    const next = updateInputs(inputs, (x) => {
      id = addRegionIn(x, town.position as Vec3, 500).id;
    });
    b = buildRegion(surface, next, regionById(next, id)!)!;
    return b;
  };

  it("draws the whole region, as before, from the same rows", async () => {
    const reg = await setup();
    const cells = regionColours(reg, "terrain");
    const pic = regionPicture(reg, "terrain", cells);
    const w = pictureSize(reg.grid.side);
    expect(pic.width).toBe(w);
    const again = new Uint8ClampedArray(w * w * 4);
    regionRows(reg, "terrain", cells, { x0: 0, y0: 0, x1: 1, y1: 1 }, w, w, again, 0, w);
    expect(Buffer.compare(Buffer.from(pic.data), Buffer.from(again))).toBe(0);
  });

  it("shows more detail in a part: its pixels are not copies of a few big blocks", async () => {
    const reg = await setup();
    const cells = regionColours(reg, "terrain");
    const win = { x0: 0.4, y0: 0.4, x1: 0.5, y1: 0.5 };
    const px = 600;
    const data = new Uint8ClampedArray(px * px * 4);
    const t0 = performance.now();
    regionRows(reg, "terrain", cells, win, px, px, data, 0, px, true);
    const ms = performance.now() - t0;
    console.info(
      `regionRows ${px}x${px} (${((px * px) / 1e6).toFixed(2)} Mpx): ${ms.toFixed(0)} ms`,
    );
    // Run lengths of one colour along a row: with the cells ~ 52 px wide at this zoom, a plain
    // stretch of the whole picture would have runs of ~ 50 px or more; bent edges are broken up.
    let runs = 0;
    for (let y = 0; y < px; y += 10)
      for (let x = 1; x < px; x++) {
        const a = (y * px + x) * 4;
        if (data[a] !== data[a - 4] || data[a + 1] !== data[a - 3]) runs++;
      }
    expect(runs).toBeGreaterThan(0);
    // The cost is a fraction of a second for a screen's worth.
    expect(ms).toBeLessThan(3000);
  });
});

describe("the sharp picture has the shapes of the picture under it", () => {
  it("only adds a faint grain to the colour: the cell read for every pixel is the same", async () => {
    const { inputs, surface } = await builtSurface();
    const town = surface.features.find(
      (f): f is PointFeature => f.kind === "settlement" && f.geom === "point",
    )!;
    let id = "";
    const next = updateInputs(inputs, (x) => {
      id = addRegionIn(x, town.position as Vec3, 500).id;
    });
    const reg = buildRegion(surface, next, regionById(next, id)!)!;
    const cells = regionColours(reg, "terrain");
    const win = { x0: 0.3, y0: 0.3, x1: 0.6, y1: 0.6 };
    const px = 300;
    const plain = new Uint8ClampedArray(px * px * 4);
    const fine = new Uint8ClampedArray(px * px * 4);
    regionRows(reg, "terrain", cells, win, px, px, plain, 0, px, false);
    regionRows(reg, "terrain", cells, win, px, px, fine, 0, px, true);
    let worst = 0;
    for (let i = 0; i < plain.length; i += 4)
      for (let k = 0; k < 3; k++)
        worst = Math.max(
          worst,
          Math.abs(fine[i + k]! - plain[i + k]!) / Math.max(40, plain[i + k]!),
        );
    // No pixel changes by more than the grain (3.5%, and rounding): never to another kind of ground.
    expect(worst).toBeLessThan(0.06);
  });

  it("has the same key for the same view, so a repaint (a hover) does not restart it, and another for a move", () => {
    const plan = planWindow({ ...base, fit: 700 * 4 })!;
    const a = planKey(4, plan.window, 2);
    expect(planKey(4, { ...plan.window }, 2)).toBe(a);
    expect(planKey(4.4, plan.window, 2)).not.toBe(a);
    expect(planKey(4, { ...plan.window, x0: plan.window.x0 + 0.01 }, 2)).not.toBe(a);
  });
});

describe("a realm's map is calmer than a province's", () => {
  it("fades the speckle of fields and forests with the width, to 40% at a realm, and keeps a province as it was", () => {
    expect(landUseShare(200)).toBe(1);
    expect(landUseShare(500)).toBe(1);
    expect(landUseShare(750)).toBeCloseTo(0.7, 5);
    expect(landUseShare(1000)).toBeCloseTo(0.4, 5);
    expect(landUseShare(4000)).toBe(0.4);
  });

  it("has fewer colour steps between neighbouring cells of the terrain on a realm than the land use layer shows", async () => {
    const { inputs, surface } = await builtSurface();
    const town = surface.features.find(
      (f): f is PointFeature => f.kind === "settlement" && f.geom === "point",
    )!;
    let id = "";
    const next = updateInputs(inputs, (x) => {
      id = addRegionIn(x, town.position as Vec3, 1000).id;
    });
    const realm = buildRegion(surface, next, regionById(next, id)!)!;
    const steps = (layer: "terrain" | "land") => {
      const c = regionColours(realm, layer);
      const s = realm.grid.side;
      let sum = 0;
      for (let y = 0; y < s; y++)
        for (let x = 1; x < s; x++) {
          const a = (y * s + x) * 4;
          sum += Math.abs(c[a]! - c[a - 4]!) + Math.abs(c[a + 1]! - c[a - 3]!);
        }
      return sum;
    };
    console.info(`realm colour steps: terrain ${steps("terrain")}, land use ${steps("land")}`);
    expect(steps("terrain")).toBeLessThan(steps("land"));
  });
});
