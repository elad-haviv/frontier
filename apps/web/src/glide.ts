/**
 * One camera glide for the maps, the graph, Trees and chronicles (stage 84): when the app moves a
 * view by itself, the view travels there so the eye can follow. A press or the wheel on the
 * surface stops it where it is; from the keyboard, and with less motion asked for, it is instant.
 */
import { byKey, isStill } from "./motion.ts";

/** Between the shortest and the longest, by how far the picture moves on the screen. */
export const glideTime = (pixels: number): number => Math.min(320, 220 + pixels / 10);

/** A glide longer than this many screens would only blur: the view jumps instead. */
const FAR = 2;

const ease = (t: number) => 1 - (1 - t) ** 3;

/**
 * Calls `step` with 0 to 1, eased, once a frame. Returns what stops it where it is. Where nothing
 * should move it calls `step(1)` at once.
 */
export function glide(surface: Element | null, ms: number, step: (t: number) => void): () => void {
  if (ms <= 0 || byKey() || isStill() || document.hidden) {
    step(1);
    return () => undefined;
  }
  let frame = 0;
  let from: number | null = null;
  const stop = () => {
    cancelAnimationFrame(frame);
    surface?.removeEventListener("pointerdown", stop, true);
    surface?.removeEventListener("wheel", stop, true);
  };
  const tick = (now: number) => {
    from ??= now;
    const t = Math.min(1, (now - from) / ms);
    if (t === 1) stop();
    else frame = requestAnimationFrame(tick);
    step(t === 1 ? 1 : ease(t));
  };
  surface?.addEventListener("pointerdown", stop, true);
  surface?.addEventListener("wheel", stop, { capture: true, passive: true });
  frame = requestAnimationFrame(tick);
  return stop;
}

/** A view as a middle and a zoom, in screen pixels for each unit. */
export interface Camera {
  x: number;
  y: number;
  k: number;
}

/**
 * The way between two cameras: `at(t)` for 0 to 1, and how long it takes; 0 where it is too far to
 * follow. When the zoom changes too, one point of the picture keeps still, so nothing swings.
 */
export function between(
  a: Camera,
  b: Camera,
  width: number,
  height: number,
): { ms: number; at: (t: number) => Camera } {
  const pixels = Math.hypot(b.x - a.x, b.y - a.y) * Math.min(a.k, b.k);
  const zooms = Math.abs(Math.log(b.k / a.k));
  const still = pixels < 0.5 && zooms < 0.001;
  const far = pixels > FAR * Math.max(width, height) || zooms > Math.log(16);
  return {
    ms: still || far ? 0 : glideTime(Math.max(pixels, zooms * 400)),
    at(t) {
      if (t >= 1) return b;
      const k = a.k * (b.k / a.k) ** t;
      const s = zooms < 0.01 ? t : (1 / k - 1 / a.k) / (1 / b.k - 1 / a.k);
      return { x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s, k };
    },
  };
}

/** Whether a point is well inside a box of this size, so that there is no need to move to it. */
export const inView = (x: number, y: number, width: number, height: number): boolean => {
  const mx = Math.min(80, width * 0.15);
  const my = Math.min(80, height * 0.15);
  return x >= mx && x <= width - mx && y >= my && y <= height - my;
};
