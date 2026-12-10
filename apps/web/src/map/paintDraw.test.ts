import type { MapFeature, MapFile } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import { maskZones, paintKey } from "./paintDraw.ts";

const zone = (id: string, layer: string): MapFeature => ({
  id,
  kind: "zone",
  layer,
  points: [
    [0, 0],
    [10, 0],
    [10, 10],
  ],
  entry: null,
  label: null,
  child: null,
});
const map = {
  features: [zone("a", "l1"), zone("b", "l1"), zone("c", "l2")],
} as unknown as MapFile;

describe("paint drawing (stage 56)", () => {
  it("masks by the zones named and by the zones of the layers named, if shown", () => {
    expect(maskZones(map, ["c"], new Set()).map((f) => f.id)).toEqual(["c"]);
    expect(maskZones(map, ["l1"], new Set()).map((f) => f.id)).toEqual(["a", "b"]);
    expect(maskZones(map, ["l1", "c"], new Set(["b", "l2"])).map((f) => f.id)).toEqual(["a"]);
  });

  it("makes paint again only when the paint or its frame's shape changes", () => {
    const flat = { kind: "flat" as const, width: 100, height: 100 };
    const paint = { kind: "colour" as const, colour: "#123456" };
    const at = (extent: [number, number, number, number]) =>
      paintKey({ id: "p", name: "", path: "", visible: true, extent, paint }, flat as never);
    expect(at([0, 0, 100, 50])).toBe(at([10, 10, 210, 110]));
    expect(at([0, 0, 100, 50])).not.toBe(at([0, 0, 100, 100]));
  });
});
