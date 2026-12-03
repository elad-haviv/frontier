/**
 * The events to come and the calendar of one year, under the sky picture: two tabs, Events and
 * Calendar. The calendar is grouped by the surface map's twelve months (one month at a time on a
 * phone), every day is a button that sets the sky to noon of that day, and the marks say what kind
 * of event falls on it. The map of where an eclipse can be seen draws the planet's graticule and
 * your place on it.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  type CalendarDay,
  type Clock,
  type DayMark,
  type EventKind,
  type SkyEvent,
  type SystemInputs,
  DAY_MARK_NAMES,
  bestSight,
  calendarMonths,
  dateOf,
  dayWords,
  daySummary,
  eclipseZones,
  eventsBetween,
  hoursOf,
  marksOf,
  moonDayStats,
  moonLabel,
  seasonDayTags,
  yearCalendar,
  yearLength,
} from "../../../wizard/system/index.ts";
import { Seg } from "../Seg.tsx";
import { MoonDisc } from "./SkyView.tsx";
import { type SkyState, watchEvent } from "./SkyBlock.tsx";

const KIND_FILTERS: { id: string; text: string; kinds: EventKind[] | null }[] = [
  { id: "all", text: "Everything", kinds: null },
  { id: "eclipses", text: "Eclipses", kinds: ["solar-eclipse", "lunar-eclipse"] },
  {
    id: "moons",
    text: "Moons meeting",
    kinds: ["occultation", "conjunction", "all-full", "all-new"],
  },
  { id: "comets", text: "Comets", kinds: ["comet"] },
  { id: "seasons", text: "Seasons", kinds: ["season", "perihelion"] },
];

const SEASON_COLOURS = {
  winter: "#7d9cc4",
  spring: "#7fb07a",
  summer: "#d6a84a",
  autumn: "#c77a4a",
  none: "#8a8f99",
} as const;

export const MARK_COLOURS: Record<DayMark, string> = {
  eclipse: "#e08a1e",
  comet: "#4a90d9",
  meet: "#8e63c9",
  season: "#4caf6a",
};

const clockTime = (hours: number, c: Clock) => {
  const d = dateOf(c, hours);
  return `${String(d.hour).padStart(2, "0")}:${String(d.minute).padStart(2, "0")}`;
};

/** Where the world's latitudes and longitudes sit on the map: every 30 degrees. */
const LATS = [60, 30, 0, -30, -60];
const LONS = [-180, -90, 0, 90, 180];

