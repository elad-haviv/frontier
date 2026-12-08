/**
 * The frame around a selected label (stage 49, docs/designs/stage-49-globe-map-tools.md): labels
 * are handled on the map as images are since stage 48. Drag inside to move it, the round handle
 * to turn it (Shift: steps of 15°), a corner to size its words. A bar over it holds the words,
 * their size, colour and spacing, and the angle. The keys: arrows move it, [ and ] turn it, + and -
 * size it, Enter goes to its words, Escape ends.
 */
import { makeView, type Point, type ViewState } from "@frontier/geo";
import { LABEL_LOOK, type MapLabel } from "@frontier/schema";
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { labelWidth } from "../../map/overlay.ts";
import "./ImageFrame.css";
import "./LabelFrame.css";

type Handle = "move" | "turn" | "size";

/** The colours offered at once; any other is a click on the last swatch away. */
const SWATCHES = ["#2a2420", "#5b4636", "#9a3412", "#1e3a5f", "#3f6212", "#f5f0e6"];

/** An angle between -180 and 180, to a tenth of a degree. */
const tidy = (a: number) => Math.round((((((a + 180) % 360) + 360) % 360) - 180) * 10) / 10;

const sizeOf = (l: MapLabel) => l.size ?? LABEL_LOOK.size;
const spacingOf = (l: MapLabel) => l.spacing ?? LABEL_LOOK.spacing;
const turnOf = (l: MapLabel) => l.rotate ?? LABEL_LOOK.rotate;

/** The label with one part of its look set; the default is left out of the file. */
function withLook<K extends "size" | "spacing" | "rotate" | "color">(
  label: MapLabel,
  key: K,
  value: MapLabel[K],
): MapLabel {
  const next = { ...label, [key]: value };
  if (value === LABEL_LOOK[key]) delete next[key];
  return next;
}

let measurer: CanvasRenderingContext2D | null = null;
/** How wide the label's words are on the screen, as the map writes them. */
function widthOf(label: MapLabel): number {
  measurer ??= document.createElement("canvas").getContext("2d");
  if (!measurer) return label.label.length * sizeOf(label) * 0.6;
  return labelWidth(measurer, label.label, { size: sizeOf(label), spacing: spacingOf(label) });
}

