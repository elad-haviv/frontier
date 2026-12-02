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
    expect(text).toContain("# Audit of Aldmere");
    expect(text).toContain("Nothing to report.");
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
      rulesOff: ["space.home-band"],
      surfaceChecked: false,
    });
    expect(text).toContain("1 finding to look at.");
    expect(text).toContain("Lonely cannot be reached.");
    expect(text).toContain("Intentional: Dreaming cannot be reached. (A myth)");
    expect(text).toContain("space.home-band");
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
    expect(lines[0]).toBe("status,level,kind,severity,where,what,why,note");
    expect(lines[1]).toContain('"Says ""hi"", twice."');
  });
});
