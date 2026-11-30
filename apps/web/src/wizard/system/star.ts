/**
 * Stars from mass, on the main sequence (spec stage 1: "mass is the main input; temperature,
 * colour, luminosity, lifetime and spectral type follow").
 *
 * Relations (all in solar units; textbook fits, good to tens of percent, which is the honest
 * accuracy of a worldbuilding tool):
 *   luminosity  L = 0.23 M^2.3  (M < 0.43),  M^4  (0.43..2),  1.4 M^3.5  (2..55),  32000 M  (> 55)
 *   radius      R = M^0.8       (M < 1),     M^0.57 (M >= 1)
 *   temperature T = 5772 K (L / R^2)^(1/4)   (Stefan-Boltzmann)
 *   lifetime    t = 10 Gyr M / L
 * Age moves a star along its main sequence: luminosity rises about 0.7x (young) to 1.35x (end of
 * its life) and the radius swells by up to a quarter. "Automatic" age is 46% of the lifetime,
 * where the correction is exactly 1, so a 1 solar-mass star is the Sun (1 L, 5772 K, G2, 4.6 Gyr).
 */
import type { StarInputs } from "./schema.ts";

export const SOLAR_TEMP_K = 5772;
/** The Sun sits at this fraction of its main-sequence life. */
export const AUTO_LIFE_FRACTION = 0.46;

export const MIN_STAR_MASS = 0.08;
export const MAX_STAR_MASS = 150;

export function mainSequenceLuminosity(m: number): number {
  if (m < 0.43) return 0.23 * Math.pow(m, 2.3);
  if (m < 2) return Math.pow(m, 4);
  if (m < 55) return 1.4 * Math.pow(m, 3.5);
  return 32000 * m;
}

export function mainSequenceRadius(m: number): number {
  return m < 1 ? Math.pow(m, 0.8) : Math.pow(m, 0.57);
}

export function lifetimeGyr(m: number): number {
  return (10 * m) / mainSequenceLuminosity(m);
}

/** How much brighter (or dimmer) than its average a star is at a fraction x of its life. */
const lumAge = (x: number) => (0.7 + 0.65 * x) / (0.7 + 0.65 * AUTO_LIFE_FRACTION);
const radAge = (x: number) => 1 + 0.5 * (x - AUTO_LIFE_FRACTION);

export const SPECTRAL_CLASSES = ["O", "B", "A", "F", "G", "K", "M"] as const;
export type SpectralClass = (typeof SPECTRAL_CLASSES)[number];
/** Lower temperature bound of each class (K), hottest first. */
const CLASS_FLOOR: Record<SpectralClass, number> = {
  O: 30000,
  B: 10000,
  A: 7500,
  F: 6000,
  G: 5200,
  K: 3700,
  M: 0,
};
const CLASS_CEIL: Record<SpectralClass, number> = {
  O: 60000,
  B: 30000,
  A: 10000,
  F: 7500,
  G: 6000,
  K: 5200,
  M: 3700,
};
export const CLASS_NAMES: Record<SpectralClass, string> = {
  O: "Blue giant",
  B: "Blue-white star",
  A: "White star",
  F: "Yellow-white star",
  G: "Yellow dwarf",
  K: "Orange dwarf",
  M: "Red dwarf",
};

/** The spectral class and subtype digit for a temperature: 5772 K is "G2". */
export function spectralTypeOf(tempK: number): { cls: SpectralClass; text: string } {
  const cls = SPECTRAL_CLASSES.find((c) => tempK >= CLASS_FLOOR[c]) ?? "M";
  const lo = CLASS_FLOOR[cls];
  const hi = cls === "M" ? 3700 : CLASS_CEIL[cls];
  const lowest = cls === "M" ? 2300 : lo;
  const digit = Math.min(9, Math.max(0, Math.floor((10 * (hi - tempK)) / (hi - lowest))));
  return { cls, text: `${cls}${digit}` };
}

/** Approximate colour of a black body, as "#rrggbb" (Tanner Helland's fit, good from 1000 K to 40000 K). */
export function blackbodyHex(tempK: number): string {
  const t = Math.min(40000, Math.max(1000, tempK)) / 100;
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g =
    t <= 66
      ? 99.4708025861 * Math.log(t) - 161.1195681661
      : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = (v: number) =>
    Math.round(Math.min(255, Math.max(0, v)))
      .toString(16)
      .padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

export type LifeStage = "young" | "prime" | "ageing" | "late";
export const LIFE_STAGE_WORDS: Record<LifeStage, string> = {
  young: "young",
  prime: "in its prime",
  ageing: "ageing",
  late: "near the end, swelling toward a red giant",
};

export interface StarFacts {
  massSolar: number;
  luminositySolar: number;
  radiusSolar: number;
  temperatureK: number;
  spectralClass: SpectralClass;
  /** "G2" */
  spectralType: string;
  /** "Yellow dwarf" */
  typeName: string;
  lifetimeGyr: number;
  ageGyr: number;
  /** Age over lifetime, 0..1. */
  lifeFraction: number;
  lifeStage: LifeStage;
  /** The colour shown: the person's own, else from the temperature. */
  colour: string;
  activity: "low" | "moderate" | "high";
  /** Honest label for what is not physical (a mass beyond the real range). */
  beyondPhysics: boolean;
}

export function deriveStar(star: Pick<StarInputs, "massSolar"> & Partial<StarInputs>): StarFacts {
  const m = Math.max(0.01, star.massSolar);
  const life = lifetimeGyr(m);
  const age = star.ageGyr ?? AUTO_LIFE_FRACTION * life;
  const x = Math.min(1, Math.max(0, age / life));
  const lum = mainSequenceLuminosity(m) * lumAge(x);
  const rad = mainSequenceRadius(m) * radAge(x);
  const temp = SOLAR_TEMP_K * Math.pow(lum / (rad * rad), 0.25);
  const { cls, text } = spectralTypeOf(temp);
  const activity =
    star.activity && star.activity !== "auto"
      ? star.activity
      : cls === "M"
        ? "high"
        : cls === "K"
          ? "moderate"
          : "low";
  return {
    massSolar: m,
    luminositySolar: lum,
    radiusSolar: rad,
    temperatureK: temp,
    spectralClass: cls,
    spectralType: text,
    typeName: CLASS_NAMES[cls],
    lifetimeGyr: life,
    ageGyr: age,
    lifeFraction: x,
    lifeStage: x < 0.2 ? "young" : x < 0.65 ? "prime" : x < 0.9 ? "ageing" : "late",
    colour: star.color ?? blackbodyHex(temp),
    activity,
    beyondPhysics: m < MIN_STAR_MASS || m > MAX_STAR_MASS,
  };
}

/** Named points along the mass slider. */
export const STAR_MARKS: readonly { id: string; label: string; mass: number }[] = [
  { id: "brown", label: "Smallest star", mass: 0.08 },
  { id: "red", label: "Red dwarf", mass: 0.25 },
  { id: "orange", label: "Orange dwarf", mass: 0.7 },
  { id: "sun", label: "Sun-like", mass: 1 },
  { id: "f", label: "Yellow-white", mass: 1.4 },
  { id: "a", label: "White", mass: 2.2 },
  { id: "b", label: "Blue-white", mass: 8 },
  { id: "o", label: "Blue giant", mass: 40 },
];
