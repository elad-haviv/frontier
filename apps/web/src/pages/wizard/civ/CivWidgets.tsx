/**
 * The controls the Civilisations layer puts on the map: which map is shown (states, population,
 * cultures, religions) and the time control under it (the five keyframes and the present).
 */
import { Pause, Play } from "lucide-react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { CIV_MAPS, CIV_MAP_TITLES, type CivMap } from "../../../wizard/render/civ.ts";
import type { TimeStop } from "../../../wizard/features/civ.ts";
import { Seg } from "../Seg.tsx";

/** The maps of the layer: four buttons where there is room, one list on a phone. */
export function CivMapPick({ value, onChange }: { value: CivMap; onChange: (m: CivMap) => void }) {
  return (
    <div className="ww-civ-pick" data-nodrag>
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

/** The time control: the five moments of the history and the present, with play. */
export function TimeBar({
  stops,
  step,
  onChange,
  playing,
  onPlay,
}: {
  stops: readonly TimeStop[];
  step: number;
  onChange: (step: number) => void;
  playing: boolean;
  onPlay: () => void;
}) {
  const now = stops[step] ?? stops[stops.length - 1]!;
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
          max={stops.length - 1}
          step={1}
          value={step}
          aria-valuetext={now.step === stops.length - 1 ? "Now" : now.words}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <div className="ww-month-ticks" aria-hidden="true">
          {stops.map((s) => (
            <span key={s.step}>{s.label}</span>
          ))}
        </div>
      </div>
      <output htmlFor="ww-year" className="ww-month-now ww-year-now">
        {now.label}
      </output>
    </div>
  );
}
