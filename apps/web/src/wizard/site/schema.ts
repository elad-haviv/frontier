/**
 * A site as it is saved with the world: only the author's choices (which place it is, the growth
 * pattern, the scale), the keyframes they added or moved, the objects they changed, and what they
 * locked. The map itself, and how it grows through the years, is worked out from the world seed and
 * the place every time (see `build.ts`), so it is never stored.
 *
 * Kept free of everything but zod so the world's schema can import it. Years are world years: 0 is
 * the present and the past is negative, as on the Civilisations screen.
 */
import { z } from "zod";

export type P = [number, number];
const pt = z.tuple([z.number(), z.number()]);

/** The stages of the site level, as the spec's chapter on the site lists them. */
export const SITE_STAGES = [
  { id: "ground", number: 1, title: "Ground and water", locks: false },
  { id: "streets", number: 2, title: "Streets and paths", locks: true },
  { id: "districts", number: 3, title: "Districts and farmland", locks: true },
  { id: "walls", number: 4, title: "Walls and gates", locks: true },
  { id: "buildings", number: 5, title: "Buildings", locks: true },
  { id: "landmarks", number: 6, title: "Landmarks", locks: true },
  { id: "time", number: 7, title: "Time and events", locks: false },
] as const;
export type SiteStageId = (typeof SITE_STAGES)[number]["id"];
/** The stages that make objects (and can be locked). */
export type SiteMakingStage = Exclude<SiteStageId, "ground" | "time">;
export const SITE_STAGE_IDS = SITE_STAGES.map((s) => s.id) as SiteStageId[];

/** How a town grows, from the spec: around a crossing or well, planned on a grid, or round a citadel. */
export const SITE_PATTERNS = [
  {
    id: "auto",
    title: "By place",
    about:
      "Chosen from the people's technology, the threat they lived under and the lie of the land.",
  },
  {
    id: "organic",
    title: "Organic",
    about: "Winding streets that grew round a crossing, a well or a hill.",
  },
  {
    id: "grid",
    title: "Planned grid",
    about: "Straight streets in blocks, laid out at one go by a builder with a plan.",
  },
  {
    id: "fortified",
    title: "Fortified",
    about: "Streets running to a citadel at the middle, with a ring wall round the whole.",
  },
] as const;
export type SitePatternChoice = (typeof SITE_PATTERNS)[number]["id"];
export type SitePattern = Exclude<SitePatternChoice, "auto">;

export const WALL_CHOICES = [
  { id: "auto", title: "By the threat" },
  { id: "yes", title: "Walled" },
  { id: "none", title: "No walls" },
] as const;
export type WallChoice = (typeof WALL_CHOICES)[number]["id"];

/** What can happen at a keyframe. `founding` is the place's own first year and is never added by hand. */
export const KEYFRAME_KINDS = [
  { id: "founding", title: "Founding", about: "The first year of the place." },
  {
    id: "growth",
    title: "Growth",
    about: "Sets how big the town is that year. The town grows or shrinks to it.",
  },
  { id: "wall", title: "New wall", about: "Raises a wall round the town that year." },
  {
    id: "fire",
    title: "Fire",
    about: "Burns part of the town that year. Wooden buildings burn first.",
  },
  {
    id: "siege",
    title: "Siege",
    about: "An attack that year: the wall and the nearest streets suffer.",
  },
  {
    id: "plague",
    title: "Plague or famine",
    about: "Many homes stand empty for a while after that year.",
  },
  {
    id: "abandoned",
    title: "Abandoned",
    about: "The people leave that year and the town falls to ruin.",
  },
  { id: "resettled", title: "Resettled", about: "People come back to the place that year." },
  {
    id: "snapshot",
    title: "Set the size",
    about: "Sets the size of the town in that year by hand, and nothing else.",
  },
] as const;
export type KeyframeKind = (typeof KEYFRAME_KINDS)[number]["id"];
export const KEYFRAME_IDS = KEYFRAME_KINDS.map((k) => k.id) as KeyframeKind[];

