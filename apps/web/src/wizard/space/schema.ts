/**
 * The space level of a world as it is saved: only the author's choices (the universe's age and
 * forces, the galaxy's shape and where home is, the neighbourhood's size and the stars the author
 * added, changed or removed, the objects, constellations, routes, planes, portals and events they
 * made) and which stages were run. The galaxy picture, the stars around home and the sky behind
 * the sky view are worked out from the world seed and these choices every time, so none of that is
 * stored (the spec: "the stars come from a random seed, so millions can be shown without keeping
 * them").
 *
 * Plain JSON, validated by zod and tolerant: every field falls back to its default, so a record
 * saved by an older version opens. A world with no `space` at all is read as `defaultSpace()`,
 * which changes nothing that was there before (see `link.ts`). Kept free of everything but zod and
 * the system schema, so the world's schema can import it.
 */
import { z } from "zod";
import { systemSchema } from "../system/schema.ts";

const num = (def: number, min = -Infinity, max = Infinity) =>
  z.number().min(min).max(max).catch(def);
const text = (max = 400) => z.string().max(max).catch("");
const hex = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .nullable()
  .catch(null);

const section = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}), schema);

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

// ---- The stages --------------------------------------------------------------------------------------------------------

/** The stages of the space level, numbered as the spec's chapter on space numbers them. */
export const SPACE_STAGES = [
  { id: "universe", number: 1, title: "The universe and its laws", short: "Universe" },
  { id: "galaxy", number: 2, title: "The galaxy", short: "Galaxy" },
  { id: "stars", number: 3, title: "Stars and the neighbourhood", short: "Stars" },
  { id: "objects", number: 4, title: "Special objects", short: "Objects" },
  { id: "sky", number: 5, title: "The sky and constellations", short: "Sky" },
  { id: "routes", number: 6, title: "Routes and travel", short: "Routes" },
  { id: "planes", number: 7, title: "Planes and parallel worlds", short: "Planes" },
  { id: "events", number: 8, title: "Cosmic time and events", short: "Events" },
] as const;
export type SpaceStageId = (typeof SPACE_STAGES)[number]["id"];
export const SPACE_STAGE_IDS = SPACE_STAGES.map((s) => s.id) as SpaceStageId[];

// ---- 1. The universe ---------------------------------------------------------------------------------------------------

export const FORCE_SOURCES = [
  { id: "everywhere", title: "Everywhere" },
  { id: "stars", title: "From the stars" },
  { id: "anomalies", title: "From special places" },
  { id: "planes", title: "From other planes" },
  { id: "gods", title: "From the gods" },
] as const;
export type ForceSource = (typeof FORCE_SOURCES)[number]["id"];

export const FORCE_SPREADS = [
  { id: "even", title: "Even" },
  { id: "clustered", title: "In clusters" },
  { id: "rare", title: "Rare" },
] as const;
export type ForceSpread = (typeof FORCE_SPREADS)[number]["id"];

/** A fantasy force (magic, mana...) written into nature: where it comes from and how it spreads. */
export const forceSchema = z.object({
  id: z.string(),
  name: text(60),
  source: z.enum(["everywhere", "stars", "anomalies", "planes", "gods"]).catch("everywhere"),
  spread: z.enum(["even", "clustered", "rare"]).catch("even"),
  /** How strong it is in an ordinary place, 0 to 1. */
  strength: num(0.5, 0, 1),
  note: text(),
});
export type Force = z.infer<typeof forceSchema>;

export const universeSchema = z.object({
  /** Billions of years; null = the usual 13.8. It limits the age of every star. */
  ageGyr: z.number().min(0.5).max(1000).nullable().catch(null),
  /** The creation story (myth mode), in the author's words. */
  creation: text(2000),
  forces: lenient(forceSchema),
});
export type Universe = z.infer<typeof universeSchema>;
export const USUAL_UNIVERSE_AGE_GYR = 13.8;

// ---- 2. The galaxy -----------------------------------------------------------------------------------------------------

export const GALAXY_SHAPES = [
  { id: "spiral", title: "Spiral", about: "A bright core, a flat disc and curving arms." },
  {
    id: "barred",
    title: "Barred spiral",
    about: "The arms start from the ends of a bar of stars.",
  },
  { id: "elliptical", title: "Elliptical", about: "A smooth, old ball of stars with no arms." },
  { id: "irregular", title: "Irregular", about: "Clumps of young stars with no pattern." },
] as const;
export type GalaxyShape = (typeof GALAXY_SHAPES)[number]["id"];

