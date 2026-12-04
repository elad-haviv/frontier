// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import type { GraphResponse } from "@frontier/schema";
import { colouring, NO_VALUE, OTHER, VALUE_COLOURS } from "./colours.ts";
import {
  applyFilters,
  type GraphFilters,
  hiddenItems,
  hiddenRows,
  NO_FILTERS,
  onlyRow,
  readFilters,
  setRow,
  showAll,
  showItem,
  writeFilters,
} from "./filters.ts";
import { makeModel } from "./model.ts";

afterEach(() => localStorage.clear());

const node = (
  path: string,
  type: string | null,
  props?: Record<string, string | boolean>,
): GraphResponse["nodes"][number] => ({
  path,
  title: path.split("/").pop()!.replace(/\.md$/, ""),
  type,
  ...(props ? { props } : {}),
});

const response: GraphResponse = {
  nodes: [
    node("01 Places/Harbor.md", "place"), // 0
    node("01 Places/Old Quay.md", "Place"), // 1: the types file's spelling is found
    node("02 People/Mira.md", "person", { allegiance: "Tide Pact", home: "01 Places/Harbor.md" }), // 2
    node("02 People/Shade.md", "person", { allegiance: "Crown", home: "01 Places/Harbor.md" }), // 3
    node("02 People/Isa.md", "person", { home: "Far Shore" }), // 4
    node("03 Things/Lantern.md", null), // 5
    node("03 Things/Rope.md", "relic"), // 6: a type the file does not list
    node("99 Appendices/Session.md", null), // 7
    node("README.md", null), // 8
  ],
  edges: [
    [2, 0],
    [3, 2],
    [4, 0],
    [7, 0],
    [1, 0],
  ],
  folders: [
    { path: "01 Places", color: "sea" },
    { path: "02 People", color: "ember" },
    { path: "03 Things", color: null },
    { path: "99 Appendices", color: null },
  ],
  nested: [],
  types: [
    { name: "person", color: "plum" },
    { name: "place", color: "sea", auto: true },
    { name: "faction", color: "moss", auto: true },
  ],
  props: [
    {
      key: "allegiance",
      kind: "choice",
      types: ["person", "faction"],
      options: ["Crown", "Tide Pact", "Free Holds"],
    },
    { key: "home", kind: "link", types: ["person"] },
  ],
};
const model = makeModel(response);
const titles = (nodes: number[]) => nodes.map((i) => model.nodes[i]!.title);

describe("colouring by type", () => {
  it("lists the types entries have, in the file's order, then other words, then No type", () => {
    const c = colouring(model, "type");
    expect(c.rows.map((r) => [r.label, r.color, r.count])).toEqual([
      ["person", "plum", 3],
      ["place", "sea", 2],
      ["relic", null, 1],
      ["No type", null, 3],
    ]);
    expect(c.rows[1]!.auto).toBe(true);
    expect(c.rows.at(-1)!.hollow).toBe(true);
    expect(c.colourOf.slice(0, 3)).toEqual(["sea", "sea", "plum"]);
    expect(c.hollow[5]).toBe(true);
    expect(c.hollow[6]).toBe(false);
  });

  it("is only No type when no entry has a type", () => {
    const bare = makeModel({
      ...response,
      nodes: response.nodes.map((n) => ({ ...n, type: null })),
    });
    expect(colouring(bare, "type").rows.map((r) => r.key)).toEqual([NO_VALUE]);
  });
});

describe("colouring by a property", () => {
  it("gives a choice's options the colours in their order, and the rest No allegiance", () => {
    const c = colouring(model, "prop:allegiance");
    expect(c.name).toBe("allegiance");
    expect(c.rows.map((r) => [r.label, r.color, r.count])).toEqual([
      ["Crown", VALUE_COLOURS[0], 1],
      ["Tide Pact", VALUE_COLOURS[1], 1],
      ["No allegiance", null, 7],
    ]);
    // Slate, too near the ring, is never a value's colour.
    expect(VALUE_COLOURS).not.toContain("slate");
  });

  it("gives links the colours by how often each is used, named by the entry's title", () => {
    const c = colouring(model, "prop:home");
    expect(c.rows.map((r) => [r.label, r.count])).toEqual([
      ["Harbor", 2],
      ["Far Shore", 1],
      ["No home", 6],
    ]);
  });

  it("puts the eighth value and later together under Other", () => {
    const many = makeModel({
      ...response,
      nodes: Array.from({ length: 9 }, (_, i) =>
        node(`02 People/P${i}.md`, "person", { home: `Place ${i}` }),
      ),
      edges: [],
    });
    const c = colouring(many, "prop:home");
    expect(c.rows).toHaveLength(8);
    expect(c.rows.at(-1)).toMatchObject({ key: OTHER, label: "Other", color: null, count: 2 });
  });

  it("falls back to the folder when the property is gone", () => {
    expect(colouring(model, "prop:gone").by).toBe("folder");
  });
});

