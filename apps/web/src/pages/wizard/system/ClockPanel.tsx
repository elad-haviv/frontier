/**
 * Stage 7 for the world being built: its cycles in plain words (day, year, seasons, the month of
 * each moon, the eclipse year), the surface map's twelve months against the sun's height, the
 * events to come (eclipses, moons meeting, comets, seasons) with a map of where an eclipse can be
 * seen, and the calendar of one year with the phase of a moon on every day. Nothing here is typed
 * in: it is all worked out from the orbits, so changing a moon or a planet changes it.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  type Clock,
  type EventKind,
  type SkyEvent,
  type SystemInputs,
  dateOf,
  dayWords,
  daySummary,
  eclipseZones,
  eventsBetween,
  hasSeasons,
  monthRows,
  moonLabel,
  seasonsOf,
  sunDiameterDeg,
  sunAt,
  yearCalendar,
} from "../../../wizard/system/index.ts";
import { Advanced } from "../Fields.tsx";
import { Fact } from "./Parts.tsx";
import { MoonDisc } from "./SkyView.tsx";
import { type SkyState, watchEvent } from "./SkyBlock.tsx";

const num = (v: number, digits = 1) =>
  v >= 1000 ? Math.round(v).toLocaleString("en-US") : v >= 100 ? v.toFixed(0) : v.toFixed(digits);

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

/** The coarse map of where an eclipse can be seen (a canvas: dark = not seen, bright = seen). */
function ZoneMap({
  clock,
  system,
  event,
}: {
  clock: Clock;
  system: SystemInputs;
  event: SkyEvent;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const grid = useMemo(() => eclipseZones(clock, system, event), [clock, system, event]);
  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const cell = 8;
    cv.width = grid.cols * cell;
    cv.height = grid.rows * cell;
    ctx.fillStyle = "#1c2430";
    ctx.fillRect(0, 0, cv.width, cv.height);
    for (let r = 0; r < grid.rows; r++) {
      for (let k = 0; k < grid.cols; k++) {
        const v = grid.data[r * grid.cols + k]!;
        if (v <= 0.005) continue;
        ctx.fillStyle = `rgba(255, ${Math.round(210 - 120 * v)}, ${Math.round(90 - 60 * v)}, ${0.25 + 0.75 * Math.min(1, v)})`;
        ctx.fillRect(k * cell, r * cell, cell, cell);
      }
    }
    ctx.strokeStyle = "rgba(255,255,255,0.25)";
    ctx.beginPath();
    ctx.moveTo(0, cv.height / 2);
    ctx.lineTo(cv.width, cv.height / 2);
    ctx.moveTo(cv.width / 2, 0);
    ctx.lineTo(cv.width / 2, cv.height);
    ctx.stroke();
  }, [grid]);
  const seen = grid.data.reduce((n, v) => n + (v > 0.005 ? 1 : 0), 0);
  return (
    <figure className="ws-zone" data-testid="eclipse-zones">
      <canvas
        ref={ref}
        role="img"
        aria-label={`Where the eclipse can be seen: about ${Math.round((seen / grid.data.length) * 100)} percent of the planet`}
      />
      <figcaption>
        Bright: where it can be seen at some time during the event (the whole planet, latitude up
        the page, longitude across). About {Math.round((seen / grid.data.length) * 100)}% of the
        planet sees something.
      </figcaption>
    </figure>
  );
}

