import { describe, expect, it } from "vitest";
import type { TreeLine } from "@frontier/schema";
import { boardKeys, boardPlaces } from "./Board.tsx";

const tree = (extra: Partial<TreeLine> = {}): TreeLine =>
  ({
    id: "board001",
    name: "Court",
    look: "board",
    start: "A.md",
    kind: "parent",
    ties: [
      { id: "t1", kind: "rival", a: "A.md", b: "B.md" },
      { id: "t2", kind: "serves", a: "C.md", b: "A.md" },
    ],
    cards: ["A.md", "D.md"],
    ...extra,
  }) as TreeLine;

describe("the board (stage 63)", () => {
  it("has the start, the cards put on it and whoever a tie names", () => {
    expect(boardKeys(tree()).sort()).toEqual(["A.md", "B.md", "C.md", "D.md"]);
  });

  it("keeps where cards were put and rings the rest round the start, none on another", () => {
    const at = boardPlaces(
      tree({ places: { "A.md": { x: 500, y: 300 }, "B.md": { x: 500, y: 60 } } }),
    );
    expect(at.get("A.md")).toEqual({ x: 500, y: 300 });
    expect(at.get("B.md")).toEqual({ x: 500, y: 60 });
    const ps = [...at.values()];
    for (let i = 0; i < ps.length; i++)
      for (let j = i + 1; j < ps.length; j++)
        expect(Math.abs(ps[i]!.x - ps[j]!.x) + Math.abs(ps[i]!.y - ps[j]!.y)).toBeGreaterThan(100);
  });
});
