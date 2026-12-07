import { describe, expect, it } from "vitest";
import { matchesSearch } from "./search.ts";

const mira = { title: "Mira Vale", aliases: ["The Heron"], path: "02 People/Mira Vale.md" };

describe("matchesSearch", () => {
  it("matches the name, an alias or the path, in any case", () => {
    expect(matchesSearch(mira, "vale")).toBe(true);
    expect(matchesSearch(mira, "HERON")).toBe(true);
    expect(matchesSearch(mira, "02 people")).toBe(true);
  });
  it("does not match what is not there", () => {
    expect(matchesSearch(mira, "ezob")).toBe(false);
  });
  it("matches everything when nothing is typed", () => {
    expect(matchesSearch(mira, "  ")).toBe(true);
  });
});
