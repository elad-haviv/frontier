/**
 * Cosmic time on one line: the far past on the left (log scale: a billion years and a thousand
 * years both fit), "now", then the next ten billion years. Every event is named, the world's own
 * recorded history is bracketed under "now", and a hollow dot shows when an event's light reaches
 * home. Events can be reached by keyboard.
 */
import { useRef } from "react";
import { type CosmicEvent, EVENT_KINDS } from "../../../wizard/space/index.ts";
import { FocusRing, useLabelSize, useMapNav } from "./Parts.tsx";
import { NOW_X, TL_W, labelWidth, placeLabels, timeTicks, timeX as scaleX } from "./timeScale.ts";

const AXIS = 68;
const ROWS = 4;
export const HISTORY_YEARS = 10000;

export function Timeline({
  events,
  selected,
  universeGyr,
  seen,
  onSelect,
  onMake,
  onAdd,
}: {
  events: readonly CosmicEvent[];
  selected: string;
  universeGyr: number;
  /** Years ago the light of each event (by id) reaches home. */
  seen: Readonly<Record<string, number>>;
  onSelect: (id: string) => void;
  onMake: () => void;
  onAdd: () => void;
}) {
  const U = universeGyr * 1e9;
  const x = (y: number) => scaleX(y, U);
  const nav = useMapNav();
  const ref = useRef<SVGSVGElement>(null);
  const { style, fs: measured } = useLabelSize(ref, TL_W, Infinity, 12);
  const fs = measured || 6;
  // Everything that holds words is laid out from the font size, so the words never overlap on a phone.
  const gap = fs + 9;
  const rowY = (r: number) => AXIS - 10 - r * gap;
  const ordered = [...events].sort((a, b) => b.yearsAgo - a.yearsAgo);
  const rows = placeLabels(
    ordered.map((e) => ({ x: x(e.yearsAgo), width: labelWidth(e.name || "Event", fs) })),
    ROWS,
  );
  // The box is as tall as the rows the names really use.
  const usedRows = Math.max(1, ...rows.map((r) => r + 1));
  const top =
    Math.min(rowY(usedRows - 1), events.length ? Infinity : AXIS - 34) - fs - 3 - fs * 1.4;
  const tickY = AXIS + 14 + fs * 1.4 + fs;
  // On a phone (big letters) only the major ticks are written; the rest sit on one row when they fit, two when not.
  const compact = fs > 9;
  const ticks = timeTicks(U).filter((t) => !(compact && t.minor));
  const tickRows = placeLabels(
    ticks.map((t) => ({ x: t.x, width: labelWidth(t.label, fs) + 4 })),
    2,
  );
  const lastRow = Math.max(0, ...tickRows);
  const H = tickY + fs * 1.4 * (1 + lastRow) + 4 - top;
  // The ring of "its light reaches home" is drawn only where it sits apart from the event; the key says so only then.
  const anySeen = ordered.some((e) => {
    const sx = seen[e.id];
    return sx !== undefined && Math.abs(x(sx) - x(e.yearsAgo)) > 1.5;
  });
  return (
    <div className="sp-timeline-box">
      <svg
        ref={ref}
        className="sp-map sp-timeline"
        style={{ ...style, aspectRatio: `${TL_W} / ${H}` }}
        viewBox={`0 ${top} ${TL_W} ${H}`}
        role="group"
        aria-label="Cosmic events on one line of time, from the far past to the far future. Use the arrow keys to move between events."
        data-testid="timeline"
        {...nav.props}
      >
        <line x1="0" y1={AXIS} x2={TL_W} y2={AXIS} className="sp-ring" />
        <line x1="2" y1={top + fs * 1.3} x2="2" y2={AXIS + 4} className="sp-edge" />
        <text
          x="4"
          y={top + fs * 1.1}
          textAnchor="start"
          className="sp-label sp-label-scale sp-label-small"
        >
          the universe begins, {universeGyr.toFixed(1)} billion years ago
        </text>
        {ticks.map((t, i) => {
          const w = labelWidth(t.label, fs) + 4;
          const lx = Math.max(w / 2 + 2, Math.min(TL_W - w / 2 - 2, t.x));
          return (
            <g key={t.label} className={t.minor ? "sp-tick-minor" : undefined}>
              <line x1={t.x} y1={AXIS - 3} x2={t.x} y2={AXIS + 3} className="sp-ring" />
              <text
                x={lx}
                y={tickY + (tickRows[i] ?? 0) * fs * 1.4}
                textAnchor="middle"
                className="sp-label sp-label-tick"
              >
                {t.label}
              </text>
            </g>
          );
        })}
        <rect x={NOW_X - 0.5} y={AXIS - 7} width="1" height="14" fill="#f5b544" />
        <line
          x1={x(HISTORY_YEARS)}
          y1={AXIS + 7}
          x2={NOW_X}
          y2={AXIS + 7}
          stroke="#f5b544"
          strokeWidth="0.8"
          data-testid="history-bracket"
        />
        <text
          x={(x(HISTORY_YEARS) + NOW_X) / 2}
          y={AXIS + 14 + fs * 0.85}
          textAnchor="middle"
          className="sp-label sp-label-history sp-label-small"
        >
          the world's recorded history (on the History screen)
        </text>
        {ordered.map((e, i) => {
          const ex = x(e.yearsAgo);
          const row = rows[i] ?? 0;
          const y = rowY(row);
          const sel = e.id === selected;
          const name = e.name || "Event";
          const sx = seen[e.id];
          const seenX = sx === undefined ? null : x(sx);
          const w = labelWidth(name, fs);
          const lx = Math.max(w / 2 + 2, Math.min(TL_W - w / 2 - 2, ex));
          return (
            <g
              key={e.id}
              data-event={e.id}
              data-nav={e.id}
              role="button"
              tabIndex={nav.tab(e.id, i === 0)}
              aria-label={`${name}, ${EVENT_KINDS.find((k) => k.id === e.kind)?.title ?? ""}`}
              aria-pressed={sel}
              onClick={() => onSelect(e.id)}
              onKeyDown={(ev) => {
                if (ev.key === "Enter" || ev.key === " ") {
                  ev.preventDefault();
                  onSelect(e.id);
                }
              }}
              className={`sp-event${sel ? " is-selected" : ""}`}
            >
              {seenX !== null && Math.abs(seenX - ex) > 1.5 && (
                <>
                  <line x1={ex} y1={AXIS} x2={seenX} y2={AXIS} className="sp-seen-line" />
                  <circle cx={seenX} cy={AXIS} r="1.8" className="sp-seen-dot" />
                </>
              )}
              <line
                x1={ex}
                y1={y}
                x2={ex}
                y2={AXIS}
                className="sp-stem"
                stroke={sel ? "#f5b544" : undefined}
                strokeWidth={sel ? 0.6 : undefined}
              />
              <circle cx={ex} cy={y} r="5" fill="transparent" />
              <circle
                cx={ex}
                cy={y}
                r={sel ? 3.2 : 2.4}
                fill={e.kind === "portal" || e.kind === "god-dies" ? "#c79bff" : "#ffb454"}
              />
              <text
                x={lx}
                y={y - 4.2}
                textAnchor="middle"
                className="sp-label sp-label-event"
                fontWeight={sel ? 700 : 400}
              >
                {name}
              </text>
              <FocusRing x={ex} y={y} r={5.5} />
            </g>
          );
        })}
        {events.length === 0 && (
          <text x={TL_W / 2} y={AXIS - 30} textAnchor="middle" className="sp-label sp-label-empty">
            No cosmic events yet.
          </text>
        )}
      </svg>
      {events.length === 0 && (
        <div className="sp-buttons sp-timeline-empty" data-testid="timeline-empty">
          <button type="button" className="ww-ghost" onClick={onMake}>
            Make a few from the seed
          </button>
          <button type="button" className="ww-ghost" onClick={onAdd}>
            + Add an event
          </button>
        </div>
      )}
      <ul className="ws-keys" aria-label="Key to the picture">
        <li>
          <i className="sp-key-event" aria-hidden="true" /> happens
        </li>
        {anySeen && (
          <li>
            <i className="sp-key-seen" aria-hidden="true" /> its light reaches home
          </li>
        )}
      </ul>
    </div>
  );
}
