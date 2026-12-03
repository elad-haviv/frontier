/**
 * The sky view with its controls: where you stand (latitude and longitude), which way you face or
 * what you look at close up, and the time control (years, days, hours, steps, play, and a jump to
 * the next or previous event). The state lives in the system screen so the clock's panel and the
 * moons diagram follow the same moment.
 */
import { Pause, Play } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../../components/ui/Icon.tsx";
import {
  type Clock,
  type EventKind,
  type SkyEvent,
  type SystemInputs,
  dateOf,
  dateWords,
  brightnessWords,
  compassWord,
  hoursOf,
  nextEclipseFrom,
  nextEvent,
  placeWords,
  planetSight,
  planetSkyName,
  ringWords,
  skyAt,
  skySummary,
  yearDayCount,
  yearLength,
} from "../../../wizard/system/index.ts";
import type { SkyField } from "../../../wizard/space/index.ts";
import { Check } from "../Fields.tsx";
import { Seg } from "../Seg.tsx";
import { NumberField } from "./Parts.tsx";
import { type Face, MoonDisc, SkyCloseUp, SkyPanorama } from "./SkyView.tsx";

export interface SkyState {
  hours: number;
  setHours: (h: number | ((h: number) => number)) => void;
  lat: number;
  setLat: (v: number) => void;
  lon: number;
  setLon: (v: number) => void;
  face: Face;
  setFace: (v: Face) => void;
  mode: "sky" | "close";
  setMode: (v: "sky" | "close") => void;
  target: string;
  setTarget: (v: string) => void;
  playing: boolean;
  setPlaying: (v: boolean | ((p: boolean) => boolean)) => void;
  speed: SpeedId;
  setSpeed: (v: SpeedId) => void;
  note: string;
  setNote: (v: string) => void;
}

export function useSkyState(): SkyState {
  const [hours, setHours] = useState(0);
  const [lat, setLat] = useState(45);
  const [lon, setLon] = useState(0);
  const [face, setFace] = useState<Face>("south");
  const [mode, setMode] = useState<"sky" | "close">("sky");
  const [target, setTarget] = useState("star");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<SpeedId>("hour");
  const [note, setNote] = useState("");
  return {
    hours,
    setHours,
    lat,
    setLat,
    lon,
    setLon,
    face,
    setFace,
    mode,
    setMode,
    target,
    setTarget,
    playing,
    setPlaying,
    speed,
    setSpeed,
    note,
    setNote,
  };
}

export const SPEEDS = [
  { id: "hour", text: "1 hour a second" },
  { id: "day", text: "1 day a second" },
  { id: "month", text: "1 month a second" },
  { id: "year", text: "1 year a second" },
] as const;
export type SpeedId = (typeof SPEEDS)[number]["id"];

const PLACES = [
  { id: "mid-n", text: "Middle latitudes, north (45°)", lat: 45 },
  { id: "equator", text: "Equator", lat: 0 },
  { id: "mid-s", text: "Middle latitudes, south (45°)", lat: -45 },
  { id: "arctic", text: "Far north (70°)", lat: 70 },
  { id: "pole", text: "North pole", lat: 90 },
] as const;

/** An eclipse is best watched close up: the sun for a solar one, the moon for a lunar one. */
export function watchEvent(st: SkyState, e: SkyEvent): void {
  if (e.kind === "solar-eclipse") {
    st.setMode("close");
    st.setTarget("star");
  } else if (e.kind === "lunar-eclipse" && e.moonId) {
    st.setMode("close");
    st.setTarget(e.moonId);
  }
}

export const JUMP_KINDS: { id: string; text: string; kinds: EventKind[] | "here" | null }[] = [
  { id: "any", text: "Any event", kinds: null },
  { id: "here", text: "An eclipse seen from here", kinds: "here" },
  { id: "solar", text: "Solar eclipse", kinds: ["solar-eclipse"] },
  { id: "lunar", text: "Lunar eclipse", kinds: ["lunar-eclipse"] },
  {
    id: "moons",
    text: "Moons meet or line up",
    kinds: ["occultation", "conjunction", "all-full", "all-new"],
  },
  { id: "comet", text: "Comet's return", kinds: ["comet"] },
  { id: "season", text: "Solstice or equinox", kinds: ["season"] },
];

