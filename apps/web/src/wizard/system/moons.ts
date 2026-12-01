/**
 * Moons and rings (spec stage 5): what a moon's orbit means, the checks that say whether it can
 * last, the tides the moons and the star raise on a planet, and making moons from the seed. Pure.
 *
 * Assumptions, all honest simplifications:
 *  - Kepler's third law with the planet's mass plus the moon's: P = 2 pi sqrt(a^3 / G (M + m)).
 *  - Stability: a moon only stays inside about half of the planet's Hill sphere when it goes round
 *    the same way as the planet, and about 0.7 of it going the other way (Domingos et al. 2006).
 *  - Roche limit for a moon of mean density rho_m round a planet of density rho_p: a solid body
 *    breaks up inside 1.26 R (rho_p / rho_m)^(1/3), a loose pile inside 2.44 R (...)^(1/3). Rings
 *    are material that lives inside the loose limit.
 *  - Tidal locking: Peale's spin-down time, t = w a^6 I Q / (3 G M^2 k2 R^5), I = 0.4 m R^2,
 *    Q = 100, k2 = 0.3, an initial 12-hour day, against the star's age. A locked moon's day is its
 *    orbital period.
 *  - Tidal heating of a moon (Io's formula): 10.5 (k2/Q) G M^2 R^5 n e^2 / a^6 with k2/Q = 0.015
 *    (it reproduces Io's 2 to 3 W/m^2 at its eccentricity of 0.004).
 *  - Tides: the equilibrium tide a body raises on the planet, (3/2)(m/M)(R/d)^3 R, times 0.7 (the
 *    planet is not perfectly fluid). The Moon gives Earth 0.37 m, the Sun 0.17 m, spring tides
 *    (both together) about 0.55 m in the open sea.
 */
import { type Rng, makeRng } from "../core/util.ts";
import { type PlanetFacts, derivePlanet, deriveSources } from "./derive.ts";
import {
  AU_KM,
  G_SI,
  M_EARTH_KG,
  M_MOON_KG,
  M_SUN_KG,
  R_EARTH_KM,
  R_SUN_KM,
  periodSeconds,
} from "./kepler.ts";
import {
  type MoonBody,
  type MoonType,
  type PlanetBody,
  type RingBand,
  type SystemInputs,
} from "./schema.ts";
import type { SystemSources } from "./derive.ts";

const logUniform = (rng: Rng, lo: number, hi: number) =>
  Math.exp(rng.range(Math.log(lo), Math.log(hi)));
const round = (v: number, digits = 3) => Number(v.toPrecision(digits));

/** Mean density in g/cm3 of what each kind of moon is made of. */
export const MOON_DENSITY: Record<MoonType, number> = { rocky: 3.3, icy: 1.8, volcanic: 3.5 };
export const MOON_COLORS: Record<MoonType, string> = {
  rocky: "#b8b0a2",
  icy: "#dfe8ee",
  volcanic: "#d8b04a",
};
export const moonColor = (m: Pick<MoonBody, "type" | "color">): string =>
  m.color ?? MOON_COLORS[m.type];

export const RING_COLORS = { ice: "#e8e2d0", rock: "#a89880", dust: "#9a8a78" } as const;
export const ringColor = (r: Pick<RingBand, "material" | "color">): string =>
  r.color ?? RING_COLORS[r.material];

/** The Earth-Moon tide as the one reference everything is compared to (spring tides, open sea, metres). */
export const EARTH_SPRING_TIDE_M = 0.55;

// ---- The planet a moon circles ---------------------------------------------------------------------------

export interface HostFacts {
  planet: PlanetBody;
  facts: PlanetFacts;
  massKg: number;
  radiusKm: number;
  /** Mean density in g/cm3. */
  densityGcc: number;
  hillKm: number;
}

export function hostFacts(
  system: SystemInputs,
  hostId: string,
  sources: SystemSources = deriveSources(system),
): HostFacts | null {
  const planet = system.planets.find((p) => p.id === hostId);
  if (!planet) return null;
  const facts = derivePlanet(system, planet, sources);
  return {
    planet,
    facts,
    massKg: planet.massEarth * M_EARTH_KG,
    radiusKm: facts.radiusEarth * R_EARTH_KM,
    densityGcc: facts.densityEarth * 5.514,
    hillKm: facts.hillAU * AU_KM,
  };
}

// ---- A moon -----------------------------------------------------------------------------------------------------

export const moonMassKg = (m: Pick<MoonBody, "massLunar" | "radiusKm" | "type">): number =>
  m.massLunar !== null
    ? m.massLunar * M_MOON_KG
    : (4 / 3) * Math.PI * Math.pow(m.radiusKm * 1e3, 3) * MOON_DENSITY[m.type] * 1000;

