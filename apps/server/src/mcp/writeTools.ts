/**
 * The tools that change a project (stage 62b). Each change becomes the connected person's unsaved
 * change, marked with the app's name, through the same routes the browser uses; nothing reaches
 * the saved library until a version is saved (`save_version`, or the person in Frontier).
 */
import { randomBytes } from "node:crypto";
import { kindsOf, makeId, orientTie, type RelKind, tieKey, type TreeTie } from "@frontier/schema";
import { makeEntryId, setFrontmatterKey } from "@frontier/vault";
import { z } from "zod/v4";
import { followCard, FromCard } from "./boardArgs.js";
import { pickProject, ToolError, type Tool, type ToolContext, type ToolProject } from "./tools.js";

const projectArg = z
  .string()
  .optional()
  .describe("The project (world): its name or address. Leave out when there is only one.");

const pathArg = z
  .string()
  .min(1)
  .max(400)
  .describe('The entry\'s path, such as "Places/Merrow.md".');

export const asEntryPath = (p: string) => (/\.md$/i.test(p) ? p : `${p}.md`);

/** The project, refused when this connection may only read there. */
export function writable(ctx: ToolContext, asked: unknown): ToolProject {
  const p = pickProject(ctx, asked);
  if (p.access !== "write" || p.role === "reader") {
    throw new ToolError(
      `This connection may only read in "${p.name}". The person can allow writing in Frontier, Settings › AI apps.`,
    );
  }
  return p;
}

interface EntryNow {
  path: string;
  text: string;
  blob: string;
  state: string;
  draft: { id: string; revision: number; kind: "edit" | "create" | "delete" } | null;
}

export async function readEntry(ctx: ToolContext, p: ToolProject, path: string): Promise<EntryNow> {
  return (await ctx.call(p, "GET", "/entries", { query: { path } })) as EntryNow;
}

async function exists(ctx: ToolContext, p: ToolProject, path: string): Promise<boolean> {
  try {
    await readEntry(ctx, p, path);
    return true;
  } catch (err) {
    if (err instanceof ToolError) return false;
    throw err;
  }
}

/** Saves an entry's new text as the person's unsaved change, on top of what they have. */
export async function saveText(ctx: ToolContext, p: ToolProject, now: EntryNow, text: string) {
  const draft = now.draft;
  await ctx.call(p, "PUT", "/drafts", {
    body: {
      id: draft?.id ?? makeId(randomBytes),
      kind: draft?.kind === "create" ? "create" : "edit",
      path: now.path,
      text,
      revision: draft?.revision ?? 0,
      baseBlob: now.blob,
    },
  });
}

/** The one place `find` occurs in `text`, or a refusal saying how many there are. */
export function onlyPlace(text: string, find: string, what = "entry"): number {
  const first = text.indexOf(find);
  if (first < 0)
    throw new ToolError(`"${find.slice(0, 80)}" is not in the ${what}. Read it again.`);
  if (text.indexOf(find, first + 1) >= 0) {
    throw new ToolError(
      `"${find.slice(0, 80)}" occurs more than once. Give more of the passage so it is one place.`,
    );
  }
  return first;
}

