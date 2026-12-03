/**
 * Small, pure changes to a world's space record. The screen calls them inside
 * `session.edit(label, (d) => editSpace(d, (s) => ...))`: one undo step each, saved with the world.
 * Each marks the stage it belongs to as "edited by hand".
 */
import type { WorldInputs } from "../core/worldState.ts";
import type { StageStatus } from "../core/pipeline.ts";
import { type MakeContext, isStale, makeSkySetFor, nextId, systemForStar } from "./generate.ts";
import { normaliseSystem } from "../system/link.ts";
import type { SystemInputs } from "../system/schema.ts";
import { PEOPLE_NAME_MAX, type WorldPeople, matchPeoples } from "./peoples.ts";
import { defaultSpace, ensurePrime } from "./link.ts";
import { metallicityAtRadius } from "./galaxy.ts";
import { type NeighbourStar, HOME_STAR_ID } from "./neighbourhood.ts";
import {
  PRIME_PLANE,
  SPACE_STAGES,
  type Constellation,
  type CosmicEvent,
  type Force,
  type Galaxy,
  type Lane,
  type NbStar,
  type Plane,
  type Portal,
  type SpaceInputs,
  type SpaceObject,
  type SpaceStageId,
  type StarsSettings,
  constellationSchema,
  eventSchema,
  forceSchema,
  laneSchema,
  nbStarSchema,
  objectSchema,
  planeSchema,
  portalSchema,
} from "./schema.ts";

/** Runs `fn` on the world's space record, making the skeleton real first if the world has none. */
export function editSpace(d: WorldInputs, fn: (s: SpaceInputs) => void): void {
  d.space ??= defaultSpace();
  ensurePrime(d.space);
  fn(d.space);
}

const touch = (s: SpaceInputs, stage: SpaceStageId): void => {
  s.edited[stage] = true;
};

export const toggleSpaceLock = (s: SpaceInputs, stage: SpaceStageId): void => {
  s.locks[stage] = !s.locks[stage];
};

// ---- 1. Universe ---------------------------------------------------------------------------------------------------------

export function setUniverse(s: SpaceInputs, patch: Partial<SpaceInputs["universe"]>): void {
  Object.assign(s.universe, patch);
  touch(s, "universe");
}

export function addForce(s: SpaceInputs, patch: Partial<Force> = {}): string {
  const id = nextId(s.universe.forces, "f");
  s.universe.forces.push(
    forceSchema.parse({
      id,
      name: s.universe.forces.length === 0 ? "Magic" : "A new force",
      ...patch,
    }),
  );
  touch(s, "universe");
  return id;
}

export function patchForce(s: SpaceInputs, id: string, patch: Partial<Force>): void {
  const f = s.universe.forces.find((x) => x.id === id);
  if (f) Object.assign(f, patch);
  touch(s, "universe");
}

export function removeForce(s: SpaceInputs, id: string): void {
  s.universe.forces = s.universe.forces.filter((f) => f.id !== id);
  for (const p of s.planes) delete p.forces[id];
  for (const o of s.objects) if (o.force === id) o.force = "";
  touch(s, "universe");
}

// ---- 2. Galaxy ---------------------------------------------------------------------------------------------------------------

export function patchGalaxy(s: SpaceInputs, patch: Partial<Galaxy>): void {
  Object.assign(s.galaxy, patch);
  touch(s, "galaxy");
}

// ---- 3. Stars ----------------------------------------------------------------------------------------------------------------

export function patchStarsSettings(s: SpaceInputs, patch: Partial<StarsSettings>): void {
  Object.assign(s.stars, patch);
  touch(s, "stars");
}

/** Changes a star of the neighbourhood: one the author added, or one the seed made (the change is remembered by id). */
export function patchNeighbour(
  s: SpaceInputs,
  id: string,
  full: Partial<Omit<NbStar, "id">>,
): void {
  // A star with a system keeps its mass and age in the system: that is the one source for both.
  const { massSolar, ageGyr, ...patch } = full;
  const sys = s.systems[id];
  if (sys) {
    if (massSolar !== undefined) sys.star.massSolar = Math.min(500, Math.max(0.01, massSolar));
    if (ageGyr !== undefined) sys.star.ageGyr = ageGyr;
    if (massSolar !== undefined || ageGyr !== undefined) sys.edited.star = true;
  } else {
    if (massSolar !== undefined) (patch as Partial<NbStar>).massSolar = massSolar;
    if (ageGyr !== undefined) (patch as Partial<NbStar>).ageGyr = ageGyr;
  }
  if (Object.keys(patch).length === 0) {
    touch(s, "stars");
    return;
  }
  const added = s.stars.added.find((x) => x.id === id);
  if (added) Object.assign(added, patch);
  else s.stars.edits[id] = { ...s.stars.edits[id], ...patch };
  touch(s, "stars");
}

