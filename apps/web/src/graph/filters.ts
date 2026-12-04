/**
 * The graph's filters (stage 37): what colours it, and what is hidden, by folder, by type and by
 * the values of the properties a graph can colour by, and whether entries left without links are
 * hidden. All of them apply together: an entry is shown when none of them hides it.
 *
 * Kept on the device for each project (`frontier.graph.filters`). A folder, type or value that no
 * longer exists is ignored; a new one starts shown. Storage may be full or blocked, so every read
 * and write is tried.
 */
import { projectKey } from "../projectStorage.ts";
import { type ColourBy, colouring, type Colouring, knownBy, typeRowsOf } from "./colours.ts";
import { APPENDICES, filterGraph, type GraphModel, type Shown, tickedFolders } from "./model.ts";

export interface GraphFilters {
  by: ColourBy;
  /** The top-level folders the author ticked (true) or unticked (false). */
  folders: Record<string, boolean>;
  /** The type rows hidden ("" is "No type"). */
  types: string[];
  /** By property: the value rows hidden. */
  values: Record<string, string[]>;
  /** Entries left without a shown link are hidden. */
  orphans: boolean;
}

export const NO_FILTERS: GraphFilters = {
  by: "folder",
  folders: {},
  types: [],
  values: {},
  orphans: false,
};

const KEY = "frontier.graph.filters";

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];

/** The filters kept on this device for the project, or none. */
export function readFilters(): GraphFilters {
  try {
    const raw = localStorage.getItem(projectKey(KEY));
    if (!raw) return NO_FILTERS;
    const v = JSON.parse(raw) as Partial<Record<keyof GraphFilters, unknown>>;
    const by =
      v.by === "folder" || v.by === "type" || (typeof v.by === "string" && v.by.startsWith("prop:"))
        ? (v.by as ColourBy)
        : "folder";
    const folders: Record<string, boolean> = {};
    if (v.folders && typeof v.folders === "object") {
      for (const [k, on] of Object.entries(v.folders)) if (typeof on === "boolean") folders[k] = on;
    }
    const values: Record<string, string[]> = {};
    if (v.values && typeof v.values === "object") {
      for (const [k, list] of Object.entries(v.values)) {
        const hidden = strings(list);
        if (hidden.length > 0) values[k] = hidden;
      }
    }
    return { by, folders, types: strings(v.types), values, orphans: v.orphans === true };
  } catch {
    return NO_FILTERS;
  }
}

export function writeFilters(filters: GraphFilters): void {
  try {
    localStorage.setItem(projectKey(KEY), JSON.stringify(filters));
  } catch {
    /* the filters last only while the page is open */
  }
}

/** The colourings whose rows can be hidden: the folder, the type, and each property. */
const propKey = (by: ColourBy) => (by.startsWith("prop:") ? by.slice("prop:".length) : null);

/** The rows of a colouring that are hidden. */
export function hiddenRows(model: GraphModel, f: GraphFilters, by: ColourBy): Set<string> {
  if (by === "folder") {
    const ticked = tickedFolders(model, new Map(Object.entries(f.folders)));
    return new Set(model.folders.map((x) => x.path).filter((p) => !ticked.has(p)));
  }
  if (by === "type") return new Set(f.types);
  return new Set(f.values[propKey(by)!] ?? []);
}

/** What is shown with every filter applied. */
export function applyFilters(model: GraphModel, f: GraphFilters): Shown {
  const ticked = tickedFolders(model, new Map(Object.entries(f.folders)));
  const types = new Set(f.types);
  const typeRows = types.size > 0 ? typeRowsOf(model) : [];
  const props = Object.entries(f.values)
    .filter(([key, hidden]) => hidden.length > 0 && knownBy(model, `prop:${key}`) !== "folder")
    .map(([key, hidden]) => ({
      rows: colouring(model, `prop:${key}`).rowOf,
      hidden: new Set(hidden),
    }));
  const hidden = (i: number) =>
    (types.size > 0 && types.has(typeRows[i]!)) ||
    props.some((p) => p.rows[i] !== null && p.hidden.has(p.rows[i]!));
  return filterGraph(model, ticked, hidden, f.orphans);
}

/** One thing the filters hide, as the "Hidden:" line names it. */
export interface HiddenItem {
  by: ColourBy | "orphans";
  key: string;
  label: string;
}

/**
 * What the filters hide, by folder, type and value, for the "Hidden:" line and the Filters dot.
 * The appendices, hidden until ticked, are not named: that is the graph's default, not a filter.
 */
export function hiddenItems(model: GraphModel, f: GraphFilters): HiddenItem[] {
  const out: HiddenItem[] = [];
  for (const folder of model.folders) {
    if (f.folders[folder.path] === false && folder.path !== APPENDICES) {
      out.push({ by: "folder", key: folder.path, label: folder.path });
    }
  }
  const dims: ColourBy[] = ["type", ...Object.keys(f.values).map((k) => `prop:${k}` as const)];
  for (const by of dims) {
    const hidden = hiddenRows(model, f, by);
    if (hidden.size === 0 || knownBy(model, by) !== by) continue;
    const c = colouring(model, by);
    for (const row of c.rows) {
      if (!hidden.has(row.key)) continue;
      out.push({ by, key: row.key, label: by === "type" ? row.label : `${c.name}: ${row.label}` });
    }
  }
  if (f.orphans) out.push({ by: "orphans", key: "", label: "entries without links" });
  return out;
}

/** The filters with a row of a colouring shown or hidden. */
export function setRow(f: GraphFilters, by: ColourBy, key: string, shown: boolean): GraphFilters {
  if (by === "folder") return { ...f, folders: { ...f.folders, [key]: shown } };
  const without = (list: string[]) => list.filter((k) => k !== key);
  const next = (list: string[]) => (shown ? without(list) : [...without(list), key]);
  if (by === "type") return { ...f, types: next(f.types) };
  const prop = propKey(by)!;
  const values = { ...f.values, [prop]: next(f.values[prop] ?? []) };
  if (values[prop]!.length === 0) delete values[prop];
  return { ...f, values };
}

/** The filters showing only one row of a colouring, every other row of it hidden. */
export function onlyRow(f: GraphFilters, c: Colouring, key: string): GraphFilters {
  if (c.by === "folder") {
    const folders = { ...f.folders };
    for (const row of c.rows) folders[row.key] = row.key === key;
    return { ...f, folders };
  }
  const others = c.rows.map((r) => r.key).filter((k) => k !== key);
  if (c.by === "type") return { ...f, types: others };
  return { ...f, values: { ...f.values, [propKey(c.by)!]: others } };
}

/** The filters with one item of the "Hidden:" line shown again. */
export function showItem(f: GraphFilters, item: HiddenItem): GraphFilters {
  if (item.by === "orphans") return { ...f, orphans: false };
  return setRow(f, item.by, item.key, true);
}

/** Everything the "Hidden:" line names shown again; the colouring stays. */
export function showAll(f: GraphFilters): GraphFilters {
  const folders: Record<string, boolean> = {};
  for (const [k, on] of Object.entries(f.folders)) if (on) folders[k] = true;
  return { ...f, folders, types: [], values: {}, orphans: false };
}
