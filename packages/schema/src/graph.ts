/**
 * The graph of the library, `GET /api/graph`: every entry as a node and every link between two
 * entries as an edge, with the top-level folders and their colours. It is compact, since the
 * browser derives the rest (a node's folder, its neighbours) from the paths and the edges.
 *
 * It is also the compact index a device keeps for reading offline (stage 15b): with each node's id
 * and version mark and the paths of the other files, links resolve and names are found there.
 */
import { z } from "zod";
import { FOLDER_COLOR_NAMES, type FolderColor } from "./folders.js";

const Color = z.enum(FOLDER_COLOR_NAMES as [FolderColor, ...FolderColor[]]);

export const GraphNode = z.object({
  /** The published path; the entry opens at /e/<path>. */
  path: z.string().min(1),
  /** The file name without ".md". */
  title: z.string(),
  /** The field `type`, else the folder's type, as the entry page decides. */
  type: z.string().nullable(),
  /** Only when there are some; the find field searches them. */
  aliases: z.array(z.string()).optional(),
  /** An edit or create draft. */
  unpublished: z.literal(true).optional(),
  /** The entry's `id` field, when it has one, so a map feature's linked entry can be named. */
  id: z.string().optional(),
  /** Words of body text; fewer than `STUB_WORDS` makes the entry a stub. */
  words: z.number().int().min(0).optional(),
  /**
   * A version mark: the first 12 characters of the library file's blob, then "." and the draft's
   * revision when there is a draft ("3f9a0c21be77.4"). The device compares it with what it holds.
   * The server always sends it (stage 15b); optional so a graph made by hand needs none.
   */
  v: z.string().optional(),
  /**
   * The values of its type's properties a graph can colour by (stage 37): a choice, a checkbox, or
   * a link to an entry, sent as the linked entry's path (or the link's text when it leads nowhere).
   * The entry's own value, else the type's. Only when there are some.
   */
  props: z.record(z.union([z.string(), z.boolean()])).optional(),
});
export type GraphNode = z.infer<typeof GraphNode>;

/**
 * A version mark: the first 12 characters of the library file's blob ("" for none), then "." and
 * the draft's revision when there is a draft. Entries, maps and chronicles all carry one.
 */
export function versionMark(blob: string | undefined, revision: number | undefined): string {
  return `${(blob ?? "").slice(0, 12)}${revision === undefined || revision === 0 ? "" : `.${revision}`}`;
}

const Index = z.number().int().min(0);

/** The kinds of property a graph can colour by: a few values each, shared by many entries. */
export const COLOURABLE_KINDS = ["choice", "checkbox", "link"] as const;
export type ColourableKind = (typeof COLOURABLE_KINDS)[number];

export const GraphType = z.object({
  name: z.string().min(1),
  color: Color.nullable(),
  /** The type chose no colour: it has a free one, or none. */
  auto: z.literal(true).optional(),
});
export type GraphType = z.infer<typeof GraphType>;

export const GraphProp = z.object({
  /** The key as the first type that has it writes it; the nodes' `props` use it. */
  key: z.string().min(1),
  kind: z.enum(COLOURABLE_KINDS),
  /** The types that have it, in the types file's order. */
  types: z.array(z.string()),
  /** For a choice: what can be chosen, each type's in turn. */
  options: z.array(z.string()).optional(),
});
export type GraphProp = z.infer<typeof GraphProp>;

/** A type line with its own colour chosen, or none (automatic). */
export function withTypeColour<T extends { color?: FolderColor | undefined }>(
  type: T,
  color: FolderColor | undefined,
): T {
  const next = { ...type };
  delete next.color;
  return color ? { ...next, color } : next;
}

/**
 * Each type with its colour: its own, else in list order the first of the colours no type has
 * chosen; past those, null, the neutral colour.
 */
export function typeColours(
  types: readonly { name: string; color?: FolderColor | undefined }[],
): GraphType[] {
  const used = new Set(types.map((t) => t.color).filter((c) => c !== undefined));
  const free: FolderColor[] = FOLDER_COLOR_NAMES.filter((c) => !used.has(c));
  return types.map((t) =>
    t.color
      ? { name: t.name, color: t.color }
      : { name: t.name, color: free.shift() ?? null, auto: true as const },
  );
}

export const GraphResponse = z
  .object({
    nodes: z.array(GraphNode),
    /** Indexes into `nodes`; one per linking pair and direction. */
    edges: z.array(z.tuple([Index, Index])),
    /** The top-level folders holding a node, in the tree's order; null is the neutral colour. */
    folders: z.array(z.object({ path: z.string().min(1), color: Color.nullable() })),
    /** Deeper folders with a colour of their own. */
    nested: z.array(z.object({ path: z.string().min(1), color: Color })),
    /**
     * Every library file that is not a note (images and other files) outside the excluded folders,
     * and unpublished uploads: with the nodes, enough to resolve links and embeds on the device.
     * The server always sends it (stage 15b).
     */
    files: z.array(z.string()).optional(),
    /** The types file's types with their colours (stage 37); the server always sends them. */
    types: z.array(GraphType).optional(),
    /** The properties a graph can colour by (stage 37); the server always sends them. */
    props: z.array(GraphProp).optional(),
  })
  .superRefine((graph, ctx) => {
    const n = graph.nodes.length;
    for (const [from, to] of graph.edges) {
      if (from >= n || to >= n) {
        ctx.addIssue({ code: "custom", message: `The edge ${from} → ${to} has no node.` });
        return;
      }
    }
  });
export type GraphResponse = z.infer<typeof GraphResponse>;
