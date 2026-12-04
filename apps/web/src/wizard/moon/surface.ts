/**
 * A moon as a world of its own (FW-11): what its surface is built from, and the working view of it.
 *
 * The moon stays a moon of its planet, in the same solar system and the same saved world. Its
 * physical card (size, gravity, day, starlight) is READ from the solar system every time, never
 * stored; what is stored is only what the author did on its surface (`WorldInputs.moonWorlds`, see
 * `moonWorldSchema`). To run the ordinary surface machinery on it, `moonViewOf` builds a working
 * view: a `WorldInputs` whose planet card, seed and stage settings are the moon's, with a `body`
 * marker. Edits made on the view are carried back into the planet's record by `foldMoonView`, and
 * nothing else of the planet's record is ever touched (tests guard this).
 *
 * First release: airless moons only, so the card has no air and no water, and four stages run
 * (Ground, Heights, Heat and cold, Landmarks). Pure and deterministic.
 */
import { hashInts, hashString } from "../core/util.ts";
import {
  type BodyView,
  type MoonWorld,
  type PlanetCard,
  type WorldInputs,
  moonWorldSchema,
  worldInputsSchema,
} from "../core/worldState.ts";
import { derivePlanet, deriveSources } from "../system/derive.ts";
import { deriveMoon, moonLabel, type MoonFacts } from "../system/moons.ts";
import { R_EARTH_KM } from "../system/kepler.ts";
import type { MoonBody, MoonType, PlanetBody, SystemInputs } from "../system/schema.ts";

/** A moon's axis leans this much (the Moon's own is 1.5 degrees); a small tilt gives mild seasons. */
export const MOON_AXIAL_TILT_DEG = 1.5;
/** The day taken for a moon that is not locked to its planet (the solar system does not say). */
export const FREE_SPIN_HOURS = 40;
/** Under these radii (km) a moon is too small to be round: gravity cannot pull it into a ball. */
export const ROUND_MIN_KM: Record<MoonType, number> = { rocky: 300, volcanic: 300, icy: 200 };
/** The most a moon's heights may span, metres either side of its datum. */
export const MAX_RELIEF_M = 12000;

/** Whether a moon is big enough to be round, and so to have a surface of its own. */
export const isRoundMoon = (m: Pick<MoonBody, "radiusKm" | "type">): boolean =>
  m.radiusKm >= ROUND_MIN_KM[m.type];

/** How high the highest ground may stand above the datum on a moon this size, metres. */
export const reliefCapM = (radiusKm: number): number =>
  Math.min(MAX_RELIEF_M, Math.round(0.0055 * radiusKm * 1000));

/** The moon's own seed: fixed by the world's seed and the moon's id, so each moon differs. */
export function moonSeed(worldSeed: number, moonId: string): number {
  return hashInts(worldSeed, hashString(moonId), 11, 5) % 1_000_000_000;
}

export interface MoonSurface {
  moon: MoonBody;
  host: PlanetBody;
  /** The planet's name ("Aldoria"), and the moon's ("Aldoria II"). */
  hostLabel: string;
  label: string;
  facts: MoonFacts;
  /** The card the stages run on (everything but the air and the water). */
  card: PlanetCard;
  body: BodyView;
  /** Hours for one turn against the stars; the moon's orbit when it is locked to its planet. */
  spinHours: number;
  locked: boolean;
  /** Hours from sunrise to sunrise. */
  solarDayHours: number;
  /** The planet's year, which is the moon's year too (days). */
  yearDays: number;
  /** How wide the planet looks from the moon's surface, degrees. */
  planetInSkyDeg: number;
  /** The planet never moves across the sky (a locked moon), only through its phases. */
  planetFixed: boolean;
}

export type MoonSurfaceStatus =
  | { ok: true; surface: MoonSurface }
  | { ok: false; reason: "missing" }
  | { ok: false; reason: "too-small"; moon: MoonBody; minKm: number; label: string };

/** The name of a planet as the solar system screens show it: the world's own name for the host. */
export function planetLabelOf(
  inputs: Pick<WorldInputs, "name">,
  system: SystemInputs,
  p: PlanetBody,
): string {
  return p.id === system.hostId ? inputs.name : p.name || p.id;
}