export function ClockPanel({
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
  const today = useMemo(
    () => daySummary(clock, system, year, date.day, st.lat),
    [clock, system, year, date.day, st.lat],
  );
  const months = useMemo(() => monthRows(clock, st.lat), [clock, st.lat]);
  const seasons = useMemo(() => seasonsOf(clock), [clock]);
  const shown = events.slice(0, 60);
  const calMoon = clock.moons.find((m) => m.moon.id === moonId) ?? clock.moons[0] ?? null;
  const zoneEvent = zoneFor ? events.find((e) => e.id === zoneFor) : undefined;
  const sun = sunAt(clock, 0);
  const sunWide = sunDiameterDeg(clock.sources.primary.radiusSolar * 695700, sun.distAU);
  const calIndex = calMoon ? clock.moons.indexOf(calMoon) : -1;
  const newDays: number[] = [];
  const fullDays: number[] = [];
  calendar.forEach((d, i) => {
    const m = d.moons[calIndex];
    const prev = calendar[i - 1]?.moons[calIndex];
    if (!m || !prev) return;
    if (m.cycle < prev.cycle) newDays.push(d.day);
    if (prev.cycle < 0.5 && m.cycle >= 0.5) fullDays.push(d.day);
  });

  return (
    <div className="ws-panel" data-panel="clock">
      <h3>The clock of {hostLabel}</h3>
      <p className="ws-hint">
        Worked out from the orbits, never typed in: change a moon or a planet and everything here
        follows. Time starts at midnight at longitude 0 on day 1; the year starts where the surface
        map's month 1 does.
      </p>

      <dl className="ws-facts" aria-label="Cycles">
        <Fact k="Day">
          {clock.sunFixed
            ? `No days: one face always looks at the star (the stars turn once a year, ${num(clock.yearHours / 24)} Earth days)`
            : clock.dayHours > clock.yearHours
              ? `${num(clock.dayHours / clock.yearHours, 2)} years from one sunrise to the next`
              : `${num(clock.dayHours, 2)} hours from sunrise to sunrise (${num(clock.rotationHours, 2)} hours for one turn)`}
        </Fact>
        <Fact k="Year">
          {num(clock.yearDays, 2)} days = {num(clock.yearHours / 24, 1)} Earth days
          {clock.eccentricity > 0.02
            ? `; the orbit is oval, so distance changes by ${Math.round(clock.eccentricity * 200)}%`
            : ""}
        </Fact>
        <Fact k="Seasons">
          {hasSeasons(clock)
            ? `Tilt ${num(clock.tiltDeg)}°: the sun swings ${num(clock.tiltDeg)}° north and south of the equator`
            : clock.sunFixed
              ? "None: the sun does not move"
              : "None: no tilt"}
        </Fact>
        <Fact k="The star">Looks {sunWide.toFixed(2)}° wide here (our Sun from Earth: 0.53°)</Fact>
        {clock.moons.map((mc) => (
          <Fact key={mc.moon.id} k={`Month of ${moonLabel(system, mc.moon, hostLabel)}`}>
            {num(mc.synodicDays, 2)} days from new moon to new moon ({num(mc.monthsPerYear, 1)} a
            year); circles the planet in {num(mc.siderealHours / clock.dayHours, 2)} days
            {mc.facts.locked ? "; shows one face" : ""}
          </Fact>
        ))}
        {clock.moons.length > 0 && (
          <Fact k="Eclipse seasons">
            The sun passes a crossing point of the moon's path every{" "}
            {num(clock.moons[0]!.eclipseYearHours / clock.dayHours / 2, 0)} days; eclipses can only
            happen then
          </Fact>
        )}
      </dl>
      {clock.moons.length === 0 && (
        <p className="ws-hint">
          {hostLabel} has no moons yet: the calendar has only the day and the year. Add moons in
          stage 5 to see months and eclipses.
        </p>
      )}

      <h4>Seasons</h4>
      {hasSeasons(clock) ? (
        <table className="ws-table" aria-label="Seasons">
          <thead>
            <tr>
              <th scope="col">Starts</th>
              <th scope="col">Day</th>
              <th scope="col">Lasts</th>
            </tr>
          </thead>
          <tbody>
            {seasons.map((s) => (
              <tr key={s.id}>
                <th scope="row">{s.name}</th>
                <td>{s.day}</td>
                <td>{num(s.lengthDays, 0)} days</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="ws-hint">No seasons on this world.</p>
      )}
      <Advanced title="The surface map's twelve months">
        <p className="ws-hint">
          The month control on the surface map splits the year into twelve; this is the sun's height
          and the daylight at latitude {num(st.lat, 0)}° in each.
        </p>
        <table className="ws-table" aria-label="The surface map's months">
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">Days</th>
              <th scope="col">Sun</th>
              <th scope="col">Daylight</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month}>
                <th scope="row">
                  {m.month} <span className="ws-muted">{m.season}</span>
                </th>
                <td>
                  {m.startDay}–{m.endDay}
                </td>
                <td>{num(m.declinationDeg, 0)}°</td>
                <td>{clock.sunFixed ? "—" : `${num(m.daylightHours, 1)} h of 24`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Advanced>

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
                <ZoneMap clock={clock} system={system} event={e} />
              )}
            </li>
          ))}
        </ol>
      )}
      {events.length > shown.length && (
        <p className="ws-hint">
          {events.length - shown.length} more; choose a kind of event or a shorter span to see them.
        </p>
      )}

      <h4>Calendar of year {year}</h4>
      {calMoon ? (
        <>
          {clock.moons.length > 1 && (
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
          <p className="ws-hint" data-testid="moon-days">
            New moons fall on days {newDays.slice(0, 40).join(", ") || "none"}; full moons on days{" "}
            {fullDays.slice(0, 40).join(", ") || "none"}.
          </p>
        </>
      ) : null}
      <p className="ws-note" data-testid="day-summary">
        <b>{dayWords(date)}</b> ({today.season.toLowerCase()}
        {today.moons.length > 0
          ? `): ${today.moons.map((m) => `${m.label} ${m.phase.toLowerCase()} (${Math.round(m.illuminated * 100)}% lit)`).join("; ")}`
          : ")"}
        {today.events.length > 0 ? `. ${today.events.map((e) => e.title).join("; ")}.` : "."}
      </p>
      <p className="ws-hint">
        Each day shows the moon&rsquo;s phase at midday; a dot marks an event from the list above
        (hover a day for its name).
      </p>
      <ol className="ws-cal" aria-label={`Days of year ${year}`} data-testid="calendar">
        {calendar.map((d) => {
          const m = calIndex >= 0 ? d.moons[calIndex] : undefined;
          return (
            <li
              key={d.day}
              data-day={d.day}
              className={d.events.length > 0 ? "has-event" : undefined}
              title={`Day ${d.day}${m ? `: ${m.phase.toLowerCase()}` : ""}${d.events.length ? `. ${d.events.map((e) => e.title).join("; ")}` : ""}`}
            >
              <span className="ws-cal-n">{d.day}</span>
              {m && (
                <svg viewBox="-6 -6 12 12" width="12" height="12" aria-hidden="true">
                  <MoonDisc
                    r={5}
                    illuminated={m.illuminated}
                    limbDeg={m.cycle < 0.5 ? 90 : 270}
                    color={calMoon?.moon.color ?? "#e6e0cf"}
                  />
                </svg>
              )}
              {d.events.length > 0 && <i className="ws-cal-dot" aria-hidden="true" />}
            </li>
          );
        })}
      </ol>

      <p className="ws-hint ws-later" data-testid="clock-later">
        Coming later: constellations and the star map behind the sky, culture calendars with their
        own months and names, holidays tied to eclipses, planets meeting in the sky, planets
        crossing the sun (they need orbits tilted against each other), a path of totality drawn on
        the globe, and the sky's colour from the atmosphere.
      </p>
    </div>
  );
}
