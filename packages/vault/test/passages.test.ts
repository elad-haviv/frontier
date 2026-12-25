import { describe, expect, it } from "vitest";
import { findAnchor, passagesOf, placeOf, wholePlace } from "../src/index.js";

describe("passages", () => {
  it("keeps whole paragraphs together and loses no words", () => {
    const text = Array.from({ length: 9 }, (_, i) => `Paragraph ${i} ${"word ".repeat(30)}.`);
    const out = passagesOf(text.join("\n\n"), 400);
    expect(out.length).toBeGreaterThan(3);
    for (const p of out) expect(p.length).toBeLessThanOrEqual(400);
    expect(out.join(" ").split(/\s+/)).toEqual(text.join(" ").split(/\s+/));
    for (const p of out) expect(text.join("\n\n")).toContain(p);
  });
  it("cuts a long paragraph after a sentence, and one without sentences between words", () => {
    const long = passagesOf("One two three. ".repeat(40), 100);
    for (const p of long) expect(p.endsWith("three.")).toBe(true);
    for (const p of passagesOf("word ".repeat(100), 90)) expect(p).toMatch(/^word.*word$/);
    expect(passagesOf("x".repeat(250), 100)).toHaveLength(3);
  });
  it("finds nothing in an empty text", () => {
    expect(passagesOf(" \n\n ")).toEqual([]);
  });
});

describe("a place widened to whole Markdown", () => {
  const cut = (text: string, words: string) => {
    const at = wholePlace(text, findAnchor(text, words)!);
    return text.slice(at.from, at.to);
  };
  it("takes a link whole", () => {
    expect(cut("Here [[Yagon]] is tall.", "Yagon is tall")).toBe("[[Yagon]] is tall");
    expect(cut("Here [[Yagon|the lord]] waits.", "the lord")).toBe("[[Yagon|the lord]]");
  });
  it("takes both sides of emphasis it touches", () => {
    expect(cut("On **the last** day.", "the last day")).toBe("**the last** day");
    expect(cut("On **the last** day.", "On the")).toBe("On **the");
    expect(cut("On *a* day.", "a day")).toBe("*a* day");
  });
  it("finds exact words nearest to where they were", () => {
    expect(placeOf("a b a", "a", 4)).toEqual({ from: 4, to: 5 });
    expect(placeOf("a b a", "c")).toBeNull();
  });
});
