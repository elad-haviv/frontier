/**
 * Words for the sky view and the calendar (pure): where something is, how bright a planet is, what
 * the rings look like from a latitude, what is visible by day, and the one-line summary under the
 * picture. The picture and the list under it both use these, so they say the same thing.
 */
import type { ClockDate } from "./clock.ts";
import type { CalendarDay, EventKind, SkyPlanet, SkyView } from "./clock.ts";

const POINTS = [
  "north",
  "north-east",
  "east",
  "south-east",
  "south",
  "south-west",
  "west",
  "north-west",
] as const;

/** One of eight compass points for an azimuth (0 north, 90 east). */
export function compassWord(az: number): string {
  return POINTS[Math.round((((az % 360) + 360) % 360) / 45) % 8]!;
}

/** How bright a planet is, in words ("brighter than any star"). Smaller magnitudes are brighter. */
export function brightnessWords(mag: number): string {
  if (mag < -3) return "brilliant, brighter than anything but the moons";
  if (mag < -1) return "brighter than any star";
  if (mag < 1) return "as bright as the brightest stars";
  if (mag < 3) return "an ordinary star";
  return "faint";
}

/** A planet's name for the sky: its own name, or "planet f" while it is only a letter. */
export function planetSkyName(label: string): string {
  return /^[a-z0-9]{1,2}$/i.test(label) ? `planet ${label}` : label;
}

export type PlanetSight = "visible" | "daylight" | "lost" | "down" | "faint";

/**
 * Whether a planet can be seen now. By day (sun above -6 degrees) only the brightest (magnitude
 * below -3.5) show; the others are up but lost in the light. At night a planet shows from magnitude 3.
 */
export function planetSight(sky: Pick<SkyView, "sunAlt">, p: SkyPlanet): PlanetSight {
  if (p.alt <= 0) return "down";
  if (sky.sunAlt > -6) return p.magnitude < -3.5 ? "daylight" : p.magnitude < 3 ? "lost" : "faint";
  return p.magnitude < 3 ? "visible" : "faint";
}

/** The rings, by latitude: edge-on at the equator, an arch in the sky of the other side otherwise. */
export function ringWords(sky: Pick<SkyView, "rings" | "latDeg">): string {
  const up = sky.rings.some((r) => r.outer.some(Boolean));
  if (Math.abs(sky.latDeg) < 1 && up) {
    return "seen edge-on, a thin bright line from east to west straight overhead";
  }
  if (!up) return "not visible from this latitude";
  return sky.latDeg > 0 ? "an arch across the southern sky" : "an arch across the northern sky";
}

/** The one line under the picture: date, sun, the nearest moon, an eclipse. */
export function skySummary(date: ClockDate, sky: SkyView): string {
  const t = `${String(date.hour).padStart(2, "0")}:${String(date.minute).padStart(2, "0")}`;
  const parts = [
    `Day ${date.day}, ${t}`,
    sky.sunAlt > 0 ? `sun ${Math.round(sky.sunAlt)}° up` : "sun below the horizon",
  ];
  const m = sky.moons.find((x) => x.alt > 0) ?? sky.moons[0];
  if (m) {
    parts.push(`${m.label} ${m.phase.toLowerCase()}, ${m.diameterDeg.toFixed(2)}° wide`);
  }
  if (sky.sunHidden > 0.01) parts.push(`${Math.round(sky.sunHidden * 100)}% eclipse`);
  return parts.join(" · ");
}

export type DayMark = "eclipse" | "comet" | "meet" | "season";

export const DAY_MARK_NAMES: Record<DayMark, string> = {
  eclipse: "eclipse",
  comet: "comet",
  meet: "moons meet",
  season: "season begins",
};

/** Which mark an event leaves on a calendar day (closest and farthest from the star leaves none). */
export function markOf(kind: EventKind): DayMark | null {
  switch (kind) {
    case "solar-eclipse":
    case "lunar-eclipse":
      return "eclipse";
    case "comet":
      return "comet";
    case "occultation":
    case "conjunction":
    case "all-full":
    case "all-new":
      return "meet";
    case "season":
      return "season";
    default:
      return null;
  }
}

/** The marks on a day, each kind once, in a fixed order. */
export function marksOf(day: Pick<CalendarDay, "events">): DayMark[] {
  const have = new Set<DayMark>();
  for (const e of day.events) {
    const m = markOf(e.kind);
    if (m) have.add(m);
  }
  return (["eclipse", "comet", "meet", "season"] as const).filter((m) => have.has(m));
}

/** The days a moon is new and full over a year (the first day of each, found from the cycle), and the next full moon after a day. */
export function moonDayStats(
  calendar: readonly CalendarDay[],
  moonIndex: number,
  afterDay: number,
): { newDays: number[]; fullDays: number[]; nextFull: number | null } {
  const newDays: number[] = [];
  const fullDays: number[] = [];
  calendar.forEach((d, i) => {
    const m = d.moons[moonIndex];
    const prev = calendar[i - 1]?.moons[moonIndex];
    if (!m || !prev) return;
    if (m.cycle < prev.cycle) newDays.push(d.day);
    if (prev.cycle < 0.5 && m.cycle >= 0.5) fullDays.push(d.day);
  });
  const nextFull = fullDays.find((d) => d > afterDay) ?? fullDays[0] ?? null;
  return { newDays, fullDays, nextFull };
}

/** "28°N, 14°E". */
export function placeWords(latDeg: number, lonDeg: number): string {
  const f = (v: number) => (Math.abs(v) >= 10 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(1));
  return `${f(latDeg)}°${latDeg < 0 ? "S" : "N"}, ${f(lonDeg)}°${lonDeg < 0 ? "W" : "E"}`;
}
