import { describe, expect, it } from "vitest";
import { readFields } from "@frontier/vault";
import { routeOf } from "../../offline/device.ts";
import {
  BY_NAME,
  cellText,
  choose,
  type Column,
  countOf,
  filterRows,
  FOLDER,
  isShown,
  NO_CHOICE,
  nextSort,
  type Row,
  shownValue,
  sortRows,
  stepSort,
  valueOf,
  withValue,
  writeCell,
} from "./model.ts";

const col = (key: string, kind: Column["kind"], more: Partial<Column> = {}): Column => ({
  key,
  kind,
  from: "type",
  entries: 0,
  ...more,
});
const row = (title: string, values: Record<string, unknown>, folder = "02 People"): Row => ({
  path: `${folder}/${title}.md`,
  title,
  folder,
  typeFrom: "folder",
  values,
});

const house = col("house", "link", { to: "group" });
const species = col("species", "text", { value: "human" });
const age = col("age", "number");
const born = col("born", "when", { from: "date" });
const talks = col("chattable", "checkbox", { value: true });
const title = col("title", "text", { from: "own" });

describe("what a cell shows", () => {
  it("is the entry's own value, else the type's, else nothing", () => {
    expect(shownValue(row("Mira", { species: "elf" }), species)).toEqual({
      value: "elf",
      fromType: false,
    });
    expect(shownValue(row("Ruun", {}), species)).toEqual({ value: "human", fromType: true });
    expect(shownValue(row("Ruun", {}), age)).toEqual({ value: undefined, fromType: false });
    // A checkbox switched off is the entry's own word.
    expect(shownValue(row("Ruun", { chattable: false }), talks).value).toBe(false);
  });

  it("reads as words: links by their name, lists joined, checkboxes yes or no", () => {
    expect(cellText(row("Mira", { house: "[[Tide Singers]]" }), house)).toBe("Tide Singers");
    expect(cellText(row("Mira", { house: "[[04/Tide|the Singers]]" }), house)).toBe("the Singers");
    expect(cellText(row("Mira", { title: ["Keeper", "Singer"] }), title)).toBe("Keeper, Singer");
    expect(cellText(row("Mira", {}), talks)).toBe("yes");
    expect(cellText(row("Mira", {}), age)).toBe("");
  });

  it("counts a type's entries in words", () => {
    expect(countOf("person", 12)).toBe("12 people");
    expect(countOf("person", 1)).toBe("1 person");
    expect(countOf("deity", 2)).toBe("2 deities");
    expect(countOf("place", 3)).toBe("3 places");
  });
});

