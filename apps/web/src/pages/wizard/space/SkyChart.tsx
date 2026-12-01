/**
 * The whole sky as seen from home, flattened (longitude along the galaxy's plane, latitude above
 * it), so the band of the galaxy is a stripe across the middle. The brightest stars can be joined
 * into constellations: press one star, then another, to draw (or take away) the line between them.
 * The list under the chart does the same for a keyboard.
 */
import { useMemo } from "react";
import {
  type Constellation,
  type SkyField,
  type SkyStar,
  wrapPi,
} from "../../../wizard/space/index.ts";

const W = 360;
const H = 180;
/** Longitude (−π…π, 0 at the galaxy's centre once shifted) to the chart's width. */
export const chartX = (l: number, centreL: number): number =>
  ((wrapPi(l - centreL) / Math.PI + 1) / 2) * W;
const y = (b: number): number => (0.5 - b / Math.PI) * H;

export function SkyChart({
  field,
  constellations,
  selected,
  from,
  drawing,
  onPickStar,
}: {
  field: SkyField;
  /** The constellations of the people shown. */
  constellations: readonly Constellation[];
  selected: string;
  from: string;
  drawing: boolean;
  onPickStar: (id: string) => void;
}) {
  const centreL = field.band?.centreL ?? 0;
  const x = (l: number): number => chartX(l, centreL);
  const byId = useMemo(() => new Map(field.stars.map((s) => [s.id, s])), [field]);
  const strength = field.band?.strength ?? 0.1;
  const half = ((field.band?.halfWidth ?? 0.25) / Math.PI) * H;
  const bright = (s: SkyStar) => s.mag < 3.6;
  return (
    <svg
      className="sp-map sp-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="The whole sky from home. The band of the galaxy runs across the middle. Bright stars can be joined into constellations."
      data-testid="sky-chart"
      data-drawing={drawing ? "true" : undefined}
    >
      <defs>
        <linearGradient id="sp-mw" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#bcd0ff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#dfe6ff" stopOpacity={0.12 + 0.45 * strength} />
          <stop offset="1" stopColor="#bcd0ff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="0" y={H / 2 - half * 1.6} width={W} height={half * 3.2} fill="url(#sp-mw)" />
      <line x1="0" y1={H / 2} x2={W} y2={H / 2} className="sp-ring" />
      {constellations.map((c) =>
        c.lines.map(([a, b], i) => {
          const sa = byId.get(a);
          const sb = byId.get(b);
          if (!sa || !sb || Math.abs(x(sa.l) - x(sb.l)) > W / 2) return null;
          return (
            <line
              key={`${c.id}-${i}`}
              x1={x(sa.l)}
              y1={y(sa.b)}
              x2={x(sb.l)}
              y2={y(sb.b)}
              className={`sp-cline${c.id === selected ? " is-selected" : ""}`}
            />
          );
        }),
      )}
      {field.stars.map((s) => {
        const r = Math.max(0.5, 2.1 - s.mag * 0.33);
        const b = bright(s);
        return (
          <g key={s.id} data-sky-star={s.id} className={s.id === from ? "is-from" : undefined}>
            <circle cx={x(s.l)} cy={y(s.b)} r={r} fill={s.color} opacity={b ? 1 : 0.55} />
            {b && (
              <circle
                cx={x(s.l)}
                cy={y(s.b)}
                r={Math.max(3, r + 1.5)}
                className={`sp-pick${s.id === from ? " is-on" : ""}`}
                role="button"
                aria-label={`Star ${s.name || s.id}, brightness ${s.mag.toFixed(1)}`}
                onClick={() => onPickStar(s.id)}
              />
            )}
          </g>
        );
      })}
      {constellations.map((c) => {
        const used = c.stars.map((id) => byId.get(id)).filter((s): s is SkyStar => !!s);
        if (!used.length) return null;
        // Average the places relative to the first star, so a figure across the chart's edge keeps its label together.
        const x0 = x(used[0]!.l);
        const lx =
          x0 +
          (used.reduce((p, s) => p + wrapPi(s.l - used[0]!.l), 0) / used.length / Math.PI) *
            (W / 2);
        const ly = Math.min(...used.map((s) => y(s.b))) - 4;
        return (
          <text key={c.id} x={lx} y={ly} textAnchor="middle" className="sp-label sp-label-chart">
            {c.name}
          </text>
        );
      })}
    </svg>
  );
}
