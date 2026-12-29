// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { forgetOpening, keepOpening, resumeOpening } from "./opening.ts";

const opening = { text: "before", hadDraft: true };
const HOUR = 60 * 60 * 1000;

afterEach(() => sessionStorage.clear());

describe("what the entry was when the editor opened", () => {
  it("comes back after a reload in the middle of an edit", () => {
    keepOpening("a.md", opening, "after", 0);
    expect(resumeOpening("a.md", "after", HOUR, true)).toEqual(opening);
  });

  it("is not taken for another visit, entry, text or day", () => {
    keepOpening("a.md", opening, "after", 0);
    expect(resumeOpening("a.md", "after", HOUR, false)).toBeNull();
    expect(resumeOpening("b.md", "after", HOUR, true)).toBeNull();
    expect(resumeOpening("a.md", "changed elsewhere", HOUR, true)).toBeNull();
    expect(resumeOpening("a.md", "after", 24 * HOUR, true)).toBeNull();
    forgetOpening();
    expect(resumeOpening("a.md", "after", HOUR, true)).toBeNull();
  });

  it("is nothing when what is kept cannot be read", () => {
    sessionStorage.setItem("frontier.editing", "{not json");
    expect(resumeOpening("a.md", "after", HOUR, true)).toBeNull();
  });
});
