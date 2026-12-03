/**
 * The celestial clock (spec stage 7): day, year, seasons, the phases of every moon, eclipses and
 * meetings of moons, the returns of comets, all worked out for one planet from the system's
 * orbits (Kepler's laws, analytic, no simulation). Pure and deterministic.
 *
 * Frame and conventions (chosen so it agrees with the climate stage and the surface map's month
 * control, which count the year from 1 January with the sun's declination
 * sin(d) = sin(tilt) sin(2 pi (f - 0.22)) and the closest point to the star at f = 0.01):
 *  - Time is hours since the start of year 1. A year is the planet's orbital period.
 *  - f is the fraction of the year. The planet is at its closest point to the star at f = 0.01.
 *    The sun's ecliptic longitude is the planet's true anomaly plus -75.6 degrees (0.01 - 0.22 of
 *    a turn), so with a round orbit the sun's declination is exactly the climate stage's.
 *  - Directions are in the ecliptic frame of the planet's own orbit: x toward longitude 0, z the
 *    orbit's north. The spin axis is tilted by the axial tilt toward +y (north pole N = (0, sin
 *    tilt, cos tilt)), so the sun's longitude 90 degrees is the northern summer solstice.
 *  - The planet's rotation period is the card's day (sidereal). The calendar day is the solar
 *    day: one sunrise to the next, a little longer than the rotation for a world that turns the
 *    way it orbits. A tidally locked world has no days: its calendar day is its rotation (its
 *    year), the sun stays where it is.
 *  - At time 0 it is midnight at longitude 0.
 *  - A moon's orbit is tilted by its inclination to the planet's orbit, goes round at Kepler's
 *    rate, and its nodes slide back at the rate the star's pull gives (3/4 n_planet^2 / n_moon
 *    times cos i; 18 years for our Moon). Its distance follows its eccentricity; its direction
 *    uses the mean longitude (a small simplification).
 *  - Eclipses: a solar eclipse is seen from somewhere when the moon and sun are closer, from the
 *    planet's centre, than their two radii plus the moon's parallax; it is central when closer than
 *    the parallax alone (total if the moon looks bigger than the sun, otherwise ring-shaped).
 *    A lunar eclipse is the moon inside the planet's shadow (umbra and penumbra from the same
 *    angles).
 */
import { type Rng, makeRng } from "../core/util.ts";
import { derivePlanet, deriveSources } from "./derive.ts";
import {
  AU_KM,
  DEG,
  R_SUN_KM,
  type Vec3,
  angleBetween,
  anomalyAt,
  cross,
  dot,
  meanFromTrue,
  norm,
  scale,
  sub,
  unit,
  wrap180,
  wrap360,
} from "./kepler.ts";
import { hostFacts, deriveMoon, eclipseRegime, moonLabel } from "./moons.ts";
import { type MoonFacts } from "./moons.ts";
import type { MoonBody, PlanetBody, SystemInputs } from "./schema.ts";
import type { SystemSources } from "./derive.ts";
import type { SkyField } from "../space/sky.ts";
import { cometReturns, deriveComet } from "./smallBodies.ts";

/** Fraction of the year (from 1 January) at which the planet is closest to its star. */
export const PERIHELION_F = 0.01;
/** The sun's ecliptic longitude at the closest point, degrees (so declination matches the climate stage). */
export const PERI_LONGITUDE_DEG = (PERIHELION_F - 0.22) * 360;
const TAU = 2 * Math.PI;

export interface MoonCycle {
  moon: MoonBody;
  /** Its name, or "<planet> I" while it has none. */
  label: string;
  facts: MoonFacts;
  /** Hours for one trip round the planet against the stars. */
  siderealHours: number;
  /** Hours from new moon to new moon. */
  synodicHours: number;
  /** The same in the planet's days. */
  synodicDays: number;
  monthsPerYear: number;
  /** Degrees a day that the nodes slide back (the orbit's crossing points). */
  nodeRateDegPerHour: number;
  /** Hours between the sun passing one node and the next time round (the eclipse year). */
  eclipseYearHours: number;
}

export interface Clock {
  hostId: string;
  planet: PlanetBody;
  tiltDeg: number;
  /** +1 turns the way the planet orbits (the sun rises in the east), -1 the other way. */
  spin: 1 | -1;
  eccentricity: number;
  yearHours: number;
  /** Time for one turn against the stars, hours. */
  rotationHours: number;
  /** Sunrise to sunrise, hours (the rotation when locked). */
  dayHours: number;
  /** The sun stays in one place in the sky (tidally locked). */
  sunFixed: boolean;
  /** Days (calendar days) in a year; may be fractional. */
  yearDays: number;
  radiusKm: number;
  /** The planet's mean distance from the star, AU. */
  semiMajorAU: number;
  sources: SystemSources;
  moons: MoonCycle[];
  /** The north pole and the equator's axes, in the ecliptic frame. */
  pole: Vec3;
  e1: Vec3;
  e2: Vec3;
  /** Rotation angle at time zero so it is midnight at longitude 0. */
  theta0: number;
  /** Where the other planets and the second star are at time zero: years to add to the clock's time for the orbit picture. */
  viewOffsetYears: number;
  seed: number;
}

export function deriveClock(
  system: SystemInputs,
  hostId = system.hostId,
  seed = 1,
  hostLabel = "",
): Clock | null {
  const sources = deriveSources(system);
  const host = hostFacts(system, hostId, sources);
  if (!host) return null;
  const f = host.facts;
  const planet = host.planet;
  const yearHours = f.periodYears * 365.25 * 24;
  const rotationHours = f.dayHours;
  const spin: 1 | -1 = planet.spin === "retrograde" ? -1 : 1;
  const sunFixed = f.lock.state === "locked";
  const inv = Math.abs(1 / rotationHours - spin / yearHours);
  const dayHours = sunFixed || inv < 1e-12 ? rotationHours : 1 / inv;
  // A locked world has no seasons (the climate stage takes its tilt as 0 too).
  const tiltDeg = sunFixed ? 0 : planet.axialTiltDeg;
  const tilt = tiltDeg * DEG;
  const pole: Vec3 = [0, Math.sin(tilt), Math.cos(tilt)];
  const x: Vec3 = [1, 0, 0];
  const e1 = unit(sub(x, scale(pole, dot(x, pole))));
  const e2 = cross(pole, e1);
  const clock: Clock = {
    hostId,
    planet,
    tiltDeg,
    spin,
    eccentricity: planet.eccentricity,
    yearHours,
    rotationHours,
    dayHours,
    sunFixed,
    yearDays: yearHours / dayHours,
    radiusKm: host.radiusKm,
    semiMajorAU: planet.semiMajorAU,
    sources,
    moons: [],
    pole,
    e1,
    e2,
    theta0: 0,
    viewOffsetYears: 0,
    seed,
  };
  // Midnight at longitude 0 at time zero.
  const s0 = sunAt(clock, 0).dir;
  const lonSub = Math.atan2(dot(s0, e2), dot(s0, e1));
  clock.theta0 = lonSub + Math.PI;
  clock.viewOffsetYears = ((-PERIHELION_F * 360 - planet.phaseDeg) / 360) * f.periodYears;

  const nP = TAU / yearHours;
  for (const moon of system.moons.filter((m) => m.hostId === hostId)) {
    const facts = deriveMoon(system, moon, sources);
    if (!facts) continue;
    const siderealHours = facts.periodDays * 24;
    const nM = TAU / siderealHours;
    const retro = moon.inclinationDeg > 90;
    const synodicHours = 1 / Math.abs(1 / siderealHours - (retro ? -1 : 1) / yearHours);
    const rate = 0.75 * ((nP * nP) / nM) * Math.cos(moon.inclinationDeg * DEG); // rad/hour, nodes slide back when positive
    const nodeRateDegPerHour = rate / DEG;
    const eclipseYearHours = 360 / Math.abs(360 / yearHours + nodeRateDegPerHour);
    clock.moons.push({
      moon,
      label: moonLabel(system, moon, hostLabel || planet.name || "The planet"),
      facts,
      siderealHours,
      synodicHours,
      synodicDays: synodicHours / dayHours,
      monthsPerYear: yearHours / synodicHours,
      nodeRateDegPerHour,
      eclipseYearHours,
    });
  }
  return clock;
}

// ---- Dates ---------------------------------------------------------------------------------------------------------

export interface ClockDate {
  year: number;
  /** 1-based day of the year. */
  day: number;
  /** Time of day on a 24-part day (the world's own day split in 24). */
  hour: number;
  minute: number;
}

