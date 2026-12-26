import { type MouseEvent, type PointerEvent, useEffect, useRef } from "react";

/** How long a press on a phone's card lasts before it selects. */
const LONG_PRESS_MS = 450;

/**
 * A long press on a phone's card, which selects it and starts selecting. The handlers go on the
 * card or on a list of cards; `item` finds the card pressed, and a press on something in `except`
 * is not one. The card is marked `data-pressed`, so that the click that ends the press can be told
 * from a tap. Moving the finger, as in a scroll, cancels it.
 */
export function useLongPress(
  onPress: (card: HTMLElement) => void,
  on: boolean,
  item: string,
  except: string,
) {
  const timer = useRef<number | undefined>(undefined);
  const start = useRef<[number, number] | null>(null);
  const latest = useRef(onPress);
  latest.current = onPress;
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!on) return {};
  const cancel = () => {
    window.clearTimeout(timer.current);
    start.current = null;
  };
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const target = e.target as Element;
      const card = target.closest<HTMLElement>(item);
      if (!card || target.closest(except)) return;
      start.current = [e.clientX, e.clientY];
      delete card.dataset.pressed;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        card.dataset.pressed = "1";
        latest.current(card);
      }, LONG_PRESS_MS);
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const at = start.current;
      if (at && Math.hypot(e.clientX - at[0], e.clientY - at[1]) > 8) cancel();
    },
    onContextMenu: (e: MouseEvent<HTMLElement>) => e.preventDefault(),
  };
}