describe("the filters", () => {
  it("show what the folders show by default: not the appendices, nor notes about the library", () => {
    expect(titles(applyFilters(model, NO_FILTERS).nodes)).toEqual([
      "Harbor",
      "Old Quay",
      "Mira",
      "Shade",
      "Isa",
      "Lantern",
      "Rope",
    ]);
  });

  it("apply together: a hidden type and a hidden value, with the links to them", () => {
    let f = setRow(NO_FILTERS, "type", "place", false);
    f = setRow(f, "prop:allegiance", "Crown", false);
    const shown = applyFilters(model, f);
    expect(titles(shown.nodes)).toEqual(["Mira", "Isa", "Lantern", "Rope"]);
    expect(shown.edges).toEqual([]);
    expect(hiddenItems(model, f).map((h) => h.label)).toEqual(["place", "allegiance: Crown"]);
  });

  it("hide entries left without links, after the rest", () => {
    const f = { ...setRow(NO_FILTERS, "folder", "02 People", false), orphans: true };
    expect(titles(applyFilters(model, f).nodes)).toEqual(["Harbor", "Old Quay"]);
  });

  it("show only one row, and name each hidden thing but the appendices", () => {
    const f = onlyRow(NO_FILTERS, colouring(model, "folder"), "02 People");
    expect(titles(applyFilters(model, f).nodes)).toEqual(["Mira", "Shade", "Isa"]);
    expect(hiddenItems(model, f).map((h) => h.label)).toEqual(["01 Places", "03 Things"]);
    const types = onlyRow(NO_FILTERS, colouring(model, "type"), "person");
    expect(hiddenRows(model, types, "type")).toEqual(new Set(["place", "relic", NO_VALUE]));
  });

  it("show a hidden thing again, or all of them, keeping the colouring", () => {
    let f: GraphFilters = {
      ...setRow(NO_FILTERS, "type", NO_VALUE, false),
      by: "type" as const,
      orphans: true,
    };
    f = setRow(f, "folder", "01 Places", false);
    const items = hiddenItems(model, f);
    expect(items.map((h) => h.label)).toEqual(["01 Places", "No type", "entries without links"]);
    expect(showItem(f, items[1]!).types).toEqual([]);
    expect(showItem(f, items[2]!).orphans).toBe(false);
    expect(showAll(f)).toEqual({ ...NO_FILTERS, by: "type" });
  });

  it("are kept on the device, and what cannot be read gives none", () => {
    expect(readFilters()).toEqual(NO_FILTERS);
    const f = { ...setRow(NO_FILTERS, "prop:allegiance", "Crown", false), by: "type" as const };
    writeFilters(f);
    expect(localStorage.getItem("frontier.graph.filters")).toContain('"by":"type"');
    expect(readFilters()).toEqual(f);
    localStorage.setItem("frontier.graph.filters", "{not json");
    expect(readFilters()).toEqual(NO_FILTERS);
    localStorage.setItem(
      "frontier.graph.filters",
      JSON.stringify({ by: 3, folders: { a: "yes", b: false }, types: [1, "x"], orphans: "1" }),
    );
    expect(readFilters()).toEqual({ ...NO_FILTERS, folders: { b: false }, types: ["x"] });
  });

  it("ignore what no longer exists, and show what is new", () => {
    const f = {
      ...NO_FILTERS,
      types: ["gone"],
      values: { vanished: ["x"] },
      folders: { "07 Old": false },
    };
    expect(applyFilters(model, f).nodes).toEqual(applyFilters(model, NO_FILTERS).nodes);
    expect(hiddenItems(model, f)).toEqual([]);
  });
});
