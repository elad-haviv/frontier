/**
 * What the system's inputs mean (spec stages 1, 3 and 4): the light sources, the habitable zone
 * and frost line, and for each planet its year, the light it gets, its temperature, whether it is
 * tidally locked, its gravity and Hill sphere. Pure: no storage, no randomness.
 *
 * Assumptions, all honest simplifications:
 *  - Kepler's third law with masses in Suns, distances in AU, time in years: P = sqrt(a^3 / M).
 *  - "Flux" is starlight relative to what Earth receives from the Sun. The number on the planet
 *    card (`fluxEarth`) is the flux at the semi-major axis, L / a^2; the mean over an eccentric
 *    orbit is higher by 1 / sqrt(1 - e^2), perihelion is L / (a (1-e))^2, aphelion L / (a (1+e))^2.
 *  - Equilibrium temperature is the temperature of a rock with albedo 0.3 that spreads the
 *    light evenly: T = 278.6 K (1-A)^(1/4) flux^(1/4). Earth gets about 255 K; the greenhouse
 *    effect (the planet card's offset) adds the rest.
 *  - Habitable zone: mean flux between 0.53 (cold edge, early Mars) and 1.1 (hot edge, runaway
 *    greenhouse), so its distances scale with sqrt(L). Frost line: 2.7 AU sqrt(L).
 *  - Two stars: close together, the planets circle both and the pair is one source of light
 *    (their luminosities add, their masses add: a circumbinary planet). Far apart, the planets
 *    circle the main star and the companion only adds a little light at its distance. Where each
 *    arrangement is stable follows Holman and Wiegert (1999).
 *  - Tidal locking: Peale's spin-down time, t = w a^6 I Q / (3 G Ms^2 k2 R^5), for a rocky body
 *    with I = 0.4 m R^2, Q = 100, k2 = 0.3 and an initial 12-hour day, compared to the star's
 *    age. A locked planet's day equals its year. With eccentricity 0.2 or more it is caught in a
 *    3:2 spin-orbit resonance instead (Mercury), day = 2/3 of the year. Giants do not lock.
 */
import { type StarFacts, deriveStar } from "./star.ts";
import {
  type CompanionInputs,
  type PlanetBody,
  type PlanetType,
  SURFACE_TYPES,
  type SystemInputs,
} from "./schema.ts";

const AU_M = 1.495978707e11;
const M_SUN_KG = 1.98847e30;
const M_EARTH_KG = 5.9722e24;
const R_EARTH_M = 6.371e6;
const G = 6.6743e-11;
const YEAR_S = 365.25 * 86400;
export const DAYS_PER_YEAR = 365.25;
/** Equilibrium temperature of a black body at 1 AU from the Sun, K. */
const T_BB_1AU = 278.6;
export const ALBEDO = 0.3;
/** Flux (Earth = 1) at the hot and cold edges of the habitable zone. */
export const HZ_HOT_FLUX = 1.1;
export const HZ_COLD_FLUX = 0.53;
/** Moderate range of mean flux the surface climate model is tuned for (outside it needs myth mode). */
export const SURFACE_FLUX_MIN = 0.1;
export const SURFACE_FLUX_MAX = 5;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---- Radius from mass ---------------------------------------------------------------------------

/** A planet's radius in Earths from its mass and type (mass-radius fits to the planets we know). */
export function radiusFromMass(type: PlanetType, massEarth: number): number {
  switch (type) {
    case "rocky":
      return Math.pow(massEarth, massEarth < 8 ? 0.27 : 0.55);
    case "ocean":
      return 1.12 * Math.pow(massEarth, 0.28);
    case "ice-giant":
      return 3.9 * Math.pow(massEarth / 17, 0.3);
    case "gas-giant":
      return 11.2 * Math.pow(massEarth / 318, 0.14);
  }
}

export function radiusOf(p: Pick<PlanetBody, "type" | "massEarth" | "radiusEarth">): number {
  return clamp(p.radiusEarth ?? radiusFromMass(p.type, p.massEarth), 0.05, 25);
}

/** Default colours by type (used until the person picks one). */
export const TYPE_COLORS: Record<PlanetType, string> = {
  rocky: "#a8845a",
  ocean: "#3f7fb5",
  "ice-giant": "#7fb7c9",
  "gas-giant": "#d0a672",
};
export const planetColor = (p: Pick<PlanetBody, "type" | "color">): string =>
  p.color ?? TYPE_COLORS[p.type];

// ---- The light sources ----------------------------------------------------------------------------

