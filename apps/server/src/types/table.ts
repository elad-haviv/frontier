/**
 * A type's entries as a table (stage 36): its columns and its rows, worked out from the entries'
 * texts. Pure, so it is tested without a server; `routes/typeTable.ts` reads the texts.
 */
import type {
  TypeColumnKind,
  TypeLine,
  TypeTableColumn,
  TypeTableResponse,
  TypeTableRow,
} from "@frontier/schema";
import { customProperties, dirname, linkOf, readFields, stem } from "@frontier/vault";

/** One entry of the type, as the author sees it. */
export interface TableEntry {
  path: string;
  text: string;
  typeFrom: "field" | "folder";
  draft?: boolean;
  readOnly?: boolean;
}

const lower = (s: string) => s.toLowerCase();
const isEmpty = (v: unknown) =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/** Keys with a place of their own that are not columns: relations are read in the Relations tab. */
const NOT_COLUMNS = ["relations"];

/** The links a value holds: itself, or the items of a list. */
function linksIn(value: unknown): string[] {
  const all = Array.isArray(value) ? value : [value];
  return all.map(linkOf).filter((l): l is string => l !== null);
}

/**
 * The table of a type's entries. `resolve` says where a link written in an entry leads (the text
 * between the brackets), or null when no entry has that name.
 */
export function typeTable(
  type: TypeLine,
  folders: string[],
  entries: TableEntry[],
  resolve: (from: string, link: string) => string | null,
): TypeTableResponse {
  const given = new Set(type.props.map((p) => lower(p.key)));
  const rows: TypeTableRow[] = [];
  /** The keys only some entries write, in the order first met, with the kinds their values read as. */
  const own = new Map<string, { key: string; kinds: Map<TypeColumnKind, number> }>();

  for (const e of entries) {
    const props = customProperties(e.text);
    const values: Record<string, unknown> = {};
    const targets: Record<string, string> = {};
    if (props) {
      for (const p of props) {
        if (NOT_COLUMNS.includes(lower(p.key))) continue;
        const typed = type.props.find((t) => lower(t.key) === lower(p.key));
        const key = typed?.key ?? own.get(lower(p.key))?.key ?? p.key;
        if (!typed) {
          const known = own.get(lower(p.key)) ?? { key, kinds: new Map() };
          if (!isEmpty(p.value)) known.kinds.set(p.kind, (known.kinds.get(p.kind) ?? 0) + 1);
          own.set(lower(p.key), known);
        }
        if (p.value === undefined) continue;
        values[key] = p.value;
        for (const link of linksIn(p.value)) {
          const to = resolve(e.path, link);
          if (to) targets[link] = to;
        }
      }
      const time = type.dates.length ? readFields(e.text).time : [];
      for (const date of type.dates) {
        if (given.has(lower(date))) continue;
        const item = time.find((t) => t.what === date);
        if (item) values[date] = item.when;
      }
    }
    rows.push({
      path: e.path,
      title: stem(e.path),
      folder: dirname(e.path),
      typeFrom: e.typeFrom,
      values,
      ...(Object.keys(targets).length ? { targets } : {}),
      ...(props === null ? { unreadable: true as const } : {}),
      ...(e.draft ? { draft: true as const } : {}),
      ...(e.readOnly ? { readOnly: true as const } : {}),
    });
  }

  const count = (key: string) => rows.filter((r) => !isEmpty(r.values[key])).length;
  const columns: TypeTableColumn[] = [
    ...type.props.map((p) => ({
      key: p.key,
      from: "type" as const,
      kind: p.kind,
      ...(p.to ? { to: p.to } : {}),
      ...(p.options ? { options: p.options } : {}),
      ...(p.value !== undefined ? { value: p.value } : {}),
      entries: count(p.key),
    })),
    ...type.dates
      .filter((d) => !given.has(lower(d)))
      .map((d) => ({ key: d, from: "date" as const, kind: "when" as const, entries: count(d) })),
    ...[...own.values()]
      .filter((o) => !type.dates.some((d) => lower(d) === lower(o.key)))
      .map((o) => ({
        key: o.key,
        from: "own" as const,
        kind: kindOf(o.kinds),
        entries: count(o.key),
      }))
      // Keys no entry fills are left out: there is nothing in them to see.
      .filter((c) => c.entries > 0),
  ];
  return { type: type.name, folders, columns, rows };
}

/** The kind most values of a key read as; text when none has a value. */
function kindOf(kinds: Map<TypeColumnKind, number>): TypeColumnKind {
  if (kinds.has("other")) return "other";
  return [...kinds].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "text";
}
