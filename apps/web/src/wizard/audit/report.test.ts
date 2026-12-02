import { describe, expect, it } from "vitest";
import { reportCsv, reportMarkdown } from "./report.ts";
import type { Finding } from "./types.ts";

const f = (what: string): Finding => ({
  key: "k",
  rule: "space.unreachable-plane",
  level: "space",
  kind: "reach",
  severity: "note",
  where: { level: "space", label: "Lonely" },
  what,
  why: "Because, said plainly.",
});

describe("the report", () => {
  it("says there is nothing to report for a clean world", () => {
    const text = reportMarkdown({
      world: "Aldmere",
      open: [],
      aside: [],
      rulesOff: [],
      surfaceChecked: true,
    });
    expect(text).toContain("# Checks of Aldmere");
    expect(text).toContain("Nothing to look at.");
  });

  it("lists findings, what was set aside with its reason, and rules switched off", () => {
    const text = reportMarkdown({
      world: "Aldmere",
      open: [f("Lonely cannot be reached.")],
      aside: [
        {
          finding: f("Dreaming cannot be reached."),
          mark: { key: "k", as: "intentional", note: "A myth", rule: "r", label: "l" },
        },
      ],
      rulesOff: ["Home outside the calm part of the galaxy"],
      surfaceChecked: false,
    });
    expect(text).toContain("1 thing to look at: 1 worth a look.");
    expect(text).toContain("Lonely cannot be reached.");
    expect(text).toContain("Dreaming cannot be reached.");
    expect(text).toContain("Your reason: “A myth”.");
    expect(text).toContain("- Home outside the calm part of the galaxy");
    expect(text).toContain("surface was not built");
  });

  it("writes a CSV with quoting", () => {
    const csv = reportCsv({
      world: "W",
      open: [f('Says "hi", twice.')],
      aside: [],
      rulesOff: [],
      surfaceChecked: true,
    });
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe("status,date,level,kind,severity,where,what,why,fix,rule,note");
    expect(lines[1]).toContain('"Says ""hi"", twice."');
  });
});
