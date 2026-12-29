import { describe, expect, it } from "vitest";
import { direction, directionOf } from "./direction.ts";

const el = (tagName: string, ...children: { type: string }[]) => ({
  type: "element",
  tagName,
  children,
});
const text = (value: string) => ({ type: "text", value });

describe("the direction of a text", () => {
  it("is its first letter's", () => {
    expect(directionOf("הצעה לשינוי: Vellonari")).toBe("rtl");
    expect(directionOf("Vellonari: הצעה")).toBe("ltr");
    expect(directionOf("1. (הרעיון)")).toBe("rtl");
    expect(directionOf("12:30")).toBeNull();
  });

  it("is set on each block by its own words, a list by what its items hold", () => {
    const list = el("ul", el("li", el("p", text("דג שעיר."))));
    const english = el("p", text("A hairy fish."));
    const code = el("pre", el("code", text("דג")));
    direction()(el("div", list, english, code));
    expect(list).toMatchObject({ properties: { dir: "rtl" } });
    expect(english).toMatchObject({ properties: { dir: "ltr" } });
    expect(code).toMatchObject({ properties: { dir: "ltr" } });
  });
});
