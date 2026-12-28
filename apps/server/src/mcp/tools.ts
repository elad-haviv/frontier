/**
 * The tools Frontier's MCP connector offers (stage 62). Each tool reads (or, later, changes) one
 * project through the project's own API routes, called inside the server as the connected person
 * (`call`), so every rule those routes keep (roles, the saved view of a reader, whose unsaved
 * changes are whose) holds for an AI app exactly as for the person in the browser.
 */
import type { FastifyInstance } from "fastify";
import type { MapFeature, MapFile, ProjectRole, AiAccess } from "@frontier/schema";
import { z } from "zod/v4";
import { GUIDE } from "./guide.js";

/** A project this connection may reach now: granted, and the person still a member. */
export interface ToolProject {
  id: string;
  slug: string;
  name: string;
  access: AiAccess;
  role: ProjectRole;
}

export interface ToolContext {
  projects: ToolProject[];
  /** Calls a project route as the connected person. */
  call: (
    project: ToolProject,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    options?: { query?: Record<string, string>; body?: unknown },
  ) => Promise<unknown>;
  /** Reads a project route's bytes, such as an image, as the connected person. */
  bytes: (project: ToolProject, path: string, query?: Record<string, string>) => Promise<Buffer>;
  /** Sends a file to a project route as a form upload, as the browser does. */
  upload: (
    project: ToolProject,
    path: string,
    file: { name: string; type: string; bytes: Buffer },
  ) => Promise<unknown>;
  /** The connected app's name, which marks its unsaved changes ("Claude"). */
  appName: string;
}

/** A tool's answer that is a picture, with words beside it. */
export class ToolPicture {
  constructor(
    readonly png: Buffer,
    readonly note: unknown,
  ) {}
}

/** A problem to tell the AI in words, as the tool's answer. */
export class ToolError extends Error {}

export interface Tool {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject;
  /** Only reads: apps may run it without asking. */
  readOnly: boolean;
  /** Throws something away (a draft, an entry, a span): apps should ask first. */
  destructive?: boolean;
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>;
}

const projectArg = z
  .string()
  .optional()
  .describe("The project (world): its name or address. Leave out when there is only one.");

/** The project a tool is for: the one named, or the only one. */
export function pickProject(ctx: ToolContext, asked: unknown): ToolProject {
  const list = ctx.projects;
  if (list.length === 0) {
    throw new ToolError(
      "This connection has no projects. The person can choose some in Frontier, Settings › AI apps.",
    );
  }
  if (typeof asked !== "string" || asked.trim() === "") {
    if (list.length === 1) return list[0]!;
    throw new ToolError(
      `Say which project: ${list.map((p) => `"${p.name}" (${p.slug})`).join(", ")}.`,
    );
  }
  const want = asked.trim().toLowerCase();
  const found = list.find((p) => p.slug === want || p.id === want || p.name.toLowerCase() === want);
  if (!found) {
    throw new ToolError(
      `No project "${asked}" here. Projects: ${list.map((p) => `"${p.name}" (${p.slug})`).join(", ")}.`,
    );
  }
  return found;
}

// ---- shaping answers -------------------------------------------------------------------------

type Pair = [number, number];

const round = (n: number) => Math.round(n * 1000) / 1000;
const roundPair = (p: Pair): Pair => [round(p[0]), round(p[1])];

/** The box around points: [minX, minY, maxX, maxY]. */
function boundsOf(points: Pair[]): [number, number, number, number] {
  let [a, b, c, d] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    a = Math.min(a, x);
    b = Math.min(b, y);
    c = Math.max(c, x);
    d = Math.max(d, y);
  }
  return [round(a), round(b), round(c), round(d)];
}

/** What a feature is, without its points: the summary a map gives. */
export function featureSummary(
  f: MapFeature,
  entries: Record<string, { path: string; title: string }>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { id: f.id, kind: f.kind, layer: f.layer };
  const entry = f.entry ? entries[f.entry] : undefined;
  const name = f.label ?? entry?.title ?? null;
  if (name) out.name = name;
  if (entry) out.entry = entry.path;
  if (f.child) out.childMap = f.child;
  if (f.group) out.group = f.group;
  if (f.span) out.span = f.span;
  if (f.kind === "marker" || f.kind === "label") out.at = roundPair(f.at as Pair);
  if (f.kind === "marker" && f.icon) out.icon = `${f.icon.set}/${f.icon.name}`;
  if (f.kind === "path" || f.kind === "zone") {
    out.points = f.points.length;
    out.bounds = boundsOf(f.points as Pair[]);
    if (f.style) out.style = f.style;
  }
  if (f.kind === "zone" && f.biome) out.biome = f.biome;
  if (f.kind === "route") out.stops = f.stops;
  if (f.shapes?.length) out.laterShapes = f.shapes.length;
  return out;
}

