import { describe, expect, it } from "vitest";
import { gensFor, MOST_PEOPLE } from "./embedLayout.ts";

describe("gensFor", () => {
  it("takes the deepest level that still fits", () => {
    expect(gensFor((g) => [1, 3, 8, 14, 30][g - 1]!, 5)).toBe(3);
  });
  it("shows one generation even when it is already too many", () => {
    expect(gensFor(() => MOST_PEOPLE + 5)).toBe(1);
  });
  it("goes as deep as allowed when everything fits", () => {
    expect(gensFor(() => 4, 6)).toBe(6);
  });
});

import { emptyChronicle } from "@frontier/schema";
import { stripOf } from "./embedLayout.ts";

const base = {
  lane: "l1",
  point: false,
  start: null,
  end: null,
  length: null,
  entry: null,
  note: "",
};
const at = (low: number) => ({ words: "", low, high: low });

describe("stripOf", () => {
  it("says there are no dates when nothing is placed", () => {
    const c = {
      ...emptyChronicle("c4h7x2ab", "Main", "l1"),
      spans: [{ id: "a", name: "A", ...base }],
    };
    const s = stripOf(c);
    expect(s.years).toBeNull();
    expect(s.undated).toBe(1);
  });

  it("puts overlapping spans of a lane on separate rows", () => {
    const c = {
      ...emptyChronicle("c4h7x2ab", "Main", "l1"),
      spans: [
        { id: "a", name: "A", ...base, start: at(0), end: at(100) },
        { id: "b", name: "B", ...base, start: at(50), end: at(150) },
        { id: "c", name: "C", ...base, start: at(200), end: at(300) },
      ],
    };
    const s = stripOf(c);
    const rows = Object.fromEntries(s.lanes[0]!.bars.map((b) => [b.id, b.row]));
    expect(rows).toEqual({ a: 0, b: 1, c: 0 });
    expect(s.lanes[0]!.rows).toBe(2);
    expect(s.years![0]).toBeLessThan(0);
    expect(s.years![1]).toBeGreaterThan(300);
  });
});
