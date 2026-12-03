/**
 * Making each stage of the space level from the seed. Every stage keeps what the author made by
 * hand or locked: "make" replaces only what an earlier "make" produced. Nothing here reads the
 * clock or the screen; the same seed and inputs give the same result.
 *
 * Each call also records what the stage was made against (a stamp of the stages it reads), so
 * that a later change upstream shows the stage as "out of date" and offers to run it again.
 */
import { type Vec3, hashString, makeRng, stableHash } from "../core/util.ts";
import { deriveSources } from "../system/derive.ts";
import { generateSystem } from "../system/generate.ts";
import { type StarFacts } from "../system/star.ts";
import { bodySchema, systemSchema, type SystemInputs } from "../system/schema.ts";
import { galaxyDots, galaxyFacts, homePosition } from "./galaxy.ts";
import {
  type NeighbourContext,
  type NeighbourStar,
  HOME_STAR_ID,
  neighbourhoodOf,
  starNameOf,
} from "./neighbourhood.ts";
import {
  HOME_CULTURE,
  PRIME_PLANE,
  type Constellation,
  type Lane,
  type Plane,
  type Portal,
  type SpaceInputs,
  type SpaceObject,
  type SpaceStageId,
  type CosmicEvent,
  SPACE_STAGE_IDS,
  constellationSchema,
  eventSchema,
  laneSchema,
  objectSchema,
  planeSchema,
  portalSchema,
} from "./schema.ts";
import { angleBetween, drawFigure, pickFigureStars } from "./figures.ts";
import { brightest, skyFieldOf } from "./sky.ts";
import { ensurePrime } from "./link.ts";

export interface MakeContext extends NeighbourContext {
  mythMode: boolean;
  system: SystemInputs;
  /** The world's name, for names of things that belong to it. */
  worldName: string;
}

const round = (v: number, d = 2): number => Number(v.toFixed(d));
const nextId = (items: readonly { id: string }[], prefix: string): string => {
  const used = new Set(items.map((i) => i.id));
  for (let n = items.length + 1; ; n++) if (!used.has(`${prefix}${n}`)) return `${prefix}${n}`;
};
export { nextId };

// ---- Stamps: what a stage was made against ----------------------------------------------------------------------------

/** What each stage reads from the stages above it. */
export function upstreamOf(space: SpaceInputs, stage: SpaceStageId, ctx: MakeContext): unknown {
  const homeStar = [round(ctx.home.massSolar, 3), round(ctx.home.ageGyr, 2)];
  const starsKey = [
    space.stars.roll,
    space.stars.radiusLy,
    space.stars.crowd,
    space.stars.removed,
    space.stars.edits,
    space.stars.added,
    // A star with a system takes its mass and age from the system's star. (Left out when no star
    // has a system, so a world without any keeps the stamps it was made with.)
    ...(Object.keys(space.systems).length > 0
      ? [
          Object.entries(space.systems)
            .map(([id, sys]) => [id, sys.star.massSolar, sys.star.ageGyr] as const)
            .sort((a, b) => a[0].localeCompare(b[0])),
        ]
      : []),
  ];
  const withSystems = [starsKey, Object.keys(space.systems).sort()];
  switch (stage) {
    case "universe":
      return null;
    case "galaxy":
      return [space.universe.ageGyr];
    case "stars":
      return [space.universe.ageGyr, space.galaxy, homeStar];
    case "objects":
      return [space.galaxy];
    case "sky":
      return [space.galaxy, starsKey, homeStar];
    case "routes":
      return [withSystems, homeStar];
    case "planes":
      return [space.universe.forces.map((f) => f.id)];
    case "events":
      return [starsKey, space.objects.map((o) => o.id), homeStar];
  }
}

export const stampOf = (space: SpaceInputs, stage: SpaceStageId, ctx: MakeContext): string =>
  stableHash(upstreamOf(space, stage, ctx));

// ---- 1. The universe ---------------------------------------------------------------------------------------------------------

const CREATION = [
  "In the beginning there was only the Dark, and the Dark was lonely. It dreamed a spark, and the spark was the first star.",
  "The world was sung into being by the first voice, and every star is a note that is still sounding.",
  "A great egg floated in the void. When it broke, the shell became the sky and the yolk became the sun.",
  "Two powers, the Maker and the Unmaker, quarrelled over an empty space. The world is what was left when they tired.",
  "The gods wove the universe on a loom, and the threads that did not fit became the other planes.",
];

