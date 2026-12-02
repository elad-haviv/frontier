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
  scaled: Map<number, HTMLCanvasElement>;
}

const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
let loaded = 0;

function entryOf(path: string): Entry {
  let e = cache.get(path);
  if (e) return e;
  const image = new Image();
  const entry: Entry = { image, state: "loading", scaled: new Map() };
  e = entry;
  cache.set(path, entry);
  const done = (state: Entry["state"]) => () => {
    entry.state = state;
    loaded++;
    for (const fn of listeners) fn();
  };
  image.onload = done("ready");
  image.onerror = done("failed");
  image.src = imageUrl(path);
  return entry;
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
