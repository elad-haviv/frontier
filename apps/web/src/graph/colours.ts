/**
 * The colour of each node: its nearest folder's own colour, else its top-level folder's (its own
 * or the one the server gave it), as the light or the dark value for the page's theme. A node at
 * the top level, or whose folder has none, is drawn in the faint ink, given here as null.
 */
import { FOLDER_COLOR_NAMES, FOLDER_COLORS, type FolderColor } from "@frontier/schema";
import { useSyncExternalStore } from "react";
import type { GraphModel, ModelNode } from "./model.ts";

export type Theme = "light" | "dark";

const DARK = "(prefers-color-scheme: dark)";

/** The theme the page is drawn in now. */
export function currentTheme(): Theme {
  return typeof window !== "undefined" && window.matchMedia?.(DARK).matches ? "dark" : "light";
}

/** The page's theme, kept up to date when the colour scheme changes. */
export function useTheme(): Theme {
  return useSyncExternalStore((changed) => {
    const query = window.matchMedia?.(DARK);
    query?.addEventListener("change", changed);
    return () => query?.removeEventListener("change", changed);
  }, currentTheme);
}

/** A named folder colour for the theme; null stays null, the neutral colour. */
export function folderColour(color: FolderColor | null | undefined, theme: Theme): string | null {
  return color ? FOLDER_COLORS[color][theme] : null;
}

/** The colour name a node takes: nearest coloured folder first, then its top-level folder's. */
export function colourNameOf(model: GraphModel, node: ModelNode): FolderColor | null {
  if (node.top === null) return null;
  let best: { path: string; color: FolderColor } | null = null;
  for (const n of model.nested) {
    if (node.folder !== n.path && !node.folder.startsWith(n.path + "/")) continue;
    if (!best || n.path.length > best.path.length) best = n;
  }
  if (best) return best.color;
  return model.folders.find((f) => f.path === node.top)?.color ?? null;
}

/** Every node's colour by index, for drawing. */
export function nodeColours(model: GraphModel, theme: Theme): (string | null)[] {
  return model.nodes.map((n) => folderColour(colourNameOf(model, n), theme));
}

// Stage 37: colouring by type or by a property's value.

/** What colours the graph: the folder, the type, or one of the properties (`prop:<key>`). */
export type ColourBy = "folder" | "type" | `prop:${string}`;

/** The row of the entries that have no value: "No type", "No allegiance". */
export const NO_VALUE = "";
/** The row of a property's values past the colours: they share "Other". */
export const OTHER = "\u0000other";

/** The colours a property's values take, in order: the folder colours but slate, near the ring. */
export const VALUE_COLOURS: FolderColor[] = FOLDER_COLOR_NAMES.filter((c) => c !== "slate");

/** One row of the legend: a value, its colour and how many entries have it. */
export interface LegendRow {
  key: string;
  label: string;
  /** Null is the neutral colour. */
  color: FolderColor | null;
  /** The row of entries with no value, drawn as a ring. */
  hollow?: boolean;
  /** A type's colour it did not choose. */
  auto?: boolean;
  count: number;
}

export interface Colouring {
  by: ColourBy;
  /** What the legend is headed: "Folder", "Type", or the property's key. */
  name: string;
  /** The rows of the values entries have, in the legend's order. */
  rows: LegendRow[];
  /** By node: its row's key, or null when the colouring leaves it out (a top-level note). */
  rowOf: (string | null)[];
  /** By node: its colour's name; null for the neutral colour. */
  colourOf: (FolderColor | null)[];
  /** By node: it has no value, and is drawn as a ring. */
  hollow: boolean[];
}

const lower = (s: string) => s.toLowerCase();

/** The choices of "Colour by": Folder, Type, then each property with the types that have it. */
export function colourChoices(model: GraphModel): { by: ColourBy; label: string }[] {
  return [
    { by: "folder", label: "Folder" },
    { by: "type", label: "Type" },
    ...model.props.map((p) => ({
      by: `prop:${p.key}` as const,
      label: `${p.key} (${p.types.join(", ")})`,
    })),
  ];
}

/** The colouring asked for, or by folder when it names a property no type has any more. */
export function knownBy(model: GraphModel, by: ColourBy): ColourBy {
  if (by === "folder" || by === "type") return by;
  return model.props.some((p) => `prop:${p.key}` === by) ? by : "folder";
}

