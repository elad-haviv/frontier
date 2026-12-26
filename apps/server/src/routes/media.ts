/**
 * The Media library (stage 73): every picture, film, sound, 3D model and interactive page,
 * uploads of any of them, films and sounds served in parts so they can seek, and interactive pages
 * served sandboxed at an address of their own. Renaming and deleting stay in `images.ts`, which
 * takes any media file.
 */
import { randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { makeId } from "@frontier/schema";
import {
  basename,
  extension,
  isAudio,
  isExcluded,
  isImage,
  isModel,
  isVideo,
  isWebPage,
  type MediaKind,
  mediaKind,
  nextFreeName,
  normalisePath,
  resolveSegmentsStrict,
  SITE_SUFFIX,
  siteFolderOf,
  stem,
} from "@frontier/vault";
import sharp from "sharp";
import yauzl from "yauzl";
import { z } from "zod";
import { PUBLIC } from "../auth/openness.js";
import { ApiError } from "../errors.js";
import type { Services } from "../app.js";
import { cleanImageName } from "../images/save.js";
import { whyNotAModel } from "../media/model.js";
import { contentTypeOf, sendFile } from "../media/serveFile.js";
import { makeWebToken, readWebToken } from "../media/webToken.js";
import { asPerson, asSavedView } from "../projects/view.js";
import type { RouteApp } from "../projects/facade.js";
import type { Server } from "../server.js";

const MB = 1024 * 1024;
/** The largest file of each kind an upload takes (stage 73, decision 2). */
export const UPLOAD_LIMITS = {
  video: 200 * MB,
  audio: 50 * MB,
  model: 50 * MB,
  image: 25 * MB,
  web: 25 * MB,
} as const;
/** GitHub refuses any file over 100 MB, so a library kept there takes less. */
const GITHUB_LIMIT = 95 * MB;
/** A bundle: at most this many files, and this much once unpacked. */
const BUNDLE_FILES = 500;
const BUNDLE_BYTES = 50 * MB;

const PathQuery = z.object({ path: z.string().min(1).max(400) });

export interface MediaItem {
  path: string;
  kind: MediaKind;
  /** What the item is called: the file's name, or for a bundle its page's name. */
  name: string;
  bytes: number | null;
  width?: number;
  height?: number;
  icon: boolean;
  /** A bundle (a folder of files around its page), not one HTML file. */
  bundle?: boolean;
  /** A 3D model's still picture, when one is kept: a mark that changes with the file. */
  still?: string;
  usedBy: { path: string; title: string }[];
  unpublished?: boolean;
  pending?: { kind: "rename" | "delete"; id: string; to?: string };
}

const sizeOf = async (file: string): Promise<number | null> => {
  try {
    return (await stat(file)).size;
  } catch {
    return null;
  }
};

/** The kind an uploaded file's name says it is, with a bundle (`.zip`) as a page. */
function uploadKind(name: string): MediaKind | "zip" | null {
  if (extension(name) === "zip") return "zip";
  if (isImage(name)) return "image";
  if (isVideo(name)) return "video";
  if (isAudio(name)) return "audio";
  if (isModel(name)) return "model";
  if (isWebPage(name)) return "web";
  return null;
}

/** Every media item of the library, as the person sees it, with what uses each. */
export async function listMedia(s: Services): Promise<MediaItem[]> {
  const usedBy = new Map<string, { path: string; title: string }[]>();
  for (const note of s.index.allNotes()) {
    const seen = new Set<string>();
    for (const { resolution } of note.links) {
      if (resolution.kind !== "file" || mediaKind(resolution.path) === null) continue;
      if (seen.has(resolution.path)) continue;
      seen.add(resolution.path);
      const list = usedBy.get(resolution.path) ?? [];
      list.push({ path: note.path, title: note.title });
      usedBy.set(resolution.path, list);
    }
  }
  const icons = s.config.iconFolder + "/";
  const renames = s.drafts.listRenames();
  const pendingOf = (path: string) => {
    const draft = s.drafts.byPath(path);
    if (draft?.kind === "delete") return { pending: { kind: "delete" as const, id: draft.id } };
    const rename = renames.find((r) => r.from === path);
    if (rename) return { pending: { kind: "rename" as const, id: rename.id, to: rename.to } };
    return {};
  };
  const nameOf = (path: string, kind: MediaKind) =>
    kind === "web" && siteFolderOf(path) !== null ? stem(path) : basename(path);
  const items: MediaItem[] = [];
  for (const path of s.index.files) {
    const kind = mediaKind(path);
    if (kind === null || isExcluded(path)) continue;
    const bundle = kind === "web" && siteFolderOf(path) !== null;
    items.push({
      path,
      kind,
      name: nameOf(path, kind),
      bytes: await sizeOf(join(s.paths.vault, path)),
      icon: path.startsWith(icons),
      ...(bundle ? { bundle } : {}),
      usedBy: (usedBy.get(path) ?? []).sort((x, y) => x.title.localeCompare(y.title)),
      ...pendingOf(path),
    });
  }
  for (const d of s.drafts.list()) {
    if (!d.binary || d.kind !== "create" || s.index.hasFile(d.path)) continue;
    const kind = mediaKind(d.path);
    if (kind === null) continue;
    const bundle = kind === "web" && siteFolderOf(d.path) !== null;
    items.push({
      path: d.path,
      kind,
      name: nameOf(d.path, kind),
      bytes: await sizeOf(s.drafts.contentFile(d.id)),
      icon: false,
      ...(bundle ? { bundle } : {}),
      usedBy: [],
      unpublished: true,
    });
  }
  items.sort((x, y) => x.path.localeCompare(y.path));
  return Promise.all(
    items.map(async (item) => {
      if (item.kind === "model") {
        const file = fileOnDisk(s, item.path);
        const still = file ? await s.stills.markOf(file) : null;
        return still ? { ...item, still } : item;
      }
      if (item.kind !== "image") return item;
      const draft = item.unpublished ? s.drafts.byPath(item.path) : undefined;
      const size = await s.images.size(
        item.path,
        draft ? await s.drafts.bytes(draft.id) : undefined,
      );
      return size ? { ...item, ...size } : item;
    }),
  );
}

/** Where a media file's bytes are on disk, as the person sees the library, or null. */
function fileOnDisk(s: Pick<Services, "index" | "drafts" | "paths">, path: string): string | null {
  if (isExcluded(path)) return null;
  if (s.index.hasFile(path)) return join(s.paths.vault, path);
  const draft = s.drafts.byPath(path);
  if (draft?.binary && draft.kind === "create") return s.drafts.contentFile(draft.id);
  return null;
}

/** Every path in the library and in anyone's unsaved changes, for picking a free name. */
const takenPaths = (s: Services) => [...s.index.files, ...s.drafts.list().map((d) => d.path)];

/** Streams the upload to a file beside the drafts, refusing it past `limit` bytes. */
async function receive(
  s: Services,
  request: FastifyRequest,
  limitFor: (name: string) => number,
): Promise<{ name: string; file: string; bytes: number }> {
  const part = await request.file({
    limits: { fileSize: Math.max(...Object.values(UPLOAD_LIMITS)), files: 1 },
  });
  if (!part) throw new ApiError("invalid", "No file was sent.");
  const name = cleanImageName(part.filename);
  const limit = limitFor(name);
  const folder = join(s.paths.state, "uploading");
  await mkdir(folder, { recursive: true });
  const file = join(folder, `${makeId(randomBytes)}.part`);
  let bytes = 0;
  let tooBig = false;
  part.file.on("data", (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes > limit && !tooBig) {
      tooBig = true;
      part.file.destroy(new Error("too big"));
    }
  });
  try {
    await pipeline(part.file, createWriteStream(file));
  } catch {
    await rm(file, { force: true });
    if (tooBig || part.file.truncated) {
      throw new ApiError(
        "invalid",
        `"${name}" is larger than ${Math.round(limit / MB)} MB, the most Frontier keeps for a file like it.`,
      );
    }
    throw new ApiError("invalid", "The file did not arrive whole. Try again.");
  }
  if (part.file.truncated) {
    await rm(file, { force: true });
    throw new ApiError(
      "invalid",
      `"${name}" is larger than ${Math.round(limit / MB)} MB, the most Frontier keeps for a file like it.`,
    );
  }
  return { name, file, bytes };
}

