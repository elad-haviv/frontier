/**
 * The orbit view: the system seen from above, star at the middle. Orbits are drawn as true
 * ellipses, the habitable zone is a band and the frost line a dashed ring, planets are coloured
 * dots (the world being built has a ring), and a planet can be dragged toward or away from the
 * star to change its distance. The picture is not read by a screen reader as such: the list of
 * bodies beside it and the sliders do the same jobs by keyboard.
 */
import { useRef } from "react";
import {
  type PlanetBody,
  type SystemInputs,
  type SystemSources,
  BELT_COLORS,
  beltLabel,
  cometLabel,
  planetColor,
} from "../../../wizard/system/index.ts";
import {
  RADIUS,
  SIZE,
  type ViewScale,
  angleOfPoint,
  auOfRadius,
  binaryPositions,
  orbitPath,
  planetAt,
  pointAt,
  radiusOfAU,
  ringPath,
} from "./orbitGeometry.ts";

export interface OrbitViewProps {
  system: SystemInputs;
  sources: SystemSources;
  scale: ViewScale;
  /** Years since the start. */
  t: number;
  /** "star", "companion" or a planet id. */
  selected: string;
  hostLabel: string;
  unstable: ReadonlySet<string>;
  placing: boolean;
  onSelect: (id: string) => void;
  /** A planet was dragged: its new distance in AU (already clamped by the caller). */
  onDistance: (id: string, au: number) => void;
  onPlace: (at: { aAU: number; phaseDeg: number }) => void;
  labelOf: (p: PlanetBody) => string;
  /** The selected belt or comet (stage 6), or "". */
  smallSelected?: string;
  onSelectSmall?: (id: string) => void;
  /** A belt's edge was dragged: which edge and its new distance in AU. */
  onBeltEdge?: (id: string, edge: "inner" | "outer", au: number) => void;
  /** Mark the planet the world's surface is built on (false on another star's system). */
  showHost?: boolean;
}

const starRadius = (mass: number) => 3 + 4.2 * Math.pow(Math.max(mass, 0.05), 0.35);

