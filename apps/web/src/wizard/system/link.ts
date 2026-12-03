/**
 * The link between the solar system and the surface: the world being built is one planet of the
 * system (`hostId`), and the planet-card values the system determines are written into
 * `inputs.planet` whenever the system is edited. The surface stages keep reading `inputs.planet`
 * (so they are marked out of date by the same input hash as before); the card shows those values
 * as coming from the system.
 *
 * Derived from the system: radiusEarth, gravityG, axialTiltDeg, dayHours, spin, fluxEarth,
 * eccentricity, tidallyLocked, yearDays. Surface-only (never touched here): greenhouseOffsetC,
 * seaLevelM, biosphere.
 *
 * Worlds saved before the system existed get a default system built around their planet card
 * (`defaultSystemFor`), made so that deriving it gives back exactly the card's values: nothing
 * changes for them until the person edits the system.
 */
import type { PlanetCard, WorldInputs } from "../core/worldState.ts";
import {
  DAYS_PER_YEAR,
  SURFACE_FLUX_MAX,
  SURFACE_FLUX_MIN,
  derivePlanet,
  deriveSources,
  radiusOf,
} from "./derive.ts";
import { hostTideRangeM, pruneMoons } from "./moons.ts";
import { type PlanetBody, SURFACE_TYPES, type SystemInputs, systemSchema } from "./schema.ts";

/** A day this long on a card without a `tidallyLocked` flag means locked (the old sentinel). */
export const LEGACY_LOCKED_DAY_HOURS = 50000;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Keys of the planet card that the system determines. */
export const DERIVED_CARD_KEYS = [
  "radiusEarth",
  "gravityG",
  "axialTiltDeg",
  "dayHours",
  "spin",
  "fluxEarth",
  "eccentricity",
  "tidallyLocked",
  "yearDays",
] as const;
export type DerivedCardKey = (typeof DERIVED_CARD_KEYS)[number];

export const HOST_ID = "world";

/** A skeleton system (the Sun and this world) that gives back exactly the planet card's values. */
export function defaultSystemFor(planet: PlanetCard, name: string): SystemInputs {
  const radius = planet.radiusEarth;
  const flux = Math.max(planet.fluxEarth, 1e-4);
  const body: PlanetBody = {
    id: HOST_ID,
    name,
    type: "rocky",
    semiMajorAU: 1 / Math.sqrt(flux),
    eccentricity: planet.eccentricity,
    massEarth: Math.max(0.001, planet.gravityG * radius * radius),
    radiusEarth: radius,
    axialTiltDeg: planet.axialTiltDeg,
    dayHours: planet.dayHours,
    spin: planet.spin,
    lock: "auto",
    periapsisDeg: 0,
    phaseDeg: 0,
    color: null,
  };
  const system = systemSchema.parse({ planets: [body], hostId: HOST_ID });
  // "auto" only where the estimate agrees with what the card says; otherwise keep the card's word.
  const wanted = planet.tidallyLocked ?? planet.dayHours >= LEGACY_LOCKED_DAY_HOURS;
  const f = derivePlanet(system, system.planets[0]!);
  const agrees = wanted ? f.lock.tidallyLocked : f.lock.state === "free";
  if (!agrees) system.planets[0]!.lock = wanted ? "locked" : "free";
  return system;
}

/** The inputs' system, or the default one around the planet card when there is none. */
export function systemOf(inputs: Pick<WorldInputs, "system" | "planet" | "name">): SystemInputs {
  return inputs.system ?? defaultSystemFor(inputs.planet, inputs.name);
}

export function hostOf(system: SystemInputs): PlanetBody {
  return system.planets.find((p) => p.id === system.hostId) ?? system.planets[0]!;
}

