import { expect, it } from "vitest";
import { firstLine } from "./folded.ts";

it("a collapsed note with no title shows its first line without marks", () => {
  expect(firstLine("\n## Her age\nmore")).toBe("Her age");
  expect(firstLine("- [ ] Check it")).toBe("Check it");
  expect(firstLine("-5 degrees")).toBe("-5 degrees");
  expect(firstLine("")).toBe("");
});
