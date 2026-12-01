/**
 * The solar-system block of a world's inputs (spec: solar-system level, stages 1, 3 and 4).
 *
 * It is plain JSON, validated by zod, and tolerant: every field falls back to its default so a
 * world saved by an older version still opens. It holds only INPUTS (masses, distances, angles);
 * everything else (luminosity, flux, year length, habitable zone...) is derived in `derive.ts`.
 *
 * Moons, rings, belts and comets are lists of their own (stages 5 and 6); they default to empty,
 * so a world saved before they existed loads with none and looks the same. The celestial clock
 * (stage 7) has no inputs of its own: it is worked out from everything else (clock.ts).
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

// ---- Moons and rings (stage 5) ---------------------------------------------------------------------------

export const MOON_TYPES = ["rocky", "icy", "volcanic"] as const;
export type MoonType = (typeof MOON_TYPES)[number];
export const MOON_TYPE_NAMES: Record<MoonType, string> = {
  rocky: "Rocky",
  icy: "Icy",
  volcanic: "Volcanic",
};

/** A moon of one planet. Inputs only: its period, mass, tides and eclipses are derived (moons.ts). */
export const moonSchema = z.object({
  id: z.string(),
  /** The planet it circles. */
  hostId: z.string(),
  name: z.string().catch(""),
  type: z.enum(MOON_TYPES).catch("rocky"),
  radiusKm: num(1737, 1, 60000),
  /** Mass in lunar masses; null = worked out from the size and the type. */
  massLunar: z.number().min(1e-9).max(1e6).nullable().catch(null),
  /** Mean distance from the planet's centre. */
  semiMajorKm: num(384400, 100, 1e9),
  eccentricity: num(0.02, 0, 0.9),
  /** Tilt of its orbit to the planet's own orbit, degrees; above 90 it circles backwards. */
  inclinationDeg: num(3, 0, 180),
  /** Where on its orbit it is at time zero, degrees. */
  phaseDeg: num(0, 0, 360),
  /** Where its orbit crosses the planet's orbit plane (ascending node) at time zero, degrees. */
  nodeDeg: num(0, 0, 360),
  color: hex,
  /** "Generate moons" leaves a locked moon alone. */
  locked: z.boolean().catch(false),
});
export type MoonBody = z.infer<typeof moonSchema>;

export const RING_MATERIALS = ["ice", "rock", "dust"] as const;
export type RingMaterial = (typeof RING_MATERIALS)[number];

/** A ring system of one planet (a band between two radii, with optional gaps). */
export const ringSchema = z.object({
  id: z.string(),
  hostId: z.string(),
  name: z.string().catch(""),
  /** Inner and outer edge in planet radii. */
  innerRadii: num(1.3, 1.01, 200),
  outerRadii: num(2.3, 1.02, 400),
  /** How thick the material is, 0 (faint) to 1 (solid); it is also the opacity. */
  density: num(0.6, 0, 1),
  material: z.enum(RING_MATERIALS).catch("ice"),
  /** Gaps cut into the band (evenly spaced). */
  gaps: z.number().int().min(0).max(6).catch(0),
  color: hex,
  locked: z.boolean().catch(false),
});
export type RingBand = z.infer<typeof ringSchema>;

// ---- Small bodies (stage 6) ---------------------------------------------------------------------------------

export const BELT_MATERIALS = ["rocky", "metallic", "icy"] as const;
export type BeltMaterial = (typeof BELT_MATERIALS)[number];

/** A belt of asteroids (or, beyond the frost line, icy bodies): a band between two distances. */
export const beltSchema = z.object({
  id: z.string(),
  name: z.string().catch(""),
  innerAU: num(2.2, 0.005, 5000),
  outerAU: num(3.2, 0.006, 6000),
  /** How crowded it is, 0 to 1. */
  density: num(0.4, 0, 1),
  material: z.enum(BELT_MATERIALS).catch("rocky"),
  locked: z.boolean().catch(false),
});
export type Belt = z.infer<typeof beltSchema>;

/** A comet: a long ellipse around the main star, with a tail near it and a time of return. */
export const cometSchema = z.object({
  id: z.string(),
  name: z.string().catch(""),
  semiMajorAU: num(20, 0.5, 5000),
  eccentricity: num(0.9, 0.3, 0.995),
  /** Direction of the closest point, degrees. */
  periapsisDeg: num(0, 0, 360),
  /** Years since it was last at its closest point, at time zero of the clock (0 to its period). */
  sincePerihelionYears: num(0, 0, 1e6),
  /** Size of the nucleus. */
  radiusKm: num(5, 0.05, 500),
  locked: z.boolean().catch(false),
});
export type Comet = z.infer<typeof cometSchema>;

/** An array whose bad items are dropped instead of failing the load. */
const lenient = <T extends z.ZodTypeAny>(item: T) =>
  z.unknown().transform((arr): z.output<T>[] =>
    Array.isArray(arr)
      ? arr.flatMap((x) => {
          const r = item.safeParse(x);
          return r.success ? [r.data as z.output<T>] : [];
        })
      : [],
  );

/** The stages that have something to lock or edit ("clock" is worked out; it has neither). */
export const BUILT_SYSTEM_STAGES = ["star", "planets", "card", "moons", "small"] as const;
export type BuiltSystemStage = (typeof BUILT_SYSTEM_STAGES)[number];

const flags = section(
  z.object({
    star: z.boolean().catch(false),
    planets: z.boolean().catch(false),
    card: z.boolean().catch(false),
    moons: z.boolean().catch(false),
    small: z.boolean().catch(false),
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
  /** Moons and rings of every planet. Empty in a world saved before they existed. */
  moons: lenient(moonSchema),
  rings: lenient(ringSchema),
  /** Belts and comets. */
  belts: lenient(beltSchema),
  comets: lenient(cometSchema),
  /** Whether "Generate" has made moons / small bodies yet (an empty result is still a result). */
  made: section(z.object({ moons: z.boolean().catch(false), small: z.boolean().catch(false) })),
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
  { id: "moons", number: 5, title: "Moons and rings", built: true },
  { id: "small", number: 6, title: "Small bodies", built: true },
  { id: "clock", number: 7, title: "Time, calendar and sky", built: true },
];
