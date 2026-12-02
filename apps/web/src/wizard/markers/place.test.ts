import { describe, expect, it } from "vitest";
import { type IconSpot, placeIcons } from "./place.ts";

const spot = (id: string, x: number, y: number, rank = 4, must = false): IconSpot => ({
  id,
  x,
  y,
  rank,
  must,
});

describe("which places get their icon and which become a dot", () => {
  it("gives every place its icon when none overlap", () => {
    const got = placeIcons([spot("a", 0, 0), spot("b", 30, 0), spot("c", 0, 30)], 22);
    expect([...got].sort()).toEqual(["a", "b", "c"]);
  });

  it("makes a place a dot when its icon would overlap one of a better rank", () => {
    const got = placeIcons([spot("hamlet", 10, 0, 4), spot("capital", 0, 0, 0)], 22);
    expect([...got]).toEqual(["capital"]);
  });

  it("has only the two states: a place either is in the answer or is a dot", () => {
    const spots = Array.from({ length: 200 }, (_, i) =>
      spot(`p${i}`, (i * 37) % 300, (i * 91) % 200),
    );
    const got = placeIcons(spots, 22, 2);
    // No two icons overlap, with the gap kept between them.
    const placed = spots.filter((s) => got.has(s.id));
    for (const a of placed) {
      for (const b of placed) {
        if (a === b) continue;
        expect(Math.abs(a.x - b.x) >= 24 || Math.abs(a.y - b.y) >= 24).toBe(true);
      }
    }
    // And every dot is a dot because an icon is in its way.
    for (const d of spots.filter((s) => !got.has(s.id))) {
      expect(placed.some((a) => Math.abs(a.x - d.x) < 24 && Math.abs(a.y - d.y) < 24)).toBe(true);
    }
  });

  it("always gives the author's own places their icon, and others step aside", () => {
    const got = placeIcons(
      [
        spot("capital", 0, 0, 0),
        spot("mine", 5, 0, 4, true),
        spot("mine-too", 8, 0, 4, true),
        spot("city", 100, 0, 1),
      ],
      22,
    );
    expect(got.has("mine")).toBe(true);
    expect(got.has("mine-too")).toBe(true);
    expect(got.has("capital")).toBe(false);
    expect(got.has("city")).toBe(true);
  });

  it("gives the same answer whatever order the places are handed in", () => {
    const spots = Array.from({ length: 120 }, (_, i) =>
      spot(`p${String(i).padStart(3, "0")}`, (i * 53) % 240, (i * 29) % 160, i % 5),
    );
    const one = [...placeIcons(spots, 22, 2)].sort();
    const reversed = [...placeIcons([...spots].reverse(), 22, 2)].sort();
    const shuffled = [
      ...placeIcons(
        [...spots].sort((a, b) => a.x - b.x || a.y - b.y),
        22,
        2,
      ),
    ].sort();
    expect(reversed).toEqual(one);
    expect(shuffled).toEqual(one);
  });

  it("breaks a tie of rank by id, not by position in the list", () => {
    expect([...placeIcons([spot("b", 0, 0), spot("a", 5, 0)], 22)]).toEqual(["a"]);
    expect([...placeIcons([spot("a", 5, 0), spot("b", 0, 0)], 22)]).toEqual(["a"]);
  });

  it("does not change when the map is slid: only the distances between places count", () => {
    const spots = Array.from({ length: 150 }, (_, i) =>
      spot(`p${i}`, (i * 61) % 400, (i * 43) % 300, i % 5),
    );
    const before = [...placeIcons(spots, 22, 2)].sort();
    for (const [dx, dy] of [
      [7, -13],
      [-250, 90],
      [1000, 1000],
    ] as const) {
      const slid = spots.map((s) => ({ ...s, x: s.x + dx, y: s.y + dy }));
      expect([...placeIcons(slid, 22, 2)].sort()).toEqual(before);
    }
  });

  it("stays quick with tens of thousands of places", () => {
    const spots = Array.from({ length: 30_000 }, (_, i) =>
      spot(`p${i}`, (i * 7919) % 4000, (i * 104729) % 3000, i % 5),
    );
    const t0 = performance.now();
    placeIcons(spots, 22, 2);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