/** The mass a size and a type give, in lunar masses. */
export const automaticMassLunar = (m: Pick<MoonBody, "radiusKm" | "type">): number =>
  moonMassKg({ ...m, massLunar: null }) / M_MOON_KG;

export interface MoonWarning {
  code:
    | "inside-planet"
    | "roche"
    | "roche-loose"
    | "hill"
    | "hill-edge"
    | "heavy"
    | "crowded"
    | "no-heat"
    | "ring-overlap";
  text: string;
  /** A few words for a list ("Would hit the planet"). */
  short: string;
}

export interface MoonFacts {
  id: string;
  massKg: number;
  massLunar: number;
  densityGcc: number;
  gravityMs2: number;
  /** Days for one trip round the planet (relative to the stars). */
  periodDays: number;
  periKm: number;
  apoKm: number;
  /** Mean distance in planet radii. */
  radii: number;
  retrograde: boolean;
  /** The nearest a solid moon may come, and a loose one (km). */
  rocheSolidKm: number;
  rocheLooseKm: number;
  /** How far out it can stay (km). */
  stableLimitKm: number;
  lockTimeGyr: number;
  locked: boolean;
  /** Length of its own day in hours: its orbit if tidally locked, else not known. */
  dayHours: number | null;
  /** Heat from the planet's pull, W per square metre of surface. */
  heatingWm2: number;
  /** How wide it looks from the planet's surface, degrees (mean distance). */
  apparentDiameterDeg: number;
  /** The range of tide it alone raises on the planet, metres. */
  tideM: number;
  warnings: MoonWarning[];
}

const fmtKm = (km: number) =>
  km >= 1e6
    ? `${(km / 1e6).toFixed(2)} million km`
    : `${Math.round(km).toLocaleString("en-US")} km`;

/** Peale's time to tidal locking, billions of years, for a moon of mass m (kg) and radius R (km). */
export function moonLockTimeGyr(
  aKm: number,
  hostMassKg: number,
  massKg: number,
  radiusKm: number,
): number {
  const a = aKm * 1e3;
  const r = radiusKm * 1e3;
  const omega = (2 * Math.PI) / (12 * 3600);
  const seconds =
    (omega * Math.pow(a, 6) * 0.4 * massKg * 100) /
    (3 * G_SI * hostMassKg * hostMassKg * 0.3 * Math.pow(r, 3));
  return seconds / (365.25 * 86400) / 1e9;
}

/** Tidal heating, W per square metre of the moon's surface. */
export function tidalHeatingWm2(
  aKm: number,
  e: number,
  hostMassKg: number,
  radiusKm: number,
): number {
  const a = aKm * 1e3;
  const R = radiusKm * 1e3;
  const n = Math.sqrt((G_SI * hostMassKg) / (a * a * a));
  const power =
    (10.5 * 0.015 * G_SI * hostMassKg * hostMassKg * Math.pow(R, 5) * n * e * e) / Math.pow(a, 6);
  return power / (4 * Math.PI * R * R);
}

/** The tide a body of mass m at distance d (km) raises on a planet (range in metres). */
export function tideRangeOf(
  massKg: number,
  distanceKm: number,
  host: Pick<HostFacts, "massKg" | "radiusKm">,
): number {
  const ratio = host.radiusKm / distanceKm;
  return 0.7 * 1.5 * (massKg / host.massKg) * ratio * ratio * ratio * host.radiusKm * 1e3;
}

