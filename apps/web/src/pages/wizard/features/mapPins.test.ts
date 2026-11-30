import { describe, expect, it } from "vitest";
import { chooseLabels, labelRank, pressOutcome } from "./mapPins.ts";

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