/** A map without its heavy parts: its layers, and each feature in a line. */
export function mapSummary(loaded: {
  map: MapFile;
  state?: string;
  entries?: Record<string, { path: string; title: string }>;
}): Record<string, unknown> {
  const { map } = loaded;
  const entries = loaded.entries ?? {};
  return {
    id: map.id,
    title: map.title,
    tags: map.tags ?? [],
    space: map.space,
    coordinates:
      map.space.kind === "sphere"
        ? "[longitude, latitude] in degrees"
        : map.space.kind === "flat"
          ? `[x, y] in pixels of a ${map.space.width} × ${map.space.height} frame, y downwards`
          : map.space.kind === "stars"
            ? "[x, y] with z for height, in the map's unit"
            : "orbits; bodies are markers",
    under: map.under ?? null,
    state: loaded.state ?? "published",
    images: map.images.map((i) => ({ id: i.id, path: i.path, visible: i.visible })),
    layers: map.layers.map((l) => ({
      id: l.id,
      name: l.name,
      ...(l.parent ? { parent: l.parent } : {}),
      visible: l.visible,
    })),
    groups: (map.groups ?? []).map((g) => ({ id: g.id, name: g.label ?? null, layer: g.layer })),
    features: map.features.map((f) => featureSummary(f, entries)),
  };
}

/** Drops what only the browser needs from an entry. */
function entryAnswer(e: Record<string, unknown>): Record<string, unknown> {
  const out = { ...e };
  for (const key of ["blob", "lineEnding", "draft", "othersUnsaved", "rename"]) delete out[key];
  return {
    ...out,
    ...(e.draft ? { unsaved: true } : {}),
    ...(e.rename ? { renameWaiting: e.rename } : {}),
  };
}

// ---- the tools -------------------------------------------------------------------------------

interface TreeView {
  id: string;
  name: string;
  look: string;
  ties?: { kind: string; a: string; b: string; with?: string; how?: string; when?: string }[];
}