export function deriveMoon(
  system: SystemInputs,
  moon: MoonBody,
  sources: SystemSources = deriveSources(system),
): MoonFacts | null {
  const host = hostFacts(system, moon.hostId, sources);
  if (!host) return null;
  const massKg = moonMassKg(moon);
  const periodDays = periodSeconds(moon.semiMajorKm * 1e3, host.massKg + massKg) / 86400;
  const densityGcc = massKg / ((4 / 3) * Math.PI * Math.pow(moon.radiusKm * 1e3, 3)) / 1000;
  const k = Math.cbrt(host.densityGcc / Math.max(densityGcc, 0.1));
  const rocheSolidKm = 1.26 * host.radiusKm * k;
  const rocheLooseKm = 2.44 * host.radiusKm * k;
  const retrograde = moon.inclinationDeg > 90;
  const stableLimitKm = host.hillKm * (retrograde ? 0.7 : 0.5);
  const a = moon.semiMajorKm;
  const periKm = a * (1 - moon.eccentricity);
  const apoKm = a * (1 + moon.eccentricity);
  const age = sources.primary.ageGyr;
  const lockTimeGyr = moonLockTimeGyr(a, host.massKg, massKg, moon.radiusKm);
  const locked = lockTimeGyr < age;
  const heatingWm2 = tidalHeatingWm2(a, moon.eccentricity, host.massKg, moon.radiusKm);

  const warnings: MoonWarning[] = [];
  if (periKm < host.radiusKm + moon.radiusKm) {
    warnings.push({
      code: "inside-planet",
      short: "Would hit the planet",
      text: "It would hit the planet: its closest point is below the planet's surface.",
    });
  } else if (periKm < rocheSolidKm) {
    warnings.push({
      code: "roche",
      short: "Inside the break-up line",
      text: `Too close: inside the Roche limit (about ${fmtKm(rocheSolidKm)}) the planet's pull tears a moon apart. It would become a ring.`,
    });
  } else if (periKm < rocheLooseKm) {
    warnings.push({
      code: "roche-loose",
      short: "Near the break-up line",
      text: `Close to the Roche limit (about ${fmtKm(rocheLooseKm)} for a loose pile of rubble): only a solid body survives here.`,
    });
  }
  if (apoKm > host.hillKm) {
    warnings.push({
      code: "hill",
      short: "Too far: drifts away",
      text: `Too far: beyond the planet's Hill sphere (${fmtKm(host.hillKm)}) the star's pull wins and the moon is lost.`,
    });
  } else if (apoKm > stableLimitKm) {
    warnings.push({
      code: "hill-edge",
      short: "Probably unstable",
      text: `Probably unstable: orbits ${retrograde ? "going backwards" : "going the planet's way"} last only inside about ${fmtKm(stableLimitKm)} (${retrograde ? "0.7" : "half"} of the Hill sphere).`,
    });
  }
  if (massKg > host.massKg * 0.1) {
    warnings.push({
      code: "heavy",
      short: "A double planet",
      text: "More than a tenth of the planet's mass: this is a double planet, and both circle a point between them.",
    });
  }
  const sameHost = system.moons.filter((x) => x.hostId === moon.hostId && x.id !== moon.id);
  for (const o of sameHost) {
    const om = moonMassKg(o);
    const [inner, outer] = o.semiMajorKm < a ? [o, moon] : [moon, o];
    const mutual =
      ((inner.semiMajorKm + outer.semiMajorKm) / 2) * Math.cbrt((massKg + om) / (3 * host.massKg));
    const gap =
      outer.semiMajorKm * (1 - outer.eccentricity) - inner.semiMajorKm * (1 + inner.eccentricity);
    if (gap < 3.5 * mutual && o.id > moon.id) {
      warnings.push({
        code: "crowded",
        short: "Crowds another moon",
        text: `Very close to another moon (${o.name || o.id}): their orbits are likely unstable.`,
      });
    }
  }
  if (moon.type === "volcanic" && heatingWm2 < 0.05) {
    warnings.push({
      code: "no-heat",
      short: "Nothing heats it",
      text: `Nothing heats it: tides from the planet give only ${heatingWm2.toFixed(3)} W/m² (Io gets about 2). A volcanic moon needs a more eccentric orbit or a bigger planet.`,
    });
  }
  for (const r of system.rings.filter((x) => x.hostId === moon.hostId)) {
    if (a > r.innerRadii * host.radiusKm && a < r.outerRadii * host.radiusKm) {
      warnings.push({
        code: "ring-overlap",
        short: "Sits inside a ring",
        text: `It sits inside a ring (${r.name || r.id}); it would clear a gap there.`,
      });
    }
  }

  return {
    id: moon.id,
    massKg,
    massLunar: massKg / M_MOON_KG,
    densityGcc,
    gravityMs2: (G_SI * massKg) / Math.pow(moon.radiusKm * 1e3, 2),
    periodDays,
    periKm,
    apoKm,
    radii: a / host.radiusKm,
    retrograde,
    rocheSolidKm,
    rocheLooseKm,
    stableLimitKm,
    lockTimeGyr,
    locked,
    dayHours: locked ? periodDays * 24 : null,
    heatingWm2,
    apparentDiameterDeg: (2 * Math.atan(moon.radiusKm / a) * 180) / Math.PI,
    tideM: tideRangeOf(massKg, a, host),
    warnings,
  };
}

/** The distance (km) whose orbit takes `days` days round a planet. */
export function distanceForPeriod(
  system: SystemInputs,
  moon: MoonBody,
  days: number,
): number | null {
  const host = hostFacts(system, moon.hostId);
  if (!host) return null;
  const mu = G_SI * (host.massKg + moonMassKg(moon));
  const n = (2 * Math.PI) / (days * 86400);
  return Math.cbrt(mu / (n * n)) / 1e3;
}

