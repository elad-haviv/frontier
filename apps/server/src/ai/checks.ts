/**
 * Texts checked against the lore (stage 77), kept as working files in
 * `/data/state/checks/<person id>/<id>.json`. Each person's are theirs alone, as conversations are.
 * They hold the text itself, so a check can be left and come back to; they are not lore: not in
 * the library, its history or its export.
 */
import { randomBytes } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { ApiError } from "../errors.js";
import { movedPath } from "../publish/publish.js";
import type { StateFiles } from "../state/files.js";

/** Contradicts an entry, breaks a rule of the world, might contradict, is new, or agrees. */
export const CHECK_KINDS = ["contradiction", "rule", "maybe", "new", "agrees"] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];

const Source = z.object({ path: z.string(), title: z.string(), quote: z.string() });

export const CheckFinding = z.object({
  id: z.string(),
  kind: z.enum(CHECK_KINDS),
  /** Words of the text, exactly as it writes them, and about where they are. */
  anchor: z.string(),
  at: z.number(),
  comment: z.string(),
  /** Wording to put in place of the anchor, or empty. */
  suggestion: z.string(),
  /** For something new: the name an entry for it would have, or empty. */
  name: z.string(),
  /** The words of an entry it rests on, found there word for word; null for something new. */
  source: Source.nullable(),
  state: z.enum(["open", "fixed", "intended"]).default("open"),
});
export type CheckFinding = z.infer<typeof CheckFinding>;

export const LoreCheck = z.object({
  id: z.string().regex(/^[a-z0-9]{12}$/),
  title: z.string(),
  at: z.string(),
  /** The entry that is checked, or null for a text of its own. */
  path: z.string().nullable(),
  text: z.string(),
  /** How many passages the text has, and the ones not looked at yet. */
  passages: z.number(),
  rest: z.array(z.string()),
  statements: z.number(),
  findings: z.array(CheckFinding),
  /** The entries read for it. */
  given: z.array(z.object({ path: z.string(), title: z.string() })),
  /** What the person said is intended, so that checking again stays quiet about it. */
  intended: z.array(z.object({ anchor: z.string(), path: z.string() })),
  model: z.string(),
});
export type LoreCheck = z.infer<typeof LoreCheck>;

const ID = /^[a-z0-9]{12}$/;

export class LoreChecks {
  private readonly dir: string;
  /** Every change goes through here, one after another, so two at once cannot undo each other. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    stateDir: string,
    private readonly files: StateFiles,
  ) {
    this.dir = join(stateDir, "checks");
  }

  private file(person: string, id: string): string {
    if (!ID.test(id)) throw new Error("Not a check id.");
    if (!/^[A-Za-z0-9-]{1,64}$/.test(person)) throw new Error("Not a person id.");
    return join(this.dir, person, `${id}.json`);
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async get(person: string, id: string): Promise<LoreCheck> {
    const found = ID.test(id) ? await this.files.readJson(this.file(person, id), LoreCheck) : null;
    if (!found) throw new ApiError("not_found", "That check is not there any more.");
    return found;
  }

  /** A person's checks, newest first. */
  async list(person: string): Promise<LoreCheck[]> {
    let names: string[] = [];
    try {
      names = await readdir(join(this.dir, person));
    } catch {
      return [];
    }
    const ids = names.filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -5));
    const all = await Promise.all(
      ids
        .filter((id) => ID.test(id))
        .map((id) => this.files.readJson(this.file(person, id), LoreCheck)),
    );
    return all.filter((c): c is LoreCheck => c !== null).sort((a, b) => b.at.localeCompare(a.at));
  }

  create(
    person: string,
    input: { title: string; path: string | null; text: string; passages: string[] },
    now = new Date(),
  ): Promise<LoreCheck> {
    const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
    const check: LoreCheck = {
      id: [...randomBytes(12)].map((b) => alphabet[b % 36]).join(""),
      title: input.title,
      at: now.toISOString(),
      path: input.path,
      text: input.text,
      passages: input.passages.length,
      rest: input.passages,
      statements: 0,
      findings: [],
      given: [],
      intended: [],
      model: "",
    };
    return this.inTurn(async () => {
      await this.files.writeJson(this.file(person, check.id), check);
      return check;
    });
  }

  /** Changes a check of `person`: `work` gets it as it is and answers it as it should be. */
  change(person: string, id: string, work: (check: LoreCheck) => LoreCheck): Promise<LoreCheck> {
    return this.inTurn(async () => {
      const next = LoreCheck.parse(work(await this.get(person, id)));
      await this.files.writeJson(this.file(person, id), next);
      return next;
    });
  }

  remove(person: string, id: string): Promise<void> {
    return this.inTurn(() => this.files.remove(this.file(person, id)));
  }

  /** A saved rename: a check of an entry follows it. */
  async renamed(from: string, to: string): Promise<void> {
    let people: string[] = [];
    try {
      people = await readdir(this.dir);
    } catch {
      return;
    }
    for (const person of people) {
      for (const c of await this.list(person)) {
        const moved = c.path === null ? null : movedPath(c.path, from, to);
        if (moved !== null) await this.change(person, c.id, (x) => ({ ...x, path: moved }));
      }
    }
  }
}