/** The entries of a zip: names and bytes, checked for size, count and safe paths. */
async function readZip(file: string): Promise<{ path: string; bytes: Buffer }[]> {
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) =>
    yauzl.open(file, { lazyEntries: true, autoClose: true }, (err, z) =>
      err || !z ? reject(err ?? new Error("no zip")) : resolve(z),
    ),
  ).catch(() => {
    throw new ApiError("invalid", "This .zip could not be read.");
  });
  const out: { path: string; bytes: Buffer }[] = [];
  let total = 0;
  await new Promise<void>((resolve, reject) => {
    const fail = (err: unknown) => {
      zip.close();
      reject(err);
    };
    zip.on("error", () => fail(new ApiError("invalid", "This .zip could not be read.")));
    zip.on("end", () => resolve());
    zip.on("entry", (entry: yauzl.Entry) => {
      const raw = entry.fileName.replace(/\\/g, "/");
      const skip =
        raw.endsWith("/") ||
        raw.startsWith("__MACOSX/") ||
        basename(raw) === ".DS_Store" ||
        basename(raw).startsWith("._");
      if (skip) return zip.readEntry();
      const clean = resolveSegmentsStrict(normalisePath(raw));
      if (!clean || /[:*?"<>|]/.test(clean)) {
        return fail(
          new ApiError("invalid", `The .zip holds a file with a name Frontier cannot keep: ${raw}`),
        );
      }
      if (out.length >= BUNDLE_FILES) {
        return fail(
          new ApiError("invalid", `A page's .zip can hold at most ${BUNDLE_FILES} files.`),
        );
      }
      total += entry.uncompressedSize;
      if (total > BUNDLE_BYTES) {
        return fail(
          new ApiError("invalid", `A page's .zip can unpack to at most ${BUNDLE_BYTES / MB} MB.`),
        );
      }
      zip.openReadStream(entry, (err, stream) => {
        if (err || !stream) return fail(new ApiError("invalid", "This .zip could not be read."));
        const chunks: Buffer[] = [];
        stream.on("data", (c: Buffer) => chunks.push(c));
        stream.on("error", () => fail(new ApiError("invalid", "This .zip could not be read.")));
        stream.on("end", () => {
          out.push({ path: clean, bytes: Buffer.concat(chunks) });
          zip.readEntry();
        });
      });
    });
    zip.readEntry();
  });
  // A zip of one folder (as a computer makes when zipping a folder) is that folder's content.
  const tops = new Set(out.map((e) => e.path.split("/")[0]));
  if (tops.size === 1 && out.every((e) => e.path.includes("/"))) {
    const top = [...tops][0]! + "/";
    return out.map((e) => ({ ...e, path: e.path.slice(top.length) }));
  }
  return out;
}

