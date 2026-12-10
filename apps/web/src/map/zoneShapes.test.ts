import type { MapFeature, MapFile } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import {
  applyZoneOp,
  clipLine,
  pickedShapes,
  splitZone,
  splitZones,
  zoneOp,
  zoneOpReason,
  type ZoneResult,
} from "./zoneShapes.ts";

const square = (x: number, y: number, size: number): [number, number][] => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
];
const zone = (id: string, points: [number, number][], extra: Record<string, unknown> = {}) =>
  ({
    id,
    kind: "zone",
    layer: "realms",
    points,
    entry: null,
    label: id,
    child: null,
    ...extra,
  }) as MapFeature;
const path = (id: string, points: [number, number][], extra: Record<string, unknown> = {}) =>
  ({
    id,
    kind: "path",
    layer: "realms",
    points,
    entry: null,
    label: id,
    child: null,
    ...extra,
  }) as MapFeature;

const mapOf = (features: MapFeature[], kind: "flat" | "sphere" = "flat"): MapFile => ({
  version: 1,
  id: "m0000000",
  title: "Isles",
  space:
    kind === "flat"
      ? { kind: "flat", width: 100, height: 100, scale: null, unit: "km" }
      : { kind: "sphere", radius: 6371, unit: "km" },
  images: [],
  markerSets: [],
  layers: [{ id: "realms", name: "Realms", visible: true, color: "#8a5a9e" }],
  features,
});
const nameOf = (f: MapFeature) => f.label ?? f.id;
let n = 0;
const newId = () => `new${n++}`;
const areaOf = (ring: [number, number][]) => {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j]![0] + ring[i]![0]) * (ring[j]![1] - ring[i]![1]);
  }
  return Math.abs(a / 2);
};

const forest = zone("forest", square(0, 0, 40));
const lake = zone("lake", square(10, 10, 10));
const east = zone("east", square(30, 0, 40));
const far = zone("far", square(60, 60, 10));

describe("why a tool cannot be used", () => {
  it("asks for enough zones, or a zone and paths", () => {
    const m = mapOf([forest, lake]);
    expect(zoneOpReason(m, pickedShapes([forest]), "merge", nameOf)).toBe("Pick two or more zones");
    expect(zoneOpReason(m, pickedShapes([forest]), "cut", nameOf)).toMatch(/zone and paths/);
    expect(zoneOpReason(m, pickedShapes([]), "cut", nameOf)).toBe("Pick a zone");
    expect(zoneOpReason(m, pickedShapes([forest, lake]), "cut", nameOf)).toBeNull();
  });

  it("refuses a zone that changes over time, and one too large for a globe", () => {
    const later = zone("later", square(0, 0, 5), { shapes: [{ id: "s1", from: "x", points: [] }] });
    expect(
      zoneOpReason(mapOf([forest, later]), pickedShapes([forest, later]), "merge", nameOf),
    ).toBe("Later changes shape over time");
    const huge = zone("huge", square(-100, -10, 200));
    const small = zone("small", square(0, 0, 5));
    expect(
      zoneOpReason(mapOf([huge, small], "sphere"), pickedShapes([huge, small]), "merge", nameOf),
    ).toMatch(/too large/);
  });
});

