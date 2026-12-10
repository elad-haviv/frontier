import type { Position } from "@frontier/geo";
import type { MapFeature, MapFile } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import {
  addBetween,
  allPoints,
  deletePoints,
  deleteReason,
  type Drawn,
  framePlaces,
  lineEnds,
  parseKey,
  pointKey,
  reshapeMap,
} from "./reshape.ts";

const square = (x: number): Position[] => [
  [x, 0],
  [x + 10, 0],
  [x + 10, 10],
  [x, 10],
];
const zone = (id: string, x: number, extra: Record<string, unknown> = {}): MapFeature =>
  ({
    id,
    kind: "zone",
    layer: "realms",
    points: square(x),
    entry: null,
    label: id,
    child: null,
    ...extra,
  }) as MapFeature;
const path: MapFeature = {
  id: "road",
  kind: "path",
  layer: "realms",
  points: [
    [0, 0],
    [10, 0],
  ],
  entry: null,
  label: "Road",
  child: null,
} as MapFeature;
const marker: MapFeature = {
  id: "port",
  kind: "marker",
  layer: "realms",
  at: [5, 5],
  entry: null,
  label: "Port",
  icon: null,
  child: null,
};

const mapOf = (features: MapFeature[]): MapFile => ({
  version: 1,
  id: "m0000000",
  title: "Isles",
  space: { kind: "flat", width: 100, height: 100, scale: null, unit: "km" },
  images: [],
  markerSets: [],
  layers: [{ id: "realms", name: "Realms", visible: true, color: "#8a5a9e" }],
  features,
});
const drawnOf = (map: MapFile) =>
  new Map<string, Drawn>(map.features.map((f) => [f.id, { feature: f, shape: null }]));
const byId = (map: MapFile, id: string) => map.features.find((f) => f.id === id)!;
const pointsOf = (map: MapFile, id: string) => (byId(map, id) as { points: Position[] }).points;
const shift = (p: Position): Position => [p[0] + 1, p[1] + 2];
const keys = (...k: [string, number, number][]) =>
  new Set(k.map(([feature, ring, index]) => pointKey({ feature, ring, index })));

describe("points by key", () => {
  it("reads a key back", () => {
    expect(parseKey(pointKey({ feature: "a:b", ring: 2, index: 7 }))).toEqual({
      feature: "a:b",
      ring: 2,
      index: 7,
    });
  });

  it("lists every point of a zone, holes too, and a line's two ends", () => {
    const holed = zone("isle", 0, { rings: [square(2).map(([x, y]) => [x / 2, y / 2])] });
    const map = mapOf([holed]);
    expect(allPoints(drawnOf(map), map, ["isle"])).toHaveLength(8);
    expect(lineEnds(drawnOf(map), map, "isle", 0, 3)).toEqual(["isle:0:3", "isle:0:0"]);
    expect(lineEnds(drawnOf(map), map, "gone", 0, 3)).toEqual([]);
  });
});

describe("the frame's places", () => {
  it("goes round whole features, or only the points picked", () => {
    const map = mapOf([zone("isle", 0), marker]);
    const d = drawnOf(map);
    expect(framePlaces(d, map, { whole: ["isle", "port"], points: new Set() })).toHaveLength(5);
    expect(framePlaces(d, map, { whole: [], points: keys(["isle", 0, 1]) })).toEqual([[10, 0]]);
  });
});

