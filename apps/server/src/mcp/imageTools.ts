/**
 * Media tools (stage 73): the Media library through the connector, its pictures, films, sounds and
 * interactive pages, their tags and the playlists. An app can list them, tag them, make and change
 * playlists, and look at a picture; an interactive page is never run, only listed.
 *
 * Image tools: the library's pictures through the connector. An app can list them,
 * look at one, and add one from a web address or from image data, placed in an entry when asked.
 * An added image is the person's unsaved upload, marked with the app's name, like any change.
 */
import sharp from "sharp";
import { z } from "zod/v4";
import {
  pickProject,
  ToolError,
  ToolPicture,
  type Tool,
  type ToolContext,
  type ToolProject,
} from "./tools.js";
import { addUnder, asEntryPath, readEntry, saveText, writable } from "./writeTools.js";

const projectArg = z
  .string()
  .optional()
  .describe("The project (world): its name or address. Leave out when there is only one.");

const TYPES: Record<string, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  tiff: "image/tiff",
};

/** A file name for uploaded bytes: the one asked for, with the extension its format has. */
function fileName(asked: string | undefined, format: string): string {
  const ext = format === "jpeg" ? "jpg" : format;
  const stem = (asked ?? "")
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${stem || "Image"}.${ext}`;
}

interface MediaListed {
  path: string;
  kind: "image" | "video" | "audio" | "model" | "web";
  name: string;
  bytes: number | null;
  icon: boolean;
  usedBy: { path: string; title: string }[];
  unpublished?: boolean;
}

interface LibraryNow<F> {
  file: F;
  revision: number;
  blob?: string;
}
type TagsFile = { version: 1; files: { path: string; tags: string[] }[] };
type PlaylistsFile = {
  version: 1;
  playlists: { id: string; name: string; items: string[] }[];
};

async function readLibrary<F>(ctx: ToolContext, p: ToolProject, name: string, empty: F) {
  const now = (await ctx.call(p, "GET", `/library-files/${name}`)) as LibraryNow<F>;
  return { ...now, file: now.file ?? empty };
}

async function saveLibrary<F>(ctx: ToolContext, p: ToolProject, name: string, now: LibraryNow<F>) {
  await ctx.call(p, "PUT", `/library-files/${name}`, {
    body: {
      file: now.file,
      revision: now.revision,
      ...(now.blob !== undefined ? { baseBlob: now.blob } : {}),
    },
  });
}

const cleanTag = (t: string) =>
  t.trim().toLowerCase().replace(/^#+/, "").replace(/\s+/g, " ").slice(0, 40);

/** The media item a path or a name means, or an error that lists a few that are there. */
async function findMedia(ctx: ToolContext, p: ToolProject, asked: string): Promise<MediaListed> {
  const r = (await ctx.call(p, "GET", "/media/list")) as { items: MediaListed[] };
  const want = asked.trim().toLowerCase();
  const hit =
    r.items.find((i) => i.path.toLowerCase() === want) ??
    r.items.find((i) => i.path.split("/").pop()!.toLowerCase() === want) ??
    r.items.find((i) => i.name.toLowerCase() === want);
  if (!hit)
    throw new ToolError(`Nothing in the Media library is called "${asked}". Use list_media.`);
  return hit;
}

const listMediaTool = (name: string, title: string, legacy: boolean): Tool => ({
  name,
  title,
  description: legacy
    ? "The library's images: each path, the entries that show or link it, and whether it is an unsaved upload. Icons for map markers are left out unless asked. list_media lists films, sounds, 3D models and interactive pages too."
    : "The Media library: its pictures, films (video), sounds (audio), 3D models (model) and interactive pages (web), each with its path, kind, tags, the playlists it is in and the entries that show it. Filter by kind, tag, playlist or folder. Icons for map markers are left out unless asked.",
  input: z.object({
    project: projectArg,
    kind: z
      .enum(["image", "video", "audio", "model", "web"])
      .optional()
      .describe(
        "Only this kind: image, video, audio, model (a 3D model) or web (an interactive page).",
      ),
    tag: z.string().max(40).optional().describe("Only files with this tag."),
    playlist: z.string().max(120).optional().describe("Only this playlist's files, in its order."),
    folder: z.string().max(400).optional().describe("Only files under this folder."),
    icons: z.boolean().optional().describe("Include the map marker icons."),
  }),
  readOnly: true,
  run: async (args, ctx) => {
    const p = pickProject(ctx, args.project);
    const [r, tags, lists] = await Promise.all([
      ctx.call(p, "GET", "/media/list") as Promise<{ items: MediaListed[] }>,
      readLibrary<TagsFile>(ctx, p, "media-tags", { version: 1, files: [] }),
      readLibrary<PlaylistsFile>(ctx, p, "playlists", { version: 1, playlists: [] }),
    ]);
    const tagsOf = new Map(tags.file.files.map((f) => [f.path, f.tags]));
    const folder = typeof args.folder === "string" ? args.folder.replace(/\/$/, "") : "";
    const kind = legacy ? "image" : (args.kind as string | undefined);
    const tag = typeof args.tag === "string" ? cleanTag(args.tag) : "";
    let items = r.items
      .filter((i) => args.icons || !i.icon)
      .filter((i) => !kind || i.kind === kind)
      .filter((i) => !folder || i.path.startsWith(`${folder}/`))
      .filter((i) => !tag || (tagsOf.get(i.path) ?? []).includes(tag));
    if (typeof args.playlist === "string") {
      const want = args.playlist.trim().toLowerCase();
      const list = lists.file.playlists.find(
        (l) => l.id === args.playlist || l.name.toLowerCase() === want,
      );
      if (!list) {
        throw new ToolError(
          `No playlist "${args.playlist}". Playlists: ${lists.file.playlists.map((l) => l.name).join(", ") || "none yet"}.`,
        );
      }
      const byPath = new Map(items.map((i) => [i.path, i]));
      items = list.items.map((path) => byPath.get(path)).filter((i): i is MediaListed => !!i);
    }
    return items.slice(0, 500).map((i) => {
      const inLists = lists.file.playlists
        .filter((l) => l.items.includes(i.path))
        .map((l) => l.name);
      const t = tagsOf.get(i.path) ?? [];
      return {
        path: i.path,
        ...(legacy ? {} : { kind: i.kind, name: i.name }),
        usedBy: i.usedBy.map((u) => u.path),
        ...(legacy ? {} : t.length ? { tags: t } : {}),
        ...(legacy ? {} : inLists.length ? { playlists: inLists } : {}),
        ...(i.unpublished ? { unsaved: true } : {}),
      };
    });
  },
});

const MEDIA_TOOLS: Tool[] = [
  listMediaTool("list_media", "List media", false),
  {
    name: "tag_media",
    title: "Tag media",
    description:
      'Gives tags to a file of the Media library, or takes them off: by its path or name. Tags are short words in lower case ("harbour", "session 12"). An unsaved change until a version is saved.',
    input: z.object({
      project: projectArg,
      file: z.string().min(1).max(400).describe("The file: its path or its name."),
      add: z.array(z.string().max(40)).max(20).optional().describe("Tags to give it."),
      remove: z.array(z.string().max(40)).max(20).optional().describe("Tags to take off."),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const item = await findMedia(ctx, p, String(args.file));
      const now = await readLibrary<TagsFile>(ctx, p, "media-tags", { version: 1, files: [] });
      const had = now.file.files.find((f) => f.path === item.path)?.tags ?? [];
      const off = new Set(((args.remove as string[] | undefined) ?? []).map(cleanTag));
      const next = [
        ...new Set([...had, ...((args.add as string[] | undefined) ?? []).map(cleanTag)]),
      ].filter((t) => t && !off.has(t));
      const rest = now.file.files.filter((f) => f.path !== item.path);
      now.file = {
        ...now.file,
        files: next.length
          ? [...rest, { path: item.path, tags: next }].sort((a, b) => a.path.localeCompare(b.path))
          : rest,
      };
      await saveLibrary(ctx, p, "media-tags", now);
      return `"${item.name}" now has ${next.length ? next.map((t) => `#${t}`).join(" ") : "no tags"}. An unsaved change in "${p.name}" until a version is saved.`;
    },
  },
  {
    name: "edit_playlist",
    title: "Make or change a playlist",
    description:
      "Makes a playlist of the Media library or changes one (by its name): rename it, add files (at the end, or at a position), take files out, set its whole order, or delete it. Files by path or name. An unsaved change until a version is saved.",
    input: z.object({
      project: projectArg,
      playlist: z.string().min(1).max(120).describe("The playlist's name; a new name makes one."),
      rename: z.string().min(1).max(120).optional(),
      add: z.array(z.string().max(400)).max(200).optional().describe("Files to add."),
      at: z.number().int().min(1).optional().describe("Where to add them (1 = first)."),
      remove: z.array(z.string().max(400)).max(200).optional().describe("Files to take out."),
      order: z
        .array(z.string().max(400))
        .max(2000)
        .optional()
        .describe("Every file of the playlist in the new order."),
      delete: z.boolean().optional().describe("Delete the playlist (not its files)."),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readLibrary<PlaylistsFile>(ctx, p, "playlists", {
        version: 1,
        playlists: [],
      });
      const asked = String(args.playlist).trim();
      let list = now.file.playlists.find(
        (l) => l.id === asked || l.name.toLowerCase() === asked.toLowerCase(),
      );
      if (args.delete) {
        if (!list) throw new ToolError(`No playlist "${asked}".`);
        now.file = { ...now.file, playlists: now.file.playlists.filter((l) => l !== list) };
        await saveLibrary(ctx, p, "playlists", now);
        return `Deleted the playlist "${list.name}". Its files stay in the library.`;
      }
      const made = !list;
      list ??= { id: Math.random().toString(36).slice(2, 14), name: asked, items: [] };
      let items = [...list.items];
      const paths = async (names: unknown) =>
        Promise.all(
          ((names as string[] | undefined) ?? []).map(
            async (n) => (await findMedia(ctx, p, n)).path,
          ),
        );
      if (args.order) items = await paths(args.order);
      const out = new Set(await paths(args.remove));
      items = items.filter((i) => !out.has(i));
      const add = await paths(args.add);
      const at = typeof args.at === "number" ? Math.min(args.at - 1, items.length) : items.length;
      items.splice(at, 0, ...add);
      const next = {
        ...list,
        name: (args.rename as string | undefined)?.trim() || list.name,
        items,
      };
      now.file = {
        ...now.file,
        playlists: made
          ? [...now.file.playlists, next]
          : now.file.playlists.map((l) => (l.id === next.id ? next : l)),
      };
      await saveLibrary(ctx, p, "playlists", now);
      return `${made ? "Made" : "Changed"} the playlist "${next.name}": ${items.length} file${items.length === 1 ? "" : "s"}. An unsaved change in "${p.name}" until a version is saved.`;
    },
  },
];

export const IMAGE_TOOLS: Tool[] = [
  ...MEDIA_TOOLS,
  // Kept for apps and chats that know it: the images only, as before stage 73.
  listMediaTool("list_images", "List images", true),
  {
    name: "look_at_image",
    title: "Look at an image",
    description: "Shows one of the library's images, by its path from list_images or an entry.",
    input: z.object({
      project: projectArg,
      path: z.string().min(1).max(400),
      width: z.number().int().min(128).max(1600).optional().describe("Largest side (1024)."),
    }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      const path = String(args.path);
      const bytes = await ctx.bytes(p, "/images", { path });
      const side = (args.width as number | undefined) ?? 1024;
      const image = sharp(bytes, { animated: false });
      const meta = await image.metadata();
      const png = await image
        .resize(side, side, { fit: "inside", withoutEnlargement: true })
        .png()
        .toBuffer();
      return new ToolPicture(png, { path, width: meta.width, height: meta.height });
    },
  },
  {
    name: "add_image",
    title: "Add an image",
    description:
      "Adds an image to the Media library, from a web address (url) or from base64 image data (data), and puts it in an entry when one is named (an embed ![[name]] added under a heading, or at the end). To move or take an image out of an entry later, change its ![[…]] line with edit_entry.",
    input: z.object({
      project: projectArg,
      url: z.string().max(2000).optional().describe("A public http(s) address of the image."),
      data: z
        .string()
        .max(36_000_000)
        .optional()
        .describe("The image itself, base64 (a data: URL works too), when there is no address."),
      name: z
        .string()
        .max(120)
        .optional()
        .describe('A file name for it, such as "Merrow harbour".'),
      entry: z.string().max(400).optional().describe("The entry to show it in, by path."),
      under: z.string().max(200).optional().describe("The heading to put it under in the entry."),
      caption: z.string().max(300).optional().describe("A line under the image in the entry."),
      width: z
        .number()
        .int()
        .min(50)
        .max(2000)
        .optional()
        .describe("Its width in the entry, in pixels (the image's own if left out)."),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const hasUrl = typeof args.url === "string" && args.url.trim() !== "";
      const hasData = typeof args.data === "string" && args.data.trim() !== "";
      if (hasUrl === hasData) throw new ToolError("Give either url or data.");
      // Checked before the upload, so a wrong entry leaves no stray image behind.
      const entryPath = args.entry ? asEntryPath(String(args.entry)) : null;
      const entry = entryPath ? await readEntry(ctx, p, entryPath) : null;
      if (entry?.draft?.kind === "delete")
        throw new ToolError("That entry is about to be deleted.");
      let saved: { path: string; embed: string };
      if (hasUrl) {
        saved = (await ctx.call(p, "POST", "/images/from-url", {
          body: { url: String(args.url).trim() },
        })) as { path: string; embed: string };
      } else {
        const base64 = String(args.data)
          .replace(/^data:[^;,]+;base64,/, "")
          .replace(/\s+/g, "");
        const bytes = Buffer.from(base64, "base64");
        let format: string | undefined;
        try {
          format = (await sharp(bytes).metadata()).format;
        } catch {
          format = undefined;
        }
        if (!format || !TYPES[format]) {
          throw new ToolError(
            "That data is not an image Frontier can read (PNG, JPEG, WebP, GIF).",
          );
        }
        saved = (await ctx.upload(p, "/images", {
          name: fileName(args.name as string | undefined, format),
          type: TYPES[format]!,
          bytes,
        })) as { path: string; embed: string };
      }
      const name = saved.path.split("/").pop()!;
      const embed = args.width ? `![[${name}|${Number(args.width)}]]` : `![[${name}]]`;
      if (!entry) {
        return `Added "${saved.path}" to the Media library. Show it in an entry with ${embed}. It is an unsaved change in "${p.name}" until a version is saved.`;
      }
      const piece = args.caption ? `${embed}\n*${String(args.caption).trim()}*` : embed;
      const text = addUnder(entry.text, piece, args.under as string | undefined);
      await saveText(ctx, p, entry, text);
      return `Added "${saved.path}" and showed it in "${entry.path}". Both are unsaved changes in "${p.name}" until a version is saved.`;
    },
  },
];
