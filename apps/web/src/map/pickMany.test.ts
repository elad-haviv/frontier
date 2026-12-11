import type { Shape } from "@frontier/geo";
import type { MapFeature, MapFile } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import { makeGroup } from "./groups.ts";
import { addLassoPoint, boxRing, pickInside } from "./marquee.ts";
import {
  allItems,
  combinePick,
  duplicateItems,
  invertPick,
  itemsOf,
  kindCounts,
  kindWords,
  likeThis,
  likeWays,
  pickableFeatures,
  pickedFeatures,
  setOnAll,
  shared,
  withKind,
} from "./pickMany.ts";

const zone = (id: string, x: number, extra: Record<string, unknown> = {}): MapFeature =>
  ({
    id,
    kind: "zone",
    layer: "realms",
    points: [
      [x, 0],
      [x + 10, 0],
      [x + 10, 10],
      [x, 10],
    ],
    entry: null,
    label: id,
    child: null,
    ...extra,
  }) as MapFeature;
const marker = (id: string, layer = "places", entry: string | null = null): MapFeature => ({
  id,
  kind: "marker",
  layer,
  at: [5, 5],
  entry,
  label: id,
  icon: null,
  child: null,
});
const label = (id: string, extra: Record<string, unknown> = {}): MapFeature =>
  ({
    id,
    kind: "label",
    layer: "places",
    at: [1, 1],
    label: id,
    entry: null,
    child: null,
    ...extra,
  }) as MapFeature;

const plain: MapFile = {
  version: 1,
  id: "m0000000",
  title: "Isles",
  space: { kind: "flat", width: 100, height: 100, scale: null, unit: "km" },
  images: [],
  markerSets: [],
  layers: [
    { id: "realms", name: "Realms", visible: true, color: "#8a5a9e" },
    { id: "places", name: "Places", visible: true, color: "#2f5d8a" },
    { id: "roads", name: "Roads", visible: true, color: "#2f5d8a" },
  ],
  features: [
    zone("calder", 0, { style: "marshyyy" }),
    zone("skerra", 20, { style: "marshyyy" }),
    zone("wyn", 40),
    marker("port", "places", "e1"),
    marker("fort", "places", "e2"),
    marker("inn", "places", "e3"),
    label("sea", { size: 20 }),
  ],
};
const types: Record<string, string> = { e1: "settlement", e2: "fortress", e3: "settlement" };
const typeOf = (e: string) => types[e];
const all = new Set(plain.features.map((f) => f.id));

describe("picking by area (marquee)", () => {
  const shapes: Shape[] = [
    { id: "a", kind: "marker", at: [10, 10] },
    { id: "b", kind: "marker", at: [200, 200] },
    {
      id: "road",
      kind: "path",
      points: [
        [5, 5],
        [60, 5],
      ],
    },
    {
      id: "land",
      kind: "zone",
      points: [
        [-100, -100],
        [500, -100],
        [500, 500],
        [-100, 500],
      ],
    },
  ];

  it("picks what lies wholly inside a box, whichever way it was drawn", () => {
    expect(pickInside(shapes, boxRing({ x: 0, y: 0 }, { x: 50, y: 50 }))).toEqual(["a"]);
    expect(pickInside(shapes, boxRing({ x: 70, y: 70 }, { x: 0, y: 0 }))).toEqual(["a", "road"]);
  });

  it("with touching, picks what crosses the edge, and a zone the box lies in", () => {
    const ring = boxRing({ x: 0, y: 0 }, { x: 50, y: 50 });
    expect(pickInside(shapes, ring, true)).toEqual(["a", "road", "land"]);
  });

  it("takes each feature once, and a loop needs three points", () => {
    const twice: Shape[] = [shapes[0]!, { id: "a", kind: "marker", at: [12, 12] }];
    expect(pickInside(twice, boxRing({ x: 0, y: 0 }, { x: 50, y: 50 }))).toEqual(["a"]);
    expect(
      pickInside(shapes, [
        [0, 0],
        [9, 9],
      ]),
    ).toEqual([]);
  });

  it("thins a lasso's points", () => {
    let points = addLassoPoint([], [0, 0]);
    points = addLassoPoint(points, [1, 1]);
    points = addLassoPoint(points, [10, 0]);
    expect(points).toEqual([
      [0, 0],
      [10, 0],
    ]);
  });
});

