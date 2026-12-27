/**
 * Studio through the connector: works (stories, books, scripts), their parts, the ledger of
 * continuity questions, look sheets and a script's shots. Works are kept beside the library, so a
 * change here is saved at once: there is no unsaved change to discard and no version to save.
 * That is why a part's text changes by passages, and whole only when the person asked for it.
 */
import { randomBytes } from "node:crypto";
import {
  clock,
  isScript,
  LEDGER_ANSWER_NAMES,
  LEDGER_ANSWERS,
  LEDGER_KIND_NAMES,
  LEDGER_KINDS,
  type LedgerRow,
  LOOK_SOURCES,
  type LookLine,
  type LookSheet,
  makeId,
  narrationOf,
  PACE,
  PART_STATUSES,
  shotsOf,
  type Work,
  WORK_KINDS,
  type WorkPart,
  WORK_STANDINGS,
} from "@frontier/schema";
import { z } from "zod/v4";
import { ToolError, type Tool, type ToolContext, type ToolProject } from "./tools.js";
import { asEntryPath, writable } from "./writeTools.js";

const projectArg = z
  .string()
  .optional()
  .describe("The project (world): its name or address. Leave out when there is only one.");

const workArg = z.string().min(1).max(200).describe("The work: its id or its title.");

const partArg = z
  .string()
  .min(1)
  .max(200)
  .describe('The part (chapter or scene): its id, its title, or its number ("3").');

const entryArg = z
  .string()
  .min(1)
  .max(400)
  .describe('The entry the look sheet is of, by path, such as "02 People/Mira.md".');

interface PartView {
  work: Work;
  part: WorkPart;
  text: string;
  lore: {
    path: string;
    title: string;
    type?: string | null;
    quote?: string;
    changed?: boolean;
    gone?: boolean;
  }[];
}

/**
 * Studio is the writers' own: a reader may not open it, and a connection that may only read
 * reaches it with the reader's role. Say so in words instead of "not allowed".
 */
const studio = (ctx: ToolContext, asked: unknown): ToolProject => writable(ctx, asked);

const norm = (s: string) => s.trim().toLowerCase();

async function findWork(ctx: ToolContext, p: ToolProject, asked: unknown): Promise<Work> {
  const want = String(asked);
  const { works } = (await ctx.call(p, "GET", "/studio/works")) as {
    works: { id: string; title: string }[];
  };
  const hit =
    works.find((w) => w.id === want) ??
    (() => {
      const named = works.filter((w) => norm(w.title) === norm(want));
      if (named.length > 1) {
        throw new ToolError(
          `More than one work is called "${want}". Use an id: ${named.map((w) => w.id).join(", ")}.`,
        );
      }
      return named[0];
    })();
  if (!hit) {
    throw new ToolError(
      `There is no work "${want}". The works are: ${works.map((w) => `"${w.title}"`).join(", ") || "none yet"}.`,
    );
  }
  return ((await ctx.call(p, "GET", `/studio/works/${hit.id}`)) as { work: Work }).work;
}

function findPart(work: Work, asked: unknown): WorkPart {
  const want = String(asked);
  const byNumber = /^\d+$/.test(want.trim()) ? work.parts[Number(want) - 1] : undefined;
  const hit =
    work.parts.find((x) => x.id === want) ??
    work.parts.find((x) => x.title !== "" && norm(x.title) === norm(want)) ??
    byNumber;
  if (!hit) {
    throw new ToolError(
      `"${work.title}" has no part "${want}". Its parts are: ${work.parts
        .map((x, i) => `${i + 1}. "${x.title || "Untitled"}" (${x.id})`)
        .join("; ")}.`,
    );
  }
  return hit;
}

const rowOut = (work: Work, r: LedgerRow) => ({
  id: r.id,
  about: LEDGER_KIND_NAMES[r.kind],
  part: r.part ? (work.parts.find((x) => x.id === r.part)?.title ?? r.part) : null,
  work_says: r.anchor || undefined,
  comment: r.comment || undefined,
  entry_says: r.source ? { entry: r.source.path, quote: r.source.quote } : undefined,
  ruling: r.answer ? LEDGER_ANSWER_NAMES[r.answer] : null,
  from: r.from,
});

