/**
 * Stage 7 for the world being built: its cycles in plain words (day, year, seasons, the month of
 * each moon, the eclipse year) and the surface map's twelve months against the sun's height. The
 * events to come and the calendar of one year are under the sky picture (ClockLists). Nothing
 * here is typed in: it is all worked out from the orbits, so changing a moon or a planet changes it.
 */
import { useMemo } from "react";
import {
  type Clock,
  type SystemInputs,
  eclipseSeasonWords,
  hasSeasons,
  monthRows,
  moonLabel,
  seasonLengths,
  seasonsOf,
  sunDiameterDeg,
  sunAt,
  yearLengthWords,
} from "../../../wizard/system/index.ts";
import { Advanced } from "../Fields.tsx";
import { Fact } from "./Parts.tsx";
import { type SkyState } from "./SkyBlock.tsx";

const num = (v: number, digits = 1) =>
  v >= 1000 ? Math.round(v).toLocaleString("en-US") : v >= 100 ? v.toFixed(0) : v.toFixed(digits);

export function ClockPanel({
  system,
  clock,
  st,
  hostLabel,
  onAddMoons,
}: {
  system: SystemInputs;
  clock: Clock;
  st: SkyState;
  hostLabel: string;
  /** Goes to the Moons stage with this world picked. */
  onAddMoons?: () => void;
}) {
  const months = useMemo(() => monthRows(clock, st.lat), [clock, st.lat]);
  const seasons = useMemo(() => seasonsOf(clock), [clock]);
  const lengths = useMemo(() => seasonLengths(clock, seasons), [clock, seasons]);
  const sun = sunAt(clock, 0);
  const sunWide = sunDiameterDeg(clock.sources.primary.radiusSolar * 695700, sun.distAU);
  const first = clock.moons[0];
  const eclipse = first ? eclipseSeasonWords(clock, first, system) : null;

  return (
    <div className="ws-panel" data-panel="clock">
      <h3>The clock of {hostLabel}</h3>
      {clock.moons.length === 0 && (
        <p className="ws-note" data-testid="clock-no-moons">
          No moons: there are no months, phases or eclipses.{" "}
          {onAddMoons ? (
            <button type="button" className="ws-link" onClick={onAddMoons}>
              Add moons
            </button>
          ) : (
            "Add moons in stage 5."
          )}
        </p>
      )}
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
          {yearLengthWords(clock)} ({num(clock.yearHours / 24, 1)} Earth days)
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
        {eclipse && (
          <Fact k={eclipse.head}>
            <span data-testid="eclipse-words" data-flat={eclipse.flat ? "true" : "false"}>
              {eclipse.text}
            </span>
          </Fact>
        )}
      </dl>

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
            {seasons.map((s, i) => (
              <tr key={s.id}>
                <th scope="row">{s.name}</th>
                <td>{s.day}</td>
                <td>{lengths[i]} days</td>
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

      <p className="ws-hint ws-later" data-testid="clock-later">
        Coming later: constellations and the star map behind the sky, culture calendars with their
        own months and names, holidays tied to eclipses, planets meeting in the sky, planets
        crossing the sun (they need orbits tilted against each other), a path of totality drawn on
        the globe, and the sky's colour from the atmosphere.
      </p>
    </div>
  );
}
