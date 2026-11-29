import { describe, expect, it } from "vitest";
import { cellAt, makeGrid, PREVIEW_N } from "../core/grid.ts";
import {
  type GlobeCamera,
  heightsToGrey,
  makeBuffer,
  pickFlat,
  pickGlobe,
  projectFlat,
  projectGlobe,
  renderEquirect,
  renderFlat,
  renderGlobe,
} from "./project.ts";

/** A colour per cell that is a smooth function of position, so seams and gaps stand out. */
function smoothColours(grid: ReturnType<typeof makeGrid>): Uint8ClampedArray {
  const c = new Uint8ClampedArray(grid.count * 4);
  for (let i = 0; i < grid.count; i++) {
    c[i * 4] = 128 + 100 * grid.x[i]!;
    c[i * 4 + 1] = 128 + 100 * grid.y[i]!;
    c[i * 4 + 2] = 128 + 100 * grid.z[i]!;
    c[i * 4 + 3] = 255;
  }
  return c;
}

const cameras: GlobeCamera[] = [
  { lon: 0, lat: 0, zoom: 1 },
  { lon: 2.4, lat: 0.9, zoom: 1 },
  { lon: -1.3, lat: -1.2, zoom: 1.3 },
  { lon: 0.7, lat: 1.5, zoom: 0.8 },
];

describe("globe picking and projecting", () => {
  it("round-trips pixels", () => {
    for (const cam of cameras) {
      for (const [px, py] of [
        [320, 320],
        [250.5, 410.25],
        [400, 200],
        [330, 140],
      ] as const) {
        const v = pickGlobe(px, py, 640, 640, cam);
        if (!v) continue;
        expect(Math.hypot(...v)).toBeCloseTo(1, 9);
        const p = projectGlobe(v, 640, 640, cam)!;
        expect(p.x).toBeCloseTo(px, 6);
        expect(p.y).toBeCloseTo(py, 6);
      }
    }
  });

  it("puts the camera point at the centre and the far side nowhere", () => {
    const cam = { lon: 1.1, lat: 0.4, zoom: 1 };
    const c = pickGlobe(320, 240, 640, 480, cam)!;
    expect(c[0]).toBeCloseTo(Math.cos(0.4) * Math.sin(1.1), 9);
    expect(c[1]).toBeCloseTo(Math.sin(0.4), 9);
    const far: [number, number, number] = [-c[0], -c[1], -c[2]];
    expect(projectGlobe(far, 640, 480, cam)).toBeNull();
    expect(pickGlobe(2, 2, 640, 480, cam)).toBeNull();
  });

  it("has north up and east right", () => {
    const cam = { lon: 0, lat: 0, zoom: 1 };
    const north = projectGlobe([0, 0.2, Math.sqrt(1 - 0.04)], 400, 400, cam)!;
    const east = projectGlobe([0.2, 0, Math.sqrt(1 - 0.04)], 400, 400, cam)!;
    expect(north.y).toBeLessThan(200);
    expect(east.x).toBeGreaterThan(200);
  });
});

describe("flat picking and projecting", () => {
  it("round-trips pixels and has north up", () => {
    const view = { centreLon: 2.5, centreLat: 0.2, zoom: 1.5 };
    for (const [px, py] of [
      [600, 300],
      [10.5, 80.25],
      [1190, 590],
    ] as const) {
      const v = pickFlat(px, py, 1200, 600, view)!;
      const p = projectFlat(v, 1200, 600, view)!;
      expect(p.x).toBeCloseTo(px, 6);
      expect(p.y).toBeCloseTo(py, 6);
    }
    expect(pickFlat(600, 0.1, 1200, 600, { centreLon: 0 })![1]).toBeGreaterThan(0.99);
  });

  it("is null beyond the poles and wraps longitude", () => {
    expect(pickFlat(100, 5, 800, 800, { centreLon: 0 })).toBeNull();
    const p = projectFlat([0, 0, -1], 1200, 600, { centreLon: 0 })!;
    expect(Math.abs(p.x - 600)).toBeCloseTo(600, 3);
    const q = projectFlat([0, 0, -1], 1200, 600, { centreLon: Math.PI - 0.1 })!;
    expect(q.x - 600).toBeCloseTo((0.1 * 600) / Math.PI, 6);
  });
});

function maxStep(
  buf: { data: Uint8ClampedArray; width: number },
  ok: (x: number, y: number) => boolean,
  h: number,
) {
  let worst = 0;
  const { data, width } = buf;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (!ok(x, y) || !ok(x + 1, y) || !ok(x, y + 1)) continue;
      const o = (y * width + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        worst = Math.max(
          worst,
          Math.abs(data[o + ch]! - data[o + 4 + ch]!),
          Math.abs(data[o + ch]! - data[o + width * 4 + ch]!),
        );
      }
    }
  }
  return worst;
}

