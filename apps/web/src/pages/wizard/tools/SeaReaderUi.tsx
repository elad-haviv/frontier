/**
 * "Find the sea": the coloured map with the sea tinted over it, the tools to read it (click the
 * sea, leave out a box, three brushes, and the scale bar when a part of the world is being placed),
 * the slider for how close a colour must be and the switch for "only what touches". Everything it
 * knows is in the settings it is given; the reading itself is in seaReader.ts.
 *
 * The picture takes a pointer or the keyboard: the arrow keys move a cross and Enter does what the
 * pointer would (for a brush, Enter starts a stroke, the arrows paint it and Enter ends it). On a
 * touch screen the picture scrolls with the page until "Draw with touch" is on; a tap still
 * clicks the sea or makes a dab. +/- zoom the picture.
 */
import { useEffect, useRef, useState } from "react";
import type { Point } from "./placement.ts";
import {
  GAP,
  LAND,
  type Mark,
  type PixelClass,
  type ReadShare,
  type ReaderSettings,
  type RgbaPicture,
  SEA,
  type Stroke,
  overlayPixels,
  paintStroke,
  positionOf,
  readWords,
  toleranceOf,
} from "./seaReader.ts";

export type ReaderTool = "sea" | "box" | "land" | "water" | "gap" | "bar";

const TOOLS: { id: ReaderTool; label: string; hint: string }[] = [
  { id: "sea", label: "Click the sea", hint: "Click open sea on the picture." },
  { id: "box", label: "Leave out a box", hint: "Drag a box over a title or a watermark." },
  {
    id: "water",
    label: "Paint sea",
    hint: "Paint over lettering or an iceberg that is really sea.",
  },
  { id: "land", label: "Paint land", hint: "Paint over sea that should be land." },
  {
    id: "gap",
    label: "Not the map",
    hint: "Paint over lettering, scrolls and icons that are neither.",
  },
  { id: "bar", label: "Scale bar", hint: "Drag along the map's scale bar, then type its length." },
];

const PAINTS: Partial<Record<ReaderTool, PixelClass>> = { water: SEA, land: LAND, gap: GAP };
const ZOOMS = [1, 2, 3, 4];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const coarse = (): boolean =>
  typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;

