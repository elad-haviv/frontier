import { describe, expect, it } from "vitest";
import type { MediaItem } from "../../api.ts";
import { deleteQuestion, tickOf } from "./mediaSelect.ts";

const item = (name: string, more: Partial<MediaItem> = {}): MediaItem => ({
  path: `A/${name}`,
  kind: "image",
  name,
  bytes: 1,
  icon: false,
  usedBy: [],
  ...more,
});

describe("the selection of the Media library", () => {
  it("ticks what all have, and dashes what some have", () => {
    expect([tickOf(0, 3), tickOf(2, 3), tickOf(3, 3), tickOf(0, 0)]).toEqual([
      "false",
      "mixed",
      "true",
      "false",
    ]);
  });

  it("says what a delete of many does to each", () => {
    const q = deleteQuestion(
      [
        item("a.png", { usedBy: [{ path: "x", title: "Harbor" }] }),
        item("b.png"),
        item("c.png", { unpublished: true }),
        item("d.png"),
        item("e.png", { pending: { kind: "delete", id: "1" } }),
      ],
      new Set(["A/b.png"]),
    );
    expect(q.title).toBe("Delete 4 files?");
    expect(q.body).toContain("a.png, b.png, c.png and 1 more. 1 of them is not shown");
    expect(q.body).toContain("One is shown in Harbor.");
    expect(q.body).toContain("3 go when you publish");
    expect(q.body).toContain("1 was never published, so it is gone at once.");
    expect(q.body).toContain("1 file already waits to be renamed or deleted");
  });

  it("speaks of one file as one", () => {
    const q = deleteQuestion([item("a.png")], new Set());
    expect(q.title).toBe("Delete 1 file?");
    expect(q.body).toBe("a.png.\n\nIt goes when you publish, and stays in the history.");
  });
});