export type SourceMode = "single" | "both" | "primary";

export interface SystemSources {
  mode: SourceMode;
  primary: StarFacts;
  secondary: StarFacts | null;
  /** The mass the planets orbit, in Suns. */
  centralMassSolar: number;
  /** Luminosity that counts for the habitable zone and frost line, in Suns. */
  luminosity: number;
  /** Extra flux every planet gets from a far companion (about constant), Earth = 1. */
  companionFlux: number;
  /** Years for the two stars to circle each other (null for one star). */
  binaryPeriodYears: number | null;
  /** Planets must be farther than this to be stable around both stars (AU, 0 if not that mode). */
  stableOutsideAU: number;
  /** Planets must be nearer than this to be stable around the main star only (AU, Infinity if not that mode). */
  stableInsideAU: number;
  habitableZoneAU: { inner: number; outer: number };
  frostLineAU: number;
  /** "Two stars close together: the planets circle both." */
  description: string;
}

/** Holman and Wiegert (1999) stability limits, in units of the stars' separation. */
function criticalAU(c: CompanionInputs, primaryMass: number): { outside: number; inside: number } {
  const mu = c.massSolar / (primaryMass + c.massSolar);
  const e = c.eccentricity;
  const out =
    1.6 +
    5.1 * e -
    2.22 * e * e +
    4.12 * mu -
    4.27 * e * mu -
    5.09 * mu * mu +
    4.61 * e * e * mu * mu;
  const inn = 0.464 - 0.38 * mu - 0.631 * e + 0.586 * mu * e + 0.15 * e * e - 0.198 * mu * e * e;
  return { outside: out * c.separationAU, inside: Math.max(0, inn) * c.separationAU };
}

/** Which arrangement "auto" picks: planets circle both when the stars are within 1.5 AU of each other. */
export const AUTO_CLOSE_BINARY_AU = 1.5;

export function deriveSources(system: Pick<SystemInputs, "star" | "companion">): SystemSources {
  const primary = deriveStar(system.star);
  const c = system.companion;
  if (!c) {
    const L = primary.luminositySolar;
    return {
      mode: "single",
      primary,
      secondary: null,
      centralMassSolar: primary.massSolar,
      luminosity: L,
      companionFlux: 0,
      binaryPeriodYears: null,
      stableOutsideAU: 0,
      stableInsideAU: Infinity,
      habitableZoneAU: habitableZone(L),
      frostLineAU: frostLine(L),
      description: "One star.",
    };
  }
  // The second star is the same age (born together).
  const secondary = deriveStar({ massSolar: c.massSolar, ageGyr: primary.ageGyr, color: c.color });
  const mode: SourceMode =
    c.planetsOrbit === "both"
      ? "both"
      : c.planetsOrbit === "primary"
        ? "primary"
        : c.separationAU <= AUTO_CLOSE_BINARY_AU
          ? "both"
          : "primary";
  const total = primary.massSolar + secondary.massSolar;
  const limits = criticalAU(c, primary.massSolar);
  const binaryPeriodYears = Math.sqrt(Math.pow(c.separationAU, 3) / total);
  if (mode === "both") {
    const L = primary.luminositySolar + secondary.luminositySolar;
    return {
      mode,
      primary,
      secondary,
      centralMassSolar: total,
      luminosity: L,
      companionFlux: 0,
      binaryPeriodYears,
      stableOutsideAU: limits.outside,
      stableInsideAU: Infinity,
      habitableZoneAU: habitableZone(L),
      frostLineAU: frostLine(L),
      description: `Two stars close together (${fmt(c.separationAU)} AU apart): planets circle both, and the pair is one source of light.`,
    };
  }
  const L = primary.luminositySolar;
  // The companion's light at its mean distance from the main star.
  const d = c.separationAU * (1 + (c.eccentricity * c.eccentricity) / 2);
  return {
    mode,
    primary,
    secondary,
    centralMassSolar: primary.massSolar,
    luminosity: L,
    companionFlux: secondary.luminositySolar / (d * d),
    binaryPeriodYears,
    stableOutsideAU: 0,
    stableInsideAU: limits.inside,
    habitableZoneAU: habitableZone(L),
    frostLineAU: frostLine(L),
    description: `A companion star ${fmt(c.separationAU)} AU away: planets circle the main star, inside ${fmt(limits.inside)} AU.`,
  };
}

const fmt = (v: number) => (v >= 10 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v.toFixed(2));

