import { describe, expect, it } from "vitest";
import { assemble, linesFor, subjectOf } from "./prompt.ts";

const line = (
  text: string,
  source: "lore" | "choice" | "improvised",
  variant: string | null = null,
) => ({
  id: "a".repeat(12),
  text,
  source,
  variant,
});
const sheet = {
  lines: [
    line("a wingspan of 15–20 feet.", "lore"),
    line("glowing eyes", "improvised"),
    line("copper “Grounding Chains”", "lore", "Mount"),
    line("Wings plain white, no markings", "choice"),
  ],
};

describe("a prompt's subject", () => {
  it("is the sheet's lines word for word, without what was only improvised", () => {
    expect(subjectOf("Spirescale Moth", sheet, null)).toBe(
      "Spirescale Moth: a wingspan of 15–20 feet; Wings plain white, no markings.",
    );
  });
  it("adds a variant's own lines", () => {
    expect(linesFor(sheet, "Mount")).toHaveLength(4);
    expect(subjectOf("Spirescale Moth", sheet, "Mount")).toContain("(Mount): ");
    expect(subjectOf("Spirescale Moth", sheet, "Mount")).toContain("copper “Grounding Chains”");
  });
  it("reads links as their names", () => {
    expect(
      subjectOf(
        "Ruun",
        { lines: [line("sings at [[01 Places/Salt Flats|the flats]] by [[Brine Works]]", "lore")] },
        null,
      ),
    ).toBe("Ruun: sings at the flats by Brine Works.");
  });
  it("is the name alone for an empty sheet", () => {
    expect(subjectOf("Mira", { lines: [] }, null)).toBe("Mira");
  });
});

describe("a prompt", () => {
  const parts = {
    subject: "Mira: tall.",
    action: "she lights a lamp",
    setting: "",
    camera: "low angle",
    light: " ",
    style: "ink wash",
    avoid: "modern clothes, text",
  };
  it("joins the parts in order and leaves the empty ones out", () => {
    expect(assemble(parts)).toBe(
      "Mira: tall. she lights a lamp. low angle. ink wash. Avoid: modern clothes, text.",
    );
  });
  it("can leave a part to be sent on its own", () => {
    expect(assemble(parts, ["style"])).not.toContain("ink wash");
  });
});
