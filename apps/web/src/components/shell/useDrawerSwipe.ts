import { useEffect, useRef, useState } from "react";
import { isDraggingRow } from "../../hooks/useDragOrder.ts";
import { overlayOpen } from "../overlay.ts";

/** From this close to the left edge a swipe to the right opens the drawer over anything. */
export const EDGE = 32;
/** How far a finger moves before we know whether it is a swipe across or a scroll. */
const SLOP = 10;
/** A flick at least this fast (px per ms) opens or closes the drawer however far it came. */
const FLICK = 0.4;
/** How long the drawer takes to settle open or shut after the finger lifts. */
const SETTLE_MS = 180;

/**
 * Whether a swipe that starts on this element should be left to it: a map, graph or timeline
 * that takes its own touches, a field, or a row that can still scroll to the left. Only the
 * strip along the left edge opens the drawer from there.
 */
export function ownsSwipe(target: Element | null, stop: Element | null = null): boolean {
  for (let el = target; el && el !== stop; el = el.parentElement) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return true;
    if (el instanceof HTMLElement && el.isContentEditable) return true;
    const style = getComputedStyle(el);
    // Only "none" says the element takes the touches itself: the shell's resizable panels say
    // "pan-y" all over the page.
    if (style.touchAction === "none") return true;
    if (
      (style.overflowX === "auto" || style.overflowX === "scroll") &&
      el.scrollWidth > el.clientWidth &&
      el.scrollLeft > 0
    ) {
      return true;
    }
  }
  return false;
}

interface Gesture {
  id: number;
  x0: number;
  y0: number;
  /** Opening from the page, or closing from the drawer. */
  mode: "open" | "close";
  committed: boolean;
  width: number;
  /** How much of the drawer shows, 0 to width. */
  shown: number;
  lastX: number;
  lastT: number;
  /** The finger's speed across, px per ms, right positive. */
  speed: number;
  /** It started in the strip along the left edge, where the drawer comes first. */
  edge: boolean;
}

const drawerEl = () => document.querySelector<HTMLElement>(".drawer:not([inert])");
const scrimEl = () => document.querySelector<HTMLElement>(".scrim:not([inert])");

/** Puts the drawer where the finger has it, and the page's dimming to match. */
function place(shown: number, width: number, settle: boolean) {
  const drawer = drawerEl();
  const scrim = scrimEl();
  const transition = settle ? `transform ${SETTLE_MS}ms ease, opacity ${SETTLE_MS}ms ease` : "none";
  if (drawer) {
    drawer.style.transition = settle ? `transform ${SETTLE_MS}ms ease` : "none";
    drawer.style.transform = `translateX(${shown - width}px)`;
  }
  if (scrim) {
    scrim.style.transition = transition;
    scrim.style.opacity = String(width > 0 ? shown / width : 1);
  }
}

/**
 * Ends the settling slide. The drawer keeps the place it settled in (open), which is where its
 * stylesheet has it too, until it closes.
 */
function release() {
  for (const el of [drawerEl(), scrimEl()]) if (el) el.style.transition = "";
}

/**
 * The phone's drawer follows the finger: a swipe to the right opens it (from anywhere on an
 * ordinary page, or from the left edge over a map), and a swipe to the left on it or on the dimmed
 * page closes it. Returns whether a finger is holding the drawer, so it skips its slide-in.
 */