export function SeaReader({
  picture,
  cls,
  share,
  settings,
  onChange,
  showBar = false,
  bar = null,
  onBar,
}: {
  picture: RgbaPicture;
  cls: Uint8Array;
  share: ReadShare;
  settings: ReaderSettings;
  onChange: (s: ReaderSettings) => void;
  /** Offer the scale bar tool (a part of the world is being placed). */
  showBar?: boolean;
  bar?: [Point, Point] | null;
  onBar?: (b: [Point, Point]) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<ReaderTool>("sea");
  const [size, setSize] = useState(2);
  const [zoom, setZoom] = useState(1);
  const [armed, setArmed] = useState(() => !coarse());
  const [live, setLive] = useState<
    | { kind: "stroke"; stroke: Stroke }
    | { kind: "box"; from: Point; to: Point }
    | { kind: "bar"; from: Point; to: Point }
    | null
  >(null);
  const [cursor, setCursor] = useState<Point>([0.5, 0.5]);
  const [hover, setHover] = useState<Point | null>(null);
  const [pendingCorner, setPendingCorner] = useState<Point | null>(null);
  const [kbLive, setKbLive] = useState<Stroke | null>(null);
  const [focused, setFocused] = useState(false);
  const tap = useRef<{ x: number; y: number; p: Point } | null>(null);
  const radius = size / 100;
  const tools = TOOLS.filter((t) => t.id !== "bar" || showBar);
  const boxes = settings.marks.filter((m) => m.kind === "box").length;

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    cv.width = picture.width;
    cv.height = picture.height;
    // A stroke being drawn shows as it goes.
    let shown = cls;
    const drawing = live?.kind === "stroke" ? live.stroke : kbLive;
    if (drawing) {
      shown = Uint8Array.from(cls);
      paintStroke(shown, picture.width, picture.height, drawing);
    }
    ctx.putImageData(
      new ImageData(
        overlayPixels(picture, shown) as Uint8ClampedArray<ArrayBuffer>,
        picture.width,
        picture.height,
      ),
      0,
      0,
    );
    // The boxes left out are outlined, and so is the one being dragged.
    ctx.lineWidth = Math.max(1, picture.width / 400);
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = "#b00020";
    const rects = settings.marks.flatMap((m) => (m.kind === "box" ? [m.rect] : []));
    if (live?.kind === "box")
      rects.push({ x0: live.from[0], y0: live.from[1], x1: live.to[0], y1: live.to[1] });
    for (const r of rects)
      ctx.strokeRect(
        Math.min(r.x0, r.x1) * picture.width,
        Math.min(r.y0, r.y1) * picture.height,
        Math.abs(r.x1 - r.x0) * picture.width,
        Math.abs(r.y1 - r.y0) * picture.height,
      );
    ctx.setLineDash([]);
    if (settings.seed) {
      const x = settings.seed[0] * picture.width;
      const y = settings.seed[1] * picture.height;
      const r = Math.max(4, picture.width / 90);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.lineWidth = r / 2;
      ctx.strokeStyle = "#0b3d91";
      ctx.stroke();
    }
    // The scale bar, drawn here so the picture is shown once.
    const line = live?.kind === "bar" ? ([live.from, live.to] as [Point, Point]) : bar;
    if (line) {
      const r = Math.max(5, picture.width / 90);
      ctx.beginPath();
      ctx.moveTo(line[0][0] * picture.width, line[0][1] * picture.height);
      ctx.lineTo(line[1][0] * picture.width, line[1][1] * picture.height);
      ctx.lineWidth = r / 1.5;
      ctx.strokeStyle = "#b00020";
      ctx.stroke();
      for (const p of line) {
        ctx.beginPath();
        ctx.arc(p[0] * picture.width, p[1] * picture.height, r, 0, Math.PI * 2);
        ctx.fillStyle = "#fff";
        ctx.fill();
        ctx.lineWidth = r / 2;
        ctx.strokeStyle = "#b00020";
        ctx.stroke();
      }
    }
  }, [picture, cls, settings.marks, settings.seed, live, kbLive, bar]);

  const at = (e: { clientX: number; clientY: number }): Point => {
    const r = canvas.current!.getBoundingClientRect();
    return [
      clamp((e.clientX - r.left) / r.width, 0, 1),
      clamp((e.clientY - r.top) / r.height, 0, 1),
    ];
  };

  const addMark = (m: Mark) => onChange({ ...settings, marks: [...settings.marks, m] });
  const commitStroke = (stroke: Stroke) => addMark({ kind: "stroke", stroke });
  const commitBox = (a: Point, b: Point) => {
    if (Math.abs(a[0] - b[0]) < 0.004 || Math.abs(a[1] - b[1]) < 0.004) return;
    addMark({ kind: "box", rect: { x0: a[0], y0: a[1], x1: b[0], y1: b[1] } });
  };
  const commitBar = (a: Point, b: Point) => {
    if (Math.hypot((a[0] - b[0]) * picture.width, (a[1] - b[1]) * picture.height) >= 2)
      onBar?.([a, b]);
  };

  /** What a tap does where a drag would draw: click the sea, or make one dab. */
  const tapAt = (p: Point) => {
    const paint = PAINTS[tool];
    if (paint !== undefined) commitStroke({ paint, radius, points: [p] });
    else if (tool === "sea") onChange({ ...settings, seed: p });
  };

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.pointerType === "touch" && !armed) {
      // The picture scrolls with the page; only a tap that stays still acts.
      tap.current = { x: e.clientX, y: e.clientY, p: at(e) };
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = at(e);
    setCursor(p);
    const paint = PAINTS[tool];
    if (paint !== undefined) setLive({ kind: "stroke", stroke: { paint, radius, points: [p] } });
    else if (tool === "box") setLive({ kind: "box", from: p, to: p });
    else if (tool === "bar") setLive({ kind: "bar", from: p, to: p });
    else onChange({ ...settings, seed: p });
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (tap.current) {
      if (Math.hypot(e.clientX - tap.current.x, e.clientY - tap.current.y) > 10) tap.current = null;
      return;
    }
    const p = at(e);
    if (e.pointerType !== "touch") setHover(p);
    if (!live) return;
    if (live.kind === "stroke")
      setLive({ kind: "stroke", stroke: { ...live.stroke, points: [...live.stroke.points, p] } });
    else setLive({ ...live, to: p });
  }
  function up() {
    if (tap.current) {
      tapAt(tap.current.p);
      tap.current = null;
      return;
    }
    if (live?.kind === "stroke") commitStroke(live.stroke);
    else if (live?.kind === "box") commitBox(live.from, live.to);
    else if (live?.kind === "bar") commitBar(live.from, live.to);
    setLive(null);
  }

  function key(e: React.KeyboardEvent<HTMLCanvasElement>) {
    const step = (e.shiftKey ? 0.05 : 0.01) / zoom;
    const go = (dx: number, dy: number) => {
      e.preventDefault();
      const next: Point = [clamp(cursor[0] + dx, 0, 1), clamp(cursor[1] + dy, 0, 1)];
      setCursor(next);
      // While a stroke is being painted with the keyboard, each move paints on.
      setKbLive((k) => (k ? { ...k, points: [...k.points, next] } : k));
    };
    if (e.key === "ArrowLeft") return go(-step, 0);
    if (e.key === "ArrowRight") return go(step, 0);
    if (e.key === "ArrowUp") return go(0, -step);
    if (e.key === "ArrowDown") return go(0, step);
    if (e.key === "+" || e.key === "=")
      return setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)]!);
    if (e.key === "-") return setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)]!);
    if (e.key === "Escape") {
      if (kbLive) commitStroke(kbLive);
      setKbLive(null);
      return setPendingCorner(null);
    }
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    const paint = PAINTS[tool];
    if (paint !== undefined) {
      if (kbLive) {
        commitStroke(kbLive);
        setKbLive(null);
      } else setKbLive({ paint, radius, points: [cursor] });
    } else if (tool === "box" || tool === "bar") {
      if (pendingCorner) {
        if (tool === "box") commitBox(pendingCorner, cursor);
        else commitBar(pendingCorner, cursor);
        setPendingCorner(null);
      } else setPendingCorner(cursor);
    } else onChange({ ...settings, seed: cursor });
  }

  const undoable = settings.marks.length > 0;
  const hint = tools.find((t) => t.id === tool)!.hint;
  const brush = PAINTS[tool] !== undefined;
  const brushAt = hover ?? (focused ? cursor : null);
  return (
    <div className="ww-reader" data-testid="sea-reader">
      <div className="ww-seg ww-reader-tools" role="group" aria-label="Tools">
        {tools.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tool === t.id}
            data-testid={`tool-${t.id}`}
            onClick={() => {
              setTool(t.id);
              setPendingCorner(null);
              setKbLive(null);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className="ww-hint" data-testid="sea-hint">
        {settings.seed || tool !== "sea" ? hint : "Click the sea on the picture to start."}
      </p>
      <div className="ww-row ww-reader-view">
        <button
          type="button"
          className="ww-ghost"
          data-testid="reader-zoom-out"
          disabled={zoom === 1}
          onClick={() => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)]!)}
        >
          Zoom out
        </button>
        <button
          type="button"
          className="ww-ghost"
          data-testid="reader-zoom-in"
          disabled={zoom === ZOOMS[ZOOMS.length - 1]}
          onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)]!)}
        >
          Zoom in
        </button>
        <span className="ww-hint">{zoom === 1 ? "Whole picture" : `${zoom}× zoom`}</span>
        {coarse() && (
          <label className="ww-check" data-testid="draw-with-touch">
            <input type="checkbox" checked={armed} onChange={(e) => setArmed(e.target.checked)} />
            <span>Draw with touch (off: the picture scrolls, a tap still works)</span>
          </label>
        )}
      </div>
      <div className={`ww-reader-stage${zoom > 1 ? " is-zoomed" : ""}`}>
        <div className="ww-reader-inner" style={{ width: `${zoom * 100}%` }}>
          <canvas
            ref={canvas}
            className={`ww-reader-canvas${armed ? " is-armed" : ""}`}
            data-testid="sea-canvas"
            tabIndex={0}
            role="img"
            aria-label="Your map with the sea tinted blue. Arrow keys move the cross, Enter uses the tool, plus and minus zoom."
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={() => {
              tap.current = null;
              setLive(null);
            }}
            onPointerLeave={() => setHover(null)}
            onKeyDown={key}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              setKbLive(null);
            }}
          />
          {brush && brushAt && (
            <i
              className="ww-reader-brush"
              aria-hidden="true"
              style={{
                left: `${brushAt[0] * 100}%`,
                top: `${brushAt[1] * 100}%`,
                width: `${radius * 200}%`,
              }}
            />
          )}
          {focused && (
            <i
              className="ww-reader-cross"
              aria-hidden="true"
              style={{ left: `${cursor[0] * 100}%`, top: `${cursor[1] * 100}%` }}
            />
          )}
        </div>
      </div>
      <p className="ww-sr" role="status" aria-live="polite">
        {kbLive
          ? "Painting. Move with the arrow keys, Enter to stop."
          : pendingCorner
            ? "First corner set. Move to the other corner and press Enter."
            : ""}
      </p>
      <div className="ww-field">
        <div className="ww-field-head">
          <label htmlFor="ww-sea-tol">How close a colour must be to the sea&rsquo;s</label>
          <output htmlFor="ww-sea-tol">{positionOf(settings.tolerance)}</output>
        </div>
        <input
          id="ww-sea-tol"
          data-testid="sea-tolerance"
          type="range"
          min={0}
          max={100}
          step={1}
          value={positionOf(settings.tolerance)}
          onChange={(e) =>
            onChange({ ...settings, tolerance: toleranceOf(Number(e.target.value)) })
          }
        />
      </div>
      <label className="ww-check">
        <input
          type="checkbox"
          data-testid="sea-touching"
          checked={settings.touching}
          onChange={(e) => onChange({ ...settings, touching: e.target.checked })}
        />
        <span>Only what touches the click. A coast stops it, so line art works.</span>
      </label>
      {brush && (
        <div className="ww-field">
          <div className="ww-field-head">
            <label htmlFor="ww-sea-brush">Brush size</label>
            <output htmlFor="ww-sea-brush">{size}%</output>
          </div>
          <input
            id="ww-sea-brush"
            type="range"
            min={0.25}
            max={8}
            step={0.25}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
          />
        </div>
      )}
      <div className="ww-row">
        <button
          type="button"
          className="ww-ghost"
          data-testid="sea-undo"
          disabled={!undoable}
          onClick={() => onChange({ ...settings, marks: settings.marks.slice(0, -1) })}
        >
          Take back the last mark
        </button>
        <button
          type="button"
          className="ww-ghost"
          data-testid="sea-clear"
          disabled={!undoable}
          onClick={() => onChange({ ...settings, marks: [] })}
        >
          Clear my marks
        </button>
      </div>
      {boxes > 0 && (
        <p className="ww-hint" data-testid="sea-boxes">
          {boxes === 1 ? "1 box" : `${boxes} boxes`} left out.
        </p>
      )}
      <p className="ww-reader-legend ww-hint">
        <i className="ww-reader-swatch is-sea" /> sea <i className="ww-reader-swatch is-land" />{" "}
        land (lightly tinted) <i className="ww-reader-swatch is-gap" /> not the map
      </p>
      <p className="ww-hint">
        Pale ice or sand close to the sea&rsquo;s colour can be read wrongly. Paint it with the
        right brush.
      </p>
      {settings.seed && (
        <p className="ww-hint" data-testid="sea-words" aria-live="polite">
          {readWords(share)}
        </p>
      )}
    </div>
  );
}
