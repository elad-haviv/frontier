import { describe, expect, it } from "vitest";
import { markerIcon } from "../export/build.ts";
import { REAL_FILES, REAL_LIBRARY, realSet } from "./realSets.fixture.ts";
import {
  KNOWN_SETS,
  PLACE_KINDS,
  REQUIRED_KINDS,
  SHAPES,
  iconRank,
  markerChoices,
  markersInUse,
  placeKindOf,
  readySet,
} from "./sets.ts";

describe("the icon tables of the marker sets", () => {
  it("name only pictures that are in the set's folder, by the name the library gives them", () => {
    for (const [set, table] of Object.entries(KNOWN_SETS)) {
      const names = new Set(realSet(set).icons.map((i) => i.name));
      expect(names.size, set).toBeGreaterThan(0);
      for (const [kind, icon] of Object.entries(table.icons)) {
        expect(names.has(icon), `${set}: ${kind} is "${icon}"`).toBe(true);
      }
    }
  });

  it("keep the doubled ending of Skyrim's oddly named files", () => {
    expect(REAL_FILES["Skyrim"]).toContain("SR-mapicon-Castle_3.png.png");
    expect(readySet("Skyrim", REAL_LIBRARY)!.icons.city).toEqual({
      name: "SR-mapicon-Castle_3.png",
      path: "99 Appendices/07 Icons/Skyrim/SR-mapicon-Castle_3.png.png",
    });
  });

  it("have a picture for a capital, a city, a town, a village and a hamlet", () => {
    for (const [set, table] of Object.entries(KNOWN_SETS)) {
      for (const kind of REQUIRED_KINDS) expect(table.icons[kind], `${set}: ${kind}`).toBeTruthy();
      expect(Object.keys(table.icons).every((k) => PLACE_KINDS.includes(k as never))).toBe(true);
    }
  });

  it("give Skyrim's village the wheat mill and its hamlet the shack", () => {
    const skyrim = readySet("Skyrim", REAL_LIBRARY)!;
    expect(skyrim.icons.village?.name).toBe("Wheat_Mill");
    expect(skyrim.icons.hamlet?.name).toBe("Shack");
    // A kind with no picture keeps the wizard's shape.
    expect(skyrim.icons.quarry).toBeUndefined();
    expect(skyrim.icons.volcano).toBeUndefined();
  });
});

describe("which sets can be chosen", () => {
  it("offers Shapes, Skyrim and ESO, and lists KingdomCome as not ready", () => {
    const choices = markerChoices(REAL_LIBRARY);
    expect(choices.map((c) => [c.id, c.disabled])).toEqual([
      [SHAPES, false],
      ["ESO", false],
      ["Skyrim", false],
      // What cannot be chosen yet comes last.
      ["KingdomCome", true],
    ]);
  });

  it("does not offer a known set whose folder lacks one of the five settlement pictures", () => {
    const skyrim = realSet("Skyrim");
    const noShack = { ...skyrim, icons: skyrim.icons.filter((i) => i.name !== "Shack") };
    expect(readySet("Skyrim", [noShack])).toBeNull();
    expect(markerChoices([noShack])[1]).toMatchObject({ id: "Skyrim", disabled: true });
    // A folder of loose pictures sorts under the sets that are ready.
    const loose = { name: "Icons", icons: [{ name: "Lamp", path: "Icons/Lamp.png" }] };
    expect(markerChoices([loose, skyrim]).map((c) => c.id)).toEqual([SHAPES, "Skyrim", "Icons"]);
  });

  it("with an empty library there is only Shapes", () => {
    expect(markerChoices([]).map((c) => c.id)).toEqual([SHAPES]);
    expect(markersInUse(SHAPES, [])).toEqual({ ready: null, label: "Shapes", missing: false });
  });

  it("draws shapes and says the set is missing when a world's set is gone from the library", () => {
    const gone = markersInUse("Skyrim", [realSet("ESO")]);
    expect(gone).toEqual({ ready: null, label: "Skyrim (missing)", missing: true });
    expect(markersInUse("Skyrim", REAL_LIBRARY).label).toBe("Skyrim");
  });
});

describe("the kind of place a feature is", () => {
  it("reads a settlement by its size, a ruin first, and a port when it is a town or smaller", () => {
    expect(placeKindOf("settlement", { size: "capital", port: true })).toBe("capital");
    expect(placeKindOf("settlement", { size: "city", port: true })).toBe("city");
    expect(placeKindOf("settlement", { size: "town", port: true })).toBe("port");
    expect(placeKindOf("settlement", { size: "hamlet", port: true })).toBe("port");
    expect(placeKindOf("settlement", { size: "town" })).toBe("town");
    expect(placeKindOf("settlement", { size: "village" })).toBe("village");
    expect(placeKindOf("settlement", { size: "hamlet" })).toBe("hamlet");
    expect(placeKindOf("settlement", { size: "city", ruin: true })).toBe("ruin");
    // A region marks its capital with a flag; a place the author put down has no size.
    expect(placeKindOf("settlement", { size: "town", capital: true })).toBe("capital");
    expect(placeKindOf("settlement", {})).toBe("town");
  });

  it("reads forts, holy sites, deposits and landmarks, and nothing else", () => {
    expect(placeKindOf("fort", { size: "keep" })).toBe("fort");
    expect(placeKindOf("fort", { size: "tower" })).toBe("watchtower");
    expect(placeKindOf("holy-site", {})).toBe("holy-site");
    expect(placeKindOf("ore-deposit", {})).toBe("ore");
    expect(placeKindOf("coal-field", {})).toBe("coal");
    expect(placeKindOf("volcano", {})).toBe("volcano");
    for (const kind of ["peak", "lake", "spring", "range", "oil-field", "state", "custom"]) {
      expect(placeKindOf(kind, {})).toBeNull();
    }
  });

  it("ranks capitals, cities, towns and ports ahead of the rest", () => {
    expect(
      ["hamlet", "port", "capital", "ruin", "town", "city"]
        .sort((a, b) => iconRank(a as never) - iconRank(b as never))
        .slice(0, 4),
    ).toEqual(["capital", "city", "town", "port"]);
  });
});

describe("the icon of a marker on the map that is made", () => {
  it("is the picture the wizard draws for the same place", () => {
    for (const set of ["Skyrim", "ESO"]) {
      const ready = readySet(set, REAL_LIBRARY)!;
      for (const [kind, props] of [
        ["settlement", { size: "capital" }],
        ["settlement", { size: "hamlet" }],
        ["settlement", { size: "town", port: true }],
        ["holy-site", {}],
        ["ore-deposit", {}],
        ["wonder", {}],
      ] as const) {
        const drawn = ready.icons[placeKindOf(kind, props)!]!;
        expect(markerIcon(ready, kind, props)).toEqual({ set, name: drawn.name });
      }
    }
  });

  it("is none for a kind the set has no picture for, and with no set", () => {
    const skyrim = readySet("Skyrim", REAL_LIBRARY)!;
    expect(markerIcon(skyrim, "volcano", {})).toBeNull();
    expect(markerIcon(skyrim, "peak", {})).toBeNull();
    expect(markerIcon(null, "settlement", { size: "hamlet" })).toBeNull();
  });
});
