/**
 * Stage 81: Studio's works, kept as working files in `/data/state/works/<id>/`: `work.json` (the
 * work, its parts in order, its ledger) and `parts/<part id>.md` (each part's text). They are
 * backed up with the rest of the state. They are not lore: not in the library, its history, the
 * index, search, the Graph, Ask the lore or any export, and a reader never sees them.
 */
import { openingOf } from "./names.js";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  LEDGER_ROWS_MAX,
  type LedgerChange,
  LedgerRow,
  type NewLedgerRow,
  type PartChange,
  type PartStatus,
  Work,
  WORK_PARTS_MAX,
  type WorkChange,
  type WorkKind,
  type WorkPart,
  type WorkPin,
  type WorkStanding,
  type WorkSummary,
} from "@frontier/schema";
import { ApiError } from "../errors.js";
import { movedPath } from "../publish/publish.js";
import type { StateFiles } from "../state/files.js";
import { wordsIn } from "./names.js";

const ID = /^[a-z0-9]{12}$/;
const NOT_THERE = "That work is not there any more.";
const PART_NOT_THERE = "That part is not in the work any more.";

export const newId = (): string => {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  return [...randomBytes(12)].map((b) => alphabet[b % 36]).join("");
};

export interface NewPartInput {
  title: string;
  text?: string;
  status?: PartStatus;
  /** Goes after this part; last when null or left out. */
  after?: string | null;
}

export class WorkStore {
  private readonly dir: string;
  /** Every change goes through here, one after another, so two at once cannot undo each other. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    stateDir: string,
    private readonly files: StateFiles,
  ) {
    this.dir = join(stateDir, "works");
  }

  private workFile(id: string): string {
    if (!ID.test(id)) throw new ApiError("not_found", NOT_THERE);
    return join(this.dir, id, "work.json");
  }

  private partFile(id: string, part: string): string {
    if (!ID.test(id) || !ID.test(part)) throw new ApiError("not_found", PART_NOT_THERE);
    return join(this.dir, id, "parts", `${part}.md`);
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async get(id: string): Promise<Work> {
    const found = ID.test(id) ? await this.files.readJson(this.workFile(id), Work) : null;
    if (!found) throw new ApiError("not_found", NOT_THERE);
    return found;
  }

  /** Every work, the one changed last first. */
  async all(): Promise<Work[]> {
    let ids: string[] = [];
    try {
      ids = await readdir(this.dir);
    } catch {
      return [];
    }
    const works = await Promise.all(
      ids.filter((id) => ID.test(id)).map((id) => this.files.readJson(this.workFile(id), Work)),
    );
    return works
      .filter((w): w is Work => w !== null)
      .sort((a, b) => b.editedAt.localeCompare(a.editedAt));
  }

  /** The works as the shelf shows them. `changed` is the route's to fill: it needs the library. */
  async list(): Promise<WorkSummary[]> {
    const out: WorkSummary[] = [];
    for (const w of await this.all()) {
      const last = w.parts.reduce<WorkPart | null>(
        (a, p) => (a === null || p.editedAt > a.editedAt ? p : a),
        null,
      );
      const opening = w.parts.find((p) => p.words > 0);
      const file = opening ? this.partFile(w.id, opening.id) : null;
      const text = file && existsSync(file) ? await readFile(file, "utf8") : "";
      const count = (status: WorkPart["status"]) =>
        w.parts.filter((p) => p.status === status).length;
      out.push({
        id: w.id,
        title: w.title,
        kind: w.kind,
        standing: w.standing,
        parts: w.parts.length,
        words: w.parts.reduce((sum, p) => sum + p.words, 0),
        open: w.ledger.filter((r) => r.answer === null).length,
        from: w.from,
        editedAt: w.editedAt,
        last: last ? { part: last.id, title: last.title } : null,
        statuses: { sketch: count("sketch"), draft: count("draft"), final: count("final") },
        excerpt: openingOf(text, 180),
        changed: 0,
      });
    }
    return out;
  }

  private part(work: Work, part: string): WorkPart {
    const found = work.parts.find((p) => p.id === part);
    if (!found) throw new ApiError("not_found", PART_NOT_THERE);
    return found;
  }

  private async save(work: Work, now: Date): Promise<Work> {
    const next = Work.parse({ ...work, editedAt: now.toISOString() });
    await this.files.writeJson(this.workFile(work.id), next);
    return next;
  }

  private change<T>(
    id: string,
    work: (w: Work) => Promise<{ next: Work; value: T }> | { next: Work; value: T },
    now: Date,
  ): Promise<T> {
    return this.inTurn(async () => {
      const { next, value } = await work(await this.get(id));
      await this.save(next, now);
      return value;
    });
  }