export function dateOf(c: Clock, hours: number): ClockDate {
  const y = Math.floor(hours / c.yearHours);
  const inYear = hours - y * c.yearHours;
  const d = Math.floor(inYear / c.dayHours);
  const frac = (inYear - d * c.dayHours) / c.dayHours;
  const totalMin = Math.min(24 * 60 - 1, Math.floor(frac * 24 * 60));
  return { year: y + 1, day: d + 1, hour: Math.floor(totalMin / 60), minute: totalMin % 60 };
}

export function hoursOf(c: Clock, year: number, day: number, hour = 0, minute = 0): number {
  return (
    (year - 1) * c.yearHours + (day - 1) * c.dayHours + ((hour + minute / 60) / 24) * c.dayHours
  );
}

export const dateWords = (d: ClockDate): string =>
  `Year ${d.year}, day ${d.day}, ${String(d.hour).padStart(2, "0")}:${String(d.minute).padStart(2, "0")}`;

export const dayWords = (d: ClockDate): string => `Year ${d.year}, day ${d.day}`;

// ---- The sun and the seasons ---------------------------------------------------------------------------------------

export interface SunFacts {
  /** Ecliptic longitude of the sun seen from the planet, radians. */
  lon: number;
  distAU: number;
  dir: Vec3;
}

export function sunAt(c: Clock, hours: number): SunFacts {
  const f = hours / c.yearHours;
  const { nu, r } = anomalyAt(TAU * (f - PERIHELION_F), c.eccentricity);
  const lon = nu + PERI_LONGITUDE_DEG * DEG;
  return { lon, distAU: c.semiMajorAU * r, dir: [Math.cos(lon), Math.sin(lon), 0] };
}

/** The sun's declination (degrees) at a time: how far north or south of the equator it stands. */
export function sunDeclinationDeg(c: Clock, hours: number): number {
  return Math.asin(Math.max(-1, Math.min(1, dot(sunAt(c, hours).dir, c.pole)))) / DEG;
}

export const sunDiameterDeg = (radiusKm: number, distAU: number): number =>
  (2 * Math.asin(Math.min(1, radiusKm / (distAU * AU_KM))) * 180) / Math.PI;

export interface SeasonPoint {
  id: "spring" | "summer" | "autumn" | "winter";
  /** Names for the northern hemisphere's point (the southern one has the opposite season). */
  name: string;
  longitudeDeg: number;
  /** Fraction of the year (0 to 1) when the sun is there. */
  f: number;
  day: number;
  /** Days until the next point. */
  lengthDays: number;
}

/** Equinoxes and solstices in order of the year, and how long each season lasts (the orbit's shape makes them unequal). */
export function seasonsOf(c: Clock): SeasonPoint[] {
  const defs: { id: SeasonPoint["id"]; name: string; lon: number }[] = [
    { id: "spring", name: "Northern spring equinox", lon: 0 },
    { id: "summer", name: "Northern summer solstice", lon: 90 },
    { id: "autumn", name: "Northern autumn equinox", lon: 180 },
    { id: "winter", name: "Northern winter solstice", lon: 270 },
  ];
  const pts = defs.map((d) => {
    const nu = (d.lon - PERI_LONGITUDE_DEG) * DEG;
    const m = meanFromTrue(nu, c.eccentricity);
    const f = (((PERIHELION_F + m / TAU) % 1) + 1) % 1;
    return { ...d, f };
  });
  pts.sort((a, b) => a.f - b.f);
  return pts.map((p, i) => {
    const next = pts[(i + 1) % pts.length]!;
    const gap = (next.f - p.f + 1) % 1 || 1;
    return {
      id: p.id,
      name: p.name,
      longitudeDeg: p.lon,
      f: p.f,
      day: Math.floor(p.f * c.yearDays) + 1,
      lengthDays: gap * c.yearDays,
    };
  });
}

/** True when the planet has seasons at all (a tilt, and a sun that moves). */
export const hasSeasons = (c: Clock): boolean => c.tiltDeg % 180 > 0.5 && !c.sunFixed;

// ---- Moons ----------------------------------------------------------------------------------------------------------

export const PHASE_NAMES = [
  "New",
  "Waxing crescent",
  "First quarter",
  "Waxing gibbous",
  "Full",
  "Waning gibbous",
  "Last quarter",
  "Waning crescent",
] as const;

/** The name of a point in a moon's cycle (0 new, 0.5 full). */
export function phaseName(cycle: number): string {
  const c = ((cycle % 1) + 1) % 1;
  if (c < 0.03 || c >= 0.97) return "New";
  if (c < 0.22) return "Waxing crescent";
  if (c < 0.28) return "First quarter";
  if (c < 0.47) return "Waxing gibbous";
  if (c < 0.53) return "Full";
  if (c < 0.72) return "Waning gibbous";
  if (c < 0.78) return "Last quarter";
  return "Waning crescent";
}

export interface MoonState {
  id: string;
  /** Unit direction from the planet's centre, and the distance. */
  dir: Vec3;
  distKm: number;
  lonDeg: number;
  latDeg: number;
  /** Angle between moon and sun seen from the planet, degrees. */
  elongationDeg: number;
  /** Fraction of the disc that is lit. */
  illuminated: number;
  /** Position in the cycle: 0 new, 0.25 first quarter, 0.5 full. */
  cycle: number;
  phase: string;
  angularDiameterDeg: number;
}

export function moonAt(
  c: Clock,
  mc: MoonCycle,
  hours: number,
  sun: SunFacts = sunAt(c, hours),
): MoonState {
  const m = mc.moon;
  const inc = m.inclinationDeg * DEG;
  const L = (m.phaseDeg + (360 * hours) / mc.siderealHours) * DEG;
  const node = (m.nodeDeg - mc.nodeRateDegPerHour * hours) * DEG;
  const u = L - node;
  const lat = Math.asin(Math.sin(inc) * Math.sin(u));
  const lon = node + Math.atan2(Math.cos(inc) * Math.sin(u), Math.cos(u));
  const dir: Vec3 = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  const distKm = m.semiMajorKm * anomalyAt(L, m.eccentricity).r;
  const elong = angleBetween(dir, sun.dir);
  const retro = m.inclinationDeg > 90;
  const d = wrap360((lon - sun.lon) / DEG);
  const cycle = (retro ? wrap360(-d) : d) / 360;
  return {
    id: m.id,
    dir,
    distKm,
    lonDeg: wrap360(lon / DEG),
    latDeg: lat / DEG,
    elongationDeg: elong / DEG,
    illuminated: (1 - Math.cos(elong)) / 2,
    cycle,
    phase: phaseName(cycle),
    angularDiameterDeg: (2 * Math.asin(Math.min(1, m.radiusKm / distKm)) * 180) / Math.PI,
  };
}

// ---- Events --------------------------------------------------------------------------------------------------------------

export type EventKind =
  | "solar-eclipse"
  | "lunar-eclipse"
  | "occultation"
  | "conjunction"
  | "all-full"
  | "all-new"
  | "comet"
  | "season"
  | "perihelion";

export interface SkyEvent {
  id: string;
  kind: EventKind;
  hours: number;
  title: string;
  detail: string;
  moonId?: string;
  /** For eclipses: "total", "annular", "partial" or "penumbral". */
  type?: string;
  /** For eclipses: how much of the sun or the moon is covered at best (0 to 1, above 1 total). */
  magnitude?: number;
}

export const EVENT_KIND_NAMES: Record<EventKind, string> = {
  "solar-eclipse": "Solar eclipse",
  "lunar-eclipse": "Lunar eclipse",
  occultation: "One moon hides another",
  conjunction: "Moons meet",
  "all-full": "Every moon full",
  "all-new": "Every moon new",
  comet: "Comet",
  season: "Season",
  perihelion: "Closest and farthest from the star",
};

/** The most a scan returns, so a long span with a very short month cannot run away. */
const MAX_EVENTS = 400;

const angRadius = (radiusKm: number, distKm: number) => Math.asin(Math.min(1, radiusKm / distKm));

function sunRadiusKm(c: Clock): number {
  return c.sources.primary.radiusSolar * R_SUN_KM;
}

/** The two angles of a syzygy at one moment: separation between moon and sun (or its opposite), and what an eclipse needs. */
function eclipseGeometry(c: Clock, mc: MoonCycle, hours: number) {
  const sun = sunAt(c, hours);
  const ms = moonAt(c, mc, hours, sun);
  const s = angRadius(sunRadiusKm(c), sun.distAU * AU_KM);
  const mAng = angRadius(mc.moon.radiusKm, ms.distKm);
  const parallax = Math.asin(Math.min(1, c.radiusKm / ms.distKm));
  const sunPar = Math.asin(Math.min(1, c.radiusKm / (sun.distAU * AU_KM)));
  const sepSun = angleBetween(ms.dir, sun.dir);
  const anti: Vec3 = [-sun.dir[0], -sun.dir[1], -sun.dir[2]];
  const sepAnti = angleBetween(ms.dir, anti);
  return { sun, ms, s, mAng, parallax, sunPar, sepSun, sepAnti };
}