export function makeUniverse(
  space: SpaceInputs,
  ctx: MakeContext,
  rng = makeRng(ctx.seed, "space-universe", space.roll),
): void {
  if (ctx.mythMode && !space.universe.creation.trim()) space.universe.creation = rng.pick(CREATION);
  if (ctx.mythMode && space.universe.forces.length === 0) {
    space.universe.forces.push({
      id: "f1",
      name: "Magic",
      source: "gods",
      spread: "clustered",
      strength: 0.5,
      note: "",
    });
  }
}

// ---- 2. The galaxy ----------------------------------------------------------------------------------------------------------

export function makeGalaxy(space: SpaceInputs, ctx: MakeContext): void {
  const rng = makeRng(ctx.seed, "space-galaxy", space.roll);
  const u = rng.next();
  const shape = u < 0.55 ? "spiral" : u < 0.85 ? "barred" : u < 0.93 ? "elliptical" : "irregular";
  const g = space.galaxy;
  g.shape = shape;
  g.diameterLy = Math.round(rng.range(70000, 140000) / 1000) * 1000;
  if (shape === "elliptical") g.diameterLy = Math.round(rng.range(50000, 200000) / 1000) * 1000;
  g.arms = shape === "barred" ? 2 : rng.pick([2, 3, 4, 4, 5] as const);
  g.tightness = round(rng.range(0.15, 0.85));
  g.coreSize = round(rng.range(0.18, 0.34));
  const innerN = Math.max(0.3, g.coreSize * 1.6);
  g.homeRadius =
    shape === "elliptical"
      ? round(rng.range(0.3, 0.55))
      : round(rng.range(innerN + 0.03, innerN + 0.21));
  g.homeAngleDeg = Math.round(rng.range(0, 360));
  if (!g.name) g.name = `${starNameOf(`galaxy-${ctx.seed}-${space.roll}`)} Galaxy`;
}

// ---- 3. Stars -----------------------------------------------------------------------------------------------------------------------

/** Makes the stars of the neighbourhood again. Those the author changed, added or gave a system to stay as they are. */
export function makeStars(space: SpaceInputs, ctx: MakeContext): void {
  const before = neighbourhoodOf(space, ctx);
  // Keep what has work in it: freeze it as added stars, so the new roll cannot lose it.
  for (const s of before) {
    if (s.home || s.added) continue;
    if (s.edited || s.defined) {
      space.stars.added.push({
        id: s.id,
        name: s.name,
        massSolar: s.massSolar,
        ageGyr: s.ageGyr,
        x: s.x,
        y: s.y,
        z: s.z,
        color: space.stars.edits[s.id]?.color ?? null,
        note: s.note,
        ...(s.entry ? { entry: s.entry } : {}),
      });
    }
  }
  // The ids carry the roll, so the new stars never share an id with a kept one, and what was
  // removed or changed under the old roll names stars that no longer exist.
  space.stars.edits = {};
  space.stars.removed = [];
  space.stars.roll += 1;
}

// ---- 4. Objects ---------------------------------------------------------------------------------------------------------------

const OBJECT_NAMES: Record<string, string> = {
  nebula: "Nebula",
  "open-cluster": "Cluster",
  globular: "Old Cluster",
  "black-hole": "Black Hole",
  remnant: "Remnant",
  pulsar: "Pulsar",
  dust: "Dark Cloud",
};