export const galaxySchema = z.object({
  name: text(60),
  shape: z.enum(["spiral", "barred", "elliptical", "irregular"]).catch("spiral"),
  /** Across the disc, in light-years (the Milky Way is about 100,000). */
  diameterLy: num(100000, 2000, 2000000),
  arms: z.number().int().min(2).max(6).catch(4),
  /** How tightly the arms wind, 0 (loose) to 1 (tight). */
  tightness: num(0.5, 0, 1),
  /** The size of the old, dense core as a share of the radius. */
  coreSize: num(0.25, 0.05, 0.8),
  /** Where home is: its distance from the centre as a share of the radius, and the angle. */
  homeRadius: num(0.51, 0.02, 0.98),
  homeAngleDeg: num(100, 0, 360),
});
export type Galaxy = z.infer<typeof galaxySchema>;

// ---- 3. Stars and the neighbourhood ---------------------------------------------------------------------------

export const CROWDS = [
  { id: "sparse", title: "Sparse", perLy3: 0.0006 },
  { id: "normal", title: "Normal", perLy3: 0.0012 },
  { id: "dense", title: "Dense", perLy3: 0.0024 },
] as const;
export type Crowd = (typeof CROWDS)[number]["id"];

/** A star the author added, or the values of one that the seed made. Positions in light-years from home. */
export const nbStarSchema = z.object({
  id: z.string(),
  name: text(60),
  massSolar: num(0.5, 0.08, 150),
  /** Billions of years; null = worked out. */
  ageGyr: z.number().min(0).max(1000).nullable().catch(null),
  x: num(0, -200, 200),
  y: num(0, -200, 200),
  z: num(0, -200, 200),
  color: hex,
  note: text(),
  /** The entry in the project library this star is linked to. */
  entry: z.string().optional(),
});
export type NbStar = z.infer<typeof nbStarSchema>;
/** What the author changed on a star the seed made. */
export const nbEditSchema = nbStarSchema.partial().omit({ id: true });
export type NbEdit = z.infer<typeof nbEditSchema>;

const editsRecord = z.unknown().transform((v): Record<string, NbEdit> => {
  const out: Record<string, NbEdit> = {};
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (const [k, val] of Object.entries(v)) {
      const r = nbEditSchema.safeParse(val);
      if (r.success) out[k] = r.data;
    }
  }
  return out;
});

export const starsSchema = z.object({
  /** How far from home the neighbourhood reaches, light-years. */
  radiusLy: num(20, 5, 60),
  crowd: z.enum(["sparse", "normal", "dense"]).catch("normal"),
  /** Each "make again" moves this on, so the next roll differs and is repeatable. */
  roll: z.number().int().catch(0),
  edits: editsRecord,
  added: lenient(nbStarSchema),
  removed: z.array(z.string()).catch(() => []),
});
export type StarsSettings = z.infer<typeof starsSchema>;

// ---- 4. Special objects ------------------------------------------------------------------------------------------------

export const OBJECT_KINDS = [
  { id: "nebula", title: "Nebula", about: "A cloud of glowing gas where stars are born." },
  { id: "open-cluster", title: "Star cluster", about: "A young group of stars in an arm." },
  { id: "globular", title: "Old cluster", about: "A ball of ancient stars circling the core." },
  {
    id: "black-hole",
    title: "Black hole",
    about: "Matter squeezed so tightly that light cannot leave.",
  },
  { id: "remnant", title: "Supernova remnant", about: "The shell of a star that blew up." },
  { id: "pulsar", title: "Pulsar", about: "A spinning dead star that sweeps a beam of light." },
  { id: "dust", title: "Dark cloud", about: "A cloud of dust that hides the stars behind it." },
  { id: "fantasy", title: "Fantasy object", about: "Your own: a crack in space, a god's tomb." },
] as const;
export type ObjectKind = (typeof OBJECT_KINDS)[number]["id"];
const OBJECT_KIND_IDS = OBJECT_KINDS.map((o) => o.id) as [ObjectKind, ...ObjectKind[]];

export const objectSchema = z.object({
  id: z.string(),
  kind: z.enum(OBJECT_KIND_IDS).catch("nebula"),
  name: text(60),
  /** Light-years from the galaxy's centre. */
  x: num(0, -1e6, 1e6),
  y: num(0, -1e6, 1e6),
  /** Across, in light-years. */
  size: num(100, 0.01, 1e5),
  color: hex,
  note: text(),
  /** A fantasy force this object is a source of (the id of a force), or "". */
  force: text(60),
  by: z.enum(["seed", "hand"]).catch("hand"),
  locked: z.boolean().catch(false),
  entry: z.string().optional(),
});
export type SpaceObject = z.infer<typeof objectSchema>;

