/**
 * The map: the world on a 2D canvas, as a globe or a flat map. Drag turns the globe (or pans the
 * flat map), the wheel and a pinch zoom, the arrow keys do the same from the keyboard. While a
 * gesture is under way the picture is drawn smaller and without smoothing, and redrawn properly
 * a moment after it stops, so dragging stays smooth.
 *
 * In a comparison it draws the world twice, before and after, joined at a draggable split (or
 * either one alone).
 */
import {
  type KeyboardEvent as ReactKey,
  type PointerEvent as ReactPointer,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type Grid,
  NO_DATA,
  type RenderWorld,
  type ViewId,
  PREVIEW_N,
  colourCells,
  flatScale,
  globeRadius,
  makeGrid,
  worldOf,
} from "../../wizard/index.ts";
import type { Frame } from "../../wizard/engine/index.ts";
import {
  type Camera,
  INITIAL_CAMERA,
  type MapMode,
  type Marker,
  type Overlays,
  drawOverlays,
  paintCells,
  splitBuffers,
} from "./mapDraw.ts";
import { type MonthValue, monthOf } from "./viewModel.ts";

export type CompareShow = "split" | "before" | "after";

export interface MapViewProps {
  frame: Frame | null;
  /** In a comparison: the two worlds to show; `frame` is then ignored. */
  compare: { before: Frame; after: Frame } | null;
  show: CompareShow;
  seaM: number;
  view: ViewId;
  month: MonthValue;
  mode: MapMode;
  overlays: Overlays;
  meta: Record<string, { name?: string | undefined }>;
  children?: ReactNode;
}

const ZOOM_MAX = 8;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function worldFor(frame: Frame, seaM: number): RenderWorld {
  return worldOf(makeGrid(frame.n), frame.rasters, seaM);
}

const GREY = (grid: Grid): Uint8ClampedArray => {
  const c = new Uint8ClampedArray(grid.count * 4);
  for (let i = 0; i < grid.count; i++) {
    c[i * 4] = NO_DATA[0];
    c[i * 4 + 1] = NO_DATA[1];
    c[i * 4 + 2] = NO_DATA[2];
    c[i * 4 + 3] = 255;
  }
  return c;
};