describe("renderGlobe", () => {
  const grid = makeGrid(24);
  const cols = smoothColours(grid);
  const flatCols = new Uint8ClampedArray(grid.count * 4);
  for (let i = 0; i < grid.count; i++) flatCols.set([200, 120, 60, 255], i * 4);

  it("fills every pixel of the disc, leaves the outside transparent, darkens the limb", () => {
    for (const cam of cameras) {
      const buf = makeBuffer(300, 260);
      renderGlobe(buf, grid, flatCols, cam, { smooth: true });
      const R = 0.48 * 260 * cam.zoom;
      let bad = 0;
      for (let y = 0; y < 260; y++) {
        for (let x = 0; x < 300; x++) {
          const r = Math.hypot(x + 0.5 - 150, y + 0.5 - 130);
          const o = (y * 300 + x) * 4;
          if (r < R - 1.5 && (buf.data[o + 3] !== 255 || buf.data[o]! <= 60)) bad++;
          else if (r > R + 1.5 && buf.data[o + 3] !== 0) bad++;
        }
      }
      expect(bad).toBe(0);
    }
    const buf = makeBuffer(200, 200);
    renderGlobe(buf, grid, flatCols, { lon: 0, lat: 0, zoom: 1 });
    expect(buf.data[(100 * 200 + 100) * 4]).toBe(200);
    expect(buf.data[(100 * 200 + 6) * 4]!).toBeLessThan(150);
  });

  it("has no seams: a smooth field renders smoothly across cube-face edges", () => {
    for (const cam of cameras) {
      const buf = makeBuffer(400, 400);
      renderGlobe(buf, grid, cols, cam, { smooth: true });
      const R = 0.48 * 400 * cam.zoom;
      const inside = (x: number, y: number) => Math.hypot(x + 0.5 - 200, y + 0.5 - 200) < 0.9 * R;
      expect(maxStep(buf, inside, 400)).toBeLessThanOrEqual(5);
    }
  });
});

describe("renderFlat", () => {
  const grid = makeGrid(24);
  const cols = smoothColours(grid);

  it("fills every pixel and has no seams", () => {
    for (const view of [{ centreLon: 0 }, { centreLon: 1.9 }, { centreLon: -2.8, zoom: 2 }]) {
      const buf = makeBuffer(600, 300);
      renderFlat(buf, grid, cols, view, { smooth: true });
      let clear = 0;
      for (let i = 3; i < buf.data.length; i += 4) if (buf.data[i] !== 255) clear++;
      expect(clear).toBe(0);
      // The step is one pixel, but at the poles columns crowd into a tiny circle: skip them.
      const calm = (_x: number, y: number) => y > 40 && y < 260;
      expect(maxStep(buf, calm, 300)).toBeLessThanOrEqual(5);
    }
  });

  it("leaves rows beyond the poles transparent", () => {
    const buf = makeBuffer(400, 400);
    renderFlat(buf, grid, cols, { centreLon: 0 });
    expect(buf.data[3]).toBe(0);
    expect(buf.data[(200 * 400 + 200) * 4 + 3]).toBe(255);
  });

  it("draws the cell under each pixel in nearest mode", () => {
    const buf = makeBuffer(120, 60);
    renderFlat(buf, grid, cols, { centreLon: 0 });
    const v = pickFlat(30.5, 20.5, 120, 60, { centreLon: 0 })!;
    const c = cellAt(grid, v[0], v[1], v[2]);
    expect(buf.data[(20 * 120 + 30) * 4]).toBe(cols[c * 4]);
  });
});

describe("renderEquirect and heightsToGrey", () => {
  const grid = makeGrid(PREVIEW_N);

  it("makes a 2:1 picture, west edge at -180", () => {
    const cols = smoothColours(grid);
    const pic = renderEquirect(grid, cols, 64, 32, true);
    expect(pic.width).toBe(64);
    expect(pic.data[3]).toBe(255);
    // Middle of the picture looks at lon 0, lat 0: the +z axis, so the blue channel is high.
    const o = (16 * 64 + 32) * 4;
    expect(pic.data[o + 2]).toBeGreaterThan(215);
  });

  it("reports the sea level as the grey it is drawn in", () => {
    const h = new Float32Array(grid.count);
    for (let i = 0; i < grid.count; i++) h[i] = 1000 * grid.y[i]! - 300;
    const g = heightsToGrey(grid, h, 128, 64, { lowM: -2000, highM: 3000, seaLevelM: -300 });
    expect(g.seaLevel).toBeCloseTo(1700 / 5000, 9);
    // The equator row (height -300 = sea level) draws as the sea-level grey.
    const mid = g.grey[32 * 128 + 64]!;
    expect(Math.abs(mid - g.seaLevel * 255)).toBeLessThanOrEqual(3);
    // North is higher than south, white high.
    expect(g.grey[2 * 128 + 64]!).toBeGreaterThan(g.grey[61 * 128 + 64]!);
    expect(g.pixels.data[3]).toBe(255);
    expect(g.pixels.data[0]).toBe(g.grey[0]);
  });

  it("defaults the range to the heights", () => {
    const h = new Float32Array(grid.count).fill(5);
    h[0] = 105;
    const g = heightsToGrey(grid, h, 16, 8, { seaLevelM: 5 });
    expect(g.lowM).toBe(5);
    expect(g.highM).toBe(105);
    expect(g.seaLevel).toBe(0);
  });
});
