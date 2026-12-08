import { describe, expect, it } from "vitest";
import {
  libraryFileNamed,
  libraryFileOf,
  mergeTravel,
  parseTravel,
  serialiseTravel,
  TRAVEL,
  TRAVEL_FILE,
  type TravelFile,
} from "../src/index.js";

describe("the travel file", () => {
  it("is a library file of its own, empty when there is none", () => {
    expect(libraryFileOf(TRAVEL_FILE)).toBe(TRAVEL);
    expect(libraryFileNamed("travel")).toBe(TRAVEL);
    expect(TRAVEL.empty()).toEqual({ version: 1, ways: [] });
  });

  it("reads what it wrote, one way per line, and refuses a way listed twice", () => {
    const file: TravelFile = {
      version: 1,
      hoursADay: 10,
      day: "march",
      days: "marches",
      ways: [{ id: "horse", name: "on a kelpie", marsh: 4, ford: 7 }],
    };
    const text = serialiseTravel(file);
    expect(text.split("\n").filter((l) => l.includes('"id"'))).toHaveLength(1);
    expect(parseTravel(text)).toEqual({ ok: true, file });
    const twice = parseTravel(
      JSON.stringify({ version: 1, ways: [{ id: "foot" }, { id: "foot", open: 3 }] }),
    );
    expect(twice.ok).toBe(false);
    expect(parseTravel(JSON.stringify({ version: 1, ways: [{ id: "wyvern" }] })).ok).toBe(false);
  });

  it("merges way by way", () => {
    const base: TravelFile = { version: 1, ways: [] };
    const mine: TravelFile = { version: 1, ways: [{ id: "foot", open: 5 }] };
    const theirs: TravelFile = { version: 1, hoursADay: 9, ways: [{ id: "cart", road: 6 }] };
    const merged = mergeTravel(base, mine, theirs);
    expect(merged.clashes).toEqual([]);
    expect(merged.file.ways.map((w) => w.id).sort()).toEqual(["cart", "foot"]);
  });
});