/** What a moon's surface is built from, or why it has none. */
export function moonSurfaceOf(
  inputs: Pick<WorldInputs, "system" | "name">,
  moonId: string,
): MoonSurfaceStatus {
  const system = inputs.system;
  const moon = system?.moons.find((m) => m.id === moonId);
  const host = moon ? system!.planets.find((p) => p.id === moon.hostId) : undefined;
  if (!system || !moon || !host) return { ok: false, reason: "missing" };
  const hostLabel = planetLabelOf(inputs, system, host);
  const label = moonLabel(system, moon, hostLabel);
  if (!isRoundMoon(moon)) {
    return { ok: false, reason: "too-small", moon, minKm: ROUND_MIN_KM[moon.type], label };
  }
  const sources = deriveSources(system);
  const facts = deriveMoon(system, moon, sources);
  if (!facts) return { ok: false, reason: "missing" };
  const pf = derivePlanet(system, host, sources);
  const locked = facts.locked;
  const spinHours = locked ? facts.periodDays * 24 : FREE_SPIN_HOURS;
  const yearHours = pf.periodDays * 24;
  // Sunrise to sunrise: the spin and the moon's way round the star taken together.
  const sign = facts.retrograde && locked ? 1 : -1;
  const solarDayHours = clampHours(1 / Math.abs(1 / spinHours + sign / yearHours));
  const card: PlanetCard = {
    radiusEarth: Math.min(20, Math.max(0.02, moon.radiusKm / R_EARTH_KM)),
    gravityG: Math.min(20, Math.max(0.005, facts.gravityMs2 / 9.80665)),
    axialTiltDeg: MOON_AXIAL_TILT_DEG,
    dayHours: clampHours(spinHours),
    spin: "prograde",
    fluxEarth: Math.min(50, Math.max(0, pf.fluxAtA)),
    eccentricity: host.eccentricity,
    greenhouseOffsetC: 0,
    // Nothing is sea: the datum sits below the lowest ground there can be.
    seaLevelM: -20000,
    biosphere: "none",
    tidallyLocked: false,
    yearDays: pf.periodDays,
  };
  const body: BodyView = {
    kind: "moon",
    moonId: moon.id,
    hostId: host.id,
    type: moon.type,
    radiusKm: moon.radiusKm,
    solarDayHours,
    heatingWm2: Number(facts.heatingWm2.toPrecision(3)),
  };
  return {
    ok: true,
    surface: {
      moon,
      host,
      hostLabel,
      label,
      facts,
      card,
      body,
      spinHours,
      locked,
      solarDayHours,
      yearDays: pf.periodDays,
      planetInSkyDeg: planetSky(pf.radiusEarth, moon),
      planetFixed: locked,
    },
  };
}

const clampHours = (h: number): number => Math.min(100000, Math.max(0.5, h));

function planetSky(radiusEarth: number, moon: MoonBody): number {
  return (2 * Math.atan((radiusEarth * R_EARTH_KM) / moon.semiMajorKm) * 180) / Math.PI;
}

// ---- The saved part --------------------------------------------------------------------------------------------

/** A moon surface as it starts: mostly highland, a usual number of craters, nothing made by hand. */
export function defaultMoonWorld(): MoonWorld {
  const w = moonWorldSchema.parse({});
  w.stages.crust.landFraction = 0.8;
  w.stages.crust.craters = "normal";
  return w;
}

/** The saved surface of a moon, or the starting one when it has never been changed. */
export const moonWorldOf = (inputs: Pick<WorldInputs, "moonWorlds">, moonId: string): MoonWorld =>
  inputs.moonWorlds?.[moonId] ?? defaultMoonWorld();

// ---- The working view ------------------------------------------------------------------------------------------

const BLANK = worldInputsSchema.parse({});

