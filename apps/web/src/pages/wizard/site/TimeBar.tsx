/**
 * The time bar of the site level: from the founding to today, with the keyframes marked on it. It
 * works like the geological bar (Play, Escape stops, arrow keys and Home and End move the slider,
 * the bracket keys jump) but it is its own bar: it is named for the site, its steps are years, and
 * the bracket keys go to the previous and next keyframe.
 */
import { ChevronLeft, ChevronRight, Pause, Play, Plus } from "lucide-react";
import { useMemo } from "react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { shortcutText } from "../../../keys.ts";
import {
  type ResolvedKeyframe,
  type Timeline,
  KEYFRAME_KINDS,
} from "../../../wizard/site/index.ts";

export const yearWords = (year: number): string =>
  year >= 0 ? "Now" : `${(-year).toLocaleString("en")} years ago`;
export const yearShort = (year: number): string =>
  year >= 0 ? "Now" : `${(-year).toLocaleString("en")} ya`;

const MARK_COLOUR: Record<string, string> = {
  founding: "#2f7d4f",
  growth: "#3b6ea8",
  wall: "#6a6f7a",
  fire: "#d9531e",
  siege: "#b32d1f",
  plague: "#7a5b9b",
  abandoned: "#7a6e5b",
  resettled: "#2f7d4f",
  snapshot: "#b7791f",
};

export function SiteTimeBar({
  timeline,
  year,
  onYear,
  playing,
  onPlay,
  speed,
  onSpeed,
  onJump,
  onAdd,
  selectedKeyframe,
  onPickKeyframe,
  peak,
}: {
  timeline: Timeline;
  year: number;
  onYear: (y: number) => void;
  playing: boolean;
  onPlay: () => void;
  speed: 1 | 2 | 4;
  onSpeed: (s: 1 | 2 | 4) => void;
  onJump: (dir: -1 | 1) => void;
  onAdd: () => void;
  selectedKeyframe: string | null;
  onPickKeyframe: (id: string) => void;
  peak: number;
}) {
  const from = timeline.founded;
  const span = Math.max(1, -from);
  const prev = shortcutText("world.prevMonth");
  const next = shortcutText("world.nextMonth");
  const pct = (y: number): number => ((y - from) / span) * 100;
  const words = `${yearWords(year)}, ${timeline.popAt(year).toLocaleString("en")} people`;
  const path = useMemo(() => {
    const pts: string[] = [];
    const steps = 60;
    for (let i = 0; i <= steps; i++) {
      const y = from + (span * i) / steps;
      pts.push(`${(i / steps) * 100},${(1 - Math.min(1, timeline.extentAt(y))) * 100}`);
    }
    return `M0,100 L${pts.join(" L")} L100,100 Z`;
  }, [timeline, from, span]);
  const kfs = timeline.keyframes;
  void peak;
  return (
    <div
      className="ww-months ww-tectime si-time"
      data-testid="site-time"
      role="group"
      aria-label="Site time"
    >
      <button
        type="button"
        className="ww-play"
        aria-label={playing ? "Pause the site's history" : "Play the site's history"}
        onClick={onPlay}
      >
        <Icon icon={playing ? Pause : Play} size="sm" />
      </button>
      <button
        type="button"
        className="ww-icon si-jump"
        aria-label="Previous keyframe"
        title={`Previous keyframe (${prev})`}
        onClick={() => onJump(-1)}
      >
        <Icon icon={ChevronLeft} size="sm" />
      </button>
      <label htmlFor="si-year">Site time</label>
      <div className="ww-month-track si-track">
        <div className="si-marks" aria-label="Keyframes" role="group">
          {kfs.map((k: ResolvedKeyframe) => (
            <button
              key={k.id}
              type="button"
              className={`si-mark${selectedKeyframe === k.id ? " is-selected" : ""}`}
              style={{
                left: `${pct(k.year)}%`,
                ["--mark" as string]: MARK_COLOUR[k.kind] ?? "#555",
              }}
              aria-label={`${KEYFRAME_KINDS.find((x) => x.id === k.kind)?.title ?? k.kind}: ${k.label}, ${yearWords(k.year)}`}
              title={`${k.label} (${yearShort(k.year)})`}
              data-kind={k.kind}
              onClick={() => {
                onPickKeyframe(k.id);
                onYear(k.year);
              }}
            >
              <i aria-hidden="true" />
            </button>
          ))}
        </div>
        <div className="si-spark" aria-hidden="true">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            <path d={path} />
          </svg>
        </div>
        <input
          id="si-year"
          type="range"
          min={from}
          max={0}
          step={1}
          value={Math.max(from, Math.min(0, year))}
          aria-valuetext={words}
          title={`Move with the arrow keys; jump between keyframes with ${prev} and ${next}`}
          onChange={(e) => onYear(Number(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Escape" && playing) {
              e.stopPropagation();
              onPlay();
            }
          }}
        />
        <div className="ww-tect-ticks" aria-hidden="true">
          <span>{yearShort(from)}</span>
          <span>Now</span>
        </div>
      </div>
      <button
        type="button"
        className="ww-icon si-jump"
        aria-label="Next keyframe"
        title={`Next keyframe (${next})`}
        onClick={() => onJump(1)}
      >
        <Icon icon={ChevronRight} size="sm" />
      </button>
      <output htmlFor="si-year" className="ww-month-now ww-tect-now si-now" data-testid="site-year">
        {words}
      </output>
      <div className="si-speed" role="group" aria-label="Speed">
        {([1, 2, 4] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={speed === s}
            className="ww-ghost"
            onClick={() => onSpeed(s)}
          >
            {s}&times;
          </button>
        ))}
      </div>
      <button
        type="button"
        className="ww-ghost si-add"
        aria-label="Keyframe here"
        onClick={onAdd}
        title="Make a keyframe at this year"
      >
        <Icon icon={Plus} size="sm" /> <span>Keyframe here</span>
      </button>
    </div>
  );
}