  /**
   * A new work. It starts with the parts given, or with one empty part, so the page opens on
   * something to write in.
   */
  create(
    input: {
      title: string;
      kind: WorkKind;
      standing: WorkStanding;
      from?: string | null;
      parts?: NewPartInput[];
    },
    now = new Date(),
  ): Promise<Work> {
    return this.inTurn(async () => {
      const id = newId();
      const at = now.toISOString();
      const given = input.parts?.length ? input.parts : [{ title: "", text: "" }];
      if (given.length > WORK_PARTS_MAX) {
        throw new ApiError("invalid", `A work has at most ${WORK_PARTS_MAX} parts.`);
      }
      const parts: WorkPart[] = [];
      for (const p of given) {
        const part: WorkPart = {
          id: newId(),
          title: p.title,
          status: p.status ?? "draft",
          words: wordsIn(p.text ?? ""),
          editedAt: at,
          pins: [],
        };
        await this.files.write(this.partFile(id, part.id), p.text ?? "");
        parts.push(part);
      }
      return this.save(
        {
          id,
          title: input.title,
          kind: input.kind,
          standing: input.standing,
          teller: "",
          parts,
          ledger: [],
          avoid: [],
          from: input.from ?? null,
          at,
          editedAt: at,
        },
        now,
      );
    });
  }

  update(id: string, change: WorkChange, now = new Date()): Promise<Work> {
    return this.change(
      id,
      (w) => {
        const next: Work = {
          ...w,
          ...(change.title === undefined ? {} : { title: change.title }),
          ...(change.kind === undefined ? {} : { kind: change.kind }),
          ...(change.standing === undefined ? {} : { standing: change.standing }),
          ...(change.teller === undefined ? {} : { teller: change.teller }),
          ...(change.avoid === undefined ? {} : { avoid: change.avoid }),
        };
        return { next, value: next };
      },
      now,
    );
  }

  remove(id: string): Promise<void> {
    return this.inTurn(async () => {
      await this.get(id);
      await this.files.remove(join(this.dir, id));
    });
  }

  async text(id: string, part: string): Promise<string> {
    this.part(await this.get(id), part);
    const file = this.partFile(id, part);
    return existsSync(file) ? await readFile(file, "utf8") : "";
  }

  addPart(
    id: string,
    input: NewPartInput,
    now = new Date(),
  ): Promise<{ work: Work; part: WorkPart }> {
    return this.change(
      id,
      async (w) => {
        if (w.parts.length >= WORK_PARTS_MAX) {
          throw new ApiError("invalid", `A work has at most ${WORK_PARTS_MAX} parts.`);
        }
        const part: WorkPart = {
          id: newId(),
          title: input.title,
          status: input.status ?? "sketch",
          words: wordsIn(input.text ?? ""),
          editedAt: now.toISOString(),
          pins: [],
        };
        await this.files.write(this.partFile(id, part.id), input.text ?? "");
        const at = input.after ? w.parts.findIndex((p) => p.id === input.after) : -1;
        const parts = [...w.parts];
        parts.splice(at === -1 ? parts.length : at + 1, 0, part);
        const next = { ...w, parts };
        return { next, value: { work: next, part } };
      },
      now,
    );
  }

  /** A part's title, state, text or place. `pins` is given when the text changed. */
  changePart(
    id: string,
    partId: string,
    change: PartChange,
    pins?: (text: string, had: readonly WorkPin[]) => Promise<WorkPin[]>,
    now = new Date(),
  ): Promise<{ work: Work; part: WorkPart }> {
    return this.change(
      id,
      async (w) => {
        const had = this.part(w, partId);
        let part: WorkPart = {
          ...had,
          ...(change.title === undefined ? {} : { title: change.title }),
          ...(change.status === undefined ? {} : { status: change.status }),
        };
        if (change.text !== undefined) {
          await this.files.write(this.partFile(id, partId), change.text);
          part = {
            ...part,
            words: wordsIn(change.text),
            editedAt: now.toISOString(),
            pins: pins ? await pins(change.text, had.pins) : had.pins,
          };
        }
        let parts = w.parts.map((p) => (p.id === partId ? part : p));
        if (change.before !== undefined) {
          parts = parts.filter((p) => p.id !== partId);
          const at = change.before === null ? -1 : parts.findIndex((p) => p.id === change.before);
          parts.splice(at === -1 ? parts.length : at, 0, part);
        }
        const next = { ...w, parts };
        return { next, value: { work: next, part } };
      },
      now,
    );
  }

  /** Says again which version of each entry a part is written against. */
  setPins(id: string, partId: string, pins: WorkPin[], now = new Date()): Promise<Work> {
    return this.change(
      id,
      (w) => {
        this.part(w, partId);
        const next = { ...w, parts: w.parts.map((p) => (p.id === partId ? { ...p, pins } : p)) };
        return { next, value: next };
      },
      now,
    );
  }

