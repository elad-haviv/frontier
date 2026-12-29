import type { PrivateNote } from "@frontier/schema";
import { createContext, useContext } from "react";
import { readOwn, writeOwn } from "../../personStorage.ts";

/** What a note holds while it is written. */
export interface NoteText {
  title: string;
  text: string;
  ai: boolean;
}

/** A note to open in the full editor: one that exists, or a new one (on the entry, or under a note). */
export interface NoteRequest {
  path: string;
  note: PrivateNote | null;
  parent: string | null;
  /** What a new note starts with, or what was already typed elsewhere. */
  start?: NoteText;
  /** Whether search and the AI help read a new note, unless `start` says. */
  ai: boolean;
  /** The server has kept the note. */
  onSaved: () => void;
}

/** Opens a note in the full editor, which the shell draws; null outside the shell. */
export const NoteEditing = createContext<((request: NoteRequest) => void) | null>(null);
export const useNoteEditing = () => useContext(NoteEditing);

const WHAT = "noteDrafts";
/** Unsaved texts kept on the device; the oldest go first. */
const MOST = 20;
type Drafts = Record<string, NoteText>;
const isDrafts = (raw: unknown): Drafts | null =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Drafts) : null;

/** Under what the unsaved text of a note is kept. */
export const draftKey = (r: Pick<NoteRequest, "path" | "note" | "parent">): string =>
  r.note ? `note:${r.note.id}` : `new:${r.parent ?? ""}:${r.path}`;

export function readDraft(key: string): NoteText | null {
  const d = readOwn(WHAT, isDrafts)?.[key];
  return d && typeof d.title === "string" && typeof d.text === "string"
    ? { title: d.title, text: d.text, ai: d.ai !== false }
    : null;
}

/** Keeps the unsaved text of a note on the device; null forgets it. */
export function writeDraft(key: string, draft: NoteText | null): void {
  const all = readOwn(WHAT, isDrafts) ?? {};
  if (!draft && !(key in all)) return;
  delete all[key];
  if (draft) all[key] = draft;
  const keys = Object.keys(all);
  for (const old of keys.slice(0, Math.max(0, keys.length - MOST))) delete all[old];
  writeOwn(WHAT, Object.keys(all).length ? all : null);
}

export const sameText = (a: NoteText, b: NoteText): boolean =>
  a.title === b.title && a.text === b.text && a.ai === b.ai;