export function makeObjects(space: SpaceInputs, ctx: MakeContext): void {
  const g = space.galaxy;
  const rng = makeRng(ctx.seed, "space-objects", space.roll);
  const R = g.diameterLy / 2;
  const home = homePosition(g);
  const keep = space.objects.filter((o) => o.by === "hand" || o.locked);
  const dots = galaxyDots(g, ctx.seed, space.roll, 700);
  const young = dots.young.length ? dots.young : dots.old;
  const old = dots.old.length ? dots.old : young;
  const made: SpaceObject[] = [];
  const add = (kind: SpaceObject["kind"], x: number, y: number, size: number) => {
    const id = nextId([...keep, ...made], "o");
    made.push(
      objectSchema.parse({
        id,
        kind,
        name: `${starNameOf(`${kind}-${id}-${ctx.seed}`)} ${OBJECT_NAMES[kind] ?? ""}`.trim(),
        x: Math.round(x),
        y: Math.round(y),
        size: round(size, 2),
        by: "seed",
      }),
    );
  };
  const pickAt = (list: [number, number][]): [number, number] =>
    list[rng.int(list.length)] ?? [0, 0];
  if (g.shape !== "elliptical") {
    for (let i = 0; i < 6; i++) {
      const [x, y] = pickAt(young);
      add("nebula", x, y, rng.range(20, 200));
    }
    for (let i = 0; i < 4; i++) {
      const [x, y] = pickAt(young);
      add("open-cluster", x, y, rng.range(10, 40));
    }
    for (let i = 0; i < 3; i++) {
      const [x, y] = pickAt(old);
      add("dust", x, y, rng.range(100, 600));
    }
  } else {
    for (let i = 0; i < 3; i++) {
      const [x, y] = pickAt(old);
      add("dust", x, y, rng.range(100, 400));
    }
  }
  // A nebula near home, so the sky has one (500 to 3,000 light-years off).
  if (g.shape !== "elliptical") {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(500, 3000);
    add("nebula", home.x + d * Math.cos(a), home.y + d * Math.sin(a), rng.range(30, 120));
  }
  for (let i = 0; i < 6; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = R * rng.range(0.05, 0.5);
    add("globular", d * Math.cos(a), d * Math.sin(a), rng.range(100, 200));
  }
  for (let i = 0; i < 3; i++) {
    const [x, y] = pickAt(old);
    add("remnant", x, y, rng.range(20, 100));
  }
  for (let i = 0; i < 3; i++) {
    const [x, y] = pickAt(old);
    add("pulsar", x, y, 0.1);
  }
  add("black-hole", 0, 0, 0.5);
  const heart = made[made.length - 1];
  if (heart) heart.name = "The Heart of the Galaxy";
  // Keep the ends of a bar free of nothing in particular; this only reads them so the bar and objects agree in tests.
  space.objects = [...keep, ...made];
}

// ---- 5. The sky and its constellations --------------------------------------------------------------------------------------

const CONSTELLATION_NAMES = [
  "The Hunter",
  "The Ferryman",
  "The Wolf",
  "The Lamp",
  "The Crown",
  "The Weaver",
  "The Plough",
  "The Heron",
  "The Anvil",
  "The Twin Sisters",
  "The Open Door",
  "The Harp",
  "The Serpent",
  "The Smith",
  "The Lantern",
  "The Mourner",
  "The Drum",
  "The Stag",
  "The Net",
  "The Bridge",
];
const MYTH = [
  "{c} say {n} was set in the sky to remind the living of a promise that was broken.",
  "To {c}, {n} is the shape of a hero who would not turn back, and who walks the sky every night.",
  "{c} tell that {n} watches the harvest, and that a year with a faint {n} means a poor one.",
  "{n} is the first thing {c} teach their children to find; it points the way to the cold season.",
  "In the oldest songs of {c}, {n} is a warning: when it rises with the dawn, the sea turns.",
];

/** A myth with the people and the figure put in; at the start of a sentence the people's name begins with a capital. */
const mythOf = (template: string, who: string, name: string): string =>
  template
    .replace("{c}", template.startsWith("{c}") ? who.charAt(0).toUpperCase() + who.slice(1) : who)
    .replace(/\{n\}/g, name);

/** Makes the shared set: the figures every people of the world knows. The sets of other peoples stay as they are. */
export function makeSky(space: SpaceInputs, ctx: MakeContext): void {
  makeSkySet(
    space,
    ctx,
    HOME_CULTURE.id,
    "the peoples of this world",
    makeRng(ctx.seed, "space-sky", space.roll),
  );
}

/**
 * Makes the constellations of one people (the shared set is the people "home") from the seed. Only
 * that people's own seed-made figures are replaced: its hand-drawn and locked ones stay, and the
 * constellations of every other people are not touched. Each people draws on its own rng (from the
 * seed, its set's id and its own remake count), so the same people gets the same figures every time and two peoples differ.
 */
export function makeSkySetFor(space: SpaceInputs, ctx: MakeContext, cultureId: string): boolean {
  if (cultureId === HOME_CULTURE.id) {
    makeSky(space, ctx);
    return true;
  }
  const culture = space.sky.cultures.find((c) => c.id === cultureId);
  if (!culture) return false;
  const who = culture.name || "This people";
  // Its own rng: from the set's id and its own roll only, so a rename, another people of the same
  // name, or the shared set being made again never changes what this people draws.
  makeSkySet(space, ctx, cultureId, who, makeRng(ctx.seed, `space-sky:${cultureId}`, culture.roll));
  return true;
}

