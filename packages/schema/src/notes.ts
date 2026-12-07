/**
 * Stage 43: private notes on entries. Each person's own: nobody else in the project reads them,
 * and they are never part of the lore (not in the vault, its history, publish or exports).
 */
import { z } from "zod";

/** How deep follow-ups go: a note, its follow-ups, and theirs. */
export const NOTE_DEPTH = 3;
export const NOTE_TITLE_MAX = 200;
export const NOTE_TEXT_MAX = 20_000;

export const PrivateNoteId = z.string().regex(/^[a-z0-9]{12}$/);

/** A note as the server sends it to its owner. */
export const PrivateNote = z.object({
  id: PrivateNoteId,
  path: z.string(),
  /** The note it follows up, or null for a note on the entry itself. */
  parent: PrivateNoteId.nullable(),
  /** Its place among the notes with the same parent, lowest first. */
  order: z.number(),
  title: z.string(),
  text: z.string(),
  /** Whether search and the AI help may read it (on by default). */
  ai: z.boolean(),
  /** A picture in the library the note is about, such as one made from its prompt. */
  picture: z.string().nullable(),
  at: z.string(),
  editedAt: z.string().nullable(),
});
export type PrivateNote = z.infer<typeof PrivateNote>;

export const NewPrivateNote = z.object({
  path: z.string().min(1).max(1000),
  parent: PrivateNoteId.nullable().default(null),
  title: z.string().trim().max(NOTE_TITLE_MAX).default(""),
  text: z.string().max(NOTE_TEXT_MAX).default(""),
  ai: z.boolean().optional(),
});
export type NewPrivateNote = z.input<typeof NewPrivateNote>;

export const PrivateNoteChange = z.object({
  title: z.string().trim().max(NOTE_TITLE_MAX).optional(),
  text: z.string().max(NOTE_TEXT_MAX).optional(),
  ai: z.boolean().optional(),
});
export type PrivateNoteChange = z.infer<typeof PrivateNoteChange>;

/** Where a note goes: under `parent` (null: the entry), before `before` (null: at the end). */
export const PrivateNoteMove = z.object({
  parent: PrivateNoteId.nullable(),
  before: PrivateNoteId.nullable().default(null),
});
export type PrivateNoteMove = z.input<typeof PrivateNoteMove>;

export const PrivateNotesResponse = z.object({ notes: z.array(PrivateNote) });
export type PrivateNotesResponse = z.infer<typeof PrivateNotesResponse>;

/** A search of the person's own notes: the entries, with the words around the match. */
export const PrivateNoteHit = z.object({
  path: z.string(),
  title: z.string(),
  snippet: z.string(),
});
export type PrivateNoteHit = z.infer<typeof PrivateNoteHit>;
