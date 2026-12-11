/**
 * Image tools: the library's images (its Gallery) through the connector. An app can list them,
 * look at one, and add one from a web address or from image data, placed in an entry when asked.
 * An added image is the person's unsaved upload, marked with the app's name, like any change.
 */
import sharp from "sharp";
import { z } from "zod/v4";
import { pickProject, ToolError, ToolPicture, type Tool } from "./tools.js";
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

export const IMAGE_TOOLS: Tool[] = [
  {
    name: "list_images",
    title: "List images",
    description:
      "The library's images (its Gallery): each path, the entries that show or link it, and whether it is an unsaved upload. Icons for map markers are left out unless asked.",
    input: z.object({
      project: projectArg,
      folder: z.string().max(400).optional().describe("Only images under this folder."),
      icons: z.boolean().optional().describe("Include the map marker icons."),
    }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      const r = (await ctx.call(p, "GET", "/gallery")) as {
        images: {
          path: string;
          icon: boolean;
          usedBy: { path: string; title: string }[];
          unpublished?: boolean;
        }[];
      };
      const folder = typeof args.folder === "string" ? args.folder.replace(/\/$/, "") : "";
      return r.images
        .filter((i) => args.icons || !i.icon)
        .filter((i) => !folder || i.path.startsWith(`${folder}/`))
        .slice(0, 500)
        .map((i) => ({
          path: i.path,
          usedBy: i.usedBy.map((u) => u.path),
          ...(i.unpublished ? { unsaved: true } : {}),
        }));
    },
  },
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
      "Adds an image to the library's Gallery, from a web address (url) or from base64 image data (data), and puts it in an entry when one is named (an embed ![[name]] added under a heading, or at the end). To move or take an image out of an entry later, change its ![[…]] line with edit_entry.",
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
        return `Added "${saved.path}" to the Gallery. Show it in an entry with ${embed}. It is an unsaved change in "${p.name}" until a version is saved.`;
      }
      const piece = args.caption ? `${embed}\n*${String(args.caption).trim()}*` : embed;
      const text = addUnder(entry.text, piece, args.under as string | undefined);
      await saveText(ctx, p, entry, text);
      return `Added "${saved.path}" and showed it in "${entry.path}". Both are unsaved changes in "${p.name}" until a version is saved.`;
    },
  },
];