function makeSkySet(
  space: SpaceInputs,
  ctx: MakeContext,
  cultureId: string,
  who: string,
  rng: ReturnType<typeof makeRng>,
): void {
  const others = space.sky.constellations.filter((c) => c.cultureId !== cultureId);
  const keep = space.sky.constellations.filter(
    (c) => c.cultureId === cultureId && (c.by === "hand" || c.locked),
  );
  const field = skyFieldOf({ ...space, sky: { ...space.sky, constellations: [] } }, ctx);
  const pool = brightest(field, 160);
  const taken = new Set(keep.flatMap((c) => c.stars));
  const seeds = pool.filter((s) => s.mag < 3.2 && !taken.has(s.id));
  const names = [...CONSTELLATION_NAMES].sort(() => rng.next() - 0.5);
  const usedNames = new Set(keep.map((c) => c.name));
  const made: Constellation[] = [];
  const centres: Vec3[] = [];
  const kept = keep.flatMap((c) =>
    c.stars.map((id) => field.stars.find((s) => s.id === id)?.dir).filter((d): d is Vec3 => !!d),
  );
  centres.push(...kept);
  // First the figures that lie far from one another, so they spread over the whole sky; then, if
  // fewer than eight were found, any that still fit.
  for (const minSep of [0.8, 0.45, 0.2]) {
    for (const seedStar of seeds) {
      if (made.length >= 8) break;
      if (taken.has(seedStar.id)) continue;
      if (centres.some((c) => angleBetween(c, seedStar.dir) < minSep)) continue;
      const cap = (15 + rng.next() * 25) * (Math.PI / 180);
      const want = 5 + rng.int(4);
      const group = pickFigureStars(
        seedStar,
        pool.filter((s) => !taken.has(s.id)),
        cap,
        want,
      );
      const lines = drawFigure(group);
      if (!lines) continue;
      const name = names.find((n) => !usedNames.has(n)) ?? `Figure ${made.length + 1}`;
      usedNames.add(name);
      for (const s of group) taken.add(s.id);
      centres.push(seedStar.dir);
      made.push(
        constellationSchema.parse({
          id: nextId([...others, ...keep, ...made], "k"),
          cultureId,
          name,
          myth: mythOf(rng.pick(MYTH), who, name),
          stars: group.map((s) => s.id),
          lines,
          by: "seed",
        }),
      );
    }
  }
  space.sky.constellations = [...others, ...keep, ...made];
}

// ---- 6. Routes ------------------------------------------------------------------------------------------------------------------

/** The stars the routes join: home, the stars with a system or a name, and the nearest ones that could hold life. */
export function routePlaces(space: SpaceInputs, stars: readonly NeighbourStar[]): NeighbourStar[] {
  const named = stars.filter((s) => s.home || s.defined || s.added || s.edited);
  const have = new Set(named.map((s) => s.id));
  const extra = stars
    .filter((s) => !have.has(s.id) && s.candidate)
    .slice(0, Math.max(0, 8 - named.length));
  return [...named, ...extra].slice(0, 14);
}

export function makeRoutes(space: SpaceInputs, ctx: MakeContext): void {
  const stars = neighbourhoodOf(space, ctx);
  const keep = space.routes.lanes.filter((l) => l.by === "hand" || l.locked);
  const made: Lane[] = [];
  const have = new Set(keep.map((l) => [l.a, l.b].sort().join("|")));
  const places = routePlaces(space, stars);
  const link = (a: NeighbourStar, b: NeighbourStar, kind: Lane["kind"]) => {
    const key = [a.id, b.id].sort().join("|");
    if (a.id === b.id || have.has(key)) return;
    have.add(key);
    made.push(
      laneSchema.parse({ id: nextId([...keep, ...made], "l"), a: a.id, b: b.id, kind, by: "seed" }),
    );
  };
  const near = (s: NeighbourStar) =>
    places
      .filter((p) => p.id !== s.id)
      .sort(
        (x, y) =>
          Math.hypot(x.x - s.x, x.y - s.y, x.z - s.z) - Math.hypot(y.x - s.x, y.y - s.y, y.z - s.z),
      );
  const d = (a: NeighbourStar, b: NeighbourStar) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  if (space.routes.mode === "jump") {
    for (const a of places)
      for (const b of places) if (a.id < b.id && d(a, b) <= space.routes.jumpLy) link(a, b, "lane");
    // A star with no lane is joined to its nearest neighbour, so nothing is cut off.
    for (const a of places)
      if (![...have].some((k) => k.split("|").includes(a.id))) {
        const n = near(a)[0];
        if (n) link(a, n, "lane");
      }
  } else if (space.routes.mode === "gates") {
    for (const a of places) for (const b of near(a).slice(0, 2)) link(a, b, "gate");
  }
  space.routes.lanes = [...keep, ...made];
}