/** The names of moons are the person's; unnamed ones are "<planet> I", "II" in order of distance. */
const ROMAN = [
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
  "IX",
  "X",
  "XI",
  "XII",
  "XIII",
  "XIV",
  "XV",
  "XVI",
];
export function moonLabel(system: SystemInputs, moon: MoonBody, hostLabel: string): string {
  if (moon.name) return moon.name;
  const order = system.moons
    .filter((m) => m.hostId === moon.hostId)
    .sort((a, b) => a.semiMajorKm - b.semiMajorKm);
  const i = order.findIndex((m) => m.id === moon.id);
  return `${hostLabel} ${ROMAN[i] ?? i + 1}`;
}
export function ringLabel(system: SystemInputs, ring: RingBand, hostLabel: string): string {
  if (ring.name) return ring.name;
  const own = system.rings.filter((r) => r.hostId === ring.hostId);
  return own.length > 1 ? `${hostLabel} ring ${own.indexOf(ring) + 1}` : `${hostLabel} rings`;
}

// ---- The two Roche limits, as the diagram draws them ----------------------------------------------------------------

export interface RocheLimits {
  /** Inside this a solid moon is torn apart (km), and what it is worked out for. */
  solidKm: number;
  solidFor: string;
  /** Out to this ring material stays a ring; past it, it clumps into moons (km and planet radii). */
  ringKm: number;
  ringRadii: number;
  ringFor: string;
}

/**
 * Both limits for one planet: the solid-moon limit of the selected moon (a rock moon of density 3.3
 * when a ring or nothing is selected) and the ring limit of the selected ring (ice of density 0.9
 * when nothing, or a moon, is selected). The two are different numbers, and the diagram draws both.
 */
export function rocheLimits(
  system: SystemInputs,
  hostId: string,
  selectedId = "",
  sources: SystemSources = deriveSources(system),
): RocheLimits | null {
  const host = hostFacts(system, hostId, sources);
  if (!host) return null;
  const moon = system.moons.find((m) => m.id === selectedId && m.hostId === hostId);
  const ring = system.rings.find((r) => r.id === selectedId && r.hostId === hostId);
  const moonFacts = moon ? deriveMoon(system, moon, sources) : null;
  const ringFacts = ring ? deriveRing(system, ring, sources) : null;
  const solidKm =
    moonFacts?.rocheSolidKm ?? 1.26 * host.radiusKm * Math.cbrt(host.densityGcc / 3.3);
  const ringRadii = ringFacts?.rocheRadii ?? 2.44 * Math.cbrt(host.densityGcc / 0.9);
  return {
    solidKm,
    solidFor: moonFacts ? "this moon" : "a rock moon",
    ringKm: ringRadii * host.radiusKm,
    ringRadii,
    ringFor: ringFacts ? "this ring" : "ice",
  };
}

// ---- Will its orbit make eclipses ------------------------------------------------------------------------------------

export interface EclipseRegime {
  /** The tilt of the moon's path against the planet's orbit, 0 to 90 degrees (backwards orbits count the same). */
  tiltDeg: number;
  /** The tilt up to which every new moon (and full moon) makes an eclipse somewhere, degrees. */
  limitDeg: number;
  /** The path is flatter than the limit: nearly every new and full moon is an eclipse. */
  flat: boolean;
}

/** The moon's tilt against the size of the eclipse limit (the sun's and moon's radii plus the moon's parallax). */
export function eclipseRegime(
  system: SystemInputs,
  moon: MoonBody,
  sources: SystemSources = deriveSources(system),
): EclipseRegime | null {
  const host = hostFacts(system, moon.hostId, sources);
  if (!host) return null;
  const sunKm = host.planet.semiMajorAU * AU_KM;
  const ang = (r: number, d: number) => Math.asin(Math.min(1, r / d));
  const sunR = ang(sources.primary.radiusSolar * R_SUN_KM, sunKm);
  const moonR = ang(moon.radiusKm, moon.semiMajorKm);
  const parallax = ang(host.radiusKm, moon.semiMajorKm) - ang(host.radiusKm, sunKm);
  const limitDeg = ((sunR + moonR + parallax) * 180) / Math.PI;
  const tiltDeg = moon.inclinationDeg > 90 ? 180 - moon.inclinationDeg : moon.inclinationDeg;
  return { tiltDeg, limitDeg, flat: tiltDeg < limitDeg };
}

// ---- Words for numbers --------------------------------------------------------------------------------------------------

/** A period: hours and minutes under two days ("1 h 30 min"), else days. */
export function periodText(days: number): string {
  if (days < 2) {
    const total = Math.max(1, Math.round(days * 1440));
    const h = Math.floor(total / 60);
    const m = total % 60;
    return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
  }
  return `${days >= 100 ? days.toFixed(0) : days >= 10 ? days.toFixed(1) : days.toFixed(2)} days`;
}