/** The time near `t0` (within `halfSpan` hours) where `f` is smallest (golden-section search). */
function minimise(f: (t: number) => number, t0: number, halfSpan: number): number {
  let a = t0 - halfSpan;
  let b = t0 + halfSpan;
  const g = (Math.sqrt(5) - 1) / 2;
  let x1 = b - g * (b - a);
  let x2 = a + g * (b - a);
  let f1 = f(x1);
  let f2 = f(x2);
  for (let i = 0; i < 40; i++) {
    if (f1 < f2) {
      b = x2;
      x2 = x1;
      f2 = f1;
      x1 = b - g * (b - a);
      f1 = f(x1);
    } else {
      a = x1;
      x1 = x2;
      f1 = f2;
      x2 = a + g * (b - a);
      f2 = f(x2);
    }
  }
  return (a + b) / 2;
}

/** Eclipses of one moon between two times (hours), in time order. */
export function findEclipses(
  c: Clock,
  mc: MoonCycle,
  fromHours: number,
  toHours: number,
): SkyEvent[] {
  const out: SkyEvent[] = [];
  const syn = mc.synodicHours;
  const to = Math.min(toHours, fromHours + 8000 * syn);
  const step = syn / 72;
  const label = mc.label;
  for (const target of [0, 180]) {
    const dev = (t: number) => {
      const st = sunAt(c, t);
      const ms = moonAt(c, mc, t, st);
      const retro = mc.moon.inclinationDeg > 90;
      const d = wrap360((ms.lonDeg - st.lon / DEG) * (retro ? -1 : 1));
      return wrap180(d - target);
    };
    let t = fromHours;
    let prev = dev(t);
    while (t < to && out.length < MAX_EVENTS) {
      const nt = t + step;
      const cur = dev(nt);
      if (prev < 0 && cur >= 0 && Math.abs(prev) < 90 && Math.abs(cur) < 90) {
        // The moment of the new or full moon, then the moment of least separation near it.
        let lo = t;
        let hi = nt;
        for (let i = 0; i < 40; i++) {
          const mid = (lo + hi) / 2;
          if (dev(mid) < 0) lo = mid;
          else hi = mid;
        }
        const root = (lo + hi) / 2;
        const sep =
          target === 0
            ? (x: number) => eclipseGeometry(c, mc, x).sepSun
            : (x: number) => eclipseGeometry(c, mc, x).sepAnti;
        const best = minimise(sep, root, Math.min(syn / 24, 30));
        const g = eclipseGeometry(c, mc, best);
        if (target === 0) {
          const edge = g.s + g.mAng + g.parallax - g.sunPar;
          if (g.sepSun < edge) {
            const central = g.sepSun < g.parallax - g.sunPar;
            const type = central ? (g.mAng >= g.s ? "total" : "annular") : "partial";
            const magnitude = central
              ? g.mAng / g.s
              : Math.max(0, (g.s + g.mAng - (g.sepSun - g.parallax + g.sunPar)) / (2 * g.s));
            out.push({
              id: `solar:${mc.moon.id}:${best.toFixed(2)}`,
              kind: "solar-eclipse",
              hours: best,
              moonId: mc.moon.id,
              type,
              magnitude,
              title: `${type[0]!.toUpperCase()}${type.slice(1)} solar eclipse (${label})`,
              detail:
                type === "total"
                  ? `${label} hides the whole sun along a track across the planet; the rest of the visible zone sees a partial eclipse.`
                  : type === "annular"
                    ? `${label} looks smaller than the sun and leaves a bright ring of it.`
                    : `${label} covers part of the sun, seen from near the poles of its shadow.`,
            });
          }
        } else {
          const umbra = g.parallax + g.sunPar - g.s;
          const pen = g.parallax + g.sunPar + g.s;
          if (g.sepAnti < pen + g.mAng) {
            const type =
              umbra > 0 && g.sepAnti < umbra - g.mAng
                ? "total"
                : umbra > 0 && g.sepAnti < umbra + g.mAng
                  ? "partial"
                  : "penumbral";
            const magnitude = umbra > 0 ? (umbra + g.mAng - g.sepAnti) / (2 * g.mAng) : 0;
            out.push({
              id: `lunar:${mc.moon.id}:${best.toFixed(2)}`,
              kind: "lunar-eclipse",
              hours: best,
              moonId: mc.moon.id,
              type,
              magnitude: Math.max(0, magnitude),
              title: `${type[0]!.toUpperCase()}${type.slice(1)} lunar eclipse (${label})`,
              detail:
                type === "penumbral"
                  ? `${label} only dims a little in the planet's faint outer shadow.`
                  : `${label} moves into the planet's shadow and is ${type === "total" ? "wholly darkened" : "partly darkened"}; everyone on the night side sees it.`,
            });
          }
        }
      }
      prev = cur;
      t = nt;
    }
  }
  return out;
}

/** Meetings of two moons in the sky, and one hiding the other. */
export function findMeetings(
  c: Clock,
  a: MoonCycle,
  b: MoonCycle,
  fromHours: number,
  toHours: number,
): SkyEvent[] {
  const out: SkyEvent[] = [];
  const sep = (t: number) => angleBetween(moonAt(c, a, t).dir, moonAt(c, b, t).dir);
  const step = Math.min(a.siderealHours, b.siderealHours) / 48;
  const to = Math.min(toHours, fromHours + 20000 * step);
  const la = a.label;
  const lb = b.label;
  let t = fromHours;
  let s0 = sep(t - step);
  let s1 = sep(t);
  while (t < to && out.length < MAX_EVENTS) {
    const s2 = sep(t + step);
    if (s1 <= s0 && s1 < s2) {
      const best = minimise(sep, t, step);
      const d = sep(best);
      const ma = moonAt(c, a, best);
      const mb = moonAt(c, b, best);
      const ra = angRadius(a.moon.radiusKm, ma.distKm);
      const rb = angRadius(b.moon.radiusKm, mb.distKm);
      if (d < ra + rb) {
        const front = ma.distKm < mb.distKm ? la : lb;
        const back = front === la ? lb : la;
        out.push({
          id: `occ:${a.moon.id}:${b.moon.id}:${best.toFixed(2)}`,
          kind: "occultation",
          hours: best,
          title: `${front} passes in front of ${back}`,
          detail: `From the planet, ${front} covers ${d < Math.abs(ra - rb) ? "all" : "part"} of ${back}.`,
        });
      } else if (d < 1 * DEG) {
        out.push({
          id: `conj:${a.moon.id}:${b.moon.id}:${best.toFixed(2)}`,
          kind: "conjunction",
          hours: best,
          title: `${la} and ${lb} side by side`,
          detail: `They come within ${((d / DEG) * 60).toFixed(0)} arc-minutes of each other.`,
        });
      }
    }
    s0 = s1;
    s1 = s2;
    t += step;
  }
  return out;
}

/** The nights when every moon is full (or every one is new), for a planet with two or more moons. */
export function findAlignments(
  c: Clock,
  fromHours: number,
  toHours: number,
  toleranceDeg = 15,
): SkyEvent[] {
  if (c.moons.length < 2) return [];
  const out: SkyEvent[] = [];
  const minSyn = Math.min(...c.moons.map((m) => m.synodicHours));
  const step = minSyn / 36;
  const to = Math.min(toHours, fromHours + 400000 * step);
  const worst = (t: number, target: number): number => {
    const st = sunAt(c, t);
    let w = 0;
    for (const mc of c.moons) {
      const ms = moonAt(c, mc, t, st);
      w = Math.max(w, Math.abs(wrap180(ms.cycle * 360 - target)));
    }
    return w;
  };
  for (const [kind, target] of [
    ["all-full", 180],
    ["all-new", 0],
  ] as const) {
    let t = fromHours;
    let run: { t: number; w: number } | null = null;
    while (t <= to + step && out.length < MAX_EVENTS) {
      const w = worst(t, target);
      if (w <= toleranceDeg) {
        if (!run || w < run.w) run = { t, w };
      } else if (run) {
        const best = minimise((x) => worst(x, target), run.t, step);
        out.push({
          id: `${kind}:${best.toFixed(1)}`,
          kind,
          hours: best,
          title:
            kind === "all-full" ? "Every moon is full" : "Every moon is new: the darkest night",
          detail:
            kind === "all-full"
              ? `All ${c.moons.length} moons are within ${toleranceDeg}° of full on the same night.`
              : `No moon lights the night: all ${c.moons.length} are within ${toleranceDeg}° of new.`,
        });
        run = null;
      }
      t += step;
    }
  }
  return out;
}

