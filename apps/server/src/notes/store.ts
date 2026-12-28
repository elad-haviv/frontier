/**
 * Stage 43: private notes on entries, kept as a working file in `/data/state/notes.json` (backed
 * up with the rest of the state). A note belongs to the person who wrote it, and only they ever
 * read it: every call here names the person, and the routes take it from the session, never from
 * the request. Notes are not lore: not in the library, its history, publish or any export.
 *
 * Notes are kept flat; a follow-up names the note it follows (`parent`), up to `NOTE_DEPTH`
 * levels, and `order` places a note among its siblings. They follow their entry when it is renamed
 * or moved, as comments do.
 */
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { NOTE_DEPTH, PrivateNote, type PrivateNoteChange } from "@frontier/schema";
import { z } from "zod";
import { ApiError } from "../errors.js";
import { movedPath } from "../publish/publish.js";
import type { StateFiles } from "../state/files.js";

/** Notes one person may keep on one entry, follow-ups included. */
export const MAX_NOTES_PER_ENTRY = 300;
/** Notes one person may keep in a project. */
export const MAX_NOTES_PER_PERSON = 5000;
/** How long a deleted note can be brought back by Undo. */
export const UNDO_MS = 10 * 60 * 1000;

const Stored = PrivateNote.extend({ person: z.string() });
type Stored = z.infer<typeof Stored>;
const File = z.object({ version: z.literal(1), notes: z.array(Stored) });

const newId = (): string => {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  return [...randomBytes(12)].map((b) => alphabet[b % 36]).join("");
};

const NOT_THERE = "That note is not there any more.";

/** A note as its owner reads it: without the person it belongs to. */
const shown = (n: Stored): PrivateNote => PrivateNote.parse(n);

/** The note and every follow-up under it, at any depth. */
function subtree(all: readonly Stored[], root: Stored): Stored[] {
  const out = [root];
  for (let i = 0; i < out.length; i++) {
    const at = out[i]!;
    for (const n of all) if (n.parent === at.id && n.person === at.person) out.push(n);
  }
  return out;
}

/** How many levels a note and its follow-ups take: 1 for a note with none. */
function height(all: readonly Stored[], root: Stored): number {
  const kids = all.filter((n) => n.parent === root.id && n.person === root.person);
  return 1 + Math.max(0, ...kids.map((k) => height(all, k)));
}

/** A note's level: 0 for a note on the entry, 1 for a follow-up, and so on. */
function depth(all: readonly Stored[], note: Stored): number {
  let d = 0;
  let at: Stored | undefined = note;
  while (at?.parent) {
    at = all.find((n) => n.id === at!.parent);
    d += 1;
  }
  return d;
}

export class PrivateNoteStore {
  private readonly file: string;
  private loaded: Promise<Stored[]> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  /** What was deleted lately, by the id of the note deleted, for Undo. Kept in memory only. */
  private readonly removed = new Map<string, { person: string; notes: Stored[]; at: number }>();

  constructor(
    stateDir: string,
    private readonly files: StateFiles,
  ) {
    this.file = join(stateDir, "notes.json");
  }

  private all(): Promise<Stored[]> {
    this.loaded ??= this.files.readJson(this.file, File).then((f) => f?.notes ?? []);
    return this.loaded;
  }