/**
 * Keeps a bundle: its files under `<upload folder>/<Name>.site/`, with its front page
 * (`index.html`, or the only HTML file at its top) renamed `<Name>.html`, so the page can be
 * embedded as `![[<Name>.html]]` and its links to its own files still work.
 */
async function saveBundle(s: Services, zipName: string, zipFile: string) {
  const entries = await readZip(zipFile);
  const top = entries.filter((e) => !e.path.includes("/") && /\.html?$/i.test(e.path));
  const front =
    top.find((e) => e.path.toLowerCase() === "index.html") ??
    top.find((e) => e.path.toLowerCase() === "index.htm") ??
    (top.length === 1 ? top[0] : undefined);
  if (!front) {
    throw new ApiError(
      "invalid",
      "The .zip needs an index.html at its top: the page that opens first.",
    );
  }
  const taken = takenPaths(s);
  const base = cleanImageName(stem(zipName)).replace(/\.site$/i, "") || "Page";
  const page = nextFreeName(`${base}.html`, taken);
  const name = stem(page);
  const folder = `${s.config.uploadFolder}/${name}${SITE_SUFFIX}`;
  const lower = folder.toLowerCase() + "/";
  if (taken.some((p) => p.toLowerCase().startsWith(lower))) {
    throw new ApiError("invalid", `A page called "${name}" exists already. Rename the .zip.`);
  }
  for (const e of entries) {
    const path = e === front ? `${folder}/${name}.html` : `${folder}/${e.path}`;
    // Another file that would take the front page's name stays out of the way.
    if (e !== front && path.toLowerCase() === `${folder}/${name}.html`.toLowerCase()) continue;
    await s.drafts.saveBinary(makeId(randomBytes), path, e.bytes);
  }
  s.status.drafts(s.drafts.count(), 0);
  return { path: `${folder}/${name}.html`, embed: `![[${name}.html]]`, kind: "web" as const };
}

