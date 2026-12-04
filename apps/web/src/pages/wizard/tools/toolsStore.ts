/**
 * What the map tools remember between renders: whether the brush is on and how it is set, whether
 * locked areas show, and which dialog is open. One small store shared by the toolbar, the side
 * panel, the map and the stage controls (which open the import dialog), so none of them has to be
 * passed the others' state. It lives only in the page: nothing here is saved with the world.
 */
import { useSyncExternalStore } from "react";
import { type BrushSettings, DEFAULT_BRUSH, SIZE_MAX_KM, SIZE_MIN_KM } from "./brushModel.ts";

export type ImportKind = "landmask" | "heightmap";

export interface ToolsState extends BrushSettings {
  brushOn: boolean;
  showLocks: boolean;
  /** The import dialog, when open. */
  importing: ImportKind | null;
  /** A moon is open: a picture is brought in for the planet only, so import and replace are hidden. */
  onMoon: boolean;
  /** The seed gallery in a dialog, when open. */
  browsing: boolean;
  /** The quick start card on an empty world was set aside ("Start from a blank world"). */
  quickDismissed: boolean;
  /** What the Life layer shows: a map of the world (`life.vegetation`...) or one species' range layer. */
  lifeLayer: string;
  /** The plate whose row is open in the Tectonic plates panel (its number), outlined on the map. */
  openPlate: number | null;
}

const initial = (): ToolsState => ({
  ...DEFAULT_BRUSH,
  brushOn: false,
  showLocks: true,
  importing: null,
  onMoon: false,
  browsing: false,
  quickDismissed: false,
  lifeLayer: "life.vegetation",
  openPlate: null,
});

let state = initial();
const listeners = new Set<() => void>();

export const getTools = (): ToolsState => state;

export function setTools(patch: Partial<ToolsState>): void {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}

export function resetTools(): void {
  state = initial();
  for (const fn of listeners) fn();
}

export function subscribeTools(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const useTools = (): ToolsState => useSyncExternalStore(subscribeTools, getTools);

export const openImport = (kind: ImportKind): void => {
  if (!state.onMoon) setTools({ importing: kind });
};

/** Makes the brush a step bigger or smaller (the `.` and `,` keys). */
export function nudgeSize(direction: 1 | -1): void {
  const next = state.sizeKm * (direction === 1 ? 1.25 : 0.8);
  setTools({ sizeKm: Math.round(Math.min(SIZE_MAX_KM, Math.max(SIZE_MIN_KM, next))) });
}