/** The map of where an eclipse can be seen: smoothed, with a graticule and your place on it. */
function ZoneMap({
  clock,
  system,
  event,
  lat,
  lon,
}: {
  clock: Clock;
  system: SystemInputs;
  event: SkyEvent;
  lat: number;
  lon: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const grid = useMemo(() => eclipseZones(clock, system, event), [clock, system, event]);
  const here = useMemo(
    () => bestSight(clock, system, event, lat, lon),
    [clock, system, event, lat, lon],
  );
  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const W = 768;
    const H = 384;
    cv.width = W;
    cv.height = H;
    ctx.fillStyle = "#1c2430";
    ctx.fillRect(0, 0, W, H);
    // The grid drawn small, then scaled up smoothly so its cells blend.
    const small = document.createElement("canvas");
    small.width = grid.cols;
    small.height = grid.rows;
    const sctx = small.getContext("2d");
    if (sctx) {
      for (let r = 0; r < grid.rows; r++) {
        for (let k = 0; k < grid.cols; k++) {
          const v = grid.data[r * grid.cols + k]!;
          if (v <= 0.005) continue;
          sctx.fillStyle = `rgba(255, ${Math.round(210 - 120 * v)}, ${Math.round(90 - 60 * v)}, ${0.25 + 0.75 * Math.min(1, v)})`;
          sctx.fillRect(k, r, 1, 1);
        }
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(small, 0, 0, W, H);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1;
    ctx.fillStyle = "rgba(233,230,223,0.8)";
    ctx.font = "14px sans-serif";
    ctx.beginPath();
    for (const la of LATS) {
      const y = ((90 - la) / 180) * H;
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
    for (const lo of LONS) {
      const x = ((lo + 180) / 360) * W;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    }
    ctx.stroke();
    // The words at the map's edges stay wholly inside it, clear of its rounded corners.
    const INSET = 12;
    // The map is drawn twice as wide as it is shown, so the words are twice as big as they read:
    // bold, bright, with a dark edge so that they read over the orange as well.
    ctx.font = "600 19px sans-serif";
    ctx.lineJoin = "round";
    ctx.lineWidth = 4;
    const words = (text: string, x: number, y: number) => {
      ctx.strokeStyle = "rgba(14,18,26,0.85)";
      ctx.strokeText(text, x, y);
      ctx.fillStyle = "rgba(244,241,234,0.97)";
      ctx.fillText(text, x, y);
    };
    for (const la of LATS) {
      ctx.textAlign = "left";
      words(
        la === 0 ? "0°" : `${Math.abs(la)}°${la > 0 ? "N" : "S"}`,
        INSET,
        ((90 - la) / 180) * H - 3,
      );
    }
    for (const lo of LONS) {
      ctx.textAlign = lo === -180 ? "left" : lo === 180 ? "right" : "center";
      words(
        lo === 0 ? "0°" : `${Math.abs(lo)}°${lo < 0 ? "W" : "E"}`,
        lo === -180 ? INSET : lo === 180 ? W - INSET : ((lo + 180) / 360) * W,
        H - INSET / 2,
      );
    }
    // You are here.
    const x = ((lon + 180) / 360) * W;
    const y = ((90 - lat) / 180) * H;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.textAlign = x > W - 40 ? "right" : "left";
    ctx.fillStyle = "#fff";
    ctx.font = "14px sans-serif";
    ctx.fillText("You", x > W - 40 ? x - 11 : x + 11, y + 5);
  }, [grid, lat, lon]);
  const seen = grid.data.reduce((n, v) => n + (v > 0.005 ? 1 : 0), 0);
  const share = Math.round((seen / grid.data.length) * 100);
  const mine =
    here.coverage > 0.01
      ? `${Math.round(here.coverage * 100)}% of the ${event.kind === "solar-eclipse" ? "sun covered" : "moon darkened"} at ${clockTime(here.hours, clock)}`
      : "not seen";
  return (
    <figure className="ws-zone" data-testid="eclipse-zones">
      <canvas
        ref={ref}
        role="img"
        aria-label={`Where the eclipse can be seen: about ${share} percent of the planet. From your place: ${mine}.`}
      />
      <figcaption>
        Orange: sees part of the eclipse. Deep orange: sees it total. About {share}% of the planet
        sees something. From your place: {mine}.
      </figcaption>
    </figure>
  );
}

function Dots({ marks }: { marks: DayMark[] }) {
  if (marks.length === 0) return null;
  return (
    <span className="ws-cal-marks" aria-hidden="true">
      {marks.map((m) => (
        <i key={m} style={{ background: MARK_COLOURS[m] }} />
      ))}
    </span>
  );
}

/** A day written for a screen reader and for the note: "Day 6: new moon. Total solar eclipse". */
export function dayLabel(
  d: CalendarDay,
  phase: string | undefined,
  tag: string | undefined,
): string {
  const bits = [
    phase ? phase.toLowerCase() : "",
    tag ?? "",
    ...d.events.map((e) => e.title),
  ].filter(Boolean);
  return `Day ${d.day}${d.shortHours ? ` (a short day, ${d.shortHours} h)` : ""}${bits.length ? `: ${bits.join(". ")}` : ""}`;
}

export function ClockLists({
  system,
  clock,
  st,
  hostLabel,
}: {
  system: SystemInputs;
  clock: Clock;
  st: SkyState;
  hostLabel: string;
}) {
  const [tab, setTab] = useState<"events" | "calendar">("events");
  const [filter, setFilter] = useState("all");
  const [span, setSpan] = useState(5);
  const [zoneFor, setZoneFor] = useState<string | null>(null);
  const [moonId, setMoonId] = useState("");
  const date = dateOf(clock, st.hours);
  const year = date.year;
  const startHours = (year - 1) * clock.yearHours;
  const def = KIND_FILTERS.find((f) => f.id === filter)!;
  const events = useMemo(
    () =>
      eventsBetween(
        clock,
        system,
        startHours,
        startHours + span * clock.yearHours,
        def.kinds ? new Set(def.kinds) : undefined,
      ),
    [clock, system, startHours, span, def.kinds],
  );
  const calendar = useMemo(() => yearCalendar(clock, system, year), [clock, system, year]);
  const months = useMemo(() => calendarMonths(clock, calendar, st.lat), [clock, calendar, st.lat]);
  const tags = useMemo(() => seasonDayTags(clock), [clock]);
  const today = useMemo(
    () => daySummary(clock, system, year, date.day, st.lat),
    [clock, system, year, date.day, st.lat],
  );
  const shown = events.slice(0, 60);
  const calMoon = clock.moons.find((m) => m.moon.id === moonId) ?? clock.moons[0] ?? null;
  const calIndex = calMoon ? clock.moons.indexOf(calMoon) : -1;
  const zoneEvent = zoneFor ? events.find((e) => e.id === zoneFor) : undefined;
  const stats = useMemo(
    () => moonDayStats(calendar, calIndex, date.day),
    [calendar, calIndex, date.day],
  );
  const monthOf = (day: number) =>
    Math.max(
      0,
      months.findIndex((m) => day >= m.startDay && day <= m.endDay),
    );
  const [monthIdx, setMonthIdx] = useState(() => monthOf(date.day));
  useEffect(() => setMonthIdx(monthOf(date.day)), [date.day, months.length]);
  const wrap = useRef<HTMLDivElement>(null);
  const focusDay = useRef<number | null>(null);
  useEffect(() => {
    if (focusDay.current === null) return;
    wrap.current?.querySelector<HTMLElement>(`[data-day-btn="${focusDay.current}"]`)?.focus();
    focusDay.current = null;
  });
  const length = yearLength(clock);
  const frac = clock.yearDays - Math.floor(clock.yearDays + 1e-9);

  const summaryText = (y: number, d: number) => {
    const s = daySummary(clock, system, y, d, st.lat);
    const moons = s.moons.map(
      (m) => `${m.label} ${m.phase.toLowerCase()} (${Math.round(m.illuminated * 100)}% lit)`,
    );
    return `${dayWords(s.date)} (${s.season.toLowerCase()})${moons.length ? `: ${moons.join("; ")}` : ""}${s.events.length ? `. ${s.events.map((e) => e.title).join("; ")}.` : "."}`;
  };
  const pick = (d: number) => {
    st.setHours(hoursOf(clock, year, d, 12));
    st.setPlaying(false);
    st.setNote(summaryText(year, d));
  };
  const onKey = (e: React.KeyboardEvent) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-day-btn]");
    if (!btn) return;
    const cur = Number(btn.dataset.dayBtn);
    const delta =
      e.key === "ArrowRight"
        ? 1
        : e.key === "ArrowLeft"
          ? -1
          : e.key === "ArrowDown"
            ? 8
            : e.key === "ArrowUp"
              ? -8
              : 0;
    if (delta === 0) return;
    e.preventDefault();
    const next = Math.min(calendar.length, Math.max(1, cur + delta));
    const target = wrap.current?.querySelector<HTMLElement>(`[data-day-btn="${next}"]`);
    if (target && monthOf(next) === monthIdx) {
      target.focus();
      return;
    }
    focusDay.current = next;
    setMonthIdx(monthOf(next));
  };

  return (
    <div className="ws-lists" data-testid="clock-lists">
      <Seg
        label="Events or calendar"
        items={[
          { id: "events", text: "Events", on: tab === "events", onClick: () => setTab("events") },
          {
            id: "calendar",
            text: "Calendar",
            on: tab === "calendar",
            onClick: () => setTab("calendar"),
          },
        ]}
      />
      <div className="ws-tabpanel" hidden={tab !== "events"} data-tab="events">
        <h4>What happens</h4>
        <div className="ws-nums">
          <label className="ws-speed">
            <span>Show</span>
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label="Kind of event"
            >
              {KIND_FILTERS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.text}
                </option>
              ))}
            </select>
          </label>
          <label className="ws-speed">
            <span>For</span>
            <select
              value={span}
              onChange={(e) => setSpan(Number(e.target.value))}
              aria-label="How many years"
            >
              {[1, 5, 20].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? "year" : "years"} from year {year}
                </option>
              ))}
            </select>
          </label>
        </div>
        {shown.length === 0 ? (
          <p className="ws-hint" data-testid="no-events">
            Nothing of that kind in this time. Try a longer span.
          </p>
        ) : (
          <ol className="ws-events" aria-label="Events" data-testid="events">
            {shown.map((e) => (
              <li key={e.id} data-kind={e.kind}>
                <div className="ws-event-head">
                  <span className="ws-event-date">{dayWords(dateOf(clock, e.hours))}</span>
                  <b>{e.title}</b>
                </div>
                <p className="ws-hint">{e.detail}</p>
                <div className="ws-event-actions">
                  <button
                    type="button"
                    className="ww-ghost"
                    onClick={() => {
                      st.setHours(e.hours);
                      st.setPlaying(false);
                      st.setNote(`${e.title}, ${dayWords(dateOf(clock, e.hours))}.`);
                      watchEvent(st, e);
                    }}
                  >
                    Show in the sky
                  </button>
                  {(e.kind === "solar-eclipse" || e.kind === "lunar-eclipse") && (
                    <button
                      type="button"
                      className="ww-ghost"
                      aria-expanded={zoneFor === e.id}
                      onClick={() => setZoneFor(zoneFor === e.id ? null : e.id)}
                    >
                      Where it is seen
                    </button>
                  )}
                </div>
                {zoneEvent && zoneEvent.id === e.id && (
                  <ZoneMap clock={clock} system={system} event={e} lat={st.lat} lon={st.lon} />
                )}
              </li>
            ))}
          </ol>
        )}
        {events.length > shown.length && (
          <p className="ws-hint">
            {events.length - shown.length} more; choose a kind of event or a shorter span to see
            them.
          </p>
        )}
      </div>

      <div className="ws-tabpanel" hidden={tab !== "calendar"} data-tab="calendar">
        <h4>Calendar of year {year}</h4>
        {calMoon && clock.moons.length > 1 && (
          <label className="ws-speed">
            <span>Moon</span>
            <select
              value={calMoon.moon.id}
              onChange={(e) => setMoonId(e.target.value)}
              aria-label="Moon shown in the calendar"
            >
              {clock.moons.map((m) => (
                <option key={m.moon.id} value={m.moon.id}>
                  {moonLabel(system, m.moon, hostLabel)}
                </option>
              ))}
            </select>
          </label>
        )}
        {calMoon && (
          <p className="ws-hint" data-testid="moon-days">
            New moons: {stats.newDays.length} this year. Full moons: {stats.fullDays.length} this
            year
            {stats.nextFull !== null ? `, the next on day ${stats.nextFull}` : ""}.
          </p>
        )}
        <p className="ws-note" data-testid="day-summary">
          <b>{dayWords(date)}</b> ({today.season.toLowerCase()}
          {today.moons.length > 0
            ? `): ${today.moons.map((m) => `${m.label} ${m.phase.toLowerCase()} (${Math.round(m.illuminated * 100)}% lit)`).join("; ")}`
            : ")"}
          {today.events.length > 0 ? `. ${today.events.map((e) => e.title).join("; ")}.` : "."}
        </p>
        <ul className="ws-legend" aria-label="Marks on the calendar">
          {(["eclipse", "comet", "meet", "season"] as const).map((m) => (
            <li key={m}>
              <i style={{ background: MARK_COLOURS[m] }} aria-hidden="true" /> {DAY_MARK_NAMES[m]}
            </li>
          ))}
        </ul>
        <div className="ws-cal-nav" data-testid="calendar-nav">
          <button
            type="button"
            className="ww-ghost"
            disabled={monthIdx <= 0}
            onClick={() => setMonthIdx((i) => Math.max(0, i - 1))}
          >
            &lsaquo; Month {monthIdx}
          </button>
          <b>Month {monthIdx + 1}</b>
          <button
            type="button"
            className="ww-ghost"
            disabled={monthIdx >= months.length - 1}
            onClick={() => setMonthIdx((i) => Math.min(months.length - 1, i + 1))}
          >
            Month {monthIdx + 2} &rsaquo;
          </button>
        </div>
        <div
          ref={wrap}
          className="ws-cal-wrap"
          data-testid="calendar"
          role="group"
          aria-label={`Days of year ${year}`}
          onKeyDown={onKey}
        >
          {months.map((m, mi) => (
            <section
              key={m.month}
              className={`ws-cal-month${mi === monthIdx ? " is-current" : ""}`}
              data-month={m.month}
              style={{ borderLeftColor: SEASON_COLOURS[m.seasonId] }}
              aria-label={`Month ${m.month}`}
            >
              <h5>
                <b>Month {m.month}</b>
                <span className="ws-muted">
                  {" "}
                  · days {m.startDay}–{m.endDay} · {m.season.toLowerCase()}
                </span>
              </h5>
              <ol className="ws-cal">
                {m.days.map((d) => {
                  const mm = calIndex >= 0 ? d.moons[calIndex] : undefined;
                  const marks = marksOf(d);
                  const tag = tags.get(d.day);
                  const sel = d.day === date.day;
                  return (
                    <li
                      key={d.day}
                      data-day={d.day}
                      className={`${marks.includes("eclipse") ? "has-event" : ""}${d.shortHours ? " is-short" : ""}`}
                    >
                      <button
                        type="button"
                        data-day-btn={d.day}
                        className={sel ? "is-today" : undefined}
                        aria-current={sel ? "date" : undefined}
                        tabIndex={sel ? 0 : -1}
                        aria-label={dayLabel(d, mm?.phase, tag)}
                        title={dayLabel(d, mm?.phase, tag)}
                        onClick={() => pick(d.day)}
                      >
                        <span className="ws-cal-n">{d.day}</span>
                        {mm && (
                          <svg viewBox="-6 -6 12 12" width="12" height="12" aria-hidden="true">
                            <MoonDisc
                              r={5}
                              illuminated={mm.illuminated}
                              limbDeg={mm.cycle < 0.5 ? 90 : 270}
                              color={calMoon?.moon.color ?? "#e6e0cf"}
                              outline
                            />
                          </svg>
                        )}
                        <Dots marks={marks} />
                        {(tag || d.shortHours) && (
                          <span className="ws-cal-tag">{tag ?? `short, ${d.shortHours} h`}</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
        <p className="ws-hint">
          Each day shows the moon&rsquo;s phase at midday. Choose a day to set the sky to its noon.
          {!length.exact
            ? ` The year isn't a whole number of days, so each year starts about ${length.hours} ${length.hours === 1 ? "hour" : "hours"} later in the day. A culture's calendar will add a leap day every ${Math.max(1, Math.round(1 / frac))} years or so.`
            : ""}
        </p>
      </div>
    </div>
  );
}
