/**
 * Painting a heat map's values on the map (stage 57): Raise, Lower, Set, Smooth and Erase under a
 * round brush, with its size, strength and softness in a bar. Alt-click (a long press on a phone)
 * picks the value under the pointer for Set. The grid changes in place and is drawn at once; it is
 * saved as its picture a moment after the last stroke, and when painting ends.
 */
import { makeView, type ViewState } from "@frontier/geo";
import { type MapFile, type MapImage, planarSpace } from "@frontier/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type Brush,
  BRUSH_MODES,
  type BrushMode,
  dab,
  sayValue,
  strokeDabs,
  valueAt,
} from "../../map/heat.ts";
import { stretchOf, toCell, type HeatFrame } from "../../map/heatSources.ts";
import { changedGrid, heatGrid, type HeatGrid } from "../../map/heatStore.ts";
import { saveGrid } from "./HeatFields.tsx";
import { useToast } from "../ui/Toast.tsx";
import "./HeatBrush.css";

/** The brush as it was last left, while the app is open. */
const remembered: Omit<Brush, "radius" | "value"> & { size: number } = {
  mode: "raise",
  strength: 0.5,
  softness: 0.6,
  size: 40,
};

export function HeatBrush({
  map,
  image,
  view,
  size,
  phone,
  onSaved,
  onDone,
}: {
  map: MapFile;
  image: MapImage;
  view: ViewState;
  size: { width: number; height: number };
  phone: boolean;
  /** The heat map as saved: its picture may have moved, and it is marked painted on. */
  onSaved: (next: MapImage) => void;
  onDone: () => void;
}) {
  const heat = image.heat!;
  const toast = useToast();
  const [mode, setMode] = useState<BrushMode>(remembered.mode);
  const [brushSize, setBrushSize] = useState(remembered.size);
  const [strength, setStrength] = useState(remembered.strength);
  const [softness, setSoftness] = useState(remembered.softness);
  const [value, setValue] = useState(() => (heat.range[0] + heat.range[1]) / 2);
  useEffect(() => {
    Object.assign(remembered, { mode, size: brushSize, strength, softness });
  }, [mode, brushSize, strength, softness]);
  const [pointer, setPointer] = useState<{ x: number; y: number; value: number | null } | null>(
    null,
  );
  const grid = heatGrid(image);
  const v = makeView(view, size.width, size.height);
  const space = planarSpace(map.space);
  const frameOf = (g: HeatGrid): HeatFrame => ({ space, extent: image.extent, w: g.w, h: g.h });

  /** Where a point of the screen is on the grid, in cells; null off the map. */
  const cellAt = (x: number, y: number, g: HeatGrid): [number, number] | null => {
    const at = v.unproject(x, y);
    return at ? toCell(frameOf(g), at) : null;
  };
  /** The value under a point of the screen. */
  const valueUnder = (x: number, y: number, g: HeatGrid): number | null => {
    const c = cellAt(x, y, g);
    return c ? valueAt(g.values, g.w, g.h, c[0] / g.w, c[1] / g.h) : null;
  };

  // Saving: a moment after the last stroke, and when painting ends.
  const dirty = useRef(false);
  const timer = useRef<number | null>(null);
  const latest = useRef(image);
  latest.current = image;
  const save = useCallback(async () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    const g = heatGrid(latest.current);
    if (!dirty.current || !g) return;
    dirty.current = false;
    try {
      const now = latest.current;
      onSaved(await saveGrid(map, now, g, { ...now.heat!, painted: true }));
    } catch {
      dirty.current = true;
      toast({ message: "The painting could not be saved. Check the connection; it is kept here." });
    }
  }, [map, onSaved, toast]);
  useEffect(() => () => void save(), [save]);

  const stroke = useRef<{ id: number; last: [number, number] } | null>(null);
  const frame = useRef<number | null>(null);
  const redraw = (g: HeatGrid) => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      changedGrid(g);
    });
  };

  function paintAt(x: number, y: number, g: HeatGrid) {
    const c = cellAt(x, y, g);
    const below = cellAt(x, y + brushSize, g);
    if (!c || !below) return;
    const radius = Math.max(0.5, Math.abs(below[1] - c[1]));
    const brush: Brush = { mode, radius, strength, softness, value };
    const stretch = stretchOf(frameOf(g));
    const wrap = space.kind === "sphere" && image.extent[2] - image.extent[0] >= 360;
    const from = stroke.current?.last ?? c;
    for (const at of strokeDabs(from, c, radius)) {
      // On a flat map the brush is round on the grid; on a globe it is round on the ball.
      const s = space.kind === "sphere" ? stretch(at[1]) : 1;
      dab(g.values, g.w, g.h, at[0], at[1], brush, heat.range, s, wrap);
    }
    if (stroke.current) stroke.current.last = c;
    dirty.current = true;
    redraw(g);
  }

  const local = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };

  // Keys: [ and ] the size, with Shift the strength; 1 to 5 the brush; Escape ends painting.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onDone();
      } else if (e.code === "BracketLeft" || e.code === "BracketRight") {
        e.preventDefault();
        const up = e.code === "BracketRight";
        if (e.shiftKey) setStrength((s) => Math.max(0.05, Math.min(1, s + (up ? 0.1 : -0.1))));
        else setBrushSize((s) => Math.max(4, Math.min(300, Math.round(s * (up ? 1.25 : 0.8)))));
      } else if (/^[1-5]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setMode(BRUSH_MODES[Number(e.key) - 1]![0]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);

  const hold = useRef<number | null>(null);
  // The wheel still zooms the map under the brush.
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = layer.current;
    if (!el) return;
    const pass = (e: WheelEvent) => {
      const map = el.parentElement?.querySelector<HTMLCanvasElement>(".map-top");
      if (!map) return;
      e.preventDefault();
      map.dispatchEvent(new WheelEvent("wheel", e));
    };
    el.addEventListener("wheel", pass, { passive: false });
    return () => el.removeEventListener("wheel", pass);
  }, []);
  const readout =
    pointer && pointer.value !== null
      ? `${image.name}: ${sayValue(pointer.value, heat.unit)}`
      : null;
  return (
    <>
      <div
        ref={layer}
        className="heat-brush"
        role="application"
        aria-label={`Paint ${image.name}`}
        style={{ cursor: "none" }}
        onPointerDown={(e) => {
          if (!grid || e.button !== 0 || stroke.current) return;
          e.stopPropagation();
          const p = local(e);
          if (e.altKey) {
            const found = valueUnder(p.x, p.y, grid);
            if (found !== null) {
              setValue(found);
              setMode("set");
            }
            return;
          }
          e.currentTarget.setPointerCapture(e.pointerId);
          const c = cellAt(p.x, p.y, grid);
          if (!c) return;
          stroke.current = { id: e.pointerId, last: c };
          if (e.pointerType === "touch") {
            // A long press without moving picks the value instead.
            hold.current = window.setTimeout(() => {
              const found = valueUnder(p.x, p.y, grid);
              if (found !== null) {
                setValue(found);
                setMode("set");
              }
              stroke.current = null;
            }, 600);
          } else paintAt(p.x, p.y, grid);
        }}
        onPointerMove={(e) => {
          const p = local(e);
          if (grid) setPointer({ ...p, value: valueUnder(p.x, p.y, grid) });
          if (!grid || stroke.current?.id !== e.pointerId) return;
          e.stopPropagation();
          if (hold.current !== null) {
            window.clearTimeout(hold.current);
            hold.current = null;
          }
          paintAt(p.x, p.y, grid);
        }}
        onPointerUp={(e) => {
          if (hold.current !== null) {
            window.clearTimeout(hold.current);
            hold.current = null;
            const p = local(e);
            if (grid && stroke.current) paintAt(p.x, p.y, grid);
          }
          if (stroke.current?.id !== e.pointerId) return;
          stroke.current = null;
          if (timer.current !== null) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => void save(), 1500);
        }}
        onPointerCancel={() => {
          stroke.current = null;
        }}
        onPointerLeave={() => setPointer(null)}
      >
        {pointer && (
          <svg
            className="heat-brush-ring"
            width={size.width}
            height={size.height}
            aria-hidden="true"
          >
            <circle cx={pointer.x} cy={pointer.y} r={brushSize} />
            <circle
              cx={pointer.x}
              cy={pointer.y}
              r={brushSize * (1 - softness)}
              className="is-inner"
            />
          </svg>
        )}
        {readout && !phone && pointer && (
          <span
            className="heat-brush-tag"
            style={{ left: pointer.x + brushSize + 8, top: pointer.y }}
          >
            {readout}
          </span>
        )}
      </div>
      <div
        className={
          phone ? "image-frame-bar heat-brush-bar is-phone" : "image-frame-bar heat-brush-bar"
        }
        role="toolbar"
        aria-label={`Painting ${image.name}`}
      >
        <span className="paint-kinds" role="radiogroup" aria-label="Brush">
          {BRUSH_MODES.map(([m, words], i) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              className={mode === m ? "is-on" : ""}
              title={`${words} (${i + 1})`}
              onClick={() => setMode(m)}
            >
              {words}
            </button>
          ))}
        </span>
        {mode === "set" && (
          <label>
            Value
            <input
              type="number"
              step="any"
              aria-label="Value to set"
              value={Math.round(value * 1000) / 1000}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n))
                  setValue(Math.max(heat.range[0], Math.min(heat.range[1], n)));
              }}
            />
          </label>
        )}
        <label>
          Size
          <input
            type="range"
            min="4"
            max="300"
            aria-label="Brush size"
            value={brushSize}
            onChange={(e) => setBrushSize(Number(e.target.value))}
          />
        </label>
        <label>
          Strength
          <input
            type="range"
            min="0.05"
            max="1"
            step="0.05"
            aria-label="Strength"
            value={strength}
            onChange={(e) => setStrength(Number(e.target.value))}
          />
        </label>
        {!phone && (
          <label>
            Softness
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              aria-label="Softness"
              value={softness}
              onChange={(e) => setSoftness(Number(e.target.value))}
            />
          </label>
        )}
        {phone && readout && <span className="heat-brush-read">{readout}</span>}
        <button
          type="button"
          className="primary"
          onClick={() => {
            void save();
            onDone();
          }}
        >
          Done
        </button>
      </div>
    </>
  );
}