export function addNeighbour(
  s: SpaceInputs,
  at: { x: number; y: number; z?: number },
  patch: Partial<NbStar> = {},
): string {
  const id = nextId(s.stars.added, "n");
  s.stars.added.push(
    nbStarSchema.parse({
      id,
      name: patch.name ?? `Star ${s.stars.added.length + 1}`,
      x: at.x,
      y: at.y,
      z: at.z ?? 0,
      ...patch,
    }),
  );
  touch(s, "stars");
  return id;
}

/** Removes a star: one the author added disappears; one the seed made is remembered as removed. Home cannot go. */
export function removeNeighbour(s: SpaceInputs, id: string): void {
  if (id === HOME_STAR_ID) return;
  if (s.stars.added.some((x) => x.id === id))
    s.stars.added = s.stars.added.filter((x) => x.id !== id);
  else {
    s.stars.removed.push(id);
    delete s.stars.edits[id];
  }
  delete s.systems[id];
  s.sky.constellations = s.sky.constellations.map((c) => dropStar(c, id));
  s.routes.lanes = s.routes.lanes.filter((l) => l.a !== id && l.b !== id);
  touch(s, "stars");
}

const dropStar = (c: Constellation, id: string): Constellation => ({
  ...c,
  stars: c.stars.filter((x) => x !== id),
  lines: c.lines.filter(([a, b]) => a !== id && b !== id),
});

/** Makes the system of a star (its mass, age and the iron of home's place go in) and keeps it. */
export function defineSystem(
  s: SpaceInputs,
  star: NeighbourStar,
  seed: number,
  mythMode: boolean,
): void {
  if (star.home) return;
  const metal = metallicityAtRadius(s.galaxy, s.galaxy.homeRadius);
  s.systems[star.id] = systemForStar(
    seed,
    { massSolar: star.massSolar, ageGyr: star.ageGyr, colour: star.colour } as never,
    metal,
    star.id,
    mythMode,
  );
  touch(s, "stars");
}

/** What the map holds for a star: a mass of 0.08 to 150 Suns and an age of 0 to 1000 billion years. */
export const MAP_MASS_RANGE = [0.08, 150] as const;
export const MAP_AGE_MAX_GYR = 1000;

/** Whether a system's star has a mass or age the map cannot hold, so forgetting the system would round it. */
export function starOutsideMap(sys: SystemInputs): boolean {
  const { massSolar, ageGyr } = sys.star;
  return (
    massSolar < MAP_MASS_RANGE[0] ||
    massSolar > MAP_MASS_RANGE[1] ||
    (ageGyr !== null && ageGyr > MAP_AGE_MAX_GYR)
  );
}

/**
 * Forgets a star's system. The star keeps the mass and age its system had, so it does not change on
 * the map; a value the map cannot hold is rounded to its nearest (see `starOutsideMap`, which the
 * card uses to say so first).
 */
export function forgetSystem(s: SpaceInputs, id: string): void {
  const sys = s.systems[id];
  if (sys) {
    const mass = Math.min(MAP_MASS_RANGE[1], Math.max(MAP_MASS_RANGE[0], sys.star.massSolar));
    const age = sys.star.ageGyr === null ? null : Math.min(MAP_AGE_MAX_GYR, sys.star.ageGyr);
    const added = s.stars.added.find((x) => x.id === id);
    if (added) {
      added.massSolar = mass;
      added.ageGyr = age;
    } else if (sys.edited.star) {
      s.stars.edits[id] = { ...s.stars.edits[id], massSolar: mass, ageGyr: age };
    }
  }
  delete s.systems[id];
  touch(s, "stars");
}

/**
 * Changes another star's system, and nothing else: the home system, the planet card and the
 * surface are never touched (unlike `editSystem`, which writes the planet card). Returns false when
 * the star has no system, so the screen can say so. Moons and belts are not edited here yet.
 */
export function editStarSystem(
  d: WorldInputs,
  starId: string,
  fn: (system: SystemInputs) => void,
): boolean {
  const sys = d.space?.systems[starId];
  if (!sys) return false;
  fn(sys);
  normaliseSystem(sys);
  return true;
}