// ---- 7. Planes ---------------------------------------------------------------------------------------------------------------------

const PLANE_NAMES = [
  "The Dreaming",
  "The Mirror Realm",
  "The Deep Below",
  "The Far Shore",
  "The Summer Court",
  "The Hollow",
  "The Ember Vault",
  "The Quiet Sea",
];

export function makePlanes(space: SpaceInputs, ctx: MakeContext): void {
  ensurePrime(space);
  const rng = makeRng(ctx.seed, "space-planes", space.roll);
  const keepPlanes = space.planes.filter(
    (p) => p.id === PRIME_PLANE || p.by === "hand" || p.locked,
  );
  const dropped = new Set(space.planes.filter((p) => !keepPlanes.includes(p)).map((p) => p.id));
  const keepPortals = space.portals.filter((p) => p.by === "hand" || p.locked);
  const made: Plane[] = [];
  const names = [...PLANE_NAMES].sort(() => rng.next() - 0.5);
  const count = ctx.mythMode ? 5 : 3;
  const forceIds = space.universe.forces.map((f) => f.id);
  const flows = [0.01, 0.1, 0.5, 1, 4, 20];
  for (let i = 0; i < count; i++) {
    const a = ((i + rng.range(-0.15, 0.15)) / count) * Math.PI * 2 - Math.PI / 2;
    const r = rng.range(0.34, 0.46);
    const kind = rng.pick(["plane", "plane", "dimension", "pocket", "universe"] as const);
    made.push(
      planeSchema.parse({
        id: nextId([...keepPlanes, ...made], "p"),
        name: names[i] ?? `Plane ${i + 1}`,
        kind,
        x: round(0.5 + r * Math.cos(a)),
        y: round(0.5 + r * Math.sin(a) * 0.95),
        timeFlow: rng.pick(flows),
        physics: kind === "universe" ? "own" : rng.pick(["same", "own", "myth"] as const),
        forces: Object.fromEntries(forceIds.map((f) => [f, round(rng.range(0.1, 1))])),
        by: "seed",
      }),
    );
  }
  const levels = ["galaxy", "star", "system", "site"] as const;
  const kinds = ["permanent", "cyclic", "once", "permanent"] as const;
  const portals: Portal[] = [];
  made.slice(0, 4).forEach((pl, i) => {
    const level = levels[i % levels.length]!;
    const ref = level === "star" ? HOME_STAR_ID : level === "system" ? ctx.system.hostId : "";
    const label =
      level === "galaxy"
        ? "A rift in the galaxy"
        : level === "star"
          ? "Beside the home star"
          : level === "system"
            ? "On this world"
            : "A place on the surface (choose which)";
    const kind = kinds[i % kinds.length]!;
    portals.push(
      portalSchema.parse({
        id: nextId([...keepPortals, ...portals], "q"),
        name: `Way to ${pl.name.replace(/^The /, "the ")}`,
        a: { plane: PRIME_PLANE, level, ref, label },
        b: { plane: pl.id, level: "place", ref: "", label: `The gate of ${pl.name}` },
        kind,
        trigger: i === 1 ? "eclipse" : "year",
        everyYears: rng.pick([7, 33, 100, 365]),
        openDays: rng.pick([1, 3, 9]),
        fromYear: kind === "once" ? Math.round(rng.range(-600, -50)) : null,
        by: "seed",
      }),
    );
  });
  if (made.length >= 3) {
    portals.push(
      portalSchema.parse({
        id: nextId([...keepPortals, ...portals], "q"),
        name: "The back stair",
        a: { plane: made[1]!.id, level: "place", label: "A stair in the dark" },
        b: { plane: made[2]!.id, level: "place", label: "A well that never fills" },
        kind: "permanent",
        by: "seed",
      }),
    );
  }
  space.planes = [...keepPlanes, ...made];
  space.portals = [
    ...keepPortals.filter((p) => !dropped.has(p.a.plane) && !dropped.has(p.b.plane)),
    ...portals,
  ];
}

// ---- 8. Events --------------------------------------------------------------------------------------------------------------------