  /** Runs a change after every earlier one, so two at once cannot undo each other. */
  private apply<T>(work: (all: Stored[]) => { next: Stored[] | null; value: T }): Promise<T> {
    const run = this.queue.then(async () => {
      const { next, value } = work(await this.all());
      if (next) {
        this.loaded = Promise.resolve(next);
        await this.files.writeJson(this.file, { version: 1, notes: next });
      }
      return value;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private own(all: readonly Stored[], person: string, id: string): Stored {
    const found = all.find((n) => n.id === id && n.person === person);
    // Another person's note is answered as one that is not there.
    if (!found) throw new ApiError("not_found", NOT_THERE);
    return found;
  }

  /** The person's notes on an entry, in their order (parents before their follow-ups). */
  async forPath(person: string, path: string): Promise<PrivateNote[]> {
    const mine = (await this.all()).filter((n) => n.person === person && n.path === path);
    const byParent = new Map<string | null, Stored[]>();
    for (const n of mine) byParent.set(n.parent, [...(byParent.get(n.parent) ?? []), n]);
    const out: PrivateNote[] = [];
    const walk = (parent: string | null) => {
      for (const n of (byParent.get(parent) ?? []).sort((a, b) => a.order - b.order)) {
        out.push(shown(n));
        walk(n.id);
      }
    };
    walk(null);
    return out;
  }

  /**
   * Refuses, as not there, a note the person keeps from the AI (its switch is off), for a call an
   * AI app makes. With `whole`, also when a follow-up under it is kept from the AI.
   */
  async openToAi(person: string, id: string, whole = false): Promise<void> {
    const all = await this.all();
    const note = this.own(all, person, id);
    if (!note.ai) throw new ApiError("not_found", NOT_THERE);
    if (whole && subtree(all, note).some((n) => !n.ai)) {
      throw new ApiError(
        "not_allowed",
        "This note has a follow-up kept from AI help, so only its writer can delete it, in Frontier.",
      );
    }
  }

  /** How many notes the person has on each entry that has any. */
  async counts(person: string): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    for (const n of await this.all()) {
      if (n.person === person) out.set(n.path, (out.get(n.path) ?? 0) + 1);
    }
    return out;
  }

  add(
    person: string,
    input: {
      path: string;
      parent: string | null;
      title: string;
      text: string;
      ai?: boolean | undefined;
      picture?: string | null | undefined;
    },
    now = new Date(),
  ): Promise<PrivateNote> {
    return this.apply((all) => {
      const mine = all.filter((n) => n.person === person);
      if (mine.length >= MAX_NOTES_PER_PERSON) {
        throw new ApiError(
          "invalid",
          `You can keep at most ${MAX_NOTES_PER_PERSON} notes in a project. Delete some first.`,
        );
      }
      if (mine.filter((n) => n.path === input.path).length >= MAX_NOTES_PER_ENTRY) {
        throw new ApiError(
          "invalid",
          `You can keep at most ${MAX_NOTES_PER_ENTRY} notes on an entry. Delete some first.`,
        );
      }
      let ai = input.ai ?? true;
      if (input.parent) {
        const parent = this.own(all, person, input.parent);
        if (parent.path !== input.path) throw new ApiError("not_found", NOT_THERE);
        if (depth(all, parent) + 1 >= NOTE_DEPTH) {
          throw new ApiError("invalid", `Follow-ups go at most ${NOTE_DEPTH} levels deep.`);
        }
        // A follow-up starts with its note's setting.
        if (input.ai === undefined) ai = parent.ai;
      }
      const siblings = mine.filter((n) => n.path === input.path && n.parent === input.parent);
      // A new note on the entry goes first; a follow-up goes after the others.
      const order = input.parent
        ? Math.max(0, ...siblings.map((n) => n.order)) + 1
        : Math.min(0, ...siblings.map((n) => n.order)) - 1;
      const note: Stored = Stored.parse({
        id: newId(),
        person,
        path: input.path,
        parent: input.parent,
        order,
        title: input.title,
        text: input.text,
        ai,
        picture: input.picture ?? null,
        at: now.toISOString(),
        editedAt: null,
      });
      return { next: [...all, note], value: shown(note) };
    });
  }

  change(
    person: string,
    id: string,
    change: PrivateNoteChange,
    now = new Date(),
  ): Promise<PrivateNote> {
    return this.apply((all) => {
      const found = this.own(all, person, id);
      const next: Stored = {
        ...found,
        ...(change.title === undefined ? {} : { title: change.title }),
        ...(change.text === undefined ? {} : { text: change.text }),
        ...(change.ai === undefined ? {} : { ai: change.ai }),
      };
      const same = next.title === found.title && next.text === found.text && next.ai === found.ai;
      if (same) return { next: null, value: shown(found) };
      if (next.title !== found.title || next.text !== found.text) {
        next.editedAt = now.toISOString();
      }
      return { next: all.map((n) => (n.id === id ? next : n)), value: shown(next) };
    });
  }

  /** Moves a note, with its follow-ups, under `parent` (null: the entry) before `before`. */
  move(
    person: string,
    id: string,
    to: { parent: string | null; before: string | null },
  ): Promise<PrivateNote[]> {
    return this.apply((all) => {
      const note = this.own(all, person, id);
      const moving = new Set(subtree(all, note).map((n) => n.id));
      if (to.parent) {
        const parent = this.own(all, person, to.parent);
        if (parent.path !== note.path || moving.has(parent.id)) {
          throw new ApiError("invalid", "A note cannot go under itself or another entry's note.");
        }
        if (depth(all, parent) + 1 + height(all, note) > NOTE_DEPTH) {
          throw new ApiError("invalid", `Follow-ups go at most ${NOTE_DEPTH} levels deep.`);
        }
      }
      const siblings = all
        .filter(
          (n) =>
            n.person === person && n.path === note.path && n.parent === to.parent && n.id !== id,
        )
        .sort((a, b) => a.order - b.order);
      const at = to.before ? siblings.findIndex((n) => n.id === to.before) : -1;
      if (to.before && at === -1) throw new ApiError("not_found", NOT_THERE);
      const placed = [...siblings];
      placed.splice(at === -1 ? placed.length : at, 0, note);
      const orderOf = new Map(placed.map((n, i) => [n.id, i]));
      const next = all.map((n) =>
        orderOf.has(n.id)
          ? { ...n, order: orderOf.get(n.id)!, ...(n.id === id ? { parent: to.parent } : {}) }
          : n,
      );
      return { next, value: note.path };
    }).then((path) => this.forPath(person, path));
  }

  /** Deletes a note and its follow-ups; Undo (`restore`) brings them back for a while. */
  remove(person: string, id: string, now = Date.now()): Promise<void> {
    return this.apply((all) => {
      const note = this.own(all, person, id);
      const gone = subtree(all, note);
      const ids = new Set(gone.map((n) => n.id));
      for (const [key, r] of this.removed) if (now - r.at > UNDO_MS) this.removed.delete(key);
      this.removed.set(id, { person, notes: gone, at: now });
      return { next: all.filter((n) => !ids.has(n.id)), value: undefined };
    });
  }

  /** Brings back a note deleted lately, with its follow-ups, where they were. */
  restore(person: string, id: string, now = Date.now()): Promise<PrivateNote[]> {
    return this.apply((all) => {
      const r = this.removed.get(id);
      if (!r || r.person !== person || now - r.at > UNDO_MS) {
        throw new ApiError("not_found", "That note can no longer be brought back.");
      }
      this.removed.delete(id);
      const root = r.notes[0]!;
      // Its note may have gone meanwhile: then it comes back as a note on the entry.
      const parentThere = !root.parent || all.some((n) => n.id === root.parent);
      const back = r.notes.map((n) => (n === root && !parentThere ? { ...n, parent: null } : n));
      const ids = new Set(all.map((n) => n.id));
      return { next: [...all, ...back.filter((n) => !ids.has(n.id))], value: root.path };
    }).then((path) => this.forPath(person, path));
  }

  /** A saved rename: notes follow their entry, or the entries of a renamed folder. */
  async renamed(from: string, to: string): Promise<void> {
    await this.apply((all) => {
      let changed = false;
      const next = all.map((n) => {
        const moved = movedPath(n.path, from, to);
        if (moved === null) return n;
        changed = true;
        return { ...n, path: moved };
      });
      return { next: changed ? next : null, value: undefined };
    });
  }

  /** The person's notes on an entry that search and the AI may read, as text; "" when none. */
  async forAi(person: string, path: string): Promise<string> {
    const notes = await this.forPath(person, path);
    const all = await this.all();
    const lines: string[] = [];
    for (const n of notes) {
      if (!n.ai) continue;
      const stored = all.find((s) => s.id === n.id)!;
      const indent = "  ".repeat(depth(all, stored));
      const head = n.title.trim() ? `${n.title.trim()}: ` : "";
      lines.push(`${indent}- ${head}${n.text.trim().replace(/\n+/g, `\n${indent}  `)}`);
    }
    return lines.join("\n");
  }

  /** The person's notes (those search may read) that hold every word asked, by entry. */
  async search(
    person: string,
    query: string,
    limit = 20,
  ): Promise<{ path: string; text: string }[]> {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const out: { path: string; text: string }[] = [];
    const seen = new Set<string>();
    for (const n of await this.all()) {
      if (n.person !== person || !n.ai || seen.has(n.path)) continue;
      const text = `${n.title}\n${n.text}`;
      const lower = text.toLowerCase();
      if (!words.every((w) => lower.includes(w))) continue;
      seen.add(n.path);
      out.push({ path: n.path, text });
      if (out.length >= limit) break;
    }
    return out;
  }
}
