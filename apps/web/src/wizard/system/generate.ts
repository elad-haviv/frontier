/**
 * Making a system from the world seed (spec: "the wizard makes planets from the disc: rocky ones
 * inside the frost line, gas and ice giants outside; spacing grows with distance"), and the
 * per-parameter "Random". Deterministic: the same seed, the same `seedOffset` and the same inputs
 * always give the same system. Each press of "Generate system" moves `seedOffset` on by one.
 */
import { type Rng, makeRng } from "../core/util.ts";
import { deriveSources, frostLine } from "./derive.ts";
import { hostOf, normaliseSystem, systemLimits } from "./link.ts";
import { generateMoonsInto } from "./moons.ts";
import { type PlanetBody, type PlanetType, type SystemInputs } from "./schema.ts";
import { generateSmallInto } from "./smallBodies.ts";

const logUniform = (rng: Rng, lo: number, hi: number) =>
  Math.exp(rng.range(Math.log(lo), Math.log(hi)));
const round = (v: number, digits = 3) => Number(v.toPrecision(digits));

/** A star mass for a world that can have life: mostly from red-orange to yellow-white dwarfs. */
export function randomStarMass(rng: Rng): number {
  return round(logUniform(rng, 0.3, 1.7), 2);
}

/** Letters for naming planets: "b", "c", ... as astronomers do after the star. */
export function planetLetter(index: number): string {
  return String.fromCharCode(98 + (index % 25));
}

export function newPlanetId(system: SystemInputs): string {
  let n = system.planets.length + 1;
  while (system.planets.some((p) => p.id === `p${n}`)) n++;
  return `p${n}`;
}

/** One planet at a given distance, its type following the frost line. */
export function randomPlanet(
  rng: Rng,
  id: string,
  aAU: number,
  frostAU: number,
  forceType?: PlanetType,
): PlanetBody {
  let type: PlanetType;
  if (forceType) type = forceType;
  else if (aAU < frostAU * 0.9) type = rng.next() < 0.12 ? "ocean" : "rocky";
  else if (aAU < frostAU * 2.5) type = rng.next() < 0.65 ? "gas-giant" : "ice-giant";
  else {
    const r = rng.next();
    type = r < 0.55 ? "ice-giant" : r < 0.8 ? "gas-giant" : "rocky";
  }
  const massEarth =
    type === "rocky"
      ? logUniform(rng, 0.1, 4)
      : type === "ocean"
        ? logUniform(rng, 0.6, 6)
        : type === "ice-giant"
          ? logUniform(rng, 8, 40)
          : logUniform(rng, 40, 1500);
  const giant = type === "gas-giant" || type === "ice-giant";
  const tilt = rng.next() < 0.2 ? rng.range(0, 5) : rng.range(5, 40);
  return {
    id,
    name: "",
    type,
    semiMajorAU: round(aAU, 3),
    eccentricity: round(Math.pow(rng.next(), 3) * (giant ? 0.2 : 0.25), 2),
    massEarth: round(massEarth, 3),
    radiusEarth: null,
    axialTiltDeg: giant && rng.next() < 0.15 ? round(rng.range(80, 100), 3) : round(tilt, 3),
    dayHours: round(giant ? rng.range(8, 20) : logUniform(rng, 12, 60), 3),
    spin: rng.next() < 0.9 ? "prograde" : "retrograde",
    lock: "auto",
    periapsisDeg: Math.round(rng.range(0, 360)),
    phaseDeg: Math.round(rng.range(0, 360)),
    color: null,
  };
}

/** Planet orbits for a star: spacing grows with distance; the world being built stays where it is. */
export function generatePlanets(
  rng: Rng,
  system: SystemInputs,
  keep: PlanetBody | null,
): PlanetBody[] {
  const s = deriveSources(system);
  const frost = s.frostLineAU;
  const surface = 2.5 * s.primary.radiusSolar * 0.00465;
  const inner = Math.max(surface * 1.5, 0.3 * Math.sqrt(s.luminosity), s.stableOutsideAU * 1.05);
  const outerCap = Math.min(s.stableInsideAU * 0.9, 80 * Math.max(1, Math.sqrt(s.luminosity)));
  const count = 3 + rng.int(5);
  const out: PlanetBody[] = [];
  let a = inner * rng.range(0.9, 1.4);
  let n = 0;
  while (out.length < count && a < outerCap) {
    const tooNearKept = keep !== null && a > keep.semiMajorAU / 1.35 && a < keep.semiMajorAU * 1.35;
    if (!tooNearKept) {
      n++;
      out.push(randomPlanet(rng, `p${n}`, a, frost));
    }
    a *= rng.range(1.4, 1.95);
  }
  if (keep) out.push(keep);
  out.sort((x, y) => x.semiMajorAU - y.semiMajorAU);
  // Name them in order of distance; the world's planet keeps its own name.
  let i = 0;
  const kept = keep?.id;
  const named = out.map((p) => (p.id === kept ? p : { ...p, name: planetLetter(i++) }));
  return named;
}

