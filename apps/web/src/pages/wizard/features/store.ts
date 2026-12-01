/**
 * What the features panel and the map share while the page is open: which place is picked, whether
 * the next click on the map adds one, the filter, and a request to fly the map somewhere. Held
 * outside React so the panel (a side-panel extension) and the map (which the page draws) read the
 * same state without the page passing it around. Nothing here is saved.
 */
import { useSyncExternalStore } from "react";
import type { Vec3 } from "../../../wizard/index.ts";
import type { UserKind } from "../../../wizard/features/model.ts";

export interface FeaturesUi {
  selected: string | null;
  /** The next click on the map adds a place of this kind. */
  placing: UserKind | null;
  filter: string;
  /** The panel is open; null means "as the stage suggests". */
  open: boolean | null;
  /** The tab of the Places and History card the author chose last, for each stage. */
  tabs: Record<string, "places" | "history">;
  /** Says "go there" to the map: a new `seq` is a new request. */
  fly: { seq: number; position: Vec3; span?: number } | null;
  /** The Make maps dialog is open. */
  exporting: boolean;
  /** Files (entries, pictures, maps) this page made that wait among the unsaved changes. */
  filesMade: number;
}

let state: FeaturesUi = {
  selected: null,
  placing: null,
  filter: "",
  open: null,
  tabs: {},
  fly: null,
  exporting: false,
  filesMade: 0,
};
const listeners = new Set<() => void>();

export const featuresUi = (): FeaturesUi => state;

export function setFeaturesUi(patch: Partial<FeaturesUi>): void {
  state = { ...state, ...patch };
  for (const l of [...listeners]) l();
}

let flights = 0;
/** Picks a place and flies the map to it. */
export function flyTo(id: string, position: Vec3): void {
  setFeaturesUi({ selected: id, fly: { seq: ++flights, position } });
}

/** Turns the map to a place that is not a pick (an event of the history). */
export function flyOnly(position: Vec3): void {
  setFeaturesUi({ fly: { seq: ++flights, position } });
}

/**
 * Turns the map to a set of points (a route, the outline of a region) and zooms so they fill about
 * 70% of the shorter side of the map, as far as the zoom limit allows.
 */
export function fitMap(points: readonly Vec3[]): void {
  if (points.length === 0) return;
  let x = 0;
  let y = 0;
  let z = 0;
  for (const p of points) {
    x += p[0];
    y += p[1];
    z += p[2];
  }
  const len = Math.hypot(x, y, z);
  // Points all round the world have no middle: leave the view alone.
  if (len < 1e-6 * points.length) return;
  const c: Vec3 = [x / len, y / len, z / len];
  let span = 0;
  for (const p of points)
    span = Math.max(
      span,
      Math.acos(Math.max(-1, Math.min(1, c[0] * p[0] + c[1] * p[1] + c[2] * p[2]))),
    );
  setFeaturesUi({ fly: { seq: ++flights, position: c, span } });
}

/** Remembers which tab of the card a stage was left on. */
export function setCardTab(stage: string, tab: "places" | "history"): void {
  setFeaturesUi({ tabs: { ...state.tabs, [stage]: tab } });
}

/** Notes that the page made files, which now wait among the unsaved changes. */
export function noteFilesMade(n: number): void {
  setFeaturesUi({ filesMade: state.filesMade + n });
}

export function resetFeaturesUi(): void {
  state = {
    selected: null,
    placing: null,
    filter: "",
    open: null,
    tabs: {},
    fly: null,
    exporting: false,
    filesMade: 0,
  };
  for (const l of [...listeners]) l();
}

export function useFeaturesUi(): FeaturesUi {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
}
