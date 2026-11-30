import { describe, expect, it } from "vitest";
import { makeGrid } from "../../wizard/index.ts";
import type { Frame } from "../../wizard/engine/index.ts";
import { iceHoldsM } from "./viewModel.ts";

describe("what the ice holds back", () => {
  const n = 12;
  const g = makeGrid(n);
  const frame = (thick: number): Frame => {
    const h = new Float32Array(g.count);
    const ice = new Float32Array(g.count);
    for (let i = 0; i < g.count; i++) {
      // Land on the north half, sea on the south half, with ice on the land.
      if (g.y[i]! > 0) {
        h[i] = 200;
        ice[i] = thick;
      } else h[i] = -2000;
    }
    return {
      n,
      version: "v",
      rasters: { "height.v0": h, "climate.ice.thickness": ice },
      features: [],
    };
  };

  it("is the ice's volume as water spread over the sea, and null before the climate is built", () => {
    expect(iceHoldsM(null, 0)).toBeNull();
    expect(iceHoldsM({ n, version: "v", rasters: {}, features: [] }, 0)).toBeNull();
    // 1,000 m of ice on half the globe over the other half: about 917 m of sea level.
    expect(iceHoldsM(frame(1000), 0)).toBeGreaterThan(850);
    expect(iceHoldsM(frame(1000), 0)).toBeLessThan(980);
    expect(iceHoldsM(frame(0), 0)).toBe(0);
  });

  it("counts a higher sea as a bigger sea, so the ice holds back less of it", () => {
    const f = frame(1000);
    expect(iceHoldsM(f, 500)).toBeLessThanOrEqual(iceHoldsM(f, 0)!);
  });
});
