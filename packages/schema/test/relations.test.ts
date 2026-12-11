import { describe, expect, it } from "vitest";
import {
  BUILT_IN_KINDS,
  factsOfTree,
  findKind,
  kindsOf,
  libraryFileNamed,
  orientTie,
  parseTrees,
  type RelFact,
  renameInTrees,
  serialiseTrees,
  tieKey,
  TreeLine,
  TREES,
  type TreesFile,
  withCopiedTies,
} from "../src/index.js";

describe("kinds of relation", () => {
  it("finds a word, its other words and its reverse, in any case", () => {
    expect(findKind(BUILT_IN_KINDS, "Mother")).toMatchObject({
      kind: { name: "parent" },
      reversed: false,
    });
    expect(findKind(BUILT_IN_KINDS, "daughter")).toMatchObject({
      kind: { name: "parent" },
      reversed: true,
    });
    expect(findKind(BUILT_IN_KINDS, "wife")).toMatchObject({ kind: { name: "partner" } });
    expect(findKind(BUILT_IN_KINDS, "friend")).toBeNull();
  });

  it("adds the author's kinds after the built-in ones, never one that is taken", () => {
    const kinds = kindsOf([{ name: "apprentice of", reverse: "master of" }, { name: "son" }]);
    expect(kinds.map((k) => k.name).slice(-1)).toEqual(["apprentice of"]);
  });
});

describe("the trees file", () => {
  const file: TreesFile = {
    version: 1,
    trees: [
      {
        id: "vane0001",
        name: "House Vane",
        kind: "parent",
        look: "family",
        start: "02 People/Aldric.md",
        dir: "down",
        folded: ["02 People/Corin.md"],
      },
    ],
    fine: ["young|02 People/Lysa.md|02 People/Maren.md"],
  };

  it("is a library item file with one tree per line", () => {
    expect(libraryFileNamed("trees")).toBe(TREES);
    const text = serialiseTrees(file);
    expect(text).toContain('{"id":"vane0001","name":"House Vane"');
    expect(parseTrees(text)).toEqual({ ok: true, file });
    expect(parseTrees('{"version":1,"trees":[{"id":"x"}]}').ok).toBe(false);
  });

  it("follows a renamed folder in starts, folds and checks", () => {
    const moved = renameInTrees(file, "02 People", "04 Inhabitants");
    expect(moved.trees[0]).toMatchObject({
      start: "04 Inhabitants/Aldric.md",
      folded: ["04 Inhabitants/Corin.md"],
    });
    expect(moved.fine).toEqual(["young|04 Inhabitants/Lysa.md|04 Inhabitants/Maren.md"]);
  });
});

describe("ties a tree keeps (stage 63)", () => {
  const kinds = kindsOf(undefined);
  const fact = (kind: string, a: string, b: string, extra: Partial<RelFact> = {}): RelFact => ({
    kind,
    a,
    b,
    with: null,
    how: null,
    when: null,
    sources: [{ path: a, index: 0, word: kind }],
    disagree: null,
    ...extra,
  });

  it("orients a tie as an entry would have written it", () => {
    expect(orientTie(kinds, "parent", "Wren.md", "Corin.md")).toEqual({
      kind: "parent",
      a: "Corin.md",
      b: "Wren.md",
    });
    expect(orientTie(kinds, "daughter", "Corin.md", "Wren.md")).toEqual({
      kind: "parent",
      a: "Corin.md",
      b: "Wren.md",
    });
    expect(orientTie(kinds, "wife", "Wren.md", "Garrow.md")).toEqual({
      kind: "partner",
      a: "Garrow.md",
      b: "Wren.md",
    });
    // A word that is no kind reads the same both ways, as written.
    expect(orientTie(kinds, "allied with", "B.md", "A.md")).toEqual({
      kind: "allied with",
      a: "A.md",
      b: "B.md",
    });
    expect(orientTie(kinds, "parent", "A.md", "A.md")).toBeNull();
  });

  it("copies what an old tree drew, once, with the same ids each time", () => {
    const written = [
      fact("parent", "Aldric.md", "Corin.md"),
      fact("partner", "Aldric.md", "Sera.md"),
      fact("parent", "Corin.md", "Wren.md", { with: "Ilsa.md" }),
      fact("rival", "Corin.md", "Odo.md"),
      fact("parent", "Elsewhere.md", "Far.md"),
      fact("serves", "Odo.md", "Corin.md"),
    ];
    const file = {
      version: 1 as const,
      trees: [
        {
          id: "vane0001",
          name: "Vane",
          kind: "parent",
          look: "family" as const,
          start: "Aldric.md",
          dir: "down" as const,
        },
        {
          id: "made0001",
          name: "New",
          kind: "parent",
          look: "family" as const,
          start: "Far.md",
          dir: "down" as const,
          ties: [],
        },
      ],
    };
    const once = withCopiedTies(file, written);
    const vane = once.trees[0]!;
    expect(vane.ties!.map((t) => tieKey(t)).sort()).toEqual(
      ["parent|Aldric.md|Corin.md", "parent|Corin.md|Wren.md", "partner|Aldric.md|Sera.md"].sort(),
    );
    expect(vane.ties!.find((t) => t.b === "Wren.md")?.with).toBe("Ilsa.md");
    expect(vane.copied).toBe(3);
    // A tree that has ties of its own is left as it is.
    expect(once.trees[1]).toEqual(file.trees[1]);
    // Read again, the same ties with the same ids.
    expect(withCopiedTies(file, written)).toEqual(once);
    expect(TreeLine.safeParse(vane).success).toBe(true);
    // With rivals drawn over it, they come too.
    const shown = withCopiedTies(
      { ...file, trees: [{ ...file.trees[0]!, show: ["rival"] }] },
      written,
    );
    expect(shown.trees[0]!.ties!.some((t) => t.kind === "rival")).toBe(true);
  });

  it("follows a rename into ties, places and cards", () => {
    const t = {
      id: "b0ard001",
      name: "Board",
      kind: "tie",
      look: "board" as const,
      start: "P/Wren.md",
      dir: "down" as const,
      ties: [{ id: "tie00001", kind: "allied with", a: "P/Odo.md", b: "P/Wren.md" }],
      places: { "P/Wren.md": { x: 1, y: 2 } },
      cards: ["P/Wren.md"],
    };
    const out = renameInTrees({ version: 1, trees: [t] }, "P", "People").trees[0]!;
    expect(out.ties![0]).toMatchObject({ a: "People/Odo.md", b: "People/Wren.md" });
    expect(out.places).toEqual({ "People/Wren.md": { x: 1, y: 2 } });
    expect(out.cards).toEqual(["People/Wren.md"]);
    expect(out.start).toBe("People/Wren.md");
  });

  it("makes a tree's ties into facts for drawing", () => {
    const f = factsOfTree({
      ties: [{ id: "tie00001", kind: "parent", a: "A.md", b: "B.md", how: "adopted" }],
    });
    expect(f[0]).toMatchObject({
      kind: "parent",
      a: "A.md",
      b: "B.md",
      how: "adopted",
      tie: "tie00001",
      sources: [],
    });
  });
});