export function OrbitView(props: OrbitViewProps) {
  const { system, sources, scale, t, selected, placing, unstable } = props;
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<string | null>(null);

  /** A pointer position in the view's own units, star at 0,0. */
  const local = (e: { clientX: number; clientY: number }): [number, number] => {
    const el = svg.current;
    const m = el?.getScreenCTM();
    if (!el || !m) return [0, 0];
    const pt = el.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const q = pt.matrixTransform(m.inverse());
    return [q.x, q.y];
  };

  const hz = sources.habitableZoneAU;
  const frost = radiusOfAU(sources.frostLineAU, scale);
  const hostId = props.showHost === false ? "" : system.hostId;
  const c = system.companion;
  const binary = c && sources.mode === "both" ? binaryPositions(sources, c, t) : null;

  const starAt = (which: "primary" | "secondary"): [number, number] => {
    if (binary) {
      const q = binary[which];
      return pointAt(q.r, q.theta, scale);
    }
    if (which === "primary") return [0, 0];
    const rel = c
      ? planetAt(
          {
            semiMajorAU: c.separationAU,
            eccentricity: c.eccentricity,
            periapsisDeg: 0,
            phaseDeg: c.phaseDeg,
          },
          sources.centralMassSolar + (sources.secondary?.massSolar ?? 0),
          t,
        )
      : { r: 0, theta: 0 };
    return pointAt(rel.r, rel.theta, scale);
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const handle = (e.target as Element).closest<SVGElement>("[data-handle]")?.dataset.handle;
    if (handle && props.onBeltEdge) {
      drag.current = `handle:${handle}`;
      svg.current?.setPointerCapture(e.pointerId);
      return;
    }
    const small = (e.target as Element).closest<SVGElement>("[data-small]")?.dataset.small;
    if (small && props.onSelectSmall) {
      props.onSelectSmall(small);
      return;
    }
    const target = (e.target as Element).closest<SVGElement>("[data-body]");
    const id = target?.dataset.body;
    if (placing && !id) {
      const [x, y] = local(e);
      props.onPlace({
        aAU: auOfRadius(Math.hypot(x, y), scale),
        phaseDeg: ((angleOfPoint(x, y) * 180) / Math.PI + 360) % 360,
      });
      return;
    }
    if (!id) return;
    props.onSelect(id);
    if (system.planets.some((p) => p.id === id)) {
      drag.current = id;
      svg.current?.setPointerCapture(e.pointerId);
    }
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const id = drag.current;
    if (!id) return;
    const [x, y] = local(e);
    if (id.startsWith("handle:")) {
      const [, bid, edge] = id.split(":");
      if (bid && (edge === "inner" || edge === "outer")) {
        props.onBeltEdge?.(bid, edge, auOfRadius(Math.hypot(x, y), scale));
      }
      return;
    }
    props.onDistance(id, auOfRadius(Math.hypot(x, y), scale));
  };
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (drag.current) svg.current?.releasePointerCapture(e.pointerId);
    drag.current = null;
  };

  const primaryColour = sources.primary.colour;
  const pr = starRadius(sources.primary.massSolar);
  const sr = sources.secondary ? starRadius(sources.secondary.massSolar) : 0;
  const [p1x, p1y] = starAt("primary");
  const [p2x, p2y] = starAt("secondary");

  // The frost line's label goes where no planet or its name is (the first free direction).
  const taken: [number, number][] = system.planets.map((p) => {
    const q = planetAt(p, sources.centralMassSolar, t);
    const [x, y] = pointAt(q.r, q.theta, scale);
    return [x, y + 4];
  });
  const frostLabel = ((): [number, number] => {
    let best: [number, number] = [0, -frost - 2];
    let bestGap = -1;
    for (const deg of [-90, -60, -120, -30, -150, 60, 120, 30, 150, 90]) {
      const a = (deg * Math.PI) / 180;
      const pt: [number, number] = [(frost + 3) * Math.cos(a), (frost + 3) * Math.sin(a)];
      const gap = Math.min(...taken.map(([x, y]) => Math.hypot(x - pt[0], y - pt[1])), 99);
      if (gap > bestGap) {
        best = pt;
        bestGap = gap;
      }
      if (gap >= 16) break;
    }
    return best;
  })();

  return (
    <svg
      ref={svg}
      className={`ws-orbit${placing ? " is-placing" : ""}`}
      viewBox={`${-SIZE} ${-SIZE} ${2 * SIZE} ${2 * SIZE}`}
      role="img"
      aria-label={`Orbit view: ${system.planets.length} planets around ${
        c ? "two stars" : "one star"
      }`}
      data-testid="orbit-view"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <defs>
        <clipPath id="ws-clip">
          <circle r={SIZE - 1} />
        </clipPath>
        <radialGradient id="ws-glow-1">
          <stop offset="0" stopColor={primaryColour} stopOpacity="0.9" />
          <stop offset="0.4" stopColor={primaryColour} stopOpacity="0.25" />
          <stop offset="1" stopColor={primaryColour} stopOpacity="0" />
        </radialGradient>
        {sources.secondary && (
          <radialGradient id="ws-glow-2">
            <stop offset="0" stopColor={sources.secondary.colour} stopOpacity="0.9" />
            <stop offset="0.4" stopColor={sources.secondary.colour} stopOpacity="0.25" />
            <stop offset="1" stopColor={sources.secondary.colour} stopOpacity="0" />
          </radialGradient>
        )}
      </defs>

      {/* Habitable zone and frost line. */}
      <path className="ws-hz" d={ringPath(hz.inner, hz.outer, scale)} fillRule="evenodd" />
      <circle className="ws-frost" r={frost} />
      <text
        className="ws-label ws-label-frost"
        x={frostLabel[0]}
        y={frostLabel[1]}
        textAnchor="middle"
      >
        frost line
      </text>

      {/* Belts of small bodies. */}
      {system.belts.map((b) => {
        const mid = Math.sqrt(b.innerAU * b.outerAU);
        const sel = props.smallSelected === b.id;
        return (
          <g key={b.id} data-small={b.id} className={`ws-belt${sel ? " is-selected" : ""}`}>
            <path
              d={ringPath(b.innerAU, b.outerAU, scale)}
              fillRule="evenodd"
              fill={BELT_COLORS[b.material]}
              opacity={0.12 + 0.5 * b.density}
            />
            <path
              d={ringPath(b.innerAU, b.outerAU, scale)}
              fillRule="evenodd"
              fill="none"
              className="ws-belt-edge"
              strokeDasharray="0.6 2.4"
            />
            <title>{beltLabel(system, b)}</title>
            {sel && (
              <>
                {(props.onBeltEdge ? (["inner", "outer"] as const) : []).map((edge) => {
                  const r = radiusOfAU(edge === "inner" ? b.innerAU : b.outerAU, scale);
                  const a = -0.7;
                  return (
                    <circle
                      key={edge}
                      className="ws-handle"
                      data-handle={`${b.id}:${edge}`}
                      cx={r * Math.cos(a)}
                      cy={r * Math.sin(a)}
                      r={3.4}
                    />
                  );
                })}
                <text
                  className="ws-label"
                  x={0}
                  y={-radiusOfAU(mid, scale) - 2}
                  textAnchor="middle"
                >
                  {beltLabel(system, b)}
                </text>
              </>
            )}
          </g>
        );
      })}

      {/* Comets: a long ellipse and where it is now. */}
      {system.comets.map((c) => {
        const period = Math.sqrt(c.semiMajorAU ** 3 / sources.centralMassSolar);
        const q = planetAt(
          {
            semiMajorAU: c.semiMajorAU,
            eccentricity: c.eccentricity,
            periapsisDeg: c.periapsisDeg,
            phaseDeg: (-c.sincePerihelionYears / period) * 360,
          },
          sources.centralMassSolar,
          t,
        );
        const [x, y] = pointAt(q.r, q.theta, scale);
        const sel = props.smallSelected === c.id;
        const near = q.r < sources.frostLineAU * 1.2;
        const inside = Math.hypot(x, y) <= RADIUS + 4;
        return (
          <g key={c.id} data-small={c.id} className={`ws-comet${sel ? " is-selected" : ""}`}>
            <path
              className="ws-orbit-line ws-orbit-comet"
              d={orbitPath(c, scale)}
              clipPath="url(#ws-clip)"
            />
            {inside && (
              <>
                <circle className="ws-hit" cx={x} cy={y} r={7} />
                {near && (
                  <line
                    x1={x}
                    y1={y}
                    x2={x + (x / Math.max(1, Math.hypot(x, y))) * 9}
                    y2={y + (y / Math.max(1, Math.hypot(x, y))) * 9}
                    className="ws-comet-tail"
                  />
                )}
                <circle cx={x} cy={y} r={sel ? 2.8 : 2} className="ws-comet-dot" />
                {sel && (
                  <text className="ws-label" x={x} y={y + 8} textAnchor="middle">
                    {cometLabel(system, c)}
                  </text>
                )}
              </>
            )}
          </g>
        );
      })}

      {/* Orbits. */}
      {system.planets.map((p) => (
        <path
          key={p.id}
          className={`ws-orbit-line${selected === p.id ? " is-selected" : ""}${
            unstable.has(p.id) ? " is-unstable" : ""
          }`}
          d={orbitPath(p, scale)}
        />
      ))}

      {/* The companion's own path when it is far away. */}
      {c && !binary && (
        <path
          className="ws-orbit-line ws-orbit-companion"
          d={orbitPath(
            { semiMajorAU: c.separationAU, eccentricity: c.eccentricity, periapsisDeg: 0 },
            scale,
          )}
        />
      )}

      {/* Stars. */}
      <g data-body="star" className={`ws-star${selected === "star" ? " is-selected" : ""}`}>
        <circle cx={p1x} cy={p1y} r={pr * 2.6} fill="url(#ws-glow-1)" />
        <circle cx={p1x} cy={p1y} r={pr} fill={primaryColour} />
        {selected === "star" && <circle className="ws-select-ring" cx={p1x} cy={p1y} r={pr + 3} />}
      </g>
      {sources.secondary && (
        <g
          data-body="companion"
          className={`ws-star${selected === "companion" ? " is-selected" : ""}`}
        >
          <circle cx={p2x} cy={p2y} r={sr * 2.6} fill="url(#ws-glow-2)" />
          <circle cx={p2x} cy={p2y} r={sr} fill={sources.secondary.colour} />
          {selected === "companion" && (
            <circle className="ws-select-ring" cx={p2x} cy={p2y} r={sr + 3} />
          )}
        </g>
      )}

      {/* Planets. */}
      {system.planets.map((p) => {
        const pos = planetAt(p, sources.centralMassSolar, t);
        const [x, y] = pointAt(pos.r, pos.theta, scale);
        const size = p.type === "gas-giant" ? 4.4 : p.type === "ice-giant" ? 3.6 : 2.4;
        return (
          <g
            key={p.id}
            data-body={p.id}
            data-planet={p.id}
            data-a={p.semiMajorAU}
            className={`ws-planet${selected === p.id ? " is-selected" : ""}`}
            transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}
          >
            <circle className="ws-hit" r={8} />
            {p.id === hostId && <circle className="ws-host-ring" r={size + 2.6} />}
            <circle className="ws-dot" r={size} fill={planetColor(p)} />
            {selected === p.id && <circle className="ws-select-ring" r={size + 5} />}
            {unstable.has(p.id) && (
              <text className="ws-warn-mark" x={size + 2} y={-size - 1}>
                !
              </text>
            )}
            <text className="ws-label" x={0} y={size + 8} textAnchor="middle">
              {props.labelOf(p)}
            </text>
          </g>
        );
      })}
      <text className="ws-label ws-label-scale" x={-SIZE + 3} y={SIZE - 12}>
        {scale.mode === "scale" ? "to scale, r ∝ AU" : "Distances not to scale"}
      </text>
      <text className="ws-label ws-label-scale" x={SIZE - 3} y={SIZE - 12} textAnchor="end">
        {`edge ${scale.maxAU.toPrecision(2)} AU`}
      </text>
      <circle className="ws-edge" r={RADIUS} />
    </svg>
  );
}
