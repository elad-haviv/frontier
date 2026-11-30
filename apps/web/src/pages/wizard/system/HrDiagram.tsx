/** A small Hertzsprung-Russell diagram: where the star sits among the others (spec stage 1, "view"). */
import { type StarFacts, STAR_MARKS, deriveStar } from "../../../wizard/system/index.ts";

const W = 200;
const H = 120;
const T_LO = Math.log10(2200);
const T_HI = Math.log10(60000);
const L_LO = -4;
const L_HI = 6.5;
/** Hot stars on the left, bright ones at the top, as astronomers draw it. */
const x = (tempK: number) => 10 + ((T_HI - Math.log10(tempK)) / (T_HI - T_LO)) * (W - 20);
const y = (lum: number) => 8 + ((L_HI - Math.log10(lum)) / (L_HI - L_LO)) * (H - 22);

const CURVE = (() => {
  let d = "";
  for (let i = 0; i <= 40; i++) {
    const m = Math.exp(Math.log(0.08) + (i / 40) * (Math.log(100) - Math.log(0.08)));
    const f = deriveStar({ massSolar: m });
    d += `${i === 0 ? "M" : "L"}${x(f.temperatureK).toFixed(1)} ${y(f.luminositySolar).toFixed(1)}`;
  }
  return d;
})();

export function HrDiagram({ stars }: { stars: readonly StarFacts[] }) {
  return (
    <figure className="ws-hr">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Hertzsprung-Russell diagram">
        <path d={CURVE} className="ws-hr-curve" />
        {STAR_MARKS.filter((m) => m.id !== "brown").map((m) => {
          const f = deriveStar({ massSolar: m.mass });
          return (
            <circle
              key={m.id}
              cx={x(f.temperatureK)}
              cy={y(f.luminositySolar)}
              r={1.6}
              className="ws-hr-mark"
            />
          );
        })}
        {stars.map((s, i) => (
          <circle
            key={i}
            cx={x(s.temperatureK)}
            cy={y(s.luminositySolar)}
            r={4.5}
            fill={s.colour}
            className="ws-hr-star"
          />
        ))}
        <text x={W - 4} y={H - 3} textAnchor="end" className="ws-hr-label">
          cooler →
        </text>
        <text x={4} y={H - 3} className="ws-hr-label">
          ← hotter
        </text>
        <text x={4} y={9} className="ws-hr-label">
          brighter ↑
        </text>
      </svg>
      <figcaption>
        Where the star sits among other stars (the line is the main sequence).
      </figcaption>
    </figure>
  );
}
