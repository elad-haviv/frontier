/**
 * Drawing paint items and blending images (stage 56). Paint is made into a canvas the renderer
 * keeps as a texture, so it goes through the same projections as a picture. An image or paint with
 * a blend mode or a mask is drawn through the features' 2D canvas: its pixels are cut by the mask
 * on a canvas of their own, then laid on the map with the browser's blend mode.
 */
import type { Extent, Space, View } from "@frontier/geo";
import type { MapFile, MapImage } from "@frontier/schema";
import { fillZone } from "./overlay.ts";
import { paintPixels, paintSize } from "./paint.ts";

/** What a paint item's pixels are made from: its paint and the shape of its frame. */
export function paintKey(image: MapImage, space: Space): string {
  const [x0, y0, x1, y1] = image.extent;
  const aspect = Math.round((Math.abs(x1 - x0) / Math.max(1e-9, Math.abs(y1 - y0))) * 100) / 100;
  return JSON.stringify([image.paint, space.kind === "sphere" ? image.extent : aspect]);
}

const made = new Map<string, HTMLCanvasElement>();

/** A paint item's pixels on a canvas, made once for each paint and frame and kept. */
export function paintCanvas(image: MapImage, space: Space): HTMLCanvasElement {
  const key = paintKey(image, space);
  const known = made.get(key);
  if (known) return known;
  const paint = image.paint!;
  const [x0, y0, x1, y1] = image.extent;
  const aspect = Math.abs(x1 - x0) / Math.max(1e-9, Math.abs(y1 - y0));
  const { w, h } = paintSize(paint, aspect);
  const sphere: Extent | null = space.kind === "sphere" ? image.extent : null;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas
    .getContext("2d")!
    .putImageData(new ImageData(paintPixels(paint, w, h, aspect, sphere), w, h), 0, 0);
  // A few kept: the paint being changed makes a new one at each step.
  if (made.size >= 24) made.delete(made.keys().next().value!);
  made.set(key, canvas);
  return canvas;
}

/** A paint item as a picture's address, for what fetches pictures (a saved picture, an embed). */
export const paintUrl = (image: MapImage, space: Space): string =>
  paintCanvas(image, space).toDataURL("image/png");

/** Whether an image or paint is drawn through the 2D canvas: it blends or is masked. */
export const composited = (image: MapImage): boolean =>
  image.blend !== undefined || image.mask !== undefined;

/** The height map's land, white where it is land, laid on the map at `extent` (flat maps). */
export interface Land {
  picture: CanvasImageSource;
  extent: Extent;
}

/** What a mask is cut by: the map's zones as drawn and its land. */
export interface MaskInput {
  map: MapFile;
  view: View;
  space: Space;
  hidden: ReadonlySet<string>;
  land: Land | null;
}

/** The zones a mask by zones follows: those named, and those of the layers named, if shown. */
export function maskZones(map: MapFile, ids: readonly string[], hidden: ReadonlySet<string>) {
  const named = new Set(ids);
  return map.features.filter(
    (f) =>
      f.kind === "zone" &&
      (named.has(f.id) || named.has(f.layer)) &&
      !hidden.has(f.id) &&
      !hidden.has(f.layer),
  );
}

const scratch: HTMLCanvasElement[] = [];
function canvasOf(i: number, w: number, h: number): CanvasRenderingContext2D {
  const c = (scratch[i] ??= document.createElement("canvas"));
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.filter = "none";
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

/**
 * Draws an image's pixels, `source` covering the whole canvas, onto `ctx` with its blend mode,
 * cut by its mask. The context's transform is left as found.
 */
export function drawComposited(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  image: MapImage,
  input: MaskInput,
): void {
  const { width: w, height: h } = ctx.canvas;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.filter = "none";
  ctx.globalCompositeOperation = image.blend ?? "source-over";
  const mask = image.mask;
  const cut = mask ? maskOf(mask, input, w, h) : null;
  if (!mask || !cut) {
    ctx.drawImage(source, 0, 0, w, h);
    ctx.restore();
    return;
  }
  const layer = canvasOf(0, w, h);
  layer.drawImage(source, 0, 0, w, h);
  const outside = (mask.outside === true) !== (mask.where === "sea");
  layer.globalCompositeOperation = outside ? "destination-out" : "destination-in";
  layer.drawImage(cut, 0, 0);
  ctx.drawImage(layer.canvas, 0, 0);
  ctx.restore();
}

/**
 * The mask's shape, white on clear at the canvas's size; null when it cannot be told (land on a
 * map with no height map), and the image shows everywhere.
 */
function maskOf(
  mask: NonNullable<MapImage["mask"]>,
  input: MaskInput,
  w: number,
  h: number,
): HTMLCanvasElement | null {
  const ratio = w / Math.max(1, input.view.width);
  const m = canvasOf(1, w, h);
  const feather = mask.feather ?? 0;
  if (feather > 0) m.filter = `blur(${(feather * ratio) / 2}px)`;
  m.fillStyle = "#fff";
  if (mask.where === "zones") {
    m.setTransform(ratio, 0, 0, ratio, 0, 0);
    for (const zone of maskZones(input.map, mask.zones ?? [], input.hidden)) {
      fillZone(m, input.view, input.space, zone, () => m.fill("evenodd"));
    }
    return m.canvas;
  }
  const land = input.land;
  if (!land || input.view.state.kind !== "flat") return null;
  const a = input.view.project([land.extent[0], land.extent[1]]);
  const b = input.view.project([land.extent[2], land.extent[3]]);
  if (!a || !b) return null;
  m.setTransform(ratio, 0, 0, ratio, 0, 0);
  m.drawImage(land.picture, a[0], a[1], b[0] - a[0], b[1] - a[1]);
  return m.canvas;
}

const swatches = new Map<string, string>();

/** A paint's small picture for the layers list, as a CSS background. */
export function paintSwatch(paint: NonNullable<MapImage["paint"]>): string {
  if (paint.kind === "colour") return paint.colour;
  if (paint.kind === "gradient") {
    const stops = [...paint.stops]
      .sort((a, b) => a.at - b.at)
      .map((s) => `${s.colour} ${Math.round(s.at * 100)}%`)
      .join(", ");
    return paint.shape === "radial"
      ? `radial-gradient(circle closest-side, ${stops})`
      : `linear-gradient(${(paint.angle ?? 0) + 90}deg, ${stops})`;
  }
  const key = JSON.stringify(paint);
  const known = swatches.get(key);
  if (known) return known;
  const [w, h] = [64, 44];
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  // Scaled down with the tile, so the swatch shows the pattern's look, not one blob of it.
  const small = { ...paint, scale: Math.min(paint.scale, 24) };
  canvas.getContext("2d")!.putImageData(new ImageData(paintPixels(small, w, h), w, h), 0, 0);
  const url = `url(${canvas.toDataURL()}) center / cover`;
  if (swatches.size >= 64) swatches.delete(swatches.keys().next().value!);
  swatches.set(key, url);
  return url;
}