const workOut = (w: Work) => ({
  id: w.id,
  title: w.title,
  kind: w.kind,
  standing: w.standing,
  teller: w.teller || undefined,
  keep_out: w.avoid.length ? w.avoid : undefined,
  parts: w.parts.map((x, i) => ({
    number: i + 1,
    id: x.id,
    title: x.title,
    status: x.status,
    words: x.words,
  })),
  ledger: w.ledger.map((r) => rowOut(w, r)),
});

/** The one place `find` occurs in `text`. */
function onlyPlace(text: string, find: string): number {
  const first = text.indexOf(find);
  if (first < 0) throw new ToolError(`"${find.slice(0, 80)}" is not in the part. Read it again.`);
  if (text.indexOf(find, first + 1) >= 0) {
    throw new ToolError(
      `"${find.slice(0, 80)}" occurs more than once. Give more of the passage so it is one place.`,
    );
  }
  return first;
}

const sheetOut = (sheet: LookSheet) => ({
  entry: sheet.path,
  version: sheet.version,
  lines: sheet.lines.map((l) => ({
    id: l.id,
    text: l.text,
    source: l.source,
    variant: l.variant ?? undefined,
  })),
  never_show: sheet.never,
  variants: sheet.variants,
  references: sheet.refs,
  lore_never_says: sheet.gaps.map((g) => ({ text: g.text, left_open: g.left })),
});

const EditOp = z.object({
  find: z.string().min(1).describe("An exact passage of the part, found once."),
  replace: z.string().describe("What it becomes (empty to remove it)."),
});

const LineIn = z.object({
  text: z.string().min(1).max(400).describe("One thing about how it looks, in a short line."),
  source: z
    .enum(LOOK_SOURCES)
    .describe(
      '"lore": the entry says it word for word (checked, else it becomes "choice"). "choice": the person decided it. "improvised": your own suggestion, kept out of prompts until the person accepts it.',
    ),
  variant: z.string().max(40).optional().describe("The variant it belongs to, if only one."),
});

