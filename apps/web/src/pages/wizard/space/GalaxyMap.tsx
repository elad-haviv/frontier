/**
 * The galaxy from above (or from the side), with home marked "You are here", the habitable band,
 * the zones and the special objects. Drag the marker to move home; press it (or Enter) to go down
 * to the stars around it. The dots are found from the seed (see `galaxyDots`), never stored.
 */
import { useMemo, useRef } from "react";
import {
  type Galaxy,
  type SpaceObject,
  OBJECT_KINDS,
  armSpine,
  barEnds,
  galaxyDots,
  galaxyFacts,
  homePosition,
  radiusOf,
} from "../../../wizard/space/index.ts";
import { Compass, svgPoint } from "./Parts.tsx";
import { homeAngleDeg, screenY } from "./mapMath.ts";

const HALF = 50;
const KIND_COLOUR: Record<SpaceObject["kind"], string> = {
  nebula: "#ff8fb8",
  "open-cluster": "#9fd0ff",
  globular: "#ffe08a",
  "black-hole": "#ffffff",
  remnant: "#ff9f6e",
  pulsar: "#8ff0ff",
  dust: "#7a6a5a",
  fantasy: "#c79bff",
};

export function GalaxyMap({
  galaxy,
  seed,
  objects,
  selectedObject,
  side,
  showBand,
  showZones,
  showObjects,
  editable,
  onSelectObject,
  onMoveHome,
  onOpenNeighbourhood,
}: {
  galaxy: Galaxy;
  seed: number;
  objects: readonly SpaceObject[];
  selectedObject: string;
  side: boolean;
  showBand: boolean;
  showZones: boolean;
  showObjects: boolean;
  editable: boolean;
  onSelectObject: (id: string) => void;
  /** Home was dragged: its radius (a share of the radius) and angle. */
  onMoveHome: (radius: number, angleDeg: number) => void;
  onOpenNeighbourhood: () => void;
}) {
  const R = radiusOf(galaxy);
  const k = HALF / R;
  const facts = useMemo(() => galaxyFacts(galaxy, seed), [galaxy, seed]);
  const dots = useMemo(() => galaxyDots(galaxy, seed, 0), [galaxy, seed]);
  const arms = useMemo(
    () =>
      galaxy.shape === "spiral" || galaxy.shape === "barred"
        ? Array.from({ length: galaxy.arms }, (_, i) => armSpine(galaxy, i))
        : [],
    [galaxy],
  );
  const bar = barEnds(galaxy);
  const home = homePosition(galaxy);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const path = (pts: readonly [number, number][]) =>
    pts.map(([x, y]) => `M${(x * k).toFixed(2)} ${(screenY(y) * k).toFixed(2)}h0.01`).join("");
  const line = (pts: readonly [number, number][]) =>
    `M${pts.map(([x, y]) => `${(x * k).toFixed(2)} ${(screenY(y) * k).toFixed(2)}`).join("L")}`;
  const hx = home.x * k;
  const hy = screenY(home.y) * k;
  const coreR = galaxy.coreSize * HALF;

  const onDown = (e: React.PointerEvent) => {
    if (!svg.current) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, moved: false };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !svg.current) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
    d.moved = true;
    if (!editable) return;
    const [px, py] = svgPoint(svg.current, e);
    const r = Math.min(0.98, Math.max(0.02, Math.hypot(px, py) / HALF));
    const a = homeAngleDeg(px, py);
    onMoveHome(Math.round(r * 100) / 100, Math.round(a));
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) onOpenNeighbourhood();
  };

  if (side) {
    // From the side: a thin disc with a bulge. Home sits on the disc at its distance along the line of sight.
    const hxs = home.x * k;
    return (
      <svg
        ref={svg}
        className="sp-map"
        viewBox="-55 -30 110 60"
        role="img"
        aria-label={`The galaxy from the side: a thin disc ${Math.round(galaxy.diameterLy).toLocaleString("en-US")} light-years across with a bulge at the middle`}
        data-testid="galaxy-side"
      >
        <defs>
          <radialGradient id="sp-bulge">
            <stop offset="0" stopColor="#ffe9b8" stopOpacity="0.95" />
            <stop offset="1" stopColor="#ffe9b8" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="sp-disc" x1="0" x2="1">
            <stop offset="0" stopColor="#9fc6ff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#e8d9b5" stopOpacity="0.85" />
            <stop offset="1" stopColor="#9fc6ff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <ellipse cx="0" cy="0" rx={HALF} ry="1.8" fill="url(#sp-disc)" />
        <ellipse cx="0" cy="0" rx={coreR * 1.3} ry={coreR * 0.75} fill="url(#sp-bulge)" />
        {Array.from({ length: 60 }, (_, i) => {
          const x = ((i * 37) % 100) - 50;
          return (
            <circle
              key={i}
              cx={x}
              cy={Math.sin(i * 1.7) * 1.5 * (1 - Math.abs(x) / 60)}
              r="0.25"
              fill="#e8d9b5"
              opacity="0.7"
            />
          );
        })}
        <circle cx={hxs} cy="0" r="1.6" fill="none" stroke="#f5b544" strokeWidth="0.5" />
        <circle cx={hxs} cy="0" r="0.6" fill="#f5b544" />
        <text x={hxs} y="-4" className="sp-label sp-label-home" textAnchor="middle">
          You are here
        </text>
        <text x="0" y="26" className="sp-label" textAnchor="middle">
          Seen from the side: the disc is only about 1,000 light-years thick.
        </text>
      </svg>
    );
  }

  return (
    <svg
      ref={svg}
      className="sp-map"
      viewBox="-55 -55 110 110"
      role="img"
      aria-label={`The ${galaxy.shape} galaxy from above, ${Math.round(galaxy.diameterLy).toLocaleString("en-US")} light-years across, with home marked`}
      data-testid="galaxy-map"
      data-shape={galaxy.shape}
    >
      <defs>
        <radialGradient id="sp-core">
          <stop offset="0" stopColor="#fff2cc" stopOpacity="0.95" />
          <stop offset="0.5" stopColor="#ffd98a" stopOpacity="0.35" />
          <stop offset="1" stopColor="#ffd98a" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="sp-halo">
          <stop offset="0" stopColor="#9fc6ff" stopOpacity="0.14" />
          <stop offset="1" stopColor="#9fc6ff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle r={HALF} fill="url(#sp-halo)" />
      {showBand && (
        <path
          className="sp-band"
          fillRule="evenodd"
          d={`M${facts.habitable.outer * k} 0A${facts.habitable.outer * k} ${facts.habitable.outer * k} 0 1 1 ${-facts.habitable.outer * k} 0A${facts.habitable.outer * k} ${facts.habitable.outer * k} 0 1 1 ${facts.habitable.outer * k} 0ZM${facts.habitable.inner * k} 0A${facts.habitable.inner * k} ${facts.habitable.inner * k} 0 1 0 ${-facts.habitable.inner * k} 0A${facts.habitable.inner * k} ${facts.habitable.inner * k} 0 1 0 ${facts.habitable.inner * k} 0Z`}
          data-testid="habitable-band"
        />
      )}
      <circle r={coreR * 1.6} fill="url(#sp-core)" />
      <path d={path(dots.old)} className="sp-dots-old" />
      <path d={path(dots.young)} className="sp-dots-young" />
      {bar && <path d={line(bar)} className="sp-bar" />}
      {arms.map((a, i) => (
        <path key={i} d={line(a)} className="sp-arm" />
      ))}
      {showZones &&
        facts.zones.slice(0, 2).map((z) => (
          <g key={z.id}>
            <circle r={z.to * k} className="sp-zone" />
            <text x="0" y={-z.to * k + 2.6} textAnchor="middle" className="sp-label sp-label-zone">
              {z.name}
            </text>
          </g>
        ))}
      {showObjects &&
        objects.map((o) => {
          const x = o.x * k;
          const y = screenY(o.y) * k;
          const r = Math.max(1.1, Math.min(4, o.size * k * 0.5));
          const sel = o.id === selectedObject;
          const colour = o.color ?? KIND_COLOUR[o.kind];
          return (
            <g
              key={o.id}
              className={`sp-object${sel ? " is-selected" : ""}`}
              data-object={o.id}
              data-kind={o.kind}
              role="button"
              tabIndex={-1}
              aria-label={`${o.name || o.kind}, ${OBJECT_KINDS.find((x) => x.id === o.kind)?.title ?? o.kind}`}
              onClick={() => onSelectObject(o.id)}
            >
              <circle cx={x} cy={y} r={Math.max(r, 2.2)} fill="transparent" />
              {o.kind === "nebula" ? (
                <circle cx={x} cy={y} r={r} fill={colour} opacity="0.5" />
              ) : o.kind === "dust" ? (
                <ellipse cx={x} cy={y} rx={r} ry={r * 0.6} fill={colour} opacity="0.65" />
              ) : o.kind === "open-cluster" || o.kind === "remnant" ? (
                <circle
                  cx={x}
                  cy={y}
                  r={r}
                  fill="none"
                  stroke={colour}
                  strokeWidth="0.4"
                  strokeDasharray={o.kind === "open-cluster" ? "0.6 0.6" : undefined}
                />
              ) : o.kind === "fantasy" ? (
                <path
                  d={`M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`}
                  fill={colour}
                  opacity="0.85"
                />
              ) : (
                <>
                  <circle
                    cx={x}
                    cy={y}
                    r={o.kind === "black-hole" ? 1.1 : r * 0.55}
                    fill={o.kind === "black-hole" ? "#000" : colour}
                    stroke={colour}
                    strokeWidth="0.35"
                  />
                </>
              )}
              {sel && (
                <>
                  <circle cx={x} cy={y} r={Math.max(r, 2.2) + 1} className="sp-select" />
                  <text
                    x={x}
                    y={y - Math.max(r, 2.2) - 1.6}
                    textAnchor="middle"
                    className="sp-label"
                  >
                    {o.name || "Unnamed"}
                  </text>
                </>
              )}
            </g>
          );
        })}
      <g
        className="sp-home"
        role="button"
        tabIndex={0}
        aria-label="You are here. Press Enter to open the stars around home. Drag to move home."
        data-testid="you-are-here"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpenNeighbourhood();
          }
        }}
      >
        <circle cx={hx} cy={hy} r="5" fill="transparent" />
        <circle cx={hx} cy={hy} r="2.4" className="sp-home-ring" />
        <circle cx={hx} cy={hy} r="0.9" fill="#f5b544" />
        <text x={hx} y={hy - 3.8} textAnchor="middle" className="sp-label sp-label-home">
          You are here
        </text>
      </g>
      <Compass x={49} y={-47} />
      <text x="-53" y="53" className="sp-label sp-label-scale">
        {Math.round(galaxy.diameterLy).toLocaleString("en-US")} light-years across
      </text>
    </svg>
  );
}