export function habitableZone(luminosity: number): { inner: number; outer: number } {
  return {
    inner: Math.sqrt(luminosity / HZ_HOT_FLUX),
    outer: Math.sqrt(luminosity / HZ_COLD_FLUX),
  };
}

export function frostLine(luminosity: number): number {
  return 2.7 * Math.sqrt(luminosity);
}

// ---- A planet ----------------------------------------------------------------------------------------

export interface LockFacts {
  /** The state the planet is in: spin equals orbit (1:1), 3:2 resonance, or free. */
  state: "locked" | "resonance" | "free";
  /** Tidal locking in the sense the climate cares about (permanent day side and night side). */
  tidallyLocked: boolean;
  /** Estimated time to lock from a 12-hour day, in billions of years (Infinity for giants). */
  timeGyr: number;
  /** Where the answer came from. */
  basis: "estimate" | "chosen";
}

export interface PlanetFacts {
  id: string;
  radiusEarth: number;
  gravityG: number;
  /** Mean density relative to Earth. */
  densityEarth: number;
  periodYears: number;
  periodDays: number;
  perihelionAU: number;
  aphelionAU: number;
  /** L / a^2 (what the planet card calls stellar flux). */
  fluxAtA: number;
  fluxMean: number;
  fluxPerihelion: number;
  fluxAphelion: number;
  eqTempK: number;
  eqTempPerihelionK: number;
  eqTempAphelionK: number;
  /** Where the mean flux puts it relative to the habitable zone. */
  zone: "inside" | "too-hot" | "too-cold";
  lock: LockFacts;
  /** Day length actually used, in hours (the year for a locked planet). */
  dayHours: number;
  /** Days in a year, as the planet counts them. */
  daysPerYear: number;
  hillAU: number;
  /** Stability notes: the orbit being too near a second star, or too close to the star's surface. */
  warnings: string[];
  /** A surface can be built on it (rocky or ocean). */
  canHostSurface: boolean;
}

const eqTemp = (flux: number) => T_BB_1AU * Math.pow(1 - ALBEDO, 0.25) * Math.pow(flux, 0.25);

/** Peale's time for a planet to be tidally locked, in billions of years. */
export function tidalLockTimeGyr(
  aAU: number,
  centralMassSolar: number,
  massEarth: number,
  radiusEarth: number,
  type: PlanetType,
): number {
  if (type === "gas-giant" || type === "ice-giant") return Infinity;
  const a = aAU * AU_M;
  const ms = centralMassSolar * M_SUN_KG;
  const m = massEarth * M_EARTH_KG;
  const r = radiusEarth * R_EARTH_M;
  const omega = (2 * Math.PI) / (12 * 3600);
  const Q = 100;
  const k2 = 0.3;
  const seconds = (omega * Math.pow(a, 6) * 0.4 * m * Q) / (3 * G * ms * ms * k2 * Math.pow(r, 3));
  return seconds / YEAR_S / 1e9;
}