/** Everything that happens between two times, in time order. */
export function eventsBetween(
  c: Clock,
  system: SystemInputs,
  fromHours: number,
  toHours: number,
  kinds?: ReadonlySet<EventKind>,
): SkyEvent[] {
  const want = (k: EventKind) => !kinds || kinds.has(k);
  const out: SkyEvent[] = [];
  if (want("solar-eclipse") || want("lunar-eclipse")) {
    for (const mc of c.moons) {
      for (const e of findEclipses(c, mc, fromHours, toHours)) if (want(e.kind)) out.push(e);
    }
  }
  if (want("occultation") || want("conjunction")) {
    for (let i = 0; i < c.moons.length; i++) {
      for (let j = i + 1; j < c.moons.length; j++) {
        for (const e of findMeetings(c, c.moons[i]!, c.moons[j]!, fromHours, toHours)) {
          if (want(e.kind)) out.push(e);
        }
      }
    }
  }
  if (want("all-full") || want("all-new")) {
    for (const e of findAlignments(c, fromHours, toHours)) if (want(e.kind)) out.push(e);
  }
  if (want("season") || want("perihelion")) {
    const y0 = Math.floor(fromHours / c.yearHours);
    const y1 = Math.floor(toHours / c.yearHours);
    for (let y = y0; y <= y1; y++) {
      if (want("season") && hasSeasons(c)) {
        for (const p of seasonsOf(c)) {
          const h = (y + p.f) * c.yearHours;
          if (h >= fromHours && h <= toHours) {
            out.push({
              id: `season:${p.id}:${y}`,
              kind: "season",
              hours: h,
              title: p.name,
              detail: `The sun is ${p.id === "summer" ? "farthest north" : p.id === "winter" ? "farthest south" : "over the equator"}. This season lasts ${p.lengthDays.toFixed(0)} days.`,
            });
          }
        }
      }
      if (want("perihelion") && c.eccentricity > 0.005) {
        for (const [name, f] of [
          ["Closest to the star", PERIHELION_F],
          ["Farthest from the star", PERIHELION_F + 0.5],
        ] as const) {
          const h = (y + f) * c.yearHours;
          if (h >= fromHours && h <= toHours) {
            out.push({
              id: `peri:${f}:${y}`,
              kind: "perihelion",
              hours: h,
              title: name,
              detail: `${name === "Closest to the star" ? "Perihelion" : "Aphelion"}: ${(c.semiMajorAU * (name === "Closest to the star" ? 1 - c.eccentricity : 1 + c.eccentricity)).toFixed(3)} AU.`,
            });
          }
        }
      }
    }
  }
  if (want("comet")) {
    const sources = c.sources;
    const from = fromHours / 8766;
    const to = toHours / 8766;
    for (const comet of system.comets) {
      const cf = deriveComet(system, comet, sources);
      for (const y of cometReturns(system, comet, from, to, sources)) {
        out.push({
          id: `comet:${comet.id}:${y.toFixed(3)}`,
          kind: "comet",
          hours: y * 8766,
          title: `${comet.name || comet.id} at its closest to the star`,
          detail: `${cf.perihelionAU.toFixed(2)} AU from the star; it comes back every ${cf.periodYears.toFixed(cf.periodYears < 10 ? 1 : 0)} years. Its tail points away from the star.`,
        });
      }
    }
  }
  // A scan may find an event a little past either end (it works in steps): keep what is inside.
  const inside = out.filter((e) => e.hours >= fromHours && e.hours <= toHours);
  inside.sort((a, b) => a.hours - b.hours || a.id.localeCompare(b.id));
  return inside.slice(0, MAX_EVENTS);
}

/** The next (or previous) event of the kinds, scanning in growing windows so a quiet stretch is found without a huge scan. */
export function nextEvent(
  c: Clock,
  system: SystemInputs,
  fromHours: number,
  direction: 1 | -1,
  kinds?: ReadonlySet<EventKind>,
  maxYears = 300,
): SkyEvent | null {
  const eps = 1e-3;
  let span = c.yearHours;
  for (let tries = 0; tries < 12; tries++) {
    const a = direction === 1 ? fromHours + eps : Math.max(0, fromHours - span);
    const b = direction === 1 ? fromHours + span : fromHours - eps;
    if (direction === -1 && fromHours <= 0) return null;
    const list = eventsBetween(c, system, a, b, kinds);
    if (list.length > 0) return direction === 1 ? list[0]! : list[list.length - 1]!;
    if (span > maxYears * c.yearHours) return null;
    span *= 3;
  }
  return null;
}

// ---- Looking up from the ground ----------------------------------------------------------------------------------------

export interface Observer {
  u: Vec3;
  east: Vec3;
  north: Vec3;
}

export function observerAt(c: Clock, latDeg: number, lonDeg: number, hours: number): Observer {
  const Lam = lonDeg * DEG + c.theta0 + c.spin * TAU * (hours / c.rotationHours);
  const phi = latDeg * DEG;
  const ang = Lam;
  const eq: Vec3 = [
    Math.cos(ang) * c.e1[0] + Math.sin(ang) * c.e2[0],
    Math.cos(ang) * c.e1[1] + Math.sin(ang) * c.e2[1],
    Math.cos(ang) * c.e1[2] + Math.sin(ang) * c.e2[2],
  ];
  const u: Vec3 = unit([
    Math.cos(phi) * eq[0] + Math.sin(phi) * c.pole[0],
    Math.cos(phi) * eq[1] + Math.sin(phi) * c.pole[1],
    Math.cos(phi) * eq[2] + Math.sin(phi) * c.pole[2],
  ]);
  // East: the way a larger longitude lies at this instant.
  const dEq: Vec3 = [
    -Math.sin(ang) * c.e1[0] + Math.cos(ang) * c.e2[0],
    -Math.sin(ang) * c.e1[1] + Math.cos(ang) * c.e2[1],
    -Math.sin(ang) * c.e1[2] + Math.cos(ang) * c.e2[2],
  ];
  const east = unit(dEq);
  const north = unit(cross(u, east));
  return { u, east, north };
}

/** Altitude above the horizon and bearing (0 north, 90 east), degrees, of a direction. */
export function horizon(o: Observer, v: Vec3): { alt: number; az: number } {
  const w = unit(v);
  return {
    alt: Math.asin(Math.max(-1, Math.min(1, dot(w, o.u)))) / DEG,
    az: wrap360(Math.atan2(dot(w, o.east), dot(w, o.north)) / DEG),
  };
}

export interface SkyPoint {
  alt: number;
  az: number;
}

export interface SkyDisc extends SkyPoint {
  id: string;
  label: string;
  /** Apparent width, degrees. */
  diameterDeg: number;
  color: string;
}

export interface SkyMoon extends SkyDisc {
  illuminated: number;
  cycle: number;
  phase: string;
  /** Where the lit edge faces on screen: degrees clockwise from straight up. */
  limbDeg: number;
  type: string;
  /** The share of the sun it covers right now (0 when it is not near the sun). */
  coversSun: number;
  /** How far into the planet's shadow it is (0 to 1). */
  shadowed: number;
}

export interface SkyPlanet extends SkyPoint {
  id: string;
  label: string;
  magnitude: number;
  diameterDeg: number;
  color: string;
}

/** A strip of a ring between two radii: samples all the way round, including the part below the horizon. */
export interface SkyRingBand {
  /** Where the strip lies across the ring's width, 0 (inner edge) to 1 (outer edge). */
  from: number;
  to: number;
  inner: SkyPoint[];
  outer: SkyPoint[];
  /**
   * How deep in the planet's shadow each sample of the two edges lies: 0 in sunlight, 1 in the
   * dark, between the two across the shadow's edge. Each strip has its own, since the shadow is a
   * straight-sided column behind the planet and so covers a wider arc of an inner strip than of an
   * outer one: its edge runs slantwise across the ring, not straight across it.
   */
  shadowInner: number[];
  shadowOuter: number[];
  /**
   * The same in the middle of each piece of the strip (half way between two samples and between
   * the two edges), so a tip of the shadow narrower than a piece is not missed.
   */
  shadowMid: number[];
}

export interface SkyRing {
  id: string;
  color: string;
  opacity: number;
  /** Samples round the ring; null while out of sight below the horizon. */
  inner: (SkyPoint | null)[];
  outer: (SkyPoint | null)[];
  gaps: number;
  material: "ice" | "rock" | "dust";
  /** How thick the ring is, 0 to 1. */
  density: number;
  /** The ring cut into strips that leave its gaps out, for drawing. Each strip has samples all the way round. */
  bands: SkyRingBand[];
  /** For each of the 96 pieces round the ring: it lies in the planet's shadow (the sun does not reach it). */
  shadow: boolean[];
}

