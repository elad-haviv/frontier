// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import {
  above,
  agoText,
  below,
  byKind,
  clickSelect,
  counts,
  deckDepth,
  defaultView,
  filterAndSort,
  inStack,
  type MapRow,
  matches,
  metaText,
  noteOpened,
  NO_FILTERS,
  NO_TAG,
  pinnedFirst,
  recentMaps,
  rowOf,
  someTitles,
  stackText,
  TAG_CHIPS,
  tagCounts,
  tagRow,
  tagStillUsed,
  toggledTags,
  toolsFor,
} from "./mapsList.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 25);
const row = (
  id: string,
  title: string,
  kind: MapRow["kind"] = "flat",
  extra: Partial<MapRow> = {},
): MapRow => ({
  id,
  title,
  kind,
  schematic: false,
  features: 3,
  state: "published",
  under: null,
  edited: NOW - 5 * DAY,
  preview: null,
  tags: [],
  ...extra,
});
const rows = [
  row("ezob", "Ezob", "sphere"),
  row("lab", "Derdama, layer 1: The Labyrinth", "sphere", { under: "ezob" }),
  row("l2", "Derdama, layer 2", "sphere", { under: "lab" }),
  row("harbor", "Harbor Coast", "flat", { state: "unpublished", edited: NOW - DAY }),
  row("near", "The Near Stars", "stars", { state: "new", edited: NOW }),
  row("solen", "Solen system", "system", { edited: NOW - 30 * DAY }),
];

describe("stacks of globes", () => {
  it("find the maps below and above, nearest first", () => {
    expect(below("ezob", rows).map((r) => r.id)).toEqual(["lab", "l2"]);
    expect(above("l2", rows).map((r) => r.id)).toEqual(["lab", "ezob"]);
    expect(below("harbor", rows)).toEqual([]);
  });
  it("survive a loop in the data", () => {
    const loop = [row("a", "A", "sphere", { under: "b" }), row("b", "B", "sphere", { under: "a" })];
    expect(below("a", loop).map((r) => r.id)).toEqual(["b"]);
    expect(above("a", loop).map((r) => r.id)).toEqual(["b"]);
  });
  it("draw a deck behind a map that has maps under it, up to two sheets, and nothing behind a lone map", () => {
    expect(deckDepth("ezob", rows)).toBe(2);
    expect(deckDepth("lab", rows)).toBe(1);
    expect(deckDepth("l2", rows)).toBe(0);
    expect(deckDepth("harbor", rows)).toBe(0);
    expect(inStack("l2", rows)).toBe(true);
    expect(inStack("harbor", rows)).toBe(false);
  });
  it("say where a map sits", () => {
    expect(stackText(rows[0]!, rows)).toBe("2 layers below");
    expect(stackText(rows[1]!, rows)).toBe("lies under Ezob · 1 layer below");
    expect(stackText(rows[3]!, rows)).toBe("");
  });
});

describe("search", () => {
  it("matches the title, the kind and the world a layer lies under, every word in any order", () => {
    expect(matches(rows[3]!, "harbor", rows)).toBe(true);
    expect(matches(rows[3]!, "coast harbor", rows)).toBe(true);
    expect(matches(rows[4]!, "star map", rows)).toBe(true);
    expect(matches(rows[2]!, "ezob", rows)).toBe(true);
    expect(matches(rows[3]!, "ezob", rows)).toBe(false);
    expect(matches(rows[3]!, "", rows)).toBe(true);
  });
  it("is not case sensitive", () => {
    expect(matches(rows[5]!, "SOLEN", rows)).toBe(true);
  });
});