/**
 * Generate the system from the seed. Stages that are locked are left alone. The world being built
 * stays: its own values are kept, and when the star changes it moves so that it gets the same
 * light as before (so its climate does not jump).
 */
export function generateSystem(
  seed: number,
  system: SystemInputs,
  mythMode: boolean,
): SystemInputs {
  const next = structuredClone(system);
  next.seedOffset = system.seedOffset + 1;
  const rng = makeRng(seed, "system", next.seedOffset);
  const lim = systemLimits(mythMode);
  const oldSources = deriveSources(system);
  if (!next.locks.star) {
    next.star = {
      ...next.star,
      massSolar: Math.min(
        lim.starMass[1],
        Math.max(lim.starMass[0], randomStarMass(rng.fork("star"))),
      ),
      ageGyr: null,
      color: null,
    };
    next.edited.star = false;
  }
  if (!next.locks.planets) {
    const newSources = deriveSources(next);
    let host = hostOf(next);
    host = { ...host };
    // Same light as before at the new star (as far as the flux is concerned).
    const ratio = Math.sqrt(newSources.luminosity / oldSources.luminosity);
    host.semiMajorAU = round(Math.max(0.005, host.semiMajorAU * ratio), 4);
    next.planets = generatePlanets(rng.fork("planets"), next, host);
    next.hostId = host.id;
    next.edited.planets = false;
  }
  normaliseSystem(next);
  // Moons, rings, belts and comets last: they depend on the planets. A locked stage is left alone.
  if (!next.locks.moons) {
    generateMoonsInto(seed, next);
    next.edited.moons = false;
  }
  if (!next.locks.small) {
    generateSmallInto(seed, next);
    next.edited.small = false;
  }
  return next;
}

// ---- Per-parameter Random ---------------------------------------------------------------------------

export type RandomKey =
  | "starMass"
  | "starAge"
  | "starMetallicity"
  | "companionMass"
  | "companionSeparation"
  | "distance"
  | "eccentricity"
  | "mass"
  | "tilt"
  | "day";

/** A random value for one parameter, in the range that makes a sensible world for that planet. */
export function randomValue(
  key: RandomKey,
  seed: number,
  system: SystemInputs,
  planet: PlanetBody | null,
): number {
  const rng = makeRng(seed, "random", key, system.seedOffset, planet?.id ?? "-");
  const s = deriveSources(system);
  switch (key) {
    case "starMass":
      return randomStarMass(rng);
    case "starAge":
      return round(s.primary.lifetimeGyr * rng.range(0.1, 0.85), 3);
    case "starMetallicity":
      return round(rng.range(-0.5, 0.3), 2);
    case "companionMass":
      return round(logUniform(rng, 0.1, Math.max(0.12, s.primary.massSolar)), 2);
    case "companionSeparation":
      return round(logUniform(rng, 0.05, 100), 2);
    case "distance": {
      if (
        planet &&
        (planet.type === "rocky" || planet.type === "ocean") &&
        planet.id === system.hostId
      ) {
        const hz = s.habitableZoneAU;
        return round(rng.range(hz.inner, hz.outer), 3);
      }
      return round(logUniform(rng, 0.3 * Math.sqrt(s.luminosity), frostLine(s.luminosity) * 8), 3);
    }
    case "eccentricity":
      return round(Math.pow(rng.next(), 2) * 0.3, 2);
    case "mass": {
      const t = planet?.type ?? "rocky";
      const [lo, hi] =
        t === "rocky"
          ? [0.1, 4]
          : t === "ocean"
            ? [0.6, 6]
            : t === "ice-giant"
              ? [8, 40]
              : [40, 1500];
      return round(logUniform(rng, lo, hi), 3);
    }
    case "tilt":
      return round(rng.next() < 0.2 ? rng.range(0, 5) : rng.range(5, 40), 3);
    case "day":
      return round(logUniform(rng, 10, 60), 3);
  }
}
