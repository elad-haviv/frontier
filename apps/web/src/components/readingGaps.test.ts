import { describe, expect, it } from "vitest";
import { blockOf, gapAcross, gapUnder } from "./readingGaps.ts";

describe("blockOf", () => {
  it("tells blocks apart by how the line starts", () => {
    expect(blockOf("Plain text")).toBe("paragraph");
    expect(blockOf("## Early life")).toBe("h2");
    expect(blockOf("##### Small")).toBe("h4");
    expect(blockOf("  - nested")).toBe("item");
    expect(blockOf("12. twelfth")).toBe("item");
    expect(blockOf("> said")).toBe("quote");
    expect(blockOf("- - -")).toBe("rule");
    expect(blockOf("**bold** start")).toBe("paragraph");
    expect(blockOf("![[Map.png|300]]")).toBe("image");
  });
});

describe("the gaps of the reading page", () => {
  it("collapses margins that meet into the larger one", () => {
    expect(gapAcross("paragraph", "paragraph")).toBeCloseTo(1.05);
    expect(gapAcross("paragraph", "h2")).toBeCloseTo(2.508);
    expect(gapAcross("h2", "paragraph")).toBeCloseTo(0.726);
  });
  it("keeps items close, and sets a heading apart even with no blank line", () => {
    const item = (depth: number) => ({ block: "item" as const, depth });
    const line = (block: "paragraph" | "h2") => ({ block, depth: 0 });
    expect(gapUnder(item(1), item(1))).toBe(0.25);
    expect(gapUnder(item(1), item(2))).toBe(0);
    expect(gapUnder(item(2), item(1))).toBe(1.05);
    expect(gapUnder(line("paragraph"), line("paragraph"))).toBe(0);
    expect(gapUnder(line("paragraph"), line("h2"))).toBeCloseTo(2.508);
  });
});