/** The band of the galaxy as a line along the sky, with how wide and how bright it is. */
export interface SkyBand {
  points: SkyPoint[];
  /** Half the width, degrees. */
  halfWidthDeg: number;
  /** 0 (almost invisible: a world at the rim) to 1 (a blaze). */
  strength: number;
  /** Where the galaxy's centre lies in the band. */
  centre: SkyPoint;
}

export interface SkyConstellationView {
  id: string;
  name: string;
  lines: { a: SkyPoint; b: SkyPoint }[];
  label: SkyPoint;
}

export interface SkyView {
  suns: SkyDisc[];
  moons: SkyMoon[];
  planets: SkyPlanet[];
  comets: {
    id: string;
    label: string;
    alt: number;
    az: number;
    tailDeg: number;
    tailLength: number;
    magnitude: number;
  }[];
  stars: { alt: number; az: number; mag: number; color: string; id?: string }[];
  /** The galaxy's own band across the sky; null while the old field of random stars is used. */
  band: SkyBand | null;
  /** The constellations of the chosen people, as lines between stars. */
  constellations: SkyConstellationView[];
  rings: SkyRing[];
  /** Height of the sun, and the daylight it gives, 0 (night) to 1. */
  sunAlt: number;
  daylight: number;
  /** Local solar time on a 24-part day (noon is 12). */
  solarTime: number;
  /** The share of the main sun hidden by a moon. */
  sunHidden: number;
  /** Where the sky is seen from. */
  latDeg: number;
}

/** How much of a disc of radius `rs` another of radius `rm` covers when their centres are `d` apart (area share of the first). */
export function discOverlap(rs: number, rm: number, d: number): number {
  if (d >= rs + rm) return 0;
  if (d <= Math.abs(rs - rm)) return rm >= rs ? 1 : (rm * rm) / (rs * rs);
  const a = rs * rs * Math.acos((d * d + rs * rs - rm * rm) / (2 * d * rs));
  const b = rm * rm * Math.acos((d * d + rm * rm - rs * rs) / (2 * d * rm));
  const c = 0.5 * Math.sqrt((-d + rs + rm) * (d + rs - rm) * (d - rs + rm) * (d + rs + rm));
  return (a + b - c) / (Math.PI * rs * rs);
}

/** Directions of the background stars (the star map is a later level), the same for a world every time. */
export function starField(seed: number, n = 420): { dir: Vec3; mag: number; color: string }[] {
  const rng: Rng = makeRng(seed, "sky-stars");
  const colors = ["#cfe0ff", "#ffffff", "#fff2d6", "#ffd9a8", "#ffbf9a"];
  const out: { dir: Vec3; mag: number; color: string }[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      dir: rng.onSphere() as Vec3,
      mag: 1 + 4.8 * Math.pow(rng.next(), 0.55),
      color: colors[rng.int(colors.length)]!,
    });
  }
  return out;
}

const STARS_CACHE = new Map<number, ReturnType<typeof starField>>();
function starsFor(seed: number) {
  let s = STARS_CACHE.get(seed);
  if (!s) {
    s = starField(seed);
    STARS_CACHE.set(seed, s);
  }
  return s;
}

/** Where the other planets are, as directions from this planet in the clock frame, with their distance in AU. */
function otherPlanets(c: Clock, system: SystemInputs, hours: number) {
  const tv = hours / 8766 + c.viewOffsetYears;
  const pos = (p: PlanetBody): [number, number] => {
    const period = Math.sqrt(p.semiMajorAU ** 3 / c.sources.centralMassSolar);
    const M = (p.phaseDeg + (360 * tv) / period) * DEG;
    const { nu, r } = anomalyAt(M, p.eccentricity);
    const th = nu + p.periapsisDeg * DEG;
    return [p.semiMajorAU * r * Math.cos(th), p.semiMajorAU * r * Math.sin(th)];
  };
  const hp = pos(c.planet);
  const rot = PERI_LONGITUDE_DEG * DEG + Math.PI - c.planet.periapsisDeg * DEG;
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const rel = (q: [number, number]): [number, number] => {
    const dx = q[0] - hp[0];
    const dy = q[1] - hp[1];
    return [dx * cr - dy * sr, dx * sr + dy * cr];
  };
  return { pos, rel, hp };
}

/** Rough apparent magnitude of a planet lit by the star: brighter when big, near and fully lit. */
function planetMagnitude(
  c: Clock,
  p: PlanetBody,
  radiusKm: number,
  rStarAU: number,
  deltaAU: number,
  phase: number,
): number {
  const albedo =
    p.type === "gas-giant" || p.type === "ice-giant" ? 0.5 : p.type === "ocean" ? 0.3 : 0.2;
  const dHost = c.semiMajorAU;
  const rAU = radiusKm / AU_KM;
  const ratio =
    (albedo * rAU * rAU * phase * dHost * dHost) / (rStarAU * rStarAU * deltaAU * deltaAU);
  const mSun = -26.74 - 2.5 * Math.log10(c.sources.luminosity / (dHost * dHost));
  return mSun - 2.5 * Math.log10(Math.max(ratio, 1e-30));
}