export const STUDIO_TOOLS: Tool[] = [
  {
    name: "list_works",
    title: "List the works in Studio",
    description:
      "Studio holds the person's works around the lore: stories, books and scripts. They are not part of the lore and are not found by search or list_entries. Lists each work with its kind, standing (canon, an in-world document, or outside canon), parts and open ledger rows.",
    input: z.object({ project: projectArg }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      const { works } = (await ctx.call(p, "GET", "/studio/works")) as {
        works: Record<string, unknown>[];
      };
      return { works };
    },
  },
  {
    name: "get_work",
    title: "Read a work's outline and ledger",
    description:
      "A work's parts (chapters or scenes, without their text), what to keep out of it, and its ledger: the continuity questions about it and how the person ruled on each.",
    input: z.object({ project: projectArg, work: workArg }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      return workOut(await findWork(ctx, p, args.work));
    },
  },
  {
    name: "get_part",
    title: "Read a part of a work",
    description:
      "The text of one chapter or scene, with the lore entries it names quoted beside it (and whether an entry changed since the part was written). Read a part before changing it.",
    input: z.object({ project: projectArg, work: workArg, part: partArg }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      const work = await findWork(ctx, p, args.work);
      const part = findPart(work, args.part);
      const view = (await ctx.call(
        p,
        "GET",
        `/studio/works/${work.id}/parts/${part.id}`,
      )) as PartView;
      return {
        work: { id: work.id, title: work.title, kind: work.kind, standing: work.standing },
        part: {
          number: work.parts.findIndex((x) => x.id === part.id) + 1,
          id: part.id,
          title: part.title,
          status: part.status,
          words: part.words,
        },
        text: view.text,
        lore: view.lore,
        ledger: work.ledger.filter((r) => r.part === part.id).map((r) => rowOut(work, r)),
      };
    },
  },
  {
    name: "get_shots",
    title: "Read a script part as shots",
    description:
      'A script part as its shots: each with its visual, sound, narration, start time, length and about how many pictures it needs. A script is plain text where a line in brackets is a direction: "[Visual: …]" starts a shot, "[Audio: …]" is its sound, "[Narrator (tone):]" sets the voice, and the prose after is narration. Also gives the narration alone.',
    input: z.object({
      project: projectArg,
      work: workArg,
      part: partArg,
      words_a_minute: z.number().int().min(60).max(300).optional().describe("Default 150."),
    }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      const work = await findWork(ctx, p, args.work);
      const part = findPart(work, args.part);
      const { text } = (await ctx.call(
        p,
        "GET",
        `/studio/works/${work.id}/parts/${part.id}`,
      )) as PartView;
      if (!isScript(text)) {
        return 'This part has no bracketed lines yet. Write shots as "[Visual: what is seen]" followed by the narration.';
      }
      const shots = shotsOf(text, (args.words_a_minute as number | undefined) ?? PACE);
      const total = shots.reduce((n, s) => n + s.seconds, 0);
      return {
        length: clock(total),
        pictures: shots.reduce((n, s) => n + s.pictures, 0),
        shots: shots.map((s) => ({
          number: s.n,
          under: s.heading || undefined,
          visual: s.visual || null,
          audio: s.audio || "continues",
          voice: s.voice || undefined,
          narration: s.narration,
          starts: clock(s.start),
          seconds: Math.round(s.seconds),
          pictures: s.pictures,
        })),
        narration: narrationOf(shots),
      };
    },
  },
  {
    name: "create_work",
    title: "Start a work in Studio",
    description:
      'Starts a story, book or script in Studio, with one empty part unless parts are given. Standing says what it is to the lore: "outside" (not canon, the default), "in-world" (a text that exists inside the world) or "canon". A work never changes the lore by itself.',
    input: z.object({
      project: projectArg,
      title: z.string().min(1).max(200),
      kind: z.enum(WORK_KINDS).optional().describe("Default story."),
      standing: z.enum(WORK_STANDINGS).optional(),
      parts: z
        .array(z.object({ title: z.string().max(200), text: z.string().max(400_000).optional() }))
        .max(100)
        .optional()
        .describe("Chapters or scenes to start with, in order."),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      let { work } = (await ctx.call(p, "POST", "/studio/works", {
        body: { title: args.title, kind: args.kind, standing: args.standing },
      })) as { work: Work };
      const parts = (args.parts as { title: string; text?: string }[] | undefined) ?? [];
      for (const [i, given] of parts.entries()) {
        // The new work has one empty part: the first given part fills it.
        let id = i === 0 ? work.parts[0]?.id : undefined;
        if (!id) {
          const made = (await ctx.call(p, "POST", `/studio/works/${work.id}/parts`, {
            body: { title: given.title },
          })) as { work: Work; part: WorkPart };
          id = made.part.id;
        }
        work = (
          (await ctx.call(p, "PATCH", `/studio/works/${work.id}/parts/${id}`, {
            body: { title: given.title, ...(given.text ? { text: given.text } : {}) },
          })) as { work: Work }
        ).work;
      }
      return workOut(work);
    },
  },
  {
    name: "edit_work",
    title: "Change a work's title, kind, standing or keep-out list",
    description:
      "Changes what a work is called, its kind, its standing to the lore, who wrote it inside the world (for an in-world document), or the list of things to keep out of it. Change the standing only when the person says so.",
    input: z.object({
      project: projectArg,
      work: workArg,
      title: z.string().min(1).max(200).optional(),
      kind: z.enum(WORK_KINDS).optional(),
      standing: z.enum(WORK_STANDINGS).optional(),
      teller: z.string().max(200).optional().describe("Who wrote it, inside the world."),
      keep_out: z
        .array(z.string().min(1).max(300))
        .max(100)
        .optional()
        .describe("The whole list of things to keep out of the work."),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      const work = await findWork(ctx, p, args.work);
      const body = {
        ...(args.title === undefined ? {} : { title: args.title }),
        ...(args.kind === undefined ? {} : { kind: args.kind }),
        ...(args.standing === undefined ? {} : { standing: args.standing }),
        ...(args.teller === undefined ? {} : { teller: args.teller }),
        ...(args.keep_out === undefined ? {} : { avoid: args.keep_out }),
      };
      if (Object.keys(body).length === 0) throw new ToolError("Say what to change.");
      const r = (await ctx.call(p, "PATCH", `/studio/works/${work.id}`, { body })) as {
        work: Work;
      };
      return workOut(r.work);
    },
  },
  {
    name: "add_part",
    title: "Add a chapter or scene to a work",
    description:
      "Adds a part to a work, last or after another part, with its text if given. For a script, write shots as bracketed lines (see get_shots).",
    input: z.object({
      project: projectArg,
      work: workArg,
      title: z.string().max(200).optional(),
      text: z.string().max(400_000).optional(),
      after: partArg.optional().describe("The part it goes after. Leave out to go last."),
      status: z.enum(PART_STATUSES).optional().describe("Default sketch."),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      const work = await findWork(ctx, p, args.work);
      const after = args.after === undefined ? null : findPart(work, args.after).id;
      const made = (await ctx.call(p, "POST", `/studio/works/${work.id}/parts`, {
        body: { title: args.title ?? "", after },
      })) as { work: Work; part: WorkPart };
      let part = made.part;
      if (args.text !== undefined || args.status !== undefined) {
        part = (
          (await ctx.call(p, "PATCH", `/studio/works/${work.id}/parts/${part.id}`, {
            body: {
              ...(args.text === undefined ? {} : { text: args.text }),
              ...(args.status === undefined ? {} : { status: args.status }),
            },
          })) as { part: WorkPart }
        ).part;
      }
      return `Added "${part.title || "Untitled"}" (${part.id}) to "${work.title}", ${part.words} words.`;
    },
  },
  {
    name: "write_part",
    title: "Change a part of a work",
    description:
      "Changes one chapter or scene: its text, title, status or place. Works are saved at once and keep no earlier versions, so change the text by passages (`edits`, each found once) or add at the end (`add`). Give the whole `text` only for an empty part or when the person asked you to rewrite the whole part, and then set `replace_whole`. Read the part first, keep the author's voice, and say what you changed.",
    input: z.object({
      project: projectArg,
      work: workArg,
      part: partArg,
      edits: z.array(EditOp).max(50).optional().describe("Passages to replace, in order."),
      add: z.string().max(400_000).optional().describe("Text to add at the end of the part."),
      text: z.string().max(400_000).optional().describe("The whole new text of the part."),
      replace_whole: z
        .boolean()
        .optional()
        .describe("True when the person asked for the whole part to be rewritten."),
      title: z.string().max(200).optional(),
      status: z.enum(PART_STATUSES).optional(),
      before: partArg
        .optional()
        .describe('Moves the part before this one. "end" moves it to the end.'),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      const work = await findWork(ctx, p, args.work);
      const part = findPart(work, args.part);
      const url = `/studio/works/${work.id}/parts/${part.id}`;
      const edits = (args.edits as { find: string; replace: string }[] | undefined) ?? [];
      const body: Record<string, unknown> = {};
      if (args.text !== undefined || edits.length > 0 || args.add !== undefined) {
        const had = ((await ctx.call(p, "GET", url)) as PartView).text;
        let text = had;
        if (args.text !== undefined) {
          if (edits.length > 0 || args.add !== undefined) {
            throw new ToolError("Give the whole text, or edits and an addition, not both.");
          }
          if (had.trim() !== "" && args.replace_whole !== true) {
            throw new ToolError(
              `"${part.title || "This part"}" already has ${part.words} words and Studio keeps no earlier versions. Change passages with edits, or set replace_whole if the person asked for the whole part to be rewritten.`,
            );
          }
          text = String(args.text);
        }
        for (const e of edits) {
          const at = onlyPlace(text, e.find);
          text = text.slice(0, at) + e.replace + text.slice(at + e.find.length);
        }
        if (args.add !== undefined) {
          const piece = String(args.add).replace(/\s+$/, "");
          text = text.trim() === "" ? `${piece}\n` : `${text.replace(/\s+$/, "")}\n\n${piece}\n`;
        }
        body.text = text;
      }
      if (args.title !== undefined) body.title = args.title;
      if (args.status !== undefined) body.status = args.status;
      if (args.before !== undefined) {
        body.before = norm(String(args.before)) === "end" ? null : findPart(work, args.before).id;
      }
      if (Object.keys(body).length === 0) throw new ToolError("Say what to change.");
      const r = (await ctx.call(p, "PATCH", url, { body })) as { part: WorkPart };
      return `Changed "${r.part.title || "Untitled"}" in "${work.title}": now ${r.part.words} words, ${r.part.status}.`;
    },
  },
  {
    name: "delete_part",
    title: "Delete a part of a work",
    description:
      "Deletes a chapter or scene with its text. It can't be undone: only when the person asked for it.",
    input: z.object({ project: projectArg, work: workArg, part: partArg }),
    readOnly: false,
    destructive: true,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      const work = await findWork(ctx, p, args.work);
      const part = findPart(work, args.part);
      await ctx.call(p, "DELETE", `/studio/works/${work.id}/parts/${part.id}`);
      return `Deleted "${part.title || "Untitled"}" from "${work.title}".`;
    },
  },
  {
    name: "delete_work",
    title: "Delete a work",
    description:
      "Deletes a whole work with every part and its ledger. It can't be undone: only when the person asked for it, naming the work.",
    input: z.object({ project: projectArg, work: workArg }),
    readOnly: false,
    destructive: true,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      const work = await findWork(ctx, p, args.work);
      await ctx.call(p, "DELETE", `/studio/works/${work.id}`);
      return `Deleted "${work.title}".`;
    },
  },
  {
    name: "add_ledger_row",
    title: "Put a continuity question in a work's ledger",
    description:
      "The ledger is where a work and the lore are compared, one row per question, and the person rules on each. Add a row when a part contradicts an entry, contradicts the work itself, or states something new to the lore. Quote the work's own words in `work_says`. Never settle the question yourself or change the lore for it.",
    input: z.object({
      project: projectArg,
      work: workArg,
      part: partArg.optional().describe("The part it is about. Leave out for the whole work."),
      about: z
        .enum(LEDGER_KINDS)
        .describe(
          '"lore": contradicts the lore. "work": contradicts this work. "new": new to the lore. "note": anything else.',
        ),
      work_says: z.string().max(2000).optional().describe("The work's words, exactly."),
      comment: z.string().min(1).max(2000).describe("What the question is, and which entry."),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      const work = await findWork(ctx, p, args.work);
      const part = args.part === undefined ? null : findPart(work, args.part);
      const r = (await ctx.call(p, "POST", `/studio/works/${work.id}/ledger`, {
        body: {
          part: part?.id ?? null,
          kind: args.about,
          anchor: args.work_says ?? "",
          comment: args.comment,
        },
      })) as { work: Work };
      const row = r.work.ledger.find((x) => !work.ledger.some((o) => o.id === x.id));
      return `Added to the ledger of "${work.title}"${row ? ` (row ${row.id})` : ""}. The person rules on it.`;
    },
  },
  {
    name: "rule_on_ledger_row",
    title: "Record the person's ruling on a ledger row",
    description:
      'Records how the person ruled on a ledger row, only when they said it in this conversation: "change" (the work will change), "propose" (propose it to the lore: leaves their private note on the entry), "keep" (true in this work only) or "author" (it is this in-world author\'s account). Never rule yourself. "clear" takes a ruling back.',
    input: z.object({
      project: projectArg,
      work: workArg,
      row: z.string().min(1).max(40).describe("The row's id, from get_work."),
      ruling: z.enum([...LEDGER_ANSWERS, "clear"]),
      comment: z.string().max(2000).optional(),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      const work = await findWork(ctx, p, args.work);
      if (!work.ledger.some((r) => r.id === args.row)) {
        throw new ToolError(`"${work.title}" has no ledger row ${String(args.row)}.`);
      }
      const r = (await ctx.call(p, "PATCH", `/studio/works/${work.id}/ledger/${String(args.row)}`, {
        body: {
          answer: args.ruling === "clear" ? null : args.ruling,
          ...(args.comment === undefined ? {} : { comment: args.comment }),
        },
      })) as { noted: string | null };
      return args.ruling === "clear"
        ? "The row is open again."
        : `Recorded: ${LEDGER_ANSWER_NAMES[args.ruling as keyof typeof LEDGER_ANSWER_NAMES]}.${
            r.noted ? ` A private note was left on "${r.noted}".` : ""
          }`;
    },
  },
  {
    name: "list_look_sheets",
    title: "List the look sheets",
    description:
      "A look sheet says how one entry looks (a person, creature, place or thing), for pictures. One sheet per entry, shared by every work. Lists the entries that have one.",
    input: z.object({ project: projectArg }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      return await ctx.call(p, "GET", "/studio/looks");
    },
  },
  {
    name: "get_look_sheet",
    title: "Read an entry's look sheet",
    description:
      'An entry\'s look sheet: lines marked "lore" (the entry says it word for word), "choice" (the person decided) or "improvised" (a suggestion, not yet accepted), what never to show, variants, approved reference pictures and what the lore never says. Use the lore and choice lines when you write a picture prompt of the entry.',
    input: z.object({ project: projectArg, entry: entryArg }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      const view = (await ctx.call(p, "GET", "/studio/looks/sheet", {
        query: { path: asEntryPath(String(args.entry)) },
      })) as { title: string; sheet: LookSheet | null; images: string[]; stale: string[] };
      if (!view.sheet) {
        return `"${view.title}" has no look sheet yet. Read the entry with get_entry and make one with save_look_sheet.`;
      }
      return {
        title: view.title,
        ...sheetOut(view.sheet),
        entry_pictures: view.images,
        no_longer_in_the_entry: view.stale.length ? view.stale : undefined,
      };
    },
  },
  {
    name: "save_look_sheet",
    title: "Make or change an entry's look sheet",
    description:
      'Makes an entry\'s look sheet or changes it. Read the entry first (get_entry). Mark a line "lore" only when the entry says it in those exact words; anything you made up is "improvised" until the person accepts it. `add_lines` adds, `remove_lines` takes out by id, `set_lines` changes a line\'s text or source by id; the lists (never_show, variants, references, lore_never_says) replace the whole list when given.',
    input: z.object({
      project: projectArg,
      entry: entryArg,
      add_lines: z.array(LineIn).max(60).optional(),
      set_lines: z
        .array(
          z.object({
            id: z.string(),
            text: z.string().min(1).max(400).optional(),
            source: z.enum(LOOK_SOURCES).optional(),
          }),
        )
        .max(60)
        .optional(),
      remove_lines: z.array(z.string()).max(60).optional().describe("Line ids to take out."),
      never_show: z.array(z.string().min(1).max(40)).max(30).optional(),
      variants: z.array(z.string().min(1).max(40)).max(30).optional(),
      references: z
        .array(z.string().min(1).max(1000))
        .max(12)
        .optional()
        .describe("Library images approved as references, by path (see list_images)."),
      lore_never_says: z
        .array(z.object({ text: z.string().min(1).max(200), left_open: z.boolean().optional() }))
        .max(30)
        .optional(),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      const path = asEntryPath(String(args.entry));
      const view = (await ctx.call(p, "GET", "/studio/looks/sheet", { query: { path } })) as {
        title: string;
        sheet: LookSheet | null;
      };
      const had = view.sheet;
      const gone = new Set((args.remove_lines as string[] | undefined) ?? []);
      const set = (args.set_lines as { id: string; text?: string; source?: string }[]) ?? [];
      for (const s of set) {
        if (!had?.lines.some((l) => l.id === s.id)) {
          throw new ToolError(`The sheet has no line ${s.id}. Read it again.`);
        }
      }
      const lines: LookLine[] = (had?.lines ?? [])
        .filter((l) => !gone.has(l.id))
        .map((l) => {
          const change = set.find((s) => s.id === l.id);
          return change
            ? {
                ...l,
                ...(change.text === undefined ? {} : { text: change.text }),
                ...(change.source === undefined
                  ? {}
                  : { source: change.source as LookLine["source"] }),
              }
            : l;
        });
      for (const l of (args.add_lines as z.infer<typeof LineIn>[] | undefined) ?? []) {
        lines.push({
          id: makeId(randomBytes),
          text: l.text,
          source: l.source,
          variant: l.variant ?? null,
        });
      }
      const gaps = args.lore_never_says as { text: string; left_open?: boolean }[] | undefined;
      const { sheet } = (await ctx.call(p, "PUT", "/studio/looks/sheet", {
        body: {
          path,
          lines,
          never: (args.never_show as string[] | undefined) ?? had?.never ?? [],
          variants: (args.variants as string[] | undefined) ?? had?.variants ?? [],
          refs: (args.references as string[] | undefined) ?? had?.refs ?? [],
          gaps: gaps
            ? gaps.map((g) => ({ text: g.text, left: g.left_open === true }))
            : (had?.gaps ?? []),
        },
      })) as { sheet: LookSheet };
      return { title: view.title, ...sheetOut(sheet) };
    },
  },
  {
    name: "delete_look_sheet",
    title: "Delete an entry's look sheet",
    description:
      "Deletes an entry's look sheet (the entry itself stays). It can't be undone: only when the person asked for it.",
    input: z.object({ project: projectArg, entry: entryArg }),
    readOnly: false,
    destructive: true,
    run: async (args, ctx) => {
      const p = studio(ctx, args.project);
      const path = asEntryPath(String(args.entry));
      await ctx.call(p, "DELETE", "/studio/looks/sheet", { query: { path } });
      return `Deleted the look sheet of "${path}".`;
    },
  },
];