export function derivePlanet(
  system: Pick<SystemInputs, "star" | "companion">,
  p: PlanetBody,
  sources: SystemSources = deriveSources(system),
): PlanetFacts {
  const a = p.semiMajorAU;
  const e = p.eccentricity;
  const radius = radiusOf(p);
  const gravity = p.massEarth / (radius * radius);
  const periodYears = Math.sqrt((a * a * a) / sources.centralMassSolar);
  const L = sources.luminosity;
  const fluxAtA = L / (a * a) + sources.companionFlux;
  const fluxMean = L / (a * a * Math.sqrt(1 - e * e)) + sources.companionFlux;
  const fluxPeri = L / Math.pow(a * (1 - e), 2) + sources.companionFlux;
  const fluxApo = L / Math.pow(a * (1 + e), 2) + sources.companionFlux;

  const timeGyr = tidalLockTimeGyr(a, sources.centralMassSolar, p.massEarth, radius, p.type);
  const age = sources.primary.ageGyr;
  let lock: LockFacts;
  if (p.lock === "locked") {
    lock = { state: "locked", tidallyLocked: true, timeGyr, basis: "chosen" };
  } else if (p.lock === "free") {
    lock = { state: "free", tidallyLocked: false, timeGyr, basis: "chosen" };
  } else if (timeGyr < age) {
    lock =
      e >= 0.2
        ? { state: "resonance", tidallyLocked: false, timeGyr, basis: "estimate" }
        : { state: "locked", tidallyLocked: true, timeGyr, basis: "estimate" };
  } else {
    lock = { state: "free", tidallyLocked: false, timeGyr, basis: "estimate" };
  }
  const periodHours = periodYears * DAYS_PER_YEAR * 24;
  const dayHours = clamp(
    lock.state === "locked"
      ? periodHours
      : lock.state === "resonance"
        ? periodHours * (2 / 3)
        : p.dayHours,
    0.5,
    100000,
  );

  const warnings: string[] = [];
  const surfaceAU = 2.5 * sources.primary.radiusSolar * 0.00465;
  if (a < surfaceAU) {
    warnings.push("Too close to the star: it would be torn apart or swallowed.");
  }
  if (a * (1 - e) < surfaceAU) {
    warnings.push("At its closest it skims the star's surface.");
  }
  if (sources.mode === "both" && a < sources.stableOutsideAU) {
    warnings.push(
      `Unstable: planets around both stars must be farther than about ${fmt(sources.stableOutsideAU)} AU.`,
    );
  }
  if (sources.mode === "primary" && a * (1 + e) > sources.stableInsideAU) {
    warnings.push(
      `Unstable near the companion star: stable only inside about ${fmt(sources.stableInsideAU)} AU.`,
    );
  }

  const zone: PlanetFacts["zone"] =
    fluxMean > HZ_HOT_FLUX ? "too-hot" : fluxMean < HZ_COLD_FLUX ? "too-cold" : "inside";

  return {
    id: p.id,
    radiusEarth: radius,
    gravityG: gravity,
    densityEarth: p.massEarth / (radius * radius * radius),
    periodYears,
    periodDays: periodYears * DAYS_PER_YEAR,
    perihelionAU: a * (1 - e),
    aphelionAU: a * (1 + e),
    fluxAtA,
    fluxMean,
    fluxPerihelion: fluxPeri,
    fluxAphelion: fluxApo,
    eqTempK: eqTemp(fluxMean),
    eqTempPerihelionK: eqTemp(fluxPeri),
    eqTempAphelionK: eqTemp(fluxApo),
    zone,
    lock,
    dayHours,
    daysPerYear: periodHours / dayHours,
    hillAU: hillRadiusAU(a, e, p.massEarth, sources.centralMassSolar),
    warnings,
    canHostSurface: SURFACE_TYPES.includes(p.type),
  };
}

/** The Hill sphere radius: how far a planet's own gravity rules (where moons can stay), in AU. */
export function hillRadiusAU(
  aAU: number,
  e: number,
  massEarth: number,
  centralMassSolar: number,
): number {
  const ratio = (massEarth * M_EARTH_KG) / (3 * centralMassSolar * M_SUN_KG);
  return aAU * (1 - e) * Math.cbrt(ratio);
}

/** The words for where the planet is relative to the habitable zone. */
export function zoneWords(zone: PlanetFacts["zone"]): string {
  return zone === "inside"
    ? "inside the habitable zone"
    : zone === "too-hot"
      ? "inside the habitable zone's hot edge (too hot for liquid water)"
      : "beyond the habitable zone's cold edge (too cold for liquid water)";
}

/** Notes about neighbouring orbits that are too close to each other to stay stable. */
export function spacingWarnings(system: SystemInputs): { id: string; text: string }[] {
  const s = deriveSources(system);
  const sorted = [...system.planets].sort((x, y) => x.semiMajorAU - y.semiMajorAU);
  const out: { id: string; text: string }[] = [];
  for (let i = 0; i + 1 < sorted.length; i++) {
    const a = sorted[i]!;
    const b = sorted[i + 1]!;
    const mu = ((a.massEarth + b.massEarth) * M_EARTH_KG) / (M_SUN_KG * s.centralMassSolar);
    const mutualHill = ((a.semiMajorAU + b.semiMajorAU) / 2) * Math.cbrt(mu / 3);
    const gap = b.semiMajorAU * (1 - b.eccentricity) - a.semiMajorAU * (1 + a.eccentricity);
    if (gap < 3.5 * mutualHill) {
      const name = (p: PlanetBody) => p.name || p.id;
      out.push({
        id: b.id,
        text: `${name(a)} and ${name(b)} are very close to each other: their orbits are likely unstable.`,
      });
    }
  }
  return out;
}

export function warningsFor(system: SystemInputs, planetId: string): string[] {
  const p = system.planets.find((x) => x.id === planetId);
  if (!p) return [];
  return [
    ...derivePlanet(system, p).warnings,
    ...spacingWarnings(system)
      .filter((w) => w.id === planetId || w.text.includes(p.name || p.id))
      .map((w) => w.text),
  ];
}
