import type { MapFeature, MapFile } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import { makeGroup } from "./groups.ts";
import { lockItems, renamedLabel } from "./rowActions.ts";

const marker = (id: string, extra: Record<string, unknown> = {}): MapFeature =>
  ({
    id,
    kind: "marker",
    layer: "l1",
    at: [5, 5],
    entry: null,
    label: id,
    icon: null,
    child: null,
    ...extra,
  }) as MapFeature;

const plain: MapFile = {
  version: 1,
  id: "m8k2x0ac",
  title: "Rows",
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
  layers: [{ id: "l1", name: "Places", visible: true, color: "#2f5d8a" }],
  features: [marker("a"), marker("b"), marker("c")],
};

describe("locking from a row (stage 60)", () => {
  it("locks and unlocks features, groups and images, leaving the others", () => {
    const grouped = makeGroup(plain, ["b", "c"], "g")!.map;
    const locked = lockItems(grouped, ["a", "g", "i1"], true);
    expect(locked.features.find((f) => f.id === "a")!.locked).toBe(true);
    expect(locked.features.find((f) => f.id === "b")!.locked).toBeUndefined();
    expect(locked.groups![0]!.locked).toBe(true);
    expect(locked.images[0]!.locked).toBe(true);

    const open = lockItems(locked, ["a", "g", "i1"], false);
    expect("locked" in open.features.find((f) => f.id === "a")!).toBe(false);
    expect("locked" in open.groups![0]!).toBe(false);
    expect("locked" in open.images[0]!).toBe(false);
  });

  it("gives back the same map when nothing changes", () => {
    expect(lockItems(plain, ["a"], false)).toBe(plain);
    expect(lockItems(plain, ["nothing"], true)).toBe(plain);
  });
});

describe("renaming a feature in its row", () => {
  it("sets its own name, or none when it is the entry's title or nothing", () => {
    const named = marker("a", { label: null, entry: "e1" });
    expect(renamedLabel(named, " Port Velen ", "Velen")).toEqual({ label: "Port Velen" });
    expect(renamedLabel(named, "Velen", "Velen")).toBeNull();
    expect(renamedLabel({ ...named, label: "Old" } as MapFeature, "Velen", "Velen")).toEqual({
      label: null,
    });
    expect(renamedLabel({ ...named, label: "Old" } as MapFeature, "  ", "Velen")).toEqual({
      label: null,
    });
    expect(renamedLabel(marker("x"), "x", null)).toBeNull();
  });

  it("keeps a label's words when nothing is typed", () => {
    const words = { ...marker("w"), kind: "label", label: "Sea of Glass" } as MapFeature;
    expect(renamedLabel(words, "", null)).toBeNull();
    expect(renamedLabel(words, "Glass Sea", null)).toEqual({ label: "Glass Sea" });
  });
});
