import { type Ref, useEffect, useRef, useState } from "react";
import { animate, MOTION } from "../motion.ts";

/** How far a mouse moves with its button down before the row is picked up rather than clicked. */
const MOUSE_SLOP = 5;
/** How long a finger rests on a row to pick it up; a finger that moves sooner is scrolling. */
const HOLD_MS = 350;
const TOUCH_SLOP = 8;
/** Within this many pixels of the scrolled area's edge, a held row scrolls it. */
const SCROLL_EDGE = 28;
const SCROLL_STEP = 6;

/** Where a row is, from the top of its list. */
export interface RowBox {
  top: number;
  bottom: number;
}

/** `dy` held to where the row stays inside its list. */
export function clampShift(boxes: readonly RowBox[], from: number, dy: number): number {
  const row = boxes[from]!;
  return Math.max(boxes[0]!.top - row.top, Math.min(boxes.at(-1)!.bottom - row.bottom, dy));
}

/** The place a row lands in when it is dropped `dy` pixels from its own. */
export function placeAt(boxes: readonly RowBox[], from: number, dy: number): number {
  const row = boxes[from]!;
  let to = from;
  boxes.forEach((box, i) => {
    const middle = (box.top + box.bottom) / 2;
    if (i < from && row.top + dy < middle) to--;
    if (i > from && row.bottom + dy > middle) to++;
  });
  return to;
}

/** `list` with the item at `from` moved to `to`. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

let held = false;
/** Whether a row is being dragged, so that swipes under the same finger leave it alone. */
export const isDraggingRow = (): boolean => held;

function scrollerOf(el: Element): Element {
  for (let up = el.parentElement; up; up = up.parentElement) {
    const { overflowY } = getComputedStyle(up);
    if ((overflowY === "auto" || overflowY === "scroll") && up.scrollHeight > up.clientHeight) {
      return up;
    }
  }
  return document.scrollingElement ?? document.documentElement;
}

/**
 * Lets the rows of a list be dragged into another order: with a mouse at once, with a finger after
 * a short hold (so the list still scrolls), and with Alt and the up and down arrows. The list's
 * children are the rows, one for each of `keys` in the same order. Buttons in a row keep their
 * presses. Give the list the returned `ref` and the class "drag-order" (styles.css).
 */
