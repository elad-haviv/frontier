import type { MapFeature } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import { middleOf } from "./place.ts";

const base = { layer: "l1", entry: null, label: null, child: null, span: null, group: null };

describe("the place a feature is asked about", () => {
  it("lies inside a bent zone, not on what its average corner falls on", () => {
    // A U open at the bottom: the average of its corners lies in the gap between the arms.
    const u = {
      ...base,
      id: "u",
      kind: "zone",
      points: [
        [0, 0],
        [30, 0],
        [30, 80],
        [70, 80],
        [70, 0],
        [100, 0],
        [100, 100],
        [0, 100],
      ],
      style: null,
    } as unknown as MapFeature;
    const at = middleOf(u);
    expect(at[1]).toBeGreaterThan(80);
    expect(at[1]).toBeLessThan(100);
  });

  it("lies on a path", () => {
    const path = {
      ...base,
      id: "p",
      kind: "path",
      points: [
        [0, 0],
        [10, 10],
        [20, 0],
      ],
      style: null,
    } as unknown as MapFeature;
    expect(middleOf(path)).toEqual([10, 10]);
  });
});
