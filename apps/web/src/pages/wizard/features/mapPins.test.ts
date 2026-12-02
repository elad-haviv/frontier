import { describe, expect, it } from "vitest";
import {
  type PinPoint,
  chooseLabels,
  dotColour,
  iconPins,
  limbState,
  labelRank,
  pressOutcome,
} from "./mapPins.ts";

const base = { pinId: null, moved: false, dragging: null, placing: false, selected: null };

describe("what a press on the map does", () => {
  it("picks the pin that was clicked, and puts the pick down on a bare click", () => {
    expect(pressOutcome({ ...base, pinId: "a" })).toEqual({ kind: "pick", id: "a" });
    expect(pressOutcome({ ...base, selected: "a" })).toEqual({ kind: "unpick" });
    expect(pressOutcome(base)).toEqual({ kind: "none" });
  });

  it("moves the dragged pin, and a drag of the map does nothing", () => {
    expect(pressOutcome({ ...base, pinId: "a", moved: true, dragging: "a" })).toEqual({
      kind: "move",
      id: "a",
    });
    expect(pressOutcome({ ...base, moved: true })).toEqual({ kind: "none" });
  });

  it("while placing, a click on the bare map adds a place", () => {
    expect(pressOutcome({ ...base, placing: true })).toEqual({ kind: "place" });
    expect(pressOutcome({ ...base, placing: true, selected: "a" })).toEqual({ kind: "place" });
  });

  it("while placing, a click on a pin, the picked one too, adds a place and picks nothing", () => {
    expect(pressOutcome({ ...base, placing: true, pinId: "b" })).toEqual({ kind: "place" });
    expect(pressOutcome({ ...base, placing: true, pinId: "a", selected: "a" })).toEqual({
      kind: "place",
    });
  });

  it("while placing, the picked pin is not dragged away", () => {
    expect(
      pressOutcome({ ...base, placing: true, pinId: "a", selected: "a", moved: true }),
    ).toEqual({ kind: "none" });
  });
});

describe("which names are written on the map", () => {
  const box = (id: string, x: number, rank: number, extra = {}) => ({
    id,
    x,
    y: 10,
    w: 40,
    h: 12,
    rank,
    ...extra,
  });

  it("ranks capitals before cities, ranges, lakes, the rest, towns, hamlets and springs", () => {
    const r = (kind: string, size?: string) => labelRank(kind, size ? { size } : {});
    expect([
      r("settlement", "capital"),
      r("settlement", "city"),
      r("range"),
      r("lake"),
      r("waterfall"),
      r("settlement", "town"),
      r("settlement", "hamlet"),
      r("spring"),
    ]).toEqual([0, 1, 2, 3, 4, 4, 5, 6]);
    // The old size is gone: it ranks as a hamlet, not as a capital.
    expect(r("settlement", "capital-candidate")).toBe(5);
  });

  it("writes a ruin after the places that stand, and a holy site with the rest", () => {
    expect(labelRank("settlement", { size: "city", ruin: true })).toBe(5);
    expect(labelRank("holy-site", {})).toBe(4);
  });

  it("ranks natural wonders with the ranges, the great landforms with the lakes, and resource deposits as small names", () => {
    expect(labelRank("wonder", {})).toBe(labelRank("range", {}));
    for (const k of ["glacier", "canyon", "floodplain", "badlands", "oasis"]) {
      expect(labelRank(k, {}), k).toBe(labelRank("lake", {}));
    }
    for (const k of [
      "ore-deposit",
      "coal-field",
      "oil-field",
      "salt-flat",
      "quarry",
      "fishing-ground",
    ]) {
      expect(labelRank(k, {}), k).toBe(5);
    }
  });

  it("writes the more important of two names that overlap, whatever the order they come in", () => {
    const chosen = chooseLabels([box("falls", 0, 4), box("capital", 20, 0)], 1);
    expect([...chosen]).toEqual(["capital"]);
    expect([...chooseLabels([box("a", 0, 1), box("b", 100, 4)], 1)].sort()).toEqual(["a", "b"]);
  });

  it("always writes the picked one, and holds small names back until zoomed in", () => {
    expect(chooseLabels([box("hamlet", 0, 5, { small: true })], 1).size).toBe(0);
    expect(chooseLabels([box("hamlet", 0, 5, { small: true })], 2).size).toBe(1);
    const chosen = chooseLabels([box("capital", 0, 0), box("picked", 10, 4, { must: true })], 1);
    expect(chosen.has("picked")).toBe(true);
    expect(chosen.has("capital")).toBe(false);
  });
});

