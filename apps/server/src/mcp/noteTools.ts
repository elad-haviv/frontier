/**
 * Private notes on entries through the connector (stages 43 and 62). They are the connected
 * person's own, and only those whose switch "Use in search and AI help" is on: the note routes
 * answer an AI app as if the others were not there. A connection that may only read has none.
 * Notes are not part of the library, so a change here is saved at once: there is no unsaved change
 * to discard, no version to save and no history.
 */
import { NOTE_TEXT_MAX, NOTE_TITLE_MAX, type PrivateNote } from "@frontier/schema";
import { z } from "zod/v4";
import { pickProject, ToolError, type Tool, type ToolContext, type ToolProject } from "./tools.js";
import { asEntryPath, onlyPlace, readEntry } from "./writeTools.js";

const projectArg = z
  .string()
  .optional()
  .describe("The project (world): its name or address. Leave out when there is only one.");

const pathArg = z
  .string()
  .min(1)
  .max(400)
  .describe('The entry\'s path, such as "Places/Merrow.md".');

const noteArg = z.string().regex(/^[a-z0-9]{12}$/, "A note's id, from get_notes.");

/** The project, refused when this connection cannot reach private notes there. */
function noted(ctx: ToolContext, asked: unknown): ToolProject {
  const p = pickProject(ctx, asked);
  if (p.access !== "write" || p.role === "reader") {
    throw new ToolError(
      `This connection may only read in "${p.name}", which leaves private notes out. The person can allow writing in Frontier, Settings › AI apps.`,
    );
  }
  return p;
}

const show = (n: PrivateNote) => ({
  id: n.id,
  ...(n.parent ? { followUpOf: n.parent } : {}),
  title: n.title,
  text: n.text,
  ...(n.picture ? { picture: n.picture } : {}),
  written: n.at,
  ...(n.editedAt ? { edited: n.editedAt } : {}),
});

const called = (n: PrivateNote) => (n.title ? `the note "${n.title}"` : "the note");

export const NOTE_TOOLS: Tool[] = [
  {
    name: "get_notes",
    title: "Private notes on an entry",
    description:
      "The person's own private notes on one entry, in order, each follow-up after the note it follows. They are not lore and nobody else in the project sees them. Notes the person keeps from AI are left out.",
    input: z.object({ project: projectArg, path: pathArg }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = noted(ctx, args.project);
      const { path } = await readEntry(ctx, p, asEntryPath(String(args.path)));
      const r = (await ctx.call(p, "GET", "/notes", { query: { path } })) as {
        notes: PrivateNote[];
      };
      return { entry: path, notes: r.notes.map(show) };
    },
  },
  {
    name: "search_notes",
    title: "Search private notes",
    description:
      "Finds entries by the person's private notes on them (search looks at the entries only). Returns the entries whose notes hold every word, with the words around the match; read them with get_notes.",
    input: z.object({
      project: projectArg,
      query: z.string().trim().min(1).max(200).describe("Words to look for."),
    }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = noted(ctx, args.project);
      const r = (await ctx.call(p, "GET", "/notes/search", {
        query: { q: String(args.query) },
      })) as { results: unknown[] };
      return r.results;
    },
  },
  {
    name: "add_note",
    title: "Add a private note",
    description:
      "Adds a private note to an entry, or a follow-up to a note, for the person's eyes only. It is saved at once, with no version. Use it for plans, secrets, prompts and things to check, not for lore, which belongs in the entry.",
    input: z.object({
      project: projectArg,
      path: pathArg,
      title: z.string().max(NOTE_TITLE_MAX).optional(),
      text: z.string().trim().min(1).max(NOTE_TEXT_MAX).describe("The note, in Markdown."),
      follow_up_of: noteArg
        .optional()
        .describe("The id of the note it follows up (at most three levels deep)."),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = noted(ctx, args.project);
      const { path } = await readEntry(ctx, p, asEntryPath(String(args.path)));
      const r = (await ctx.call(p, "POST", "/notes", {
        body: {
          path,
          parent: args.follow_up_of ?? null,
          title: args.title ?? "",
          text: args.text,
        },
      })) as { note: PrivateNote };
      return `Added ${called(r.note)} (id ${r.note.id}) to the person's private notes on "${path}". It is saved.`;
    },
  },
  {
    name: "edit_note",
    title: "Change a private note",
    description:
      "Changes one of the person's private notes: replace exact passages, add text at its end, or set its title. Pass text only to replace the whole note. It is saved at once and the earlier text is not kept, so prefer small edits.",
    input: z.object({
      project: projectArg,
      path: pathArg,
      note: noteArg.describe("The note's id, from get_notes."),
      title: z.string().max(NOTE_TITLE_MAX).optional(),
      edits: z
        .array(
          z.object({
            find: z.string().min(1).describe("An exact passage of the note, found once."),
            replace: z.string().describe("What it becomes (empty to remove it)."),
          }),
        )
        .max(50)
        .optional(),
      add: z.string().max(NOTE_TEXT_MAX).optional().describe("Text to add at the end."),
      text: z
        .string()
        .max(NOTE_TEXT_MAX)
        .optional()
        .describe("The whole new note, only for a full rewrite."),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = noted(ctx, args.project);
      const path = asEntryPath(String(args.path));
      const { notes } = (await ctx.call(p, "GET", "/notes", { query: { path } })) as {
        notes: PrivateNote[];
      };
      const now = notes.find((n) => n.id === args.note);
      if (!now) throw new ToolError(`"${path}" has no such note. Read them with get_notes.`);
      let text = typeof args.text === "string" ? args.text : now.text;
      for (const e of (args.edits as { find: string; replace: string }[] | undefined) ?? []) {
        const at = onlyPlace(text, e.find, "note");
        text = text.slice(0, at) + e.replace + text.slice(at + e.find.length);
      }
      if (typeof args.add === "string" && args.add.trim()) {
        text = text.trim() ? `${text.trimEnd()}\n\n${args.add.trim()}` : args.add.trim();
      }
      if (text.length > NOTE_TEXT_MAX) {
        throw new ToolError(`A note holds at most ${NOTE_TEXT_MAX} characters.`);
      }
      const title = typeof args.title === "string" ? args.title.trim() : now.title;
      if (text === now.text && title === now.title) {
        return "Nothing changed: the note already reads like that.";
      }
      const r = (await ctx.call(p, "PATCH", `/notes/${now.id}`, { body: { title, text } })) as {
        note: PrivateNote;
      };
      return `Changed ${called(r.note)} on "${path}". It is saved.`;
    },
  },
  {
    name: "delete_note",
    title: "Delete a private note",
    description:
      "Deletes one of the person's private notes, with its follow-ups. Only when the person asked for it. restore_note brings it back for ten minutes; after that it is gone.",
    input: z.object({
      project: projectArg,
      note: noteArg.describe("The note's id, from get_notes."),
    }),
    readOnly: false,
    destructive: true,
    run: async (args, ctx) => {
      const p = noted(ctx, args.project);
      await ctx.call(p, "DELETE", `/notes/${String(args.note)}`);
      return `Deleted the note and its follow-ups. restore_note with id ${String(args.note)} brings them back for ten minutes.`;
    },
  },
  {
    name: "restore_note",
    title: "Bring back a deleted note",
    description: "Brings back a private note deleted in the last ten minutes, with its follow-ups.",
    input: z.object({
      project: projectArg,
      note: noteArg.describe("The id of the note that was deleted."),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = noted(ctx, args.project);
      await ctx.call(p, "POST", `/notes/${String(args.note)}/restore`, { body: {} });
      return "The note is back, with its follow-ups.";
    },
  },
];
