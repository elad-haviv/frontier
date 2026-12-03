/**
 * The moons of one planet seen from above: the planet at the middle, its rings as bands, the two
 * Roche limits (inside the inner one a solid moon is torn apart; inside the outer one ring material
 * stays a ring) and the edge of where moons can stay, each moon on its orbit. Distances are drawn on a log scale (the first moon and the last must both show), so
 * the picture says so. A moon can be dragged toward or away from the planet; the list and the
 * sliders do the same by keyboard.
 */
import { useRef } from "react";
import {
  type MoonBody,
  type PlanetBody,
  type RingBand,
  type SystemInputs,
  type SystemSources,
  deriveMoon,
  hostFacts,
  moonColor,
  moonLabel,
  planetColor,
  ringColor,
  rocheLimits,
} from "../../../wizard/system/index.ts";

const SIZE = 100;
const R0 = 9;
const RMAX = 90;

export function MoonDiagram({
  system,
  sources,
  planet,
  planetLabel,
  hours,
  selected,
  onSelect,
  onDistance,
}: {
  system: SystemInputs;
  sources: SystemSources;
  planet: PlanetBody;
  planetLabel: string;
  hours: number;
  selected: string;
  onSelect: (id: string) => void;
  /** A moon was dragged: its new distance in km. */
  onDistance?: (id: string, km: number) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<string | null>(null);
  const host = hostFacts(system, planet.id, sources);
  if (!host) return null;
  const R = host.radiusKm;
  const moons = system.moons.filter((m) => m.hostId === planet.id);
  const rings = system.rings.filter((r) => r.hostId === planet.id);
  const far = Math.max(
    10 * R,
    ...moons.map((m) => m.semiMajorKm * (1 + m.eccentricity) * 1.25),
    ...rings.map((r) => r.outerRadii * R * 1.2),
  );
  const maxKm = Math.min(far, Math.max(host.hillKm * 1.05, 10 * R));
  const toR = (km: number) =>
    R0 +
    (RMAX - R0) * Math.min(1.15, Math.max(0, Math.log(Math.max(km, R) / R) / Math.log(maxKm / R)));
  const toKm = (r: number) => R * Math.pow(maxKm / R, Math.max(0, (r - R0) / (RMAX - R0)));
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
  const limits = rocheLimits(system, planet.id, selected, sources);
  const solidR = toR(limits?.solidKm ?? R);
  const ringR = toR(limits?.ringKm ?? R);
  const stable = host.hillKm * 0.5;
  const annulus = (a: number, b: number) => {
    const c = (r: number) => `M${-r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
    return c(b) + c(a);
  };
  const angleOf = (m: MoonBody) => {
    const f = deriveMoon(system, m, sources);
    const P = (f?.periodDays ?? 27) * 24;
    return ((m.phaseDeg + (360 * hours) / P) * Math.PI) / 180;
  };
  return (
    <svg
      ref={svg}
      className="ws-orbit ws-moonsys"
      viewBox={`${-SIZE} ${-SIZE} ${2 * SIZE} ${2 * SIZE}`}
      role="img"
      aria-label={`Moons of ${planetLabel}: ${moons.length} moons, ${rings.length} rings`}
      data-testid="moon-diagram"
      onPointerDown={(e) => {
        const id = (e.target as Element).closest<SVGElement>("[data-moon]")?.dataset.moon;
        if (!id) return;
        onSelect(id);
        if (!onDistance) return;
        drag.current = id;
        svg.current?.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!drag.current || !onDistance) return;
        const [x, y] = local(e);
        onDistance(drag.current, toKm(Math.hypot(x, y)));
      }}
      onPointerUp={(e) => {
        if (drag.current) svg.current?.releasePointerCapture(e.pointerId);
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
    >
      {rings.map((r: RingBand) => (
        <path
          key={r.id}
          d={annulus(toR(r.innerRadii * R), toR(r.outerRadii * R))}
          fillRule="evenodd"
          fill={ringColor(r)}
          opacity={0.2 + 0.6 * r.density}
          data-ring={r.id}
        />
      ))}
      <circle className="ws-frost" r={ringR} data-roche="rings" />
      <text
        className="ws-label ws-label-frost ws-halo"
        x={ringR * 0.71 + 2}
        y={-ringR * 0.71}
        textAnchor="start"
      >
        Rings stay rings inside here
      </text>
      <circle className="ws-frost" r={solidR} data-roche="solid" />
      <text
        className="ws-label ws-label-frost ws-halo"
        x={solidR * 0.71 + 2}
        y={-solidR * 0.71}
        textAnchor="start"
      >
        Solid moons break up inside here
      </text>
      {stable <= maxKm * 1.1 && (
        <>
          <circle className="ws-hill" r={toR(stable)} />
          <text className="ws-label" x={0} y={toR(stable) + 7} textAnchor="middle">
            stable out to here
          </text>
        </>
      )}
      <circle r={R0} fill={planetColor(planet)} />
      {moons.length === 0 && rings.length === 0 && (
        <g data-testid="moon-diagram-empty">
          <text className="ws-label ws-empty-title" x={0} y={R0 + 20} textAnchor="middle">
            No moons yet
          </text>
          <text className="ws-label" x={0} y={R0 + 30} textAnchor="middle">
            {onDistance ? "Make moons from the seed, or add one by hand" : "This planet has none"}
          </text>
        </g>
      )}
      {moons.map((m) => {
        const r = toR(m.semiMajorKm);
        const a = angleOf(m);
        const x = r * Math.cos(a);
        const y = -r * Math.sin(a);
        const dot = Math.max(1.8, Math.min(5, 1.2 + Math.log10(Math.max(m.radiusKm, 1)) * 0.9));
        const sel = selected === m.id;
        const facts = deriveMoon(system, m, sources);
        const warn = (facts?.warnings.length ?? 0) > 0;
        const crash = facts?.warnings.some((w) => w.code === "inside-planet") ?? false;
        return (
          <g key={m.id}>
            <circle
              className={`ws-orbit-line${sel ? " is-selected" : ""}${warn ? " is-unstable" : ""}`}
              r={r}
            />
            <g
              data-moon={m.id}
              data-a={m.semiMajorKm}
              className={`ws-planet${sel ? " is-selected" : ""}`}
              transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}
            >
              <circle className="ws-hit" r={8} />
              <circle className={`ws-dot${crash ? " is-crash" : ""}`} r={dot} fill={moonColor(m)} />
              {sel && <circle className="ws-select-ring" r={dot + 3.5} />}
              {warn && (
                <text className="ws-warn-mark" x={dot + 2} y={-dot - 1}>
                  !
                </text>
              )}
              <text className="ws-label" y={dot + 8} textAnchor="middle">
                {moonLabel(system, m, planetLabel)}
              </text>
            </g>
          </g>
        );
      })}
      <text className="ws-label ws-label-scale" x={-SIZE + 3} y={SIZE - 12}>
        Distances on a log scale; the planet is drawn to scale with them
      </text>
      <text className="ws-label ws-label-scale" x={SIZE - 3} y={SIZE - 12} textAnchor="end">
        {`edge ${Math.round(maxKm).toLocaleString("en-US")} km`}
      </text>
      <circle className="ws-edge" r={RMAX + 6} />
    </svg>
  );
}