/** Makes a system consistent: a star, at least one planet, unique ids, a host that exists. */
export function normaliseSystem(system: SystemInputs): void {
  const seen = new Set<string>();
  system.planets = system.planets.filter((p) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
  if (system.planets.length === 0) {
    system.planets.push({
      ...defaultSystemFor(
        {
          radiusEarth: 1,
          gravityG: 1,
          axialTiltDeg: 23.4,
          dayHours: 24,
          spin: "prograde",
          fluxEarth: 1,
          eccentricity: 0.017,
          greenhouseOffsetC: 0,
          seaLevelM: 0,
          biosphere: "complex",
        },
        "World",
      ).planets[0]!,
    });
  }
  if (!system.planets.some((p) => p.id === system.hostId)) {
    const pick = system.planets.find((p) => SURFACE_TYPES.includes(p.type)) ?? system.planets[0]!;
    system.hostId = pick.id;
  }
  pruneMoons(system);
}

/** What the system determines on the planet card, for the host planet. */
export type DerivedCard = Pick<
  PlanetCard,
  Exclude<DerivedCardKey, "tidallyLocked" | "yearDays">
> & {
  tidallyLocked: boolean;
  yearDays: number;
};

export function deriveCard(system: SystemInputs): DerivedCard {
  const host = hostOf(system);
  const sources = deriveSources(system);
  const f = derivePlanet(system, host, sources);
  return {
    radiusEarth: clamp(radiusOf(host), 0.05, 20),
    gravityG: clamp(f.gravityG, 0.05, 20),
    axialTiltDeg: host.axialTiltDeg,
    dayHours: f.dayHours,
    spin: host.spin,
    fluxEarth: clamp(f.fluxAtA, 0, 50),
    eccentricity: host.eccentricity,
    tidallyLocked: f.lock.tidallyLocked,
    yearDays: f.periodYears * DAYS_PER_YEAR,
  };
}

/** Writes the derived values into the planet card (mutates the draft). */
export function syncPlanetFromSystem(draft: WorldInputs): void {
  if (!draft.system) return;
  Object.assign(draft.planet, deriveCard(draft.system));
  // Tides come from the moons (and the star) once the moons stage has said anything; before that
  // the card has none, so a world saved before moons existed keeps its erosion exactly.
  const tide = hostTideRangeM(draft.system);
  if (tide === undefined) delete draft.planet.tideRangeM;
  else draft.planet.tideRangeM = tide;
}

/**
 * The one way to change the system: makes it exist, lets `fn` change it, keeps it consistent and
 * writes the planet card. Use inside `session.edit(label, (d) => editSystem(d, (s) => ...))`.
 */
export function editSystem(draft: WorldInputs, fn: (system: SystemInputs) => void): void {
  draft.system ??= defaultSystemFor(draft.planet, draft.name);
  fn(draft.system);
  normaliseSystem(draft.system);
  syncPlanetFromSystem(draft);
}

/**
 * Short strings for what the surface reads from the star and the orbit, so that "why is climate
 * out of date" can say "The star changed" or "This world's orbit changed" (see engine/reasons.ts).
 */
export function systemKeys(inputs: WorldInputs): { star: string; orbit: string } {
  const s = systemOf(inputs);
  const c = s.companion;
  const host = hostOf(s);
  return {
    star: JSON.stringify([
      s.star.massSolar,
      s.star.ageGyr,
      c ? [c.massSolar, c.separationAU, c.eccentricity, c.planetsOrbit] : null,
    ]),
    orbit: JSON.stringify([host.id, host.semiMajorAU, host.eccentricity]),
  };
}

// ---- Limits ----------------------------------------------------------------------------------------------

export interface SystemLimits {
  starMass: [number, number];
  semiMajorAU: [number, number];
  eccentricity: number;
  /** The mean flux the surface model is tuned for; null in myth mode. */
  hostFlux: [number, number] | null;
}

/** The honest bounds: what is physical, and what myth mode allows. */
export function systemLimits(mythMode: boolean): SystemLimits {
  return mythMode
    ? {
        starMass: [0.01, 500],
        semiMajorAU: [0.005, 5000],
        eccentricity: 0.95,
        hostFlux: null,
      }
    : {
        starMass: [0.08, 150],
        semiMajorAU: [0.01, 300],
        eccentricity: 0.9,
        hostFlux: [SURFACE_FLUX_MIN, SURFACE_FLUX_MAX],
      };
}

/** The distances a planet may be given: for the world being built, keeping its flux in range. */
export function orbitRangeAU(
  system: SystemInputs,
  planet: PlanetBody,
  mythMode: boolean,
  /** False for another star's system: no planet there is the world being built. */
  home = true,
): [number, number] {
  const lim = systemLimits(mythMode);
  let [lo, hi] = lim.semiMajorAU;
  if (home && planet.id === system.hostId && lim.hostFlux) {
    const s = deriveSources(system);
    const k = Math.pow(1 - planet.eccentricity ** 2, 0.25);
    lo = Math.max(lo, Math.sqrt(s.luminosity / lim.hostFlux[1]) / k);
    hi = Math.min(hi, Math.sqrt(s.luminosity / lim.hostFlux[0]) / k);
    if (hi < lo) hi = lo * 1.01;
  }
  return [lo, hi];
}

/** Whether the world is within the range its surface model is tuned for (flux 0.1 to 5). */
export function fluxInRange(flux: number): boolean {
  return flux >= SURFACE_FLUX_MIN && flux <= SURFACE_FLUX_MAX;
}
