/**
 * The frame around an image being placed on the map (stage 48,
 * docs/designs/stage-48-image-overlays.md): drag inside it to move the image, a corner to resize
 * it keeping its proportions (Shift frees them), a side to stretch it, and the round handle to
 * turn it (Shift: steps of 15°). A bar over it holds its angle, Straighten, its opacity and Done.
 * The keys: arrows move it, [ and ] turn it, + and - resize it, Enter or Escape end placing.
 */
import {
  type Extent,
  extentMiddle,
  imagePoint,
  imageUV,
  makeView,
  type Point,
  type Position,
  type Space,
  type ViewState,
} from "@frontier/geo";
import type { MapImage } from "@frontier/schema";
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import "./ImageFrame.css";

type Handle = "move" | "turn" | [number, number];

/** The handles at the corners and the middles of the sides, as signs across and down. */
const HANDLES: [number, number][] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
];

/** The image moved so that the place `from` lies at `to`. */
export function movedImage(space: Space, image: MapImage, from: Position, to: Position): MapImage {
  let dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const [x0, y0, x1, y1] = image.extent;
  if (space.kind === "sphere") {
    dx -= 360 * Math.round(dx / 360);
    // It stays between the poles.
    const lat = Math.max(-90 - y0, Math.min(90 - y1, dy));
    return { ...image, extent: [x0 + dx, y0 + lat, x1 + dx, y1 + lat] };
  }
  return { ...image, extent: [x0 + dx, y0 + dy, x1 + dx, y1 + dy] };
}

/**
 * The image resized by a handle (signs `sx`, `sy`) dragged to the place `to`: the opposite side
 * or corner stays. A corner keeps the proportions unless `free`.
 */
export function resizedImage(
  space: Space,
  image: MapImage,
  [sx, sy]: [number, number],
  to: Position,
  free: boolean,
): MapImage {
  const [u, v] = imageUV(space.kind, image, to);
  const least = 0.02;
  // The new box, in the image as it was: u and v from 0 to 1 across and down.
  let u0 = 0;
  let u1 = 1;
  let v0 = 0;
  let v1 = 1;
  if (sx > 0) u1 = Math.max(least, u);
  if (sx < 0) u0 = Math.min(1 - least, u);
  if (sy > 0) v1 = Math.max(least, v);
  if (sy < 0) v0 = Math.min(1 - least, v);
  if (sx !== 0 && sy !== 0 && !free) {
    const k = Math.max(u1 - u0, v1 - v0);
    if (sx > 0) u1 = u0 + k;
    else u0 = u1 - k;
    if (sy > 0) v1 = v0 + k;
    else v0 = v1 - k;
  }
  const middle = imagePoint(space.kind, image, (u0 + u1) / 2, (v0 + v1) / 2);
  const [x0, y0, x1, y1] = image.extent;
  const halfW = ((x1 - x0) * (u1 - u0)) / 2;
  const halfH = ((y1 - y0) * (v1 - v0)) / 2;
  let extent: Extent = [middle[0] - halfW, middle[1] - halfH, middle[0] + halfW, middle[1] + halfH];
  if (space.kind === "sphere") {
    // Between the poles, and no wider than the globe.
    const s = Math.max(-90, extent[1]);
    const n = Math.min(90, extent[3]);
    const w = Math.min(360, extent[2] - extent[0]);
    extent = [middle[0] - w / 2, s, middle[0] + w / 2, n];
  }
  return { ...image, extent };
}

/** The image `factor` times its size, about its middle. */
export function scaledImage(space: Space, image: MapImage, factor: number): MapImage {
  const [cx, cy] = extentMiddle(image.extent);
  const [x0, y0, x1, y1] = image.extent;
  let halfW = ((x1 - x0) * factor) / 2;
  let halfH = ((y1 - y0) * factor) / 2;
  if (space.kind === "sphere") {
    halfW = Math.min(180, halfW);
    halfH = Math.min(90 - Math.abs(cy), halfH);
  }
  return { ...image, extent: [cx - halfW, cy - halfH, cx + halfW, cy + halfH] };
}

/** An angle brought into -180 to 180, to a tenth of a degree. */
const tidyAngle = (a: number) => Math.round((((((a + 180) % 360) + 360) % 360) - 180) * 10) / 10;

/** Room kept clear at the map's top for the tool's options and, in focus mode, the map's bar. */
const TOP_ROW = 68;
/** Room kept between the bar and the map's edges. */
const BAR_MARGIN = 8;