const BIG = [
  [1e18, "quintillion"],
  [1e15, "quadrillion"],
  [1e12, "trillion"],
  [1e9, "billion"],
  [1e6, "million"],
  [1e3, "thousand"],
] as const;

/** A count of tonnes in words ("180 trillion tonnes"). Never uses an exponent. */
export function tonnesWords(tonnes: number): string {
  for (const [v, name] of BIG) {
    if (tonnes >= v) {
      const x = tonnes / v;
      return `${x >= 100 ? Math.round(x) : Number(x.toPrecision(2))} ${name} tonnes`;
    }
  }
  return `${Math.round(tonnes)} tonnes`;
}

/** Saturn's rings weigh about 1.5e19 kg. */
const SATURN_RINGS_E15KG = 15000;

/** A ring's mass against Saturn's rings, with the plain count of tonnes. */
export function ringMassWords(massE15kg: number): string {
  const ratio = massE15kg / SATURN_RINGS_E15KG;
  const tonnes = tonnesWords(massE15kg * 1e12);
  const share =
    ratio >= 10
      ? `${Math.round(ratio)} times`
      : ratio >= 0.95
        ? `${ratio.toFixed(1)} times`
        : ratio >= 0.095
          ? `${ratio.toFixed(2)} of`
          : ratio >= 0.00095
            ? `${Number(ratio.toPrecision(1))} of`
            : "much less than a thousandth of";
  return `about ${share} Saturn's rings (${tonnes})`;
}

// ---- Rings ---------------------------------------------------------------------------------------------------------

export interface RingFacts {
  innerKm: number;
  outerKm: number;
  /** The outer edge a ring of this material can have before it clumps into moons (loose Roche limit), planet radii. */
  rocheRadii: number;
  /** Rough mass of the band in 1e15 kg (a sheet of surface density 100 to 1000 kg/m2 by thickness). */
  massE15kg: number;
  warnings: string[];
}

export function deriveRing(
  system: SystemInputs,
  ring: RingBand,
  sources: SystemSources = deriveSources(system),
): RingFacts | null {
  const host = hostFacts(system, ring.hostId, sources);
  if (!host) return null;
  const rhoRing = ring.material === "ice" ? 0.9 : ring.material === "rock" ? 2.5 : 1.5;
  const rocheRadii = 2.44 * Math.cbrt(host.densityGcc / rhoRing);
  const innerKm = ring.innerRadii * host.radiusKm;
  const outerKm = ring.outerRadii * host.radiusKm;
  const area = Math.PI * (outerKm * outerKm - innerKm * innerKm) * 1e6; // m2
  const sigma = 20 + 800 * ring.density; // kg/m2
  const warnings: string[] = [];
  if (ring.outerRadii <= ring.innerRadii) {
    warnings.push("The outer edge must be farther out than the inner edge.");
  }
  if (ring.outerRadii > rocheRadii) {
    warnings.push(
      `The outer part is beyond the Roche limit (${rocheRadii.toFixed(1)} planet radii for ${ring.material}): out there the material would clump into moons.`,
    );
  }
  const stable = host.hillKm * 0.5;
  if (outerKm > stable) warnings.push("The ring reaches past where anything can stay in orbit.");
  for (const m of system.moons.filter((x) => x.hostId === ring.hostId)) {
    if (m.semiMajorKm > innerKm && m.semiMajorKm < outerKm) {
      warnings.push(`A moon (${m.name || m.id}) orbits inside this ring.`);
    }
  }
  return { innerKm, outerKm, rocheRadii, massE15kg: (area * sigma) / 1e15, warnings };
}

// ---- Tides ----------------------------------------------------------------------------------------------------------

export interface TideFacts {
  /** What each moon alone raises, metres (range from low tide to high tide, open sea). */
  moons: { id: string; rangeM: number }[];
  /** What the star raises. */
  starM: number;
  /** All pulling together (new and full moon: spring tides). */
  springM: number;
  /** The biggest moon against the star (quarter moons: neap tides). */
  neapM: number;
  strength: "almost none" | "weak" | "moderate" | "strong" | "extreme";
  /** A gas or ice giant: no sea and no coast, so no tide to speak of (the pull only stretches its cloud tops). */
  gaseous: boolean;
  /** The tide is strong enough on this world itself to be a warning (above 3 m, and it is the world being built). */
  alert: boolean;
  /** A big moon holds the axis steady: without one, the tilt wanders over millions of years. */
  stabilisesTilt: boolean;
  /** Plain sentence. */
  words: string;
}

export function tideWords(rangeM: number): TideFacts["strength"] {
  return rangeM < 0.1
    ? "almost none"
    : rangeM < 0.3
      ? "weak"
      : rangeM < 1
        ? "moderate"
        : rangeM < 3
          ? "strong"
          : "extreme";
}