export function useDragOrder(
  keys: readonly string[],
  onOrder: (keys: string[]) => void,
): Ref<HTMLUListElement> {
  const [list, setList] = useState<HTMLUListElement | null>(null);
  const live = useRef({ keys, onOrder });
  live.current = { keys, onOrder };
  // Another set of rows, such as one unpinned on another device, ends a drag that is under way.
  const rowsAre = keys.join("\n");

  useEffect(() => {
    if (!list) return;
    let press: { id: number; touch: boolean; from: number; x: number; y: number } | null = null;
    let timer = 0;
    /** The row put down last, on its way to its place; picking a row up ends it. */
    let settling: Animation | null = null;
    let drag: {
      rows: HTMLElement[];
      boxes: RowBox[];
      from: number;
      to: number;
      startY: number;
      y: number;
      listTop: number;
      scroller: Element;
      frame: number;
    } | null = null;

    const draw = () => {
      if (!drag) return;
      const { rows, boxes, from } = drag;
      const scrolled = drag.listTop - list.getBoundingClientRect().top;
      const dy = clampShift(boxes, from, drag.y - drag.startY + scrolled);
      const to = (drag.to = placeAt(boxes, from, dy));
      const gap = boxes.length > 1 ? boxes[1]!.top - boxes[0]!.bottom : 0;
      const room = boxes[from]!.bottom - boxes[from]!.top + gap;
      rows.forEach((row, i) => {
        const shift =
          i === from ? dy : i > from && i <= to ? -room : i < from && i >= to ? room : 0;
        row.style.transform = shift ? `translateY(${shift}px)` : "";
      });
    };

    /** Scrolls while the row is held at the edge of what can be seen. */
    const scroll = () => {
      if (!drag) return;
      const { scroller, y } = drag;
      const page = scroller === document.scrollingElement;
      const box = scroller.getBoundingClientRect();
      const top = page ? 0 : box.top;
      const bottom = page ? window.innerHeight : box.bottom;
      // Only while there are rows out of sight that way; the page past the list stays put.
      const rows = list.getBoundingClientRect();
      // A short scrolled area keeps a middle where the row can be put down.
      const edge = Math.min(SCROLL_EDGE, (bottom - top) / 4);
      const by =
        y < top + edge && rows.top < top
          ? -SCROLL_STEP
          : y > bottom - edge && rows.bottom > bottom
            ? SCROLL_STEP
            : 0;
      if (by) {
        scroller.scrollTop += by;
        draw();
      }
      drag.frame = requestAnimationFrame(scroll);
    };

    const lift = (y: number) => {
      if (!press || drag) return;
      settling?.cancel();
      const rows = [...list.children] as HTMLElement[];
      const listTop = list.getBoundingClientRect().top;
      const boxes = rows.map((row) => {
        const box = row.getBoundingClientRect();
        return { top: box.top - listTop, bottom: box.bottom - listTop };
      });
      const { from } = press;
      const scroller = scrollerOf(list);
      drag = { rows, boxes, from, to: from, startY: press.y, y, listTop, scroller, frame: 0 };
      held = true;
      list.classList.add("is-ordering");
      rows[from]!.classList.add("is-held");
      draw();
      drag.frame = requestAnimationFrame(scroll);
    };

    /** Puts the page back as it was; the new order, if any, is drawn by the list itself. */
    const finish = () => {
      window.clearTimeout(timer);
      press = null;
      if (!drag) return;
      const row = drag.rows[drag.from]!;
      const { top } = row.getBoundingClientRect();
      // Before the next picture, once the list has drawn its new order.
      requestAnimationFrame(() => {
        if (drag || !row.isConnected) return;
        const by = top - row.getBoundingClientRect().top;
        if (Math.abs(by) < 1) return;
        settling = animate(
          row,
          [{ transform: `translateY(${by}px)` }, { transform: "none" }],
          MOTION.exit,
        );
      });
      cancelAnimationFrame(drag.frame);
      list.classList.remove("is-ordering");
      for (const row of drag.rows) {
        row.classList.remove("is-held");
        row.style.transform = "";
      }
      drag = null;
      held = false;
    };

    const down = (e: PointerEvent) => {
      if (press) {
        // A second finger is a pinch or a slip, not a drag.
        finish();
        return;
      }
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const target = e.target as Element;
      if (target.closest("button")) return;
      const from = [...list.children].findIndex((row) => row.contains(target));
      if (from < 0 || list.children.length < 2) return;
      const touch = e.pointerType !== "mouse";
      press = { id: e.pointerId, touch, from, x: e.clientX, y: e.clientY };
      if (touch) timer = window.setTimeout(() => lift(e.clientY), HOLD_MS);
    };

    const move = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.id) return;
      if (drag) {
        drag.y = e.clientY;
        draw();
        return;
      }
      const far = Math.hypot(e.clientX - press.x, e.clientY - press.y);
      if (press.touch) {
        if (far > TOUCH_SLOP) finish();
      } else if (far > MOUSE_SLOP) lift(e.clientY);
    };

    const up = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.id) return;
      if (!drag) {
        finish();
        return;
      }
      const { from, to } = drag;
      finish();
      // The press that dragged the row does not also open it.
      const noClick = (click: MouseEvent) => {
        click.preventDefault();
        click.stopPropagation();
      };
      window.addEventListener("click", noClick, true);
      window.setTimeout(() => window.removeEventListener("click", noClick, true), 0);
      const { keys, onOrder } = live.current;
      if (to !== from) onOrder(moved(keys, from, to));
    };

    const cancel = (e: PointerEvent) => {
      if (press && e.pointerId === press.id) finish();
    };
    /** While a row is held, the finger neither scrolls the page nor clicks as it lifts. */
    const hold = (e: TouchEvent) => {
      if (held && e.cancelable) e.preventDefault();
    };
    /** A long press picks the row up; it does not open the browser's menu for the link. */
    const menu = (e: Event) => {
      if (press?.touch) e.preventDefault();
    };
    const noNativeDrag = (e: Event) => e.preventDefault();

    const key = (e: KeyboardEvent) => {
      if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      const from = [...list.children].findIndex((row) => row.contains(e.target as Element));
      if (from < 0) return;
      e.preventDefault();
      const { keys, onOrder } = live.current;
      const to = from + (e.key === "ArrowUp" ? -1 : 1);
      if (drag || to < 0 || to >= keys.length) return;
      const focused = document.activeElement;
      onOrder(moved(keys, from, to));
      // Moving the row in the page can take the focus off it.
      requestAnimationFrame(() => {
        if (focused instanceof HTMLElement && focused.isConnected) focused.focus();
      });
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !drag) return;
      e.preventDefault();
      e.stopPropagation();
      finish();
    };

    const active = { passive: false } as const;
    list.addEventListener("pointerdown", down);
    list.addEventListener("touchmove", hold, active);
    list.addEventListener("touchend", hold, active);
    list.addEventListener("contextmenu", menu);
    list.addEventListener("dragstart", noNativeDrag);
    list.addEventListener("keydown", key);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", escape, true);
    return () => {
      finish();
      list.removeEventListener("pointerdown", down);
      list.removeEventListener("touchmove", hold);
      list.removeEventListener("touchend", hold);
      list.removeEventListener("contextmenu", menu);
      list.removeEventListener("dragstart", noNativeDrag);
      list.removeEventListener("keydown", key);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", escape, true);
    };
  }, [list, rowsAre]);

  return setList;
}