describe("reshaping", () => {
  it("moves whole features, markers by their place", () => {
    const map = mapOf([zone("isle", 0), marker, path]);
    const next = reshapeMap(
      map,
      drawnOf(map),
      { whole: ["isle", "port"], points: new Set() },
      shift,
    );
    expect(pointsOf(next, "isle")[0]).toEqual([1, 2]);
    expect((byId(next, "port") as { at: Position }).at).toEqual([6, 7]);
    expect(pointsOf(next, "road")).toEqual(pointsOf(map, "road"));
  });

  it("moves a zone's holes with it", () => {
    const map = mapOf([zone("isle", 0, { rings: [square(3)] })]);
    const next = reshapeMap(map, drawnOf(map), { whole: ["isle"], points: new Set() }, shift);
    expect((byId(next, "isle") as { rings: Position[][] }).rings[0]![0]).toEqual([4, 2]);
  });

  it("moves only the picked points, a hole's too", () => {
    const map = mapOf([zone("isle", 0, { rings: [square(3)] })]);
    const picked = { whole: [], points: keys(["isle", 0, 1], ["isle", 1, 0]) };
    const next = reshapeMap(map, drawnOf(map), picked, shift);
    expect(pointsOf(next, "isle")).toEqual([
      [0, 0],
      [11, 2],
      [10, 10],
      [0, 10],
    ]);
    expect((byId(next, "isle") as { rings: Position[][] }).rings[0]![0]).toEqual([4, 2]);
  });

  it("pulls the neighbours within reach, less the further they are", () => {
    const line: MapFeature = {
      ...path,
      points: [
        [0, 0],
        [1, 0],
        [2, 0],
        [9, 0],
      ],
    } as MapFeature;
    const map = mapOf([line]);
    const distance = (a: Position, b: Position) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const next = reshapeMap(
      map,
      drawnOf(map),
      { whole: [], points: keys(["road", 0, 0]) },
      (p) => [p[0], p[1] + 10],
      { reach: 4, distance },
    );
    const ys = pointsOf(next, "road").map((p) => p[1]);
    expect(ys[0]).toBe(10);
    expect(ys[1]).toBeGreaterThan(ys[2]!);
    expect(ys[2]).toBeGreaterThan(0);
    expect(ys[3]).toBe(0);
  });

  it("writes into the shape on screen", () => {
    const later = {
      ...zone("isle", 0),
      shapes: [{ id: "s2", from: { year: 10 }, points: square(50) }],
    } as unknown as MapFeature;
    const map = mapOf([later]);
    const drawn = new Map<string, Drawn>([
      ["isle", { feature: { ...later, points: square(50) } as MapFeature, shape: "s2" }],
    ]);
    const next = reshapeMap(map, drawn, { whole: ["isle"], points: new Set() }, shift);
    const f = byId(next, "isle") as unknown as {
      points: Position[];
      shapes: { points: Position[] }[];
    };
    expect(f.points).toEqual(square(0));
    expect(f.shapes[0]!.points[0]).toEqual([51, 2]);
  });

  it("changes nothing when nothing is there", () => {
    const map = mapOf([zone("isle", 0)]);
    expect(reshapeMap(map, drawnOf(map), { whole: ["gone"], points: new Set() }, shift)).toBe(map);
  });
});

describe("deleting points", () => {
  it("takes the picked points away", () => {
    const five = zone("isle", 0, { points: [...square(0), [5, 15]] });
    const map = mapOf([five]);
    const next = deletePoints(map, drawnOf(map), keys(["isle", 0, 4], ["isle", 0, 0]))!;
    expect(pointsOf(next, "isle")).toEqual(square(0).slice(1));
  });

  it("says why when a shape would have too few", () => {
    const map = mapOf([zone("isle", 0), path]);
    const d = drawnOf(map);
    const titleOf = (f: MapFeature) => (f as { label: string }).label;
    expect(deleteReason(d, map, new Set(), titleOf)).toBe("Pick a point first");
    expect(deleteReason(d, map, keys(["isle", 0, 0], ["isle", 0, 1]), titleOf)).toMatch(
      /isle would have too few points: a zone keeps at least 3/,
    );
    expect(deleteReason(d, map, keys(["road", 0, 0]), titleOf)).toMatch(/at least 2/);
    expect(deleteReason(d, map, keys(["isle", 0, 0]), titleOf)).toBeNull();
    expect(deletePoints(map, d, keys(["road", 0, 0]))).toBeNull();
  });
});

describe("adding points between", () => {
  it("puts a point in the middle of each picked line, round a zone too", () => {
    const map = mapOf([zone("isle", 0)]);
    const done = addBetween(
      map,
      drawnOf(map),
      keys(["isle", 0, 3], ["isle", 0, 0], ["isle", 0, 1]),
    )!;
    expect(pointsOf(done.map, "isle")).toEqual([
      [0, 0],
      [5, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 5],
    ]);
    expect([...done.points].sort()).toEqual(
      ["isle:0:0", "isle:0:1", "isle:0:2", "isle:0:4", "isle:0:5"].sort(),
    );
  });

  it("does nothing without two picked neighbours", () => {
    const map = mapOf([zone("isle", 0)]);
    expect(addBetween(map, drawnOf(map), keys(["isle", 0, 0], ["isle", 0, 2]))).toBeNull();
  });

  it("takes the shorter way round on a sphere", () => {
    const line = {
      ...path,
      points: [
        [179, 0],
        [-179, 0],
      ],
    } as MapFeature;
    const map = {
      ...mapOf([line]),
      space: { kind: "sphere", radius: null, unit: "km" },
    } as MapFile;
    const done = addBetween(map, drawnOf(map), keys(["road", 0, 0], ["road", 0, 1]))!;
    expect(pointsOf(done.map, "road")[1]).toEqual([180, 0]);
  });
});
