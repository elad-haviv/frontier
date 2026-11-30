/**
 * Imported pictures in the browser: decoding a file into the one grey channel the engine takes,
 * keeping the decoded picture for the audit and the preview, and fetching a stored picture again
 * when a world is opened. The file itself is kept in the project's uploads (`api.upload`); the
 * world's inputs hold only the `ImportRef` that names it.
 */
import type { ImportRef } from "../../../wizard/index.ts";
import type { ImportPicture } from "../../../wizard/engine/index.ts";
import { imageUrl } from "../../../api.ts";
import { fitSize, greyFromRgba } from "./importModel.ts";

/** Decoded pictures by asset id: the audit and the preview read them without decoding again. */
const decoded = new Map<string, ImportPicture>();

export const pictureOf = (assetId: string): ImportPicture | undefined => decoded.get(assetId);
export const keepPicture = (assetId: string, p: ImportPicture): void =>
  void decoded.set(assetId, p);

/** Decodes an image file or blob (PNG, JPEG, WebP) to grey, scaled down if it is very large. */
export async function decodePicture(blob: Blob): Promise<ImportPicture> {
  const bitmap = await createImageBitmap(blob);
  try {
    const { width, height } = fitSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("This browser cannot read pictures.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    return { width, height, pixels: greyFromRgba(rgba, width, height) };
  } finally {
    bitmap.close();
  }
}

/** Fetches a stored picture of a project and decodes it; null when it is gone or unreadable. */
export async function loadPicture(ref: ImportRef, slug: string): Promise<ImportPicture | null> {
  const cached = decoded.get(ref.assetId);
  if (cached) return cached;
  try {
    const res = await fetch(imageUrl(ref.assetId, undefined, slug), { credentials: "same-origin" });
    if (!res.ok) return null;
    const picture = await decodePicture(await res.blob());
    decoded.set(ref.assetId, picture);
    return picture;
  } catch {
    return null;
  }
}
