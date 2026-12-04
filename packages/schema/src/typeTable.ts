/**
 * `GET /api/types/:name/entries` (stage 36): a type's entries as a table. One column per property
 * the type gives, then the type's usual dates, then the keys only some entries carry; one row per
 * entry of the type, as the author sees it, with each value as the entry wrote it.
 */
import { z } from "zod";
import { TYPE_PROP_KINDS, TypeProp } from "./entryTypes.js";

/** What a column holds: a kind of property, a date in the lore's words, or what only the text shows. */
export const TYPE_COLUMN_KINDS = [...TYPE_PROP_KINDS, "when", "other"] as const;
export type TypeColumnKind = (typeof TYPE_COLUMN_KINDS)[number];

export const TypeTableColumn = z.object({
  /** The property's key as the type writes it, or the date's name. */
  key: z.string(),
  /**
   * `type`: a property of the type. `date`: one of the type's usual dates, read from `time`.
   * `own`: a key some entries write that the type does not give.
   */
  from: z.enum(["type", "date", "own"]),
  kind: z.enum(TYPE_COLUMN_KINDS),
  /** For a link: the type it points at. */
  to: z.string().optional(),
  /** For a choice: what can be chosen. */
  options: z.array(z.string()).optional(),
  /** The value the type gives every entry that has none of its own. */
  value: TypeProp.shape.value,
  /** How many of the rows write a value of their own here. */
  entries: z.number().int().min(0),
});
export type TypeTableColumn = z.infer<typeof TypeTableColumn>;

export const TypeTableRow = z.object({
  path: z.string(),
  title: z.string(),
  /** The folder the entry is in; "" for the top. */
  folder: z.string(),
  /** Whether the entry says it is of the type itself, or has it from its folder. */
  typeFrom: z.enum(["field", "folder"]),
  /** What the entry writes, by column key: a property's value, or a date's words. */
  values: z.record(z.unknown()),
  /** Where links in the values lead: the text between the brackets, to the entry's path. */
  targets: z.record(z.string()).optional(),
  /** The properties block cannot be read; the row is not edited from the table. */
  unreadable: z.literal(true).optional(),
  /** The entry has unsaved changes. */
  draft: z.literal(true).optional(),
  /** The file is read-only. */
  readOnly: z.literal(true).optional(),
});
export type TypeTableRow = z.infer<typeof TypeTableRow>;

export const TypeTableResponse = z.object({
  /** The type's name as the types file writes it. */
  type: z.string(),
  /** The folders that give the type. */
  folders: z.array(z.string()),
  columns: z.array(TypeTableColumn),
  rows: z.array(TypeTableRow),
});
export type TypeTableResponse = z.infer<typeof TypeTableResponse>;
