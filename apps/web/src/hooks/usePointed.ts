import { type PointerEvent, type FocusEvent, useEffect, useRef } from "react";

/** How long a row is pointed at before it lights what it stands for: passing over lights nothing. */
const REST_MS = 80;

/**
 * For the rows of a list that stand for something drawn elsewhere: `onPoint` hears the row a mouse
 * rests on, or that the keyboard is on, and null at once when it leaves (stage 84).
 */
export function usePointed<T>(onPoint: ((id: T | null) => void) | undefined) {
  const live = useRef(onPoint);
  live.current = onPoint;
  const timer = useRef(0);
  const on = useRef(false);

  const point = (id: T) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      on.current = true;
      live.current?.(id);
    }, REST_MS);
  };
  const leave = () => {
    window.clearTimeout(timer.current);
    if (on.current) live.current?.(null);
    on.current = false;
  };
  useEffect(() => leave, []);

  return {
    point,
    leave,
    /** What a row gets. */
    row: (id: T) => ({
      onPointerEnter: (e: PointerEvent) => {
        if (e.pointerType === "mouse") point(id);
      },
      onPointerLeave: leave,
      onFocus: (e: FocusEvent) => {
        if (e.target === e.currentTarget && e.currentTarget.matches(":focus-visible")) point(id);
      },
      onBlur: leave,
    }),
  };
}
