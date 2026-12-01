/**
 * The map of a site: the town plan in one year, drawn on a canvas. Drag pans, the wheel and a
 * pinch zoom, the arrow keys and plus and minus do the same from the keyboard, and a click picks
 * the object under it (or, while the screen asks for a point, gives that point). North is up.
 */
import {
  type KeyboardEvent as ReactKey,
  type PointerEvent as ReactPointer,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  type P,
  type SiteBuild,
  type SiteLayer,
  type SiteView,
  drawSite,
  pickAt,
  toMetres,
} from "../../../wizard/site/index.ts";
import type { MapPick } from "../mapDraw.ts";

export interface SiteOverlays {
  streets: boolean;
  buildings: boolean;
  labels: boolean;
  ruins: boolean;
}

interface Cam {
  cx: number;
  cy: number;
  /** Pixels to a metre. */
  ppm: number;
}

const ZOOM_MAX_PPM = 16;

export type SitePick = Omit<MapPick, "onPick"> & { onPick: (at: P) => void };

export function SiteMap({
  build,
  view,
  layer,
  overlays,
  names,
  selected,
  onSelect,
  pick,
  fit,
  children,
  label,
}: {
  build: SiteBuild;
  view: SiteView;
  layer: SiteLayer;
  overlays: SiteOverlays;
  names: ReadonlyMap<string, string>;
  selected: string | null;
  onSelect: (id: string | null) => void;
  pick: SitePick | undefined;
  /** A request to fit the town in the view; a new `seq` is a new request. */
  fit: { seq: number } | null;
  children?: ReactNode;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const cam = useRef<Cam>({ cx: 0, cy: 0, ppm: 1 });
  const size = useRef({ w: 0, h: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const pinch = useRef(0);
  const raf = useRef(0);
  const [hover, setHover] = useState<{ x: number; y: number; text: string } | null>(null);
  const fitted = useRef<string>("");

  const half = build.ground.half;
  const minPpm = () => Math.min(size.current.w, size.current.h) / (build.ground.widthM * 1.04);

  const fitTown = () => {
    const { w, h } = size.current;
    if (w < 4 || h < 4) return;
    const r = Math.max(build.plan.ctx.rW, build.sz.rPeak) * 2.7;
    // A map that is mostly sea is framed on the town, not on the middle of the water.
    const seaRich = build.ground.waterShare > 0.35;
    const span = Math.min(
      build.ground.widthM,
      Math.max(seaRich ? build.sz.rPeak * 2.5 : r, 260),
    );
    cam.current = {
      cx: build.plan.ctx.core[0],
      cy: build.plan.ctx.core[1],
      ppm: Math.min(w, h) / span,
    };
    keepIn();
  };
  const keepIn = () => {
    const c = cam.current;
    c.ppm = Math.max(minPpm(), Math.min(ZOOM_MAX_PPM, c.ppm));
    const { w, h } = size.current;
    const hw = w / 2 / c.ppm;
    const hh = h / 2 / c.ppm;
    c.cx = Math.max(-half + Math.min(hw, half), Math.min(half - Math.min(hw, half), c.cx));
    c.cy = Math.max(-half + Math.min(hh, half), Math.min(half - Math.min(hh, half), c.cy));
  };

  const paint = () => {
    const cv = canvas.current;
    if (!cv) return;
    const { w: cssW, h: cssH } = size.current;
    if (cssW < 4 || cssH < 4) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(cssW * dpr);
    const h = Math.round(cssH * dpr);
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const c = cam.current;
    drawSite(
      ctx,
      build,
      view,
      { cx: c.cx, cy: c.cy, ppm: c.ppm, w: cssW, h: cssH },
      { layer, ...overlays, selected, names },
    );
    // A scale bar.
    const m = nice(110 / c.ppm);
    const bw = m * c.ppm;
    const bx = 12;
    const by = cssH - 16;
    ctx.fillStyle = "rgba(247,243,232,0.88)";
    ctx.fillRect(bx - 6, by - 20, bw + 12 + 54, 32);
    ctx.fillStyle = "#2d2a24";
    ctx.fillRect(bx, by, bw, 3);
    ctx.fillRect(bx, by - 4, 2, 8);
    ctx.fillRect(bx + bw - 2, by - 4, 2, 8);
    ctx.font = "600 11px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(m >= 1000 ? `${m / 1000} km` : `${m} m`, bx + bw + 8, by + 3);
    ctx.fillText("N ↑", bx, by - 8);
  };
  const paintRef = useRef(paint);
  paintRef.current = paint;
  const kick = () => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      paintRef.current();
    });
  };
  useEffect(() => {
    kick();
  });

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const measure = () => {
      size.current = { w: el.clientWidth, h: el.clientHeight };
      if (fitted.current !== build.spec.id + build.ground.widthM) {
        fitted.current = build.spec.id + build.ground.widthM;
        fitTown();
      } else keepIn();
      paintRef.current();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf.current);
    };
    // The map is fitted when the site (or its width) changes, and when asked.
  }, [build.spec.id, build.ground.widthM]);
  const fitSeq = fit?.seq;
  useEffect(() => {
    if (fitSeq === undefined) return;
    fitTown();
    kick();
  }, [fitSeq]);

  const cancelPick = pick?.on ? pick.onCancel : undefined;
  useEffect(() => {
    if (!cancelPick) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelPick();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cancelPick]);

  const at = (px: number, py: number): P =>
    toMetres(
      {
        cx: cam.current.cx,
        cy: cam.current.cy,
        ppm: cam.current.ppm,
        w: size.current.w,
        h: size.current.h,
      },
      px,
      py,
    );
  const zoomBy = (f: number, around?: { x: number; y: number }) => {
    const c = cam.current;
    const before = around ? at(around.x, around.y) : null;
    c.ppm = Math.max(minPpm(), Math.min(ZOOM_MAX_PPM, c.ppm * f));
    if (around && before) {
      const { w, h } = size.current;
      c.cx = before[0] - (around.x - w / 2) / c.ppm;
      c.cy = before[1] + (around.y - h / 2) / c.ppm;
    }
    keepIn();
    kick();
  };
  const zoomRef = useRef(zoomBy);
  zoomRef.current = zoomBy;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomRef.current(Math.exp(-e.deltaY * 0.0015), {
        x: e.clientX - r.left,
        y: e.clientY - r.top,
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const pan = (dx: number, dy: number) => {
    const c = cam.current;
    c.cx -= dx / c.ppm;
    c.cy += dy / c.ppm;
    keepIn();
    kick();
  };

  const rectOf = (e: ReactPointer<HTMLDivElement>) => e.currentTarget.getBoundingClientRect();
  const slack = () => 5 / cam.current.ppm;
  const down = (e: ReactPointer<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-nodrag]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinch.current = 0;
    setHover(null);
    press.current =
      pointers.current.size === 1 && e.button === 0
        ? { x: e.clientX, y: e.clientY, moved: false }
        : null;
  };
  const move = (e: ReactPointer<HTMLDivElement>) => {
    const was = pointers.current.get(e.pointerId);
    const r = rectOf(e);
    if (!was) {
      const found = pickAt(view, at(e.clientX - r.left, e.clientY - r.top), slack(), layer);
      const text = found
        ? (names.get(found.o.id) ?? String(found.o.props["name"] ?? found.o.kind))
        : "";
      setHover((old) =>
        found && text ? { x: e.clientX - r.left, y: e.clientY - r.top, text } : old ? null : old,
      );
      return;
    }
    const now = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, now);
    const pr = press.current;
    if (pr && (pointers.current.size > 1 || Math.hypot(now.x - pr.x, now.y - pr.y) > 4))
      pr.moved = true;
    if (pointers.current.size === 1) pan(now.x - was.x, now.y - was.y);
    else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (pinch.current > 0)
        zoomBy(d / pinch.current, { x: (a!.x + b!.x) / 2 - r.left, y: (a!.y + b!.y) / 2 - r.top });
      pinch.current = d;
    }
  };
  const up = (e: ReactPointer<HTMLDivElement>) => {
    const pr = press.current;
    if (pr && pointers.current.has(e.pointerId) && !pr.moved) {
      const r = rectOf(e);
      const p = at(e.clientX - r.left, e.clientY - r.top);
      if (pick?.on) {
        if (Math.abs(p[0]) <= half && Math.abs(p[1]) <= half) pick.onPick(p);
      } else {
        const found = pickAt(view, p, slack(), layer);
        onSelect(found ? found.o.id : null);
      }
    }
    press.current = null;
    pointers.current.delete(e.pointerId);
    pinch.current = 0;
  };
  const key = (e: ReactKey<HTMLDivElement>) => {
    const step = 40;
    const map: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const m = map[e.key];
    if (m) {
      e.preventDefault();
      pan(m[0], m[1]);
    } else if (e.key === "+" || e.key === "=") zoomBy(1.25);
    else if (e.key === "-") zoomBy(0.8);
  };

  return (
    <div
      ref={box}
      className={`ww-map rg-map si-map${pick?.on ? " is-placing" : ""}`}
      data-sea="off"
      role="group"
      aria-label={label}
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={() => setHover(null)}
      onKeyDown={key}
    >
      <canvas ref={canvas} className="ww-canvas" aria-hidden="true" data-testid="site-canvas" />
      {pick?.on && pick.label && (
        <div className="ww-pickbar" role="status" data-nodrag data-occupies>
          <span>{pick.label}</span>
          {pick.onCancel && (
            <button type="button" className="ww-pickbar-cancel" onClick={pick.onCancel}>
              Cancel
            </button>
          )}
        </div>
      )}
      {hover && (
        <div className="ww-hover" style={{ left: hover.x, top: hover.y }} role="status">
          {hover.text}
        </div>
      )}
      {children}
    </div>
  );
}

const nice = (m: number): number => {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(m, 1e-6))));
  const k = m / p;
  return (k >= 5 ? 5 : k >= 2 ? 2 : 1) * p;
};
