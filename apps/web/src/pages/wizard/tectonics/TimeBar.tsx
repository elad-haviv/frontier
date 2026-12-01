/** The time slider under the Plates layer: geological time from the start of the history to today. */
import { Pause, Play } from "lucide-react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { shortcutText } from "../../../keys.ts";
import { stepWords } from "./model.ts";

export function TectonicsBar({
  step,
  steps,
  spanMyr,
  onChange,
  playing,
  onPlay,
  playDisabled,
  locked,
}: {
  step: number;
  steps: number;
  spanMyr: number;
  onChange: (step: number) => void;
  playing: boolean;
  onPlay: () => void;
  /** The brush is on: the map shows the start, so there is nothing to play. */
  playDisabled?: boolean;
  /** The slider cannot be moved (the brush is drawing the start). */
  locked?: boolean;
}) {
  const words = stepWords(step, steps, spanMyr);
  const prev = shortcutText("world.prevMonth");
  const next = shortcutText("world.nextMonth");
  return (
    <div className="ww-months ww-tectime" data-testid="tectonics-time">
      <button
        type="button"
        className="ww-play"
        aria-label={playing ? "Pause the history" : "Play the history"}
        disabled={playDisabled}
        onClick={onPlay}
      >
        <Icon icon={playing ? Pause : Play} size="sm" />
      </button>
      <label htmlFor="ww-tect-step">Geological time</label>
      <div className="ww-month-track">
        <input
          id="ww-tect-step"
          type="range"
          min={0}
          max={steps - 1}
          step={1}
          value={step}
          aria-valuetext={words}
          title={`Step with ${prev} and ${next}`}
          list="ww-tect-marks"
          disabled={locked}
          onChange={(e) => onChange(Number(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Escape" && playing) {
              e.stopPropagation();
              onPlay();
            }
          }}
        />
        <datalist id="ww-tect-marks">
          {Array.from({ length: steps }, (_, k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
        <div className="ww-tect-ticks" aria-hidden="true">
          <span>{stepWords(0, steps, spanMyr).replace("Start, ", "")}</span>
          <span>Today</span>
        </div>
      </div>
      <output htmlFor="ww-tect-step" className="ww-month-now ww-tect-now">
        {words}
      </output>
    </div>
  );
}

/** In Fit to my land there is no history: the bar keeps its place and says so. */
export function TectonicsNoHistory({ onMove }: { onMove: () => void }) {
  return (
    <div className="ww-months ww-tectime ww-tect-none" data-testid="tectonics-nohistory">
      <p>
        No history: the plates are fitted to your land as it is today. Choose{" "}
        <button type="button" className="ww-linkish" onClick={onMove}>
          Move my land
        </button>{" "}
        to watch it drift.
      </p>
    </div>
  );
}
