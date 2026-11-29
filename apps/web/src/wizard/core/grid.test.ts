import { describe, expect, it } from "vitest";
import {
  FULL_N,
  PREVIEW_N,
  areaMean,
  areaQuantile,
  brushCells,
  cellAt,
  cellAtLatLon,
  distance,
  faceOf,
  fromEquirect,
  makeGrid,
  resample,
  sample,
  toEquirect,
} from "./grid.ts";

describe("makeGrid", () => {
  it("has 6 n^2 cells and is memoised", () => {
    const g = makeGrid(PREVIEW_N);
    expect(g.count).toBe(6 * 32 * 32);
    expect(makeGrid(PREVIEW_N)).toBe(g);
    expect(makeGrid(FULL_N).count).toBe(55296);
  });

  it("builds the full grid quickly", () => {
    const t = performance.now();
    makeGrid(97); // not memoised yet
    const ms = performance.now() - t;
    console.log(`makeGrid(97) took ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(300);
  });

  it("has unit-length centres and areas summing to 4 pi", () => {
    for (const n of [8, PREVIEW_N, FULL_N]) {
      const g = makeGrid(n);
      let total = 0;
      for (let i = 0; i < g.count; i++) {
        total += g.area[i]!;
        expect(Math.hypot(g.x[i]!, g.y[i]!, g.z[i]!)).toBeCloseTo(1, 5);
      }
      expect(Math.abs(total - 4 * Math.PI) / (4 * Math.PI)).toBeLessThan(0.001);
    }
  });

  it("keeps cells near-uniform (equal-angle faces)", () => {
    const g = makeGrid(PREVIEW_N);
    let lo = Infinity;
    let hi = 0;
    for (const a of g.area) {
      lo = Math.min(lo, a);
      hi = Math.max(hi, a);
    }
    expect(hi / lo).toBeLessThan(1.5);
  });

  it("has mutual neighbours within about 2.5 cell widths, across face edges too", () => {
    for (const n of [4, PREVIEW_N]) {
      const g = makeGrid(n);
      let crossFace = 0;
      for (let i = 0; i < g.count; i++) {
        const seen = new Set<number>();
        for (let k = 0; k < 8; k++) {
          const j = g.nbr8[i * 8 + k]!;
          expect(j).toBeGreaterThanOrEqual(0);
          expect(j).toBeLessThan(g.count);
          if (j === i) continue; // the missing corner diagonal
          expect(seen.has(j)).toBe(false);
          seen.add(j);
          expect(distance(g, i, j)).toBeLessThan(2.5 * g.cellWidth);
          if (k < 4) {
            expect(g.nbr4.subarray(j * 4, j * 4 + 4)).toContain(i);
            if (faceOf(g, i) !== faceOf(g, j)) crossFace++;
          }
        }
        expect(seen.size).toBeGreaterThanOrEqual(7);
      }
      expect(crossFace).toBeGreaterThan(0);
    }
  });

  it("has mutual 8-neighbours except at cube corners", () => {
    const g = makeGrid(PREVIEW_N);
    let broken = 0;
    for (let i = 0; i < g.count; i++) {
      for (let k = 0; k < 8; k++) {
        const j = g.nbr8[i * 8 + k]!;
        if (j !== i && !g.nbr8.subarray(j * 8, j * 8 + 8).includes(i)) broken++;
      }
    }
    // Only cells touching a cube corner may have a lopsided diagonal.
    expect(broken).toBeLessThanOrEqual(48);
  });
});

describe("cellAt", () => {
  it("round-trips cell centres", () => {
    for (const n of [PREVIEW_N, FULL_N]) {
      const g = makeGrid(n);
      for (let i = 0; i < g.count; i++) {
        expect(cellAt(g, g.x[i]!, g.y[i]!, g.z[i]!)).toBe(i);
      }
    }
  });

  it("agrees with latitude and longitude", () => {
    const g = makeGrid(PREVIEW_N);
    for (let i = 0; i < g.count; i += 37) {
      expect(cellAtLatLon(g, g.lat[i]!, g.lon[i]!)).toBe(i);
    }
    // The poles do not blow up.
    expect(cellAtLatLon(g, Math.PI / 2, 0)).toBeGreaterThanOrEqual(0);
    expect(cellAtLatLon(g, -Math.PI / 2, 3)).toBeGreaterThanOrEqual(0);
  });
});

describe("resample", () => {
  const smooth = (g: ReturnType<typeof makeGrid>) => {
    const f = new Float32Array(g.count);
    for (let i = 0; i < g.count; i++) f[i] = 2 + g.x[i]! + 0.5 * g.y[i]! * g.z[i]!;
    return f;
  };

  it("preserves a constant field both ways", () => {
    const a = makeGrid(PREVIEW_N);
    const b = makeGrid(FULL_N);
    const up = resample(a, b, new Float32Array(a.count).fill(3.25));
    const down = resample(b, a, new Float32Array(b.count).fill(3.25));
    for (const v of up) expect(v).toBeCloseTo(3.25, 5);
    for (const v of down) expect(v).toBeCloseTo(3.25, 5);
  });

  it("preserves the mean of a smooth field and its values", () => {
    const a = makeGrid(PREVIEW_N);
    const b = makeGrid(FULL_N);
    const fa = smooth(a);
    const fb = smooth(b);
    const up = resample(a, b, fa);
    const down = resample(b, a, fb);
    expect(Math.abs(areaMean(b, up) - areaMean(a, fa))).toBeLessThan(0.01);
    expect(Math.abs(areaMean(a, down) - areaMean(b, fb))).toBeLessThan(0.005);
    let worst = 0;
    for (let i = 0; i < b.count; i++) worst = Math.max(worst, Math.abs(up[i]! - fb[i]!));
    expect(worst).toBeLessThan(0.15);
  });

  it("keeps masks as masks", () => {
    const a = makeGrid(PREVIEW_N);
    const b = makeGrid(FULL_N);
    const mask = new Uint8Array(a.count);
    for (let i = 0; i < a.count; i++) mask[i] = a.y[i]! > 0 ? 1 : 0;
    const up = resample(a, b, mask);
    expect(up).toBeInstanceOf(Uint8Array);
    expect(new Set(up)).toEqual(new Set([0, 1]));
  });
});

describe("flat maps", () => {
  it("round-trips a smooth field through an equirectangular picture", () => {
    const g = makeGrid(FULL_N);
    const f = new Float32Array(g.count);
    for (let i = 0; i < g.count; i++) f[i] = g.y[i]! + 0.3 * g.x[i]!;
    const img = toEquirect(g, f, 360, 180);
    expect(img.length).toBe(360 * 180);
    const back = fromEquirect(g, img, 360, 180);
    let worst = 0;
    for (let i = 0; i < g.count; i++) worst = Math.max(worst, Math.abs(back[i]! - f[i]!));
    expect(worst).toBeLessThan(0.05);
  });

  it("places a partial map in its latitude band and leaves the rest alone", () => {
    const g = makeGrid(PREVIEW_N);
    const px = new Float32Array(64 * 16).fill(1);
    const rad = Math.PI / 180;
    const out = fromEquirect(g, px, 64, 16, { latMin: -30 * rad, latMax: 30 * rad, outside: -1 });
    for (let i = 0; i < g.count; i++) {
      const lat = g.lat[i]!;
      if (Math.abs(lat) < 29 * rad) expect(out[i]).toBe(1);
      if (Math.abs(lat) > 31 * rad) expect(out[i]).toBe(-1);
    }
    const nan = fromEquirect(g, px, 64, 16, { latMin: -30 * rad, latMax: 30 * rad });
    expect(nan.some(Number.isNaN)).toBe(true);
  });

  it("places a hemisphere", () => {
    const g = makeGrid(PREVIEW_N);
    const px = new Float32Array(32 * 32).fill(2);
    const out = fromEquirect(g, px, 32, 32, { lonMin: 0, lonMax: Math.PI, outside: 0 });
    for (let i = 0; i < g.count; i++) {
      if (g.lon[i]! > 0.1) expect(out[i]).toBe(2);
      if (g.lon[i]! < -0.1) expect(out[i]).toBe(0);
    }
  });
});

describe("brushCells", () => {
  it("covers a disc of the right size with a falloff", () => {
    const g = makeGrid(FULL_N);
    const radius = 0.3;
    const b = brushCells(g, [1, 0, 0], radius);
    let area = 0;
    for (let k = 0; k < b.cells.length; k++) area += g.area[b.cells[k]!]!;
    const expected = 2 * Math.PI * (1 - Math.cos(radius));
    expect(Math.abs(area - expected) / expected).toBeLessThan(0.05);
    const centre = cellAt(g, 1, 0, 0);
    const at = b.cells.indexOf(centre);
    expect(b.weight[at]).toBeGreaterThan(0.95);
    expect(Math.min(...b.weight)).toBeGreaterThanOrEqual(0);
    const hard = brushCells(g, [1, 0, 0], radius, "hard");
    expect(Math.min(...hard.weight)).toBe(1);
    expect(hard.cells.length).toBe(b.cells.length);
  });

  it("crosses face edges and always includes the centre cell", () => {
    const g = makeGrid(PREVIEW_N);
    const b = brushCells(g, [1, 0, 1], 0.4);
    expect(new Set(Array.from(b.cells, (c) => faceOf(g, c))).size).toBeGreaterThan(1);
    expect(brushCells(g, [0, 1, 0], 0.0001).cells.length).toBe(1);
  });
});

describe("helpers", () => {
  it("areaQuantile cuts the stated share of the sphere", () => {
    const g = makeGrid(PREVIEW_N);
    const f = new Float32Array(g.count);
    for (let i = 0; i < g.count; i++) f[i] = g.y[i]! + 0.2 * g.x[i]!;
    const t = areaQuantile(g, f, 0.3);
    let above = 0;
    for (let i = 0; i < g.count; i++) if (f[i]! >= t) above += g.area[i]!;
    expect(Math.abs(above / (4 * Math.PI) - 0.3)).toBeLessThan(0.01);
  });

  it("samples smoothly and exactly for constants", () => {
    const g = makeGrid(PREVIEW_N);
    const f = new Float32Array(g.count).fill(7);
    expect(sample(g, f, [0.3, 0.5, Math.sqrt(1 - 0.34)])).toBeCloseTo(7, 5);
  });
});
