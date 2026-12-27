/**
 * The spark's question goes with the writer (stage 84): from the card on Home to the box above the
 * text, when the editor is there soon enough for the eye to follow it.
 */
import { animate, byKey, MOTION } from "../motion.ts";

/** Later than this the eye has let go of it. */
const SOON_MS = 400;
const TRAVEL_MS = 240;

let left: { x: number; y: number; size: number; at: number } | null = null;

const sizeOf = (el: Element) => parseFloat(getComputedStyle(el).fontSize) || 16;

/** The button was pressed: where the question is now. */
export function sparkLeaves(): void {
  const el = document.getElementById("spark-q");
  if (!el) return;
  const { left: x, top: y } = el.getBoundingClientRect();
  left = { x, y, size: sizeOf(el), at: performance.now() };
}

/** The question is on its new page: it comes from its old place, or on a phone fades in. */
export function sparkArrives(el: HTMLElement): void {
  const from = left;
  left = null;
  if (!from || byKey() || performance.now() - from.at > SOON_MS) return;
  if (window.innerWidth < 760) {
    animate(el, [{ opacity: 0 }, { opacity: 1 }], MOTION.exit);
    return;
  }
  const to = el.getBoundingClientRect();
  const scale = from.size / sizeOf(el);
  animate(
    el,
    [
      {
        transformOrigin: "0 0",
        transform: `translate(${from.x - to.left}px, ${from.y - to.top}px) scale(${scale})`,
      },
      { transformOrigin: "0 0", transform: "none" },
    ],
    TRAVEL_MS,
  );
}