export function deriveTides(
  system: SystemInputs,
  hostId: string,
  sources: SystemSources = deriveSources(system),
): TideFacts | null {
  const host = hostFacts(system, hostId, sources);
  if (!host) return null;
  const moons = system.moons
    .filter((m) => m.hostId === hostId)
    .map((m) => ({
      id: m.id,
      rangeM: tideRangeOf(moonMassKg(m), m.semiMajorKm, host),
      m: moonMassKg(m),
    }));
  const starM = tideRangeOf(
    sources.centralMassSolar * M_SUN_KG,
    host.planet.semiMajorAU * AU_KM,
    host,
  );
  const sum = moons.reduce((s, x) => s + x.rangeM, 0) + starM;
  const biggest = Math.max(0, ...moons.map((x) => x.rangeM));
  const springM = sum;
  const neapM = Math.abs(biggest - starM) + (sum - biggest - starM);
  const strength = tideWords(springM);
  const stabilisesTilt = moons.some((x) => x.m / host.massKg > 0.002);
  const gaseous = host.planet.type === "gas-giant" || host.planet.type === "ice-giant";
  const words =
    moons.length === 0
      ? `No moons: only the star raises tides, ${strength === "almost none" ? "and they are almost none" : `${strength}`} (${springM.toFixed(2)} m).`
      : moons.length > 1
        ? `Tides are ${strength}: ${springM.toFixed(2)} m at the highest tides, ${neapM.toFixed(2)} m at the lowest (Earth: about ${EARTH_SPRING_TIDE_M} m).`
        : `Tides are ${strength}: ${springM.toFixed(2)} m at new and full moon, ${neapM.toFixed(2)} m at the quarters (Earth: about ${EARTH_SPRING_TIDE_M} m).`;
  return {
    moons: moons.map(({ id, rangeM }) => ({ id, rangeM })),
    starM,
    springM,
    neapM,
    strength,
    gaseous,
    alert: !gaseous && hostId === system.hostId && springM > 3,
    stabilisesTilt,
    words,
  };
}

/** Whether the moons stage has said anything about tides yet (so the surface should use them). */
export const tidesKnown = (s: SystemInputs): boolean =>
  s.made.moons || s.edited.moons || s.moons.length > 0 || s.rings.length > 0;

/** The tide range written to the host's planet card, or undefined while the moons stage is untouched. */
export function hostTideRangeM(system: SystemInputs): number | undefined {
  if (!tidesKnown(system)) return undefined;
  const t = deriveTides(system, system.hostId);
  return t ? round(t.springM, 3) : undefined;
}

// ---- Making moons and rings ------------------------------------------------------------------------------------------

