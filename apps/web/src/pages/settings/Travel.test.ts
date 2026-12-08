import { describe, expect, it } from "vitest";
import { MODES, worldTravel } from "../../map/findPaths/cost.ts";
import { travelTime } from "../../map/findPaths/travel.ts";
import { readSpeed, withSpeed } from "./Travel.tsx";

describe("Settings › Travel", () => {
  it("reads a typed speed or grade; empty is Frontier's", () => {
    expect(readSpeed("4,5", "open")).toBe(4.5);
    expect(readSpeed("", "open")).toBeNull();
    expect(readSpeed("35%", "steepest")).toBe(0.35);
    expect(readSpeed("-1", "road")).toEqual({ problem: "A number, 0 or more." });
    expect(readSpeed("500", "road")).toEqual({ problem: "At most 200 km an hour." });
  });

  it("keeps only what differs, one line per way, in the ways' order", () => {
    let f = withSpeed({ version: 1, ways: [] }, "cart", "road", 6);
    f = withSpeed(f, "horse", "name", "on a kelpie");
    expect(f.ways.map((w) => w.id)).toEqual(["horse", "cart"]);
    f = withSpeed(f, "cart", "road", null);
    expect(f.ways).toEqual([{ id: "horse", name: "on a kelpie" }]);
  });

  it("makes the world's ways and day from the file, Frontier's for the rest", () => {
    const none = worldTravel(null);
    expect(none.own).toBe(false);
    expect(none.modes).toEqual(MODES);
    const w = worldTravel({
      version: 1,
      hoursADay: 10,
      day: "march",
      ways: [
        { id: "horse", name: "on a kelpie", marsh: 4 },
        { id: "ship", sea: 12, open: 99 },
      ],
    });
    expect(w.own).toBe(true);
    expect(w.modes.horse).toMatchObject({ name: "on a kelpie", marsh: 4, open: MODES.horse.open });
    expect(w.changes.horse).toEqual({ marsh: 4 });
    // A ship's land speeds are on foot's: only its sea is taken.
    expect(w.changes.ship).toEqual({ sea: 12 });
    expect(w.days).toBe("marchs");
    expect(travelTime(30, w)).toBe("3 marchs");
    expect(travelTime(30, { hoursADay: 10, day: "march", days: "marches" })).toBe("3 marches");
    expect(travelTime(36)).toBe("4½ days");
  });
});
