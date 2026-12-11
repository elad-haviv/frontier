import { describe, expect, it } from "vitest";
import { cleanLine } from "../src/ai/characters.js";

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