describe("the columns this device shows", () => {
  it("shows the type's properties and dates, not keys only some entries have, nor Frontier's own", () => {
    expect([house, born, title, talks].map((c) => isShown(c, NO_CHOICE))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it("keeps only what differs from the usual", () => {
    const shown = choose(NO_CHOICE, title, true);
    expect(shown).toEqual({ show: ["title"], hide: [] });
    const hidden = choose(shown, house, false);
    expect(hidden).toEqual({ show: ["title"], hide: ["house"] });
    expect(isShown(house, hidden)).toBe(false);
    expect(choose(choose(hidden, house, true), title, false)).toEqual(NO_CHOICE);
  });
});

describe("sorting", () => {
  const rows = [
    row("Ruun", { age: 30, born: "about 310" }),
    row("Mira", { age: 4, born: "270-290" }),
    row("Oren", {}),
    row("Ada", { age: 100, born: "the Long Night" }, "05 Odd"),
  ];
  const names = (list: Row[]) => list.map((r) => r.title);

  it("goes up, down, then back to the name", () => {
    expect(nextSort(BY_NAME, "age")).toEqual({ key: "age", down: false });
    expect(nextSort({ key: "age", down: false }, "age")).toEqual({ key: "age", down: true });
    expect(nextSort({ key: "age", down: true }, "age")).toEqual(BY_NAME);
  });

  it("sorts numbers as numbers and dates by year where it can, empty cells last both ways", () => {
    expect(names(sortRows(rows, [age], { key: "age", down: false }))).toEqual([
      "Mira",
      "Ruun",
      "Ada",
      "Oren",
    ]);
    expect(names(sortRows(rows, [age], { key: "age", down: true }))).toEqual([
      "Ada",
      "Ruun",
      "Mira",
      "Oren",
    ]);
    // 270-290 starts before about 310 (300-320); words come after years.
    expect(names(sortRows(rows, [born], { key: "born", down: false }))).toEqual([
      "Mira",
      "Ruun",
      "Ada",
      "Oren",
    ]);
    expect(names(sortRows(rows, [], BY_NAME))).toEqual(["Ada", "Mira", "Oren", "Ruun"]);
    expect(names(sortRows(rows, [], { key: FOLDER, down: true }))[0]).toBe("Ada");
  });

  it("steps the phone's chip through the name and each column", () => {
    let s = BY_NAME;
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) {
      s = stepSort(s, [age]);
      seen.push(`${s.key ?? "name"}${s.down ? "↓" : "↑"}`);
    }
    expect(seen).toEqual(["name↓", "age↑", "age↓", "name↑", "name↓"]);
  });
});

describe("finding", () => {
  const rows = [
    row("Mira", { house: "[[Tide Singers]]" }),
    row("Ruun", { species: "elf" }),
    row("Oren", {}),
  ];
  const names = (list: Row[]) => list.map((r) => r.title);

  it("finds every word in any cell, the type's values included", () => {
    expect(names(filterRows(rows, [house, species], "tide", []))).toEqual(["Mira"]);
    expect(names(filterRows(rows, [house, species], "human", []))).toEqual(["Mira", "Oren"]);
    expect(names(filterRows(rows, [house, species], "ruun elf", []))).toEqual(["Ruun"]);
  });

  it("shows only the entries with nothing in a column", () => {
    expect(names(filterRows(rows, [house, species], "", ["house"]))).toEqual(["Ruun", "Oren"]);
    // The type's value fills the gap.
    expect(names(filterRows(rows, [house, species], "", ["species"]))).toEqual([]);
  });
});

describe("writing a cell", () => {
  const text = "---\nSpecies: elf\n---\n# Mira\n";

  it("writes the key with the entry's own spelling, and takes it away when emptied", () => {
    expect(writeCell(text, species, "dwarf")).toBe("---\nSpecies: dwarf\n---\n# Mira\n");
    expect(writeCell(text, species, null)).toBe("---\n---\n# Mira\n");
    // The type's own value is not written: the entry reads it from the type.
    expect(writeCell(text, species, "human")).toBe("---\n---\n# Mira\n");
    expect(writeCell("# Oren\n", age, 12)).toBe("---\nage: 12\n---\n# Oren\n");
    expect(writeCell(text, species, "elf")).toBe(text);
  });

  it("writes a date into the entry's dates", () => {
    const once = writeCell("# Oren\n", born, "about 300");
    expect(readFields(once).time).toEqual([{ what: "born", when: "about 300" }]);
    const again = writeCell(once, born, "310");
    expect(readFields(again).time).toEqual([{ what: "born", when: "310" }]);
    expect(readFields(writeCell(again, born, "")).time).toEqual([]);
  });

  it("refuses an entry whose properties cannot be read", () => {
    expect(() => writeCell("---\nkey: : :\n---\n", species, "x")).toThrow("cannot be read");
  });

  it("reads what was typed as the column's kind", () => {
    expect(valueOf(age, "12")).toBe(12);
    expect(() => valueOf(age, "twelve")).toThrow("Write a number");
    expect(valueOf(house, "Tide Singers")).toBe("[[Tide Singers]]");
    expect(valueOf(born, "  ")).toBeNull();
    expect(valueOf(col("rank", "choice", { options: ["low"] }), "low")).toBe("low");
  });

  it("shows the row as written, with the dot", () => {
    const r = withValue(row("Mira", { species: "elf" }), species, "human");
    expect(r.values).toEqual({});
    expect(r.draft).toBe(true);
  });
});

describe("offline", () => {
  it("keeps a type's table as a device answer", () => {
    expect(routeOf("/api/types/person/entries")).toEqual({ kind: "stored", shape: "typeTable" });
  });
});