export function ImageFrame({
  space,
  image,
  view,
  size,
  phone,
  onPreview,
  onCommit,
  onDone,
  onCancel,
  bar,
}: {
  space: Space;
  /** The image as it is drawn now: with a drag under way, as the drag has it. */
  image: MapImage;
  view: ViewState;
  size: { width: number; height: number };
  phone: boolean;
  /** Shows the image changed while a handle is dragged; null when the drag ends. */
  onPreview: (image: MapImage | null) => void;
  /** Keeps a change of the image, as one step to undo. */
  onCommit: (image: MapImage) => void;
  onDone: () => void;
  /** Escape, when it should not mean Done (shapes from an SVG file, stage 52). */
  onCancel?: () => void;
  /** The bar's own contents, in place of the image's angle, opacity and Done. */
  bar?: ReactNode;
}) {
  const v = makeView(view, size.width, size.height);
  const svg = useRef<SVGSVGElement>(null);
  // The bar's own size, so it can be kept wholly on the screen.
  const barEl = useRef<HTMLDivElement>(null);
  const [barSize, setBarSize] = useState({ width: 400, height: 40 });
  useEffect(() => {
    const el = barEl.current;
    if (!el) return;
    const measure = () =>
      setBarSize((was) =>
        was.width === el.offsetWidth && was.height === el.offsetHeight
          ? was
          : { width: el.offsetWidth, height: el.offsetHeight },
      );
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, []);
  const drag = useRef<{
    handle: Handle;
    start: MapImage;
    from: Position;
    angle: number;
    now: MapImage;
  } | null>(null);
  const imageRef = useRef(image);
  imageRef.current = image;

  const screenOf = (u: number, w: number): Point | null =>
    v.project(imagePoint(space.kind, image, u, w));
  const corners = [
    screenOf(0, 0),
    screenOf(0.5, 0),
    screenOf(1, 0),
    screenOf(1, 0.5),
    screenOf(1, 1),
    screenOf(0.5, 1),
    screenOf(0, 1),
    screenOf(0, 0.5),
  ];
  const middle = screenOf(0.5, 0.5);
  const top = corners[1];
  // The outline, with more points on a sphere, where the sides bend.
  const steps = space.kind === "sphere" ? 12 : 1;
  const outline: Point[] = [];
  for (const [a, b] of [
    [
      [0, 0],
      [1, 0],
    ],
    [
      [1, 0],
      [1, 1],
    ],
    [
      [1, 1],
      [0, 1],
    ],
    [
      [0, 1],
      [0, 0],
    ],
  ] as const) {
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const p = screenOf(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
      if (p) outline.push(p);
    }
  }
  const knobGap = phone ? 44 : 30;
  const knob: Point | null =
    middle && top
      ? (() => {
          const dx = top[0] - middle[0];
          const dy = top[1] - middle[1];
          const len = Math.hypot(dx, dy) || 1;
          return [top[0] + (dx / len) * knobGap, top[1] + (dy / len) * knobGap];
        })()
      : null;

  const at = (e: { clientX: number; clientY: number }): { p: Position | null; s: Point } => {
    const box = svg.current!.getBoundingClientRect();
    const s: Point = [e.clientX - box.left, e.clientY - box.top];
    return { p: v.unproject(s[0], s[1]), s };
  };
  const angleAt = (s: Point) =>
    middle ? (Math.atan2(s[1] - middle[1], s[0] - middle[0]) * 180) / Math.PI : 0;

  function start(e: ReactPointerEvent, handle: Handle) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const { p, s } = at(e);
    if (!p) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { handle, start: image, from: p, angle: angleAt(s), now: image };
  }
  function move(e: ReactPointerEvent) {
    const d = drag.current;
    if (!d) return;
    const { p, s } = at(e);
    let next = d.start;
    if (d.handle === "turn") {
      let a = (d.start.rotate ?? 0) + angleAt(s) - d.angle;
      if (e.shiftKey) a = Math.round(a / 15) * 15;
      next = { ...d.start, rotate: tidyAngle(a) || undefined };
    } else if (!p) return;
    else if (d.handle === "move") next = movedImage(space, d.start, d.from, p);
    else next = resizedImage(space, d.start, d.handle, p, e.shiftKey);
    d.now = next;
    onPreview(next);
  }
  function end() {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    onPreview(null);
    if (d.now !== d.start) onCommit(d.now);
  }

  // The keys while placing, wherever the focus is on the map page, but not in a box being typed in.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable=true]")) return;
      const now = imageRef.current;
      const step = e.shiftKey ? 10 : 1;
      let next: MapImage | null = null;
      const nudge = (dx: number, dy: number) => {
        const c = v.project(extentMiddle(now.extent));
        if (!c) return null;
        const from = v.unproject(c[0], c[1]);
        const to = v.unproject(c[0] + dx, c[1] + dy);
        return from && to ? movedImage(space, now, from, to) : null;
      };
      switch (e.key) {
        case "ArrowLeft":
          next = nudge(-step, 0);
          break;
        case "ArrowRight":
          next = nudge(step, 0);
          break;
        case "ArrowUp":
          next = nudge(0, -step);
          break;
        case "ArrowDown":
          next = nudge(0, step);
          break;
        case "[":
        case "]": {
          const by = (e.key === "[" ? -1 : 1) * (e.shiftKey ? 15 : 1);
          next = { ...now, rotate: tidyAngle((now.rotate ?? 0) + by) || undefined };
          break;
        }
        case "{":
        case "}": {
          // Shift with [ and ] on most keyboards.
          const by = e.key === "{" ? -15 : 15;
          next = { ...now, rotate: tidyAngle((now.rotate ?? 0) + by) || undefined };
          break;
        }
        case "+":
        case "=":
          next = scaledImage(space, now, 1.05);
          break;
        case "-":
        case "_":
          next = scaledImage(space, now, 1 / 1.05);
          break;
        case "Enter":
        case "Escape":
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Escape" && onCancel) onCancel();
          else onDone();
          return;
        default:
          return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (next) onCommit(next);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const handleSize = phone ? 16 : 9;
  const knobSize = phone ? 13 : 7;
  const angle = Math.round((image.rotate ?? 0) * 10) / 10;
  const solid = Math.round((image.opacity ?? 1) * 100);
  // The bar sits over the frame's top on a desktop, wholly on the screen and below the row of bars
  // at the map's top; on a phone, at the bottom.
  const ys = outline.map((p) => p[1]);
  const xs = outline.map((p) => p[0]);
  const halfBar = barSize.width / 2 + BAR_MARGIN;
  const middleX = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : size.width / 2;
  // In focus mode the side pane floats over the map's right side (--floating-right, Shell.tsx).
  const barLeft = `clamp(${halfBar}px, ${middleX}px, calc(100% - ${halfBar}px - min(var(--floating-right, 0px), 60%) - 0.6rem))`;
  const lowest = size.height - BAR_MARGIN;
  const highest = Math.min(lowest, TOP_ROW + barSize.height);
  const barTop = ys.length
    ? Math.min(lowest, Math.max(highest, Math.min(...ys, knob?.[1] ?? Infinity) - 14))
    : highest;

  return (
    <>
      <svg
        ref={svg}
        className="image-frame"
        width={size.width}
        height={size.height}
        role="group"
        aria-label={`Placing ${image.name}`}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      >
        {outline.length > 2 && (
          <polygon
            className="image-frame-body"
            points={outline.map((p) => p.join(",")).join(" ")}
            onPointerDown={(e) => start(e, "move")}
          />
        )}
        {top && knob && (
          <>
            <line className="image-frame-stalk" x1={top[0]} y1={top[1]} x2={knob[0]} y2={knob[1]} />
            <circle
              className="image-frame-knob"
              cx={knob[0]}
              cy={knob[1]}
              r={knobSize}
              onPointerDown={(e) => start(e, "turn")}
            >
              <title>Turn</title>
            </circle>
          </>
        )}
        {HANDLES.map((h, i) => {
          const p = corners[i];
          if (!p) return null;
          const corner = h[0] !== 0 && h[1] !== 0;
          return (
            <rect
              key={h.join()}
              className={`image-frame-handle${corner ? " is-corner" : ""}`}
              x={p[0] - handleSize / 2}
              y={p[1] - handleSize / 2}
              width={handleSize}
              height={handleSize}
              rx={2}
              data-handle={h.join(",")}
              onPointerDown={(e) => start(e, h)}
            />
          );
        })}
      </svg>
      <div
        ref={barEl}
        className={phone ? "image-frame-bar is-phone" : "image-frame-bar"}
        style={phone ? undefined : { left: barLeft, top: barTop }}
        role="toolbar"
        aria-label={bar ? image.name : `${image.name}: turn and opacity`}
      >
        {bar ?? (
          <>
            <b className="image-frame-name" title={image.name}>
              {image.name}
            </b>
            <label>
              <input
                type="number"
                step="1"
                min="-360"
                max="360"
                aria-label="Turned, in degrees"
                value={angle}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && Math.abs(n) <= 360) {
                    onCommit({ ...image, rotate: n || undefined });
                  }
                }}
              />
              °
            </label>
            <button
              type="button"
              className="quiet"
              disabled={!image.rotate}
              onClick={() => onCommit({ ...image, rotate: undefined })}
            >
              Straighten
            </button>
            {!phone && (
              <label className="image-frame-opacity">
                Opacity
                <input
                  type="range"
                  min="10"
                  max="100"
                  step="5"
                  aria-label="Opacity"
                  value={solid}
                  onChange={(e) => {
                    const n = Number(e.target.value) / 100;
                    onCommit({ ...image, opacity: n >= 1 ? undefined : n });
                  }}
                />
              </label>
            )}
            <button type="button" className="primary" onClick={onDone}>
              Done
            </button>
          </>
        )}
      </div>
    </>
  );
}
