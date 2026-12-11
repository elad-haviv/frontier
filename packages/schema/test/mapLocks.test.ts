import { describe, expect, it } from "vitest";
import {
  featureLocked,
  imageLocked,
  type MapFeature,
  type MapFile,
  parseMap,
  serialiseMap,
} from "../src/index.js";

const zone = (id: string, extra: Record<string, unknown> = {}): MapFeature =>
  ({
    id,
    kind: "zone",
    layer: "l1",
    points: [
      [0, 0],
      [10, 0],
      [10, 10],
    ],
    entry: null,
    label: id,
    child: null,
    ...extra,
  }) as MapFeature;

const base: MapFile = {
  version: 1,
  id: "m8k2x0ab",
  title: "Locks",
  space: { kind: "flat", width: 100, height: 100, scale: null, unit: "km" },
  images: [
    {
      id: "i1",
      name: "Picture",
      path: "a.png",
      extent: [0, 0, 100, 100],
      visible: true,
      layer: "l1",
    },
  ],
  markerSets: [],
  layers: [
    { id: "l1", name: "Realms", visible: true, color: "#8a5a9e" },
    { id: "l2", name: "Inner", visible: true, color: "#2f5d8a", parent: "l1" },
  ],
  features: [zone("a"), zone("b", { layer: "l2" })],
};
const read = (text: string) => {
  const parsed = parseMap(text);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.map;
};

describe("a lock on one feature or image (stage 60)", () => {
  it("leaves a map without locks byte for byte as it was, and writes a lock last", () => {
    const text = serialiseMap(base);
    expect(text).not.toContain("locked");
    const off = {
      ...base,
      features: base.features.map((f) => ({ ...f, locked: false })),
      images: base.images.map((i) => ({ ...i, locked: false })),
    };
    expect(serialiseMap(off)).toBe(text);

    const on = {
      ...base,
      features: [{ ...base.features[0]!, locked: true }, base.features[1]!],
      images: [{ ...base.images[0]!, locked: true }],
    };
    const written = serialiseMap(on);
    const back = read(written);
    expect(back.features[0]!.locked).toBe(true);
    expect(back.features[1]!.locked).toBeUndefined();
    expect(back.images[0]!.locked).toBe(true);
    // Written after the keys a file had before, so older files keep their bytes.
    const feature = written.slice(written.indexOf('"features"'));
    expect(feature.indexOf('"locked"')).toBeGreaterThan(feature.indexOf('"child"'));
    expect(serialiseMap(back)).toBe(written);
  });

  it("counts a feature locked by itself, its group, or a layer it is inside", () => {
    expect(featureLocked(base, base.features[0]!)).toBe(false);
    expect(featureLocked(base, { ...base.features[0]!, locked: true })).toBe(true);
    const lockedOuter = {
      ...base,
      layers: [{ ...base.layers[0]!, locked: true }, base.layers[1]!],
    };
    expect(featureLocked(lockedOuter, base.features[1]!)).toBe(true);
    const grouped = {
      ...base,
      groups: [{ id: "g1", layer: "l1", label: null, entry: null, locked: true }],
    };
    expect(featureLocked(grouped, { ...base.features[0]!, group: "g1" })).toBe(true);
    expect(imageLocked(base.images[0]!, new Set())).toBe(false);
    expect(imageLocked(base.images[0]!, new Set(["l1"]))).toBe(true);
    expect(imageLocked({ ...base.images[0]!, locked: true }, new Set())).toBe(true);
  });
});
