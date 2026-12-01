/**
 * What the Regions panel (on the surface) and the map share while the page is open: whether the
 * next click on the map picks the middle of a new region, and the area picked so far. Nothing
 * here is saved: a region is saved with the world once it is opened.
 */
import { useSyncExternalStore } from "react";
import type { Vec3 } from "../../../wizard/index.ts";

export interface RegionUi {
  /** The next click on the map picks the middle of a region. */
  picking: boolean;
  draft: { centre: Vec3; size: "province" | "kingdom" | "realm"; detail: "normal" | "fine" } | null;
}

const START: RegionUi = { picking: false, draft: null };
let state: RegionUi = START;
const listeners = new Set<() => void>();

export const regionUi = (): RegionUi => state;

export function setRegionUi(patch: Partial<RegionUi>): void {
  state = { ...state, ...patch };
  for (const l of [...listeners]) l();
}

export function resetRegionUi(): void {
  state = START;
  for (const l of [...listeners]) l();
}

export function useRegionUi(): RegionUi {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
}