/** The type row each node is in: the types file's spelling of its type, else its own word. */
export function typeRowsOf(model: GraphModel): string[] {
  const names = new Map(model.types.map((t) => [lower(t.name), t.name]));
  return model.nodes.map((n) =>
    n.type === null ? NO_VALUE : (names.get(lower(n.type)) ?? n.type),
  );
}

const countRows = (rowOf: (string | null)[]) => {
  const m = new Map<string, number>();
  for (const k of rowOf) if (k !== null) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
};

/** How the graph is coloured by folder, type or a property, with its legend. */
export function colouring(model: GraphModel, asked: ColourBy): Colouring {
  const by = knownBy(model, asked);
  if (by === "folder") {
    const rowOf = model.nodes.map((n) => n.top);
    const n = countRows(rowOf);
    return {
      by,
      name: "Folder",
      rows: model.folders.map((f) => ({
        key: f.path,
        label: f.path,
        color: f.color,
        count: n.get(f.path) ?? 0,
      })),
      rowOf,
      colourOf: model.nodes.map((node) => colourNameOf(model, node)),
      hollow: model.nodes.map(() => false),
    };
  }
  if (by === "type") {
    const rowOf = typeRowsOf(model);
    const n = countRows(rowOf);
    const listed = new Set(model.types.map((t) => t.name));
    const strays = [...n.keys()]
      .filter((k) => k !== NO_VALUE && !listed.has(k))
      .sort((a, b) => a.localeCompare(b));
    const rows: LegendRow[] = [
      ...model.types
        .filter((t) => n.has(t.name))
        .map((t) => ({
          key: t.name,
          label: t.name,
          color: t.color,
          ...(t.auto ? { auto: true } : {}),
          count: n.get(t.name)!,
        })),
      ...strays.map((k) => ({ key: k, label: k, color: null, count: n.get(k)! })),
    ];
    return withNoValue(by, "Type", "No type", rows, rowOf, n);
  }
  const key = by.slice("prop:".length);
  const prop = model.props.find((p) => p.key === key)!;
  const values = model.nodes.map((node) => {
    const v = node.props?.[key];
    return v === undefined ? NO_VALUE : String(v);
  });
  const n = countRows(values);
  const label = (v: string) =>
    prop.kind === "checkbox"
      ? v === "true"
        ? "yes"
        : "no"
      : prop.kind === "link"
        ? (model.nodes[model.byPath.get(v) ?? -1]?.title ?? v)
        : v;
  // A choice's options in their order, then what entries wrote besides; links by how often used.
  const used = [...n.keys()].filter((v) => v !== NO_VALUE);
  const byUse = (a: string, b: string) => n.get(b)! - n.get(a)! || label(a).localeCompare(label(b));
  const options = prop.options ?? [];
  const order =
    prop.kind === "checkbox"
      ? ["true", "false"]
      : prop.kind === "choice"
        ? [...options, ...used.filter((v) => !options.includes(v)).sort(byUse)]
        : used.sort(byUse);
  const colourOfValue = new Map(order.map((v, i) => [v, VALUE_COLOURS[i]]));
  const rowOf = values.map((v) => (v === NO_VALUE || colourOfValue.get(v) ? v : OTHER));
  const rows: LegendRow[] = order
    .filter((v) => colourOfValue.get(v) && n.has(v))
    .map((v) => ({ key: v, label: label(v), color: colourOfValue.get(v)!, count: n.get(v)! }));
  const others = rowOf.filter((r) => r === OTHER).length;
  if (others > 0) rows.push({ key: OTHER, label: "Other", color: null, count: others });
  return withNoValue(by, key, `No ${key}`, rows, rowOf, countRows(rowOf));
}

/** The colouring with the row of entries that have no value last, drawn as a ring. */
function withNoValue(
  by: ColourBy,
  name: string,
  none: string,
  rows: LegendRow[],
  rowOf: string[],
  counts: Map<string, number>,
): Colouring {
  const colours = new Map(rows.map((r) => [r.key, r.color]));
  const empty = counts.get(NO_VALUE) ?? 0;
  const last: LegendRow[] =
    empty > 0 ? [{ key: NO_VALUE, label: none, color: null, hollow: true, count: empty }] : [];
  return {
    by,
    name,
    rows: [...rows, ...last],
    rowOf,
    colourOf: rowOf.map((k) => colours.get(k) ?? null),
    hollow: rowOf.map((k) => k === NO_VALUE),
  };
}

/** Every node's colour by index, for drawing, as the colouring gives it. */
export function colouringColours(c: Colouring, theme: Theme): (string | null)[] {
  return c.colourOf.map((name) => folderColour(name, theme));
}
