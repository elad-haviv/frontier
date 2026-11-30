/**
 * The controls around the map: the layer switcher, the legend, the month control and the sea-level
 * handle. They only report what the person did; the page decides what it means.
 */
import { Pause, Play } from "lucide-react";
import { type PointerEvent as ReactPointer, useRef, useState } from "react";
import { type ViewId, legendOf } from "../../wizard/index.ts";
import { Icon } from "../../components/ui/Icon.tsx";
import {
  type LayerChoice,
  type MonthValue,
  SEA_MAX,
  SEA_MIN,
  SEA_STEP,
  clampSea,
  monthLabel,
  seaText,
} from "./viewModel.ts";

export function LayerBar({
  choices,
  value,
  onChange,
}: {
  choices: LayerChoice[];
  value: ViewId;
  onChange: (v: ViewId) => void;
}) {
  return (
    <div className="ww-layers" role="group" aria-label="Layers">
      {choices.map((c, i) => (
        <button
          key={c.id}
          type="button"
          aria-pressed={value === c.id}
          aria-disabled={c.disabled ? true : undefined}
          title={c.disabled ?? `${c.title} (${i + 1})`}
          onClick={() => !c.disabled && onChange(c.id)}
        >
          {c.title}
        </button>
      ))}
    </div>
  );
}

export function Legend({ view, seaM, month }: { view: ViewId; seaM: number; month: MonthValue }) {
  // On a phone the legend starts folded to its title, so it does not hide the map.
  const [open] = useState(() => window.innerWidth >= 640);
  const legend = legendOf(view, { seaLevelM: seaM, month: month === 0 ? "year" : month });
  return (
    <details className="ww-legend" open={open}>
      <summary>
        <span>{legend.title}</span>
      </summary>
      {legend.kind === "ramp" ? (
        <div className="ww-ramp">
          <div
            className="ww-ramp-bar"
            style={{
              background: `linear-gradient(to right, ${legend.stops.map((s) => s.colour).join(", ")})`,
            }}
            aria-hidden="true"
          />
          <div className="ww-ramp-labels">
            {legend.stops.map((s, i) =>
              i % Math.ceil(legend.stops.length / 5) === 0 || i === legend.stops.length - 1 ? (
                <span key={s.label + i}>{s.label}</span>
              ) : null,
            )}
          </div>
        </div>
      ) : (
        <ul className="ww-swatches">
          {legend.stops.map((s) => (
            <li key={s.label}>
              <i style={{ background: s.colour }} aria-hidden="true" />
              {s.label}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

export function MonthBar({
  value,
  onChange,
  playing,
  onPlay,
  disabled,
}: {
  value: MonthValue;
  onChange: (v: MonthValue) => void;
  playing: boolean;
  onPlay: () => void;
  disabled: string | null;
}) {
  return (
    <div className="ww-months" title={disabled ?? undefined}>
      <button
        type="button"
        className="ww-play"
        aria-label={playing ? "Pause the months" : "Play through the months"}
        aria-disabled={disabled ? true : undefined}
        onClick={() => !disabled && onPlay()}
      >
        <Icon icon={playing ? Pause : Play} size="sm" />
      </button>
      <label htmlFor="ww-month">Month</label>
      <input
        id="ww-month"
        type="range"
        min={0}
        max={12}
        step={1}
        value={value}
        disabled={!!disabled}
        aria-valuetext={monthLabel(value, true)}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <output htmlFor="ww-month" className="ww-month-now">
        {monthLabel(value)}
      </output>
    </div>
  );
}

/**
 * The sea-level handle on the map's right edge: drag it (or use the arrow keys) between about
 * -600 m and +600 m. The coast moves while it is held; the inputs follow when it is let go.
 */
export function SeaHandle({
  value,
  onLive,
  onCommit,
}: {
  value: number;
  onLive: (m: number) => void;
  onCommit: (m: number) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const last = useRef(value);
  const at = (e: ReactPointer<HTMLElement>): number => {
    const r = track.current!.getBoundingClientRect();
    const t = (e.clientY - r.top) / r.height;
    return clampSea(SEA_MAX - t * (SEA_MAX - SEA_MIN));
  };
  const top = ((SEA_MAX - value) / (SEA_MAX - SEA_MIN)) * 100;
  const move = (e: ReactPointer<HTMLElement>) => {
    if (!dragging.current) return;
    last.current = at(e);
    onLive(last.current);
  };
  return (
    <div className="ww-sea" data-nodrag>
      <span className="ww-sea-cap" aria-hidden="true">
        Sea
        <br />
        level
      </span>
      <div
        ref={track}
        className="ww-sea-track"
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = at(e);
          onLive(last.current);
        }}
        onPointerMove={move}
        onPointerUp={() => {
          if (!dragging.current) return;
          dragging.current = false;
          onCommit(last.current);
        }}
      >
        <span className="ww-sea-tick" style={{ top: "0%" }}>
          +600
        </span>
        <span className="ww-sea-tick" style={{ top: "50%" }}>
          0
        </span>
        <span className="ww-sea-tick" style={{ top: "100%" }}>
          {"−"}600
        </span>
        <div
          className="ww-sea-thumb"
          role="slider"
          tabIndex={0}
          aria-label="Sea level"
          aria-orientation="vertical"
          aria-valuemin={SEA_MIN}
          aria-valuemax={SEA_MAX}
          aria-valuenow={value}
          aria-valuetext={seaText(value)}
          style={{ top: `${top}%` }}
          onKeyDown={(e) => {
            const big = e.shiftKey ? 5 : 1;
            let next: number | null = null;
            if (e.key === "ArrowUp" || e.key === "ArrowRight") next = value + SEA_STEP * big;
            else if (e.key === "ArrowDown" || e.key === "ArrowLeft") next = value - SEA_STEP * big;
            else if (e.key === "PageUp") next = value + SEA_STEP * 5;
            else if (e.key === "PageDown") next = value - SEA_STEP * 5;
            else if (e.key === "Home") next = SEA_MAX;
            else if (e.key === "End") next = SEA_MIN;
            if (next === null) return;
            e.preventDefault();
            onCommit(clampSea(next));
          }}
        >
          <b>{seaText(value)}</b>
        </div>
      </div>
    </div>
  );
}
