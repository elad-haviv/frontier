/**
 * The small DOM chores of picking a point on the map: on a phone the map can be out of sight when
 * picking starts (the panel is above it), so it is scrolled into view; when a point is set, the field
 * it filled is scrolled to and lit for a moment; when picking ends without a point, the button that
 * began it gets the focus back.
 */

/** Brings the map into view if less than most of it is on the screen. */
export function showMap(): void {
  const el = document.querySelector<HTMLElement>(".ww-map");
  if (!el) return;
  const r = el.getBoundingClientRect();
  const visible = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
  if (visible >= 0.8 * r.height) return;
  el.scrollIntoView({ block: "start", behavior: reduceMotion() ? "auto" : "smooth" });
}

const reduceMotion = (): boolean =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Scrolls to a field of the panel (marked `data-pickfield`) and lights it for a moment. */
export function flashField(which: string): void {
  window.requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(`[data-pickfield="${which}"]`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight)
      el.scrollIntoView({ block: "center", behavior: reduceMotion() ? "auto" : "smooth" });
    el.classList.remove("st-flash");
    // Restarting the animation needs a reflow between removing and adding the class.
    void el.offsetWidth;
    el.classList.add("st-flash");
    window.setTimeout(() => el.classList.remove("st-flash"), 1500);
  });
}

/** Puts the focus back on the button that began picking. */
export function focusPickButton(which: string): void {
  window.requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(`[data-pickbtn="${which}"]`)?.focus();
  });
}
