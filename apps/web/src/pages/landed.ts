/** How long the wash stays on a heading: held, then faded; the same time where nothing may move. */
const WASH_MS = 1200;
const STILL_MS = 2000;

let end: (() => void) | null = null;

/**
 * "You landed here" (stage 84): a link that names a heading washes it with colour for a moment and
 * gives it the focus, so that both the eye and Tab go on from there.
 */
export function landOn(heading: HTMLElement): void {
  leaveLanding();
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  heading.classList.add("is-landed");
  const timer = window.setTimeout(leaveLanding, still ? STILL_MS : WASH_MS);
  end = () => {
    window.clearTimeout(timer);
    heading.classList.remove("is-landed");
  };
}

/** Takes the wash away at once. */
export function leaveLanding(): void {
  end?.();
  end = null;
}
