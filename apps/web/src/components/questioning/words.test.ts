import type { SessionNotes } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import { countLine, day, entryLine, factLine, leadOf, shownLine, tapName } from "./words.ts";

const NOW = new Date("2026-12-26T10:00:00Z");

const notes = (over: Partial<SessionNotes>): SessionNotes => ({
  answered: 0,
  firm: null,
  gave: null,
  counts: { had: 0, forgot: 0, notMine: 0, rewrite: 0, decide: 0, rulings: 0, open: 0 },
  said: [],
  door: null,
  decide: [],
  rewrite: [],
  review: [],
  reread: [],
  open: [],
  ...over,
});

describe("the words of Question me", () => {
  it("shows a line as the page does: links as their words, no marks of Markdown", () => {
    expect(shownLine("See [[Old Quay]] and [[02 People/Mira|the *keeper*]].")).toBe(
      "See Old Quay and the keeper.",
    );
    expect(shownLine("Part of [[01 Places/Harbor/Harbor#History]], **always**.")).toBe(
      "Part of Harbor, always.",
    );
    expect(shownLine("A [plain link](Harbor.md) and `code`.")).toBe("A plain link and code.");
  });

  it("tells where a line came from as dated facts, never as a verdict", () => {
    expect(
      factLine({ kind: "log", how: "new", at: "2026-04-11", title: "Demons", path: "x.md" }, NOW),
    ).toBe("Listed as New in an AI session log, 11 Apr (“Demons”).");
    expect(
      factLine({ kind: "via", app: "Claude", at: "2026-12-01T09:00:00Z", times: 3 }, NOW),
    ).toBe("Saved through Claude 3 times, last on 1 Dec.");
    expect(factLine({ kind: "import", at: "2025-11-21T09:00:00Z" }, NOW)).toBe(
      "Came with the import of 21 Nov 2025. What happened to it before is not known.",
    );
    expect(factLine({ kind: "unknown" }, NOW)).toBe("Where it came from is not known.");
    expect(day(null)).toBe("");
  });

  it("calls two lines by their entries, and has no word for right or wrong", () => {
    const q = {
      sources: [
        { path: "a.md", title: "Yagon", heading: "", quote: "one two three four" },
        { path: "b.md", title: "Demonic Society", heading: "", quote: "five six seven eight" },
      ],
    };
    expect(tapName("first", q)).toBe("Yagon is right");
    expect(tapName("second", q)).toBe("Demonic Society is right");
    expect(tapName("second", { sources: [] })).toBe("The second line is right");
    // Two lines of one entry are told apart by their order.
    const one = { sources: [q.sources[0]!, { ...q.sources[0]!, quote: "nine ten eleven twelve" }] };
    expect(tapName("first", one)).toBe("The first line is right");
  });

  it("says where the footing gave, and counts without a score", () => {
    expect(leadOf(notes({}))).toBe("Nothing was answered this time.");
    expect(leadOf(notes({ answered: 3, firm: "scene" }))).toBe(
      "Firm all the way up to “In a scene”.",
    );
    expect(leadOf(notes({ answered: 3, firm: "page", gave: "why" }))).toBe(
      "Firm up to “From the page”. The footing gave at “Why”.",
    );
    expect(leadOf(notes({ answered: 1, gave: "page" }))).toBe(
      "The footing gave at “From the page”.",
    );
    expect(
      countLine(
        notes({
          answered: 7,
          counts: { had: 2, forgot: 0, notMine: 1, rewrite: 1, decide: 0, rulings: 1, open: 1 },
        }),
      ),
    ).toBe("7 answers · 2 yours · 1 not yours yet · 1 to rewrite · 1 ruling · 1 open on purpose");
  });

  it("the entry's quiet line is empty until a line of it was asked", () => {
    expect(entryLine([], null, NOW)).toBe("");
    expect(entryLine([{ mark: "mine" }, { mark: "notMine" }], "2026-12-26T08:00:00Z", NOW)).toBe(
      "1 yours · 1 not yours yet · asked 26 Dec",
    );
  });
});