export function skyAt(
  c: Clock,
  system: SystemInputs,
  latDeg: number,
  lonDeg: number,
  hours: number,
  opts: {
    starsAlways?: boolean;
    light?: boolean;
    /** The star field of the space level; without it the old field of random stars. */
    field?: SkyField | null;
    /** Draw the constellations of this people (the field's). */
    cultureId?: string | null;
  } = {},
): SkyView {
  const o = observerAt(c, latDeg, lonDeg, hours);
  const sun = sunAt(c, hours);
  const sunPoint = horizon(o, sun.dir);
  const src = c.sources;

  // Suns.
  const suns: SkyDisc[] = [
    {
      id: "star",
      label: "The star",
      ...sunPoint,
      diameterDeg: sunDiameterDeg(sunRadiusKm(c), sun.distAU),
      color: src.primary.colour,
    },
  ];
  if (src.secondary && system.companion) {
    const comp = system.companion;
    const rel = otherPlanets(c, system, hours);
    const tv = hours / 8766 + c.viewOffsetYears;
    const pb = Math.sqrt(
      comp.separationAU ** 3 / (src.primary.massSolar + src.secondary.massSolar),
    );
    const { nu, r } = anomalyAt((comp.phaseDeg + (360 * tv) / pb) * DEG, comp.eccentricity);
    const relR = comp.separationAU * r;
    const m1 = src.primary.massSolar;
    const m2 = src.secondary.massSolar;
    let secPos: [number, number];
    let priPos: [number, number];
    if (src.mode === "both") {
      secPos = [relR * (m1 / (m1 + m2)) * Math.cos(nu), relR * (m1 / (m1 + m2)) * Math.sin(nu)];
      priPos = [-relR * (m2 / (m1 + m2)) * Math.cos(nu), -relR * (m2 / (m1 + m2)) * Math.sin(nu)];
    } else {
      priPos = [0, 0];
      secPos = [relR * Math.cos(nu), relR * Math.sin(nu)];
    }
    const toDir = (q: [number, number]): { dir: Vec3; dist: number } => {
      const [x, y] = rel.rel(q);
      return { dir: unit([x, y, 0]), dist: Math.hypot(x, y) };
    };
    const a = toDir(priPos);
    const b = toDir(secPos);
    suns[0] = {
      id: "star",
      label: "The star",
      ...horizon(o, a.dir),
      diameterDeg: sunDiameterDeg(src.primary.radiusSolar * R_SUN_KM, a.dist),
      color: src.primary.colour,
    };
    suns.push({
      id: "companion",
      label: "The second star",
      ...horizon(o, b.dir),
      diameterDeg: sunDiameterDeg(src.secondary.radiusSolar * R_SUN_KM, b.dist),
      color: src.secondary.colour,
    });
  }
  const mainSun = suns[0]!;

  // Moons.
  const moons: SkyMoon[] = [];
  const shadowAxis: Vec3 = [-sun.dir[0], -sun.dir[1], -sun.dir[2]];
  let sunHidden = 0;
  for (const mc of c.moons) {
    const ms = moonAt(c, mc, hours, sun);
    const topo = sub(scale(ms.dir, ms.distKm), scale(o.u, c.radiusKm));
    const hp = horizon(o, topo);
    const diam = (2 * Math.asin(Math.min(1, mc.moon.radiusKm / norm(topo))) * 180) / Math.PI;
    // Where the sun is on the screen as seen from the moon: the lit edge.
    const dx = wrap180(mainSun.az - hp.az) * Math.cos(hp.alt * DEG);
    const dy = mainSun.alt - hp.alt;
    const limbDeg = wrap360(Math.atan2(dx, dy) / DEG);
    const sepSun = Math.hypot(
      wrap180(mainSun.az - hp.az) * Math.cos(hp.alt * DEG),
      mainSun.alt - hp.alt,
    );
    const cover =
      hp.alt > -1 && mainSun.alt > -1 ? discOverlap(mainSun.diameterDeg / 2, diam / 2, sepSun) : 0;
    sunHidden = Math.max(sunHidden, cover);
    // The planet's shadow on the moon.
    const sepAnti = angleBetween(ms.dir, shadowAxis);
    const par = Math.asin(Math.min(1, c.radiusKm / ms.distKm));
    const umbra =
      par +
      Math.asin(c.radiusKm / (sun.distAU * AU_KM)) -
      Math.asin(sunRadiusKm(c) / (sun.distAU * AU_KM));
    const mR = angRadius(mc.moon.radiusKm, ms.distKm);
    const shadowed = umbra > 0 ? Math.max(0, Math.min(1, (umbra + mR - sepAnti) / (2 * mR))) : 0;
    moons.push({
      id: mc.moon.id,
      label: mc.label,
      ...hp,
      diameterDeg: diam,
      color:
        mc.moon.color ??
        (mc.moon.type === "icy" ? "#dfe8ee" : mc.moon.type === "volcanic" ? "#d8b04a" : "#cfc8b8"),
      illuminated: ms.illuminated,
      cycle: ms.cycle,
      phase: ms.phase,
      limbDeg,
      type: mc.moon.type,
      coversSun: cover,
      shadowed,
    });
  }

  // Other planets.
  const planets: SkyPlanet[] = [];
  const op = otherPlanets(c, system, hours);
  for (const p of opts.light ? [] : system.planets) {
    if (p.id === c.hostId) continue;
    const q = op.pos(p);
    const [dx, dy] = op.rel(q);
    const delta = Math.hypot(dx, dy);
    const dir = unit([dx, dy, 0]);
    const rStar = Math.hypot(q[0], q[1]);
    const radiusKm = derivePlanet(system, p, src).radiusEarth * 6371;
    // Phase angle at the other planet: between the way to the star and the way to us.
    const toStar = unit([-q[0], -q[1], 0]);
    const toUs: Vec3 = unit([-dx, -dy, 0]);
    const alpha = angleBetween(toStar, toUs);
    const phase = (1 + Math.cos(alpha)) / 2;
    const mag = planetMagnitude(c, p, radiusKm, rStar, delta, phase);
    const hp = horizon(o, dir);
    planets.push({
      id: p.id,
      label: p.name || p.id,
      ...hp,
      magnitude: mag,
      diameterDeg: (2 * Math.atan(radiusKm / (delta * AU_KM)) * 180) / Math.PI,
      color:
        p.type === "gas-giant"
          ? "#e8d3a8"
          : p.type === "ice-giant"
            ? "#bfe0ea"
            : p.type === "ocean"
              ? "#a9c8ee"
              : "#e0b894",
    });
  }

  // Comets near the star (a tail points away from it).
  const comets: SkyView["comets"] = [];
  for (const cm of opts.light ? [] : system.comets) {
    const period = Math.sqrt(cm.semiMajorAU ** 3 / src.centralMassSolar);
    const tYears = hours / 8766 - cm.sincePerihelionYears;
    const { nu, r } = anomalyAt((TAU * tYears) / period, cm.eccentricity);
    const rAU = cm.semiMajorAU * r;
    const th = nu + cm.periapsisDeg * DEG;
    const [dx, dy] = op.rel([rAU * Math.cos(th), rAU * Math.sin(th)]);
    const dist = Math.hypot(dx, dy);
    const mag =
      4 +
      5 * Math.log10(dist) +
      10 * Math.log10(Math.max(rAU, 0.05)) -
      2.5 * Math.log10(cm.radiusKm);
    if (mag > 6.5 || rAU > 6) continue;
    const dir = unit([dx, dy, 0]);
    const hp = horizon(o, dir);
    // The tail points along the way from the star to the comet.
    const tailDir = unit([Math.cos(th), Math.sin(th), 0]);
    const rot = PERI_LONGITUDE_DEG * DEG + Math.PI - c.planet.periapsisDeg * DEG;
    const tdx = tailDir[0] * Math.cos(rot) - tailDir[1] * Math.sin(rot);
    const tdy = tailDir[0] * Math.sin(rot) + tailDir[1] * Math.cos(rot);
    const tailPoint = horizon(o, unit([dir[0] + 0.05 * tdx, dir[1] + 0.05 * tdy, 0]));
    comets.push({
      id: cm.id,
      label: cm.name || cm.id,
      ...hp,
      tailDeg:
        Math.atan2(wrap180(tailPoint.az - hp.az) * Math.cos(hp.alt * DEG), tailPoint.alt - hp.alt) /
        DEG,
      tailLength: Math.min(30, 12 / Math.max(rAU, 0.3)),
      magnitude: mag,
    });
  }

  // The rings: the band of the equator plane seen from here.
  const rings: SkyRing[] = [];
  const RING_PIECES = 96;
  /** Half the width of the soft edge of the planet's shadow on the rings, in planet radii. */
  const SHADOW_EDGE = 0.14;
  const ringPoint = (radii: number, i: number): Vec3 => {
    const ps = (i / RING_PIECES) * TAU;
    return [
      radii * c.radiusKm * (Math.cos(ps) * c.e1[0] + Math.sin(ps) * c.e2[0]),
      radii * c.radiusKm * (Math.cos(ps) * c.e1[1] + Math.sin(ps) * c.e2[1]),
      radii * c.radiusKm * (Math.cos(ps) * c.e1[2] + Math.sin(ps) * c.e2[2]),
    ];
  };
  const seen = (radii: number): SkyPoint[] => {
    const out: SkyPoint[] = [];
    for (let i = 0; i <= RING_PIECES; i++) {
      out.push(horizon(o, sub(ringPoint(radii, i), scale(o.u, c.radiusKm))));
    }
    return out;
  };
  for (const r of opts.light ? [] : system.rings.filter((x) => x.hostId === c.hostId)) {
    const span = r.outerRadii - r.innerRadii;
    // The strips between the gaps (evenly spaced), each cut in two so the edges can shade.
    const cuts: [number, number][] = [];
    const lanes = Math.max(0, Math.round(r.gaps));
    const gapW = Math.min(0.04, 0.5 / (lanes + 1));
    for (let k = 0; k <= lanes; k++) {
      const a = k === 0 ? 0 : (k / (lanes + 1)) * 1 + gapW / 2;
      const b = k === lanes ? 1 : ((k + 1) / (lanes + 1)) * 1 - gapW / 2;
      if (b <= a) continue;
      cuts.push([a, (a + b) / 2], [(a + b) / 2, b]);
    }
    const cache = new Map<number, SkyPoint[]>();
    const at = (f: number): SkyPoint[] => {
      const key = Math.round(f * 1e5);
      let v = cache.get(key);
      if (!v) {
        v = seen(r.innerRadii + span * f);
        cache.set(key, v);
      }
      return v;
    };
    const full = (f: number): (SkyPoint | null)[] => at(f).map((p) => (p.alt >= 0 ? p : null));
    // How deep in the shadow the samples of one radius are. The true edge is knife-sharp at this
    // scale; it is spread over a little of the planet's radius so the picture has no hard line.
    const shadeAt = (f: number, half = 0): number[] => {
      const out: number[] = [];
      for (let i = 0; i + half <= RING_PIECES; i++) {
        const p = ringPoint(r.innerRadii + span * f, i + half);
        const along = dot(p, sun.dir);
        const off = norm(sub(p, scale(sun.dir, along)));
        const depth = (c.radiusKm * (1 + SHADOW_EDGE) - off) / (2 * SHADOW_EDGE * c.radiusKm);
        out.push(along < 0 ? Math.max(0, Math.min(1, depth)) : 0);
      }
      return out;
    };
    const shadow: boolean[] = [];
    const midRadius = (r.innerRadii + r.outerRadii) / 2;
    for (let i = 0; i < RING_PIECES; i++) {
      const p = ringPoint(midRadius, i + 0.5);
      const along = dot(p, sun.dir);
      const off = norm(sub(p, scale(sun.dir, along)));
      shadow.push(along < 0 && off < c.radiusKm);
    }
    rings.push({
      id: r.id,
      color:
        r.color ??
        (r.material === "ice" ? "#e9e5dc" : r.material === "rock" ? "#c2ae94" : "#9a8c7a"),
      opacity: 0.15 + 0.6 * r.density,
      inner: full(0),
      outer: full(1),
      gaps: r.gaps,
      material: r.material,
      density: r.density,
      bands: cuts.map(([a, b]) => ({
        from: a,
        to: b,
        inner: at(a),
        outer: at(b),
        shadowInner: shadeAt(a),
        shadowOuter: shadeAt(b),
        shadowMid: shadeAt((a + b) / 2, 0.5),
      })),
      shadow,
    });
  }

  // Light.
  const alt = mainSun.alt;
  const daylight = Math.max(0, Math.min(1, (alt + 6) / 12));
  const stars: SkyView["stars"] = [];
  let band: SkyBand | null = null;
  const constellations: SkyConstellationView[] = [];
  const night = !opts.light && (daylight < 0.95 || opts.starsAlways);
  const field = opts.field ?? null;
  if (night && !field) {
    for (const s of starsFor(c.seed)) {
      const hp = horizon(o, s.dir);
      if (hp.alt > -1) stars.push({ alt: hp.alt, az: hp.az, mag: s.mag, color: s.color });
    }
  }
  if (night && field) {
    for (const s of field.stars) {
      const hp = horizon(o, s.dir);
      if (hp.alt > -1) stars.push({ alt: hp.alt, az: hp.az, mag: s.mag, color: s.color, id: s.id });
    }
    if (field.band) {
      const n = field.band.normal as Vec3;
      const u = unit(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
      const v = cross(n, u);
      const points: SkyPoint[] = [];
      for (let i = 0; i <= 120; i++) {
        const t = (i / 120) * 2 * Math.PI;
        points.push(
          horizon(o, [
            Math.cos(t) * u[0] + Math.sin(t) * v[0],
            Math.cos(t) * u[1] + Math.sin(t) * v[1],
            Math.cos(t) * u[2] + Math.sin(t) * v[2],
          ]),
        );
      }
      band = {
        points,
        halfWidthDeg: (field.band.halfWidth * 180) / Math.PI,
        strength: field.band.strength,
        centre: horizon(o, field.band.centre as Vec3),
      };
    }
    if (opts.cultureId) {
      for (const k of field.constellations) {
        if (k.cultureId !== opts.cultureId) continue;
        const lines = k.lines
          .map(([a, b]) => ({ a: horizon(o, a as Vec3), b: horizon(o, b as Vec3) }))
          .filter((l) => l.a.alt > -1 || l.b.alt > -1);
        if (lines.length === 0) continue;
        constellations.push({ id: k.id, name: k.name, lines, label: horizon(o, k.centre as Vec3) });
      }
    }
  }
  const sunHour = (() => {
    // Hour angle of the sun, 0 at noon: the turn from the observer's meridian to the sun, seen from the pole.
    const eqS = sub(sun.dir, scale(c.pole, dot(sun.dir, c.pole)));
    const eqO = sub(o.u, scale(c.pole, dot(o.u, c.pole)));
    const turn = Math.atan2(dot(c.pole, cross(eqO, eqS)), dot(eqO, eqS));
    return (12 - ((c.spin * turn) / Math.PI) * 12 + 24) % 24;
  })();
  return {
    suns,
    moons,
    planets,
    comets,
    stars,
    band,
    constellations,
    rings,
    sunAlt: alt,
    daylight,
    solarTime: sunHour,
    sunHidden,
    latDeg,
  };
}

// ---- Eclipses seen from a place, and where they can be seen ------------------------------------------------------------

export interface EclipseSight {
  event: SkyEvent;
  /** The time it looks best from here. */
  hours: number;
  /** How much of the sun is covered (solar) or how dark the moon is (lunar), 0 to 1. */
  coverage: number;
}

/** How much of the eclipse is seen from a place at a time (0 when it is not visible). */
export function eclipseAt(
  c: Clock,
  system: SystemInputs,
  e: SkyEvent,
  latDeg: number,
  lonDeg: number,
  hours: number,
): number {
  const sky = skyAt(c, system, latDeg, lonDeg, hours, { light: true });
  if (e.kind === "solar-eclipse") {
    const m = sky.moons.find((x) => x.id === e.moonId);
    return m && sky.suns[0]!.alt > 0 ? m.coversSun : 0;
  }
  const m = sky.moons.find((x) => x.id === e.moonId);
  return m && m.alt > 0 ? m.shadowed : 0;
}

/** The moment within an eclipse event when it looks best from a place (and how much shows then). */
export function bestSight(
  c: Clock,
  system: SystemInputs,
  e: SkyEvent,
  latDeg: number,
  lonDeg: number,
): { hours: number; coverage: number } {
  const span = c.dayHours * 0.6;
  let best = 0;
  let bestT = e.hours;
  for (let k = -24; k <= 24; k++) {
    const t = e.hours + (k / 24) * span;
    const v = eclipseAt(c, system, e, latDeg, lonDeg, t);
    if (v > best) {
      best = v;
      bestT = t;
    }
  }
  // A closer look around the best moment.
  const stepH = (2 * span) / 48;
  for (let k = -8; k <= 8; k++) {
    const t = bestT + (k / 8) * stepH;
    const v = eclipseAt(c, system, e, latDeg, lonDeg, t);
    if (v > best) {
      best = v;
      bestT = t;
    }
  }
  return { hours: bestT, coverage: best };
}

/** The first eclipse (after `fromHours`, or before it going back) that shows from a place. */
export function nextEclipseFrom(
  c: Clock,
  system: SystemInputs,
  latDeg: number,
  lonDeg: number,
  fromHours: number,
  direction: 1 | -1,
  maxYears = 200,
): EclipseSight | null {
  const kinds = new Set<EventKind>(["solar-eclipse", "lunar-eclipse"]);
  let cursor = fromHours;
  for (let n = 0; n < 60; n++) {
    const e = nextEvent(c, system, cursor, direction, kinds, maxYears);
    if (!e) return null;
    const { hours: bestT, coverage: best } = bestSight(c, system, e, latDeg, lonDeg);
    // The moment it looks best may fall before the moment of the event: do not hand back the one we stand on.
    const ahead = direction === 1 ? bestT > fromHours + 1e-6 : bestT < fromHours - 1e-6;
    if (best > 0.01 && ahead) return { event: e, hours: bestT, coverage: best };
    cursor = e.hours + direction * 1;
  }
  return null;
}

export interface VisibilityGrid {
  rows: number;
  cols: number;
  /** Row 0 is the north pole; value 0 to 1 (how much is covered at best, anywhere in the window). */
  data: Float32Array;
}

/** Where on the planet an eclipse can be seen: a coarse grid of the best coverage during the event. */
export function eclipseZones(
  c: Clock,
  system: SystemInputs,
  e: SkyEvent,
  rows = 24,
  cols = 48,
): VisibilityGrid {
  const data = new Float32Array(rows * cols);
  const half = Math.max(2.5, c.dayHours * 0.2);
  const samples = 13;
  for (let r = 0; r < rows; r++) {
    const lat = 90 - ((r + 0.5) / rows) * 180;
    for (let k = 0; k < cols; k++) {
      const lon = -180 + ((k + 0.5) / cols) * 360;
      let best = 0;
      for (let s = 0; s < samples; s++) {
        const t = e.hours + ((s / (samples - 1)) * 2 - 1) * half;
        const v = eclipseAt(c, system, e, lat, lon, t);
        if (v > best) best = v;
      }
      data[r * cols + k] = best;
    }
  }
  return { rows, cols, data };
}

// ---- The calendar --------------------------------------------------------------------------------------------------------

export interface CalendarDay {
  day: number;
  startHours: number;
  /** One entry per moon: where it is in its cycle at the middle of the day. */
  moons: { id: string; cycle: number; phase: string; illuminated: number }[];
  events: SkyEvent[];
  /** Set on the last day when the year ends part-way through it: its length in hours (of the 24-part day). */
  shortHours?: number;
}

/** One year of days with the phase of each moon and the events that fall on each day. */
export function yearCalendar(c: Clock, system: SystemInputs, year: number): CalendarDay[] {
  const start = (year - 1) * c.yearHours;
  const end = start + c.yearHours;
  const n = yearDayCount(c);
  const events = eventsBetween(c, system, start, end);
  const days: CalendarDay[] = [];
  for (let d = 0; d < n; d++) {
    const t0 = start + d * c.dayHours;
    const mid = t0 + c.dayHours / 2;
    const sun = sunAt(c, mid);
    days.push({
      day: d + 1,
      startHours: t0,
      moons: c.moons.map((mc) => {
        const ms = moonAt(c, mc, mid, sun);
        return { id: mc.moon.id, cycle: ms.cycle, phase: ms.phase, illuminated: ms.illuminated };
      }),
      events: events.filter((e) => e.hours >= t0 && e.hours < t0 + c.dayHours),
    });
  }
  const { hours: rest, exact } = yearLength(c);
  const last = days[days.length - 1];
  if (last && !exact) last.shortHours = rest;
  return days;
}

/** How many numbered days a year has: the whole days, plus a short last one when the year ends part-way through a day. */
export function yearDayCount(c: Clock): number {
  const y = yearLength(c);
  return Math.max(1, y.days + (y.exact ? 0 : 1));
}

/** The year as whole days and the hours left over (hours of the world's 24-part day, rounded). */
export function yearLength(c: Clock): { days: number; hours: number; exact: boolean } {
  let days = Math.floor(c.yearDays + 1e-9);
  let hours = Math.round((c.yearDays - days) * 24);
  if (hours >= 24) {
    days += 1;
    hours = 0;
  }
  return { days, hours, exact: hours === 0 };
}

/** "575 days and 1 hour", or "exactly 575 days". */
export function yearLengthWords(c: Clock): string {
  const y = yearLength(c);
  const d = `${y.days.toLocaleString("en-US")} ${y.days === 1 ? "day" : "days"}`;
  return y.exact ? `exactly ${d}` : `${d} and ${y.hours} ${y.hours === 1 ? "hour" : "hours"}`;
}

/** Whole-day lengths of the four seasons that add up to the (rounded) year: each is a rounded end minus a rounded start. */
export function seasonLengths(c: Clock, seasons: SeasonPoint[] = seasonsOf(c)): number[] {
  if (seasons.length === 0) return [];
  const total = Math.round(c.yearDays);
  const first = seasons[0]!.f;
  const marks = seasons.map((s) => Math.round(((s.f - first + 1) % 1) * c.yearDays));
  return marks.map((m, i) => (i + 1 < marks.length ? marks[i + 1]! : total) - m);
}

export interface DaySummary {
  date: ClockDate;
  /** "Northern spring" and so on, or "No seasons". */
  season: string;
  /** Daylight at the given latitude, hours of the world's own day split in 24 (0 for a world with no sunrise). */
  daylightHours: number;
  moons: { id: string; label: string; phase: string; illuminated: number; cycle: number }[];
  events: SkyEvent[];
}

/** What the sky does on one day, in words and numbers: the question a story asks ("what is the moon doing on day 140?"). */
export function daySummary(
  c: Clock,
  system: SystemInputs,
  year: number,
  day: number,
  latDeg = 45,
): DaySummary {
  const start = hoursOf(c, year, day);
  const mid = start + c.dayHours / 2;
  const sun = sunAt(c, mid);
  const dec = sunDeclinationDeg(c, mid);
  const x = -Math.tan(latDeg * DEG) * Math.tan(dec * DEG);
  const h0 = x >= 1 ? 0 : x <= -1 ? Math.PI : Math.acos(x);
  const lon = wrap360(sun.lon / DEG);
  return {
    date: dateOf(c, mid),
    season: !hasSeasons(c)
      ? "No seasons"
      : lon < 90
        ? "Northern spring"
        : lon < 180
          ? "Northern summer"
          : lon < 270
            ? "Northern autumn"
            : "Northern winter",
    daylightHours: c.sunFixed ? 0 : (h0 / Math.PI) * 24,
    moons: c.moons.map((mc) => {
      const ms = moonAt(c, mc, mid, sun);
      return {
        id: mc.moon.id,
        label: mc.label,
        phase: ms.phase,
        illuminated: ms.illuminated,
        cycle: ms.cycle,
      };
    }),
    events: eventsBetween(c, system, start, start + c.dayHours),
  };
}

export interface MonthRow {
  /** 1 to 12: the month number the surface map's month control uses. */
  month: number;
  startDay: number;
  endDay: number;
  declinationDeg: number;
  /** Daylight at the given latitude, hours of the world's own day split in 24. */
  daylightHours: number;
  /** "Northern winter" and so on, from the sun's height and direction of change. */
  season: string;
}

export function monthRows(c: Clock, latDeg: number): MonthRow[] {
  const rows: MonthRow[] = [];
  for (let m = 0; m < 12; m++) {
    const f = (m + 0.5) / 12;
    const t = f * c.yearHours;
    const dec = sunDeclinationDeg(c, t);
    const x = -Math.tan(latDeg * DEG) * Math.tan(dec * DEG);
    const h0 = x >= 1 ? 0 : x <= -1 ? Math.PI : Math.acos(x);
    const lonNow = wrap360(sunAt(c, t).lon / DEG);
    const season = !hasSeasons(c)
      ? "No seasons"
      : lonNow < 90
        ? "Northern spring"
        : lonNow < 180
          ? "Northern summer"
          : lonNow < 270
            ? "Northern autumn"
            : "Northern winter";
    rows.push({
      month: m + 1,
      startDay: Math.floor((m / 12) * c.yearDays) + 1,
      endDay: Math.max(
        Math.floor((m / 12) * c.yearDays) + 1,
        Math.floor(((m + 1) / 12) * c.yearDays),
      ),
      declinationDeg: dec,
      daylightHours: c.sunFixed ? 0 : (h0 / Math.PI) * 24,
      season,
    });
  }
  return rows;
}

export interface CalendarMonth extends MonthRow {
  /** "spring", "summer", "autumn", "winter", or "none" for a world with no seasons. */
  seasonId: "spring" | "summer" | "autumn" | "winter" | "none";
  days: CalendarDay[];
}

/** The calendar's days grouped by the surface map's twelve months (the last month takes any short last day). */
export function calendarMonths(c: Clock, days: CalendarDay[], latDeg = 45): CalendarMonth[] {
  const rows = monthRows(c, latDeg);
  return rows.map((r, i) => {
    const end = i === rows.length - 1 ? Math.max(r.endDay, days.length) : r.endDay;
    const id = r.season.split(" ")[1]?.toLowerCase();
    const seasonId =
      id === "spring" || id === "summer" || id === "autumn" || id === "winter" ? id : "none";
    return {
      ...r,
      endDay: end,
      seasonId,
      days: days.filter((d) => d.day >= r.startDay && d.day <= end),
    };
  });
}

/** The days an equinox or a solstice falls on, by day number. */
export function seasonDayTags(c: Clock): Map<number, string> {
  const tags = new Map<number, string>();
  if (!hasSeasons(c)) return tags;
  for (const s of seasonsOf(c)) {
    tags.set(s.day, s.id === "spring" || s.id === "autumn" ? "Equinox" : "Solstice");
  }
  return tags;
}

/** What the eclipse fact says for one moon: every month, or only in seasons. */
export function eclipseSeasonWords(
  c: Clock,
  mc: MoonCycle,
  system: SystemInputs,
): { flat: boolean; head: string; text: string; windowDays: number; tiltDeg: number } {
  const reg = eclipseRegime(system, mc.moon, c.sources);
  const tilt = reg?.tiltDeg ?? mc.moon.inclinationDeg;
  if (!reg || reg.flat) {
    return {
      flat: true,
      head: "Eclipses",
      text: `${mc.label}'s path lies almost flat with the planet's, so nearly every new moon hides the sun somewhere and nearly every full moon is darkened.`,
      windowDays: 0,
      tiltDeg: tilt,
    };
  }
  const windowDeg = 2 * ((Math.asin(Math.min(1, reg.limitDeg / reg.tiltDeg)) * 180) / Math.PI);
  const windowDays = Math.max(
    1,
    Math.round((windowDeg / 360) * (mc.eclipseYearHours / c.dayHours)),
  );
  const every = Math.round(mc.eclipseYearHours / c.dayHours / 2);
  return {
    flat: false,
    head: "Eclipse seasons",
    text: `about every ${every.toLocaleString("en-US")} days the sun lines up with the moon's path; eclipses happen only near those times (a window of about ${windowDays} ${windowDays === 1 ? "day" : "days"}).`,
    windowDays,
    tiltDeg: tilt,
  };
}

/** The planet's moons as plain sentences about their cycles. */
export function cycleWords(c: Clock): string[] {
  const out: string[] = [];
  const f = (v: number) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
  if (c.sunFixed) {
    out.push(
      `The world is tidally locked: one side always faces the star. There is no sunrise; a turn of the stars takes a year (${f(c.yearHours / 24)} Earth days).`,
    );
  } else if (c.dayHours > c.yearHours) {
    out.push(
      `A day lasts ${f(c.dayHours / c.yearHours)} years: the sun rises less often than a year turns.`,
    );
  } else {
    out.push(`A day is ${f(c.dayHours)} hours and a year ${f(c.yearDays)} days.`);
  }
  return out;
}
