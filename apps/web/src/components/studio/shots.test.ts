import { describe, expect, it } from "vitest";
import { clock, isScript, narrationOf, shotsOf, spoken } from "./shots.ts";

const SCRIPT = `# The Moths

**[Visual Idea: Slow pan over a sea of lavender stalks.]**

**[Audio: Strings and soft wind chimes.]**

**[Narrator (Deep, storytelling tone):]**
High above the land lies a realm of **perilous** beauty. This is [[05 Places/Adur|Adur]].

Welcome back.

**[Visual Idea: A map of Ezob.]**

### Part 1: Geography
To understand the moth, you must first understand its world.

[visual: Close-up of a moth]
[Audio: music continues]
`;

describe("a script read as shots", () => {
  const shots = shotsOf(SCRIPT, 120);
  it("starts a shot at each visual line and gives it the prose that follows", () => {
    expect(shots.map((s) => [s.n, s.visual])).toEqual([
      [1, "Slow pan over a sea of lavender stalks."],
      [2, "A map of Ezob."],
      [3, "Close-up of a moth"],
    ]);
    expect(shots[0]!.narration).toBe(
      "High above the land lies a realm of perilous beauty. This is Adur.\n\nWelcome back.",
    );
    expect(shots[0]!.audio).toBe("Strings and soft wind chimes.");
    expect(shots[0]!.voice).toBe("Deep, storytelling tone");
    expect(shots[1]!.audio).toBe("");
    expect(shots[2]!.audio).toBe("music continues");
  });
  it("names the part a shot stands under, and never by the script's title", () => {
    expect(shots.map((s) => s.heading)).toEqual(["", "Part 1: Geography", "Part 1: Geography"]);
  });
  it("times the narration at the pace given, and counts the pictures it needs", () => {
    expect(shots[0]!.words).toBe(15);
    expect(shots[0]!.seconds).toBe(8);
    expect(shots[1]!.start).toBe(8);
    expect(shots[1]!.seconds).toBe(5);
    expect(shots[2]!.start).toBe(13);
    expect(shots[2]!.seconds).toBe(0);
    expect(shots.map((s) => s.pictures)).toEqual([1, 1, 1]);
    expect(shotsOf(`[Visual: x]\n${"word ".repeat(100)}`, 150)[0]!.pictures).toBe(5);
  });
  it("knows where each shot begins in the text", () => {
    expect(SCRIPT.slice(shots[1]!.from)).toMatch(/^\*\*\[Visual Idea: A map/);
  });
  it("keeps narration that comes before any visual as a shot of its own", () => {
    const s = shotsOf("An opening line.\n\n[Visual: A door]\nIt opens.");
    expect(s.map((x) => [x.visual, x.narration])).toEqual([
      ["", "An opening line."],
      ["A door", "It opens."],
    ]);
  });
  it("gives the narration alone", () => {
    expect(narrationOf(shots)).toBe(
      "High above the land lies a realm of perilous beauty. This is Adur.\n\nWelcome back.\n\nTo understand the moth, you must first understand its world.",
    );
  });
});

describe("small things", () => {
  it("tells a script from prose", () => {
    expect(isScript(SCRIPT)).toBe(true);
    expect(isScript("He said [sic] and left. [[Adur]] [1]")).toBe(false);
    expect(isScript(SCRIPT)).toBe(true);
  });
  it("reads a clock and plain words", () => {
    expect(clock(186)).toBe("3:06");
    expect(clock(0)).toBe("0:00");
    expect(spoken("a  *b*  [[X/Y]]")).toBe("a *b* Y");
  });
});
