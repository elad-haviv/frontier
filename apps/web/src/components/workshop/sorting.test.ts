import type { CardView } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import { ALL_CARDS, type Order, passes, sections } from "./sorting.ts";

const card = (id: string, kind: string, standing: string, group: string | null, day: number) =>
  ({ id, kind, standing, group, at: `2026-12-0${day}` }) as CardView;
const cards = [
  card("a", "question", "board", "g", 1),
  card("b", "idea", "chosen", null, 3),
  card("c", "idea", "board", "g", 2),
];
const board = {
  groups: [
    { id: "g", name: "One", x: 0, y: 0 },
    { id: "h", name: "Two", x: 0, y: 0 },
  ],
};
const shape = (order: Order, tight = false) =>
  sections(board, cards, order, tight).map(
    (s) => `${s.name}: ${s.cards.map((c) => c.id).join("")}`,
  );

describe("a board's cards", () => {
  it("are filtered by several kinds and a state", () => {
    const ids = (f: Parameters<typeof passes>[1]) =>
      cards
        .filter((c) => passes(c, f))
        .map((c) => c.id)
        .join("");
    expect(ids(ALL_CARDS)).toBe("abc");
    expect(ids({ kinds: ["idea"], standing: null })).toBe("bc");
    expect(ids({ kinds: ["idea", "question"], standing: "board" })).toBe("ac");
  });
  it("are listed as on the board, by kind, by state or newest first", () => {
    expect(shape("board")).toEqual(["One: ac", "Two: ", "Loose: b"]);
    expect(shape("board", true)).toEqual(["One: ac", "Loose: b"]);
    expect(shape("kind")).toEqual(["Idea: bc", "Question: a"]);
    expect(shape("state")).toEqual(["On the board: ac", "Chosen: b"]);
    expect(shape("new")).toEqual([": bca"]);
  });
});
