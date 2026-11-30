import { describe, expect, it } from "vitest";
import {
  PLACE_ENTRY_LIMITS,
  PlaceEntry,
  PlaceEntryRequest,
  checked,
  cleanText,
  placeText,
} from "../src/ai/placeEntry.js";
import type { AiProvider } from "../src/ai/provider.js";

const request = PlaceEntryRequest.parse({
  world: "Test world",
  name: "Karathen Range",
  kind: "mountain range",
  facts: ["Where: 41° N, 22° E", "Height: about 5,200 m above the sea"],
  neighbours: ["Near: Veria (settlement), about 300 km south"],
});

describe("place entry", () => {
  it("checks the request", () => {
    expect(request.note).toBe("");
    expect(PlaceEntryRequest.safeParse({ ...request, name: "" }).success).toBe(false);
    expect(
      PlaceEntryRequest.safeParse({
        ...request,
        facts: Array(PLACE_ENTRY_LIMITS.facts + 1).fill("x"),
      }).success,
    ).toBe(false);
    expect(PlaceEntryRequest.safeParse({ ...request, kind: "x".repeat(41) }).success).toBe(false);
  });

  it("shows the model the place, its facts, its neighbours and the author's words", () => {
    const text = placeText({ ...request, note: "The pass is closed in winter." });
    expect(text).toContain("=== The place: Karathen Range, a mountain range");
    expect(text).toContain("- Height: about 5,200 m above the sea");
    expect(text).toContain("- Near: Veria");
    expect(text).toContain("The pass is closed in winter.");
    expect(placeText(request)).toContain("(nothing yet)");
  });

  it("makes the prose safe: no markup, links, pictures or headings", () => {
    expect(
      cleanText("# Heading\n\n![x](http://a/b.png) A <b>range</b> with [a link](http://x)."),
    ).toBe("Heading\n\n A range with a link.".replace("\n\n ", "\n\n"));
  });

  it("keeps at most three non-empty paragraphs", () => {
    expect(checked({ paragraphs: ["One.", "  ", "Two.", "Three.", "Four."] })).toEqual([
      "One.",
      "Two.",
      "Three.",
    ]);
  });

  it("asks the provider once and returns the paragraphs", async () => {
    const seen: { system: string; user: string; entry?: string | undefined }[] = [];
    const provider = {
      chosenModel: async () => "m",
      complete: async (input: { system: string; user: string; entry?: string }) => {
        seen.push(input);
        return { paragraphs: ["A tall range.", "<i>Nothing</i> else is known."] };
      },
    } as unknown as AiProvider;
    const out = await new PlaceEntry({ provider }).write(request);
    expect(out.paragraphs).toEqual(["A tall range.", "Nothing else is known."]);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.entry).toBe("world:place");
    expect(seen[0]!.user).toContain("Karathen Range");
  });

  it("says so when the model gives nothing usable", async () => {
    const provider = {
      chosenModel: async () => "m",
      complete: async () => ({ paragraphs: ["", "  "] }),
    } as unknown as AiProvider;
    await expect(new PlaceEntry({ provider }).write(request)).rejects.toMatchObject({
      code: "ai_bad_answer",
    });
  });
});
