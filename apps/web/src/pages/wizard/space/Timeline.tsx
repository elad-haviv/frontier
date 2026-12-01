/**
 * Cosmic time on one line: the far past on the left, now in the middle, the far future on the right,
 * on a scale of powers of ten (a million years ago is as far from a thousand as a thousand is from one).
 */
import { type CosmicEvent, EVENT_KINDS, durationWords } from "../../../wizard/space/index.ts";

const W = 360;
const H = 90;
const MAX = 10; // powers of ten each way

/** The position of a time (years ago, negative for the future) on the axis, 0 to W. */
export function timeX(yearsAgo: number): number {
  const v = Math.sign(yearsAgo) * Math.log10(1 + Math.abs(yearsAgo));
  const clamped = Math.max(-MAX, Math.min(MAX, v));
  // Past on the left.
  return ((MAX - clamped) / (2 * MAX)) * W;
}

export function Timeline({
  events,
  selected,
  universeGyr,
  onSelect,
}: {
  events: readonly CosmicEvent[];
  selected: string;
  universeGyr: number;
  onSelect: (id: string) => void;
}) {
  const ticks = [9, 6, 3, 0, -3, -6, -9];
  return (
    <svg
      className="sp-map sp-timeline"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Cosmic events on one line of time, from the far past to the far future"
      data-testid="timeline"
    >
      <line x1="0" y1="48" x2={W} y2="48" className="sp-ring" />
      {ticks.map((t) => {
        const x = timeX(t === 0 ? 0 : Math.sign(t) * 10 ** Math.abs(t));
        return (
          <g key={t}>
            <line x1={x} y1="44" x2={x} y2="52" className="sp-ring" />
            <text x={x} y="64" textAnchor="middle" className="sp-label sp-label-scale">
              {t === 0
                ? "now"
                : t > 0
                  ? `${durationWords(10 ** t)} ago`
                  : `in ${durationWords(10 ** -t)}`}
            </text>
          </g>
        );
      })}
      <line
        x1={timeX(universeGyr * 1e9)}
        y1="30"
        x2={timeX(universeGyr * 1e9)}
        y2="66"
        className="sp-edge"
      />
      <text x={timeX(universeGyr * 1e9) + 2} y="26" className="sp-label sp-label-scale">
        the universe begins
      </text>
      {events.map((e, i) => {
        const x = timeX(e.yearsAgo);
        const y = 40 - (i % 3) * 7;
        const sel = e.id === selected;
        return (
          <g
            key={e.id}
            data-event={e.id}
            role="button"
            tabIndex={-1}
            aria-label={`${e.name || "Event"}, ${EVENT_KINDS.find((k) => k.id === e.kind)?.title}`}
            onClick={() => onSelect(e.id)}
            className={`sp-event${sel ? " is-selected" : ""}`}
          >
            <line x1={x} y1={y} x2={x} y2="48" className="sp-stem" />
            <circle
              cx={x}
              cy={y}
              r={sel ? 3.2 : 2.4}
              fill={e.kind === "portal" || e.kind === "god-dies" ? "#c79bff" : "#ffb454"}
            />
            {sel && (
              <text
                x={Math.min(W - 4, Math.max(4, x))}
                y={y - 5}
                textAnchor="middle"
                className="sp-label"
              >
                {e.name || "Event"}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