export function makeEvents(space: SpaceInputs, ctx: MakeContext): void {
  const rng = makeRng(ctx.seed, "space-events", space.roll);
  const keep = space.events.filter((e) => e.by === "hand" || e.locked);
  const stars = neighbourhoodOf(space, ctx);
  const made: CosmicEvent[] = [];
  const add = (e: Partial<CosmicEvent>) =>
    made.push(eventSchema.parse({ id: nextId([...keep, ...made], "e"), by: "seed", ...e }));
  const massive = stars
    .filter((s) => !s.home && s.massSolar >= 8)
    .sort((a, b) => a.distLy - b.distLy)[0];
  add(
    massive
      ? {
          kind: "supernova",
          name: `The end of ${massive.name}`,
          starId: massive.id,
          yearsAgo: -Math.round(rng.range(1e5, 5e6)),
        }
      : {
          kind: "supernova",
          name: "A star that blew up",
          ly: Math.round(rng.range(80, 400)),
          yearsAgo: Math.round(rng.range(2e4, 2e6)),
        },
  );
  add({
    kind: "cloud",
    name: "The dark cloud crossing",
    ly: 0,
    yearsAgo: -Math.round(rng.range(2e4, 3e5)),
    note: "The sun passes through the edge of a dense cloud.",
  });
  add({
    kind: "burst",
    name: "The great flash",
    ly: Math.round(rng.range(2000, 9000)),
    yearsAgo: Math.round(rng.range(4e5, 5e6)),
  });
  if (ctx.mythMode)
    add({
      kind: "god-dies",
      name: "The first god dies",
      ly: 0,
      yearsAgo: Math.round(rng.range(3000, 20000)),
    });
  space.events = [...keep, ...made];
}

// ---- The whole level, and its stages ---------------------------------------------------------------------------------------

const MAKERS: Record<SpaceStageId, (s: SpaceInputs, c: MakeContext) => void> = {
  universe: (s, c) => makeUniverse(s, c),
  galaxy: makeGalaxy,
  stars: makeStars,
  objects: makeObjects,
  sky: makeSky,
  routes: makeRoutes,
  planes: makePlanes,
  events: makeEvents,
};

/** Makes one stage and records what it was made against. A locked stage is left alone. */
export function makeStage(
  space: SpaceInputs,
  stage: SpaceStageId,
  ctx: MakeContext,
  again = false,
): boolean {
  if (space.locks[stage]) return false;
  ensurePrime(space);
  // Pressing "Make again" on a stage that was made gives another roll, not the same result.
  if (again && space.made[stage] !== undefined) space.roll += 1;
  MAKERS[stage](space, ctx);
  space.made[stage] = stampOf(space, stage, ctx);
  space.edited[stage] = false;
  return true;
}

/** Makes every unlocked stage, in order. The roll moves on once, so a second press gives another space. */
export function makeSpace(space: SpaceInputs, ctx: MakeContext): void {
  ensurePrime(space);
  space.roll += 1;
  for (const stage of SPACE_STAGE_IDS) makeStage(space, stage, ctx);
}

/** Runs again the stages after this one that were made and are out of date (this stage stays as it is). */
export function makeFrom(space: SpaceInputs, stage: SpaceStageId, ctx: MakeContext): void {
  const at = SPACE_STAGE_IDS.indexOf(stage);
  for (const s of SPACE_STAGE_IDS.slice(at + 1))
    if (space.made[s] !== undefined && isStale(space, s, ctx)) makeStage(space, s, ctx);
}

export function isStale(space: SpaceInputs, stage: SpaceStageId, ctx: MakeContext): boolean {
  const stamp = space.made[stage];
  return stamp !== undefined && stamp !== stampOf(space, stage, ctx);
}

// ---- Another star's system -----------------------------------------------------------------------------------------------

/**
 * A system for a neighbour star, from its mass, age and the galaxy's iron content at home. The same
 * star always gets the same system for a seed, and the home system is never touched.
 */
export function systemForStar(
  seed: number,
  star: StarFacts,
  metallicity: number,
  id: string,
  mythMode: boolean,
): SystemInputs {
  const base = systemSchema.parse({
    star: { massSolar: star.massSolar, ageGyr: star.ageGyr, metallicity },
  });
  const hz = deriveSources(base).habitableZoneAU;
  const host = bodySchema.parse({
    id: "p1",
    name: "",
    type: "rocky",
    semiMajorAU: round((hz.inner + hz.outer) / 2, 3),
  });
  base.planets = [host];
  base.hostId = host.id;
  // The star is what it is: only the planets and what circles them are made.
  base.locks.star = true;
  const made = generateSystem(hashString(`${seed}:star:${id}`) | 0, base, mythMode);
  made.locks.star = false;
  return made;
}

export { galaxyFacts };
