import type { PrivateNote } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import { canDropBefore, countNotes, noteTree, stepMove } from "./model.ts";

const note = (id: string, parent: string | null, order: number): PrivateNote => ({
  id: id.padEnd(12, "0"),
  path: "a.md",
  parent: parent ? parent.padEnd(12, "0") : null,
  order,
  title: "",
  text: id,
  ai: true,
  picture: null,
  at: "",
  editedAt: null,
});
const id = (s: string) => s.padEnd(12, "0");

// a (b (c), d), e
const notes = [
  note("e", null, 2),
  note("a", null, 1),
  note("d", "a", 2),
  note("b", "a", 1),
  note("c", "b", 1),
];

describe("private notes as a tree", () => {
  it("orders notes and their follow-ups", () => {
    const tree = noteTree(notes);
    expect(tree.map((n) => n.note.text)).toEqual(["a", "e"]);
    expect(tree[0]!.kids.map((n) => n.note.text)).toEqual(["b", "d"]);
    expect(tree[0]!.kids[0]!.kids[0]!.depth).toBe(2);
    expect(countNotes(tree)).toBe(5);
  });

  it("shows a follow-up whose note is missing on the entry", () => {
    expect(noteTree([note("x", "gone", 1)])[0]!.depth).toBe(0);
  });

  it("works out the moves of the keys", () => {
    const tree = noteTree(notes);
    expect(stepMove(tree, id("e"), "up")).toEqual({ parent: null, before: id("a") });
    expect(stepMove(tree, id("a"), "up")).toBeNull();
    expect(stepMove(tree, id("a"), "down")).toEqual({ parent: null, before: null });
    expect(stepMove(tree, id("b"), "down")).toEqual({ parent: id("a"), before: null });
    // d under b: depth 2, fine; b under nothing above it: no.
    expect(stepMove(tree, id("d"), "in")).toEqual({ parent: id("b"), before: null });
    expect(stepMove(tree, id("b"), "in")).toBeNull();
    // e (one level) under a: fine; a (three levels) cannot go under anything.
    expect(stepMove(tree, id("e"), "in")).toEqual({ parent: id("a"), before: null });
    expect(stepMove(tree, id("c"), "out")).toEqual({ parent: id("a"), before: id("d") });
    expect(stepMove(tree, id("a"), "out")).toBeNull();
  });

  it("refuses a drop into a note's own follow-ups or too deep", () => {
    const tree = noteTree(notes);
    expect(canDropBefore(tree, id("a"), id("c"))).toBe(false);
    expect(canDropBefore(tree, id("e"), id("c"))).toBe(true);
    expect(canDropBefore(tree, id("b"), id("c"))).toBe(false);
    expect(canDropBefore(tree, id("b"), id("e"))).toBe(true);
  });
});
