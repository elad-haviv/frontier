/**
 * What the Civilisations layer and the History list share while the page is open: which map is
 * shown, at which moment, how much of the history is listed, and which event is picked. Held
 * outside React, like the Places panel's state, so the map, the time control and the list (which
 * the page draws in different places) read one state. Nothing here is saved.
 */
import { useSyncExternalStore } from "react";
import { type CivMap, PRESENT_STEP } from "../../../wizard/render/civ.ts";

export interface CivUi {
  map: CivMap;
  /** The moment shown: 0..4 a keyframe, 5 the present. */
  step: number;
  /** The least important event listed: 1 all, 2 notable, 3 major. */
  importance: 1 | 2 | 3;
  /** The picked event's feature id. */
  event: string | null;
  playing: boolean;
}

const START: CivUi = {
  map: "states",
  step: PRESENT_STEP,
  importance: 2,
  event: null,
  playing: false,
};

let state: CivUi = START;
const listeners = new Set<() => void>();

export const civUi = (): CivUi => state;

export function setCivUi(patch: Partial<CivUi>): void {
  state = { ...state, ...patch };
  for (const l of [...listeners]) l();
}

export function resetCivUi(): void {
  state = START;
  for (const l of [...listeners]) l();
}

export function useCivUi(): CivUi {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
}
