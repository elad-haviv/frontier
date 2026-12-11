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

/** What a tool shows at the map's top: its options, the Turn bar, or a finder's bar. */
const TOP_ROW = ":scope > :is(.map-hint:not(.map-said), .turn-bar, .find-bar)";
/** The room kept between the floating bars, in pixels. */
const GAP = 12;

/**
 * In focus mode a tool's options sit level with the floating map bar, in the room between the
 * tool rail and that bar: centred over the map when they fit there, moved left when the bar is in
 * the way, and down below the bar only when the room is too narrow for them. The choice goes on
 * the map page as `data-focus-top` ("level" or "below") and `--focus-shift`, for styles.css.
 */
export function useFocusTopRow(on: boolean) {
  return useCallback(
    (page: HTMLDivElement | null) => {
      if (!on || !page) return;
      const sizes = new ResizeObserver(() => place());
      // Tools come and go, and their options change, as the map is edited.
      const kids = new MutationObserver(() => {
        watch();
        place();
      });
      const watch = () => {
        sizes.disconnect();
        const frame = page.querySelector(":scope > .map-frame");
        const bar = page.querySelector(":scope > .map-bar");
        const rail = page.querySelector(":scope > .map-rail");
        for (const el of [page, frame, bar, rail]) if (el) sizes.observe(el);
        if (!frame) return;
        kids.observe(frame, { childList: true });
        for (const el of frame.querySelectorAll(TOP_ROW)) sizes.observe(el);
      };
      const place = () => {
        const frame = page.querySelector<HTMLElement>(":scope > .map-frame");
        if (!frame) return;
        const f = frame.getBoundingClientRect();
        const bar = page.querySelector(":scope > .map-bar")?.getBoundingClientRect();
        const rail = page.querySelector(":scope > .map-rail")?.getBoundingClientRect();
        const from = Math.max(0, rail ? rail.right - f.left : 0) + GAP;
        const to = (bar ? bar.left - f.left : f.width) - GAP;
        let level = true;
        let shift = 0;
        for (const el of frame.querySelectorAll<HTMLElement>(TOP_ROW)) {
          const width = el.offsetWidth;
          if (el.matches(".find-bar")) {
            // A finder's bar starts beside the rail and does not move.
            if (el.getBoundingClientRect().left - f.left + width > to) level = false;
          } else if (width > to - from) {
            level = false;
          } else {
            shift = Math.min(shift, to - (f.width + width) / 2);
          }
        }
        page.dataset.focusTop = level ? "level" : "below";
        page.style.setProperty("--focus-shift", `${Math.round(shift)}px`);
      };
      kids.observe(page, { childList: true });
      watch();
      place();
      return () => {
        kids.disconnect();
        sizes.disconnect();
        page.removeAttribute("data-focus-top");
        page.style.removeProperty("--focus-shift");
      };
    },
    [on],
  );
}
