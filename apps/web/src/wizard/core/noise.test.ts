import { describe, expect, it } from "vitest";
import { FULL_N, PREVIEW_N, areaQuantile, faceOf, makeGrid } from "./grid.ts";
import {
  NOISE_KINDS,
  NOISE_PRESETS,
  type NoiseStack,
  evalLayer,
  evalStack,
  layer,
  noiseStackSchema,
  presetById,
} from "./noise.ts";

const fourLayers: NoiseStack = [
  layer({ kind: "perlin", scale: 1.2, octaves: 5, warp: 0.4 }),
  layer({ kind: "ridged", scale: 3, octaves: 4, blend: "overlay", strength: 0.6 }),
  layer({ kind: "simplex", scale: 5, octaves: 3, blend: "add", strength: 0.3 }),
  layer({ kind: "voronoi", scale: 2, octaves: 2, blend: "softLight", strength: 0.4 }),
];

describe("evalStack", () => {
  const g = makeGrid(PREVIEW_N);

  it("is deterministic per seed, differs across seeds, and spans 0..1", () => {
    const a = evalStack(fourLayers, 42, g);
    const b = evalStack(fourLayers, 42, g);
    const c = evalStack(fourLayers, 43, g);
    expect(Array.from(a)).toEqual(Array.from(b));
    let diff = 0;
    for (let i = 0; i < g.count; i++) diff += Math.abs(a[i]! - c[i]!);
    expect(diff / g.count).toBeGreaterThan(0.05);
    expect(Math.min(...a)).toBeCloseTo(0, 5);
    expect(Math.max(...a)).toBeCloseTo(1, 5);
    for (const v of a) expect(Number.isFinite(v)).toBe(true);
  });

  it("every layer kind produces variation and finite values", () => {
    for (const kind of NOISE_KINDS) {
      const f = evalLayer(layer({ kind }), 5, g);
      const mean = f.reduce((s, v) => s + v, 0) / f.length;
      const sd = Math.sqrt(f.reduce((s, v) => s + (v - mean) ** 2, 0) / f.length);
      expect(sd, kind).toBeGreaterThan(0.03);
      for (const v of f) expect(v).toBeGreaterThanOrEqual(0);
      for (const v of f) expect(v).toBeLessThanOrEqual(1);
    }
  });

  it("is continuous across cube-face edges", () => {
    const f = evalStack(fourLayers, 7, g);
    let within = 0;
    let withinN = 0;
    let across = 0;
    let acrossN = 0;
    for (let i = 0; i < g.count; i++) {
      for (let k = 0; k < 4; k++) {
        const j = g.nbr4[i * 4 + k]!;
        const d = Math.abs(f[i]! - f[j]!);
        if (faceOf(g, i) === faceOf(g, j)) {
          within += d;
          withinN++;
        } else {
          across += d;
          acrossN++;
        }
      }
    }
    expect(acrossN).toBeGreaterThan(0);
    // Edge pairs differ no more than ordinary neighbours do, give or take.
    expect(across / acrossN).toBeLessThan(1.5 * (within / withinN));
  });

  it("a preview and the full grid sample the same continuous field", () => {
    const small = evalStack(fourLayers, 9, g);
    const big = evalStack(fourLayers, 9, makeGrid(FULL_N));
    // Cut each at the same land share: the two coastlines should mostly agree.
    const big2 = makeGrid(FULL_N);
    const ts = areaQuantile(g, small, 0.3);
    const tb = areaQuantile(big2, big, 0.3);
    let agree = 0;
    for (let i = 0; i < big2.count; i++) {
      // nearest preview cell via the same direction
      let best = 0;
      let bd = -2;
      // coarse search is slow; sample a subset of fine cells
      if (i % 53) continue;
      for (let j = 0; j < g.count; j++) {
        const d = g.x[j]! * big2.x[i]! + g.y[j]! * big2.y[i]! + g.z[j]! * big2.z[i]!;
        if (d > bd) {
          bd = d;
          best = j;
        }
      }
      if (small[best]! >= ts === big[i]! >= tb) agree++;
    }
    expect(agree / Math.ceil(big2.count / 53)).toBeGreaterThan(0.85);
  });

  it("masks, blend modes and disabled layers behave", () => {
    const base = layer({ kind: "perlin", scale: 1.5 });
    const north = layer({
      kind: "perlin",
      scale: 3,
      blend: "add",
      strength: 1,
      mask: { kind: "lat", fromDeg: 60, toDeg: 90, featherDeg: 5, invert: false },
    });
    const plain = evalStack([base], 3, g, { normalise: false });
    const masked = evalStack([base, north], 3, g, { normalise: false });
    let changedNorth = 0;
    for (let i = 0; i < g.count; i++) {
      const lat = (g.lat[i]! * 180) / Math.PI;
      if (lat < 50) expect(masked[i]).toBeCloseTo(plain[i]!, 5);
      else if (lat > 70 && masked[i] !== plain[i]) changedNorth++;
    }
    expect(changedNorth).toBeGreaterThan(0);
    const off = evalStack([base, { ...north, enabled: false }], 3, g, { normalise: false });
    expect(Array.from(off)).toEqual(Array.from(plain));
    for (const blend of [
      "normal",
      "add",
      "multiply",
      "overlay",
      "softLight",
      "hardLight",
    ] as const) {
      const f = evalStack([base, layer({ kind: "simplex", blend, scale: 2 })], 3, g);
      for (const v of f) expect(Number.isFinite(v)).toBe(true);
    }
  });

  it("is fast enough", () => {
    const full = makeGrid(FULL_N);
    let t = performance.now();
    evalStack(fourLayers, 1, full);
    const fullMs = performance.now() - t;
    t = performance.now();
    evalStack(fourLayers, 1, g);
    const prevMs = performance.now() - t;
    console.log(
      `evalStack 4 layers: full ${fullMs.toFixed(0)} ms, preview ${prevMs.toFixed(1)} ms`,
    );
    expect(fullMs).toBeLessThan(1500);
    expect(prevMs).toBeLessThan(100);
  });
});

