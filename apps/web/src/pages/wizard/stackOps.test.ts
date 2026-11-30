import { describe, expect, it } from "vitest";
import { NOISE_PRESETS, layer } from "../../wizard/index.ts";
import {
  addLayer,
  changeLayer,
  maskChoiceOf,
  maskFor,
  moveLayer,
  removeLayer,
  withIds,
} from "./stackOps.ts";

const abc = ["perlin", "ridged", "voronoi"].map((kind, i) =>
  layer({ kind: kind as "perlin", id: `l${i}` }),
);

describe("noise stack editing", () => {
  it("adds a layer with an id of its own", () => {
    const out = addLayer(abc);
    expect(out).toHaveLength(4);
    expect(new Set(out.map((l) => l.id)).size).toBe(4);
    expect(abc).toHaveLength(3);
  });
  it("removes and moves layers, and ignores moves off the ends", () => {
    expect(removeLayer(abc, 1).map((l) => l.id)).toEqual(["l0", "l2"]);
    expect(moveLayer(abc, 0, 1).map((l) => l.id)).toEqual(["l1", "l0", "l2"]);
    expect(moveLayer(abc, 2, -2).map((l) => l.id)).toEqual(["l2", "l0", "l1"]);
    expect(moveLayer(abc, 0, -1).map((l) => l.id)).toEqual(["l0", "l1", "l2"]);
  });
  it("changes one layer and leaves the others the same objects", () => {
    const out = changeLayer(abc, 1, { strength: 0.2 });
    expect(out[1]!.strength).toBe(0.2);
    expect(out[0]).toBe(abc[0]);
  });
  it("gives ids to a preset's layers", () => {
    const out = withIds(NOISE_PRESETS[0]!.stack);
    expect(out.every((l) => l.id !== "")).toBe(true);
  });
  it("turns mask choices into masks and back", () => {
    expect(maskFor("none", null)).toBeNull();
    expect(maskChoiceOf(maskFor("lat", null))).toBe("lat");
    expect(maskChoiceOf(maskFor("poles", null))).toBe("poles");
  });
});
