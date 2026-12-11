import { PROJECTIONS, type ProjectionId, switchView, type ViewState } from "@frontier/geo";
import { Globe, Map as MapIcon, Maximize2, Minus, Plus, ScanSearch, Settings2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { IconButton } from "../ui/IconButton.tsx";
import { Tip } from "../ui/Tip.tsx";
import "./MapViewControls.css";

/**
 * The view, in the map's bottom right corner (stage 49): on a globe, Globe | Flat | a projection;
 * a compass that always points north and opens Turn; and zoom. They are about looking at the map,
 * not the map itself, so they sit on it rather than in the bar.
 */
export function MapViewControls({
  phone,
  sphere,
  view,
  size,
  onView,
  turning,
  onTurning,
  onExact,
  onSpin,
  onStopFocus,
  onZoom,
  onWhole,
}: {
  /** On a phone the choice of view is one list, to keep the corner small. */
  phone: boolean;
  /** A globe's map: it has the choice of view, and a compass. */
  sphere: boolean;
  view: ViewState | null;
  size: { width: number; height: number };
  onView: (view: ViewState) => void;
  turning: boolean;
  onTurning: (turning: boolean) => void;
  /** Opens the exact numbers of the turn: a double-click on the compass (stage 51). */
  onExact: () => void;
  /** Turns the view about the middle by this many degrees, clockwise: a drag round the compass. */
  onSpin: (degrees: number) => void;
  onStopFocus: () => void;
  onZoom: (factor: number) => void;
  onWhole: () => void;
}) {
  const kind = view?.kind;
  const go = (to: "globe" | "plate" | ProjectionId) => {
    if (!view) return;
    onView(switchView(view, to, size.width, size.height));
    if (to === "globe" || to === "plate") onStopFocus();
  };
  // North on the screen: a projection can be turned about its middle; a globe and a flat map
  // always have north up, and the needle says how far the middle is from the equator instead.
  const needle = view?.kind === "projected" ? -view.rotate[2] : 0;
  return (
    <div className="map-view-controls">
      {sphere && view && phone && (
        <div className="map-view-kind">
          <select
            aria-label="View"
            className="is-on"
            value={view.kind === "projected" ? view.projection : view.kind}
            onChange={(e) => go(e.target.value as "globe" | "plate" | ProjectionId)}
          >
            <option value="globe">Globe</option>
            <option value="plate">Flat</option>
            {PROJECTIONS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {sphere && view && !phone && (
        <div className="map-view-kind" role="group" aria-label="View">
          <Tip label="The globe">
            <button type="button" aria-pressed={kind === "globe"} onClick={() => go("globe")}>
              <Globe size={15} aria-hidden /> Globe
            </button>
          </Tip>
          <Tip label="Laid flat, longitude across and latitude down">
            <button type="button" aria-pressed={kind === "plate"} onClick={() => go("plate")}>
              <MapIcon size={15} aria-hidden /> Flat
            </button>
          </Tip>
          <Tip label="A projection of the globe">
            <select
              aria-label="Projection"
              className={kind === "projected" ? "is-on" : ""}
              value={view.kind === "projected" ? view.projection : ""}
              onChange={(e) => e.target.value && go(e.target.value as ProjectionId)}
            >
              <option value="" disabled>
                Projection
              </option>
              {PROJECTIONS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Tip>
        </div>
      )}
      <div className="map-zoom" role="group" aria-label="Zoom">
        {sphere && view && (
          <Compass
            needle={needle}
            projected={view.kind === "projected"}
            turning={turning}
            onClick={() => {
              if (view.kind === "projected") onTurning(!turning);
              // A globe and a flat map always have north up: a click faces the equator.
              else if (view.kind !== "flat" && view.lat !== 0) onView({ ...view, lat: 0 });
            }}
            onExact={onExact}
            onSpin={onSpin}
          />
        )}
        <IconButton
          label="Zoom out"
          icon={Minus}
          shortcut="map.zoomOut"
          onClick={() => onZoom(1 / 1.6)}
        />
        <IconButton label="Zoom in" icon={Plus} shortcut="map.zoomIn" onClick={() => onZoom(1.6)} />
        <IconButton
          label="Show the whole map"
          icon={Maximize2}
          shortcut="map.fit"
          onClick={onWhole}
        />
      </div>
    </div>
  );
}

/**
 * The compass (stage 51): its needle points north. On a projection, a drag round it turns the
 * drawing about the middle, a click turns Turn on or off, and a double-click opens the exact
 * numbers; on a globe a click faces north and a double-click opens the numbers.
 */
function Compass(p: {
  needle: number;
  projected: boolean;
  turning: boolean;
  onClick: () => void;
  onExact: () => void;
  onSpin: (degrees: number) => void;
}) {
  const drag = useRef<{ x: number; y: number; angle: number; moved: boolean } | null>(null);
  /** A drag round the compass is not also a click. */
  const dragged = useRef(false);
  const angleAt = (e: React.PointerEvent) => {
    const d = drag.current!;
    return (Math.atan2(e.clientY - d.y, e.clientX - d.x) * 180) / Math.PI;
  };
  return (
    <Tip
      label={p.projected ? "Turn" : "Face north"}
      note={
        p.projected
          ? "Drag round to turn about the middle · double-click for the numbers"
          : "Double-click for the numbers"
      }
    >
      <button
        type="button"
        className="map-compass"
        aria-label="Turn"
        aria-pressed={p.projected ? p.turning : undefined}
        onPointerDown={(e) => {
          dragged.current = false;
          if (!p.projected || e.button !== 0) return;
          const box = e.currentTarget.getBoundingClientRect();
          drag.current = {
            x: box.left + box.width / 2,
            y: box.top + box.height / 2,
            angle: 0,
            moved: false,
          };
          drag.current.angle = angleAt(e);
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const now = angleAt(e);
          let turn = now - d.angle;
          if (turn > 180) turn -= 360;
          if (turn < -180) turn += 360;
          if (!d.moved && Math.abs(turn) < 3) return;
          d.moved = true;
          dragged.current = true;
          d.angle = now;
          p.onSpin(turn);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onClick={() => {
          if (dragged.current) {
            dragged.current = false;
            return;
          }
          p.onClick();
        }}
        onDoubleClick={p.onExact}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <g style={{ transform: `rotate(${p.needle}deg)`, transformOrigin: "12px 12px" }}>
            <path d="M12 3 15 12H9z" className="map-compass-north" />
            <path d="M12 21 9 12h6z" className="map-compass-south" />
          </g>
        </svg>
      </button>
    </Tip>
  );
}

/**
 * While Turn is on (stage 51): says that a drag turns the globe beneath the projection, with the
 * exact numbers, Upright and Done.
 */
export function TurnBar(p: {
  phone: boolean;
  exact: boolean;
  onExact: () => void;
  /** Marking a box to focus on: the projection centres and zooms on it. */
  focusing: boolean;
  onFocus: () => void;
  onUpright: () => void;
  onDone: () => void;
}) {
  return (
    <div className="turn-bar" role="group" aria-label="Turning">
      <span className="turn-bar-say">
        {p.phone ? (
          "Drag to turn · twist to spin"
        ) : (
          <>
            Drag to turn the globe · <kbd>Shift</kbd> about the middle
          </>
        )}
      </span>
      <IconButton
        label="The exact numbers"
        icon={Settings2}
        aria-pressed={p.exact}
        onClick={p.onExact}
      />
      <IconButton
        label="Focus on a region"
        icon={ScanSearch}
        showLabel={!p.phone}
        className="quiet"
        aria-pressed={p.focusing}
        onClick={p.onFocus}
      />
      <Tip label="North straight up, the equator level">
        <button type="button" className="quiet" onClick={p.onUpright}>
          Upright
        </button>
      </Tip>
      <button type="button" onClick={p.onDone}>
        Done
      </button>
    </div>
  );
}

/** One angle: a slider and its number, which can be typed. */
function Angle(p: {
  label: string;
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
}) {
  const [text, setText] = useState(p.value.toFixed(1));
  useEffect(() => setText(p.value.toFixed(1)), [p.value]);
  const take = (raw: string) => {
    const n = Number(raw);
    if (Number.isFinite(n)) p.onChange(Math.max(p.min, Math.min(p.max, n)));
  };
  return (
    <label className="turn-angle">
      <span>{p.label}</span>
      <input
        type="range"
        aria-label={p.label}
        min={p.min}
        max={p.max}
        step={0.5}
        value={p.value}
        onChange={(e) => p.onChange(Number(e.target.value))}
      />
      <input
        type="number"
        aria-label={`${p.label}, in degrees`}
        min={p.min}
        max={p.max}
        step={0.1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => take(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && take((e.target as HTMLInputElement).value)}
      />
    </label>
  );
}

/**
 * Turning the globe, or the globe laid flat: the place in the middle, as a longitude and a
 * latitude (dragging does the same). Face north brings the middle back to the equator.
 */
export function CentrePanel({
  view,
  onView,
  onClose,
}: {
  view: Extract<ViewState, { kind: "globe" | "plate" }>;
  onView: (view: ViewState) => void;
  onClose: () => void;
}) {
  return (
    <aside className="layer-panel turn-panel" aria-label="Turn the globe">
      <button type="button" className="plain card-close" aria-label="Close" onClick={onClose}>
        ✕
      </button>
      <h2>Turn the globe</h2>
      <Angle
        label="Longitude"
        min={-180}
        max={180}
        value={view.lon}
        onChange={(lon) => onView({ ...view, lon })}
      />
      <Angle
        label="Latitude"
        min={-90}
        max={90}
        value={view.lat}
        onChange={(lat) => onView({ ...view, lat })}
      />
      <p className="change-actions">
        <Tip label="Bring the equator to the middle, with north straight up">
          <button
            type="button"
            className="quiet"
            disabled={view.lat === 0}
            onClick={() => onView({ ...view, lat: 0 })}
          >
            Face north
          </button>
        </Tip>
      </p>
    </aside>
  );
}
