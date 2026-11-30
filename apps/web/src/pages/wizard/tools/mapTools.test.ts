import { describe, expect, it } from "vitest";
import { makeBuffer } from "../../../wizard/index.ts";
import { hatchInto, lockColours, ringSize } from "./mapTools.ts";

describe("lock colours", () => {
  it("is white where locked and black elsewhere", () => {
    const c = lockColours(Uint8Array.of(1, 0));
    expect(Array.from(c)).toEqual([255, 255, 255, 255, 0, 0, 0, 255]);
  });
});

describe("hatching", () => {
  it("stripes only the locked, visible pixels, light and dark in turn", () => {
    const w = 16;
    const target = makeBuffer(w, 1);
    const mask = makeBuffer(w, 1);
    for (let x = 0; x < w; x++) {
      target.data.set([100, 100, 100, 255], x * 4);
      mask.data.set([x < 8 ? 255 : 0, 0, 0, 255], x * 4);
    }
    target.data[3] = 0; // not part of the picture (off the globe)
    hatchInto(target, mask, 1);
    const reds = Array.from({ length: w }, (_, x) => target.data[x * 4]!);
    expect(reds[0]).toBe(100); // transparent: untouched
    expect(reds.slice(8).every((v) => v === 100)).toBe(true); // unlocked: untouched
    const stripes = new Set(reds.slice(1, 8));
    expect(stripes.size).toBe(2);
    expect(Math.max(...stripes)).toBeGreaterThan(100);
    expect(Math.min(...stripes)).toBeLessThan(100);
  });
});

describe("the brush ring", () => {
  it("is a circle on the globe and an ellipse that widens toward the poles on the flat map", () => {
    const g = ringSize("globe", 0.2, 300, 0);
    expect(g.rx).toBe(g.ry);
    expect(g.rx).toBeCloseTo(300 * Math.sin(0.2), 6);
    const eq = ringSize("flat", 0.2, 100, 0);
    const high = ringSize("flat", 0.2, 100, 1.2);
    expect(eq.rx).toBeCloseTo(eq.ry, 6);
    expect(high.rx).toBeGreaterThan(high.ry * 2);
    expect(ringSize("flat", 0.2, 100, 1.55).rx).toBeLessThanOrEqual(
      ringSize("flat", 0.2, 100, 1.55).ry * 5,
    );
  });
});
