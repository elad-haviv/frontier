import { describe, expect, it } from "vitest";
import { cleanIdeas, cleanLine, writtenLines } from "../src/ai/characters.js";

describe("cleanLine", () => {
  it("takes citations out of what the character says, and keeps their paths", () => {
    expect(
      cleanLine(
        '"Sometimes, the sorrow slips through." [Entry: 04 Inhabitants/Archdemons/Yagon.md]',
      ),
    ).toEqual({
      text: "Sometimes, the sorrow slips through.",
      cited: ["04 Inhabitants/Archdemons/Yagon.md"],
    });
    expect(cleanLine("I wait. (Source: a.md, b.md)")).toEqual({
      text: "I wait.",
      cited: ["a.md", "b.md"],
    });
    expect(cleanLine("I wait. (02 People/Shade.md)")).toEqual({
      text: "I wait.",
      cited: ["02 People/Shade.md"],
    });
  });
  it("makes links plain and leaves ordinary words alone", () => {
    expect(cleanLine("A friend of [[Mira]] and [[02 People/Ruun|Ruun]].").text).toBe(
      "A friend of Mira and Ruun.",
    );
    expect(cleanLine('She said "go" (quietly), and I went.')).toEqual({
      text: 'She said "go" (quietly), and I went.',
      cited: [],
    });
  });
});

describe("writtenLines", () => {
  const whole = JSON.stringify({
    lines: [
      {
        text: 'I wait, "always".',
        sources: ["a.md"],
        quotes: [{ path: "a.md", text: "not this" }],
      },
      { text: "Then I\nleave.", sources: [], quotes: [] },
    ],
  });
  it("reads each line's text and leaves the quotes out", () => {
    expect(writtenLines(whole)).toEqual(['I wait, "always".', "Then I\nleave."]);
  });
  it("reads an answer cut off anywhere", () => {
    expect(writtenLines('{"lines":[{"text":"I wa')).toEqual(["I wa"]);
    expect(writtenLines('{"lines":[{"text":"I wait, \\"alw')).toEqual(['I wait, "alw']);
    expect(
      writtenLines('{"lines":[{"text":"I wait.","sources":["a.md"],"quotes":[{"path":"a.md","te'),
    ).toEqual(["I wait."]);
    expect(writtenLines('{"lines":[{"te')).toEqual([]);
    expect(writtenLines("")).toEqual([]);
    for (let n = 0; n <= whole.length; n++)
      expect(() => writtenLines(whole.slice(0, n))).not.toThrow();
  });
});

describe("things to say, as a model suggested them", () => {
  it("drops markup and leftovers with no words, and takes off numbering and quotes", () => {
    expect(
      cleanIdeas([
        "<![CDATA[What do you fear?",
        "]]>",
        '1. "Who taught you to count?"',
        "<idea>Tell me about Mira.</idea>",
        "Why?",
      ]),
    ).toEqual(["What do you fear?", "Who taught you to count?", "Tell me about Mira."]);
  });
});
