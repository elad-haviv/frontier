import { describe, expect, it } from "vitest";
import { NOISE_PATTERNS, type MapPaint } from "@frontier/schema";
import { noiseDefaults, paintPixels, paintSize, seeded } from "./paint";

const px = (a: Uint8ClampedArray, w: number, i: number, j: number) =>
  Array.from(a.slice((j * w + i) * 4, (j * w + i) * 4 + 4));

describe("paint", () => {
  it("fills a colour", () => {
    const out = paintPixels({ kind: "colour", colour: "#102030" }, 4, 4);
    expect(px(out, 4, 3, 3)).toEqual([16, 32, 48, 255]);
  });

  it("runs a linear gradient from the first stop to the last", () => {
    const paint: MapPaint = {
      kind: "gradient",
      shape: "linear",
      angle: 0,
      stops: [
        { at: 0, colour: "#000000" },
        { at: 1, colour: "#ffffff" },
      ],
    };
    const out = paintPixels(paint, 64, 4);
    expect(px(out, 64, 0, 0)[0]).toBeLessThan(10);
    expect(px(out, 64, 63, 0)[0]).toBeGreaterThan(245);
    expect(Math.abs(px(out, 64, 32, 2)[0]! - 128)).toBeLessThan(8);
  });

  it("runs a radial gradient from the middle out", () => {
    const paint: MapPaint = {
      kind: "gradient",
      shape: "radial",
      stops: [
        { at: 0, colour: "#ffffff" },
        { at: 1, colour: "#000000" },
      ],
    };
    const out = paintPixels(paint, 32, 32);
    expect(px(out, 32, 16, 16)[0]).toBeGreaterThan(240);
    expect(px(out, 32, 0, 16)[0]).toBeLessThan(15);
  });

  it("sizes paint by kind and frame shape", () => {
    expect(paintSize({ kind: "colour", colour: "#000000" }, 2)).toEqual({ w: 4, h: 4 });
    expect(paintSize(noiseDefaults("perlin", 1), 2)).toEqual({ w: 512, h: 256 });
    expect(paintSize(noiseDefaults("perlin", 1), 0.5)).toEqual({ w: 256, h: 512 });
  });

  it("gives the same numbers for the same seed", () => {
    const a = seeded(42);
    const b = seeded(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(seeded(43)()).not.toEqual(seeded(42)());
  });

  for (const pattern of NOISE_PATTERNS) {
    it(`makes ${pattern} noise that varies, stays the same for a seed, and changes with it`, () => {
      const one = paintPixels({ ...noiseDefaults(pattern, 7), octaves: 3 }, 32, 32);
      const again = paintPixels({ ...noiseDefaults(pattern, 7), octaves: 3 }, 32, 32);
      const other = paintPixels({ ...noiseDefaults(pattern, 8), octaves: 3 }, 32, 32);
      expect(again).toEqual(one);
      expect(other).not.toEqual(one);
      const reds = new Set<number>();
      for (let i = 0; i < one.length; i += 4) reds.add(one[i]!);
      expect(reds.size).toBeGreaterThan(4);
      for (let i = 3; i < one.length; i += 4) expect(one[i]).toBe(255);
    });
  }

  it("has no seam at 180° on a whole globe", () => {
    const paint = { ...noiseDefaults("fbm", 3), octaves: 3 };
    const w = 256;
    const h = 64;
    const out = paintPixels(paint, w, h, 2, [-180, -90, 180, 90]);
    let seam = 0;
    let inner = 0;
    for (let j = 0; j < h; j++) {
      seam += Math.abs(px(out, w, 0, j)[0]! - px(out, w, w - 1, j)[0]!);
      inner += Math.abs(px(out, w, 100, j)[0]! - px(out, w, 101, j)[0]!);
    }
    // The first and last columns are neighbours round the back, as close as any two columns.
    expect(seam).toBeLessThan(inner * 3 + h * 4);
  });
});