  /** Takes a part out, with the rows pinned to it. A work keeps at least one part. */
  removePart(id: string, partId: string, now = new Date()): Promise<Work> {
    return this.change(
      id,
      async (w) => {
        this.part(w, partId);
        if (w.parts.length === 1) {
          throw new ApiError("invalid", "A work keeps at least one part. Delete the work instead.");
        }
        await this.files.remove(this.partFile(id, partId));
        const next = {
          ...w,
          parts: w.parts.filter((p) => p.id !== partId),
          ledger: w.ledger.filter((r) => r.part !== partId),
        };
        return { next, value: next };
      },
      now,
    );
  }

  addRows(
    id: string,
    rows: (NewLedgerRow & { source?: LedgerRow["source"]; from?: LedgerRow["from"] })[],
    now = new Date(),
  ): Promise<Work> {
    return this.change(
      id,
      (w) => {
        if (w.ledger.length + rows.length > LEDGER_ROWS_MAX) {
          throw new ApiError("invalid", `A ledger holds at most ${LEDGER_ROWS_MAX} rows.`);
        }
        const made = rows.map((r) => {
          if (r.part) this.part(w, r.part);
          return LedgerRow.parse({
            id: newId(),
            part: r.part ?? null,
            kind: r.kind ?? "note",
            anchor: r.anchor ?? "",
            at: r.at ?? 0,
            comment: r.comment ?? "",
            source: r.source ?? null,
            answer: null,
            from: r.from ?? "mine",
            made: now.toISOString(),
          });
        });
        const next = { ...w, ledger: [...w.ledger, ...made] };
        return { next, value: next };
      },
      now,
    );
  }

  /** Puts a continuity read's rows in place of the unanswered ones the last read left on a part. */
  replaceRead(
    id: string,
    partId: string,
    rows: Omit<LedgerRow, "id" | "made" | "answer" | "from" | "part">[],
    now = new Date(),
  ): Promise<Work> {
    return this.change(
      id,
      (w) => {
        this.part(w, partId);
        const kept = w.ledger.filter(
          (r) => !(r.part === partId && r.from === "read" && r.answer === null),
        );
        // What he answered before stays answered: the same words against the same entry.
        const answered = new Set(
          kept
            .filter((r) => r.part === partId && r.answer !== null)
            .map((r) => `${r.anchor}\n${r.source?.path ?? ""}`),
        );
        const made = rows
          .filter((r) => !answered.has(`${r.anchor}\n${r.source?.path ?? ""}`))
          .map((r) =>
            LedgerRow.parse({
              ...r,
              id: newId(),
              part: partId,
              answer: null,
              from: "read",
              made: now.toISOString(),
            }),
          );
        const next = { ...w, ledger: [...kept, ...made].slice(0, LEDGER_ROWS_MAX) };
        return { next, value: next };
      },
      now,
    );
  }

  changeRow(id: string, row: string, change: LedgerChange, now = new Date()): Promise<Work> {
    return this.change(
      id,
      (w) => {
        const found = w.ledger.find((r) => r.id === row);
        if (!found) throw new ApiError("not_found", "That row is not in the ledger any more.");
        if (change.answer === "propose" && w.standing === "outside") {
          throw new ApiError(
            "not_allowed",
            "This work is outside canon, so nothing from it is proposed to the lore.",
          );
        }
        const next = {
          ...w,
          ledger: w.ledger.map((r) =>
            r.id === row
              ? {
                  ...r,
                  ...(change.answer === undefined ? {} : { answer: change.answer }),
                  ...(change.comment === undefined ? {} : { comment: change.comment }),
                }
              : r,
          ),
        };
        return { next, value: next };
      },
      now,
    );
  }

  removeRow(id: string, row: string, now = new Date()): Promise<Work> {
    return this.change(
      id,
      (w) => {
        const next = { ...w, ledger: w.ledger.filter((r) => r.id !== row) };
        return { next, value: next };
      },
      now,
    );
  }

  /** A saved rename: pins and ledger rows follow the entry. */
  async renamed(from: string, to: string): Promise<void> {
    for (const w of await this.all()) {
      const moved = (p: string) => movedPath(p, from, to);
      const touches =
        w.parts.some((p) => p.pins.some((pin) => moved(pin.path) !== null)) ||
        w.ledger.some((r) => r.source && moved(r.source.path) !== null);
      if (!touches) continue;
      await this.inTurn(async () => {
        const now = await this.get(w.id);
        await this.files.writeJson(
          this.workFile(w.id),
          Work.parse({
            ...now,
            parts: now.parts.map((p) => ({
              ...p,
              pins: p.pins.map((pin) => ({ ...pin, path: moved(pin.path) ?? pin.path })),
            })),
            ledger: now.ledger.map((r) =>
              r.source
                ? { ...r, source: { ...r.source, path: moved(r.source.path) ?? r.source.path } }
                : r,
            ),
          }),
        );
      });
    }
  }
}
