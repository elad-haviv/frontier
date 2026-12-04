/**
 * The table of a type's entries (stage 36), without React: what a cell shows, sorting, finding,
 * the columns this device shows, and the change a cell writes into an entry's text.
 */
import {
  SYSTEM_PROPS,
  type TypeTableColumn,
  type TypeTableResponse,
  type TypeTableRow,
} from "@frontier/schema";
import { parseWhen } from "@frontier/time";
import {
  FrontmatterError,
  isThingKind,
  linkOf,
  propertyValue,
  readFields,
  readFrontmatter,
  removeFrontmatterKey,
  setFrontmatterKey,
  setTime,
} from "@frontier/vault";
import { readOwn, writeOwn } from "../../personStorage.ts";

export type Column = TypeTableColumn;
export type Row = TypeTableRow;
export type Table = TypeTableResponse;

const lower = (s: string) => s.toLowerCase();

export const isEmpty = (v: unknown): boolean =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/** What a property is called in a heading: a property Frontier uses by its label. */
export const columnLabel = (col: Column): string => SYSTEM_PROPS[lower(col.key)]?.label ?? col.key;

/** The entries of a type, in words: "12 people", "1 place". */
export function countOf(type: string, n: number): string {
  return `${n} ${n === 1 ? type : pluralOf(type)}`;
}

