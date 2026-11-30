/**
 * The solar-system block of a world's inputs (spec: solar-system level, stages 1, 3 and 4).
 *
 * It is plain JSON, validated by zod, and tolerant: every field falls back to its default so a
 * world saved by an older version still opens. It holds only INPUTS (masses, distances, angles);
 * everything else (luminosity, flux, year length, habitable zone...) is derived in `derive.ts`.
 *
 * Room is left for the later steps (moons and rings, small bodies, the celestial clock): a
 * planet is an object that can grow new optional fields, and stage ids for them are already
 * listed in `SYSTEM_STAGES` as "coming later".
 */
import { z } from "zod";

const num = (def: number, min = -Infinity, max = Infinity) =>
  z.number().min(min).max(max).catch(def);
const hex = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .nullable()
  .catch(null);

/** A section that may be missing or wrong: it becomes its defaults instead of failing the load. */
const section = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}), schema);

export const PLANET_TYPES = ["rocky", "ocean", "ice-giant", "gas-giant"] as const;
export type PlanetType = (typeof PLANET_TYPES)[number];
export const PLANET_TYPE_NAMES: Record<PlanetType, string> = {
  rocky: "Rocky",
  ocean: "Ocean world",
  "ice-giant": "Ice giant",
  "gas-giant": "Gas giant",
};
/** Types a surface can be built on. */
export const SURFACE_TYPES: readonly PlanetType[] = ["rocky", "ocean"];

export const ACTIVITY = ["auto", "low", "moderate", "high"] as const;
export type Activity = (typeof ACTIVITY)[number];

/** The main star. Mass is the one main input; the rest is under "Advanced". */
export const starSchema = z.object({
  /** Mass in Suns. 0.08 (the smallest real star) to 150 are physical; myth mode allows more. */
  massSolar: num(1, 0.01, 500),
  /** Age in billions of years; null = automatic (a bit under half of its life, like the Sun). */
  ageGyr: z.number().min(0).max(100000).nullable().catch(null),
  /** Iron content relative to the Sun, in dex ([Fe/H]). More metals: more rocky planets (stage 2, later). */
  metallicity: num(0, -2, 1),
  /** Flares and storms; "auto" follows the star's type (red dwarfs are lively). */
  activity: z.enum(ACTIVITY).catch("auto"),
  /** A colour that replaces the one worked out from the temperature (fantasy stars). */
  color: hex,
});
export type StarInputs = z.infer<typeof starSchema>;

/** Which stars the planets circle. "auto" decides from the distance between the two stars. */
export const PLANETS_ORBIT = ["auto", "both", "primary"] as const;
export type PlanetsOrbit = (typeof PLANETS_ORBIT)[number];

/** A second star. */
export const companionSchema = z.object({
  massSolar: num(0.5, 0.01, 500),
  /** Mean distance between the two stars, in AU. */
  separationAU: num(0.1, 0.005, 5000),
  eccentricity: num(0, 0, 0.95),
  planetsOrbit: z.enum(PLANETS_ORBIT).catch("auto"),
  color: hex,
  /** Where the stars are on their orbit at time zero, degrees. */
  phaseDeg: num(0, 0, 360),
});
export type CompanionInputs = z.infer<typeof companionSchema>;

export const LOCK_MODES = ["auto", "locked", "free"] as const;
export type LockMode = (typeof LOCK_MODES)[number];

export const bodySchema = z.object({
  id: z.string(),
  name: z.string().catch(""),
  type: z.enum(PLANET_TYPES).catch("rocky"),
  /** Semi-major axis in AU. */
  semiMajorAU: num(1, 0.005, 5000),
  eccentricity: num(0.017, 0, 0.95),
  /** Mass in Earths. */
  massEarth: num(1, 0.001, 20000),
  /** Radius in Earths; null = worked out from the mass and the type. */
  radiusEarth: z.number().min(0.05).max(25).nullable().catch(null),
  axialTiltDeg: num(23.4, 0, 180),
  /** Spin period in hours (used unless the planet is tidally locked). */
  dayHours: num(24, 0.5, 100000),
  spin: z.enum(["prograde", "retrograde"]).catch("prograde"),
  /** "auto": estimate from the star's mass, the distance and the age. "locked"/"free": decided by hand. */
  lock: z.enum(LOCK_MODES).catch("auto"),
  /** Direction of the orbit's closest point, degrees (turns the ellipse on the map). */
  periapsisDeg: num(0, 0, 360),
  /** Where it is on its orbit at time zero, degrees. */
  phaseDeg: num(0, 0, 360),
  /** Its colour on the map; null = by type. */
  color: hex,
});
export type PlanetBody = z.infer<typeof bodySchema>;

/** The three system stages that have something to lock or edit (the others are coming later). */
export const BUILT_SYSTEM_STAGES = ["star", "planets", "card"] as const;
export type BuiltSystemStage = (typeof BUILT_SYSTEM_STAGES)[number];

const flags = section(
  z.object({
    star: z.boolean().catch(false),
    planets: z.boolean().catch(false),
    card: z.boolean().catch(false),
  }),
);

export const SYSTEM_VERSION = 1;

export const systemSchema = z.object({
  v: z.literal(SYSTEM_VERSION).catch(SYSTEM_VERSION),
  /** Each press of "Generate system" moves this on, so the next roll differs and is repeatable. */
  seedOffset: z.number().int().catch(0),
  star: section(starSchema),
  companion: companionSchema.nullable().catch(null),
  planets: z.unknown().transform((arr): PlanetBody[] =>
    Array.isArray(arr)
      ? arr.flatMap((x) => {
          const r = bodySchema.safeParse(x);
          return r.success ? [r.data] : [];
        })
      : [],
  ),
  /** The planet whose surface this world builds. One world record holds one surface for now. */
  hostId: z.string().catch(""),
  /** Which stages the person has changed by hand (their chip then reads "Edited by hand"). */
  edited: flags,
  /** Which stages "Generate system" leaves alone. */
  locks: flags,
});
export type SystemInputs = z.infer<typeof systemSchema>;

export type SystemStageId = "star" | "disc" | "planets" | "card" | "moons" | "small" | "clock";

export interface SystemStageDef {
  id: SystemStageId;
  number: number;
  title: string;
  built: boolean;
}

/** The seven stages of the solar-system level, in order (spec numbering). */
export const SYSTEM_STAGES: readonly SystemStageDef[] = [
  { id: "star", number: 1, title: "The star", built: true },
  { id: "disc", number: 2, title: "Formation disc", built: false },
  { id: "planets", number: 3, title: "Planets", built: true },
  { id: "card", number: 4, title: "Planet card", built: true },
  { id: "moons", number: 5, title: "Moons and rings", built: false },
  { id: "small", number: 6, title: "Small bodies", built: false },
  { id: "clock", number: 7, title: "Time, calendar and sky", built: false },
];
