import { describe, expect, it } from "vitest";
import { FULL_N } from "../core/grid.ts";
import {
  DETAIL_FROM,
  WATER_DETAIL,
  cellPixels,
  detailAmount,
  flatScale,
  globeRadius,
  makeBuffer,
  renderFlat,
  renderGlobe,
} from "./project.ts";
import { fullWorld } from "./testWorld.ts";
import { colourCells } from "./views.ts";

const world = fullWorld(FULL_N);
const { grid } = world;
const cols = colourCells("satellite", world, { month: 1 });

/** The 99th percentile of the colour step between neighbouring pixels along a row: how crisp the edges are. */
function crispness(d: Uint8ClampedArray, w: number, h: number): number {
  const steps: number[] = [];
  for (let y = 0; y < h; y += 2)
    for (let x = 1; x < w; x++) {
      const a = (y * w + x) * 4;
      steps.push(
        Math.abs(d[a]! - d[a - 4]!) +
          Math.abs(d[a + 1]! - d[a - 3]!) +
          Math.abs(d[a + 2]! - d[a - 2]!),
      );
    }
  steps.sort((p, q) => p - q);
  return steps[Math.floor(steps.length * 0.99)]!;
}

describe("a zoomed-in satellite picture gets made-up detail, not a soft blend", () => {
  it("asks for none until a cell is wider than a few pixels, then more, up to all", () => {
    expect(detailAmount(DETAIL_FROM)).toBe(0);
    expect(detailAmount(1)).toBe(0);
    expect(detailAmount(DETAIL_FROM + 4)).toBeGreaterThan(0);
    expect(detailAmount(DETAIL_FROM + 4)).toBeLessThan(1);
    expect(detailAmount(DETAIL_FROM * 3)).toBe(1);
  });

  it("measures a cell in pixels from the zoom: the surface map at zoom 1 is a few pixels to a cell, at its top zoom a few tens", () => {
    const r1 = globeRadius(600, 600, { lon: 0, lat: 0, zoom: 1 });
    const r8 = globeRadius(600, 600, { lon: 0, lat: 0, zoom: 8 });
    expect(cellPixels(grid, r1)).toBeLessThan(DETAIL_FROM);
    expect(cellPixels(grid, r8)).toBeGreaterThan(DETAIL_FROM * 2);
    // So the top zoom on a dense screen gets the full amount.
    expect(detailAmount(cellPixels(grid, r8))).toBe(1);
  });

  it("leaves a zoomed-out picture exactly as it was", () => {
    const a = makeBuffer(300, 300);
    const b = makeBuffer(300, 300);
    const cam = { lon: 0.5, lat: 0.3, zoom: 1 };
    renderGlobe(a, grid, cols, cam, { smooth: true });
    renderGlobe(b, grid, cols, cam, { smooth: true, detail: true });
    expect(Buffer.compare(Buffer.from(a.data), Buffer.from(b.data))).toBe(0);
  });

  it("bends the edges between cells when zoomed in, without making them harder, on the globe and the flat map", () => {
    const g0 = makeBuffer(400, 400);
    const g1 = makeBuffer(400, 400);
    const cam = { lon: 0.5, lat: 0.3, zoom: 8 };
    renderGlobe(g0, grid, cols, cam, { smooth: true });
    renderGlobe(g1, grid, cols, cam, { smooth: true, detail: true });
    const c0 = crispness(g0.data, 400, 400);
    const c1 = crispness(g1.data, 400, 400);
    console.info(`globe zoom 8, 99th percentile pixel step: soft ${c0}, detail ${c1}`);
    expect(Buffer.compare(Buffer.from(g0.data), Buffer.from(g1.data))).not.toBe(0);
    expect(c1).toBeLessThan(c0 * 1.5);

    const f0 = makeBuffer(600, 300);
    const f1 = makeBuffer(600, 300);
    const view = { centreLon: 0.5, centreLat: 0.3, zoom: 40 };
    expect(cellPixels(grid, flatScale(600, 300, view))).toBeGreaterThan(DETAIL_FROM * 2);
    renderFlat(f0, grid, cols, view, { smooth: true });
    renderFlat(f1, grid, cols, view, { smooth: true, detail: true });
    expect(Buffer.compare(Buffer.from(f0.data), Buffer.from(f1.data))).not.toBe(0);
    expect(crispness(f1.data, 600, 300)).toBeLessThan(crispness(f0.data, 600, 300) * 1.5);
  });

  it("keeps the colours of the land: the mean colour moves by a few levels only, and no pixel is invented transparent", () => {
    const g0 = makeBuffer(400, 400);
    const g1 = makeBuffer(400, 400);
    const cam = { lon: 0.5, lat: 0.3, zoom: 8 };
    renderGlobe(g0, grid, cols, cam, { smooth: true });
    renderGlobe(g1, grid, cols, cam, { smooth: true, detail: true });
    const mean = (d: Uint8ClampedArray) => {
      let s = 0;
      for (let i = 0; i < d.length; i += 4) s += d[i]! + d[i + 1]! + d[i + 2]!;
      return s / (d.length / 4) / 3;
    };
    expect(Math.abs(mean(g1.data) - mean(g0.data))).toBeLessThan(8);
    for (let i = 3; i < g1.data.length; i += 4) expect(g1.data[i]).toBe(g0.data[i]);
  });

  it("leaves the sea smooth: on water the detail is a small fraction, the land keeps its own", () => {
    expect(WATER_DETAIL).toBeLessThanOrEqual(0.2);
    // A world of nothing but deep sea: the picture with detail differs from the soft one by the
    // faint grain at most (a few levels), never by mottled blobs.
    const sea = new Uint8ClampedArray(grid.count * 4);
    for (let i = 0; i < grid.count; i++) {
      sea[i * 4] = 16 + (i % 7);
      sea[i * 4 + 1] = 46 + (i % 5);
      sea[i * 4 + 2] = 100 + (i % 3);
      sea[i * 4 + 3] = 255;
    }
    const a = makeBuffer(300, 300);
    const b = makeBuffer(300, 300);
    const cam = { lon: 0.5, lat: 0.3, zoom: 8 };
    renderGlobe(a, grid, sea, cam, { smooth: true });
    renderGlobe(b, grid, sea, cam, { smooth: true, detail: true });
    let worst = 0;
    for (let i = 0; i < a.data.length; i += 4)
      for (let k = 0; k < 3; k++)
        worst = Math.max(worst, Math.abs(a.data[i + k]! - b.data[i + k]!));
    expect(worst).toBeLessThanOrEqual(6);
  });

  it("comes in smoothly across the threshold: the amount grows steadily and the picture just over it is almost the one just under", () => {
    let last = -1;
    for (let px = 4; px <= 20; px += 0.25) {
      const d = detailAmount(px);
      expect(d).toBeGreaterThanOrEqual(last);
      expect(d - Math.max(last, 0)).toBeLessThan(0.05);
      last = d;
    }
    // At the same zoom, a hair over 6 px to a cell on the phone's own map (700 px, 2x): the picture
    // with detail is almost the one without, so there is no jump as the zoom goes through.
    const cellAngle = Math.PI / 2 / grid.n;
    const zoom = (DETAIL_FROM + 0.3) / (0.48 * 700 * cellAngle);
    const soft = makeBuffer(700, 700);
    const near = makeBuffer(700, 700);
    const cam = { lon: 0.5, lat: 0.3, zoom };
    renderGlobe(soft, grid, cols, cam, { smooth: true });
    renderGlobe(near, grid, cols, cam, { smooth: true, detail: true });
    let sum = 0;
    for (let i = 0; i < soft.data.length; i += 4)
      sum +=
        Math.abs(soft.data[i]! - near.data[i]!) + Math.abs(soft.data[i + 1]! - near.data[i + 1]!);
    expect(sum / (soft.data.length / 4)).toBeLessThan(1.5);
  });

  it("costs little more: measured at the size of a phone and of a laptop screen at 2x", () => {
    const time = (w: number, h: number, detail: boolean) => {
      const b = makeBuffer(w, h);
      let best = Infinity;
      for (let i = 0; i < 3; i++) {
        const t = performance.now();
        renderGlobe(b, grid, cols, { lon: 0.5, lat: 0.3, zoom: 8 }, { smooth: true, detail });
        best = Math.min(best, performance.now() - t);
      }
      return best;
    };
    for (const [w, h, label] of [
      [720, 700, "phone 360x350 at 2x"],
      [1600, 1000, "laptop 800x500 at 2x"],
      [2400, 1500, "laptop 1600x1000 at the old 1.5x cap"],
      [1700, 1060, "laptop 1600x1000 at the detail budget (1.06x)"],
    ] as const) {
      const soft = time(w, h, false);
      const detail = time(w, h, true);
      console.info(
        `renderGlobe ${label}, zoom 8: soft ${soft.toFixed(0)} ms, detail ${detail.toFixed(0)} ms`,
      );
      // A redraw after a gesture stops (the gesture itself draws without detail at half size).
      expect(detail).toBeLessThan(1500);
    }
  });
});
