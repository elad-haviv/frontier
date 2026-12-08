import { PROJECTIONS, type ProjectionId, switchView, type ViewState } from "@frontier/geo";
import { Globe, Map as MapIcon, Maximize2, Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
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
          <Tip label="Turn" note="North is where the red point is">
            <button
              type="button"
              className="map-compass"
              aria-label="Turn"
              aria-pressed={turning}
              onClick={() => onTurning(!turning)}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <g style={{ transform: `rotate(${needle}deg)`, transformOrigin: "12px 12px" }}>
                  <path d="M12 3 15 12H9z" className="map-compass-north" />
                  <path d="M12 21 9 12h6z" className="map-compass-south" />
                </g>
              </svg>
            </button>
          </Tip>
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
