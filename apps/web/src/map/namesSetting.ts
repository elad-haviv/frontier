/**
 * Whether the names of paths and zones are written on the map (Layers › Names, key N): a view
 * anyone can turn off, editing or viewing, on until turned off, remembered on this device and not
 * saved in the map. The only reader and writer of `frontier:map-names`.
 */
import { useCallback, useState } from "react";

export const NAMES_KEY = "frontier:map-names";

export function readNames(): boolean {
  try {
    return window.localStorage.getItem(NAMES_KEY) !== "off";
  } catch {
    return true;
  }
}

export function useNamesSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(readNames);
  const set = useCallback((next: boolean) => {
    setOn(next);
    try {
      window.localStorage.setItem(NAMES_KEY, next ? "on" : "off");
    } catch {
      // Storage refused: the choice lasts while the page is open.
    }
  }, []);
  return [on, set];
}