// ---- 5. The sky and constellations --------------------------------------------------------------------------------

/**
 * A people whose constellations exist. One that stands for a people of the world's History keeps
 * that people's feature id and a copy of its name (`people`), because the History is not saved and
 * is absent until the world is built again; matching it to the History again is in `peoples.ts`.
 */
export const cultureSchema = z.object({
  id: z.string(),
  name: text(60),
  people: z
    .object({ id: z.string(), name: text(60) })
    .optional()
    .catch(undefined),
  /** Each "make again" of this people's own set moves this on, so the next set differs and is repeatable. */
  roll: z.number().int().catch(0),
});
export type SkyCulture = z.infer<typeof cultureSchema>;

export const constellationSchema = z.object({
  id: z.string(),
  cultureId: z.string().catch("home"),
  name: text(60),
  /** The myth behind it. */
  myth: text(1000),
  /** The sky stars it uses (ids from `skyStars`), and the lines between them. */
  stars: z.array(z.string()).catch(() => []),
  lines: z.array(z.tuple([z.string(), z.string()])).catch(() => []),
  by: z.enum(["seed", "hand"]).catch("hand"),
  locked: z.boolean().catch(false),
  entry: z.string().optional(),
});
export type Constellation = z.infer<typeof constellationSchema>;

export const skySchema = z.object({
  cultures: lenient(cultureSchema),
  /** The highest number a set's id ever had ("c7"), so an id is never given twice, even after a set is gone. */
  serial: z.number().int().catch(0),
  constellations: lenient(constellationSchema),
});
export type SkySettings = z.infer<typeof skySchema>;
/** The set every people shares: where every constellation belongs until the author adds a people's own. */
export const HOME_CULTURE: SkyCulture = { id: "home", name: "Shared by all peoples", roll: 0 };

// ---- 6. Routes and travel ---------------------------------------------------------------------------------------------

export const TRAVEL_MODES = [
  {
    id: "sublight",
    title: "Slower than light",
    about: "Ships crawl between the stars at a fraction of light speed.",
  },
  {
    id: "jump",
    title: "Jump lanes",
    about: "Ships jump along lanes between stars, a fixed distance at a time.",
  },
  {
    id: "gates",
    title: "Fixed gates",
    about: "Only places with a gate are joined; the gate does the work.",
  },
  { id: "magic", title: "Magic", about: "A ritual takes you; distance hardly matters." },
] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number]["id"];

export const laneSchema = z.object({
  id: z.string(),
  a: z.string(),
  b: z.string(),
  kind: z.enum(["lane", "gate"]).catch("lane"),
  name: text(60),
  by: z.enum(["seed", "hand"]).catch("hand"),
  locked: z.boolean().catch(false),
});
export type Lane = z.infer<typeof laneSchema>;

export const routesSchema = z.object({
  mode: z.enum(["sublight", "jump", "gates", "magic"]).catch("sublight"),
  /** Slower than light: the ship's speed as a share of the speed of light. */
  speedC: num(0.2, 0.0001, 1),
  /** Jump lanes: the longest jump, light-years, and the days one jump takes. */
  jumpLy: num(8, 0.5, 500),
  jumpDays: num(4, 0.01, 3650),
  /** Magic: days a ritual takes whatever the distance. */
  ritualDays: num(3, 0.01, 3650),
  lanes: lenient(laneSchema),
});
export type RoutesSettings = z.infer<typeof routesSchema>;

// ---- 7. Planes and portals ----------------------------------------------------------------------------------------------

export const PLANE_KINDS = [
  { id: "universe", title: "Universe", about: "A whole universe with its own space." },
  { id: "plane", title: "Plane", about: "A realm that sits beside or around the others." },
  { id: "dimension", title: "Dimension", about: "A fold of the world you cannot walk to." },
  { id: "pocket", title: "Pocket world", about: "A small world made by someone." },
] as const;
export type PlaneKind = (typeof PLANE_KINDS)[number]["id"];

export const PLANE_PHYSICS = [
  { id: "same", title: "The same laws" },
  { id: "own", title: "Its own laws" },
  { id: "myth", title: "Myth, no laws" },
] as const;
export type PlanePhysics = (typeof PLANE_PHYSICS)[number]["id"];

