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
  fly: { seq: number; position: Vec3 } | null;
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
