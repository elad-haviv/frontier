/** The time slider under the Plates layer: the geological era from the start of the history to the frozen present. */
import { Pause, Play } from "lucide-react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { stepWords } from "./model.ts";

export function TectonicsBar({
  step,
  steps,
  spanMyr,
  onChange,
  playing,
  onPlay,
}: {
  step: number;
  steps: number;
  spanMyr: number;
  onChange: (step: number) => void;
  playing: boolean;
  onPlay: () => void;
}) {
  const words = stepWords(step, steps, spanMyr);
  return (
    <div className="ww-months ww-tectime" data-testid="tectonics-time">
      <button
        type="button"
        className="ww-play"
        aria-label={playing ? "Pause the history" : "Play the history"}
        onClick={onPlay}
      >
        <Icon icon={playing ? Pause : Play} size="sm" />
      </button>
      <label htmlFor="ww-tect-step">Time</label>
      <div className="ww-month-track">
        <input
          id="ww-tect-step"
          type="range"
          min={0}
          max={steps - 1}
          step={1}
          value={step}
          aria-valuetext={words}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <div className="ww-tect-ticks" aria-hidden="true">
          <span>Start</span>
          <span>Present</span>
        </div>
      </div>
      <output htmlFor="ww-tect-step" className="ww-month-now ww-tect-now">
        {words}
      </output>
    </div>
  );
}
