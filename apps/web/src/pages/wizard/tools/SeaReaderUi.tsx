/**
 * "Find the sea": the coloured map with the sea tinted over it, the tools to read it (click the
 * sea, leave out a box, three brushes), the slider for how close a colour must be and the switch
 * for "only what touches". Everything it knows is in the settings it is given; the reading itself
 * is in seaReader.ts. The picture takes a pointer or the keyboard: the arrow keys move a cross,
 * Enter does what the pointer would.
 */
import { useEffect, useRef, useState } from "react";
import {
  GAP,
  LAND,
  type PixelClass,
  type ReadShare,
  type ReaderSettings,
  type RgbaPicture,
  type Stroke,
  SEA,
  overlayPixels,
  paintStroke,
  readWords,
} from "./seaReader.ts";

export type ReaderTool = "sea" | "box" | "land" | "water" | "gap";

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
];

const PAINTS: Partial<Record<ReaderTool, PixelClass>> = { water: SEA, land: LAND, gap: GAP };

export function SeaReader({
  picture,
  cls,
  share,
  settings,
  onChange,
}: {
  picture: RgbaPicture;
  cls: Uint8Array;
  share: ReadShare;
  settings: ReaderSettings;
  onChange: (s: ReaderSettings) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<ReaderTool>("sea");
  const [size, setSize] = useState(2);
  const [live, setLive] = useState<
    | { kind: "stroke"; stroke: Stroke }
    | { kind: "box"; from: [number, number]; to: [number, number] }
    | null
  >(null);
  const [cursor, setCursor] = useState<[number, number]>([0.5, 0.5]);
  const [pendingCorner, setPendingCorner] = useState<[number, number] | null>(null);
  const [focused, setFocused] = useState(false);
  const radius = size / 100;

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    cv.width = picture.width;
    cv.height = picture.height;
    // A stroke being drawn shows as it goes.
    let shown = cls;
    if (live?.kind === "stroke") {
      shown = Uint8Array.from(cls);
      paintStroke(shown, picture.width, picture.height, live.stroke);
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
    const boxes = settings.excluded.slice();
    if (live?.kind === "box")
      boxes.push({ x0: live.from[0], y0: live.from[1], x1: live.to[0], y1: live.to[1] });
    for (const r of boxes)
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
  }, [picture, cls, settings.excluded, settings.seed, live]);

  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = canvas.current!.getBoundingClientRect();
    return [
      Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    ];
  };

  const commitStroke = (stroke: Stroke) =>
    onChange({ ...settings, strokes: [...settings.strokes, stroke] });
  const commitBox = (a: [number, number], b: [number, number]) => {
    if (Math.abs(a[0] - b[0]) < 0.004 || Math.abs(a[1] - b[1]) < 0.004) return;
    onChange({
      ...settings,
      excluded: [...settings.excluded, { x0: a[0], y0: a[1], x1: b[0], y1: b[1] }],
    });
  };

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = at(e);
    setCursor(p);
    const paint = PAINTS[tool];
    if (paint !== undefined) setLive({ kind: "stroke", stroke: { paint, radius, points: [p] } });
    else if (tool === "box") setLive({ kind: "box", from: p, to: p });
    else onChange({ ...settings, seed: p });
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!live) return;
    const p = at(e);
    if (live.kind === "stroke")
      setLive({ kind: "stroke", stroke: { ...live.stroke, points: [...live.stroke.points, p] } });
    else setLive({ ...live, to: p });
  }
  function up() {
    if (live?.kind === "stroke") commitStroke(live.stroke);
    else if (live?.kind === "box") commitBox(live.from, live.to);
    setLive(null);
  }

  function key(e: React.KeyboardEvent<HTMLCanvasElement>) {
    const step = e.shiftKey ? 0.05 : 0.01;
    const move = (dx: number, dy: number) => {
      e.preventDefault();
      setCursor(([x, y]) => [Math.min(1, Math.max(0, x + dx)), Math.min(1, Math.max(0, y + dy))]);
    };
    if (e.key === "ArrowLeft") return move(-step, 0);
    if (e.key === "ArrowRight") return move(step, 0);
    if (e.key === "ArrowUp") return move(0, -step);
    if (e.key === "ArrowDown") return move(0, step);
    if (e.key === "Escape") return setPendingCorner(null);
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    const paint = PAINTS[tool];
    if (paint !== undefined) commitStroke({ paint, radius, points: [cursor] });
    else if (tool === "box") {
      if (pendingCorner) {
        commitBox(pendingCorner, cursor);
        setPendingCorner(null);
      } else setPendingCorner(cursor);
    } else onChange({ ...settings, seed: cursor });
  }

  const undoable = settings.strokes.length + settings.excluded.length > 0;
  const hint = TOOLS.find((t) => t.id === tool)!.hint;
  const brush = PAINTS[tool] !== undefined;
  return (
    <div className="ww-reader" data-testid="sea-reader">
      <div className="ww-seg ww-reader-tools" role="group" aria-label="Tools">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tool === t.id}
            data-testid={`tool-${t.id}`}
            onClick={() => {
              setTool(t.id);
              setPendingCorner(null);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className="ww-hint" data-testid="sea-hint">
        {settings.seed ? hint : "Click the sea on the picture to start."}
      </p>
      <div className="ww-reader-stage">
        <canvas
          ref={canvas}
          className="ww-reader-canvas"
          data-testid="sea-canvas"
          tabIndex={0}
          role="img"
          aria-label="Your map with the sea tinted blue. Arrow keys move the cross, Enter uses the tool."
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={() => setLive(null)}
          onKeyDown={key}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        {focused && (
          <i
            className="ww-reader-cross"
            aria-hidden="true"
            style={{ left: `${cursor[0] * 100}%`, top: `${cursor[1] * 100}%` }}
          />
        )}
      </div>
      <div className="ww-field">
        <div className="ww-field-head">
          <label htmlFor="ww-sea-tol">How close a colour must be to the sea&rsquo;s</label>
          <output htmlFor="ww-sea-tol">{Math.round(settings.tolerance * 100)}%</output>
        </div>
        <input
          id="ww-sea-tol"
          data-testid="sea-tolerance"
          type="range"
          min={1}
          max={40}
          step={1}
          value={Math.round(settings.tolerance * 100)}
          onChange={(e) => onChange({ ...settings, tolerance: Number(e.target.value) / 100 })}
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
            min={1}
            max={8}
            step={0.5}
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
          onClick={() => {
            // The last thing drawn: a stroke, else the last box.
            if (settings.strokes.length > 0)
              onChange({ ...settings, strokes: settings.strokes.slice(0, -1) });
            else onChange({ ...settings, excluded: settings.excluded.slice(0, -1) });
          }}
        >
          Take back the last mark
        </button>
        <button
          type="button"
          className="ww-ghost"
          data-testid="sea-clear"
          disabled={!undoable}
          onClick={() => onChange({ ...settings, strokes: [], excluded: [] })}
        >
          Clear my marks
        </button>
      </div>
      {settings.excluded.length > 0 && (
        <p className="ww-hint" data-testid="sea-boxes">
          {settings.excluded.length === 1 ? "1 box" : `${settings.excluded.length} boxes`} left out.
        </p>
      )}
      <p className="ww-reader-legend ww-hint">
        <i className="ww-reader-swatch is-sea" /> sea <i className="ww-reader-swatch is-land" />{" "}
        land <i className="ww-reader-swatch is-gap" /> not the map
      </p>
      {settings.seed && (
        <p className="ww-hint" data-testid="sea-words" aria-live="polite">
          {readWords(share)}
        </p>
      )}
    </div>
  );
}
