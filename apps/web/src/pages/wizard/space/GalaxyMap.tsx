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
import { nameBox, quietAngle } from "./labelPlace.ts";
import { Compass, FocusRing, svgPoint, useLabelSize, useMapNav } from "./Parts.tsx";
import { homeAngleDeg, screenY } from "./mapMath.ts";

const HALF = 50;
export const KIND_COLOUR: Record<SpaceObject["kind"], string> = {
  nebula: "#ff8fb8",
  "open-cluster": "#9fd0ff",
  globular: "#ffe08a",
  "black-hole": "#ffffff",
  remnant: "#ff9f6e",
  pulsar: "#8ff0ff",
  dust: "#7a6a5a",
  fantasy: "#c79bff",
};

/** A line of points in light-years moved sideways by `d` picture units (to outline a ribbon). */
function offsetLine(pts: readonly [number, number][], k: number, d: number): [number, number][] {
  return pts.map(([x, y], i) => {
    const p = pts[Math.max(0, i - 1)]!;
    const q = pts[Math.min(pts.length - 1, i + 1)]!;
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const n = Math.hypot(dx, dy) || 1;
    return [x + ((-dy / n) * d) / k, y + ((dx / n) * d) / k];
  });
}

export function GalaxyMap({
  galaxy,
  seed,
  objects,
  selectedObject,
  side,
  showBand,
  showZones,
  showObjects,
  bandFocus,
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
  /** The home-distance slider has focus: the habitable band is filled while it does. */
  bandFocus: boolean;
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
  const { style, fs: measured } = useLabelSize(svg, 110, side ? 20 : 110, 13);
  const fs = measured || 2.6;
  // The habitable-band name goes where the band crosses the emptiest gap between the arms.
  const bandAt = useMemo(() => {
    const r = facts.habitable.outer * k;
    const pts: [number, number][] = arms.flatMap((a) =>
      a.map(([x, y]) => [x * k, screenY(y) * k] as [number, number]),
    );
    for (const list of [dots.old, dots.young])
      list.forEach(([x, y], i) => {
        if (i % 4 === 0) pts.push([x * k, screenY(y) * k]);
      });
    const w = nameBox(0, 0, "habitable band".length, fs).w;
    const a = quietAngle(pts, r, w);
    return { x: r * Math.cos(a), y: r * Math.sin(a) };
  }, [arms, dots, facts, k, fs]);
  const nav = useMapNav();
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
        style={style}
        className="sp-map sp-side"
        viewBox="-55 -10 110 20"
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
        <text x={hxs} y="-3.6" className="sp-label sp-label-home" textAnchor="middle">
          You are here
        </text>
      </svg>
    );
  }

  return (
    <svg
      ref={svg}
      style={style}
      className="sp-map"
      viewBox="-55 -55 110 110"
      role="group"
      aria-label={`The ${galaxy.shape} galaxy from above, north up, ${Math.round(galaxy.diameterLy).toLocaleString("en-US")} light-years across, with home marked. Use the arrow keys to move between you-are-here and the special objects.`}
      {...nav.props}
      data-testid="galaxy-map"
      data-shape={galaxy.shape}
    >
      <defs>
        <radialGradient id="sp-core">
          <stop offset="0" stopColor="#fff2cc" stopOpacity="0.95" />
          <stop offset="0.5" stopColor="#ffd98a" stopOpacity="0.35" />
          <stop offset="1" stopColor="#ffd98a" stopOpacity="0" />
        </radialGradient>
        <filter id="sp-arm-blur" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="2" />
        </filter>
        <radialGradient id="sp-halo">
          <stop offset="0" stopColor="#9fc6ff" stopOpacity="0.14" />
          <stop offset="1" stopColor="#9fc6ff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle r={HALF} fill="url(#sp-halo)" />
      {showBand && (
        <g data-testid="habitable-band">
          <circle
            r={facts.habitable.outer * k}
            className={`sp-band${bandFocus ? " is-filled" : ""}`}
          />
          <circle r={facts.habitable.inner * k} className="sp-band sp-band-inner" />
          <rect
            x={bandAt.x - nameBox(0, 0, "habitable band".length, fs).w / 2}
            y={bandAt.y - fs / 2 - 0.5}
            width={nameBox(0, 0, "habitable band".length, fs).w}
            height={fs + 1}
            rx="1.4"
            className="sp-label-pill"
            data-testid="band-pill"
          />
          <text
            x={bandAt.x}
            y={bandAt.y + fs * 0.35}
            textAnchor="middle"
            className="sp-label sp-label-band"
          >
            habitable band
          </text>
        </g>
      )}
      {arms.map((a, i) => (
        <g key={i}>
          <path d={line(a)} className="sp-arm-glow" filter="url(#sp-arm-blur)" />
          <path d={line(a)} className="sp-arm" />
        </g>
      ))}
      <circle r={coreR * 1.6} fill="url(#sp-core)" />
      <path d={path(dots.old)} className="sp-dots-old" />
      <path d={path(dots.young)} className="sp-dots-young" />
      {bar && <path d={line(bar)} className="sp-bar" />}
      {showZones && (
        <g data-testid="galaxy-zones">
          <circle r={coreR} className="sp-zone-core" />
          <path
            className="sp-zone-rim"
            fillRule="evenodd"
            d={`M${HALF} 0A${HALF} ${HALF} 0 1 1 ${-HALF} 0A${HALF} ${HALF} 0 1 1 ${HALF} 0ZM${0.85 * HALF} 0A${0.85 * HALF} ${0.85 * HALF} 0 1 0 ${-0.85 * HALF} 0A${0.85 * HALF} ${0.85 * HALF} 0 1 0 ${0.85 * HALF} 0Z`}
          />
          {arms.map((a, i) => (
            <g key={i}>
              <path d={line(offsetLine(a, k, 3.5))} className="sp-zone-arm" />
              <path d={line(offsetLine(a, k, -3.5))} className="sp-zone-arm" />
            </g>
          ))}
          <text x="0" y={-coreR - 0.8} textAnchor="middle" className="sp-label sp-label-zone">
            core
          </text>
          {arms[0] && (
            <text
              x={(arms[0][Math.floor(arms[0].length * 0.55)]?.[0] ?? 0) * k}
              y={screenY(arms[0][Math.floor(arms[0].length * 0.55)]?.[1] ?? 0) * k}
              textAnchor="middle"
              className="sp-label sp-label-zone"
            >
              arms
            </text>
          )}
          <text x="0" y={-HALF * 0.93} textAnchor="middle" className="sp-label sp-label-zone">
            rim
          </text>
        </g>
      )}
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
              data-nav={o.id}
              role="button"
              tabIndex={nav.tab(o.id, false)}
              aria-pressed={sel}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectObject(o.id);
                }
              }}
              aria-label={`${o.name || o.kind}, ${OBJECT_KINDS.find((x) => x.id === o.kind)?.title ?? o.kind}`}
              onClick={() => onSelectObject(o.id)}
            >
              <circle cx={x} cy={y} r={Math.max(r, 2.2)} fill="transparent" />
              <FocusRing x={x} y={y} r={Math.max(r, 2.2) + 2.5} />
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
        data-nav="home"
        role="button"
        tabIndex={nav.tab("home", true)}
        aria-label="You are here. Press Enter to open the stars around home. Drag to move home, or hold Shift and press the arrow keys: up and down change the distance from the centre by 1%, left and right turn home by 5 degrees."
        data-testid="you-are-here"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpenNeighbourhood();
          } else if (e.shiftKey && editable) {
            const r = galaxy.homeRadius;
            const a = galaxy.homeAngleDeg;
            const step: Record<string, [number, number]> = {
              ArrowUp: [0.01, 0],
              ArrowDown: [-0.01, 0],
              ArrowLeft: [0, 5],
              ArrowRight: [0, -5],
            };
            const v = step[e.key];
            if (v) {
              e.preventDefault();
              onMoveHome(
                Math.round(Math.min(0.98, Math.max(0.02, r + v[0])) * 100) / 100,
                (Math.round(a + v[1]) + 360) % 360,
              );
            }
          }
        }}
      >
        <circle cx={hx} cy={hy} r="5" fill="transparent" />
        <circle cx={hx} cy={hy} r="2.4" className="sp-home-ring" />
        <circle cx={hx} cy={hy} r="0.9" fill="#f5b544" />
        <FocusRing x={hx} y={hy} r={4.6} />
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

/** The symbol an object kind has on the map, small, for keys and headings. */
export function ObjectSymbol({ kind }: { kind: SpaceObject["kind"] }) {
  const c = KIND_COLOUR[kind];
  return (
    <svg
      className="sp-symbol"
      viewBox="-5 -5 10 10"
      width="14"
      height="14"
      aria-hidden="true"
      data-kind={kind}
    >
      {kind === "nebula" ? (
        <circle r="3.6" fill={c} opacity="0.6" />
      ) : kind === "dust" ? (
        <ellipse rx="3.8" ry="2.3" fill={c} opacity="0.8" />
      ) : kind === "open-cluster" || kind === "remnant" ? (
        <circle
          r="3.4"
          fill="none"
          stroke={c}
          strokeWidth="1"
          strokeDasharray={kind === "open-cluster" ? "1.5 1.5" : undefined}
        />
      ) : kind === "fantasy" ? (
        <path d="M0 -4L4 0L0 4L-4 0Z" fill={c} />
      ) : kind === "black-hole" ? (
        <circle r="2.6" fill="#000" stroke="#fff" strokeWidth="0.9" />
      ) : (
        <circle r="2.2" fill={c} stroke={c} strokeWidth="0.8" />
      )}
    </svg>
  );
}
