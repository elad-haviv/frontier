import { describe, expect, it } from "vitest";
import { REAL_LIBRARY, realSet } from "../../wizard/markers/realSets.fixture.ts";
import { SHAPES, markersForNewWorld } from "../../wizard/markers/sets.ts";
import { exportIconWords } from "./features/ExportDialog.tsx";
import { makeWorld, startingMarkers } from "./newWorld.ts";
import { savedMarkers } from "./session.ts";

describe("the marker set a new world starts with", () => {
  it("is the set chosen last when this project's library has it, ready", () => {
    expect(markersForNewWorld("Skyrim", REAL_LIBRARY)).toBe("Skyrim");
    expect(markersForNewWorld("ESO", REAL_LIBRARY)).toBe("ESO");
  });

  it("is shapes when the library does not have it, or has it but not ready: never a missing set", () => {
    expect(markersForNewWorld("Skyrim", [])).toBe(SHAPES);
    expect(markersForNewWorld("Skyrim", [realSet("ESO")])).toBe(SHAPES);
    expect(markersForNewWorld("KingdomCome", REAL_LIBRARY)).toBe(SHAPES);
    expect(markersForNewWorld(SHAPES, REAL_LIBRARY)).toBe(SHAPES);
  });

  it("asks the library only when there is a set to look for, and falls back to shapes", async () => {
    let asked = 0;
    const api = {
      markerSets: async () => {
        asked++;
        return { sets: REAL_LIBRARY };
      },
    };
    expect(await startingMarkers(api, SHAPES)).toBe(SHAPES);
    expect(asked).toBe(0);
    expect(await startingMarkers(api, "Skyrim")).toBe("Skyrim");
    expect(asked).toBe(1);
    const broken = { markerSets: () => Promise.reject(new Error("offline")) };
    expect(await startingMarkers(broken, "Skyrim")).toBe(SHAPES);
    expect(await startingMarkers({ markerSets: async () => ({ sets: [] }) }, "Skyrim")).toBe(
      SHAPES,
    );
  });

  it("makes the world with shapes when nothing was chosen before", async () => {
    let made: Record<string, unknown> = {};
    const id = await makeWorld(
      {
        createWorld: async (_name, inputs) => {
          made = inputs;
          return { world: { id: "abcd1234" } } as never;
        },
      },
      "Aldmere",
    );
    expect(id).toBe("abcd1234");
    expect(savedMarkers(made)).toBe(SHAPES);
  });
});

describe("what Make maps… says about icons", () => {
  it("names the set, or says there are none, or that the library could not be read", () => {
    expect(exportIconWords("Skyrim", REAL_LIBRARY)).toBe(
      "Icons: Skyrim, from this world's Markers choice",
    );
    expect(exportIconWords(SHAPES, REAL_LIBRARY)).toBe("Icons: none (Shapes)");
    expect(exportIconWords("Skyrim", "failed")).toBe(
      "Icons unavailable: the markers will be plain.",
    );
    expect(exportIconWords("Skyrim", null)).toBe("Icons: reading the library…");
    expect(exportIconWords("Skyrim", [])).toBe("Icons: none (Skyrim is missing from the library)");
  });
});
