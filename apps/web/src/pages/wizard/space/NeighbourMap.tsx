/**
 * The stars around home, from above: every star a dot coloured by its type, rings for the
 * distance, home marked "You are here", a ring on the stars that have a system, the jump lanes and
 * the trip being measured. Press a dot (or pick it in the list under the map) to read it. In
 * "place a star" mode a press puts a new star there.
 */
import { useRef } from "react";
import { type Lane, type NeighbourStar } from "../../../wizard/space/index.ts";
import { Compass, svgPoint } from "./Parts.tsx";
import { modelY, screenY } from "./mapMath.ts";

const HALF = 46;

export interface StarFilter {
  classes: readonly string[];
  age: "any" | "young" | "mid" | "old";
  life: boolean;
}
export const NO_FILTER: StarFilter = { classes: [], age: "any", life: false };

export function matchesFilter(s: NeighbourStar, f: StarFilter): boolean {
  if (f.classes.length > 0 && !f.classes.includes(s.cls)) return false;
  if (f.age === "young" && s.ageGyr >= 1) return false;
  if (f.age === "mid" && (s.ageGyr < 1 || s.ageGyr > 5)) return false;
  if (f.age === "old" && s.ageGyr <= 5) return false;
  if (f.life && !s.candidate) return false;
  return true;
}

const radiusOfStar = (s: NeighbourStar): number =>
  Math.max(0.7, Math.min(2.4, 0.9 + 0.55 * Math.log10(1 + s.luminosity * 8)));

export function NeighbourMap({
  stars,
  radiusLy,
  selected,
  filter,
  lanes,
  trip,
  placing,
  draggable,
  onSelect,
  onPlace,
  onMove,
}: {
  stars: readonly NeighbourStar[];
  radiusLy: number;
  selected: string;
  filter: StarFilter;
  lanes: readonly Lane[];
  /** The two stars of the trip being measured, and the stars it passes. */
  trip: { a: string; b: string; path: readonly string[] } | null;
  placing: boolean;
  draggable: boolean;
  onSelect: (id: string) => void;
  onPlace: (x: number, y: number) => void;
  onMove: (id: string, x: number, y: number) => void;
}) {
  const k = HALF / radiusLy;
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; sx: number; sy: number; moved: boolean } | null>(null);
  const byId = new Map(stars.map((s) => [s.id, s]));
  const step = radiusLy > 40 ? 20 : radiusLy > 18 ? 10 : 5;
  const rings = Array.from({ length: Math.floor(radiusLy / step) }, (_, i) => (i + 1) * step);

  return (
    <svg
      ref={svg}
      className={`sp-map${placing ? " is-placing" : ""}`}
      viewBox="-55 -55 110 110"
      role="img"
      aria-label={`The ${stars.length} stars within ${radiusLy} light-years of home, seen from above`}
      data-testid="neighbour-map"
      data-count={stars.length}
      onPointerDown={(e) => {
        if (!placing || !svg.current) return;
        const [x, y] = svgPoint(svg.current, e);
        if (Math.hypot(x, y) > HALF) return;
        onPlace(Math.round((x / k) * 10) / 10, Math.round((modelY(y) / k) * 10) / 10);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !svg.current) return;
        if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
        d.moved = true;
        const [x, y] = svgPoint(svg.current, e);
        onMove(d.id, Math.round((x / k) * 10) / 10, Math.round((modelY(y) / k) * 10) / 10);
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved) onSelect(d.id);
      }}
    >
      {rings.map((r) => (
        <g key={r}>
          <circle r={r * k} className="sp-ring" />
          <text x="0.8" y={-r * k + 2.6} className="sp-label sp-label-scale">
            {r} light-years
          </text>
        </g>
      ))}
      <circle r={HALF} className="sp-edge" />
      {lanes.map((l) => {
        const a = byId.get(l.a);
        const b = byId.get(l.b);
        if (!a || !b) return null;
        return (
          <line
            key={l.id}
            x1={a.x * k}
            y1={screenY(a.y) * k}
            x2={b.x * k}
            y2={screenY(b.y) * k}
            className={`sp-lane${l.kind === "gate" ? " is-gate" : ""}`}
            data-lane={l.id}
          />
        );
      })}
      {trip && trip.path.length > 1 && (
        <polyline
          className="sp-trip"
          points={trip.path
            .map((id) => byId.get(id))
            .filter((s): s is NeighbourStar => !!s)
            .map((s) => `${s.x * k},${screenY(s.y) * k}`)
            .join(" ")}
        />
      )}
      {stars.map((s) => {
        const on = matchesFilter(s, filter);
        const sel = s.id === selected;
        const x = s.x * k;
        const y = screenY(s.y) * k;
        const r = radiusOfStar(s);
        return (
          <g
            key={s.id}
            className={`sp-star${on ? "" : " is-dim"}${sel ? " is-selected" : ""}`}
            data-star={s.id}
            data-defined={s.defined ? "true" : undefined}
            data-class={s.cls}
            aria-hidden="true"
            onPointerDown={(e) => {
              if (placing) return;
              e.stopPropagation();
              drag.current = { id: s.id, sx: e.clientX, sy: e.clientY, moved: false };
              if (draggable && !s.home) (e.currentTarget as Element).setPointerCapture(e.pointerId);
            }}
          >
            <circle cx={x} cy={y} r={Math.max(r, 2.4)} fill="transparent" />
            {s.z !== 0 && !s.home && (
              <line x1={x} y1={y} x2={x} y2={y - s.z * k * 0.3} className="sp-stem" />
            )}
            <circle
              cx={x}
              cy={y}
              r={r}
              fill={s.colour}
              stroke="rgb(0 0 0 / 0.5)"
              strokeWidth="0.2"
            />
            {s.home && (
              <>
                <circle cx={x} cy={y} r={r + 1.5} className="sp-home-ring" />
                <text x={x} y={y - r - 2.4} textAnchor="middle" className="sp-label sp-label-home">
                  You are here
                </text>
              </>
            )}
            {s.defined && !s.home && (
              <rect
                x={x - r - 1}
                y={y - r - 1}
                width={2 * r + 2}
                height={2 * r + 2}
                className="sp-defined"
              />
            )}
            {sel && !s.home && (
              <>
                <circle cx={x} cy={y} r={r + 2} className="sp-select" />
                <text x={x} y={y - r - 2.6} textAnchor="middle" className="sp-label">
                  {s.name}
                </text>
              </>
            )}
          </g>
        );
      })}
      <Compass x={49} y={-47} />
    </svg>
  );
}