/** The name of an undo step in another star's system: "Nadaae: planet d distance". */
export function starStepLabel(starName: string, label: string): string {
  return `${starName}: ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
}

// ---- 4. Objects ---------------------------------------------------------------------------------------------------------------

export function addObject(s: SpaceInputs, patch: Partial<SpaceObject> = {}): string {
  const id = nextId(s.objects, "o");
  s.objects.push(
    objectSchema.parse({ id, name: `Object ${s.objects.length + 1}`, by: "hand", ...patch }),
  );
  touch(s, "objects");
  return id;
}

export function patchObject(s: SpaceInputs, id: string, patch: Partial<SpaceObject>): void {
  const o = s.objects.find((x) => x.id === id);
  if (!o) return;
  Object.assign(o, patch);
  // A seed-made object the author changed is theirs now: "make again" leaves it.
  if (!("locked" in patch)) o.by = "hand";
  touch(s, "objects");
}

export function removeObject(s: SpaceInputs, id: string): void {
  s.objects = s.objects.filter((o) => o.id !== id);
  touch(s, "objects");
}

// ---- 5. Sky ----------------------------------------------------------------------------------------------------------------------

/** A new id for a set of constellations: never one that was used before, because a set draws from its id. */
function newCultureId(s: SpaceInputs): string {
  const used = s.sky.cultures.map((c) => Number(/^c(\d+)$/.exec(c.id)?.[1] ?? 0));
  const n = Math.max(s.sky.serial, s.sky.cultures.length, ...used) + 1;
  s.sky.serial = n;
  return `c${n}`;
}

export function addCulture(s: SpaceInputs, name: string): string {
  const id = newCultureId(s);
  s.sky.cultures.push({ id, name, roll: 0 });
  touch(s, "sky");
  return id;
}

/**
 * The set that stands for a people of the History: the one already matched to it (see
 * `matchPeoples`), brought up to date with its id and name, or a new one with no constellations.
 */
export function ensurePeopleCulture(
  s: SpaceInputs,
  people: WorldPeople,
  peoples: readonly WorldPeople[],
): string {
  const match = matchPeoples(s.sky.cultures, peoples);
  const have = s.sky.cultures.find((c) => match.get(c.id)?.id === people.id);
  // The sky keeps at most 60 characters of a name (a longer one would be blanked when saved).
  const name = people.name.slice(0, PEOPLE_NAME_MAX);
  if (have) {
    have.people = { id: people.id, name };
    have.name = name;
    return have.id;
  }
  const id = newCultureId(s);
  s.sky.cultures.push({ id, name, people: { id: people.id, name }, roll: 0 });
  touch(s, "sky");
  return id;
}

/**
 * Makes a people's own constellations from the seed ("Make a first set for Tharen", and "Make
 * again" for a people that has some). Only that people's figures change.
 */
export function makePeopleSet(
  s: SpaceInputs,
  ctx: MakeContext,
  cultureId: string,
  again: boolean,
): void {
  const c = s.sky.cultures.find((x) => x.id === cultureId);
  if (!c) return;
  if (again) c.roll += 1;
  makeSkySetFor(s, ctx, cultureId);
  touch(s, "sky");
}

export function addConstellation(
  s: SpaceInputs,
  cultureId: string,
  patch: Partial<Constellation> = {},
): string {
  const id = nextId(s.sky.constellations, "k");
  s.sky.constellations.push(
    constellationSchema.parse({
      id,
      cultureId,
      name: `Figure ${s.sky.constellations.length + 1}`,
      by: "hand",
      ...patch,
    }),
  );
  touch(s, "sky");
  return id;
}

export function patchConstellation(
  s: SpaceInputs,
  id: string,
  patch: Partial<Constellation>,
): void {
  const c = s.sky.constellations.find((x) => x.id === id);
  if (!c) return;
  Object.assign(c, patch);
  if (!("locked" in patch)) c.by = "hand";
  touch(s, "sky");
}

/** Joins two stars of a constellation with a line (or takes the line away if it is there). */
export function toggleLine(s: SpaceInputs, id: string, a: string, b: string): void {
  const c = s.sky.constellations.find((x) => x.id === id);
  if (!c || a === b) return;
  const at = c.lines.findIndex(([x, y]) => (x === a && y === b) || (x === b && y === a));
  if (at >= 0) c.lines.splice(at, 1);
  else {
    c.lines.push([a, b]);
    for (const n of [a, b]) if (!c.stars.includes(n)) c.stars.push(n);
  }
  // A star with no line left is no longer part of it.
  c.stars = c.stars.filter((n) => c.lines.some(([x, y]) => x === n || y === n));
  c.by = "hand";
  touch(s, "sky");
}

export function removeConstellation(s: SpaceInputs, id: string): void {
  s.sky.constellations = s.sky.constellations.filter((c) => c.id !== id);
  touch(s, "sky");
}

// ---- 6. Routes ---------------------------------------------------------------------------------------------------------------------

export function setRoutes(
  s: SpaceInputs,
  patch: Partial<Omit<SpaceInputs["routes"], "lanes">>,
): void {
  Object.assign(s.routes, patch);
  touch(s, "routes");
}

export function addLane(
  s: SpaceInputs,
  a: string,
  b: string,
  kind: Lane["kind"] = "lane",
): string | null {
  if (a === b || s.routes.lanes.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a)))
    return null;
  const id = nextId(s.routes.lanes, "l");
  s.routes.lanes.push(laneSchema.parse({ id, a, b, kind, by: "hand" }));
  touch(s, "routes");
  return id;
}

export function patchLane(s: SpaceInputs, id: string, patch: Partial<Lane>): void {
  const l = s.routes.lanes.find((x) => x.id === id);
  if (!l) return;
  Object.assign(l, patch);
  if (!("locked" in patch)) l.by = "hand";
  touch(s, "routes");
}

export function removeLane(s: SpaceInputs, id: string): void {
  s.routes.lanes = s.routes.lanes.filter((l) => l.id !== id);
  touch(s, "routes");
}

// ---- 7. Planes and portals -------------------------------------------------------------------------------------------------------

/** The diagram's size in its own units, the margin round it, and the ring the free-spot search uses. */
const DIAGRAM = { w: 100, h: 64, margin: 4, ring: 30 };

/**
 * An empty spot for a new plane: of twelve points on a ring round the middle of the diagram, the
 * one farthest from every plane there (x and y are shares, 0 to 1).
 */
export function freePlaneSpot(planes: readonly Pick<Plane, "x" | "y">[]): { x: number; y: number } {
  const { w, h, margin, ring } = DIAGRAM;
  const at = (p: { x: number; y: number }): [number, number] => [
    margin + p.x * (w - 2 * margin),
    margin + p.y * (h - 2 * margin),
  ];
  let best = { x: 0.5, y: 0.5, d: -1 };
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.3;
    const px = Math.min(w - margin, Math.max(margin, w / 2 + ring * Math.cos(a)));
    const py = Math.min(h - margin, Math.max(margin, h / 2 + ring * Math.sin(a)));
    const d = Math.min(...planes.map((p) => Math.hypot(at(p)[0] - px, at(p)[1] - py)), 1e9);
    if (d > best.d)
      best = {
        x: Math.round(((px - margin) / (w - 2 * margin)) * 100) / 100,
        y: Math.round(((py - margin) / (h - 2 * margin)) * 100) / 100,
        d,
      };
  }
  return { x: best.x, y: best.y };
}

export function addPlane(s: SpaceInputs, patch: Partial<Plane> = {}): string {
  const id = nextId(s.planes, "p");
  const n = s.planes.length;
  const spot = freePlaneSpot(s.planes);
  s.planes.push(
    planeSchema.parse({
      id,
      name: `Plane ${n}`,
      x: spot.x,
      y: spot.y,
      by: "hand",
      ...patch,
    }),
  );
  touch(s, "planes");
  return id;
}

export function patchPlane(s: SpaceInputs, id: string, patch: Partial<Plane>): void {
  const p = s.planes.find((x) => x.id === id);
  if (!p) return;
  Object.assign(p, patch);
  if (!("locked" in patch) && id !== PRIME_PLANE) p.by = "hand";
  touch(s, "planes");
}

/** Removes a plane and the portals that led to it. This universe cannot be removed. */
export function removePlane(s: SpaceInputs, id: string): boolean {
  if (id === PRIME_PLANE) return false;
  s.planes = s.planes.filter((p) => p.id !== id);
  s.portals = s.portals.filter((q) => q.a.plane !== id && q.b.plane !== id);
  touch(s, "planes");
  return true;
}

/**
 * The two ends a new portal gets when it is made "for" a plane: this universe and that plane, or,
 * for this universe itself, this universe and the first other plane. Null when there is no other plane.
 */
export function defaultPortalEnds(s: SpaceInputs, planeId: string): [string, string] | null {
  if (planeId !== PRIME_PLANE && s.planes.some((p) => p.id === planeId))
    return [PRIME_PLANE, planeId];
  const other = s.planes.find((p) => p.id !== PRIME_PLANE);
  return other ? [PRIME_PLANE, other.id] : null;
}

export function addPortal(
  s: SpaceInputs,
  a: string,
  b: string,
  patch: Partial<Portal> = {},
): string {
  const id = nextId(s.portals, "q");
  const name = (pid: string) => s.planes.find((p) => p.id === pid)?.name ?? pid;
  s.portals.push(
    portalSchema.parse({
      id,
      name: `Way from ${name(a)} to ${name(b)}`,
      a: { plane: a, level: a === PRIME_PLANE ? "galaxy" : "place", label: "" },
      b: { plane: b, level: b === PRIME_PLANE ? "galaxy" : "place", label: "" },
      by: "hand",
      ...patch,
    }),
  );
  touch(s, "planes");
  return id;
}

export function patchPortal(s: SpaceInputs, id: string, patch: Partial<Portal>): void {
  const q = s.portals.find((x) => x.id === id);
  if (!q) return;
  Object.assign(q, patch);
  if (!("locked" in patch)) q.by = "hand";
  touch(s, "planes");
}

export function removePortal(s: SpaceInputs, id: string): void {
  s.portals = s.portals.filter((q) => q.id !== id);
  touch(s, "planes");
}

// ---- 8. Events ----------------------------------------------------------------------------------------------------------------------

export function addEvent(s: SpaceInputs, patch: Partial<CosmicEvent> = {}): string {
  const id = nextId(s.events, "e");
  s.events.push(
    eventSchema.parse({ id, name: `Event ${s.events.length + 1}`, by: "hand", ...patch }),
  );
  touch(s, "events");
  return id;
}

export function patchEvent(s: SpaceInputs, id: string, patch: Partial<CosmicEvent>): void {
  const e = s.events.find((x) => x.id === id);
  if (!e) return;
  Object.assign(e, patch);
  if (!("locked" in patch)) e.by = "hand";
  touch(s, "events");
}

export function removeEvent(s: SpaceInputs, id: string): void {
  s.events = s.events.filter((e) => e.id !== id);
  touch(s, "events");
}

// ---- Entries ---------------------------------------------------------------------------------------------------------------------------

/** What kinds of thing can be linked to an encyclopedia entry. */
export type EntryTarget =
  | { kind: "star"; id: string }
  | { kind: "object"; id: string }
  | { kind: "constellation"; id: string }
  | { kind: "plane"; id: string }
  | { kind: "portal"; id: string }
  | { kind: "event"; id: string };

/** Links an item to the entry at `path` (or unlinks it, with null). */
export function setEntry(s: SpaceInputs, t: EntryTarget, path: string | null): void {
  const v = path ?? undefined;
  const set = <T extends { entry?: string | undefined }>(x: T | undefined) => {
    if (!x) return;
    if (v === undefined) delete x.entry;
    else x.entry = v;
  };
  switch (t.kind) {
    case "star": {
      const a = s.stars.added.find((x) => x.id === t.id);
      if (a) set(a);
      else {
        const e = (s.stars.edits[t.id] ??= {});
        set(e);
      }
      break;
    }
    case "object":
      set(s.objects.find((x) => x.id === t.id));
      break;
    case "constellation":
      set(s.sky.constellations.find((x) => x.id === t.id));
      break;
    case "plane":
      set(s.planes.find((x) => x.id === t.id));
      break;
    case "portal":
      set(s.portals.find((x) => x.id === t.id));
      break;
    case "event":
      set(s.events.find((x) => x.id === t.id));
      break;
  }
}

// ---- Stage rows ----------------------------------------------------------------------------------------------------------------------

export interface SpaceStageRow {
  id: SpaceStageId;
  number: number;
  title: string;
  short: string;
  status: StageStatus;
  locked: boolean;
  /** The reason it is out of date, in words. */
  why?: string;
}

const WHY: Record<SpaceStageId, string> = {
  universe: "",
  galaxy: "The age of the universe changed.",
  stars: "The galaxy, home's star or the universe's age changed.",
  objects: "The galaxy changed.",
  sky: "The stars or the galaxy changed.",
  routes: "The stars changed.",
  planes: "The universe's forces changed.",
  events: "The stars or the objects changed.",
};

/** The status of every stage: locked, out of date, edited by hand, made or empty. */
export function spaceStageRows(s: SpaceInputs, ctx: MakeContext): SpaceStageRow[] {
  return SPACE_STAGES.map((d) => {
    const locked = s.locks[d.id] === true;
    const made = s.made[d.id] !== undefined;
    const stale = made && isStale(s, d.id, ctx);
    const status: StageStatus = locked
      ? "locked"
      : stale
        ? "stale"
        : s.edited[d.id]
          ? "edited"
          : made
            ? "generated"
            : "empty";
    return {
      id: d.id,
      number: d.number,
      title: d.title,
      short: d.short,
      status,
      locked,
      ...(stale ? { why: WHY[d.id] } : {}),
    };
  });
}