describe("what can be picked", () => {
  it("leaves out hidden features, hidden or locked layers, and locked groups", () => {
    const grouped = makeGroup(plain, ["calder", "skerra"], "g")!.map;
    const locked = { ...grouped, groups: [{ ...grouped.groups![0]!, locked: true }] };
    const can = pickableFeatures(locked, new Set(["port"]), new Set(["roads"]));
    expect([...can].sort()).toEqual(["fort", "inn", "sea", "wyn"]);
    expect(pickableFeatures(plain, new Set(["places"]), new Set()).has("fort")).toBe(false);
  });

  it("leaves out a feature locked by itself (stage 60)", () => {
    const one = {
      ...plain,
      features: plain.features.map((f) => (f.id === "fort" ? { ...f, locked: true } : f)),
    };
    expect(pickableFeatures(one, new Set(), new Set()).has("fort")).toBe(false);
    expect(pickableFeatures(one, new Set(), new Set()).has("inn")).toBe(true);
  });

  it("stands a group for its members, only when all of them are found with whole", () => {
    const grouped = makeGroup(plain, ["calder", "skerra"], "g")!.map;
    expect(itemsOf(grouped, ["calder", "port"], all)).toEqual(["g", "port"]);
    expect(itemsOf(grouped, ["calder", "port"], all, true)).toEqual(["port"]);
    expect(itemsOf(grouped, ["calder", "skerra"], all, true)).toEqual(["g"]);
  });

  it("adds, takes away or replaces", () => {
    expect(combinePick(["a", "b"], ["b", "c"], "add")).toEqual(["a", "b", "c"]);
    expect(combinePick(["a", "b"], ["b", "c"], "remove")).toEqual(["a"]);
    expect(combinePick(["a", "b"], ["c"], "replace")).toEqual(["c"]);
  });

  it("selects all, and inverts", () => {
    expect(allItems(plain, all)).toHaveLength(7);
    expect(invertPick(plain, ["calder", "port"], all)).toEqual([
      "skerra",
      "wyn",
      "fort",
      "inn",
      "sea",
    ]);
  });
});

describe("select all like this", () => {
  it("offers a style and a type only where there is one", () => {
    expect(likeWays(plain, "calder", typeOf)).toEqual(["kind", "layer", "style"]);
    expect(likeWays(plain, "wyn", typeOf)).toEqual(["kind", "layer"]);
    expect(likeWays(plain, "port", typeOf)).toEqual(["kind", "layer", "type"]);
  });

  it("picks the same kind, layer, style or type", () => {
    expect(likeThis(plain, "port", "kind", all)).toEqual(["port", "fort", "inn"]);
    expect(likeThis(plain, "port", "layer", all)).toEqual(["port", "fort", "inn", "sea"]);
    expect(likeThis(plain, "calder", "style", all)).toEqual(["calder", "skerra"]);
    expect(likeThis(plain, "port", "type", all, typeOf)).toEqual(["port", "inn"]);
  });
});

describe("the panel for many", () => {
  it("counts by kind, and keeps or leaves out a kind", () => {
    const picked = ["calder", "port", "fort", "sea"];
    expect(kindCounts(plain, picked)).toEqual([
      ["marker", 2],
      ["label", 1],
      ["zone", 1],
    ]);
    expect(kindWords("marker", 2)).toBe("2 markers");
    expect(kindWords("zone", 1)).toBe("1 zone");
    expect(withKind(plain, picked, "marker", true)).toEqual(["port", "fort"]);
    expect(withKind(plain, picked, "marker", false)).toEqual(["calder", "sea"]);
  });

  it("says what they share, Mixed, or nothing", () => {
    const zones = pickedFeatures(plain, ["calder", "skerra", "wyn"]);
    const style = (f: MapFeature) => (f.kind === "zone" ? (f.style ?? "") : undefined);
    expect(shared(zones.slice(0, 2), style)).toBe("marshyyy");
    expect(shared(zones, style)).toBe("mixed");
    expect(shared(pickedFeatures(plain, ["port"]), style)).toBeNull();
  });

  it("moves them all to a layer, a group with its members", () => {
    const grouped = makeGroup(plain, ["calder", "skerra"], "g")!.map;
    const moved = setOnAll(grouped, ["g", "port"], { layer: "roads" });
    expect(moved.groups![0]!.layer).toBe("roads");
    expect(moved.features.filter((f) => f.layer === "roads").map((f) => f.id)).toEqual([
      "calder",
      "skerra",
      "port",
    ]);
    // A member moved alone leaves its group, and a group of one is undone.
    const alone = setOnAll(grouped, ["calder"], { layer: "roads" });
    expect(alone.groups ?? []).toEqual([]);
  });

  it("sets a style, names and a label's look only where they apply", () => {
    const styled = setOnAll(plain, ["wyn", "port"], { zoneStyle: "roadyyyy", nameOnMap: false });
    expect(styled.features.find((f) => f.id === "wyn")).toMatchObject({
      style: "roadyyyy",
      nameOnMap: false,
    });
    expect(styled.features.find((f) => f.id === "port")).toEqual(plain.features[3]);
    const back = setOnAll(styled, ["wyn"], { zoneStyle: null, pathStyle: "x", nameOnMap: true });
    expect(back.features.find((f) => f.id === "wyn")).toEqual(plain.features[2]);
    const big = setOnAll(plain, ["sea", "port"], { size: 30, color: "#112233" });
    expect(big.features.find((f) => f.id === "sea")).toMatchObject({ size: 30, color: "#112233" });
  });

  it("duplicates items, a group with its members, under new ids", () => {
    const grouped = makeGroup(plain, ["calder", "skerra"], "g")!.map;
    let n = 0;
    const done = duplicateItems(grouped, ["g", "port"], () => `copy${n++}`);
    expect(done.items).toEqual(["copy2", "copy3"]);
    expect(done.map.groups!.map((g) => g.id)).toEqual(["g", "copy2"]);
    expect(done.map.features.filter((f) => f.group === "copy2").map((f) => f.id)).toEqual([
      "copy0",
      "copy1",
    ]);
    expect(done.map.features).toHaveLength(grouped.features.length + 3);
  });
});
