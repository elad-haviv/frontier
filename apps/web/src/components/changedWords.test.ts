import { describe, expect, it } from "vitest";
import { changedBlocks, passageChanges } from "./changedWords.ts";

const marked = (before: string, after: string) =>
  passageChanges(before, after)
    .map((p) => (p.kind === "add" ? `{+${p.text}}` : p.kind === "del" ? `{-${p.text}}` : p.text))
    .join("");

describe("only the changes (stage 88)", () => {
  it("marks the changed words and leaves the rest plain", () => {
    expect(
      marked(
        "The crossing takes four days in fair weather.",
        "The crossing takes six days in fair weather, and nobody camps.",
      ),
    ).toBe("The crossing takes {-four}{+six} days in fair weather{+, and nobody camps}.");
  });

  it("joins changes with a word or two between them", () => {
    const parts = passageChanges(
      "Nobody in the harbor remembers when the old red bell of the tower was cast.",
      "Nobody in the harbor remembers when the new blue bell from the tower was cast.",
    );
    expect(parts.map((p) => p.kind)).toEqual(["same", "del", "add", "same"]);
    expect(parts[1]!.text).toBe("old red bell of");
    expect(parts[2]!.text).toBe("new blue bell from");
  });

  it("does not strike a word that only stands between two additions", () => {
    expect(passageChanges("a b c d e f", "a X b Y c d e f").some((p) => p.kind === "del")).toBe(
      false,
    );
  });

  it("always gives back both texts", () => {
    const pairs = [
      ["one two three four five", "one 2 three 4 five six"],
      ["a\nb c d\ne", "a\nb x d\ne f"],
      ["wholly different words here", "nothing alike at all"],
    ] as const;
    for (const [before, after] of pairs) {
      const parts = passageChanges(before, after);
      const side = (skip: string) =>
        parts
          .filter((p) => p.kind !== skip)
          .map((p) => p.text)
          .join("");
      expect(side("add")).toBe(before);
      expect(side("del")).toBe(after);
    }
  });

  it("shows a passage written anew whole, old then new", () => {
    expect(marked("Salt lies on every roof here", "Nobody has crossed since autumn")).toBe(
      "{-Salt lies on every roof here}{+Nobody has crossed since autumn}",
    );
  });

  it("leaves out unchanged lines, saying the heading or how many", () => {
    const text = (days: string) => `# Pass\nOne.\n\n## Crossing\nIt takes ${days} days.\n\nEnd.\n`;
    expect(changedBlocks(text("four"), text("six")).map((b) => b.kind)).toEqual([
      "heading",
      "passage",
      "gap",
    ]);
    expect(changedBlocks(text("four"), text("six"))[0]).toEqual({
      kind: "heading",
      text: "Crossing",
    });
  });

  it("shows a new text as added and a deleted one as removed", () => {
    expect(changedBlocks("", "New.\n")).toEqual([
      { kind: "passage", parts: [{ kind: "add", text: "New." }] },
    ]);
    expect(changedBlocks("Old.\n", "")).toEqual([
      { kind: "passage", parts: [{ kind: "del", text: "Old." }] },
    ]);
  });

  it("says so when only the spacing differs", () => {
    expect(changedBlocks("Same.", "Same.\n")).toEqual([{ kind: "spacing" }]);
  });
});
