/**
 * A region as it is saved with the world: only the author's choices (where it is, how big, how
 * detailed, how much of each thing), the edits they made to what the wizard drew, what they
 * locked, and the story statements about the region. The map itself is worked out from the
 * surface and the world seed every time (see `generate.ts`), so it is never stored.
 *
 * Kept free of everything but zod so the world's schema can import it.
 */
import { z } from "zod";
import { constraintSchema } from "../travel/schema.ts";

const vec = z.tuple([z.number(), z.number(), z.number()]);

/** The six stages of the region level, as the spec lists them. */
export const REGION_STAGES = [
  { id: "base", number: 1, title: "Base from the surface", locks: false },
  { id: "villages", number: 2, title: "Small settlements", locks: true },
  { id: "roads", number: 3, title: "Secondary roads", locks: true },
  { id: "land", number: 4, title: "Forests and fields", locks: false },
  { id: "forts", number: 5, title: "Fortresses and places", locks: true },
  { id: "travel", number: 6, title: "Travel times", locks: false },
] as const;
export type RegionStageId = (typeof REGION_STAGES)[number]["id"];
export const REGION_STAGE_IDS = REGION_STAGES.map((s) => s.id) as RegionStageId[];

/** The sizes the author picks from: the width of the patch in km. */
export const REGION_SIZES = [
  {
    id: "province",
    title: "Province",
    km: 200,
    about: "Around 200 km across: a few towns and many villages.",
  },
  {
    id: "kingdom",
    title: "Kingdom",
    km: 500,
    about: "Around 500 km across: a kingdom or a large county.",
  },
  { id: "realm", title: "Realm", km: 1000, about: "Around 1,000 km across: several states." },
] as const;

export const DETAILS = [
  { id: "normal", title: "Normal", n: 96 },
  { id: "fine", title: "Fine", n: 144 },
] as const;

export const AMOUNTS = ["few", "normal", "many"] as const;
export type Amount = (typeof AMOUNTS)[number];
export const FORT_AMOUNTS = ["none", "few", "normal", "many"] as const;
export type FortAmount = (typeof FORT_AMOUNTS)[number];

/** A feature kept as it was (a locked stage, a locked place, a place the author added). */
export const frozenSchema = z.object({
  id: z.string(),
  kind: z.string(),
  geom: z.enum(["point", "path"]),
  position: vec.optional(),
  points: z.array(vec).optional(),
  props: z.record(z.unknown()).catch({}),
});
export type Frozen = z.infer<typeof frozenSchema>;

export const regionEditSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("move"), id: z.string(), featureId: z.string(), to: vec }),
  z.object({ op: z.literal("delete"), id: z.string(), featureId: z.string() }),
  z.object({
    op: z.literal("add"),
    id: z.string(),
    stage: z.enum(["villages", "forts"]),
    feature: frozenSchema,
  }),
]);
export type RegionEdit = z.infer<typeof regionEditSchema>;

const lenient = <T extends z.ZodTypeAny>(
  item: T,
): z.ZodType<z.output<T>[], z.ZodTypeDef, unknown> =>
  z.unknown().transform((arr): z.output<T>[] =>
    Array.isArray(arr)
      ? arr.flatMap((x) => {
          const r = item.safeParse(x);
          return r.success ? [r.data as z.output<T>] : [];
        })
      : [],
  );

const settingsSchema = z.preprocess(
  (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}),
  z.object({
    villages: z.enum(AMOUNTS).catch("normal"),
    fields: z.enum(AMOUNTS).catch("normal"),
    forts: z.enum(FORT_AMOUNTS).catch("normal"),
  }),
);

export const regionSchema = z.object({
  id: z.string(),
  name: z.string().max(120).catch("Region"),
  /** The middle of the patch, on the unit sphere. */
  centre: vec,
  widthKm: z.number().min(50).max(2000).catch(500),
  /** Cells along a side. */
  n: z.number().int().min(32).max(192).catch(96),
  settings: settingsSchema,
  /** Per stage, how many times "Roll again" was pressed: another throw of the same dice. */
  rolls: z.record(z.number().int()).catch({}),
  /** Locked stages: the features they had when locked. */
  frozen: z.record(z.array(frozenSchema)).catch({}),
  /** Locked places: the place as it was when locked, by its stable id. */
  pinned: z.record(frozenSchema).catch({}),
  edits: lenient(regionEditSchema),
  /** The story statements about this region, checked on its own map. */
  constraints: lenient(constraintSchema),
});
export type RegionInput = z.infer<typeof regionSchema>;

/** A new region with every setting at its default. */
export function newRegion(
  id: string,
  name: string,
  centre: [number, number, number],
  widthKm: number,
  n = 96,
): RegionInput {
  return regionSchema.parse({ id, name, centre, widthKm, n });
}

export const regionsSchema = lenient(regionSchema);