export function MapView(props: MapViewProps) {
  const { frame, compare, show, seaM, view, month, mode, overlays, meta } = props;
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const camera = useRef<Camera>(structuredClone(INITIAL_CAMERA));
  const size = useRef({ w: 0, h: 0 });
  const [split, setSplit] = useState(0.5);
  const [hover, setHover] = useState<{ x: number; y: number; text: string } | null>(null);
  const markers = useRef<Marker[]>([]);
  const gesture = useRef({ moving: false, timer: 0 });
  const raf = useRef(0);

  const monthArg = monthOf(month);
  // Colours per cell: recomputed only when the data, the layer, the month or the sea level change.
  const main = useMemo(() => {
    if (!frame) return null;
    const world = worldFor(frame, seaM);
    return { world, colours: colourCells(view, world, { month: monthArg }) };
  }, [frame, seaM, view, monthArg]);
  const pair = useMemo(() => {
    if (!compare) return null;
    const make = (f: Frame) => {
      const world = worldFor(f, seaM);
      return { world, colours: colourCells(view, world, { month: monthArg }) };
    };
    return { before: make(compare.before), after: make(compare.after) };
  }, [compare, seaM, view, monthArg]);

  const draw = (quality: "fast" | "good") => {
    const cv = canvas.current;
    if (!cv) return;
    const { w: cssW, h: cssH } = size.current;
    if (cssW < 4 || cssH < 4) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const scale = quality === "fast" ? 0.5 : dpr;
    const w = Math.max(2, Math.round(cssW * scale));
    const h = Math.max(2, Math.round(cssH * scale));
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const smooth = quality === "good";
    const cam = camera.current;
    let source: { world: RenderWorld; colours: Uint8ClampedArray } | null = main;
    let pixels;
    if (pair) {
      const a = paintCells(
        "a",
        mode,
        w,
        h,
        pair.before.world.grid,
        pair.before.colours,
        cam,
        smooth,
      );
      const b = paintCells("b", mode, w, h, pair.after.world.grid, pair.after.colours, cam, smooth);
      const from = show === "before" ? w : show === "after" ? 0 : split * w;
      pixels = splitBuffers(a, b, from);
      source = pair.after;
    } else {
      const grid = main?.world.grid ?? makeGrid(PREVIEW_N);
      pixels = paintCells("a", mode, w, h, grid, main?.colours ?? GREY(grid), cam, smooth);
    }
    ctx.putImageData(new ImageData(pixels.data as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
    if (source) {
      const feats = (compare ? (show === "before" ? compare.before : compare.after) : frame)
        ?.features;
      markers.current = drawOverlays(
        ctx,
        mode,
        w,
        h,
        cam,
        {
          world: source.world,
          features: feats ?? [],
          overlays,
          month: monthArg,
          forceWind: view === "wind",
          meta,
        },
        scale,
      ).map((m) => ({ ...m, x: m.x / scale, y: m.y / scale }));
    } else if (overlays.graticule) {
      // An empty world still shows its grid, so the map is not just grey.
      drawOverlays(
        ctx,
        mode,
        w,
        h,
        cam,
        {
          world: worldOf(makeGrid(PREVIEW_N), {}, 0),
          features: [],
          overlays: { ...overlays, rivers: false, wind: false, features: false },
          month: "year",
          forceWind: false,
          meta,
        },
        scale,
      );
    }
  };

  // Draw after every render in which something changed; a gesture draws itself through `kick`.
  // (Hovering changes state too, which must not redraw the world, so the list is spelled out.)
  useEffect(() => {
    if (gesture.current.moving) return;
    draw("good");
  }, [main, pair, mode, overlays, show, split, view, monthArg, meta]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      size.current = { w: el.clientWidth, h: el.clientHeight };
      draw("good");
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
    // `draw` reads everything through refs and the latest props at the time of the call.
  }, []);

  /** Redraws now at gesture quality, and properly shortly after the gesture stops. */
  const kick = () => {
    gesture.current.moving = true;
    if (!raf.current) {
      raf.current = requestAnimationFrame(() => {
        raf.current = 0;
        draw("fast");
      });
    }
    window.clearTimeout(gesture.current.timer);
    gesture.current.timer = window.setTimeout(() => {
      gesture.current.moving = false;
      draw("good");
    }, 160);
  };
  useEffect(
    () => () => {
      window.clearTimeout(gesture.current.timer);
      cancelAnimationFrame(raf.current);
    },
    [],
  );

  // ---- Gestures -----------------------------------------------------------------------------------

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);

  const turn = (dx: number, dy: number) => {
    const { w, h } = size.current;
    const cam = camera.current;
    if (mode === "globe") {
      const R = globeRadius(w, h, cam.globe);
      cam.globe.lon -= dx / R;
      cam.globe.lat = clamp(cam.globe.lat + dy / R, -1.45, 1.45);
    } else {
      const s = flatScale(w, h, cam.flat);
      cam.flat.centreLon -= dx / s;
      cam.flat.centreLat = clamp((cam.flat.centreLat ?? 0) + dy / s, -1.4, 1.4);
    }
    kick();
  };

  const zoomBy = (factor: number) => {
    const cam = camera.current;
    if (mode === "globe") cam.globe.zoom = clamp(cam.globe.zoom * factor, 1, ZOOM_MAX);
    else cam.flat.zoom = clamp((cam.flat.zoom ?? 1) * factor, 1, ZOOM_MAX);
    kick();
  };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [mode]);

  const down = (e: ReactPointer<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-nodrag]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinch.current = 0;
    setHover(null);
  };
  const move = (e: ReactPointer<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const was = pointers.current.get(e.pointerId);
    if (!was) {
      // Not dragging: the nearest marker within reach gives its label.
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      let best: Marker | null = null;
      let bestD = 12 * 12;
      for (const m of markers.current) {
        const d = (m.x - x) ** 2 + (m.y - y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = m;
        }
      }
      setHover((old) => (best ? { x: best.x, y: best.y, text: best.label } : old ? null : old));
      return;
    }
    const now = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, now);
    if (pointers.current.size === 1) turn(now.x - was.x, now.y - was.y);
    else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (pinch.current > 0) zoomBy(d / pinch.current);
      pinch.current = d;
    }
  };
  const up = (e: ReactPointer<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    pinch.current = 0;
  };

  const key = (e: ReactKey<HTMLDivElement>) => {
    const step = 24;
    const map: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const m = map[e.key];
    if (m) {
      e.preventDefault();
      turn(m[0], m[1]);
    } else if (e.key === "+" || e.key === "=") zoomBy(1.25);
    else if (e.key === "-") zoomBy(0.8);
  };

  return (
    <div
      ref={box}
      className="ww-map"
      role="group"
      aria-label="World map. Drag or use the arrow keys to turn it, the wheel or plus and minus to zoom."
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={() => setHover(null)}
      onKeyDown={key}
    >
      <canvas ref={canvas} className="ww-canvas" aria-hidden="true" />
      {hover && (
        <div className="ww-hover" style={{ left: hover.x, top: hover.y }} role="status">
          {hover.text}
        </div>
      )}
      {compare && show === "split" && <SplitHandle value={split} onChange={setSplit} />}
      {compare && (
        <>
          {show !== "after" && <span className="ww-side ww-side-before">Before</span>}
          {show !== "before" && <span className="ww-side ww-side-after">After</span>}
        </>
      )}
      {props.children}
    </div>
  );
}

function SplitHandle({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const drag = useRef(false);
  const set = (e: ReactPointer<HTMLDivElement>) => {
    const parent = e.currentTarget.parentElement!.getBoundingClientRect();
    onChange(clamp((e.clientX - parent.left) / parent.width, 0.02, 0.98));
  };
  return (
    <div
      className="ww-split"
      data-nodrag
      role="slider"
      tabIndex={0}
      aria-label="Before and after split"
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-valuetext={`${Math.round(value * 100)}% before`}
      style={{ left: `${value * 100}%` }}
      onPointerDown={(e) => {
        drag.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        set(e);
      }}
      onPointerMove={(e) => drag.current && set(e)}
      onPointerUp={() => (drag.current = false)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onChange(clamp(value - 0.05, 0.02, 0.98));
        else if (e.key === "ArrowRight") onChange(clamp(value + 0.05, 0.02, 0.98));
        else return;
        e.preventDefault();
      }}
    >
      <span aria-hidden="true">{"↔"}</span>
    </div>
  );
}