describe("merge, cut away and keep the overlap", () => {
  it("merges overlapping zones into the first, taking the rest", () => {
    const m = mapOf([forest, east]);
    const r = zoneOp(m, pickedShapes([forest, east]), "merge", nameOf) as ZoneResult;
    expect(r.removed).toEqual(["east"]);
    expect(r.parts).toBe(1);
    expect(areaOf(r.first!.points as [number, number][])).toBeCloseTo(40 * 40 * 2 - 10 * 40);
    const done = applyZoneOp(m, r, { parts: "one", newId, nameOf });
    expect(done.map.features.map((f) => f.id)).toEqual(["forest"]);
  });

  it("cuts a lake out of a forest as a hole, and the lake stays", () => {
    const m = mapOf([forest, lake]);
    const r = zoneOp(m, pickedShapes([forest, lake]), "cut", nameOf) as ZoneResult;
    expect(r.removed).toEqual([]);
    const done = applyZoneOp(m, r, { parts: "one", newId, nameOf });
    const cut = done.map.features.find((f) => f.id === "forest") as Extract<
      MapFeature,
      { kind: "zone" }
    >;
    expect(cut.rings).toHaveLength(1);
    expect(areaOf(cut.rings![0]! as [number, number][])).toBeCloseTo(100);
    expect(done.map.features.some((f) => f.id === "lake")).toBe(true);
  });

  it("keeps only the overlap, and says when there is none", () => {
    const r = zoneOp(
      mapOf([forest, east]),
      pickedShapes([forest, east]),
      "overlap",
      nameOf,
    ) as ZoneResult;
    expect(areaOf(r.first!.points as [number, number][])).toBeCloseTo(10 * 40);
    expect(zoneOp(mapOf([forest, far]), pickedShapes([forest, far]), "overlap", nameOf)).toBe(
      "They do not overlap",
    );
    expect(zoneOp(mapOf([lake, forest]), pickedShapes([lake, forest]), "cut", nameOf)).toBe(
      "Nothing would be left of lake",
    );
  });

  it("merges distant zones as one with two parts, or as two zones", () => {
    const m = mapOf([forest, far]);
    const r = zoneOp(m, pickedShapes([forest, far]), "merge", nameOf) as ZoneResult;
    expect(r.parts).toBe(2);
    const one = applyZoneOp(m, r, { parts: "one", newId, nameOf });
    expect(one.map.features).toHaveLength(1);
    expect((one.map.features[0] as { rings?: unknown[] }).rings).toHaveLength(1);
    const two = applyZoneOp(m, r, { parts: "split", newId, nameOf });
    expect(two.map.features).toHaveLength(2);
    expect(two.map.features[1]!.label).toBe("forest 2");
    expect((two.map.features[0] as { rings?: unknown[] }).rings).toBeUndefined();
  });

  it("works across the 180th meridian on a globe", () => {
    const west = zone("west", [
      [170, 0],
      [179, 0],
      [179, 10],
      [170, 10],
    ]);
    const over = zone("over", [
      [175, 0],
      [-175, 0],
      [-175, 10],
      [175, 10],
    ]);
    const m = mapOf([west, over], "sphere");
    const r = zoneOp(m, pickedShapes([west, over]), "merge", nameOf) as ZoneResult;
    expect(r.parts).toBe(1);
    for (const [lon] of r.first!.points) expect(Math.abs(lon)).toBeLessThanOrEqual(180);
    expect(r.first!.points.some(([lon]) => lon < 0)).toBe(true);
  });
});