describe("filtering and sorting", () => {
  it("keeps each map as its own row, layers included", () => {
    expect(filterAndSort(rows, { ...NO_FILTERS, query: "ezob" }, "name").map((r) => r.id)).toEqual([
      "lab",
      "l2",
      "ezob",
    ]);
  });
  it("filters by kind and by needing publishing", () => {
    expect(filterAndSort(rows, { ...NO_FILTERS, kind: "sphere" }, "name")).toHaveLength(3);
    expect(
      filterAndSort(rows, { ...NO_FILTERS, needsPublishing: true }, "name").map((r) => r.id),
    ).toEqual(["harbor", "near"]);
    expect(
      filterAndSort(rows, { ...NO_FILTERS, kind: "stars", needsPublishing: true }, "name").map(
        (r) => r.id,
      ),
    ).toEqual(["near"]);
  });
  it("sorts by recent change, by name and by kind", () => {
    expect(filterAndSort(rows, NO_FILTERS, "recent").map((r) => r.id)).toEqual([
      "near",
      "harbor",
      "lab",
      "l2",
      "ezob",
      "solen",
    ]);
    expect(filterAndSort(rows, NO_FILTERS, "name").map((r) => r.id)[0]).toBe("lab");
    expect(filterAndSort(rows, NO_FILTERS, "kind").map((r) => r.kind)).toEqual([
      "sphere",
      "sphere",
      "sphere",
      "flat",
      "stars",
      "system",
    ]);
  });
  it("puts a map with no edit time last when sorting by recent change", () => {
    const some = [row("a", "A", "flat", { edited: null }), row("b", "B", "flat", { edited: NOW })];
    expect(filterAndSort(some, NO_FILTERS, "recent").map((r) => r.id)).toEqual(["b", "a"]);
  });
  it("counts and groups", () => {
    expect(counts(rows)).toEqual({
      all: 6,
      sphere: 3,
      flat: 1,
      stars: 1,
      system: 1,
      needsPublishing: 2,
    });
    expect(byKind(rows).map((g) => [g.kind, g.rows.length])).toEqual([
      ["sphere", 3],
      ["flat", 1],
      ["stars", 1],
      ["system", 1],
    ]);
  });
});

describe("a library grows into its tools", () => {
  it("shows only cards at first, then search, then filters and recent", () => {
    expect(toolsFor(3, false)).toMatchObject({
      view: false,
      search: false,
      chips: false,
      recent: false,
      newTile: true,
    });
    expect(toolsFor(5, false)).toMatchObject({ view: true, search: false });
    expect(toolsFor(12, false)).toMatchObject({
      search: true,
      chips: false,
      groups: true,
      newTile: false,
    });
    expect(toolsFor(30, false)).toMatchObject({ chips: true, recent: true });
  });
  it("keeps search and filters while one is in use, so it can be undone", () => {
    expect(toolsFor(6, true)).toMatchObject({ search: true, chips: true });
  });
  it("is a grid up to forty maps and a list above", () => {
    expect(defaultView(40)).toBe("grid");
    expect(defaultView(41)).toBe("list");
  });
});

describe("words", () => {
  it("says how long ago", () => {
    expect(agoText(NOW, NOW)).toBe("today");
    expect(agoText(NOW - DAY, NOW)).toBe("yesterday");
    expect(agoText(NOW - 5 * DAY, NOW)).toBe("5 days ago");
    expect(agoText(NOW - 40 * DAY, NOW)).toBe("last month");
    expect(agoText(NOW - 150 * DAY, NOW)).toBe("5 months ago");
    expect(agoText(NOW - 400 * DAY, NOW)).toBe("last year");
    expect(agoText(null, NOW)).toBe("");
  });
  it("gives the features and when it changed", () => {
    expect(metaText(row("a", "A", "flat", { features: 1, edited: NOW }), NOW)).toBe(
      "1 feature · edited today",
    );
    expect(metaText(row("a", "A", "flat", { features: 12, edited: null }), NOW)).toBe(
      "12 features",
    );
  });
});

describe("a row from the server's list", () => {
  it("reads the kind, schematic, state and time", () => {
    const r = rowOf({
      id: "x",
      title: "X",
      space: { kind: "flat", schematic: true },
      under: null,
      features: 2,
      state: "unpublished",
      edited: "2026-11-24T00:00:00.000Z",
    });
    expect(r).toMatchObject({
      kind: "flat",
      schematic: true,
      state: "unpublished",
      edited: Date.UTC(2026, 10, 24),
    });
    expect(
      rowOf({
        id: "y",
        title: "Y",
        space: { kind: "stars" },
        under: null,
        features: 0,
        state: "published",
      }),
    ).toMatchObject({
      kind: "stars",
      edited: null,
      state: "published",
    });
  });
});

describe("recently opened", () => {
  beforeEach(() => localStorage.clear());
  it("lists the maps opened last, newest first, once each, only those that still exist", () => {
    noteOpened("harbor", 1);
    noteOpened("ezob", 2);
    noteOpened("gone", 3);
    noteOpened("harbor", 4);
    expect(recentMaps(rows).map((r) => r.id)).toEqual(["harbor", "ezob"]);
    expect(recentMaps(rows, 1).map((r) => r.id)).toEqual(["harbor"]);
  });
});