/** Moving the time on while it plays, a second at a time (not when the system asks for less motion). */
export function useClockPlay(c: Clock | null, st: SkyState, reduced: boolean): void {
  const { playing, speed, setHours } = st;
  useEffect(() => {
    if (!playing || reduced || !c) return;
    const per =
      speed === "hour"
        ? c.dayHours / 24
        : speed === "day"
          ? c.dayHours
          : speed === "month"
            ? (c.moons[0]?.synodicHours ?? c.yearHours / 12)
            : c.yearHours;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setHours((h) => h + dt * per);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, reduced, speed, c, setHours]);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const TIME_STARTS = "Time starts at year 1, day 1";

export function TimeControl({
  clock,
  system,
  st,
  reduced,
}: {
  clock: Clock;
  system: SystemInputs;
  st: SkyState;
  reduced: boolean;
}) {
  const date = dateOf(clock, st.hours);
  const [kind, setKind] = useState("any");
  const firstMoon = clock.moons[0];
  const month = firstMoon?.synodicHours ?? clock.yearHours / 12;
  const monthTitle = firstMoon
    ? `One month of ${firstMoon.label} (${(month / clock.dayHours).toFixed(2)} days)`
    : `A twelfth of the year (${(month / clock.dayHours).toFixed(1)} days)`;
  const step = (h: number) => st.setHours((x) => Math.max(0, x + h));
  const setDate = (year: number, day: number, hour: number, minute: number) =>
    st.setHours(Math.max(0, hoursOf(clock, year, day, hour, minute)));
  const jump = (dir: 1 | -1) => {
    const def = JUMP_KINDS.find((k) => k.id === kind)!;
    let found: { title: string; hours: number; extra?: string; event: SkyEvent } | null = null;
    if (def.kinds === "here") {
      const e = nextEclipseFrom(clock, system, st.lat, st.lon, st.hours, dir, 200);
      if (e)
        found = {
          title: e.event.title,
          hours: e.hours,
          extra: `${Math.round(e.coverage * 100)}% seen from here`,
          event: e.event,
        };
    } else {
      const e: SkyEvent | null = nextEvent(
        clock,
        system,
        st.hours,
        dir,
        def.kinds ? new Set(def.kinds) : undefined,
      );
      if (e) found = { title: e.title, hours: e.hours, event: e };
    }
    if (!found) {
      st.setNote(
        dir === 1
          ? "No next event of that kind was found."
          : "Nothing earlier: time starts at year 1.",
      );
      return;
    }
    st.setHours(found.hours);
    st.setPlaying(false);
    watchEvent(st, found.event);
    st.setNote(
      `${found.title}, ${dateWords(dateOf(clock, found.hours))}${found.extra ? `. ${found.extra}.` : "."}`,
    );
  };
  const dayMax = yearDayCount(clock);
  const shortHours = yearLength(clock).hours;
  const frac24 = date.hour + date.minute / 60;
  const back = [
    ["−1 year", -clock.yearHours, "One year back"],
    ["−1 month", -month, monthTitle],
    ["−1 day", -clock.dayHours, "One day back"],
    ["−1 hour", -clock.dayHours / 24, "One hour back"],
  ] as const;
  const forward = [
    ["+1 hour", clock.dayHours / 24, "One hour on"],
    ["+1 day", clock.dayHours, "One day on"],
    ["+1 month", month, monthTitle],
    ["+1 year", clock.yearHours, "One year on"],
  ] as const;
  const stepGroup = (
    name: string,
    items: readonly (readonly [string, number, string])[],
    isBack: boolean,
  ) => (
    <div className="ws-step-row" role="group" aria-label={name}>
      {items.map(([label, h, title]) => {
        const blocked = isBack && st.hours + h < -1e-9;
        return (
          <button
            key={label}
            type="button"
            className="ww-ghost"
            disabled={blocked}
            title={blocked ? TIME_STARTS : title}
            onClick={() => step(h)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
  return (
    <div className="ws-time-block" role="group" aria-label="Time">
      <p className="ws-date" data-testid="sky-date" aria-live="off">
        <b>{dateWords(date)}</b>
        <span className="ws-muted">
          {" "}
          · a day is {clock.dayHours >= 100
            ? clock.dayHours.toFixed(0)
            : clock.dayHours.toFixed(2)}{" "}
          hours long
        </span>
      </p>
      <div className="ws-nums">
        <NumberField
          label="Year"
          value={date.year}
          min={1}
          max={100000}
          digits={6}
          onCommit={(v) => setDate(Math.round(v), date.day, date.hour, date.minute)}
        />
        <NumberField
          label="Day"
          value={date.day}
          min={1}
          max={dayMax}
          digits={6}
          onCommit={(v) => setDate(date.year, Math.round(v), date.hour, date.minute)}
        />
      </div>
      <label className="ws-time">
        <span>
          Day of the year{" "}
          <output>
            {date.day} of {dayMax}
            {date.day === dayMax && shortHours > 0
              ? ` (a short day, ${shortHours} ${shortHours === 1 ? "hour" : "hours"})`
              : ""}
          </output>
        </span>
        <input
          type="range"
          min={1}
          max={dayMax}
          step={1}
          value={clamp(date.day, 1, dayMax)}
          aria-label="Day of the year"
          onChange={(e) => setDate(date.year, Number(e.target.value), date.hour, date.minute)}
        />
      </label>
      <label className="ws-time">
        <span>
          Time of day{" "}
          <output>
            {String(date.hour).padStart(2, "0")}:{String(date.minute).padStart(2, "0")}
          </output>
        </span>
        <input
          type="range"
          min={0}
          max={23.75}
          step={0.25}
          value={Math.floor(frac24 * 4) / 4}
          aria-label="Time of day"
          onChange={(e) => {
            const v = Number(e.target.value);
            setDate(date.year, date.day, Math.floor(v), Math.round((v % 1) * 60));
          }}
        />
      </label>
      <div className="ws-steps" role="group" aria-label="Step the time">
        {stepGroup("Step back", back, true)}
        {stepGroup("Step forward", forward, false)}
      </div>
      <div className="ws-playrow">
        <div className="ws-strip" role="group" aria-label="Play">
          <button
            type="button"
            className="ww-icon ws-play"
            aria-label={st.playing ? "Pause time" : "Play time"}
            aria-pressed={st.playing}
            disabled={reduced}
            title={
              reduced
                ? "Motion is off because your system asks for less. Use the sliders."
                : undefined
            }
            onClick={() => st.setPlaying((p) => !p)}
          >
            <Icon icon={st.playing ? Pause : Play} size="sm" />
          </button>
          <label className="ws-speed">
            <span>Speed</span>
            <select value={st.speed} onChange={(e) => st.setSpeed(e.target.value as SpeedId)}>
              {SPEEDS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.text}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="ws-jump" role="group" aria-label="Jump to an event">
          <label className="ws-speed">
            <span>Jump to</span>
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              {JUMP_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.text}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="ww-ghost" onClick={() => jump(-1)}>
            <span aria-hidden="true">◀ </span>Earlier
          </button>
          <button
            type="button"
            className="ww-ghost"
            data-testid="next-event"
            onClick={() => jump(1)}
          >
            Later<span aria-hidden="true"> ▶</span>
          </button>
        </div>
      </div>
      <p className="ws-hint" role="status" data-testid="sky-note">
        {st.note}
      </p>
    </div>
  );
}

/** Text that follows a fast-changing value but changes at most once a second (for a live region). */
export function useThrottledText(text: string, ms = 1000): string {
  const [shown, setShown] = useState(text);
  const latest = useRef(text);
  const last = useRef(0);
  latest.current = text;
  useEffect(() => {
    const now = performance.now();
    if (now - last.current >= ms) {
      last.current = now;
      setShown(text);
      return;
    }
    const t = setTimeout(
      () => {
        last.current = performance.now();
        setShown(latest.current);
      },
      ms - (now - last.current),
    );
    return () => clearTimeout(t);
  }, [text, ms]);
  return shown;
}

const f1 = (v: number) => (Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1));

export function SkyBlock({
  clock,
  system,
  st,
  reduced,
  hostLabel,
  field = null,
  cultures = [],
  onEditSky,
  children,
}: {
  clock: Clock;
  system: SystemInputs;
  st: SkyState;
  reduced: boolean;
  hostLabel: string;
  /** The space level's star field; without one the sky has the old field of random stars. */
  field?: SkyField | null;
  /** The peoples whose constellations the field carries. */
  cultures?: { id: string; name: string }[];
  /** To the space level's sky chart, to draw the constellations. */
  onEditSky?: () => void;
  /** More under the sky (the events and the calendar), inside the same scroll so the picture stays put. */
  children?: ReactNode;
}) {
  const [lines, setLines] = useState(true);
  const [picked, setCultureId] = useState("home");
  // Only peoples that have constellations are offered; if the one picked has none (any more), the first that has.
  const cultureId = cultures.some((c) => c.id === picked) ? picked : (cultures[0]?.id ?? picked);
  const withLines = field?.constellations.some((k) => k.cultureId === cultureId) ?? false;
  const sky = useMemo(
    () =>
      skyAt(clock, system, st.lat, st.lon, st.hours, {
        field,
        cultureId: lines ? cultureId : null,
      }),
    [clock, system, st.lat, st.lon, st.hours, field, lines, cultureId],
  );
  const targets = [
    ...sky.suns.map((s) => ({ id: s.id, text: s.label })),
    ...sky.moons.map((m) => ({ id: m.id, text: m.label })),
  ];
  const target = targets.some((t) => t.id === st.target) ? st.target : "star";
  const phaseNote =
    sky.sunHidden > 0.01
      ? ` An eclipse: ${Math.round(sky.sunHidden * 100)}% of the sun is covered.`
      : "";
  const summary = useThrottledText(skySummary(dateOf(clock, st.hours), sky));
  const dir = (az: number) => `in the ${compassWord(az)}`;
  return (
    <div className="ws-sky-block">
      <div className="ws-sky-sticky">
        <div className="ws-sky-tools">
          <Seg
            label="Sky picture"
            items={[
              {
                id: "sky",
                text: "Whole sky",
                on: st.mode === "sky",
                onClick: () => st.setMode("sky"),
              },
              {
                id: "close",
                text: "Close-up",
                on: st.mode === "close",
                onClick: () => st.setMode("close"),
                title: "The sun and moons at their true size",
              },
            ]}
          />
          {st.mode === "sky" ? (
            <Seg
              label="Facing"
              items={(["north", "east", "south", "west"] as const).map((f) => ({
                id: f,
                text: f[0]!.toUpperCase() + f.slice(1),
                on: st.face === f,
                onClick: () => st.setFace(f),
              }))}
            />
          ) : (
            <label className="ws-speed">
              <span>Look at</span>
              <select value={target} onChange={(e) => st.setTarget(e.target.value)}>
                {targets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.text}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {field && field.constellations.length > 0 && st.mode === "sky" && (
          <div className="ws-sky-tools sp-sky-lines" data-testid="sky-lines">
            <Check label="Constellations" checked={lines} onChange={setLines} />
            {onEditSky && (
              <button type="button" className="ws-link" data-testid="edit-sky" onClick={onEditSky}>
                Edit the constellations in Space &rsaquo;
              </button>
            )}
            {cultures.length > 1 && (
              <label className="ws-speed">
                <span>Of</span>
                <select value={cultureId} onChange={(e) => setCultureId(e.target.value)}>
                  {cultures.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {lines && !withLines && <span className="ws-hint">This people has drawn none.</span>}
          </div>
        )}
        <div className="ws-sky-frame">
          {st.mode === "sky" ? (
            <SkyPanorama sky={sky} face={st.face} describedBy="ws-sky-list" />
          ) : (
            <SkyCloseUp sky={sky} targetId={target} describedBy="ws-sky-list" />
          )}
        </div>
        <p className="ws-sky-summary" data-testid="sky-summary" role="status" aria-live="polite">
          {summary}
        </p>
      </div>
      <TimeControl clock={clock} system={system} st={st} reduced={reduced} />
      <ul
        className="ws-sky-list"
        id="ws-sky-list"
        aria-label="What is in the sky"
        data-testid="sky-list"
      >
        <li>
          <b>{sky.suns.map((s) => s.label).join(" and ")}</b>:{" "}
          {sky.sunAlt > 0
            ? `${f1(sky.sunAlt)}° above the horizon`
            : `${f1(-sky.sunAlt)}° below the horizon`}
          {sky.sunAlt > 0 && sky.sunAlt < 6 ? ", low in the sky" : ""}; local solar time{" "}
          {String(Math.floor(sky.solarTime)).padStart(2, "0")}:
          {String(Math.floor((sky.solarTime % 1) * 60)).padStart(2, "0")}.{" "}
          {sky.suns[0] && `It looks ${sky.suns[0].diameterDeg.toFixed(2)}° wide.`}
          {phaseNote}
        </li>
        {sky.moons.map((m) => (
          <li key={m.id} data-moon={m.id}>
            <svg
              viewBox="-9 -9 18 18"
              width="18"
              height="18"
              aria-hidden="true"
              className="ws-glyph"
            >
              <MoonDisc r={8} illuminated={m.illuminated} limbDeg={m.limbDeg} color={m.color} />
            </svg>{" "}
            <b>{m.label}</b>: {m.phase.toLowerCase()}, {Math.round(m.illuminated * 100)}% lit,{" "}
            {m.alt > 0 ? `${f1(m.alt)}° up` : "below the horizon"}; it looks{" "}
            {m.diameterDeg.toFixed(2)}° wide.
            {m.shadowed > 0.02 ? ` In the planet's shadow (${Math.round(m.shadowed * 100)}%).` : ""}
          </li>
        ))}
        {sky.planets.map((p) => {
          const sight = planetSight(sky, p);
          if (sight === "lost") {
            return (
              <li key={p.id} data-sight="lost">
                <b>{planetSkyName(p.label)}</b>: up, but lost in the daylight.
              </li>
            );
          }
          if (sight !== "visible" && sight !== "daylight") return null;
          return (
            <li key={p.id} data-sight={sight}>
              <b>{planetSkyName(p.label)}</b> (a planet): {brightnessWords(p.magnitude)},{" "}
              {f1(p.alt)}° up {dir(p.az)}
              {sight === "daylight" ? "; it can be seen even in daylight" : ""}.
            </li>
          );
        })}
        {sky.comets.map((c) => (
          <li key={c.id}>
            <b>{c.label}</b>: a comet with a tail pointing away from the star.
          </li>
        ))}
        {sky.rings.length > 0 && (
          <li data-testid="sky-rings">
            <b>Rings</b>: {ringWords(sky)}.
          </li>
        )}
      </ul>
      <div className="ws-sky-place" role="group" aria-label={`Where you stand on ${hostLabel}`}>
        <label className="ws-speed">
          <span>Place</span>
          <select
            value={PLACES.find((p) => p.lat === st.lat)?.id ?? "custom"}
            onChange={(e) => {
              const p = PLACES.find((x) => x.id === e.target.value);
              if (p) st.setLat(p.lat);
            }}
          >
            {PLACES.every((p) => p.lat !== st.lat) && <option value="custom">Custom</option>}
            <optgroup label="Anywhere">
              {PLACES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.text}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <NumberField
          label="Latitude"
          unit="°"
          value={st.lat}
          min={-90}
          max={90}
          digits={4}
          onCommit={st.setLat}
        />
        <NumberField
          label="Longitude"
          unit="°"
          value={st.lon}
          min={-180}
          max={180}
          digits={4}
          onCommit={st.setLon}
        />
        <p className="ws-hint ws-place-line" data-testid="sky-place">
          Sky over {placeWords(st.lat, st.lon)}.
        </p>
      </div>
      {children}
    </div>
  );
}
