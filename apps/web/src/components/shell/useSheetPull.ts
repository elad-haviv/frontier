import {
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { isStill, MOTION } from "../../motion.ts";

/** How far a finger moves before we know whether it pulls the sheet or moves along the tabs. */
const SLOP = 6;
/** A flick at least this fast (px per ms) goes to the next stop however far it came. */
const FLICK = 0.4;
/** A finger that rested this long before lifting did not flick. */
const REST_MS = 80;
/** The class of a sheet that fills the screen; its size is the stylesheet's. */
const FULL = "is-full";
/** The most of the room a half-open sheet takes, as in RightBar.css. */
const HALF = { px: 448, share: 0.42 };

export type SheetStop = "hidden" | "half" | "full";

/**
 * Where a sheet let go of at `shown` px goes: to the nearest stop, or with a flick (`speed` in px
 * per ms, up positive) to the next one that way.
 */
export function stopFor(shown: number, half: number, full: number, speed: number): SheetStop {
  if (speed >= FLICK) return shown < half ? "half" : "full";
  if (speed <= -FLICK) return shown > half ? "half" : "hidden";
  if (shown < half / 2) return "hidden";
  return shown < (half + full) / 2 ? "half" : "full";
}

/**
 * Where the top of the open bottom sheet rests on the screen, not counting its sliding in; null
 * without one. A sheet that fills the screen counts as half open, which is how the page under it
 * is next seen.
 */
export function sheetTop(): number | null {
  const el = document.querySelector<HTMLElement>(".bottom-sheet:not([inert])");
  if (!el) return null;
  const foot = footOf(el);
  const height = el.classList.contains(FULL)
    ? Math.min(HALF.px, foot * HALF.share)
    : el.offsetHeight;
  return foot - height;
}

/** Where the sheet's foot stands on the screen. */
const footOf = (el: HTMLElement) =>
  window.innerHeight - (parseFloat(getComputedStyle(el).bottom) || 0);

function clear(el: HTMLElement) {
  for (const name of ["height", "max-height", "transform", "transition", "--pull"]) {
    el.style.removeProperty(name);
  }
}

/** The heights the sheet has half open and filling the screen, read without anything drawn. */
function measure(el: HTMLElement): { half: number; full: number } {
  const inline = el.style.cssText;
  const was = el.classList.contains(FULL);
  clear(el);
  el.classList.remove(FULL);
  const half = el.offsetHeight;
  el.classList.add(FULL);
  const full = el.offsetHeight;
  el.classList.toggle(FULL, was);
  el.style.cssText = inline;
  return { half, full: Math.max(half, full) };
}

/** Draws the sheet with `shown` px of it in view: taller above its half height, lower below it. */
function place(el: HTMLElement, shown: number, half: number, full: number) {
  el.style.maxHeight = "none";
  el.style.height = `${Math.max(shown, half)}px`;
  el.style.transform = `translateY(${Math.max(0, half - shown)}px)`;
  const pull = full > half ? (shown - half) / (full - half) : 0;
  el.style.setProperty("--pull", String(Math.max(0, Math.min(1, pull))));
}

interface Pull {
  id: number;
  x0: number;
  y0: number;
  committed: boolean;
  /** How much of the sheet was in view when the pull began, and is now. */
  from: number;
  shown: number;
  half: number;
  full: number;
  lastY: number;
  lastT: number;
  /** The finger's speed, px per ms, up positive. */
  speed: number;
}

/**
 * The phone's bottom sheet follows a finger on its head: up to fill the screen, back down to half,
 * and further down to put it away. `toggle` goes between half and full without a pull.
 */
export function useSheetPull(ref: RefObject<HTMLElement | null>, onHide: () => void) {
  const [full, setFull] = useState(false);
  const pull = useRef<Pull | null>(null);
  const timer = useRef(0);
  /** When a pull ended: the click that may follow it on a tab is not a press. */
  const ended = useRef(-Infinity);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const settle = useCallback((el: HTMLElement, to: "half" | "full", height: number) => {
    window.clearTimeout(timer.current);
    setFull(to === "full");
    if (isStill()) return clear(el);
    // The place it starts from is drawn before it moves.
    void el.offsetHeight;
    el.style.transition = ["height", "transform", "padding-top", "border-radius"]
      .map((p) => `${p} ${MOTION.base}ms ease`)
      .join(", ");
    el.style.height = `${height}px`;
    el.style.transform = "translateY(0)";
    el.style.setProperty("--pull", to === "full" ? "1" : "0");
    timer.current = window.setTimeout(() => clear(el), MOTION.base + 20);
  }, []);

  const toggle = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const size = measure(el);
    place(el, full ? size.full : size.half, size.half, size.full);
    settle(el, full ? "half" : "full", full ? size.half : size.full);
  }, [ref, full, settle]);

  const finish = (e: PointerEvent, cancelled: boolean) => {
    const p = pull.current;
    if (!p || e.pointerId !== p.id) return;
    pull.current = null;
    const el = ref.current;
    if (!p.committed || !el) return;
    ended.current = e.timeStamp;
    const speed = cancelled || e.timeStamp - p.lastT > REST_MS ? 0 : p.speed;
    const to = stopFor(p.shown, p.half, p.full, speed);
    // It leaves from where the finger let go of it (useLeave).
    if (to === "hidden") onHide();
    else settle(el, to, p[to]);
  };

  const head = {
    onPointerDown: (e: PointerEvent) => {
      if (!e.isPrimary || e.button !== 0) return;
      pull.current = {
        id: e.pointerId,
        x0: e.clientX,
        y0: e.clientY,
        committed: false,
        from: 0,
        shown: 0,
        half: 0,
        full: 0,
        lastY: e.clientY,
        lastT: e.timeStamp,
        speed: 0,
      };
    },
    onPointerMove: (e: PointerEvent) => {
      const p = pull.current;
      const el = ref.current;
      if (!p || !el || e.pointerId !== p.id) return;
      const up = p.y0 - e.clientY;
      if (!p.committed) {
        const across = Math.abs(e.clientX - p.x0);
        if (Math.abs(up) < SLOP && across < SLOP) return;
        if (across > Math.abs(up)) {
          pull.current = null;
          return;
        }
        p.committed = true;
        // Caught while still settling, it goes on from where it is.
        p.from = footOf(el) - el.getBoundingClientRect().top;
        window.clearTimeout(timer.current);
        Object.assign(p, measure(el));
        el.style.transition = "none";
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      // It starts moving from where the finger was when it was known to be a pull.
      p.shown = Math.max(0, Math.min(p.full, p.from + up - Math.sign(up) * SLOP));
      const dt = e.timeStamp - p.lastT;
      if (dt > 0) p.speed = 0.7 * ((p.lastY - e.clientY) / dt) + 0.3 * p.speed;
      p.lastY = e.clientY;
      p.lastT = e.timeStamp;
      place(el, p.shown, p.half, p.full);
    },
    onPointerUp: (e: PointerEvent) => finish(e, false),
    onPointerCancel: (e: PointerEvent) => finish(e, true),
    onClickCapture: (e: MouseEvent) => {
      if (e.timeStamp - ended.current > 100) return;
      e.preventDefault();
      e.stopPropagation();
    },
  };

  return { full, toggle, head };
}
