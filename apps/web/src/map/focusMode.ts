/**
 * Focus mode (stage 50): a map with no side bar, rail, library pane or top bar, the bar's controls
 * floating over the map. It is the device's: kept until it is left, on every map, reading or
 * editing. A phone has no focus mode; its map already runs edge to edge.
 */
import { useCallback, useEffect, useState } from "react";
import { focusPage } from "../components/Shell.tsx";

const KEY = "frontier.map.focus";

function read(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function write(on: boolean) {
  try {
    if (on) window.localStorage.setItem(KEY, "1");
    else window.localStorage.removeItem(KEY);
  } catch {
    // A browser that keeps nothing still has focus mode for this visit.
  }
}

export function useFocusMode(phone: boolean) {
  const [wanted, setWanted] = useState(read);
  const on = wanted && !phone;
  useEffect(() => void focusPage(on), [on]);
  // Leaving the map gives the side bars back; the choice is kept for the next map.
  useEffect(() => () => void focusPage(false), []);
  const toggle = useCallback((): boolean | void => {
    if (phone) return false;
    setWanted((was) => {
      write(!was);
      return !was;
    });
  }, [phone]);
  return { on, toggle };
}