export function newId(prefix: string, taken: readonly { id: string }[]): string {
  let n = taken.length + 1;
  while (taken.some((x) => x.id === `${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

function makeMoon(
  rng: Rng,
  id: string,
  hostId: string,
  host: HostFacts,
  a: number,
  radiusKm: number,
  sources: SystemSources,
  opts: { retro?: boolean; eMax?: number } = {},
): MoonBody {
  const e = opts.retro
    ? rng.range(0.1, 0.4)
    : round(Math.pow(rng.next(), 2) * (opts.eMax ?? 0.03), 2);
  const beyondFrost = host.planet.semiMajorAU > sources.frostLineAU * 0.9;
  let type: MoonType =
    beyondFrost || host.planet.type === "gas-giant" || host.planet.type === "ice-giant"
      ? a > host.radiusKm * 6 || beyondFrost
        ? "icy"
        : "rocky"
      : "rocky";
  const heat = tidalHeatingWm2(a, Math.max(e, 0.004), host.massKg, radiusKm);
  if (heat > 0.5 && radiusKm > 200) type = "volcanic";
  else if (heat > 0.5) type = "rocky";
  const inc = opts.retro
    ? rng.range(140, 175)
    : rng.next() < 0.1
      ? rng.range(6, 25)
      : rng.range(0, 5);
  return {
    id,
    hostId,
    name: "",
    type,
    radiusKm: round(radiusKm, 3),
    massLunar: null,
    semiMajorKm: round(a, 4),
    eccentricity: e,
    inclinationDeg: round(inc, 2),
    phaseDeg: Math.round(rng.range(0, 360)),
    nodeDeg: Math.round(rng.range(0, 360)),
    color: null,
    locked: false,
  };
}

/** Moons and rings for one planet, from the world seed. Locked moons and rings stay where they are. */
export function generateForPlanet(
  rng: Rng,
  system: SystemInputs,
  hostId: string,
  sources: SystemSources,
  existing: { moons: MoonBody[]; rings: RingBand[] },
): { moons: MoonBody[]; rings: RingBand[] } {
  const host = hostFacts(system, hostId, sources);
  const keptMoons = existing.moons.filter((m) => m.hostId === hostId && m.locked);
  const keptRings = existing.rings.filter((r) => r.hostId === hostId && r.locked);
  if (!host) return { moons: keptMoons, rings: keptRings };
  const type = host.planet.type;
  const giant = type === "gas-giant" || type === "ice-giant";
  const isHost = hostId === system.hostId;
  const R = host.radiusKm;
  const moons = [...keptMoons];
  const rings = [...keptRings];
  const taken = (): { id: string }[] => [...existing.moons, ...moons];
  const nextMoonId = () => newId("m", taken());

  // Rings first: moons stay clear of them.
  const ringP =
    type === "gas-giant" ? 0.55 : type === "ice-giant" ? 0.45 : type === "ocean" ? 0.03 : 0.04;
  let ringOuterKm = 0;
  for (const r of rings) ringOuterKm = Math.max(ringOuterKm, r.outerRadii * R);
  if (keptRings.length === 0 && rng.next() < ringP) {
    const material = host.planet.semiMajorAU > sources.frostLineAU * 0.9 || giant ? "ice" : "rock";
    const inner = round(rng.range(1.1, giant ? 1.7 : 1.5), 3);
    const roche = 2.44 * Math.cbrt(host.densityGcc / (material === "ice" ? 0.9 : 2.5));
    const outer = round(Math.min(roche * 0.95, inner * rng.range(1.35, 2.1)), 3);
    if (outer > inner * 1.1) {
      rings.push({
        id: newId("r", [...existing.rings, ...rings]),
        hostId,
        name: "",
        innerRadii: inner,
        outerRadii: outer,
        density: round(rng.range(giant ? 0.35 : 0.2, 0.9), 2),
        material,
        gaps: rng.int(giant ? 4 : 2),
        color: null,
        locked: false,
      });
      ringOuterKm = outer * R;
    }
  }

  const hillCap = host.hillKm * 0.45;
  const minA = Math.max(2.6 * R, ringOuterKm * 1.25);
  const clear = (a: number) =>
    moons.every((m) => a > m.semiMajorKm * 1.25 || a < m.semiMajorKm / 1.25);

  if (giant) {
    const count = type === "gas-giant" ? 2 + rng.int(7) : 1 + rng.int(5);
    let a = minA * rng.range(1, 1.5);
    let made = 0;
    while (made < count && a < hillCap) {
      if (clear(a)) {
        const big = rng.next() < 0.35;
        const radius = big ? logUniform(rng, 500, 2700) : logUniform(rng, 8, 400);
        const far = a > hillCap * 0.5 && rng.next() < 0.5;
        moons.push(
          makeMoon(
            rng,
            nextMoonId(),
            hostId,
            host,
            a,
            radius,
            sources,
            far ? { retro: true, eMax: 0.4 } : { eMax: 0.02 },
          ),
        );
        made++;
      }
      a *= rng.range(1.35, 2.1);
    }
  } else {
    // Rocky or ocean: a large moon sometimes (the one the world's sky and tides care about), small captured ones rarely.
    const p = isHost
      ? 0.7
      : host.planet.semiMajorAU < 0.4 * Math.sqrt(sources.luminosity)
        ? 0.08
        : 0.3;
    if (rng.next() < p && hillCap > minA * 1.2) {
      if (isHost || rng.next() < 0.4) {
        const ratio = logUniform(rng, 0.0004, 0.02);
        const massKg = ratio * host.massKg;
        const radius = Math.cbrt((3 * massKg) / (4 * Math.PI * 3300)) / 1e3;
        const a = Math.min(hillCap, Math.max(minA, R * logUniform(rng, 12, 70)));
        moons.push(makeMoon(rng, nextMoonId(), hostId, host, a, radius, sources, { eMax: 0.07 }));
      } else {
        const n = 1 + rng.int(2);
        for (let i = 0; i < n; i++) {
          const a = Math.min(hillCap, Math.max(minA, R * logUniform(rng, 2.8, 30)));
          if (clear(a))
            moons.push(
              makeMoon(rng, nextMoonId(), hostId, host, a, logUniform(rng, 5, 120), sources, {
                eMax: 0.05,
              }),
            );
        }
      }
    }
  }
  moons.sort((x, y) => x.semiMajorKm - y.semiMajorKm);
  return { moons, rings };
}

/**
 * Makes the moons and rings of every planet (or of the one planet `only`). A locked moon or ring
 * stays; the rest of a planet's are made again. Writes into the draft it is given.
 */
export function generateMoonsInto(seed: number, system: SystemInputs, only?: string): void {
  const sources = deriveSources(system);
  const rng = makeRng(seed, "moons", system.seedOffset);
  const out = { moons: [] as MoonBody[], rings: [] as RingBand[] };
  const idsTaken = { moons: [] as MoonBody[], rings: [] as RingBand[] };
  for (const p of system.planets) {
    if (only !== undefined && p.id !== only) {
      out.moons.push(...system.moons.filter((m) => m.hostId === p.id));
      out.rings.push(...system.rings.filter((r) => r.hostId === p.id));
      idsTaken.moons = out.moons;
      idsTaken.rings = out.rings;
      continue;
    }
    const r = generateForPlanet(rng.fork(`planet-${p.id}`), system, p.id, sources, {
      moons: system.moons.concat(idsTaken.moons),
      rings: system.rings.concat(idsTaken.rings),
    });
    // Ids: unique across planets (a locked one keeps its id).
    for (const m of r.moons) {
      if (out.moons.some((x) => x.id === m.id)) m.id = newId("m", [...out.moons, ...system.moons]);
      out.moons.push(m);
    }
    for (const x of r.rings) {
      if (out.rings.some((y) => y.id === x.id)) x.id = newId("r", [...out.rings, ...system.rings]);
      out.rings.push(x);
    }
    idsTaken.moons = out.moons;
    idsTaken.rings = out.rings;
  }
  system.moons = out.moons;
  system.rings = out.rings;
  system.made.moons = true;
}

/** Drops moons and rings whose planet is gone. */
export function pruneMoons(system: SystemInputs): void {
  const ids = new Set(system.planets.map((p) => p.id));
  system.moons = system.moons.filter((m) => ids.has(m.hostId));
  system.rings = system.rings.filter((r) => ids.has(r.hostId));
}

// ---- Editing -------------------------------------------------------------------------------------------------------------

/** A moon at a distance (default: a Moon-like one for a world, a small one for others). Returns its id. */
export function addMoon(
  s: SystemInputs,
  seed: number,
  hostId: string,
  at?: { semiMajorKm?: number; phaseDeg?: number },
): string | null {
  const host = hostFacts(s, hostId);
  if (!host) return null;
  const id = newId("m", s.moons);
  const rng = makeRng(seed, "add-moon", s.seedOffset, id);
  const giant = host.planet.type === "gas-giant" || host.planet.type === "ice-giant";
  const own = s.moons.filter((m) => m.hostId === hostId);
  const farthest = Math.max(0, ...own.map((m) => m.semiMajorKm));
  const a =
    at?.semiMajorKm ??
    (farthest > 0 ? farthest * 1.6 : giant ? host.radiusKm * 6 : host.radiusKm * 30);
  const radius = giant ? 400 : Math.max(20, host.radiusKm * 0.27);
  const moon = makeMoon(
    rng,
    id,
    hostId,
    host,
    Math.min(a, host.hillKm * 0.45),
    radius,
    deriveSources(s),
    {
      eMax: 0.02,
    },
  );
  if (at?.phaseDeg !== undefined) moon.phaseDeg = at.phaseDeg;
  s.moons.push(moon);
  s.moons.sort((x, y) => x.semiMajorKm - y.semiMajorKm);
  s.edited.moons = true;
  return id;
}

export function patchMoon(s: SystemInputs, id: string, patch: Partial<MoonBody>): void {
  const m = s.moons.find((x) => x.id === id);
  if (!m) return;
  Object.assign(m, patch);
  if (!("locked" in patch && Object.keys(patch).length === 1)) s.edited.moons = true;
  if ("semiMajorKm" in patch) s.moons.sort((x, y) => x.semiMajorKm - y.semiMajorKm);
}

export function removeMoon(s: SystemInputs, id: string): void {
  s.moons = s.moons.filter((m) => m.id !== id);
  s.edited.moons = true;
}

export function addRing(s: SystemInputs, hostId: string): string | null {
  const host = hostFacts(s, hostId);
  if (!host) return null;
  const id = newId("r", s.rings);
  const material = host.planet.semiMajorAU > deriveSources(s).frostLineAU * 0.9 ? "ice" : "rock";
  s.rings.push({
    id,
    hostId,
    name: "",
    innerRadii: 1.4,
    outerRadii: 2.2,
    density: 0.6,
    material,
    gaps: 1,
    color: null,
    locked: false,
  });
  s.edited.moons = true;
  return id;
}

export function patchRing(s: SystemInputs, id: string, patch: Partial<RingBand>): void {
  const r = s.rings.find((x) => x.id === id);
  if (!r) return;
  Object.assign(r, patch);
  if (!("locked" in patch && Object.keys(patch).length === 1)) s.edited.moons = true;
}

export function removeRing(s: SystemInputs, id: string): void {
  s.rings = s.rings.filter((r) => r.id !== id);
  s.edited.moons = true;
}
