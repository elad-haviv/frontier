/**
 * What Question me keeps (stage 80), as working files in `/data/state/questions/<person id>/`:
 * each session in `<id>.json`, and in `kept.json` what outlives a session: a mark per line asked,
 * the person's rulings in their own words, what they keep open on purpose, and the questions they
 * called bad. Each person's are theirs alone, as conversations and checks are. None of it is lore:
 * not in the library, its history or its export.
 */
import { randomBytes } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  Mark,
  OriginFact,
  QuestioningSettings,
  QuestionKind,
  QuestionSource,
  QuestionSubject,
  AnswerReading,
  Rung,
  Sureness,
  Tap,
} from "@frontier/schema";
import { z } from "zod";
import { ApiError } from "../errors.js";
import { movedPath } from "../publish/publish.js";
import type { StateFiles } from "../state/files.js";

export const StoredQuestion = z.object({
  id: z.string(),
  rung: Rung,
  kind: QuestionKind,
  text: z.string(),
  /** The lines it rests on, each found word for word in its entry when the session was prepared. */
  sources: z.array(QuestionSource),
  about: z.string(),
  /** The entry it is about when it rests on no line: where "open on purpose" is then written. */
  home: z.string().default(""),
  /** For a ruling asked back: which one, and what it said. */
  back: z.object({ id: z.string(), ruling: z.string(), at: z.string() }).nullable().default(null),
  answer: z
    .object({
      text: z.string(),
      how: z.enum(["typed", "dontKnow", "neverDecided"]),
      sure: Sureness.nullable(),
      at: z.string(),
    })
    .nullable()
    .default(null),
  reading: AnswerReading.nullable().default(null),
  tap: Tap.nullable().default(null),
  ruling: z.string().default(""),
  /** The kept ruling this question made, so it can be taken back. */
  rulingId: z.string().nullable().default(null),
  /** The private note that keeps what the answer added. */
  addedNote: z.string().nullable().default(null),
  /** What was done about it from the notes. */
  done: z.enum(["kept", "drafted", "cut", "decided"]).nullable().default(null),
});
export type StoredQuestion = z.infer<typeof StoredQuestion>;

/** What a session log made besides the entries asked about: for "One door". */
const LogFile = z.object({ path: z.string(), title: z.string(), how: z.string() });

export const QuestionSession = z.object({
  id: z.string().regex(/^[a-z0-9]{12}$/),
  at: z.string(),
  title: z.string(),
  subject: QuestionSubject,
  count: z.number(),
  state: z.enum(["new", "asking", "done"]),
  /** The entries read for it. */
  entries: z.array(z.object({ path: z.string(), title: z.string() })),
  /** The questions prepared and screened; `asked` are the ones put so far, in order. */
  pool: z.array(StoredQuestion),
  asked: z.array(z.string()),
  settings: QuestioningSettings,
  model: z.string(),
  /** Where each entry read came from, and what each session log lists. */
  origins: z.record(z.string(), z.array(OriginFact)).default({}),
  logs: z.record(z.string(), z.array(LogFile)).default({}),
});
export type QuestionSession = z.infer<typeof QuestionSession>;

export const KeptMark = z.object({
  path: z.string(),
  quote: z.string(),
  heading: z.string(),
  mark: Mark,
  at: z.string(),
  asked: z.string(),
  session: z.string(),
});
export type KeptMark = z.infer<typeof KeptMark>;

export const KeptRuling = z.object({
  id: z.string(),
  at: z.string(),
  asked: z.string(),
  /** The ruling, in the person's own words. */
  said: z.string(),
  /** The lines it bears on: kept, overruled, or only near it. */
  lines: z.array(QuestionSource.extend({ side: z.enum(["kept", "overruled", "bears"]) })),
  /** Whether it has been written into an entry. */
  written: z.boolean().default(false),
  session: z.string(),
  /** When it was last asked back. */
  askedBack: z.string().nullable().default(null),
});
export type KeptRuling = z.infer<typeof KeptRuling>;

export const Kept = z.object({
  version: z.literal(1),
  marks: z.array(KeptMark).default([]),
  rulings: z.array(KeptRuling).default([]),
  /** Kept open on purpose: never asked again. `path` is the entry that says so, when one does. */
  open: z
    .array(
      z.object({
        asked: z.string(),
        path: z.string().nullable(),
        quote: z.string(),
        at: z.string(),
      }),
    )
    .default([]),
  bad: z
    .array(
      z.object({
        asked: z.string(),
        path: z.string().nullable(),
        quote: z.string(),
        at: z.string(),
      }),
    )
    .default([]),
});
export type Kept = z.infer<typeof Kept>;

const ID = /^[a-z0-9]{12}$/;
const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
export const shortId = (n = 12): string =>
  [...randomBytes(n)].map((b) => ALPHABET[b % 36]).join("");