describe("tags (stage 39)", () => {
  const tagged = [
    row("salt", "Saltmarsh", "flat", { tags: ["Saltmarsh"] }),
    row("s12", "Session 12", "flat", { tags: ["Saltmarsh", "Sessions"] }),
    row("s13", "Session 13", "flat", { tags: ["saltmarsh", "Sessions", "Handouts"] }),
    row("oe", "Old Empire", "sphere", { tags: ["Old Empire"] }),
    row("lone", "Lone", "stars"),
  ];
  it("counts each tag whatever its case, most used first", () => {
    expect(tagCounts(tagged)).toEqual([
      { tag: "Saltmarsh", count: 3 },
      { tag: "Sessions", count: 2 },
      { tag: "Handouts", count: 1 },
      { tag: "Old Empire", count: 1 },
    ]);
  });
  it("filters by one tag, by no tag, and with the search, which finds tags too", () => {
    const by = (tag: string, query = "") =>
      filterAndSort(tagged, { ...NO_FILTERS, tag, query }, "name").map((r) => r.id);
    expect(by("Sessions")).toEqual(["s12", "s13"]);
    expect(by("SALTMARSH")).toEqual(["salt", "s12", "s13"]);
    expect(by(NO_TAG)).toEqual(["lone"]);
    expect(by("all", "handouts")).toEqual(["s13"]);
    expect(by("Saltmarsh", "13")).toEqual(["s13"]);
  });
  it("shows eight chips and keeps a chosen tag from the rest in sight", () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ tag: `T${i}`, count: 20 - i }));
    const plain = tagRow(many, "all");
    expect(plain.chips).toHaveLength(TAG_CHIPS);
    expect(plain.more.map((c) => c.tag)).toEqual(["T8", "T9", "T10"]);
    const picked = tagRow(many, "t9");
    expect(picked.chips.map((c) => c.tag)).toContain("T9");
    expect(picked.more.map((c) => c.tag)).toEqual(["T8", "T10"]);
  });
  it("goes back to All when the chosen tag has no map left", () => {
    expect(tagStillUsed(tagged, "Handouts")).toBe("Handouts");
    expect(tagStillUsed(tagged, "Gone")).toBe("all");
    expect(tagStillUsed(tagged, NO_TAG)).toBe(NO_TAG);
  });
  it("adds a tag once and takes it away whatever its case", () => {
    expect(toggledTags(["A"], "B", true)).toEqual(["A", "B"]);
    expect(toggledTags(["A"], "a", true)).toEqual(["A"]);
    expect(toggledTags(["A", "B"], "a", false)).toEqual(["B"]);
  });
});

describe("pins and selection (stage 39)", () => {
  it("puts the pinned maps first, in the order of the pins", () => {
    const { pinned, rest } = pinnedFirst(rows, ["near", "ezob", "gone"]);
    expect(pinned.map((r) => r.id)).toEqual(["near", "ezob"]);
    expect(rest.map((r) => r.id)).toEqual(["lab", "l2", "harbor", "solen"]);
  });
  it("ticks one map, and with Shift the run from the anchor", () => {
    const order = ["a", "b", "c", "d", "e"];
    let s = clickSelect(new Set(), order, null, "b", false);
    expect([...s.selected]).toEqual(["b"]);
    expect(s.anchor).toBe("b");
    s = clickSelect(s.selected, order, s.anchor, "e", true);
    expect([...s.selected].sort()).toEqual(["b", "c", "d", "e"]);
    s = clickSelect(s.selected, order, s.anchor, "a", true);
    expect([...s.selected].sort()).toEqual(["a", "b", "c", "d", "e"]);
    s = clickSelect(s.selected, order, s.anchor, "c", false);
    expect(s.selected.has("c")).toBe(false);
    // Shift with no anchor ticks the one map.
    expect([...clickSelect(new Set(), order, null, "d", true).selected]).toEqual(["d"]);
  });
  it("names a few maps", () => {
    expect(someTitles([row("a", "Ezob")])).toBe("Ezob");
    expect(someTitles([row("a", "Ezob"), row("b", "Salt")])).toBe("Ezob and Salt");
    expect(someTitles(["A", "B", "C", "D", "E"].map((t) => row(t, t)))).toBe("A, B, C and 2 more");
  });
});