describe("which places are icons with a marker set", () => {
  const pin = (id: string, place: PinPoint["place"], more: Partial<PinPoint> = {}): PinPoint => ({
    id,
    kind: "settlement",
    position: [0, 0, 1],
    label: id,
    named: true,
    user: false,
    locked: false,
    movable: true,
    rank: 4,
    ...(place ? { place } : {}),
    ...more,
  });
  const reach = { size: 22, gap: 2 };

  it("places capitals, cities, towns and ports before the rest, and the rest become dots", () => {
    const icons = iconPins(
      [
        { p: pin("hamlet", "hamlet"), x: 0, y: 0 },
        { p: pin("town", "town"), x: 10, y: 0 },
        { p: pin("village", "village"), x: 60, y: 0 },
        { p: pin("port", "port"), x: 70, y: 0 },
        { p: pin("city", "city"), x: 120, y: 0 },
        { p: pin("capital", "capital"), x: 130, y: 0 },
      ],
      reach,
    );
    expect([...icons].sort()).toEqual(["capital", "port", "town"]);
  });

  it("a place the author brought always has its icon, given or inferred, even beside a capital", () => {
    const spots = [
      { p: pin("capital", "capital"), x: 0, y: 0 },
      { p: pin("given", "hamlet", { brought: "given" }), x: 6, y: 0 },
      { p: pin("inferred", "hamlet", { brought: "inferred" }), x: 12, y: 0 },
    ];
    const icons = iconPins(spots, reach);
    expect(icons.has("given")).toBe(true);
    expect(icons.has("inferred")).toBe(true);
    expect(icons.has("capital")).toBe(false);
    // Handed in the other way round, the answer is the same.
    expect([...iconPins([...spots].reverse(), reach)].sort()).toEqual([...icons].sort());
  });

  it("a dot keeps its kind's colour, and a ruin is grey", () => {
    expect(dotColour({ kind: "settlement" })).toBe("#e8a35c");
    expect(dotColour({ kind: "holy-site" })).toBe("#c9a6f0");
    expect(dotColour({ kind: "ore-deposit" })).toBe("#c9a0e0");
    expect(dotColour({ kind: "settlement", ruin: true })).toBe("#a49d8f");
  });
});

describe("a place near the edge of the globe", () => {
  // The view looks straight at the point on the equator at longitude 0: (0, 0, 1).
  const globe = { lat: 0, lon: 0 };
  const at = (deg: number): [number, number, number] => [
    Math.sin((deg * Math.PI) / 180),
    0,
    Math.cos((deg * Math.PI) / 180),
  ];

  it("keeps its icon up to about 60 degrees from the middle of the view", () => {
    expect(limbState(at(0), globe)).toBe("icon");
    expect(limbState(at(59), globe)).toBe("icon");
    expect(limbState(at(-59), globe)).toBe("icon");
  });

  it("is a dot beyond that, and is left out past about 84 degrees", () => {
    expect(limbState(at(61), globe)).toBe("dot");
    expect(limbState(at(83), globe)).toBe("dot");
    expect(limbState(at(85), globe)).toBe("hidden");
    expect(limbState(at(120), globe)).toBe("hidden");
  });

  it("is measured from where the globe is turned to, north and south too", () => {
    const turned = { lat: 0, lon: Math.PI / 2 };
    expect(limbState(at(90), turned)).toBe("icon");
    expect(limbState(at(0), turned)).toBe("hidden");
    const north = { lat: Math.PI / 3, lon: 0 };
    expect(limbState([0, 1, 0], north)).toBe("icon");
    expect(limbState([0, -Math.sin(Math.PI / 12), Math.cos(Math.PI / 12)], north)).toBe("dot");
  });
});