export function LabelFrame({
  label,
  view,
  size,
  phone,
  onPreview,
  onCommit,
  onDone,
}: {
  /** The label as it is drawn now. */
  label: MapLabel;
  view: ViewState;
  size: { width: number; height: number };
  phone: boolean;
  /** The label as a drag has it, drawn without being saved; null when the drag ends. */
  onPreview: (label: MapLabel | null) => void;
  /** Saves a change of the label: one step to undo. */
  onCommit: (label: MapLabel) => void;
  onDone: () => void;
}) {
  const v = useMemo(() => makeView(view, size.width, size.height), [view, size]);
  const middle = v.project(label.at);
  const drag = useRef<{
    handle: Handle;
    start: MapLabel;
    from: Point;
    angle: number;
    reach: number;
    now: MapLabel;
  } | null>(null);
  const labelRef = useRef(label);
  labelRef.current = label;
  const words = useRef<HTMLInputElement>(null);
  // Empty words are kept here only: a label always has some.
  const [typed, setTyped] = useState(label.label);
  useEffect(() => setTyped(label.label), [label.id, label.label]);

  const turn = turnOf(label);
  const half = { w: widthOf(label) / 2 + 6, h: sizeOf(label) * 0.65 + 3 };
  const rad = (turn * Math.PI) / 180;
  const [c, s] = [Math.cos(rad), Math.sin(rad)];
  const at = (dx: number, dy: number): Point =>
    middle ? [middle[0] + dx * c - dy * s, middle[1] + dx * s + dy * c] : [0, 0];
  const corners: Point[] = [
    at(-half.w, -half.h),
    at(half.w, -half.h),
    at(half.w, half.h),
    at(-half.w, half.h),
  ];
  const top = at(0, -half.h);
  const knob = at(0, -half.h - (phone ? 30 : 22));

  const screenOf = (e: ReactPointerEvent): Point => {
    const box = (e.currentTarget as Element).closest("svg")!.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };
  const angleAt = (p: Point) =>
    middle ? (Math.atan2(p[1] - middle[1], p[0] - middle[0]) * 180) / Math.PI : 0;
  const reachAt = (p: Point) => (middle ? Math.hypot(p[0] - middle[0], p[1] - middle[1]) : 1);

  function start(e: ReactPointerEvent, handle: Handle) {
    if (e.button !== 0 || !middle) return;
    e.stopPropagation();
    e.preventDefault();
    const p = screenOf(e);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = {
      handle,
      start: label,
      from: p,
      angle: angleAt(p),
      reach: Math.max(4, reachAt(p)),
      now: label,
    };
  }
  function move(e: ReactPointerEvent) {
    const d = drag.current;
    if (!d) return;
    const p = screenOf(e);
    let next = d.start;
    if (d.handle === "turn") {
      let a = turnOf(d.start) + angleAt(p) - d.angle;
      if (e.shiftKey) a = Math.round(a / 15) * 15;
      next = withLook(d.start, "rotate", tidy(a));
    } else if (d.handle === "size") {
      const n = Math.round(sizeOf(d.start) * (reachAt(p) / d.reach));
      next = withLook(d.start, "size", Math.max(6, Math.min(160, n)));
    } else {
      const was = v.project(d.start.at);
      const to = was && v.unproject(was[0] + p[0] - d.from[0], was[1] + p[1] - d.from[1]);
      if (!to) return;
      next = { ...d.start, at: to };
    }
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

  // The keys while a label is selected, wherever the focus is on the page but a box being typed in.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable=true], [role=menu], [role=dialog]"))
        return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const now = labelRef.current;
      const step = e.shiftKey ? 10 : 1;
      let next: MapLabel | null = null;
      const nudge = (dx: number, dy: number) => {
        const p = v.project(now.at);
        const to = p && v.unproject(p[0] + dx, p[1] + dy);
        return to ? { ...now, at: to } : null;
      };
      const by = (deg: number) => withLook(now, "rotate", tidy(turnOf(now) + deg));
      const grow = (k: number) =>
        withLook(now, "size", Math.max(6, Math.min(160, Math.round(sizeOf(now) * k))));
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
          next = by(e.shiftKey ? -15 : -1);
          break;
        case "]":
          next = by(e.shiftKey ? 15 : 1);
          break;
        case "{":
          next = by(-15);
          break;
        case "}":
          next = by(15);
          break;
        case "+":
        case "=":
          next = grow(1.1);
          break;
        case "-":
        case "_":
          next = grow(1 / 1.1);
          break;
        case "Enter":
          e.preventDefault();
          e.stopPropagation();
          words.current?.focus();
          words.current?.select();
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

  if (!middle) return null;
  const handleSize = phone ? 16 : 9;
  const xs = [...corners.map((p) => p[0]), knob[0]];
  const ys = [...corners.map((p) => p[1]), knob[1]];
  const barLeft = Math.min(
    size.width - 230,
    Math.max(230, (Math.min(...xs) + Math.max(...xs)) / 2),
  );
  // Over the frame, or under it when there is no room above.
  const above = Math.min(...ys) - 12;
  const barTop = above > 70 ? above : Math.max(...ys) + 64;
  const colour = label.color ?? LABEL_LOOK.color;

  return (
    <>
      <svg
        className="image-frame label-frame"
        width={size.width}
        height={size.height}
        role="group"
        aria-label={`The label ${label.label}`}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <polygon
          className="image-frame-body"
          points={corners.map((p) => p.join(",")).join(" ")}
          onPointerDown={(e) => start(e, "move")}
        />
        <line className="image-frame-stalk" x1={top[0]} y1={top[1]} x2={knob[0]} y2={knob[1]} />
        <circle
          className="image-frame-knob"
          cx={knob[0]}
          cy={knob[1]}
          r={phone ? 13 : 7}
          onPointerDown={(e) => start(e, "turn")}
        >
          <title>Turn</title>
        </circle>
        {corners.map((p, i) => (
          <rect
            key={i}
            className="image-frame-handle is-corner label-frame-size"
            x={p[0] - handleSize / 2}
            y={p[1] - handleSize / 2}
            width={handleSize}
            height={handleSize}
            rx={2}
            onPointerDown={(e) => start(e, "size")}
          >
            <title>Size</title>
          </rect>
        ))}
      </svg>
      <div
        className={
          phone ? "image-frame-bar label-frame-bar is-phone" : "image-frame-bar label-frame-bar"
        }
        style={phone ? undefined : { left: barLeft, top: barTop }}
        role="toolbar"
        aria-label="The label's words and look"
      >
        <span className="label-frame-t" aria-hidden="true">
          T
        </span>
        <input
          ref={words}
          type="text"
          className="label-frame-words"
          aria-label="Words"
          maxLength={200}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            if (e.target.value.trim()) onCommit({ ...label, label: e.target.value });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Escape") {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
        />
        <label className="label-frame-field">
          <span>Size</span>
          <input
            type="number"
            min={6}
            max={160}
            aria-label="Size"
            value={sizeOf(label)}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (n >= 6 && n <= 160) onCommit(withLook(label, "size", n));
            }}
          />
        </label>
        {!phone && (
          <span className="label-frame-swatches" role="group" aria-label="Colour">
            {SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                className="label-frame-swatch"
                style={{ background: hex }}
                aria-label={`Colour ${hex}`}
                aria-pressed={colour.toLowerCase() === hex}
                onClick={() => onCommit(withLook(label, "color", hex))}
              />
            ))}
          </span>
        )}
        <input
          type="color"
          className="label-frame-colour"
          aria-label="Colour"
          value={colour}
          onChange={(e) => onCommit(withLook(label, "color", e.target.value))}
        />
        {!phone && (
          <label className="label-frame-field" title="Letter spacing">
            <span aria-hidden="true">A↔A</span>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              aria-label="Letter spacing"
              value={spacingOf(label)}
              onChange={(e) => onCommit(withLook(label, "spacing", Number(e.target.value)))}
            />
          </label>
        )}
        <label className="label-frame-field">
          <input
            type="number"
            step="1"
            min="-180"
            max="180"
            aria-label="Turned, in degrees"
            value={turn}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n) && Math.abs(n) <= 360)
                onCommit(withLook(label, "rotate", tidy(n)));
            }}
          />
          °
        </label>
        <button type="button" className="primary" onClick={onDone}>
          Done
        </button>
      </div>
    </>
  );
}