export function mediaRoutes(app: RouteApp, s: Services): void {
  app.get("/api/media/list", async () => ({ items: await listMedia(s) }));

  /** A film, a sound or a picture as it is, in parts when asked for a range. */
  app.get("/api/media/file", async (request, reply) => {
    const { path } = PathQuery.parse(request.query);
    const kind = mediaKind(path);
    const file = kind === null || kind === "web" ? null : fileOnDisk(s, path);
    if (!file) throw new ApiError("not_found", `There is nothing at "${path}".`);
    return sendFile(request, reply, file, {
      type: contentTypeOf(path),
      cache: s.index.hasFile(path) ? "private, max-age=3600" : "private, no-store",
    });
  });

  /** The model a still picture is asked for, on disk. */
  const modelFile = (path: string): string => {
    const file = mediaKind(path) === "model" ? fileOnDisk(s, path) : null;
    if (!file) throw new ApiError("not_found", `There is no 3D model at "${path}".`);
    return file;
  };

  /** A 3D model's still picture (stage 78), as a tile and an entry show it before the model. */
  app.get("/api/media/still", async (request, reply) => {
    const { path, v } = PathQuery.extend({ v: z.string().max(80).optional() }).parse(request.query);
    const picture = await s.stills.get(modelFile(path));
    if (!picture) throw new ApiError("not_found", "This model has no picture yet.");
    // With its mark the address changes with the file, so the browser may keep the picture.
    return reply
      .header("cache-control", v ? "private, max-age=604800" : "private, no-cache")
      .type("image/webp")
      .send(picture);
  });

  /**
   * Keeps a model's still picture, which a writer's browser takes when it first shows the model:
   * the server cannot draw 3D. It is made again from its pixels, never kept as sent.
   */
  app.post("/api/media/still", async (request) => {
    const { path } = PathQuery.parse(request.query);
    const file = modelFile(path);
    const part = await request.file({ limits: { fileSize: 4 * MB, files: 1 } });
    if (!part) throw new ApiError("invalid", "No picture was sent.");
    const sent = await part.toBuffer().catch(() => null);
    const still = sent ? await s.stills.keep(file, sent) : null;
    if (!still) throw new ApiError("invalid", "This file is not an image Frontier can read.");
    return { still };
  });

  /**
   * Takes an uploaded file of any kind the library shows and keeps it as an unpublished upload:
   * a picture, a film, a sound, a 3D model, an HTML page, or a .zip of a page and its files.
   */
  app.post("/api/media", async (request) => {
    const github = /github\.com/i.test(s.config.remoteUrl);
    const { name, file, bytes } = await receive(s, request, (n) => {
      const kind = uploadKind(n);
      const limit = UPLOAD_LIMITS[kind === "zip" || kind === null ? "web" : kind];
      return github ? Math.min(limit, GITHUB_LIMIT) : limit;
    });
    try {
      const kind = uploadKind(name);
      if (kind === null) {
        throw new ApiError(
          "invalid",
          `Frontier does not keep "${name}": add pictures, films (.mp4, .webm, .mov), sounds (.mp3, .m4a, .ogg, .wav, .flac), 3D models (.glb), web pages (.html) or a .zip of a page.`,
        );
      }
      if (bytes === 0) throw new ApiError("invalid", `"${name}" is empty.`);
      if (kind === "zip") return await saveBundle(s, name, file);
      if (kind === "image") {
        try {
          await sharp(file).metadata();
        } catch {
          throw new ApiError("invalid", "This file is not an image Frontier can read.");
        }
      }
      if (kind === "model") {
        const wrong = whyNotAModel(await readFile(file));
        if (wrong) throw new ApiError("invalid", `"${name}" ${wrong}`);
      }
      const taken = takenPaths(s);
      const free = nextFreeName(name, taken);
      const path = `${s.config.uploadFolder}/${free}`;
      if (kind === "web") {
        await s.drafts.saveBinary(makeId(randomBytes), path, await readFile(file));
      } else {
        await s.drafts.saveBinaryFile(makeId(randomBytes), path, file);
      }
      s.status.drafts(s.drafts.count(), 0);
      return { path, embed: `![[${free}]]`, kind };
    } finally {
      await rm(file, { force: true });
    }
  });

  /**
   * Takes back a delete waiting to be published: of one file, or of every file of a bundle's
   * folder when given its page.
   */
  app.post("/api/media/restore", async (request) => {
    const { path } = PathQuery.parse(request.body);
    const site = siteFolderOf(path);
    let restored = 0;
    for (const d of s.drafts.list()) {
      const hit = site !== null ? d.path.startsWith(site + "/") : d.path === path;
      if (hit && d.kind === "delete") {
        await s.drafts.discard(d.id);
        restored++;
      }
    }
    s.status.drafts(s.drafts.count(), 0);
    return { restored };
  });

  /** The address an interactive page opens at, for this person, for some hours. */
  app.post("/api/media/web-link", async (request) => {
    const { path } = PathQuery.parse(request.body);
    if (mediaKind(path) !== "web" || fileOnDisk(s, path) === null) {
      throw new ApiError("not_found", `There is no interactive page at "${path}".`);
    }
    const site = siteFolderOf(path);
    const writer = request.project !== null && request.project.role !== "reader";
    const token = makeWebToken(s.server.config.sessionKey, {
      p: s.project.id,
      s: site ?? path,
      f: site !== null,
      u: writer && request.person ? request.person.id : null,
    });
    return { url: `/api/web/${token}/${encodeURIComponent(basename(path))}` };
  });
}