/** A type's name for many: "people", "deities", "places". */
export function pluralOf(type: string): string {
  const t = type.toLowerCase();
  if (t === "person") return type.slice(0, 1) === "P" ? "People" : "people";
  if (/[^aeiou]y$/.test(t)) return `${type.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/.test(t)) return `${type}es`;
  return `${type}s`;
}

/** The value a cell shows: the entry's own, or else the one its type gives. */
export function shownValue(row: Row, col: Column): { value: unknown; fromType: boolean } {
  const own = row.values[col.key];
  const set = col.kind === "checkbox" ? typeof own === "boolean" : !isEmpty(own);
  if (set) return { value: own, fromType: false };
  if (col.value !== undefined) return { value: col.value, fromType: true };
  return { value: undefined, fromType: false };
}

/** What a link's words say: the label after "|", else the last part of the name. */
export function linkLabel(inner: string): string {
  const bar = inner.indexOf("|");
  return bar === -1 ? (inner.split("/").pop() ?? inner) : inner.slice(bar + 1);
}

/** A value as plain words, for finding and for the phone's cards. Empty is "". */
export function valueText(value: unknown, kind: Column["kind"]): string {
  if (isEmpty(value)) return "";
  if (kind === "checkbox") return value === true ? "yes" : "no";
  const one = (v: unknown) => {
    const link = linkOf(v);
    return link !== null ? linkLabel(link) : String(v);
  };
  if (Array.isArray(value)) return value.map(one).join(", ");
  if (isThingKind(kind)) return String(value);
  return one(value);
}

/** A cell's words: the value in use, own or the type's. */
export const cellText = (row: Row, col: Column): string =>
  valueText(shownValue(row, col).value, col.kind);

// ---- Columns this device shows (decision D) ------------------------------------------------

/** What this device was told about a type's columns: shown beyond the usual, or hidden. */
export interface ColumnChoice {
  show: string[];
  hide: string[];
}

export const NO_CHOICE: ColumnChoice = { show: [], hide: [] };

/** Shown unless hidden: the type's properties (but those only Frontier reads) and its dates. */
export const shownByDefault = (col: Column): boolean =>
  col.from !== "own" && !SYSTEM_PROPS[lower(col.key)];

export function isShown(col: Column, choice: ColumnChoice): boolean {
  if (choice.show.includes(col.key)) return true;
  return shownByDefault(col) && !choice.hide.includes(col.key);
}

/** The choice with one column shown or hidden. */
export function choose(choice: ColumnChoice, col: Column, show: boolean): ColumnChoice {
  const rest = {
    show: choice.show.filter((k) => k !== col.key),
    hide: choice.hide.filter((k) => k !== col.key),
  };
  if (show === shownByDefault(col)) return rest;
  return show
    ? { ...rest, show: [...rest.show, col.key] }
    : { ...rest, hide: [...rest.hide, col.key] };
}

const PREFS = "typeColumns";

function validChoices(raw: unknown): Record<string, ColumnChoice> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Record<string, ColumnChoice> = {};
  const strings = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  for (const [type, c] of Object.entries(raw as Record<string, unknown>)) {
    const v = c as { show?: unknown; hide?: unknown } | null;
    out[type] = { show: strings(v?.show), hide: strings(v?.hide) };
  }
  return out;
}

/** The columns chosen on this device for a type, for the signed-in person in the open project. */
export function readChoice(type: string): ColumnChoice {
  return readOwn(PREFS, validChoices)?.[lower(type)] ?? NO_CHOICE;
}

export function saveChoice(type: string, choice: ColumnChoice): void {
  const all = readOwn(PREFS, validChoices) ?? {};
  if (choice.show.length === 0 && choice.hide.length === 0) delete all[lower(type)];
  else all[lower(type)] = choice;
  writeOwn(PREFS, Object.keys(all).length ? all : null);
}

// ---- Sorting and finding -------------------------------------------------------------------

/** By name (key null) or by a column, up or down. */
export interface Sort {
  key: string | null;
  down: boolean;
}

export const BY_NAME: Sort = { key: null, down: false };

/** The key that sorts by the folder, which is not a property. */
export const FOLDER = "\u0000folder";

/** A heading clicked: up, then down, then back to the name. */
export function nextSort(sort: Sort, key: string | null): Sort {
  if (sort.key !== key) return { key, down: false };
  if (!sort.down) return { key, down: true };
  return BY_NAME;
}

/** The phone's "Sort" chip: the name up and down, then each shown column up and down, round. */
export function stepSort(sort: Sort, columns: Column[]): Sort {
  const steps: Sort[] = [
    BY_NAME,
    { key: null, down: true },
    ...columns.flatMap((c) => [
      { key: c.key, down: false },
      { key: c.key, down: true },
    ]),
  ];
  const at = steps.findIndex((s) => s.key === sort.key && s.down === sort.down);
  return steps[(at + 1) % steps.length]!;
}

type Key = { n: number } | { s: string } | null;

/** What a cell sorts by: a number, a year where a date can be read, else its words. */
function sortKey(row: Row, col: Column): Key {
  const { value } = shownValue(row, col);
  if (isEmpty(value)) return null;
  if (col.kind === "number" && typeof value === "number") return { n: value };
  if (col.kind === "checkbox") return { n: value === true ? 1 : 0 };
  if (col.kind === "when" || col.kind === "date") {
    const text = String(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return { s: text };
    const read = parseWhen(text, { part: "start" });
    if (read.kind === "years") return { n: read.low };
  }
  return { s: valueText(value, col.kind).toLowerCase() };
}

const byName = (a: Row, b: Row) =>
  a.title.localeCompare(b.title, undefined, { sensitivity: "base", numeric: true }) ||
  a.path.localeCompare(b.path);

function compareKeys(a: Key, b: Key): number {
  if (a && b && "n" in a && "n" in b) return a.n - b.n;
  // A number comes before words, so years read and years not read keep apart.
  if (a && b && "n" in a) return -1;
  if (a && b && "n" in b) return 1;
  return (a as { s: string }).s.localeCompare((b as { s: string }).s, undefined, {
    numeric: true,
  });
}

/** The rows in order. Empty cells always go last, whichever way the column sorts. */
export function sortRows(rows: Row[], columns: Column[], sort: Sort): Row[] {
  const col = sort.key === null ? null : columns.find((c) => c.key === sort.key);
  const sign = sort.down ? -1 : 1;
  if (!col && sort.key !== FOLDER) return [...rows].sort((a, b) => sign * byName(a, b));
  const keyed = rows.map((row) => ({
    row,
    key: col ? sortKey(row, col) : row.folder ? { s: row.folder.toLowerCase() } : null,
  }));
  keyed.sort((a, b) => {
    if (a.key === null || b.key === null) {
      if (a.key === b.key) return byName(a.row, b.row);
      return a.key === null ? 1 : -1;
    }
    return sign * compareKeys(a.key, b.key) || byName(a.row, b.row);
  });
  return keyed.map((k) => k.row);
}

/**
 * The rows that hold every word of `query` in their name, folder or a shown cell, and that have
 * nothing in each column of `missing` ("Show only: no house yet").
 */
export function filterRows(
  rows: Row[],
  columns: Column[],
  query: string,
  missing: string[],
): Row[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const gaps = columns.filter((c) => missing.includes(c.key));
  return rows.filter((row) => {
    if (gaps.some((c) => !isEmpty(shownValue(row, c).value))) return false;
    if (words.length === 0) return true;
    const text = [row.title, row.folder, ...columns.map((c) => cellText(row, c))]
      .join(" \u0000 ")
      .toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

// ---- Writing a cell ------------------------------------------------------------------------

export const UNREADABLE = "The properties block of this entry cannot be read. Fix it in the text.";

/**
 * The value to write for what was typed or chosen in a cell. A date in the lore's words and a
 * choice are written as they are; the other kinds as the Properties panel writes them. Throws a
 * plain-worded Error for what cannot be written (a number that is not one).
 */
export function valueOf(col: Column, input: string | boolean | string[]): unknown {
  if (col.kind === "when" || col.kind === "choice") {
    const raw = String(input).trim();
    return raw === "" ? null : raw;
  }
  if (col.kind === "other") throw new Error("Change this one in the text.");
  return propertyValue(col.kind, input);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The entry's text with one cell changed. An empty value takes the key away, so a value the type
 * gives applies again; so does the type's own value. A date changes the entry's `time` list.
 */
export function writeCell(text: string, col: Column, value: unknown): string {
  if (col.kind === "when") {
    const time = readFields(text).time;
    const at = time.findIndex((t) => t.what === col.key);
    const when = typeof value === "string" ? value.trim() : "";
    if (when === "")
      return at === -1
        ? text
        : setTime(
            text,
            time.filter((_, i) => i !== at),
          );
    if (at !== -1 && time[at]!.when === when) return text;
    return setTime(
      text,
      at === -1
        ? [...time, { what: col.key, when }]
        : time.map((t, i) => (i === at ? { ...t, when } : t)),
    );
  }
  const { data, error } = readFrontmatter(text);
  if (error) throw new FrontmatterError(UNREADABLE);
  const key = Object.keys(data ?? {}).find((k) => lower(k) === lower(col.key));
  const none = isEmpty(value) || (col.from === "type" && same(value, col.value));
  if (none) return key ? removeFrontmatterKey(text, key) : text;
  if (key !== undefined && same(data?.[key], value)) return text;
  return setFrontmatterKey(text, key ?? col.key, value);
}

/** The row as it reads after a cell was written. */
export function withValue(row: Row, col: Column, value: unknown): Row {
  const values = { ...row.values };
  const none = isEmpty(value) || (col.from === "type" && same(value, col.value));
  if (none) delete values[col.key];
  else values[col.key] = value;
  return { ...row, values, draft: true };
}