export const TOOLS: Tool[] = [
  {
    name: "frontier_guide",
    title: "Frontier guide",
    description:
      "How a Frontier world is put together (entries, fields, links, relations, Trees, maps, chronicles, unsaved changes and versions) and how to work in it well. Read it once before working.",
    input: z.object({}),
    readOnly: true,
    run: async () => GUIDE,
  },
  {
    name: "list_projects",
    title: "List projects",
    description:
      "The projects (worlds) this connection may reach, with whether it may only read or also write in each.",
    input: z.object({}),
    readOnly: true,
    run: async (_args, ctx) =>
      ctx.projects.map((p) => ({
        name: p.name,
        project: p.slug,
        access: p.access === "write" ? "read and write" : "read only",
        yourRole: p.role,
      })),
  },
  {
    name: "search",
    title: "Search entries",
    description:
      "Full-text search over a project's saved entries. Returns paths and titles, best first. Use get_entry to read one.",
    input: z.object({
      project: projectArg,
      query: z.string().min(1).max(200).describe("Words to look for."),
      limit: z.number().int().min(1).max(50).optional().describe("At most this many (20)."),
    }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      const res = (await ctx.call(p, "GET", "/search", {
        query: { q: String(args.query) },
      })) as { results: Record<string, unknown>[] };
      return res.results.slice(0, (args.limit as number | undefined) ?? 20);
    },
  },
  {
    name: "list_entries",
    title: "List entries",
    description:
      "The entries of a project by folder, or every entry of one type. Without a folder or type it lists folders and the entries at the top; pass a folder to go in.",
    input: z.object({
      project: projectArg,
      folder: z.string().max(300).optional().describe('A folder path, such as "Places".'),
      type: z.string().max(60).optional().describe('A type name, such as "Person".'),
    }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      if (typeof args.type === "string" && args.type) {
        return ctx.call(p, "GET", `/types/${encodeURIComponent(args.type)}/entries`);
      }
      type Folder = {
        path: string;
        folders: Folder[];
        notes: { path: string; title: string; state?: string; words?: number }[];
        type?: string;
      };
      const tree = (await ctx.call(p, "GET", "/tree")) as {
        folders: Folder[];
        notes: Folder["notes"];
      };
      const want = typeof args.folder === "string" ? args.folder.replace(/^\/+|\/+$/g, "") : "";
      let here: { folders: Folder[]; notes: Folder["notes"] } = tree;
      if (want) {
        const find = (list: Folder[]): Folder | undefined => {
          for (const f of list) {
            if (f.path === want) return f;
            if (want.startsWith(`${f.path}/`)) return find(f.folders);
          }
          return undefined;
        };
        const found = find(tree.folders);
        if (!found) throw new ToolError(`There is no folder "${want}".`);
        here = found;
      }
      const count = (f: Folder): number =>
        f.notes.length + f.folders.reduce((n, c) => n + count(c), 0);
      return {
        folder: want || "(top)",
        folders: here.folders.map((f) => ({
          path: f.path,
          entries: count(f),
          ...(f.type ? { type: f.type } : {}),
        })),
        entries: here.notes.map((n) => ({
          path: n.path,
          title: n.title,
          ...(n.words !== undefined ? { words: n.words } : {}),
          ...(n.state && n.state !== "published" ? { state: n.state } : {}),
        })),
      };
    },
  },
  {
    name: "get_entry",
    title: "Read an entry",
    description:
      "One entry: its text (frontmatter and body), fields, links out, backlinks, headings, the maps and chronicles it is on, its last saved version, and how many private notes the person has on it (privateNotes, when there are any: get_notes reads them). Pass the path (from search or list_entries).",
    input: z.object({
      project: projectArg,
      path: z.string().min(1).max(400).describe('The entry\'s path, such as "Places/Merrow.md".'),
    }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      let path = String(args.path);
      if (!/\.md$/i.test(path)) path = `${path}.md`;
      const entry = entryAnswer(
        (await ctx.call(p, "GET", "/entries", { query: { path } })) as Record<string, unknown>,
      );
      if (p.access !== "write" || p.role === "reader") return entry;
      const { notes } = (await ctx.call(p, "GET", "/notes", {
        query: { path: String(entry.path) },
      })) as { notes: unknown[] };
      return notes.length > 0 ? { ...entry, privateNotes: notes.length } : entry;
    },
  },
  {
    name: "get_types",
    title: "Types and fields",
    description:
      "The project's types and their properties (the schema), and how many entries use each. Follow it when writing fields.",
    input: z.object({ project: projectArg }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      const s = (await ctx.call(p, "GET", "/schema")) as Record<string, unknown>;
      return { types: s.types, schema: s.file ?? s.text, counts: s.counts, problem: s.problem };
    },
  },
  {
    name: "get_relations",
    title: "Ties in Trees",
    description:
      "How entries are tied (parent, partner, ruler, ally…) as the project's Trees keep them, tree by tree. Ties live in Trees, never in entries. Pass an entry path to get only the ties that involve it, or a Tree id for one Tree.",
    input: z.object({
      project: projectArg,
      entry: z.string().max(400).optional().describe("An entry path, to narrow to its ties."),
      tree: z.string().max(20).optional().describe("A Tree's id, to read only that Tree."),
    }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      const [r, f] = (await Promise.all([
        ctx.call(p, "GET", "/relations"),
        ctx.call(p, "GET", "/library-files/trees"),
      ])) as [
        { kinds: unknown[]; people: { key: string; title: string; path: string | null }[] },
        { file?: { trees: TreeView[] } },
      ];
      const name = new Map(r.people.map((x) => [x.key, x.path ?? x.title]));
      const show = (k: string) => name.get(k) ?? (k.startsWith("?") ? k.slice(1) : k);
      const want =
        typeof args.entry === "string" && args.entry
          ? /\.md$/i.test(args.entry)
            ? args.entry
            : `${args.entry}.md`
          : null;
      const trees = (f.file?.trees ?? []).filter((t) => !args.tree || t.id === args.tree);
      return {
        kinds: r.kinds,
        trees: trees
          .map((t) => ({
            tree: t.id,
            name: t.name,
            look: t.look,
            ties: (t.ties ?? [])
              .filter((x) => !want || x.a === want || x.b === want || x.with === want)
              .map((x) => ({
                kind: x.kind,
                a: show(x.a),
                b: show(x.b),
                ...(x.with ? { with: show(x.with) } : {}),
                ...(x.how ? { how: x.how } : {}),
                ...(x.when ? { when: x.when } : {}),
              })),
          }))
          .filter((t) => !want || t.ties.length > 0),
      };
    },
  },
  {
    name: "list_trees",
    title: "Trees",
    description:
      "The project's Trees: each a canvas of ties between entries, kept in the Tree (entries never hold them). Each with its id, name, look (family, descent, hierarchy, board), start entry and ties. For a kind with a reverse (parent/child), `a` is above `b`.",
    input: z.object({ project: projectArg }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      const f = (await ctx.call(p, "GET", "/library-files/trees")) as { file?: unknown };
      return f.file ?? { trees: [] };
    },
  },
  {
    name: "list_maps",
    title: "List maps",
    description:
      "The project's maps: id, title, tags, kind of space, the map it lies under, and how many features.",
    input: z.object({ project: projectArg }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      const r = (await ctx.call(p, "GET", "/maps")) as {
        maps: {
          id: string;
          title: string;
          tags: string[];
          space: { kind: string };
          under: string | null;
          features: number;
          state: string;
        }[];
      };
      return r.maps.map((m) => ({
        id: m.id,
        title: m.title,
        tags: m.tags,
        space: m.space.kind,
        under: m.under,
        features: m.features,
        ...(m.state !== "published" ? { state: m.state } : {}),
      }));
    },
  },
  {
    name: "get_map",
    title: "Read a map",
    description:
      "A map's space, coordinates, layers and features (each marker and label with its place, each path and zone with its bounds and point count, and the entry it stands for). Pass feature to get one feature whole, with every point.",
    input: z.object({
      project: projectArg,
      map: z.string().min(1).max(20).describe("The map's id, from list_maps."),
      feature: z.string().max(40).optional().describe("A feature id, to read it whole."),
    }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      const loaded = (await ctx.call(
        p,
        "GET",
        `/maps/${encodeURIComponent(String(args.map))}`,
      )) as {
        map: MapFile;
        state?: string;
        entries: Record<string, { path: string; title: string }>;
      };
      if (typeof args.feature === "string" && args.feature) {
        const f = loaded.map.features.find((x) => x.id === args.feature);
        if (!f) throw new ToolError(`The map has no feature "${args.feature}".`);
        const entry = f.entry ? loaded.entries[f.entry] : undefined;
        return { ...f, ...(entry ? { entryPath: entry.path } : {}) };
      }
      return mapSummary(loaded);
    },
  },
  {
    name: "list_chronicles",
    title: "List chronicles",
    description:
      "The project's chronicles (timelines): id, title, whether it is the main one, how many spans.",
    input: z.object({ project: projectArg }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      const r = (await ctx.call(p, "GET", "/chronicles")) as {
        chronicles: { id: string; title: string; main: boolean; spans: number; state: string }[];
      };
      return r.chronicles.map(({ id, title, main, spans, state }) => ({
        id,
        title,
        main,
        spans,
        ...(state !== "published" ? { state } : {}),
      }));
    },
  },
  {
    name: "get_chronicle",
    title: "Read a chronicle",
    description:
      "A chronicle: its clock, lanes, and every span (period or event) with its start, end, length, ties, note and entry. Years count from the span named as origin.",
    input: z.object({
      project: projectArg,
      chronicle: z.string().min(1).max(20).describe("The chronicle's id, from list_chronicles."),
    }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      const r = (await ctx.call(
        p,
        "GET",
        `/chronicles/${encodeURIComponent(String(args.chronicle))}`,
      )) as {
        chronicle: Record<string, unknown> & { spans: { entry: string | null }[] };
        state?: string;
        entries: Record<string, { path: string }>;
      };
      return {
        ...r.chronicle,
        spans: r.chronicle.spans.map((s) => ({
          ...s,
          ...(s.entry && r.entries[s.entry] ? { entryPath: r.entries[s.entry]!.path } : {}),
        })),
        state: r.state ?? "published",
      };
    },
  },
  {
    name: "list_unsaved_changes",
    title: "Unsaved changes",
    description:
      "The connected person's unsaved changes in a project: entries, maps, chronicles and other files changed since the last saved version.",
    input: z.object({ project: projectArg }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      if (p.access === "read" || p.role === "reader") {
        return "This connection reads the saved library only, so it sees no unsaved changes.";
      }
      return ctx.call(p, "GET", "/unpublished");
    },
  },
  {
    name: "get_history",
    title: "History",
    description:
      "The saved versions of one entry (or of the whole project), newest first: when, by whom and the line describing each.",
    input: z.object({
      project: projectArg,
      path: z
        .string()
        .max(400)
        .optional()
        .describe("An entry path; leave out for the whole project."),
    }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      const query: Record<string, string> = {};
      if (typeof args.path === "string" && args.path) query.path = args.path;
      const r = (await ctx.call(p, "GET", "/history", { query })) as { versions: unknown[] };
      return r.versions.slice(0, 50);
    },
  },
];

/** The tools for `tools/list`, with their input schemas. */
export function toolList(tools: Tool[] = TOOLS) {
  return tools.map((t) => {
    const schema = z.toJSONSchema(t.input) as Record<string, unknown>;
    delete schema.$schema;
    return {
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: schema,
      annotations: {
        title: t.title,
        readOnlyHint: t.readOnly,
        destructiveHint: t.destructive ?? false,
        openWorldHint: false,
      },
    };
  });
}

export type { FastifyInstance };