describe("presets", () => {
  it("offers 6 to 8 distinct, valid presets that hit their land fraction and differ", () => {
    expect(NOISE_PRESETS.length).toBeGreaterThanOrEqual(6);
    expect(NOISE_PRESETS.length).toBeLessThanOrEqual(8);
    const g = makeGrid(PREVIEW_N);
    const fields: Float32Array[] = [];
    for (const p of NOISE_PRESETS) {
      expect(noiseStackSchema.safeParse(p.stack).success, p.id).toBe(true);
      expect(presetById(p.id)).toBe(p);
      const f = evalStack(p.stack, 12, g);
      const t = areaQuantile(g, f, p.landFraction);
      let land = 0;
      for (let i = 0; i < g.count; i++) if (f[i]! >= t) land += g.area[i]!;
      expect(land / (4 * Math.PI)).toBeGreaterThan(p.landFraction - 0.03);
      fields.push(f);
    }
    for (let a = 0; a < fields.length; a++) {
      for (let b = a + 1; b < fields.length; b++) {
        let d = 0;
        for (let i = 0; i < g.count; i++) d += Math.abs(fields[a]![i]! - fields[b]![i]!);
        expect(d / g.count).toBeGreaterThan(0.02);
      }
    }
  });

  it("two-worlds has two separate land clumps (a real ocean between)", () => {
    const g = makeGrid(PREVIEW_N);
    const p = presetById("two-worlds");
    const f = evalStack(p.stack, 3, g);
    const t = areaQuantile(g, f, p.landFraction);
    // Land in the east vs west halves.
    let east = 0;
    let west = 0;
    for (let i = 0; i < g.count; i++) {
      if (f[i]! < t) continue;
      if (g.x[i]! > 0) east += g.area[i]!;
      else west += g.area[i]!;
    }
    expect(east).toBeGreaterThan(0.2 * (east + west));
    expect(west).toBeGreaterThan(0.2 * (east + west));
  });
});
