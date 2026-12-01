/**
 * The time bar of the site level: from the founding to today, with the events marked on it. It works
 * like the geological bar (Play, Escape stops, arrow keys, Page Up and Page Down, Home and End move
 * the slider, the bracket keys jump) but it is its own bar: it is named for the site, its steps are
 * years, and the bracket keys go to the previous and next event.
 *
 * The track always has a row of its own, under the buttons, so the bar does not change shape as the
 * year changes. Events that are too close to tell apart on the screen are one mark with a count,
 * which opens a small menu.
 */
import { ChevronLeft, ChevronRight, Pause, Play, Plus } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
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

/** A year with "ya" spelled out for whoever hovers or reads it aloud. */
export function YearTick({ year }: { year: number }): ReactNode {
  if (year >= 0) return <>Now</>;
  return (
    <>
      {(-year).toLocaleString("en")} <abbr title="years ago">ya</abbr>
    </>
  );
}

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

const kindTitle = (k: ResolvedKeyframe): string =>
  KEYFRAME_KINDS.find((x) => x.id === k.kind)?.title ?? k.kind;

/** Events that sit closer than this on the screen are one mark (1.4 rem). */
const MIN_GAP_PX = 22;

/** The events grouped by how close they sit on a track of the given width. Exported for the tests. */
export function groupMarks(
  kfs: readonly ResolvedKeyframe[],
  from: number,
  width: number,
): ResolvedKeyframe[][] {
  const span = Math.max(1, -from);
  const sorted = [...kfs].sort((a, b) => a.year - b.year || a.id.localeCompare(b.id));
  const out: ResolvedKeyframe[][] = [];
  let startX = -Infinity;
  for (const k of sorted) {
    const x = ((k.year - from) / span) * width;
    const last = out[out.length - 1];
    if (last && x - startX < MIN_GAP_PX) last.push(k);
    else {
      out.push([k]);
      startX = x;
    }
  }
  return out;
}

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
  const pop = timeline.popAt(year).toLocaleString("en");
  const words = `${yearWords(year)}, ${pop} people`;
  const path = useMemo(() => {
    const pts: string[] = [];
    const steps = 60;
    for (let i = 0; i <= steps; i++) {
      const y = from + (span * i) / steps;
      pts.push(`${(i / steps) * 100},${(1 - Math.min(1, timeline.extentAt(y))) * 100}`);
    }
    return `M0,100 L${pts.join(" L")} L100,100 Z`;
  }, [timeline, from, span]);
  void peak;

  // The width of the track, for grouping the marks that would sit on top of each other.
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth || 640);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const groups = useMemo(
    () => groupMarks(timeline.keyframes, from, Math.max(60, width)),
    [timeline.keyframes, from, width],
  );

  // One tab stop for all the marks: the arrow keys move between them.
  const marks = useRef<(HTMLButtonElement | null)[]>([]);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const toolbarKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && open !== null) {
      e.stopPropagation();
      const o = open;
      setOpen(null);
      marks.current[o]?.focus();
      return;
    }
    const n = groups.length;
    if (n === 0) return;
    let to = -1;
    if (e.key === "ArrowRight") to = Math.min(n - 1, active + 1);
    else if (e.key === "ArrowLeft") to = Math.max(0, active - 1);
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = n - 1;
    if (to < 0) return;
    e.preventDefault();
    setActive(to);
    setOpen(null);
    marks.current[to]?.focus();
  };
  const pick = (k: ResolvedKeyframe) => {
    setOpen(null);
    onPickKeyframe(k.id);
    onYear(k.year);
  };

  const slide = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && playing) {
      e.stopPropagation();
      onPlay();
    } else if (e.key === " " || e.key === "Spacebar") {
      e.preventDefault();
      onPlay();
    } else if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      const d = Math.max(1, Math.round(span * 0.1)) * (e.key === "PageUp" ? 1 : -1);
      onYear(Math.max(from, Math.min(0, year + d)));
    }
  };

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
        aria-label="Previous event"
        title={`Previous event (${prev})`}
        onClick={() => onJump(-1)}
      >
        <Icon icon={ChevronLeft} size="sm" />
      </button>
      <label htmlFor="si-year" className="si-label">
        Site time
      </label>
      <button
        type="button"
        className="ww-icon si-jump si-next"
        aria-label="Next event"
        title={`Next event (${next})`}
        onClick={() => onJump(1)}
      >
        <Icon icon={ChevronRight} size="sm" />
      </button>
      <output htmlFor="si-year" className="ww-month-now ww-tect-now si-now" data-testid="site-year">
        <span className="si-now-long">{words}</span>
        <span className="si-now-short" aria-hidden="true">
          {yearShort(year)} &middot; {pop}
        </span>
      </output>
      <div className="si-speed" role="group" aria-labelledby="si-speed-l">
        <span id="si-speed-l" className="si-speed-label">
          Speed
        </span>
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
        aria-label="Add an event here"
        onClick={onAdd}
        title="Add an event at this year: a fire, a wall, a siege, a change of size"
      >
        <Icon icon={Plus} size="sm" />
        <span className="si-add-long">Add an event here</span>
        <span className="si-add-short" aria-hidden="true">
          Event
        </span>
      </button>
      <div className="ww-month-track si-track" ref={track}>
        <div
          className="si-spark"
          aria-hidden="true"
          title="The size of the town through its history"
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            <path d={path} />
          </svg>
          <span>Town size</span>
        </div>
        <input
          id="si-year"
          type="range"
          min={from}
          max={0}
          step={1}
          value={Math.max(from, Math.min(0, year))}
          aria-valuetext={words}
          title={`Arrow keys move a year; ${prev} and ${next} jump between events`}
          onChange={(e) => onYear(Number(e.target.value))}
          onKeyDown={slide}
        />
        <div
          className="si-marks"
          role="toolbar"
          aria-label="Events"
          aria-orientation="horizontal"
          onKeyDown={toolbarKey}
        >
          {groups.map((grp, gi) => {
            const k = grp[0]!;
            const many = grp.length > 1;
            const sel = grp.some((x) => x.id === selectedKeyframe);
            return (
              <span key={k.id} className="si-mark-slot" style={{ left: `${pct(k.year)}%` }}>
                <button
                  type="button"
                  ref={(el) => {
                    marks.current[gi] = el;
                  }}
                  tabIndex={gi === Math.min(active, groups.length - 1) ? 0 : -1}
                  className={`si-mark${sel ? " is-selected" : ""}${many ? " is-group" : ""}`}
                  style={{ ["--mark" as string]: MARK_COLOUR[k.kind] ?? "#555" }}
                  aria-label={
                    many
                      ? `${grp.length} events from ${yearWords(k.year)}`
                      : `${kindTitle(k)}: ${k.label}, ${yearWords(k.year)}`
                  }
                  aria-haspopup={many ? "menu" : undefined}
                  aria-expanded={many ? open === gi : undefined}
                  title={many ? `${grp.length} events` : `${k.label} (${yearShort(k.year)})`}
                  data-kind={k.kind}
                  onFocus={() => setActive(gi)}
                  onClick={() => {
                    if (many) setOpen(open === gi ? null : gi);
                    else pick(k);
                  }}
                >
                  <i aria-hidden="true" />
                  {many && <b aria-hidden="true">{grp.length}</b>}
                </button>
                {many && open === gi && (
                  <div
                    className="si-menu"
                    role="menu"
                    aria-label="Events at this year"
                    ref={(el) => el?.querySelector<HTMLButtonElement>("button")?.focus()}
                    onKeyDown={(e) => {
                      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                      e.preventDefault();
                      e.stopPropagation();
                      const items = [
                        ...e.currentTarget.querySelectorAll<HTMLButtonElement>("button"),
                      ];
                      const at = items.indexOf(document.activeElement as HTMLButtonElement);
                      const to =
                        (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
                      items[to]?.focus();
                    }}
                  >
                    {grp.map((x) => (
                      <button
                        key={x.id}
                        type="button"
                        role="menuitem"
                        className="ww-ghost"
                        onClick={() => pick(x)}
                      >
                        {yearShort(x.year)} &middot; {x.label || kindTitle(x)}
                      </button>
                    ))}
                  </div>
                )}
              </span>
            );
          })}
        </div>
        <div className="ww-tect-ticks si-ticks" aria-hidden="true">
          <span>
            <YearTick year={from} />
          </span>
          <span>
            <YearTick year={Math.round(from / 2)} />
          </span>
          <span>Now</span>
        </div>
      </div>
      <p className="si-keys">
        &larr; &rarr; a year &middot; Page Up/Down 10% &middot; {prev} {next} previous and next
        event &middot; Space play
      </p>
    </div>
  );
}
