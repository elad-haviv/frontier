/**
 * What the author states about the story, as saved with the world: facts the world must satisfy
 * ("from Aldmere to the port takes about three weeks by ship in winter"; "the capital is within
 * 300 km of jungle"). Only the statement is saved; whether it holds is worked out from the world
 * as it is now (see `constraints.ts`). Kept free of everything but zod so the world's schema can
 * import it.
 */
import { z } from "zod";

export const TRAVEL_MODES = ["foot", "horse", "ship", "magic"] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];
export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export type Season = (typeof SEASONS)[number];

const vec = z.tuple([z.number(), z.number(), z.number()]);

/** A place in a statement: a feature by its stable id (the position is where it was last seen), or a free point. */
export const placeRefSchema = z.object({
  id: z.string().optional(),
  label: z.string().max(200),
  position: vec,
});
export type PlaceRef = z.infer<typeof placeRefSchema>;

export const COMPARISONS = ["atMost", "about", "atLeast"] as const;
export type Comparison = (typeof COMPARISONS)[number];

const base = {
  id: z.string(),
  /** What the author changed to make it hold, as the wizard wrote it down ("went by horse, not on foot"). */
  bent: z.string().max(400).optional(),
  note: z.string().max(400).optional(),
};

export const travelConstraintSchema = z.object({
  ...base,
  kind: z.literal("travel"),
  from: placeRefSchema,
  to: placeRefSchema,
  mode: z.enum(TRAVEL_MODES).catch("foot"),
  season: z.enum(SEASONS).catch("summer"),
  cmp: z.enum(COMPARISONS).catch("about"),
  days: z.number().min(0.1).max(3650).catch(10),
});
export type TravelConstraint = z.infer<typeof travelConstraintSchema>;

export const nearConstraintSchema = z.object({
  ...base,
  kind: z.literal("near"),
  place: placeRefSchema,
  /** A biome kind of the schema's list ("jungle", "desert-sand"). */
  biome: z.string(),
  km: z.number().min(1).max(20000).catch(300),
});
export type NearConstraint = z.infer<typeof nearConstraintSchema>;

export const constraintSchema = z.discriminatedUnion("kind", [
  travelConstraintSchema,
  nearConstraintSchema,
]);
export type Constraint = z.infer<typeof constraintSchema>;
