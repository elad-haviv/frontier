/**
 * "Where it lies", for a map of one part of the world: its size from the scale bar (draw along the
 * bar on the picture and type its length), then its place by dragging it on a small world that
 * zooms in on it. The maths is in placement.ts; the box it makes goes to the parent as degrees.
 * Both pictures take a pointer or the keyboard: arrows move a cross or the map, Enter and + and -
 * do what a click and a zoom would.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Box } from "./importModel.ts";
import {
  type Centre,
  EARTH_RADIUS_KM,
  type LengthUnit,
  type Point,
  boxAround,
  centreOf,
  kmPerPixel,
  placedWords,
  placementProblem,
  pointOnView,
  sizeKm,
  spotOnView,
  viewFor,
} from "./placement.ts";

export interface PictureRgba {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A step of graticule that gives a handful of lines across a window of this many degrees. */
function gratStep(span: number): number {
  for (const s of [1, 2, 5, 10, 15, 30, 45, 90]) if (span / s <= 8) return s;
  return 90;
}

export function PartPlacer({
  pixels,
  radiusKm = EARTH_RADIUS_KM,
  start,
  onBox,
  onReady,
  bar,
  onBar,
  showPicture = true,
}: {
  /** The picture to draw the scale bar on and to lay on the small world. */
  pixels: PictureRgba;
  radiusKm?: number;
  /** The box the edges say now, to start from. */
  start: Box;
  onBox: (b: Box | null) => void;
  /** Whether a size has been given (the flow waits for it). */
  onReady: (ready: boolean) => void;
  /** The scale bar drawn on the picture, kept by the parent so it can be drawn on whichever picture is shown. */
  bar: [Point, Point] | null;
  onBar: (b: [Point, Point] | null) => void;
  /** Draw the picture here for the bar. When the picture is drawn elsewhere (the sea reader), say where. */
  showPicture?: boolean;
}) {
  const barCanvas = useRef<HTMLCanvasElement>(null);
  const worldCanvas = useRef<HTMLCanvasElement>(null);
  const a = bar?.[0] ?? null;
  const b = bar?.[1] ?? null;
  const [dragging, setDragging] = useState(false);
  const [length, setLength] = useState("");
  const [unit, setUnit] = useState<LengthUnit>("km");
  const [typedWidth, setTypedWidth] = useState("");
  const [cross, setCross] = useState<Point>([0.5, 0.5]);
  const [pendingA, setPendingA] = useState<Point | null>(null);
  const [centre, setCentre] = useState<Centre>(centreOf(start));
  const [view, setView] = useState<Box | null>(null);
  const [drag, setDrag] = useState(false);

  // How many kilometres a pixel stands for: from the width typed, or from the bar and its length.
  const perPixel = useMemo((): number | null => {
    const tw = Number(typedWidth);
    if (typedWidth.trim() !== "" && tw > 0 && Number.isFinite(tw)) return tw / pixels.width;
    if (!a || !b) return null;
    return kmPerPixel(a, b, Number(length), unit, pixels.width, pixels.height);
  }, [typedWidth, a, b, length, unit, pixels.width, pixels.height]);
  const size = perPixel === null ? null : sizeKm(perPixel, pixels.width, pixels.height);
  const placed = size ? boxAround(centre, size.widthKm, size.heightKm, radiusKm) : null;
  const problem = placed ? placementProblem(placed) : null;

  const sizeKey = size ? `${Math.round(size.widthKm)}x${Math.round(size.heightKm)}` : "";
  useEffect(() => {
    onReady(placed !== null && problem === null);
    onBox(placed && !problem ? placed.box : null);
    // The box changes with the size and the centre; the parent takes it as degrees.
  }, [sizeKey, centre.lat, centre.lon, problem]);

  // The small world shows a window round the box, fitted again when the size changes.
  useEffect(() => {
    if (placed && !problem) setView(viewFor(placed.box));
  }, [sizeKey]);
  const fit = () => placed && !problem && setView(viewFor(placed.box));

  // ---- The scale bar picture ---------------------------------------------------------------
  useEffect(() => {
    const cv = barCanvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    cv.width = pixels.width;
    cv.height = pixels.height;
    ctx.putImageData(
      new ImageData(pixels.data as Uint8ClampedArray<ArrayBuffer>, pixels.width, pixels.height),
      0,
      0,
    );
    const r = Math.max(5, pixels.width / 90);
    const mark = (p: Point) => {
      ctx.beginPath();
      ctx.arc(p[0] * pixels.width, p[1] * pixels.height, r, 0, Math.PI * 2);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.lineWidth = r / 2;
      ctx.strokeStyle = "#b00020";
      ctx.stroke();
    };
    if (a && b) {
      ctx.beginPath();
      ctx.moveTo(a[0] * pixels.width, a[1] * pixels.height);
      ctx.lineTo(b[0] * pixels.width, b[1] * pixels.height);
      ctx.lineWidth = r / 1.5;
      ctx.strokeStyle = "#b00020";
      ctx.stroke();
      mark(a);
      mark(b);
    } else if (pendingA) mark(pendingA);
  }, [pixels, a, b, pendingA]);

  const pointOf = (cv: HTMLCanvasElement, e: { clientX: number; clientY: number }): Point => {
    const r = cv.getBoundingClientRect();
    return [
      clamp((e.clientX - r.left) / r.width, 0, 1),
      clamp((e.clientY - r.top) / r.height, 0, 1),
    ];
  };
  const barDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = pointOf(e.currentTarget, e);
    onBar([p, p]);
    setDragging(true);
  };
  const barMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragging && a) onBar([a, pointOf(e.currentTarget, e)]);
  };
  const barUp = () => setDragging(false);
  const barKey = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const go = (dx: number, dy: number) => {
      e.preventDefault();
      setCross(([x, y]) => [clamp(x + dx, 0, 1), clamp(y + dy, 0, 1)]);
    };
    if (e.key === "ArrowLeft") return go(-step, 0);
    if (e.key === "ArrowRight") return go(step, 0);
    if (e.key === "ArrowUp") return go(0, -step);
    if (e.key === "ArrowDown") return go(0, step);
    if (e.key === "Escape") return setPendingA(null);
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (pendingA) {
      onBar([pendingA, cross]);
      setPendingA(null);
    } else setPendingA(cross);
  };

  // ---- The small world ----------------------------------------------------------------------
  useEffect(() => {
    const cv = worldCanvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const W = 640;
    const H = 320;
    cv.width = W;
    cv.height = H;
    ctx.fillStyle = "#2b4f7c";
    ctx.fillRect(0, 0, W, H);
    const v = view ?? { latMinDeg: -90, latMaxDeg: 90, lonMinDeg: -180, lonMaxDeg: 180 };
    const at = (lat: number, lon: number) => {
      const s = spotOnView(v, { lat, lon });
      return [s.x * W, s.y * H] as const;
    };
    // The graticule, labelled.
    const step = gratStep(v.lonMaxDeg - v.lonMinDeg);
    ctx.font = "12px system-ui, sans-serif";
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgb(255 255 255 / 0.28)";
    ctx.fillStyle = "rgb(255 255 255 / 0.85)";
    for (let lon = Math.ceil(v.lonMinDeg / step) * step; lon <= v.lonMaxDeg; lon += step) {
      const [x] = at(0, lon);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
      ctx.fillText(`${Math.abs(lon)}°${lon < 0 ? "W" : lon > 0 ? "E" : ""}`, x + 3, H - 4);
    }
    for (let lat = Math.ceil(v.latMinDeg / step) * step; lat <= v.latMaxDeg; lat += step) {
      const [, y] = at(lat, 0);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
      ctx.fillText(`${Math.abs(lat)}°${lat < 0 ? "S" : lat > 0 ? "N" : ""}`, 3, y - 3);
    }
    // The picture, laid where it would go.
    if (placed && !problem) {
      const [x0, y0] = at(placed.box.latMaxDeg, placed.box.lonMinDeg);
      const [x1, y1] = at(placed.box.latMinDeg, placed.box.lonMaxDeg);
      const tmp = document.createElement("canvas");
      tmp.width = pixels.width;
      tmp.height = pixels.height;
      tmp
        .getContext("2d")
        ?.putImageData(
          new ImageData(pixels.data as Uint8ClampedArray<ArrayBuffer>, pixels.width, pixels.height),
          0,
          0,
        );
      ctx.globalAlpha = 0.7;
      ctx.drawImage(tmp, x0, y0, x1 - x0, y1 - y0);
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#fff";
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      ctx.lineWidth = 1;
      ctx.strokeStyle = "#b00020";
      ctx.strokeRect(x0 - 1.5, y0 - 1.5, x1 - x0 + 3, y1 - y0 + 3);
    }
  }, [
    view,
    placed?.box.latMinDeg,
    placed?.box.lonMinDeg,
    placed?.box.latMaxDeg,
    placed?.box.lonMaxDeg,
    pixels,
    problem,
  ]);

  const moveTo = (e: { clientX: number; clientY: number }, cv: HTMLCanvasElement) => {
    if (!view) return;
    const [x, y] = pointOf(cv, e);
    const c = pointOnView(view, x, y);
    setCentre({ lat: clamp(c.lat, -90, 90), lon: clamp(c.lon, -180, 180) });
  };
  const worldDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!size) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(true);
    moveTo(e, e.currentTarget);
  };
  const worldMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drag) moveTo(e, e.currentTarget);
  };
  const worldUp = () => {
    setDrag(false);
    // Dropped: the small world zooms in on where the map now lies.
    fit();
  };
  const zoom = (k: number) => {
    if (!view) return;
    const c = {
      lat: (view.latMinDeg + view.latMaxDeg) / 2,
      lon: (view.lonMinDeg + view.lonMaxDeg) / 2,
    };
    const lonSpan = clamp((view.lonMaxDeg - view.lonMinDeg) * k, 4, 360);
    const latSpan = lonSpan / 2;
    const lonMin = clamp(c.lon - lonSpan / 2, -180, 180 - lonSpan);
    const latMin = clamp(c.lat - latSpan / 2, -90, 90 - latSpan);
    setView({
      lonMinDeg: lonMin,
      lonMaxDeg: lonMin + lonSpan,
      latMinDeg: latMin,
      latMaxDeg: latMin + latSpan,
    });
  };
  const worldKey = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const step = e.shiftKey ? 5 : 1;
    const go = (dlat: number, dlon: number) => {
      e.preventDefault();
      setCentre((c) => ({
        lat: clamp(c.lat + dlat, -90, 90),
        lon: clamp(c.lon + dlon, -180, 180),
      }));
    };
    if (e.key === "ArrowLeft") return go(0, -step);
    if (e.key === "ArrowRight") return go(0, step);
    if (e.key === "ArrowUp") return go(step, 0);
    if (e.key === "ArrowDown") return go(-step, 0);
    if (e.key === "+" || e.key === "=") return zoom(0.5);
    if (e.key === "-") return zoom(2);
    if (e.key === "Enter") fit();
  };

  return (
    <div className="ww-part" data-testid="part-placer">
      <h3 className="ww-import-h">How big is it?</h3>
      <p className="ww-hint">
        Draw a line along the map&rsquo;s scale bar, then type how long the bar says it is.
      </p>
      {!showPicture && (
        <p className="ww-hint" data-testid="scale-where">
          Choose <b>Scale bar</b> in the tools above the picture and drag along the bar.
        </p>
      )}
      <div className="ww-reader-stage" hidden={!showPicture}>
        <canvas
          ref={barCanvas}
          className="ww-reader-canvas"
          data-testid="scale-canvas"
          tabIndex={0}
          role="img"
          aria-label="Your map. Drag along the scale bar. With the keyboard, arrow keys move the cross and Enter sets the two ends of the bar."
          onPointerDown={barDown}
          onPointerMove={barMove}
          onPointerUp={barUp}
          onPointerCancel={barUp}
          onKeyDown={barKey}
        />
      </div>
      <div className="ww-import-grid">
        <label>
          <span>The bar is</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            value={length}
            data-testid="scale-length"
            aria-label="Length of the scale bar"
            onChange={(e) => setLength(e.target.value)}
          />
          <select
            aria-label="Unit"
            value={unit}
            data-testid="scale-unit"
            onChange={(e) => setUnit(e.target.value as LengthUnit)}
          >
            <option value="km">km</option>
            <option value="mi">miles</option>
          </select>
        </label>
        <label>
          <span>Or the whole picture is</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            value={typedWidth}
            data-testid="scale-width"
            aria-label="Width of the whole picture, in kilometres"
            onChange={(e) => setTypedWidth(e.target.value)}
          />
          <span>km wide</span>
        </label>
      </div>
      {!size && (
        <p className="ww-hint" data-testid="scale-missing">
          Draw the bar and type its length to see where the map can go.
        </p>
      )}
      {size && (
        <>
          <h3 className="ww-import-h">Where does it lie?</h3>
          <p className="ww-hint">
            Drag the map on the small world. It zooms in on where you drop it.
          </p>
          <div className="ww-reader-stage">
            <canvas
              ref={worldCanvas}
              className="ww-reader-canvas ww-part-world"
              data-testid="world-canvas"
              tabIndex={0}
              role="img"
              aria-label="A small world with your map on it. Drag to move the map. Arrow keys move it by a degree, plus and minus zoom."
              onPointerDown={worldDown}
              onPointerMove={worldMove}
              onPointerUp={worldUp}
              onPointerCancel={() => setDrag(false)}
              onKeyDown={worldKey}
            />
          </div>
          <div className="ww-row">
            <button
              type="button"
              className="ww-ghost"
              data-testid="world-zoom-in"
              onClick={() => zoom(0.5)}
            >
              Zoom in
            </button>
            <button
              type="button"
              className="ww-ghost"
              data-testid="world-zoom-out"
              onClick={() => zoom(2)}
            >
              Zoom out
            </button>
            <button type="button" className="ww-ghost" onClick={fit}>
              Fit the map
            </button>
          </div>
          <p className="ww-hint" data-testid="part-words" aria-live="polite">
            {placedWords(size.widthKm, size.heightKm, centre)}
            {placed?.moved ? " It was moved back inside the world." : ""}
          </p>
          {problem && (
            <p className="ww-import-error" role="alert">
              {problem}
            </p>
          )}
        </>
      )}
    </div>
  );
}