describe("paths with a zone", () => {
  it("clips a line to the inside or the outside of a shape", () => {
    const shape = [[square(0, 0, 10)]];
    const line: [number, number][] = [
      [-5, 5],
      [15, 5],
    ];
    expect(clipLine(line, shape, true)).toEqual([
      [
        [0, 5],
        [10, 5],
      ],
    ]);
    expect(clipLine(line, shape, false)).toHaveLength(2);
  });

  it("cuts a road at a coast: the outside piece keeps the road, the other is a copy", () => {
    const road = path(
      "road",
      [
        [-20, 20],
        [60, 20],
      ],
      { startOn: "other" },
    );
    const other = path("other", [
      [-30, 20],
      [-20, 20],
    ]);
    const m = mapOf([forest, road, other]);
    const r = zoneOp(m, pickedShapes([forest, road]), "cut", nameOf) as ZoneResult;
    expect(r.first).toBeNull();
    const done = applyZoneOp(m, r, { parts: "one", newId, nameOf });
    const pieces = done.map.features.filter((f) => f.kind === "path" && f.id !== "other");
    expect(pieces).toHaveLength(2);
    expect(pieces[0]).toMatchObject({
      id: "road",
      points: [
        [-20, 20],
        [0, 20],
      ],
      startOn: "other",
    });
    expect((pieces[1] as { endOn?: string }).endOn).toBeUndefined();
  });

  it("keeps the overlap of a path, and drops joins to corners that are gone", () => {
    const road = path("road", [
      [-20, 20],
      [60, 20],
    ]);
    const spur = path(
      "spur",
      [
        [60, 20],
        [60, 50],
      ],
      { startOn: "road" },
    );
    const m = mapOf([forest, road, spur]);
    const r = zoneOp(m, pickedShapes([forest, road]), "overlap", nameOf) as ZoneResult;
    const done = applyZoneOp(m, r, { parts: "one", newId, nameOf });
    expect(done.map.features.find((f) => f.id === "road")).toMatchObject({
      points: [
        [0, 20],
        [40, 20],
      ],
    });
    expect(done.dropped).toBe(1);
    expect((done.map.features.find((f) => f.id === "spur") as { startOn?: string }).startOn).toBe(
      undefined,
    );
  });
});

describe("split with a line", () => {
  it("cuts a zone in two; the larger keeps it, the other is named … 2", () => {
    const m = mapOf([forest]);
    const done = splitZone(
      m,
      forest as never,
      [
        [10, -5],
        [10, 45],
      ],
      { newId: () => "half", nameOf },
    );
    if (typeof done === "string") throw new Error(done);
    expect(done.made).toBe("half");
    const [kept, copy] = done.map.features;
    expect(kept!.id).toBe("forest");
    expect(areaOf((kept as { points: [number, number][] }).points)).toBeCloseTo(30 * 40);
    expect(copy!.label).toBe("forest 2");
    expect(areaOf((copy as { points: [number, number][] }).points)).toBeCloseTo(10 * 40);
  });

  it("follows a bent line, and says when the line does not cross", () => {
    const m = mapOf([forest]);
    const bent = splitZone(
      m,
      forest as never,
      [
        [-5, 10],
        [20, 10],
        [20, 45],
      ],
      { newId: () => "corner", nameOf },
    );
    if (typeof bent === "string") throw new Error(bent);
    const areas = bent.map.features.map((f) =>
      areaOf((f as { points: [number, number][] }).points),
    );
    expect(areas.sort((a, b) => a - b)).toEqual([600, 1000]);
    expect(
      splitZone(
        m,
        forest as never,
        [
          [50, 50],
          [60, 60],
        ],
        { newId, nameOf },
      ),
    ).toMatch(/cross/);
  });

  it("cuts every zone the line crosses, and leaves the others", () => {
    const left = zone("left", square(0, 0, 20));
    const right = zone("right", square(30, 0, 20));
    const far = zone("far", square(0, 100, 20));
    const m = mapOf([left, right, far]);
    let n = 0;
    const done = splitZones(
      m,
      [left, right, far] as never,
      [
        [-5, 10],
        [55, 10],
      ],
      { newId: () => `piece${++n}`, nameOf },
    );
    if (typeof done === "string") throw new Error(done);
    expect(done.cut).toEqual(["left", "right"]);
    expect(done.made).toEqual(["piece1", "piece2"]);
    expect(done.map.features.map((f) => f.id)).toEqual([
      "left",
      "piece1",
      "right",
      "piece2",
      "far",
    ]);
    expect(
      splitZones(
        m,
        [far] as never,
        [
          [0, 0],
          [5, 5],
        ],
        { newId, nameOf },
      ),
    ).toMatch(/cross/);
    expect(
      splitZones(
        m,
        [left, far] as never,
        [
          [50, 50],
          [60, 60],
        ],
        { newId, nameOf },
      ),
    ).toBe("Draw a line across a zone");
  });
});