/** The id of the plane every world starts with: this universe. */
export const PRIME_PLANE = "prime";

export const planeSchema = z.object({
  id: z.string(),
  name: text(60),
  kind: z.enum(["universe", "plane", "dimension", "pocket"]).catch("plane"),
  /** Where it sits on the diagram, 0 to 1 each way. */
  x: num(0.5, 0, 1),
  y: num(0.5, 0, 1),
  /** How fast time runs there against home: 1 is the same, 0.1 is ten times slower. */
  timeFlow: num(1, 0.0001, 10000),
  physics: z.enum(["same", "own", "myth"]).catch("same"),
  /** The strength of each fantasy force there (by force id), 0 to 1. */
  forces: z.record(z.number().min(0).max(1)).catch(() => ({})),
  note: text(),
  by: z.enum(["seed", "hand"]).catch("hand"),
  locked: z.boolean().catch(false),
  entry: z.string().optional(),
});
export type Plane = z.infer<typeof planeSchema>;

export const PORTAL_LEVELS = [
  {
    id: "galaxy",
    title: "In the galaxy",
    about: "Somewhere among the stars, with no particular star.",
  },
  { id: "star", title: "At a star", about: "At one of the stars around home." },
  { id: "system", title: "On a planet", about: "On a planet of the home star's solar system." },
  {
    id: "site",
    title: "At a place on the surface",
    about: "At a named place on this world's own map.",
  },
  { id: "place", title: "A place in that plane", about: "Somewhere in the other plane." },
] as const;
export type PortalLevel = (typeof PORTAL_LEVELS)[number]["id"];

/** One end of a portal: a plane and where in it. */
export const endSchema = z.object({
  plane: z.string().catch(PRIME_PLANE),
  level: z.enum(["galaxy", "star", "system", "site", "place"]).catch("place"),
  /** The id of the star, planet or surface place; "" when it is only described. */
  ref: z.string().catch(""),
  /** In words: "the ford at Dihald", "the Mirror Lake". */
  label: text(80),
});
export type PortalEnd = z.infer<typeof endSchema>;

export const PORTAL_KINDS = [
  { id: "permanent", title: "Always open" },
  { id: "cyclic", title: "Opens again and again" },
  { id: "once", title: "Opens once" },
] as const;
export type PortalKind = (typeof PORTAL_KINDS)[number]["id"];

export const PORTAL_TRIGGERS = [
  { id: "eclipse", title: "At every eclipse of the sun" },
  { id: "full-moon", title: "At every full moon" },
  { id: "year", title: "Every so many years" },
] as const;
export type PortalTrigger = (typeof PORTAL_TRIGGERS)[number]["id"];

export const portalSchema = z.object({
  id: z.string(),
  name: text(60),
  a: section(endSchema),
  b: section(endSchema),
  kind: z.enum(["permanent", "cyclic", "once"]).catch("permanent"),
  trigger: z.enum(["eclipse", "full-moon", "year"]).catch("year"),
  /** Cyclic by years: every this many years. */
  everyYears: num(100, 0.01, 1e7),
  /** How long it stays open each time, in days. */
  openDays: num(1, 0.01, 1e6),
  /** The first year it opens (world years: 0 is now, the past is negative). Null = always, or from the start. */
  fromYear: z.number().min(-1e10).max(1e10).nullable().catch(null),
  /** The year it closes for good; null = never. */
  untilYear: z.number().min(-1e10).max(1e10).nullable().catch(null),
  twoWay: z.boolean().catch(true),
  note: text(),
  by: z.enum(["seed", "hand"]).catch("hand"),
  locked: z.boolean().catch(false),
  entry: z.string().optional(),
});
export type Portal = z.infer<typeof portalSchema>;

// ---- 8. Cosmic events ----------------------------------------------------------------------------------------------------

export const EVENT_KINDS = [
  { id: "supernova", title: "Supernova", about: "A massive star ends in an explosion." },
  { id: "collision", title: "Galaxy collision", about: "Another galaxy passes through this one." },
  {
    id: "cloud",
    title: "Crossing a cloud",
    about: "The home system passes through a dense cloud.",
  },
  {
    id: "burst",
    title: "Burst of radiation",
    about: "A beam of deadly radiation from a dying giant star sweeps across space.",
  },
  { id: "portal", title: "A portal opens", about: "A plane touches this universe." },
  {
    id: "god-dies",
    title: "A god dies",
    about: "Something happens to the powers that run the world.",
  },
] as const;
export type EventKind = (typeof EVENT_KINDS)[number]["id"];
const EVENT_KIND_IDS = EVENT_KINDS.map((e) => e.id) as [EventKind, ...EventKind[]];

