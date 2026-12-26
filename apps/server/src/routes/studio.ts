/**
 * Stage 81: Studio. Works are for the project's writers; a reader has none and sees none. The lore
 * is read from here and never changed from here: the one thing that crosses back is a proposal the
 * author makes from a ledger row, which lands as his own private note on the entry.
 */
import type { FastifyRequest } from "fastify";
import {
  type AppearsIn,
  LedgerChange,
  type MarginEntry,
  NewLedgerRow,
  NewPart,
  NewWork,
  PartChange,
  PartId,
  roleAtLeast,
  VaultPath,
  type Work,
  WORK_KINDS,
  WORK_PARTS_MAX,
  WORK_TITLE_MAX,
  WORK_STANDINGS,
  WorkChange,
  WorkId,
  type WorkOffer,
  type WorkPin,
} from "@frontier/schema";
import { isInAppendix, isNote, passagesOf, splitFrontmatter, stem } from "@frontier/vault";
import { z } from "zod";
import type { LoreCheck } from "../ai/checks.js";
import { CHECK_LIMITS, withPassage } from "../ai/loreCheck.js";
import type { Services } from "../app.js";
import { LoginLimiter } from "../auth/limit.js";
import { ApiError } from "../errors.js";
import { perProject } from "../projects/context.js";
import type { RouteApp } from "../projects/facade.js";
import { flagsIn, looksLoose, partsOfFolder } from "../studio/bringIn.js";
import { namesIn, openingOf, wordsIn } from "../studio/names.js";
import { newId } from "../studio/store.js";
import { answerWithEvents } from "./sse.js";

const WorkParam = z.object({ id: WorkId });
const PartParam = WorkParam.extend({ part: PartId });
const RowParam = WorkParam.extend({ row: z.string().regex(/^[a-z0-9]{12}$/) });
const PathQuery = z.object({ path: VaultPath });
const Fine = z.object({ path: VaultPath });
const BringIn = z.object({
  folder: VaultPath,
  /** One work of the folder's files in order, or a work for each file. */
  each: z.boolean().default(false),
  kind: z.enum(WORK_KINDS).optional(),
  standing: z.enum(WORK_STANDINGS).default("outside"),
  /** The files to bring (stage 83). Left out, the ones that look like the work itself. */
  include: z.array(VaultPath).max(WORK_PARTS_MAX).optional(),
  /** The work's title, when it is one work. */
  title: z.string().trim().min(1).max(WORK_TITLE_MAX).optional(),
  /** Whether the flags in the folder's notes files become ledger rows. */
  flags: z.boolean().default(true),
});

/** Changes to works per minute by one person; typing saves often. */
const WRITES_PER_MINUTE = 240;

