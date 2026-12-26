import { describe, expect, it } from "vitest";
import { type MediaTagsFile, withTagOn } from "../src/media.js";

const file: MediaTagsFile = {
  version: 1,
  files: [
    { path: "b.png", tags: ["night"] },
    { path: "c.png", tags: ["night", "sea"] },
  ],
};

describe("a tag on many files", () => {
  it("is added to those without it, cleaned, and leaves the rest alone", () => {
    expect(withTagOn(file, ["c.png", "a.png"], "#Harbour  Town", true).files).toEqual([
      { path: "a.png", tags: ["harbour town"] },
      { path: "b.png", tags: ["night"] },
      { path: "c.png", tags: ["night", "sea", "harbour town"] },
    ]);
    expect(withTagOn(file, ["b.png"], "night", true).files).toEqual(file.files);
  });

  it("is taken off, and a file left with none loses its line", () => {
    expect(withTagOn(file, ["a.png", "b.png", "c.png"], "night", false).files).toEqual([
      { path: "c.png", tags: ["sea"] },
    ]);
  });

  it("changes nothing when nothing is left of the tag", () => {
    expect(withTagOn(file, ["b.png"], " # ", true)).toBe(file);
  });
});
