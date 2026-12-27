import { describe, expect, it } from "vitest";
import { freshPassages, leaveInk, letters, stoppedBeingStub, takeInk } from "./freshInk.ts";

const before =
  "# Port Lune\n\nA town on the **salt** road.\n\nSee [[People/Mira|Mira]] and [[Old Quay]].";

describe("the passages just published", () => {
  it("reads links and marks as they show", () => {
    expect(letters("See [[People/Mira|Mira]] and [[Old Quay]].")).toBe("seemiraandoldquay");
  });

  it("marks what is new and lands on the line the cursor was on", () => {
    const page = [
      "A town on the salt road.",
      "The eels sing.",
      "See Mira and Old Quay.",
      "New end.",
    ];
    expect(freshPassages(page, { before, line: "The **eels** sing." })).toEqual({
      marked: [1, 3],
      land: 1,
    });
    expect(freshPassages(page, { before, line: "" }).land).toBe(3);
  });

  it("marks only the one landed on above three, and nothing when nothing is new", () => {
    const page = ["One one.", "Two two.", "Three three.", "Four four."];
    expect(freshPassages(page, { before, line: "Two two." })).toEqual({ marked: [1], land: 1 });
    expect(freshPassages(["A town on the salt road."], { before, line: "" }).marked).toEqual([]);
  });

  it("leaves a new entry at its top", () => {
    expect(freshPassages(["Hello there."], { before: null, line: "Hello there." })).toEqual({
      marked: [0],
      land: null,
    });
  });
});

it("is handed over once, to its own entry", () => {
  const ink = { path: "A.md", before, text: before, line: "" };
  leaveInk(ink);
  expect(takeInk("B.md")).toBeNull();
  expect(takeInk("A.md")).toMatchObject(ink);
  expect(takeInk("A.md")).toBeNull();
});

it("says a stub has grown up only as it passes 80 words", () => {
  const ink = { path: "S.md", line: "", at: 0 };
  const many = "word ".repeat(80);
  expect(stoppedBeingStub({ ...ink, before: "word", text: many })).toBe(true);
  expect(stoppedBeingStub({ ...ink, before: many, text: many + "more" })).toBe(false);
  expect(stoppedBeingStub({ ...ink, before: null, text: many })).toBe(false);
});
