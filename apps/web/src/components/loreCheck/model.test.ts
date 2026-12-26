import { describe, expect, it } from "vitest";
import type { LoreCheckFinding } from "../../api.ts";
import { drawn, readable, sentenceAround } from "./model.ts";

const finding = (anchor: string, over: Partial<LoreCheckFinding> = {}): LoreCheckFinding => ({
  id: anchor,
  kind: "contradiction",
  anchor,
  at: 0,
  comment: "",
  suggestion: "",
  name: "",
  source: null,
  state: "open",
  ...over,
});
const shape = (text: string, findings: LoreCheckFinding[]) =>
  drawn(text, findings).map((p) => p.pieces.map((x) => (x.finding ? `<${x.text}>` : x.text)));

describe("a checked text, drawn", () => {
  it("cuts paragraphs at the marked words and reads Markdown as words", () => {
    expect(
      shape("# The *Hall*\n\nOn [[Tevet|a day]] of **frost**, all slept.\n\nThe end.", [
        finding("[[Tevet|a day]]"),
      ]),
    ).toEqual([["The Hall"], ["On ", "<a day>", " of frost, all slept."], ["The end."]]);
  });
  it("marks the graver of two that overlap, and the new words once put in", () => {
    const text = "She read the hour by lanterns.";
    expect(
      shape(text, [finding("read the hour", { kind: "agrees" }), finding("the hour by lanterns")]),
    ).toEqual([["She read ", "<the hour by lanterns>", "."]]);
    expect(shape(text, [finding("x", { state: "fixed", suggestion: "the hour" })])).toEqual([
      ["She read ", "<the hour>", " by lanterns."],
    ]);
  });
  it("draws the text without a mark whose words are gone", () => {
    expect(shape("Plain.", [finding("not here")])).toEqual([["Plain."]]);
  });
  it("keeps underscores and stars that are not emphasis", () => {
    expect(readable("a snake_case * name")).toBe("a snake_case * name");
  });
  it("finds the sentence around some words", () => {
    const text = "It rained. Old Teshet kept the hour. She left.";
    expect(sentenceAround(text, finding("Teshet"))).toBe("Old Teshet kept the hour.");
    expect(sentenceAround(text, finding("Old Teshet kept the hour."))).toBe(
      "Old Teshet kept the hour.",
    );
  });
});