/** A fresh working view (never cached, safe to change): null when the moon has no surface. */
export function buildMoonView(home: WorldInputs, moonId: string): WorldInputs | null {
  const status = moonSurfaceOf(home, moonId);
  if (!status.ok) return null;
  const s = status.surface;
  const w = moonWorldOf(home, moonId);
  const view: WorldInputs = structuredClone(BLANK);
  view.id = `${home.id}:${moonId}`;
  view.name = s.label;
  view.seed = moonSeed(home.seed, moonId) + w.seedOffset;
  view.planet = { ...s.card };
  view.system = null;
  view.mythMode = home.mythMode;
  view.stages.crust = structuredClone(w.stages.crust);
  view.stages.height = structuredClone(w.stages.height);
  view.stages.climate = structuredClone(w.stages.climate);
  view.stages.landmarks = structuredClone(w.stages.landmarks);
  view.edits = structuredClone(w.edits);
  view.locks = structuredClone(w.locks);
  view.featureMeta = structuredClone(w.featureMeta);
  view.userFeatures = structuredClone(w.userFeatures);
  view.body = s.body;
  return view;
}

const cache = new WeakMap<WorldInputs, Map<string, WorldInputs | null>>();

/**
 * The working view of a moon's surface for the page and the engine: the same object for the same
 * saved inputs, so what draws from it is not rebuilt on every render. Treat it as read-only.
 */
export function moonViewOf(home: WorldInputs, moonId: string): WorldInputs | null {
  let byMoon = cache.get(home);
  if (!byMoon) cache.set(home, (byMoon = new Map()));
  if (!byMoon.has(moonId)) byMoon.set(moonId, buildMoonView(home, moonId));
  return byMoon.get(moonId) ?? null;
}

/**
 * Carries what was changed on a moon's view back into the planet's record (the draft), and nothing
 * else: the planet card, the planet's own stages, edits, locks and seed are never written from here.
 */
export function foldMoonView(home: WorldInputs, moonId: string, view: WorldInputs): void {
  const w = moonWorldOf(home, moonId);
  w.stages = {
    crust: view.stages.crust,
    height: view.stages.height,
    climate: view.stages.climate,
    landmarks: view.stages.landmarks,
  };
  w.edits = view.edits;
  w.locks = view.locks;
  w.featureMeta = view.featureMeta;
  w.userFeatures = view.userFeatures;
  w.seedOffset = view.seed - moonSeed(home.seed, moonId);
  (home.moonWorlds ??= {})[moonId] = w;
}

/** Changes a moon's surface through its working view and folds the change back (one draft). */
export function editMoonWorld(
  home: WorldInputs,
  moonId: string,
  fn: (view: WorldInputs) => void,
): void {
  const view = buildMoonView(home, moonId);
  if (!view) return;
  fn(view);
  foldMoonView(home, moonId, view);
}

/** Drops the surfaces of moons that are gone. (One that only became too small keeps its work: it comes back with the size.) */
export function pruneMoonWorlds(home: WorldInputs): void {
  if (!home.moonWorlds) return;
  for (const id of Object.keys(home.moonWorlds)) {
    const s = moonSurfaceOf(home, id);
    if (!s.ok && s.reason === "missing") delete home.moonWorlds[id];
  }
  if (Object.keys(home.moonWorlds).length === 0) delete home.moonWorlds;
}

/** The moons that have a surface worked on (saved), by id. */
export const moonsWithSurface = (home: Pick<WorldInputs, "moonWorlds">): string[] =>
  Object.keys(home.moonWorlds ?? {});

// ---- Listing ---------------------------------------------------------------------------------------------------

/** The moons of this world's system that are big enough to be round, with the names the screens use. */
export function roundMoonsOf(
  home: Pick<WorldInputs, "system" | "name">,
): { id: string; label: string; hostLabel: string }[] {
  const system = home.system;
  if (!system) return [];
  const out: { id: string; label: string; hostLabel: string }[] = [];
  for (const m of system.moons) {
    if (!isRoundMoon(m)) continue;
    const s = moonSurfaceOf(home, m.id);
    if (s.ok) out.push({ id: m.id, label: s.surface.label, hostLabel: s.surface.hostLabel });
  }
  return out;
}

// ---- Size ---------------------------------------------------------------------------------------------------------

/** What the saved surfaces of moons take in the record, in bytes of JSON. */
export const moonWorldsBytes = (home: Pick<WorldInputs, "moonWorlds">): number =>
  home.moonWorlds ? JSON.stringify(home.moonWorlds).length : 0;