/** What the sandbox lets an interactive page do: run its scripts, on its own files only. */
export function webPagePolicy(base: string[]): string {
  const own = base.join(" ");
  return [
    "sandbox allow-scripts allow-pointer-lock",
    `default-src ${own} data: blob:`,
    `script-src ${own} data: blob: 'unsafe-inline' 'unsafe-eval'`,
    `style-src ${own} data: blob: 'unsafe-inline'`,
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'self'",
  ].join("; ");
}

/**
 * Serves an interactive page's files at `/api/web/<token>/<file>`, for the address the token was
 * made for only. Open to all, as the token is what lets it through: the page runs in an opaque
 * origin and has no cookie.
 */
export function webPageRoutes(app: FastifyInstance, server: Server): void {
  app.get(
    // The token is read from the path by hand: it is longer than a route parameter may be.
    "/api/web/*",
    { config: { ...PUBLIC, webPage: true } },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const all = (request.params as { "*": string })["*"] ?? "";
      const cut = all.indexOf("/");
      const token = cut === -1 ? all : all.slice(0, cut);
      const rest = cut === -1 ? "" : all.slice(cut + 1);
      const ticket = readWebToken(server.config.sessionKey, token);
      const gone = () =>
        new ApiError("not_found", "This page's address has run out. Open it again.");
      if (!ticket) throw gone();
      const record = await server.projects.get(ticket.p);
      if (!record) throw gone();
      const member = ticket.u ? record.members.find((m) => m.personId === ticket.u) : null;
      if (ticket.u && !member) throw gone();
      let wanted: string | null;
      try {
        wanted = resolveSegmentsStrict(decodeURIComponent(rest ?? ""));
      } catch {
        wanted = null;
      }
      if (!wanted) throw new ApiError("not_found", "There is no such file in this page.");
      let path: string;
      if (ticket.f) {
        path = `${ticket.s}/${wanted}`;
      } else {
        if (wanted !== basename(ticket.s)) {
          throw new ApiError("not_found", "There is no such file in this page.");
        }
        path = ticket.s;
      }
      const services = await server.registry.open(record);
      const find = () => fileOnDisk(services, path);
      const file = ticket.u ? asPerson(ticket.u, find) : asSavedView(find);
      if (!file) throw new ApiError("not_found", "There is no such file in this page.");
      const prefix = `/api/web/${token}/`;
      const origins = new Set([new URL(server.config.publicUrl).origin]);
      if (request.headers.host) origins.add(`${request.protocol}://${request.headers.host}`);
      reply.header("content-security-policy", webPagePolicy([...origins].map((o) => o + prefix)));
      return sendFile(request, reply, file, {
        type: contentTypeOf(path),
        cache: "private, max-age=300",
      });
    },
  );
}
