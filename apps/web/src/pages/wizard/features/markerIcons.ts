/**
 * The pictures of a marker set, for drawing on the wizard's canvases. Each picture is fetched once
 * and kept for the life of the page, with a copy scaled to the size it is drawn at, so drawing
 * hundreds of icons in a frame costs hundreds of plain copies and no scaling.
 *
 * A picture that is still on its way, or that failed to load, is simply not there: the place it
 * is for is drawn as its shape, and the rest of the map is untouched.
 */
import { useSyncExternalStore } from "react";
import { imageUrl } from "../../../api.ts";
import type { PlaceKind, ReadySet } from "../../../wizard/markers/sets.ts";

/** What the maps are given to draw a set with. */
export interface MarkerDraw {
  icons: ReadySet["icons"];
  /** The icon's width and height on the screen, in CSS pixels. */
  size: number;
}

/** Icons are 22 px across with a mouse and 26 px under a finger. */
export const iconSize = (phone: boolean): number => (phone ? 26 : 22);

/** The least room left between two icons, in CSS pixels. */
export const ICON_GAP = 2;

interface Entry {
  image: HTMLImageElement;
  state: "loading" | "ready" | "failed";
  /** When it failed, so it can be tried again later. */
  failedAt: number;
  scaled: Map<number, HTMLCanvasElement>;
}

/** A picture that could not be loaded is asked for again after this long (the network may be back). */
export const RETRY_FAILED_MS = 30_000;

const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
let loaded = 0;

/**
 * The pictures are kept by their whole address, which names the project: the same path in
 * another project is another picture, and is never drawn from this one's copy.
 */
function entryOf(path: string): Entry {
  const url = imageUrl(path);
  const known = cache.get(url);
  if (known && !(known.state === "failed" && Date.now() - known.failedAt >= RETRY_FAILED_MS))
    return known;
  const image = new Image();
  const entry: Entry = { image, state: "loading", failedAt: 0, scaled: new Map() };
  cache.set(url, entry);
  const done = (state: Entry["state"]) => () => {
    entry.state = state;
    if (state === "failed") entry.failedAt = Date.now();
    loaded++;
    for (const fn of listeners) fn();
  };
  image.onload = done("ready");
  image.onerror = done("failed");
  image.src = url;
  return entry;
}

/** Whether the picture at `path` (in the open project) has arrived and can be drawn. */
export function iconReady(path: string): boolean {
  const e = entryOf(path);
  return e.state === "ready" && e.image.naturalWidth > 0;
}

/** A picture ready to copy to a canvas, with its size in the canvas' own pixels. */
export interface IconPicture {
  source: CanvasImageSource;
  w: number;
  h: number;
}

/**
 * The picture at `path` fitted into a square of `px` canvas pixels (its shape is kept: Skyrim's
 * icons are taller than wide). Null while it loads and when it could not be loaded.
 */
export function iconPicture(path: string, px: number): IconPicture | null {
  const e = entryOf(path);
  if (e.state !== "ready" || e.image.naturalWidth === 0) return null;
  const box = Math.max(1, Math.round(px));
  let cv = e.scaled.get(box);
  if (!cv) {
    const k = box / Math.max(e.image.naturalWidth, e.image.naturalHeight);
    cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(e.image.naturalWidth * k));
    cv.height = Math.max(1, Math.round(e.image.naturalHeight * k));
    const ctx = cv.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(e.image, 0, 0, cv.width, cv.height);
    e.scaled.set(box, cv);
  }
  return { source: cv, w: cv.width, h: cv.height };
}

/** The picture of a kind of place in the set being drawn, or null (then the place keeps its shape). */
export function pictureOf(
  markers: MarkerDraw | null | undefined,
  kind: PlaceKind | null | undefined,
  px: number,
): IconPicture | null {
  const icon = kind ? markers?.icons[kind] : undefined;
  return icon ? iconPicture(icon.path, px) : null;
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** A number that goes up whenever a picture arrives (or fails), so a map knows to draw again. */
export function useIconsLoaded(): number {
  return useSyncExternalStore(subscribe, () => loaded);
}

/** What a map drew of the places, for the key: the kinds shown as icons, and whether there are dots. */
export interface PlacesSeen {
  kinds: PlaceKind[];
  dots: boolean;
  given: boolean;
  inferred: boolean;
}

export const NOTHING_SEEN: PlacesSeen = { kinds: [], dots: false, given: false, inferred: false };

/** Two reports that would show the same key. */
export const sameSeen = (a: PlacesSeen, b: PlacesSeen): boolean =>
  a.dots === b.dots &&
  a.given === b.given &&
  a.inferred === b.inferred &&
  a.kinds.join() === b.kinds.join();
