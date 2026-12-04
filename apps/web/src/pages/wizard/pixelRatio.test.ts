import { describe, expect, it } from "vitest";
import { pixelRatioFor } from "./MapView.tsx";

describe("the pixels the surface map is drawn at", () => {
  const pixels = (w: number, h: number, device: number, detail: number) => {
    const r = pixelRatioFor(w, h, device, detail);
    return w * r * h * r;
  };

  it("keeps the screen's own pixels on a phone, up to 2x", () => {
    expect(pixelRatioFor(390, 350, 3, 0)).toBe(2);
    expect(pixelRatioFor(390, 350, 3, 1)).toBe(2);
    expect(pixelRatioFor(390, 350, 1, 1)).toBe(1);
  });

  it("holds a big dense screen to a budget, about what it always cost (1.5x of a laptop)", () => {
    expect(pixelRatioFor(1600, 1000, 2, 0)).toBeCloseTo(1.5, 5);
    expect(pixels(1600, 1000, 2, 0)).toBeLessThanOrEqual(3_600_000 + 1);
    // 4K-ish: far fewer device pixels per CSS pixel, never below 1.
    expect(pixelRatioFor(3000, 1800, 2, 0)).toBeGreaterThanOrEqual(1);
    expect(pixels(1920, 1080, 2, 0)).toBeLessThanOrEqual(3_700_000);
  });

  it("holds it lower while made-up detail is on (it costs more a pixel), and eases in with the detail", () => {
    expect(pixels(1600, 1000, 2, 1)).toBeLessThanOrEqual(1_800_001);
    let last = Infinity;
    for (let d = 0; d <= 1.0001; d += 0.1) {
      const r = pixelRatioFor(1600, 1000, 2, d);
      expect(r).toBeLessThanOrEqual(last + 1e-9);
      last = r;
    }
    // The old cost at 3200 x 2000 pixels was 6.4 Mpx at the old 2x cap before the change; now 1.8 to 3.6 Mpx.
    expect(pixels(1600, 1000, 2, 0)).toBeLessThan(6_400_000 / 1.7);
  });
});
