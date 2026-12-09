/**
 * Heat maps' grids on this device (stage 57): fetched once from their 16-bit grey pictures, kept
 * as values while the page is open, changed in place by the brushes, and saved as a picture again.
 */
import type { MapImage } from "@frontier/schema";
import { imageUrl } from "../api.ts";
import { fromGreys, heatPixels, toGreys } from "./heat.ts";
import { greyPng, readGreyPng } from "./terrainHints/png.ts";

export interface HeatGrid {
  w: number;
  h: number;
  values: Float32Array;
  /** Goes up with each change, to draw it again. */
  version: number;
}

const grids = new Map<string, HeatGrid>();
const loading = new Map<string, Promise<HeatGrid | null>>();
const listeners = new Set<() => void>();

/** Calls `fn` when a grid has arrived or changed; gives a function that stops. */
export function onHeat(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const told = () => listeners.forEach((fn) => fn());

/** Where a heat map's grid is kept: its picture and the range its greys stand for. */
const keyOf = (image: MapImage) => `${image.path}|${image.heat!.range.join(",")}`;

/** The heat map's grid, when it has arrived; asks for it when it has not. */
export function heatGrid(image: MapImage): HeatGrid | null {
  const key = keyOf(image);
  const known = grids.get(key);
  if (known) return known;
  if (!loading.has(key) && image.path) {
    const got = fetchGrid(image).then(
      (grid) => {
        loading.delete(key);
        if (grid) {
          grids.set(key, grid);
          told();
        }
        return grid;
      },
      () => {
        loading.delete(key);
        return null;
      },
    );
    loading.set(key, got);
  }
  return null;
}

/** Waits for a heat map's grid. */
export async function heatGridNow(image: MapImage): Promise<HeatGrid | null> {
  const now = heatGrid(image);
  return now ?? (await loading.get(keyOf(image))) ?? null;
}

async function fetchGrid(image: MapImage): Promise<HeatGrid | null> {
  const res = await fetch(imageUrl(image.path), { credentials: "same-origin" });
  if (!res.ok) return null;
  const read = await readGreyPng(new Uint8Array(await res.arrayBuffer()));
  if (!read) return null;
  return { w: read.w, h: read.h, values: fromGreys(read.grey, image.heat!.range), version: 1 };
}

/** Keeps a grid as the heat map's own, as made or painted, and draws it again. */
export function keepGrid(image: MapImage, grid: HeatGrid): void {
  grids.set(keyOf(image), grid);
  told();
}

/** Tells that a grid was changed in place, by a brush. */
export function changedGrid(grid: HeatGrid): void {
  grid.version += 1;
  told();
}

/** A heat map's grid as the 16-bit grey picture it is kept as. */
export async function gridFile(
  grid: Pick<HeatGrid, "w" | "h" | "values">,
  range: readonly [number, number],
  name: string,
): Promise<File> {
  const png = await greyPng(toGreys(grid.values, range), grid.w, grid.h);
  return new File([png as BlobPart], name, { type: "image/png" });
}

/** The file name a heat map's grid is kept under. */
export function gridName(mapTitle: string, heatName: string): string {
  const clean = (t: string) =>
    (t.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "map").toLowerCase().replace(/\s+/g, "-");
  return `${clean(mapTitle)}-${clean(heatName)}-heat.png`;
}

const pictures = new Map<string, { key: string; canvas: HTMLCanvasElement }>();

/** What a heat map's picture is made from: its grid's version and how it is drawn. */
export function heatKey(image: MapImage, grid: HeatGrid): string {
  const { ramp, stops, steps, range } = image.heat!;
  return JSON.stringify([image.path, grid.version, ramp, stops, steps, range]);
}

/** A heat map's grid drawn through its ramp, on a canvas kept for each heat map. */
export function heatCanvas(image: MapImage, grid: HeatGrid): HTMLCanvasElement {
  const key = heatKey(image, grid);
  const known = pictures.get(image.id);
  if (known?.key === key) return known.canvas;
  const canvas = known?.canvas ?? document.createElement("canvas");
  canvas.width = grid.w;
  canvas.height = grid.h;
  const px = heatPixels(grid.values, grid.w, grid.h, image.heat!);
  canvas.getContext("2d")!.putImageData(new ImageData(px, grid.w, grid.h), 0, 0);
  pictures.set(image.id, { key, canvas });
  return canvas;
}