/** Adds text at the end of a heading's section, or at the end of the entry. */
export function addUnder(text: string, add: string, heading: string | undefined): string {
  const piece = add.replace(/\s+$/, "");
  if (!heading) return `${text.replace(/\s+$/, "")}\n\n${piece}\n`;
  const lines = text.split("\n");
  const want = heading
    .replace(/^#+\s*/, "")
    .trim()
    .toLowerCase();
  const at = lines.findIndex(
    (l) =>
      /^#{1,6}\s/.test(l) &&
      l
        .replace(/^#+\s*/, "")
        .trim()
        .toLowerCase() === want,
  );
  if (at < 0) throw new ToolError(`The entry has no heading "${heading}".`);
  const level = /^(#+)/.exec(lines[at]!)![1]!.length;
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++) {
    const m = /^(#+)\s/.exec(lines[i]!);
    if (m && m[1]!.length <= level) {
      end = i;
      break;
    }
  }
  while (end > at + 1 && lines[end - 1]!.trim() === "") end--;
  lines.splice(end, 0, "", piece);
  return lines.join("\n");
}

const Fields = z
  .record(z.string(), z.unknown())
  .describe(
    'Frontmatter fields to set, by name, such as {"type": "Person", "born": "212 AR"}. Follow get_types. For names in other languages use edit_names.',
  );

const EditOp = z.object({
  find: z.string().min(1).describe("An exact passage of the entry, found once."),
  replace: z.string().describe("What it becomes (empty to remove it)."),
});

/** Item ids in maps, chronicles and Trees: eight lowercase letters and digits. */
export const itemId = () => makeEntryId((n) => randomBytes(n));

/** A rough year or length: a number, or the words with the lowest and highest value. */
const RoughArg = z.union([
  z.number(),
  z.object({
    words: z.string().optional(),
    low: z.number(),
    high: z.number(),
  }),
]);
const EndArg = z.union([RoughArg, z.literal("open"), z.null()]);

type Rough = { words: string; low: number; high: number };
const rough = (v: z.infer<typeof RoughArg>): Rough =>
  typeof v === "number"
    ? { words: String(v), low: v, high: v }
    : {
        words: v.words ?? (v.low === v.high ? String(v.low) : `${v.low}–${v.high}`),
        low: v.low,
        high: v.high,
      };
const end = (v: z.infer<typeof EndArg> | undefined): Rough | "open" | null =>
  v === undefined || v === null ? null : v === "open" ? "open" : rough(v);

interface ChronicleNow {
  chronicle: {
    id: string;
    clock: string;
    lanes: { id: string; name: string }[];
    spans: Record<string, unknown>[];
  } & Record<string, unknown>;
  revision: number;
  blob?: string;
}

async function readChronicle(ctx: ToolContext, p: ToolProject, id: string): Promise<ChronicleNow> {
  return (await ctx.call(p, "GET", `/chronicles/${encodeURIComponent(id)}`)) as ChronicleNow;
}

async function saveChronicle(
  ctx: ToolContext,
  p: ToolProject,
  now: ChronicleNow,
  link: { span: string; path: string }[] = [],
) {
  return ctx.call(p, "PUT", `/chronicles/${encodeURIComponent(now.chronicle.id)}`, {
    body: {
      chronicle: now.chronicle,
      revision: now.revision,
      link,
      ...(now.blob !== undefined ? { baseBlob: now.blob } : {}),
    },
  });
}

const SpanFields = {
  name: z.string().min(1).max(200).optional(),
  point: z.boolean().optional().describe("True for an event: a single moment with no length."),
  start: EndArg.optional().describe(
    'When it starts, in years of the chronicle\'s clock: a number, {low, high, words} when rough, "open" when older than shown, or null.',
  ),
  end: EndArg.optional().describe('When it ends, the same way; "open" when still going on.'),
  note: z.string().max(4000).optional(),
  entry: z.string().max(400).optional().describe("An entry path this span stands for."),
  lane: z
    .string()
    .max(120)
    .optional()
    .describe("The lane's id or name (the first lane if left out)."),
};

function laneOf(now: ChronicleNow, asked: string | undefined): string {
  const lanes = now.chronicle.lanes;
  if (!asked) return lanes[0]!.id;
  const want = asked.toLowerCase();
  const lane = lanes.find((l) => l.id === asked || l.name.toLowerCase() === want);
  if (!lane) {
    throw new ToolError(`No lane "${asked}". Lanes: ${lanes.map((l) => l.name).join(", ")}.`);
  }
  return lane.id;
}

interface TreesNow {
  file: { version: 1; trees: Record<string, unknown>[] } & Record<string, unknown>;
  revision: number;
  blob?: string;
}

async function readTrees(ctx: ToolContext, p: ToolProject): Promise<TreesNow> {
  const now = (await ctx.call(p, "GET", "/library-files/trees")) as TreesNow;
  return { ...now, file: now.file ?? { version: 1, trees: [] } };
}

/** An entry path when the entry exists, else "?" and the name: someone with no entry yet. */
async function keyOf(ctx: ToolContext, p: ToolProject, who: string): Promise<string> {
  const path = asEntryPath(who.trim());
  if (await exists(ctx, p, path)) return path;
  return `?${who.replace(/\.md$/i, "").split("/").pop()!.trim()}`;
}

const shown = (key: string) =>
  key.startsWith("?") ? `"${key.slice(1)}" (no entry yet)` : `"${key}"`;

async function saveTrees(ctx: ToolContext, p: ToolProject, now: TreesNow) {
  await ctx.call(p, "PUT", "/library-files/trees", {
    body: {
      file: now.file,
      revision: now.revision,
      ...(now.blob !== undefined ? { baseBlob: now.blob } : {}),
    },
  });
}

const TreeFields = {
  name: z.string().min(1).max(120).optional(),
  kind: z
    .string()
    .min(1)
    .max(40)
    .optional()
    .describe('The relation that builds it, such as "parent".'),
  look: z
    .enum(["family", "descent", "hierarchy", "board"])
    .optional()
    .describe("Laid out by kind (family, descent, hierarchy), or a board placed by hand."),
  start: z.string().max(400).optional().describe("The entry path it starts from."),
  way: z.enum(["down", "up"]).optional().describe("Descendants (down) or ancestors (up)."),
  dir: z.enum(["down", "right"]).optional().describe("Down the page, or across it."),
  generations: z.number().int().min(1).max(30).optional(),
};

interface Unsaved {
  drafts: { id: string; path: string; kind: string; via?: string }[];
  renames: { id: string; from: string; to: string }[];
}

export const done = (what: string, project: ToolProject) =>
  `${what} It is an unsaved change in "${project.name}" until a version is saved.`;

export const WRITE_TOOLS: Tool[] = [
  {
    name: "create_entry",
    title: "Create an entry",
    description:
      "Makes a new entry from Markdown (frontmatter with fields, then the body). Put it in the folder its type belongs in, set its type and fields as get_types says, and link it to related entries with [[links]].",
    input: z.object({
      project: projectArg,
      path: pathArg,
      text: z.string().min(1).max(200_000).describe("The whole entry, frontmatter and body."),
      from_card: FromCard,
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const path = asEntryPath(String(args.path));
      if (await exists(ctx, p, path)) {
        throw new ToolError(`"${path}" exists already. Use edit_entry to change it.`);
      }
      await ctx.call(p, "PUT", "/drafts", {
        body: {
          id: makeId(randomBytes),
          kind: "create",
          path,
          text: String(args.text),
          revision: 0,
          baseBlob: "",
        },
      });
      return done(`Made "${path}".`, p) + (await followCard(ctx, p, args.from_card, path));
    },
  },
  {
    name: "edit_entry",
    title: "Edit an entry",
    description:
      "Changes an entry in place: replace exact passages, add text under a heading (or at the end), and set fields. Prefer small edits; pass text only to replace the whole entry when asked to rewrite it. Read the entry first.",
    input: z.object({
      project: projectArg,
      path: pathArg,
      edits: z.array(EditOp).max(50).optional().describe("Passages to replace, each found once."),
      add: z.string().max(100_000).optional().describe("Text to add."),
      under: z
        .string()
        .max(200)
        .optional()
        .describe("The heading to add it under (the end of the entry if left out)."),
      fields: Fields.optional(),
      text: z
        .string()
        .max(200_000)
        .optional()
        .describe("The whole new entry, only for a full rewrite."),
      from_card: FromCard,
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readEntry(ctx, p, asEntryPath(String(args.path)));
      if (now.draft?.kind === "delete") throw new ToolError("This entry is about to be deleted.");
      let text = typeof args.text === "string" ? args.text : now.text;
      const edits = (args.edits as { find: string; replace: string }[] | undefined) ?? [];
      for (const e of edits) {
        const at = onlyPlace(text, e.find);
        text = text.slice(0, at) + e.replace + text.slice(at + e.find.length);
      }
      if (typeof args.add === "string" && args.add.trim()) {
        text = addUnder(text, args.add, args.under as string | undefined);
      }
      const fields = (args.fields as Record<string, unknown> | undefined) ?? {};
      for (const [key, value] of Object.entries(fields)) {
        try {
          text = setFrontmatterKey(text, key, value);
        } catch (err) {
          throw new ToolError(`The field "${key}" could not be set: ${(err as Error).message}`);
        }
      }
      if (text === now.text) return "Nothing changed: the entry already reads like that.";
      await saveText(ctx, p, now, text);
      return (
        done(`Changed "${now.path}".`, p) + (await followCard(ctx, p, args.from_card, now.path))
      );
    },
  },
  {
    name: "rename_entry",
    title: "Rename or move an entry",
    description:
      "Renames or moves an entry. Links to it across the library are rewritten when the version is saved.",
    input: z.object({
      project: projectArg,
      path: pathArg,
      to: z
        .string()
        .min(1)
        .max(400)
        .describe('The new path, such as "People/Aldric the Elder.md".'),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const from = asEntryPath(String(args.path));
      const to = asEntryPath(String(args.to));
      const r = (await ctx.call(p, "POST", "/renames", { body: { from, to } })) as {
        affected: string[];
      };
      return done(
        `"${from}" will become "${to}"; links in ${r.affected.length} entries will be rewritten.`,
        p,
      );
    },
  },
  {
    name: "delete_entry",
    title: "Delete an entry",
    description: "Deletes an entry. Only when the person asked for it. It stays in the history.",
    input: z.object({ project: projectArg, path: pathArg }),
    readOnly: false,
    destructive: true,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readEntry(ctx, p, asEntryPath(String(args.path)));
      if (now.draft?.kind === "create") {
        await ctx.call(p, "DELETE", `/drafts/${now.draft.id}`);
        return `"${now.path}" was never saved, so it is simply gone.`;
      }
      await ctx.call(p, "PUT", "/drafts", {
        body: {
          id: now.draft?.id ?? makeId(randomBytes),
          kind: "delete",
          path: now.path,
          text: "",
          revision: now.draft?.revision ?? 0,
          baseBlob: now.blob,
        },
      });
      return done(`"${now.path}" will be deleted.`, p);
    },
  },
  {
    name: "add_tie",
    title: "Add a tie to a Tree",
    description:
      'Adds a tie between two entries to one Tree, such as parent, child, partner, serves, rival, or on a board any word ("allied with"). Read from `entry` naming `other`: entry "Wren", kind "parent", other "Corin" says Corin is Wren\'s parent. The tie is kept in the Tree only; no entry is changed.',
    input: z.object({
      project: projectArg,
      tree: z.string().min(1).max(20).describe("The Tree's id, from list_trees."),
      entry: z.string().min(1).max(400).describe("An entry path, or a name with no entry yet."),
      kind: z.string().min(1).max(40).describe("The relation, as list_trees lists the kinds."),
      other: z
        .string()
        .min(1)
        .max(400)
        .describe("The other entry's path, or a name with no entry yet."),
      with: z.string().max(400).optional().describe("The other parent, for a child."),
      how: z.string().max(60).optional().describe('A qualifier, such as "adopted".'),
      when: z.string().max(120).optional().describe("When it held, in the world's dates."),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readTrees(ctx, p);
      const t = now.file.trees.find((x) => x.id === args.tree);
      if (!t) throw new ToolError(`There is no Tree "${String(args.tree)}".`);
      const kinds = kindsOf((now.file as { kinds?: RelKind[] }).kinds);
      const from = await keyOf(ctx, p, String(args.entry));
      const to = await keyOf(ctx, p, String(args.other));
      const oriented = orientTie(kinds, String(args.kind), from, to);
      if (!oriented) throw new ToolError("A tie is between two different entries.");
      const w = args.with ? await keyOf(ctx, p, String(args.with)) : null;
      const ties = (t.ties as TreeTie[] | undefined) ?? [];
      if (ties.some((x) => tieKey(x) === tieKey(oriented)))
        return `The Tree already has that tie. Nothing changed.`;
      t.ties = [
        ...ties,
        {
          id: itemId(),
          ...oriented,
          ...(w && w !== oriented.a && w !== oriented.b ? { with: w } : {}),
          ...(args.how ? { how: String(args.how) } : {}),
          ...(args.when ? { when: String(args.when) } : {}),
        },
      ];
      await saveTrees(ctx, p, now);
      return done(
        `Added "${oriented.kind}" between ${shown(oriented.a)} and ${shown(oriented.b)} to the Tree "${String(t.name)}".`,
        p,
      );
    },
  },
  {
    name: "remove_tie",
    title: "Remove a tie from a Tree",
    description: "Takes a tie out of one Tree. The entries are not changed.",
    input: z.object({
      project: projectArg,
      tree: z.string().min(1).max(20).describe("The Tree's id, from list_trees."),
      entry: z.string().min(1).max(400),
      kind: z.string().min(1).max(40),
      other: z.string().min(1).max(400),
    }),
    readOnly: false,
    destructive: true,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readTrees(ctx, p);
      const t = now.file.trees.find((x) => x.id === args.tree);
      if (!t) throw new ToolError(`There is no Tree "${String(args.tree)}".`);
      const kinds = kindsOf((now.file as { kinds?: RelKind[] }).kinds);
      const oriented = orientTie(
        kinds,
        String(args.kind),
        await keyOf(ctx, p, String(args.entry)),
        await keyOf(ctx, p, String(args.other)),
      );
      const ties = (t.ties as TreeTie[] | undefined) ?? [];
      const left = ties.filter((x) => !oriented || tieKey(x) !== tieKey(oriented));
      if (left.length === ties.length)
        throw new ToolError(
          `The Tree "${String(t.name)}" has no such tie. list_trees shows its ties.`,
        );
      t.ties = left;
      await saveTrees(ctx, p, now);
      return done(`Removed the tie from the Tree "${String(t.name)}".`, p);
    },
  },
  {
    name: "create_tree",
    title: "Create a Tree",
    description:
      'Adds a Tree: a canvas of ties between entries, kept in the Tree. A family, descent or hierarchy is laid out from ties of one kind ("parent", "descends from", "serves") from its start entry; a board places cards freely and ties them with any word. It starts with only its start entry; add ties with add_tie.',
    input: z.object({
      project: projectArg,
      ...TreeFields,
      name: z.string().min(1).max(120),
      start: z.string().min(1).max(400),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readTrees(ctx, p);
      const id = itemId();
      const look = args.look ?? "family";
      const start = asEntryPath(String(args.start));
      now.file.trees.push({
        id,
        name: args.name,
        kind:
          args.kind ?? (look === "board" ? "tie" : look === "family" ? "parent" : "descends from"),
        look,
        start,
        ...(args.way ? { way: args.way } : {}),
        dir: args.dir ?? "down",
        ...(args.generations ? { gens: args.generations } : {}),
        ties: [],
        ...(look === "board" ? { cards: [start] } : {}),
      });
      await saveTrees(ctx, p, now);
      return done(`Made the Tree "${String(args.name)}" (id ${id}).`, p);
    },
  },
  {
    name: "edit_tree",
    title: "Change or delete a Tree",
    description:
      "Changes a Tree's name, kind, look, start or direction, or deletes it (delete: true).",
    input: z.object({
      project: projectArg,
      tree: z.string().min(1).max(20).describe("The Tree's id, from list_trees."),
      ...TreeFields,
      delete: z.boolean().optional(),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readTrees(ctx, p);
      const i = now.file.trees.findIndex((t) => t.id === args.tree);
      if (i < 0) throw new ToolError(`There is no Tree "${String(args.tree)}".`);
      if (args.delete) {
        now.file.trees.splice(i, 1);
      } else {
        const t = { ...now.file.trees[i]! };
        for (const k of ["name", "kind", "look", "way", "dir"] as const) {
          if (args[k] !== undefined) t[k] = args[k];
        }
        if (args.start !== undefined) t.start = asEntryPath(String(args.start));
        if (args.generations !== undefined) t.gens = args.generations;
        now.file.trees[i] = t;
      }
      await saveTrees(ctx, p, now);
      return done(args.delete ? "Deleted the Tree." : "Changed the Tree.", p);
    },
  },
  {
    name: "create_chronicle",
    title: "Create a chronicle",
    description: "Makes a new, empty chronicle (timeline) with one lane. Add spans with add_span.",
    input: z.object({ project: projectArg, title: z.string().min(1).max(120) }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const r = (await ctx.call(p, "POST", "/chronicles", { body: { title: args.title } })) as {
        id: string;
      };
      return done(`Made the chronicle "${String(args.title)}" (id ${r.id}).`, p);
    },
  },
  {
    name: "add_span",
    title: "Add a period or event",
    description:
      "Adds a span to a chronicle: a period (with a start and an end) or an event (point: true, a start only). Years are in the chronicle's clock; give rough values as {low, high}. Link it to the entry it stands for.",
    input: z.object({
      project: projectArg,
      chronicle: z.string().min(1).max(20).describe("The chronicle's id."),
      ...SpanFields,
      name: z.string().min(1).max(200),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readChronicle(ctx, p, String(args.chronicle));
      const id = itemId();
      const point = args.point === true;
      now.chronicle.spans.push({
        id,
        lane: laneOf(now, args.lane as string | undefined),
        name: args.name,
        point,
        start: end(args.start as z.infer<typeof EndArg> | undefined),
        end: point ? null : end(args.end as z.infer<typeof EndArg> | undefined),
        length: null,
        entry: null,
        note: (args.note as string | undefined) ?? "",
      });
      const link = args.entry ? [{ span: id, path: asEntryPath(String(args.entry)) }] : [];
      await saveChronicle(ctx, p, now, link);
      return done(`Added "${String(args.name)}" (span ${id}).`, p);
    },
  },
  {
    name: "edit_span",
    title: "Change a period or event",
    description: "Changes a span of a chronicle: its name, start, end, note, lane or entry.",
    input: z.object({
      project: projectArg,
      chronicle: z.string().min(1).max(20),
      span: z.string().min(1).max(40).describe("The span's id, from get_chronicle."),
      ...SpanFields,
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readChronicle(ctx, p, String(args.chronicle));
      const span = now.chronicle.spans.find((s) => s.id === args.span);
      if (!span) throw new ToolError(`The chronicle has no span "${String(args.span)}".`);
      if (args.name !== undefined) span.name = args.name;
      if (args.point !== undefined) span.point = args.point;
      if (args.start !== undefined) {
        span.start = end(args.start as z.infer<typeof EndArg>);
        delete span.startFrom;
      }
      if (args.end !== undefined) {
        span.end = end(args.end as z.infer<typeof EndArg>);
        delete span.endFrom;
      }
      if (args.note !== undefined) span.note = args.note;
      if (args.lane !== undefined) span.lane = laneOf(now, args.lane as string);
      const link = args.entry
        ? [{ span: String(span.id), path: asEntryPath(String(args.entry)) }]
        : [];
      await saveChronicle(ctx, p, now, link);
      return done(`Changed "${String(span.name)}".`, p);
    },
  },
  {
    name: "delete_span",
    title: "Delete a period or event",
    description: "Takes a span off a chronicle, with the statements that name it.",
    input: z.object({
      project: projectArg,
      chronicle: z.string().min(1).max(20),
      span: z.string().min(1).max(40),
    }),
    readOnly: false,
    destructive: true,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readChronicle(ctx, p, String(args.chronicle));
      const before = now.chronicle.spans.length;
      now.chronicle.spans = now.chronicle.spans.filter((s) => s.id !== args.span);
      if (now.chronicle.spans.length === before) {
        throw new ToolError(`The chronicle has no span "${String(args.span)}".`);
      }
      const relations = now.chronicle.relations as { a: string; b: string }[] | undefined;
      if (relations) {
        now.chronicle.relations = relations.filter((r) => r.a !== args.span && r.b !== args.span);
      }
      await saveChronicle(ctx, p, now);
      return done("Deleted the span.", p);
    },
  },
  {
    name: "discard_change",
    title: "Discard an unsaved change",
    description:
      "Throws away one unsaved change (an entry, map or chronicle back to its saved version), or a waiting rename.",
    input: z.object({
      project: projectArg,
      path: z
        .string()
        .min(1)
        .max(400)
        .describe("The changed file's path, from list_unsaved_changes."),
    }),
    readOnly: false,
    destructive: true,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const list = (await ctx.call(p, "GET", "/unpublished")) as Unsaved;
      const path = String(args.path);
      const draft =
        list.drafts.find((d) => d.path === path) ??
        list.drafts.find((d) => d.path === asEntryPath(path));
      if (draft) {
        await ctx.call(p, "DELETE", `/drafts/${draft.id}`);
        return `Discarded the change to "${draft.path}".`;
      }
      const rename = list.renames.find(
        (r) => r.from === path || r.to === path || r.from === asEntryPath(path),
      );
      if (rename) {
        await ctx.call(p, "DELETE", `/renames/${rename.id}`);
        return `Cancelled the rename of "${rename.from}".`;
      }
      throw new ToolError(`There is no unsaved change to "${path}".`);
    },
  },
  {
    name: "save_version",
    title: "Save a version",
    description:
      "Saves the unsaved changes as a version of the library, with a line saying what changed. Only when the person asks to save. By default it saves the changes this app made; all: true saves every unsaved change of the person's.",
    input: z.object({
      project: projectArg,
      message: z.string().min(1).max(300).describe("One line saying what changed."),
      all: z.boolean().optional(),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const list = (await ctx.call(p, "GET", "/unpublished")) as Unsaved;
      const drafts = args.all ? list.drafts : list.drafts.filter((d) => d.via === ctx.appName);
      const renames = list.renames;
      if (drafts.length === 0 && renames.length === 0) return "There is nothing unsaved to save.";
      const plan = (await ctx.call(p, "POST", "/publish/plan", {
        body: {
          draftIds: drafts.map((d) => d.id),
          renameIds: renames.map((r) => r.id),
          decisionIds: [],
        },
      })) as {
        planId: string;
        merges: { path: string }[];
        conflicts: { path: string }[];
      };
      if (plan.merges.length > 0 || plan.conflicts.length > 0) {
        const paths = [...plan.merges, ...plan.conflicts].map((c) => c.path);
        throw new ToolError(
          `Someone saved a newer version of ${paths.join(", ")} meanwhile, so these need the person to compare and save in Frontier (Unsaved changes). Nothing was saved.`,
        );
      }
      const r = (await ctx.call(p, "POST", "/publish/confirm", {
        body: { planId: plan.planId, confirmedMergeIds: [], message: args.message },
      })) as { commit: string; conflicts?: { path: string }[] };
      const left = r.conflicts?.length ?? 0;
      return `Saved a version of "${p.name}" with ${drafts.length + renames.length} change(s).${left ? ` ${left} were left out because someone saved them meanwhile.` : ""}`;
    },
  },
];