export const keyframeSchema = z.object({
  id: z.string(),
  year: z.number().int().min(-100000).max(100000),
  kind: z.enum(KEYFRAME_IDS as [KeyframeKind, ...KeyframeKind[]]).catch("snapshot"),
  label: z.string().max(80).catch(""),
  note: z.string().max(400).optional().catch(undefined),
  /** The size of the town then, as a share of its largest (0 to 1). Left out: the history's curve decides. */
  extent: z.number().min(0).max(1).optional().catch(undefined),
});
export type SiteKeyframe = z.infer<typeof keyframeSchema>;

/** A thing on the site map, as it is stored when it is locked, added by hand or kept. */
export const siteObjectSchema = z.object({
  id: z.string(),
  kind: z.string(),
  geom: z.enum(["point", "path", "polygon"]),
  stage: z.enum(["ground", "streets", "districts", "walls", "buildings", "landmarks", "time"]),
  at: pt.optional(),
  size: pt.optional(),
  angle: z.number().optional(),
  points: z.array(pt).optional(),
  /** When in the town's growth it comes (0 the first, 1 the last). */
  rank: z.number().catch(0),
  props: z.record(z.unknown()).catch({}),
});
export type SiteObject = z.infer<typeof siteObjectSchema>;

export const siteEditSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("move"), id: z.string(), objectId: z.string(), to: pt }),
  z.object({ op: z.literal("delete"), id: z.string(), objectId: z.string() }),
  z.object({
    op: z.literal("add"),
    id: z.string(),
    stage: z.enum(["buildings", "landmarks"]),
    object: siteObjectSchema,
  }),
  /** The years an object stands: `built` and `ended` replace what the growth gave (null: leave as it was). */
  z.object({
    op: z.literal("period"),
    id: z.string(),
    objectId: z.string(),
    built: z.number().int().nullable(),
    ended: z.number().int().nullable(),
    fate: z.enum(["ruin", "removed"]).optional(),
  }),
  /** A district painted as another kind. */
  z.object({ op: z.literal("district"), id: z.string(), objectId: z.string(), kind: z.string() }),
]);
export type SiteEdit = z.infer<typeof siteEditSchema>;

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

const derivedSchema = z.object({
  year: z.number().int().optional(),
  hidden: z.boolean().optional(),
});

export const siteSchema = z.object({
  id: z.string(),
  name: z.string().max(120).catch("Site"),
  /** The stable id of the place (a settlement of the surface or of a region) this site was opened from. */
  placeId: z.string(),
  /** The region it was opened in. Left out: any region that holds the place, or one made for the purpose. */
  regionId: z.string().nullable().catch(null),
  pattern: z.enum(["auto", "organic", "grid", "fortified"]).catch("auto"),
  walls: z.enum(["auto", "none", "yes"]).catch("auto"),
  /** The width of the map in metres. Left out: from the size of the place. */
  widthM: z.number().min(200).max(12000).nullable().catch(null),
  /** The people the place has at its largest, when the author overrides what the world says. */
  popOverride: z.number().int().min(1).max(2000000).nullable().catch(null),
  /** The founding year, when the author moves it from the world's. */
  founded: z.number().int().min(-100000).max(0).nullable().catch(null),
  keyframes: lenient(keyframeSchema),
  /** Keyframes that come from the world's history, moved or hidden by the author, by their ids. */
  derived: z.record(derivedSchema).catch({}),
  /** Per stage, how many times "Roll again" was pressed. */
  rolls: z.record(z.number().int()).catch({}),
  /** Locked stages: the objects they had when locked. */
  frozen: z.record(z.array(siteObjectSchema)).catch({}),
  /** Locked objects, as they were when locked. */
  pinned: z.record(siteObjectSchema).catch({}),
  edits: lenient(siteEditSchema),
});
export type SiteInput = z.infer<typeof siteSchema>;

export function newSite(
  id: string,
  name: string,
  placeId: string,
  regionId: string | null,
): SiteInput {
  return siteSchema.parse({ id, name, placeId, regionId });
}

export const sitesSchema = lenient(siteSchema);