export function useDrawerSwipe({
  enabled,
  open,
  onOpen,
  onClose,
}: {
  enabled: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}): boolean {
  const [pulling, setPulling] = useState(false);
  const live = useRef({ enabled, open, onOpen, onClose });
  live.current = { enabled, open, onOpen, onClose };

  useEffect(() => {
    if (!enabled) return;
    let g: Gesture | null = null;
    let timer = 0;
    const touchOf = (e: TouchEvent, id: number) =>
      Array.from(e.changedTouches).find((t) => t.identifier === id);

    const start = (e: TouchEvent) => {
      if (g?.committed) return;
      g = null;
      if (e.touches.length !== 1) return;
      const t = e.touches[0]!;
      const target = e.target instanceof Element ? e.target : null;
      const { open } = live.current;
      let mode: Gesture["mode"];
      if (open) {
        if (!target?.closest(".drawer, .scrim")) return;
        // Something open over the drawer, such as a menu, keeps its own touches.
        if (target.closest(".drawer [role=menu]")) return;
        mode = "close";
      } else {
        if (overlayOpen() || target?.closest("[role=dialog], .bottom-sheet, .sheet")) return;
        if (t.clientX > EDGE && ownsSwipe(target)) return;
        mode = "open";
      }
      const width = drawerEl()?.offsetWidth ?? Math.min(320, window.innerWidth * 0.86);
      g = {
        id: t.identifier,
        x0: t.clientX,
        y0: t.clientY,
        mode,
        committed: false,
        width,
        shown: mode === "open" ? 0 : width,
        lastX: t.clientX,
        lastT: e.timeStamp,
        speed: 0,
        edge: mode === "open" && t.clientX <= EDGE,
      };
    };

    const move = (e: TouchEvent) => {
      if (!g) return;
      const t = touchOf(e, g.id);
      if (!t) return;
      // A pinned row picked up under the finger is being put in order.
      if (!g.committed && isDraggingRow()) {
        g = null;
        return;
      }
      if (e.touches.length > 1) {
        if (g.committed) settle(e);
        g = null;
        return;
      }
      const dx = t.clientX - g.x0;
      const dy = t.clientY - g.y0;
      if (!g.committed) {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
        const across = Math.abs(dx) > Math.abs(dy) * 1.3;
        const right = g.mode === "open" ? dx > 0 : dx < 0;
        if (!across || !right) {
          g = null;
          return;
        }
        g.committed = true;
        // Text the finger started on is not being picked.
        window.getSelection()?.removeAllRanges();
        if (g.mode === "open") {
          window.clearTimeout(timer);
          setPulling(true);
          live.current.onOpen();
        }
      }
      if (e.cancelable) e.preventDefault();
      const el = drawerEl();
      if (el) g.width = el.offsetWidth;
      const base = g.mode === "open" ? 0 : g.width;
      // The drawer starts moving from where the finger was when it was known to be a swipe.
      const travel = dx - Math.sign(dx) * SLOP;
      g.shown = Math.max(0, Math.min(g.width, base + travel));
      const dt = e.timeStamp - g.lastT;
      if (dt > 0) g.speed = 0.7 * ((t.clientX - g.lastX) / dt) + 0.3 * g.speed;
      g.lastX = t.clientX;
      g.lastT = e.timeStamp;
      place(g.shown, g.width, false);
    };

    const settle = (e: TouchEvent) => {
      const gesture = g;
      g = null;
      if (!gesture?.committed) return;
      if (e.cancelable) e.preventDefault();
      const flick = Math.abs(gesture.speed) >= FLICK;
      const stayOpen = flick ? gesture.speed > 0 : gesture.shown > gesture.width / 2;
      place(stayOpen ? gesture.width : 0, gesture.width, true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        release();
        setPulling(false);
        if (!stayOpen) live.current.onClose();
      }, SETTLE_MS);
    };

    const end = (e: TouchEvent) => {
      if (!g) return;
      if (!touchOf(e, g.id)) return;
      settle(e);
    };

    // While the drawer is being pulled, a map or canvas under the finger hears nothing more; from
    // the edge strip it hears no moves at all, since a pointer's move comes before its touch's.
    const swallow = (e: PointerEvent) => {
      if ((g?.committed || g?.edge) && e.pointerType === "touch") e.stopPropagation();
    };

    const capture = { capture: true, passive: false } as const;
    window.addEventListener("touchstart", start, { capture: true, passive: true });
    window.addEventListener("touchmove", move, capture);
    window.addEventListener("touchend", end, capture);
    window.addEventListener("touchcancel", end, capture);
    window.addEventListener("pointermove", swallow, true);
    return () => {
      window.removeEventListener("touchstart", start, true);
      window.removeEventListener("touchmove", move, true);
      window.removeEventListener("touchend", end, true);
      window.removeEventListener("touchcancel", end, true);
      window.removeEventListener("pointermove", swallow, true);
      window.clearTimeout(timer);
      if (g?.committed) release();
      g = null;
      setPulling(false);
    };
  }, [enabled]);

  return pulling;
}
