/**
 * The app's motion (stage 84): one set of speeds, the same as the `--motion-*` lengths in
 * styles.css, and nothing moves for someone who asked their device for less motion.
 */
import { type RefObject, useLayoutEffect } from "react";

/** In milliseconds: a press or a lift; something arriving; leaving; something large or rare. */
export const MOTION = { quick: 100, base: 180, exit: 120, slow: 260 } as const;
export const EASE_OUT = "cubic-bezier(0.2, 0, 0, 1)";
export const EASE_IN = "cubic-bezier(0.4, 0, 1, 1)";

/** The most elements a leaving copy may hold. */
const MOST_COPIED = 1500;

/** Whether the person asked for less motion. */
export const isStill = (): boolean =>
  typeof window === "undefined" ||
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

let keyed = false;
if (typeof window !== "undefined") {
  window.addEventListener("keydown", () => (keyed = true), true);
  window.addEventListener("pointerdown", () => (keyed = false), true);
}
/** Whether the last thing done was with the keyboard: what that starts is instant. */
export const byKey = (): boolean => keyed;

/** Animates an element; null when nothing should move, so the caller goes straight to the end. */
export function animate(
  el: Element,
  frames: Keyframe[],
  duration: number,
  options: KeyframeAnimationOptions = {},
): Animation | null {
  if (isStill() || typeof el.animate !== "function") return null;
  return el.animate(frames, { duration, easing: EASE_OUT, ...options });
}

/**
 * Shows an element leaving after it has gone: a copy that nothing can press or read takes its
 * place, plays `frames` and is removed. The page itself has already moved on, so the focus and
 * the next press never wait for it. Called while the element is still in the page, as it goes.
 * Returns the copy, or null when nothing plays.
 */
export function leave(el: HTMLElement, frames: Keyframe[]): HTMLElement | null {
  const parent = el.parentElement;
  if (!parent || !el.isConnected || isStill() || typeof el.animate !== "function") return null;
  // Copying a very long list would cost more than the motion gives.
  const inside = el.getElementsByTagName("*");
  if (inside.length > MOST_COPIED) return null;
  const copy = el.cloneNode(true) as HTMLElement;
  const scrolled = [...inside].map((e) => e.scrollTop);
  for (const e of [copy, ...copy.getElementsByTagName("*")]) {
    e.removeAttribute("id");
    e.removeAttribute("role");
    e.removeAttribute("aria-modal");
  }
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  copy.style.pointerEvents = "none";
  copy.style.animation = "none";
  queueMicrotask(() => {
    // Still there: it did not go after all (React runs effects twice in development).
    if (el.isConnected || !parent.isConnected) return;
    parent.append(copy);
    [...copy.getElementsByTagName("*")].forEach((e, i) => {
      if (scrolled[i]) e.scrollTop = scrolled[i];
    });
    const gone = copy.animate(frames, { duration: MOTION.exit, easing: EASE_IN, fill: "forwards" });
    gone.onfinish = gone.oncancel = () => copy.remove();
  });
  return copy;
}

/** Plays `frames` on a copy of the element when the component that draws it goes away. */
export function useLeave(
  ref: RefObject<HTMLElement | null>,
  frames: Keyframe[],
  /** Asked as it goes: whether to show it leaving. */
  when: () => boolean = () => true,
): void {
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      if (el && when()) leave(el, frames);
    };
  }, []);
}

/** The ways things go: a fade, or back to the side they came from. */
export const LEAVE = {
  fade: [{ opacity: 1 }, { opacity: 0 }],
  left: [{}, { transform: "translateX(-100%)" }],
  aside: [{ opacity: 1 }, { opacity: 0, transform: "translateX(-0.75rem)" }],
  down: [{}, { transform: "translateY(100%)" }],
} satisfies Record<string, Keyframe[]>;