export function studioRoutes(app: RouteApp, s: Services): void {
  const limit = new LoginLimiter(
    WRITES_PER_MINUTE,
    60_000,
    undefined,
    undefined,
    "Too many changes in Studio just now. Wait a minute and try again.",
  );
  /** The parts being read for continuity now, so one is not read twice at once. */
  const held = perProject(() => new Set<string>());

  /** The writer asking; a reader (or nobody) is refused. */
  const me = (request: FastifyRequest): string => {
    if (!request.person || !request.project) throw new ApiError("unauthenticated", "Log in first.");
    if (!roleAtLeast(request.project.role, "writer")) {
      throw new ApiError("role_too_low", "Studio is for the project's writers.");
    }
    return request.person.id;
  };

  const lastCommit = async (path: string): Promise<{ commit: string; at: string } | null> =>
    s.index.note(path)
      ? await (
          s.index.commit ? s.git.lastChangeAt(path, s.index.commit) : s.git.lastChange(path)
        ).catch(() => null)
      : null;

  /**
   * The entries a text names, each pinned to the version it had when the part first named it.
   * A pin already there is kept; one whose entry the text no longer names is dropped.
   */
  const pinsFor = async (text: string, had: readonly WorkPin[]): Promise<WorkPin[]> => {
    const now = new Date().toISOString();
    const out: WorkPin[] = [];
    for (const found of namesIn(text, s.index.allNotes())) {
      const kept = had.find((p) => p.path === found.path);
      if (kept) out.push(kept);
      else
        out.push({
          path: found.path,
          commit: (await lastCommit(found.path))?.commit ?? "",
          at: now,
        });
    }
    return out;
  };

  const margin = async (text: string, pins: readonly WorkPin[]): Promise<MarginEntry[]> => {
    const names = new Map(namesIn(text, s.index.allNotes()).map((n) => [n.path, n.name]));
    const out: MarginEntry[] = [];
    for (const pin of pins) {
      const note = s.index.note(pin.path);
      if (!note || !names.has(pin.path)) continue;
      const last = await lastCommit(pin.path);
      const changed = pin.commit !== "" && last !== null && last.commit !== pin.commit;
      out.push({
        path: note.path,
        title: note.title,
        type: note.fields.type,
        name: names.get(pin.path)!,
        quote: openingOf(splitFrontmatter(note.text).body),
        at: pin.at,
        changed,
        changedAt: changed ? last.at : null,
      });
    }
    return out;
  };

  /** The writing in a folder of the appendices, as parts in reading order. */
  const folderParts = (folder: string) =>
    partsOfFolder(
      s.index
        .allNotes()
        .filter((n) => n.path.startsWith(`${folder}/`))
        .map((n) => ({ path: n.path, text: splitFrontmatter(n.text).body })),
      folder,
    );
  const titleOf = (folder: string) =>
    folder
      .split("/")
      .pop()!
      .replace(/^\d+\s+/, "");

  /** Library folders outside the lore that hold writing, and are not a work yet. */
  const offers = async (): Promise<WorkOffer[]> => {
    const taken = new Set((await s.works.all()).map((w) => w.from).filter(Boolean));
    const folders = new Set<string>();
    for (const n of s.index.allNotes()) {
      if (!isInAppendix(n.path)) continue;
      const [root, folder] = n.path.split("/");
      if (!folder || n.path.split("/").length < 3) continue;
      folders.add(`${root}/${folder}`);
    }
    return (
      [...folders]
        .filter((folder) => !taken.has(folder) && /work|book|stor|script|novel|draft/i.test(folder))
        .map((folder) => {
          const parts = folderParts(folder);
          const files = parts.map((p) => ({
            path: p.path,
            title: p.title,
            words: wordsIn(p.text),
            role: p.role,
          }));
          const pieces = files.filter((f) => f.role === "chapter");
          return {
            folder,
            title: titleOf(folder),
            parts: pieces.length,
            words: pieces.reduce((sum, f) => sum + f.words, 0),
            files,
            flags: new Set(parts.filter((p) => p.notes).flatMap((p) => flagsIn(p.text))).size,
            each: looksLoose(parts, folder),
            kind: pieces.length > 3 ? ("book" as const) : ("story" as const),
          };
        })
        // A file of a folder that became a work of its own is not offered again.
        .map((o) => ({ ...o, files: o.files.filter((f) => !taken.has(f.path)) }))
        .filter((o) => o.files.some((f) => f.role === "chapter"))
    );
  };

  /** The shelf: each work, and how many of its parts name an entry published again since. */
  const shelf = async () => {
    const works = await s.works.all();
    const seen = new Map<string, string | null>();
    const now = async (path: string) => {
      if (!seen.has(path)) seen.set(path, (await lastCommit(path))?.commit ?? null);
      return seen.get(path)!;
    };
    const list = await s.works.list();
    for (const row of list) {
      const work = works.find((w) => w.id === row.id);
      for (const part of work?.parts ?? []) {
        for (const pin of part.pins) {
          const commit = pin.commit === "" ? null : await now(pin.path);
          if (commit !== null && commit !== pin.commit) {
            row.changed += 1;
            break;
          }
        }
      }
    }
    return list;
  };

  app.get("/api/studio/works", async (request) => {
    me(request);
    return { works: await shelf(), offers: await offers() };
  });

  app.post("/api/studio/works", async (request) => {
    limit.attempt(me(request));
    const input = NewWork.parse(request.body);
    return { work: await s.works.create(input) };
  });

  /**
   * Copies a folder of writing out of the library's appendices into Studio. The files stay where
   * they are: that folder is append-only. Flags in a notes file ("[H4: …]") become ledger rows.
   */
  app.post("/api/studio/bring-in", { bodyLimit: 64 * 1024 }, async (request) => {
    limit.attempt(me(request));
    const input = BringIn.parse(request.body);
    if (!isInAppendix(input.folder)) {
      throw new ApiError("invalid", "Only writing kept in the appendices can be brought in.");
    }
    const all = folderParts(input.folder);
    if (all.length === 0) throw new ApiError("not_found", "There is no writing in that folder.");
    const chosen = input.include
      ? all.filter((p) => input.include!.includes(p.path))
      : all.filter((p) => p.role === "chapter");
    if (chosen.length === 0) throw new ApiError("invalid", "Choose at least one file to bring in.");
    // The notes' flags go to the ledger whether or not the notes file itself is brought.
    const flags = input.flags
      ? [...new Set(all.filter((p) => p.notes).flatMap((p) => flagsIn(p.text)))]
      : [];
    const works: Work[] = [];
    const groups = input.each ? chosen.map((p) => [p]) : [chosen];
    for (const parts of groups) {
      const title = input.each
        ? stem(parts[0]!.path).replace(/^_+/, "").replace(/[-_]+/g, " ")
        : (input.title ?? titleOf(input.folder));
      let work = await s.works.create({
        title,
        kind: input.kind ?? (parts.length > 3 ? "book" : "story"),
        standing: input.standing,
        from: input.each ? parts[0]!.path : input.folder,
        parts: parts.map((p) => ({ title: p.title, text: p.text, status: "draft" })),
      });
      // Each part is pinned to the entries it names as they are today.
      for (const [i, part] of work.parts.entries()) {
        work = await s.works.setPins(work.id, part.id, await pinsFor(parts[i]!.text, []));
      }
      if (flags.length > 0 && !input.each) {
        work = await s.works.addRows(
          work.id,
          flags.map((f) => ({
            part: null,
            kind: "note" as const,
            comment: f,
            from: "notes" as const,
          })),
        );
      }
      works.push(work);
    }
    return { works };
  });

  app.get("/api/studio/works/:id", async (request) => {
    me(request);
    return { work: await s.works.get(WorkParam.parse(request.params).id) };
  });

  app.patch("/api/studio/works/:id", async (request) => {
    limit.attempt(me(request));
    const { id } = WorkParam.parse(request.params);
    return { work: await s.works.update(id, WorkChange.parse(request.body)) };
  });

  app.delete("/api/studio/works/:id", async (request) => {
    limit.attempt(me(request));
    await s.works.remove(WorkParam.parse(request.params).id);
    return { ok: true as const };
  });

  app.post("/api/studio/works/:id/parts", async (request) => {
    limit.attempt(me(request));
    const { id } = WorkParam.parse(request.params);
    const input = NewPart.parse(request.body ?? {});
    const { work, part } = await s.works.addPart(id, { title: input.title, after: input.after });
    return { work, part, text: "" };
  });

  app.get("/api/studio/works/:id/parts/:part", async (request) => {
    me(request);
    const { id, part } = PartParam.parse(request.params);
    const work = await s.works.get(id);
    const found = work.parts.find((p) => p.id === part);
    if (!found) throw new ApiError("not_found", "That part is not in the work any more.");
    const text = await s.works.text(id, part);
    return { work, part: found, text, lore: await margin(text, found.pins) };
  });

  app.patch(
    "/api/studio/works/:id/parts/:part",
    { bodyLimit: 2 * 1024 * 1024 },
    async (request) => {
      limit.attempt(me(request));
      const { id, part } = PartParam.parse(request.params);
      const change = PartChange.parse(request.body);
      const r = await s.works.changePart(id, part, change, pinsFor);
      const text = change.text ?? (await s.works.text(id, part));
      return { ...r, text, lore: await margin(text, r.part.pins) };
    },
  );

  app.delete("/api/studio/works/:id/parts/:part", async (request) => {
    limit.attempt(me(request));
    const { id, part } = PartParam.parse(request.params);
    return { work: await s.works.removePart(id, part) };
  });

  /** "Still fine": the part is now written against the entry as it is today. */
  app.post("/api/studio/works/:id/parts/:part/fine", async (request) => {
    limit.attempt(me(request));
    const { id, part } = PartParam.parse(request.params);
    const { path } = Fine.parse(request.body);
    const work = await s.works.get(id);
    const found = work.parts.find((p) => p.id === part);
    if (!found) throw new ApiError("not_found", "That part is not in the work any more.");
    const last = await lastCommit(path);
    const pins = found.pins.map((p) =>
      p.path === path && last ? { ...p, commit: last.commit, at: new Date().toISOString() } : p,
    );
    const next = await s.works.setPins(id, part, pins);
    return { work: next, lore: await margin(await s.works.text(id, part), pins) };
  });

  app.post("/api/studio/works/:id/ledger", async (request) => {
    limit.attempt(me(request));
    const { id } = WorkParam.parse(request.params);
    return { work: await s.works.addRows(id, [NewLedgerRow.parse(request.body)]) };
  });

  /**
   * The author's ruling on a row. "Propose to the lore" on a row that rests on an entry leaves his
   * private note on that entry, quoting the work; the entry itself is not touched.
   */
  app.patch("/api/studio/works/:id/ledger/:row", async (request) => {
    const person = me(request);
    limit.attempt(person);
    const { id, row } = RowParam.parse(request.params);
    const change = LedgerChange.parse(request.body);
    const before = (await s.works.get(id)).ledger.find((r) => r.id === row);
    const work = await s.works.changeRow(id, row, change);
    const now = work.ledger.find((r) => r.id === row)!;
    let noted: string | null = null;
    if (change.answer === "propose" && before?.answer !== "propose" && now.source) {
      const path = now.source.path;
      if (isNote(path) && s.index.note(path)) {
        const part = work.parts.find((p) => p.id === now.part);
        await s.notes.add(person, {
          path,
          parent: null,
          title: `From ${work.title}${part?.title ? `, ${part.title}` : ""}`,
          text: [
            now.anchor ? `The work says: "${now.anchor}"` : "",
            `This entry says: "${now.source.quote}"`,
            now.comment,
          ]
            .filter(Boolean)
            .join("\n\n"),
          ai: false,
        });
        noted = path;
      }
    }
    return { work, noted };
  });

  app.delete("/api/studio/works/:id/ledger/:row", async (request) => {
    limit.attempt(me(request));
    const { id, row } = RowParam.parse(request.params);
    return { work: await s.works.removeRow(id, row) };
  });

  /**
   * Reads a part against the lore and puts what it finds in the ledger, in place of the unanswered
   * rows the last read left. Answers as server-sent events: `progress` after each passage, last
   * `done` or `error`. What the author already ruled on stays quiet.
   */
  app.post("/api/studio/works/:id/parts/:part/read", async (request, reply) => {
    limit.attempt(me(request));
    const { id, part } = PartParam.parse(request.params);
    const work = await s.works.get(id);
    const found = work.parts.find((p) => p.id === part);
    if (!found) throw new ApiError("not_found", "That part is not in the work any more.");
    const model = await s.loreChecker.model();
    const text = await s.works.text(id, part);
    if (text.length > CHECK_LIMITS.textChars) {
      throw new ApiError("invalid", "This part is too long to read at once. Split it in two.");
    }
    const passages = passagesOf(text);
    if (passages.length === 0) throw new ApiError("invalid", "There is no text to read yet.");
    const running = held();
    const key = `${id}/${part}`;
    if (running.has(key)) throw new ApiError("not_allowed", "This part is being read already.");
    running.add(key);

    let check: LoreCheck = {
      id: newId(),
      title: found.title,
      at: new Date().toISOString(),
      path: null,
      text,
      passages: passages.length,
      rest: passages,
      statements: 0,
      findings: [],
      given: [],
      // Rulings that settle a clash without changing the work stay settled.
      intended: work.ledger
        .filter(
          (r) => r.part === part && r.source && (r.answer === "author" || r.answer === "keep"),
        )
        .map((r) => ({ anchor: r.anchor, path: r.source!.path })),
      model,
    };
    const stop = new AbortController();
    const events = answerWithEvents(reply, () => stop.abort());
    const progress = () =>
      events.send("progress", {
        done: check.passages - check.rest.length,
        passages: check.passages,
      });
    progress();
    try {
      await s.loreChecker.run(check, {
        signal: stop.signal,
        onPassage: async (passage, r) => {
          check = withPassage(check, passage, r);
          progress();
        },
      });
      const rows = check.findings
        .filter((f) => f.kind !== "agrees" && f.state !== "intended")
        .map((f) => ({
          kind: f.kind === "new" ? ("new" as const) : ("lore" as const),
          anchor: f.anchor,
          at: f.at,
          comment: f.kind === "new" && f.name ? `${f.name}. ${f.comment}`.trim() : f.comment,
          source: f.source,
        }));
      events.send("done", { work: await s.works.replaceRead(id, part, rows), found: rows.length });
    } catch (err) {
      if (err instanceof ApiError) {
        events.send("error", { code: err.code, message: err.message, ...err.extra });
      } else {
        app.log.error(err);
        events.send("error", {
          code: "merge_failed",
          message: "The server hit an unexpected error.",
        });
      }
    } finally {
      running.delete(key);
      events.end();
    }
  });

  /** The works an entry appears in: apart from its backlinks, and for writers only. */
  app.get("/api/studio/appears", async (request): Promise<{ works: AppearsIn[] }> => {
    if (!request.person || !request.project) throw new ApiError("unauthenticated", "Log in first.");
    if (!roleAtLeast(request.project.role, "writer")) return { works: [] };
    const { path } = PathQuery.parse(request.query);
    const works: AppearsIn[] = [];
    for (const w of await s.works.all()) {
      const parts = w.parts.filter((p) => p.pins.some((pin) => pin.path === path));
      if (parts.length > 0) {
        works.push({
          work: w.id,
          title: w.title,
          kind: w.kind,
          standing: w.standing,
          parts: parts.map((p) => ({ id: p.id, title: p.title })),
        });
      }
    }
    return { works };
  });
}
