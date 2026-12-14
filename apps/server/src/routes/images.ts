import type { RouteApp } from "../projects/facade.js";
import { randomBytes } from "node:crypto";
import { ImageFromUrlRequest, ImageQuery, makeId, roleAtLeast } from "@frontier/schema";
import {
  extension,
  isExcluded,
  isImage,
  mediaKind,
  nextFreeName,
  siteFolderOf,
} from "@frontier/vault";
import sharp from "sharp";
import { z } from "zod";
import { ApiError } from "../errors.js";
import type { Services } from "../app.js";
import { ImageFetchError, nameFromUrl } from "../images/fromUrl.js";
import { cleanImageName, saveImage } from "../images/save.js";

/** The one answer to every failed fetch: what went wrong is for the server log, not the page. */
const FETCH_FAILED = "Frontier could not get an image from that address.";

const ReplaceImageQuery = z.object({ path: z.string().min(1).max(400) });
const RenameImageRequest = z.object({
  path: z.string().min(1).max(400),
  /** The new file name, without a folder; the old extension is kept when it has none. */
  name: z.string().min(1).max(200),
});

const folderOf = (path: string) => path.split("/").slice(0, -1).join("/");

export function imageRoutes(app: RouteApp, s: Services): void {
  /**
   * Deletes a bundle (stage 73): its unpublished files at once, its published ones when the change
   * is published.
   */
  const deleteBundle = async (site: string) => {
    const inside = (p: string) => p.startsWith(site + "/");
    let published = false;
    for (const d of s.drafts.list()) {
      if (inside(d.path) && d.binary && d.kind === "create" && !s.index.hasFile(d.path)) {
        await s.drafts.discard(d.id);
      }
    }
    for (const path of s.index.files.filter(inside)) {
      published = true;
      const draft = s.drafts.byPath(path);
      if (draft?.kind === "delete") continue;
      if (draft) await s.drafts.discard(draft.id);
      await s.drafts.saveFrom({
        id: makeId(randomBytes),
        path,
        kind: "delete",
        content: "",
        baseBlob: (await s.git.blobHash(path)) ?? "",
        lineEnding: "lf",
      });
    }
    s.status.drafts(s.drafts.count(), 0);
    return { gone: published ? ("on_publish" as const) : ("now" as const) };
  };

  /**
   * Every image of the library, with the entries that show or link it, and the images uploaded
   * but not yet published, marked.
   */
  app.get("/api/gallery", async () => {
    const usedBy = new Map<string, { path: string; title: string }[]>();
    for (const note of s.index.allNotes()) {
      const seen = new Set<string>();
      for (const { resolution } of note.links) {
        if (resolution.kind !== "file" || !isImage(resolution.path)) continue;
        if (seen.has(resolution.path)) continue;
        seen.add(resolution.path);
        const list = usedBy.get(resolution.path) ?? [];
        list.push({ path: note.path, title: note.title });
        usedBy.set(resolution.path, list);
      }
    }
    const icons = s.config.iconFolder + "/";
    const renames = s.drafts.listRenames();
    /** A rename or delete of this person's that waits to be published, with what undoes it. */
    const pendingOf = (path: string) => {
      const draft = s.drafts.byPath(path);
      if (draft?.kind === "delete") return { pending: { kind: "delete" as const, id: draft.id } };
      const rename = renames.find((r) => r.from === path);
      if (rename) return { pending: { kind: "rename" as const, id: rename.id, to: rename.to } };
      return {};
    };
    const images = s.index.files
      .filter((f) => isImage(f) && !isExcluded(f))
      .sort((x, y) => x.localeCompare(y))
      .map((path) => ({
        path,
        icon: path.startsWith(icons),
        usedBy: (usedBy.get(path) ?? []).sort((x, y) => x.title.localeCompare(y.title)),
        ...pendingOf(path),
      }));
    const uploaded = s.drafts
      .list()
      .filter((d) => d.binary && d.kind === "create" && isImage(d.path) && !s.index.hasFile(d.path))
      .map((d) => ({ path: d.path, icon: false, usedBy: [], unpublished: true }))
      .sort((x, y) => x.path.localeCompare(y.path));
    // Each image's size in pixels, for the Gallery's tiles and viewer.
    const all = [...images, ...uploaded];
    const sized = await Promise.all(
      all.map(async (image) => {
        const draft = "unpublished" in image ? s.drafts.byPath(image.path) : undefined;
        const size = await s.images.size(
          image.path,
          draft ? await s.drafts.bytes(draft.id) : undefined,
        );
        return size ? { ...image, ...size } : image;
      }),
    );
    return { images: sized };
  });

  app.get("/api/images", async (request, reply) => {
    const { path, w, branch } = ImageQuery.parse(request.query);
    if (branch !== undefined) {
      // An inbox branch holds what someone has not published yet: for people who can write.
      if (!request.project || !roleAtLeast(request.project.role, "writer")) {
        throw new ApiError(
          "role_too_low",
          "You can read and comment here. You cannot change the text.",
        );
      }
      const shown = await s.images.serve(await s.branches.image(branch, path), w);
      return reply
        .header("content-type", shown.contentType)
        .header("cache-control", "private, no-store")
        .send(shown.body);
    }
    // Only files the index knows about are served, so a path can never leave the vault.
    if (!isImage(path) || isExcluded(path)) {
      throw new ApiError("not_found", `There is no image at "${path}".`);
    }
    // An image uploaded but not yet published is served from its draft.
    const draft = s.index.hasFile(path) ? undefined : s.drafts.byPath(path);
    if (!s.index.hasFile(path) && !draft?.binary) {
      throw new ApiError("not_found", `There is no image at "${path}".`);
    }
    const image = draft
      ? await s.images.serve(await s.drafts.bytes(draft.id), w)
      : await s.images.get(path, w);
    return reply
      .header("content-type", image.contentType)
      .header("cache-control", "private, max-age=3600")
      .send(image.body);
  });

  /**
   * Takes an uploaded image and keeps it as a draft, to be published with the entry that uses it.
   * The name is made unique across the whole vault, ignoring letter case.
   */
  app.post("/api/images", async (request) => {
    const file = await request.file();
    if (!file) throw new ApiError("invalid", "No file was sent.");
    const content = await file.toBuffer();
    try {
      await sharp(content).metadata();
    } catch {
      throw new ApiError("invalid", "This file is not an image Frontier can read.");
    }
    const wanted = cleanImageName(file.filename);
    if (!isImage(wanted)) {
      throw new ApiError("invalid", "The file needs an image extension, such as .png or .jpg.");
    }
    return saveImage(s, wanted, content);
  });

  /**
   * Deletes an image. One uploaded and never published is simply gone; a published one, even
   * under 99 Appendices, gets a delete draft and goes when the change is published. Embeds of it
   * are left as written, and show as missing.
   */
  app.delete("/api/images", async (request) => {
    const { path } = ReplaceImageQuery.parse(request.query);
    // Any file of the Media library (stage 73), not only an image.
    if (mediaKind(path) === null || isExcluded(path)) {
      throw new ApiError("not_found", `There is no image at "${path}".`);
    }
    // A bundle's page goes with every file of its folder.
    const site = siteFolderOf(path);
    if (site !== null) return deleteBundle(site);
    const draft = s.drafts.byPath(path);
    if (!s.index.hasFile(path)) {
      if (!draft?.binary || draft.kind !== "create") {
        throw new ApiError("not_found", `There is no image at "${path}".`);
      }
      await s.drafts.discard(draft.id);
      s.status.drafts(s.drafts.count(), 0);
      return { gone: "now" as const };
    }
    if (draft?.kind === "delete") return { gone: "on_publish" as const, id: draft.id };
    if (draft) await s.drafts.discard(draft.id);
    const record = await s.drafts.saveFrom({
      id: makeId(randomBytes),
      path,
      kind: "delete",
      // As a map is deleted: no bytes, so Publish removes the file rather than writing one.
      content: "",
      baseBlob: (await s.git.blobHash(path)) ?? "",
      lineEnding: "lf",
    });
    s.status.drafts(s.drafts.count(), 0);
    return { gone: "on_publish" as const, id: record.id };
  });

  /**
   * Renames an image in its folder. One never published is kept again under the new name; a
   * published one, even under 99 Appendices, gets a rename that rewrites the entries' embeds of it
   * when published, as any rename does.
   */
  app.post("/api/images/rename", async (request) => {
    const { path, name: asked } = RenameImageRequest.parse(request.body);
    if (mediaKind(path) === null || isExcluded(path)) {
      throw new ApiError("not_found", `There is no image at "${path}".`);
    }
    if (siteFolderOf(path) !== null) {
      throw new ApiError(
        "not_allowed",
        "A page made from a .zip cannot be renamed yet. Upload it again under the new name.",
      );
    }
    let name = cleanImageName(asked);
    if (!name) throw new ApiError("invalid", "Give the image a name.");
    const old = extension(path);
    if (extension(name) !== old) {
      if (mediaKind(name) !== null) {
        throw new ApiError(
          "invalid",
          `Keep the ending .${old}: a rename cannot change the kind of file.`,
        );
      }
      name = `${name}.${old}`;
    }
    const folder = folderOf(path);
    const to = folder ? `${folder}/${name}` : name;
    if (to === path) return { path, to, id: null };
    // Names are unique across the whole vault, ignoring case, so an embed needs no folder.
    const others = [...s.index.files, ...s.drafts.list().map((d) => d.path)].filter(
      (p) => p !== path,
    );
    if (nextFreeName(name, others) !== name) {
      throw new ApiError("invalid", `An image called "${name}" exists already. Pick another name.`);
    }

    const draft = s.drafts.byPath(path);
    if (!s.index.hasFile(path)) {
      if (!draft?.binary || draft.kind !== "create") {
        throw new ApiError("not_found", `There is no image at "${path}".`);
      }
      const bytes = await s.drafts.bytes(draft.id);
      await s.drafts.saveBinary(makeId(randomBytes), to, bytes);
      await s.drafts.discard(draft.id);
      s.status.drafts(s.drafts.count(), 0);
      return { path, to, id: null };
    }
    if (draft?.kind === "delete") {
      throw new ApiError("not_allowed", "This image is to be deleted. Undo that first.");
    }
    const earlier = s.drafts.listRenames().find((r) => r.from === path);
    const intent = { id: makeId(randomBytes), from: path, to, createdAt: new Date().toISOString() };
    await s.publisher.previewRename(intent, earlier?.id);
    if (earlier) await s.drafts.removeRename(earlier.id);
    await s.drafts.addRename(intent);
    s.status.drafts(s.drafts.count(), 0);
    return { path, to, id: intent.id };
  });

  /**
   * Saves a heat map's grid again (stage 57): while it is unpublished, its draft's bytes are
   * replaced; once published, it is kept as a new upload beside it. Answers where it now is.
   */
  app.put("/api/images", async (request) => {
    const { path } = ReplaceImageQuery.parse(request.query);
    const file = await request.file();
    if (!file) throw new ApiError("invalid", "No file was sent.");
    const content = await file.toBuffer();
    try {
      await sharp(content).metadata();
    } catch {
      throw new ApiError("invalid", "This file is not an image Frontier can read.");
    }
    const draft = s.index.hasFile(path) ? undefined : s.drafts.byPath(path);
    if (draft?.binary && draft.kind === "create") {
      await s.drafts.replaceBinary(draft.id, content);
      return { path, embed: `![[${path.split("/").pop()!}]]` };
    }
    const wanted = cleanImageName(path.split("/").pop() ?? file.filename);
    if (!isImage(wanted)) {
      throw new ApiError("invalid", "The file needs an image extension, such as .png or .jpg.");
    }
    return saveImage(s, wanted, content);
  });

  /**
   * Takes an image from a web address and keeps it as an upload. The server fetches it with the
   * safeguards in images/fromUrl.ts; at most ten a minute.
   */
  app.post(
    "/api/images/from-url",
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: "1 minute",
          errorResponseBuilder: () =>
            new ApiError(
              "rate_limited",
              "Too many images from web addresses at once. Wait a minute and try again.",
            ),
        },
      },
    },
    async (request) => {
      const { url: address } = ImageFromUrlRequest.parse(request.body);
      let url: URL;
      try {
        url = new URL(address.trim());
      } catch {
        throw new ApiError("invalid", "That is not a web address.");
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new ApiError("invalid", "A web address starts with http:// or https://.");
      }
      try {
        const image = await s.imageFetcher.fetch(url.toString());
        const name = nameFromUrl(url, image.extension, cleanImageName);
        const saved = await saveImage(s, name, image.bytes);
        // The query is left out of the log: it can hold a key.
        request.log.info({ host: url.hostname, size: image.bytes.length, result: "saved" });
        return saved;
      } catch (err) {
        if (!(err instanceof ImageFetchError)) throw err;
        request.log.warn({ host: url.hostname, result: "refused", reason: err.reason });
        throw new ApiError("image_fetch_failed", FETCH_FAILED);
      }
    },
  );
}