export class QuestionStore {
  private readonly dir: string;
  /** Changes run one after another, so two at once cannot undo each other. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    stateDir: string,
    private readonly files: StateFiles,
  ) {
    this.dir = join(stateDir, "questions");
  }

  private folder(person: string): string {
    if (!/^[A-Za-z0-9-]{1,64}$/.test(person)) throw new Error("Not a person id.");
    return join(this.dir, person);
  }

  private file(person: string, id: string): string {
    if (!ID.test(id)) throw new Error("Not a session id.");
    return join(this.folder(person), `${id}.json`);
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async get(person: string, id: string): Promise<QuestionSession> {
    const found = ID.test(id)
      ? await this.files.readJson(this.file(person, id), QuestionSession)
      : null;
    if (!found) throw new ApiError("not_found", "That session is not there any more.");
    return found;
  }

  async list(person: string): Promise<QuestionSession[]> {
    let names: string[] = [];
    try {
      names = await readdir(this.folder(person));
    } catch {
      return [];
    }
    const ids = names.filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -5));
    const all = await Promise.all(
      ids
        .filter((id) => ID.test(id))
        .map((id) => this.files.readJson(this.file(person, id), QuestionSession)),
    );
    return all
      .filter((c): c is QuestionSession => c !== null)
      .sort((a, b) => b.at.localeCompare(a.at));
  }

  create(
    person: string,
    input: Pick<QuestionSession, "title" | "subject" | "count" | "settings">,
    now = new Date(),
  ): Promise<QuestionSession> {
    const session: QuestionSession = {
      id: shortId(),
      at: now.toISOString(),
      state: "new",
      entries: [],
      pool: [],
      asked: [],
      model: "",
      origins: {},
      logs: {},
      ...input,
    };
    return this.inTurn(async () => {
      await this.files.writeJson(this.file(person, session.id), session);
      return session;
    });
  }

  change(
    person: string,
    id: string,
    work: (session: QuestionSession) => QuestionSession,
  ): Promise<QuestionSession> {
    return this.inTurn(async () => {
      const next = QuestionSession.parse(work(await this.get(person, id)));
      await this.files.writeJson(this.file(person, id), next);
      return next;
    });
  }

  remove(person: string, id: string): Promise<void> {
    return this.inTurn(() => this.files.remove(this.file(person, id)));
  }

  async kept(person: string): Promise<Kept> {
    const found = await this.files.readJson(join(this.folder(person), "kept.json"), Kept);
    return found ?? Kept.parse({ version: 1 });
  }

  changeKept(person: string, work: (kept: Kept) => Kept): Promise<Kept> {
    return this.inTurn(async () => {
      const next = Kept.parse(work(await this.kept(person)));
      await this.files.writeJson(join(this.folder(person), "kept.json"), next);
      return next;
    });
  }

  /** An entry or a folder was renamed: what points at the entries follows. */
  async renamed(from: string, to: string): Promise<void> {
    let people: string[] = [];
    try {
      people = await readdir(this.dir);
    } catch {
      return;
    }
    const at = <T extends { path: string }>(x: T): T => {
      const moved = movedPath(x.path, from, to);
      return moved === null ? x : { ...x, path: moved };
    };
    const orNull = <T extends { path: string | null }>(x: T): T =>
      x.path === null ? x : { ...x, path: movedPath(x.path, from, to) ?? x.path };
    for (const person of people) {
      if (!/^[A-Za-z0-9-]{1,64}$/.test(person)) continue;
      const kept = await this.kept(person);
      const touches = [
        ...kept.marks.map((m) => m.path),
        ...kept.rulings.flatMap((r) => r.lines.map((l) => l.path)),
        ...kept.open.map((o) => o.path),
        ...kept.bad.map((o) => o.path),
      ].some((p) => p !== null && movedPath(p, from, to) !== null);
      if (touches) {
        await this.changeKept(person, (k) => ({
          ...k,
          marks: k.marks.map(at),
          rulings: k.rulings.map((r) => ({ ...r, lines: r.lines.map(at) })),
          open: k.open.map(orNull),
          bad: k.bad.map(orNull),
        }));
      }
      for (const s of await this.list(person)) {
        const paths = [
          ...s.entries.map((e) => e.path),
          ...s.pool.flatMap((q) => q.sources.map((x) => x.path)),
        ];
        if (!paths.some((p) => movedPath(p, from, to) !== null)) continue;
        await this.change(person, s.id, (x) => ({
          ...x,
          entries: x.entries.map(at),
          pool: x.pool.map((q) => ({
            ...q,
            sources: q.sources.map(at),
            reading:
              q.reading?.push == null
                ? q.reading
                : { ...q.reading, push: { ...q.reading.push, source: at(q.reading.push.source) } },
          })),
          origins: Object.fromEntries(
            Object.entries(x.origins).map(([p, f]) => [movedPath(p, from, to) ?? p, f]),
          ),
        }));
      }
    }
  }
}

/** The person's rulings, as every one of Frontier's models is given them. Null when there are none. */
export function rulingsText(kept: Kept): string | null {
  if (kept.rulings.length === 0) return null;
  return [
    "The author's rulings on this world, in their own words. A ruling outranks an entry it overrules,",
    "and an idea a ruling set aside must not come back:",
    ...kept.rulings.slice(-40).map((r) => {
      const over = r.lines.filter((l) => l.side === "overruled").map((l) => `"${l.quote}"`);
      return `- Asked: ${r.asked}\n  Ruled: ${r.said}${over.length ? `\n  Overrules: ${over.join("; ")}` : ""}`;
    }),
  ].join("\n");
}
