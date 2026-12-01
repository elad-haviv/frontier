/**
 * What the travel tool, the story statements and the map share while the page is open: the two
 * ends and the way of travelling, which end the next click on the map sets, which statement is
 * open and which statement's route the map shows. Held outside React, like the Places panel's
 * state, so the panels and the map (drawn in different places) read one state. Nothing here is
 * saved: the statements themselves are saved with the world.
 */
import { useSyncExternalStore } from "react";
import type { PlaceRef, Season, TravelMode } from "../../../wizard/travel/index.ts";

export interface StoryUi {
  a: PlaceRef | null;
  b: PlaceRef | null;
  mode: TravelMode;
  season: Season;
  /** The next click on the map sets this end of the tool. */
  picking: "a" | "b" | null;
  /** The statement whose route the map shows; null shows the tool's own route. */
  focus: string | null;
  /** The statement open in the list. */
  open: string | null;
}

const START: StoryUi = {
  a: null,
  b: null,
  mode: "foot",
  season: "summer",
  picking: null,
  focus: null,
  open: null,
};

let state: StoryUi = START;
const listeners = new Set<() => void>();

export const storyUi = (): StoryUi => state;

export function setStoryUi(patch: Partial<StoryUi>): void {
  state = { ...state, ...patch };
  for (const l of [...listeners]) l();
}

export function resetStoryUi(): void {
  state = START;
  for (const l of [...listeners]) l();
}

export function useStoryUi(): StoryUi {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
}