export const eventSchema = z.object({
  id: z.string(),
  kind: z.enum(EVENT_KIND_IDS).catch("supernova"),
  name: text(60),
  /** A star it happened at ("" when it is described by distance only). */
  starId: text(60),
  /** How far from home, light-years, when there is no star. */
  ly: num(50, 0, 1e7),
  /** Years ago (negative: in the future). */
  yearsAgo: num(1000000, -1e10, 1e10),
  note: text(),
  by: z.enum(["seed", "hand"]).catch("hand"),
  locked: z.boolean().catch(false),
  entry: z.string().optional(),
});
export type CosmicEvent = z.infer<typeof eventSchema>;

// ---- The whole record ------------------------------------------------------------------------------------------------------------

export const SPACE_VERSION = 1;

const flagsRecord = z.record(z.boolean()).catch(() => ({}));

/** A system the author defined for a star of the neighbourhood, kept under the star's id. */
const systemsRecord = z.unknown().transform((v): Record<string, z.infer<typeof systemSchema>> => {
  const out: Record<string, z.infer<typeof systemSchema>> = {};
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (const [k, val] of Object.entries(v)) {
      const r = systemSchema.safeParse(val);
      if (r.success && r.data.planets.length > 0) out[k] = r.data;
    }
  }
  return out;
});

const spaceObject = z.object({
  v: z.literal(SPACE_VERSION).catch(SPACE_VERSION),
  /**
   * Whether a star's mass and age have one home. Once a star has a system, the system's star is
   * the source for both and the neighbourhood reads them from it. Records saved before had a
   * copy in the star's own record too; the first read moves the copy into the system (see
   * `unifyStarSystems`) and sets this.
   */
  unified: z.boolean().catch(false),
  /** Each "Make space" moves this on, so the next roll differs and is repeatable. */
  roll: z.number().int().catch(0),
  universe: section(universeSchema),
  galaxy: section(galaxySchema),
  stars: section(starsSchema),
  objects: lenient(objectSchema),
  sky: section(skySchema),
  routes: section(routesSchema),
  planes: lenient(planeSchema),
  portals: lenient(portalSchema),
  events: lenient(eventSchema),
  /** Systems made for other stars, by star id (the home system is the world's own `system`). */
  systems: systemsRecord,
  /**
   * Which stages were run, and what they were run against: a stage whose stamp no longer matches
   * what it reads is "out of date".
   */
  made: z.record(z.string()).catch(() => ({})),
  /** Which stages were changed by hand since they were last made. */
  edited: flagsRecord,
  /** Which stages "Make space" leaves alone. */
  locks: flagsRecord,
});

type SpaceRecord = z.output<typeof spaceObject>;

/**
 * Migrates a record saved when a neighbour star kept its mass and age twice (on the map and in its
 * system). The map's copy was the only one the author could change, so it is the newer one: it goes
 * into the system's star and is dropped from the map's record. Runs once (`unified`), so a later
 * change to the system is never overwritten by a stale copy.
 */
export function unifyStarSystems(s: SpaceRecord): SpaceRecord {
  if (s.unified) return s;
  const clampMass = (m: number) => Math.min(500, Math.max(0.01, m));
  for (const [id, sys] of Object.entries(s.systems)) {
    const added = s.stars.added.find((a) => a.id === id);
    const edit = s.stars.edits[id];
    if (added) {
      sys.star.massSolar = clampMass(added.massSolar);
      sys.star.ageGyr = added.ageGyr;
    } else if (edit) {
      // The author's value, so it is marked as changed by hand: forgetting the system keeps it.
      if (edit.massSolar !== undefined) {
        sys.star.massSolar = clampMass(edit.massSolar);
        sys.edited.star = true;
      }
      if (edit.ageGyr !== undefined) {
        sys.star.ageGyr = edit.ageGyr;
        sys.edited.star = true;
      }
      delete edit.massSolar;
      delete edit.ageGyr;
      if (Object.keys(edit).length === 0) delete s.stars.edits[id];
    }
  }
  s.unified = true;
  return s;
}

export const spaceSchema = spaceObject.transform(unifyStarSystems);
export type SpaceInputs = z.infer<typeof spaceSchema>;
