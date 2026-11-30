/**
 * The controls the Civilisations layer puts on the map: which map is shown (states, population,
 * cultures, religions) and the time control under it (the five keyframes and the present).
 */
import { Pause, Play } from "lucide-react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { CIV_MAPS, CIV_MAP_TITLES, type CivMap } from "../../../wizard/render/civ.ts";
import type { HistoryItem, TimeStop } from "../../../wizard/features/civ.ts";
import { agoLong, agoShort } from "./years.ts";
import { Seg } from "../Seg.tsx";

/** The maps of the layer: four buttons where there is room, one list on a phone. */
export function CivMapPick({ value, onChange }: { value: CivMap; onChange: (m: CivMap) => void }) {
  return (
    <div className="ww-civ-pick" data-nodrag data-occupies>
      <Seg
        label="Map shown"
        className="ww-seg ww-civ-seg"
        items={CIV_MAPS.map((m) => ({
          id: m,
          text: CIV_MAP_TITLES[m],
          on: value === m,
          onClick: () => onChange(m),
        }))}
      />
      <label className="ww-civ-select">
        <span>Showing</span>
        <select
          aria-label="Civilisations map"
          value={value}
          onChange={(e) => onChange(e.target.value as CivMap)}
        >
          {CIV_MAPS.map((m) => (
            <option key={m} value={m}>
              {CIV_MAP_TITLES[m]}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** The time control: the moments of the history and the present, with play and a dot for each major event. */
export function TimeBar({
  stops,
  step,
  onChange,
  playing,
  onPlay,
  majors,
  onPickEvent,
  announce,
}: {
  stops: readonly TimeStop[];
  step: number;
  onChange: (step: number) => void;
  playing: boolean;
  onPlay: () => void;
  /** The major events, a dot each under the track; picking a dot picks the event. */
  majors?: readonly HistoryItem[];
  onPickEvent?: (e: HistoryItem) => void;
  /** What a screen reader is told when the moment changes. */
  announce?: string;
}) {
  const last = stops.length - 1;
  const now = stops[step] ?? stops[last]!;
  // The moments are evenly spaced in time, so a year's place on the track is its share of the span.
  const first = stops[0]?.year ?? 0;
  const at = (year: number): number =>
    first >= 0 ? 0 : Math.max(0, Math.min(1, (year - first) / (0 - first)));
  const marks = [stops[0], stops[Math.floor(last / 2)], stops[last]].filter(
    (s, i, all): s is TimeStop => !!s && all.indexOf(s) === i,
  );
  return (
    <div className="ww-months ww-time" role="group" aria-label="Time">
      <button
        type="button"
        className="ww-play"
        aria-label={playing ? "Pause the history" : "Play through the history"}
        onClick={onPlay}
      >
        <Icon icon={playing ? Pause : Play} size="sm" />
      </button>
      <label htmlFor="ww-year">Year</label>
      <div className="ww-month-track">
        <input
          id="ww-year"
          type="range"
          min={0}
          max={last}
          step={1}
          value={step}
          aria-valuetext={now.step === last ? "Now" : now.words}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <div className="ww-month-ticks ww-year-ticks" aria-hidden="true">
          {marks.map((s) => (
            <span key={s.step} title={agoLong(s.year)}>
              {agoShort(s.year)}
            </span>
          ))}
        </div>
        {majors && majors.length > 0 && (
          <div className="ww-event-dots" role="group" aria-label="Major events">
            {majors.map((e) => (
              <button
                key={e.id}
                type="button"
                className="ww-event-dot"
                style={{ left: `${at(e.year) * 100}%` }}
                aria-label={`${e.title}, ${agoLong(e.year)}`}
                title={`${e.title}, ${agoLong(e.year)}`}
                onClick={() => onPickEvent?.(e)}
              />
            ))}
          </div>
        )}
      </div>
      <output htmlFor="ww-year" className="ww-month-now ww-year-now">
        {now.step === last ? "Now" : now.label}
      </output>
      {announce !== undefined && (
        <span className="ww-sr" aria-live="polite" role="status">
          {announce}
        </span>
      )}
    </div>
  );
}
