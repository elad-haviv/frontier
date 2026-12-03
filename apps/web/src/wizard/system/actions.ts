/**
 * Small, pure changes to a system (they write into the draft they are given). The screen calls
 * them inside `session.edit(label, (d) => editSystem(d, (s) => ...))`. Each marks the stage it
 * belongs to as "edited by hand": the star's values are stage 1, a planet's place and size and
 * type are stage 3, and its tilt, day, spin and tidal locking are stage 4 (the planet card).
 */
import { makeRng } from "../core/util.ts";
import { derivePlanet, deriveSources } from "./derive.ts";
import { orbitRangeAU } from "./link.ts";
import { newPlanetId, randomPlanet } from "./generate.ts";
import {
  type BuiltSystemStage,
  type CompanionInputs,
  type PlanetBody,
  SURFACE_TYPES,
  SYSTEM_STAGES,
  type SystemInputs,
  type SystemStageId,
  type StarInputs,
  companionSchema,
} from "./schema.ts";
import type { StageStatus } from "../core/pipeline.ts";

/** Fields of a planet that belong to stage 4 (the planet card) rather than stage 3. */
export const CARD_FIELDS: readonly (keyof PlanetBody)[] = [
  "axialTiltDeg",
  "dayHours",
  "spin",
  "lock",
];

export function patchStar(s: SystemInputs, patch: Partial<StarInputs>): void {
  Object.assign(s.star, patch);
  s.edited.star = true;
}

export function addCompanion(s: SystemInputs, patch: Partial<CompanionInputs> = {}): void {
  const main = s.star.massSolar;
  s.companion = companionSchema.parse({
    massSolar: Math.max(0.1, Math.round(main * 0.5 * 100) / 100),
    separationAU: 0.1,
    ...patch,
  });
  s.edited.star = true;
}

export function patchCompanion(s: SystemInputs, patch: Partial<CompanionInputs>): void {
  if (!s.companion) return;
  Object.assign(s.companion, patch);
  s.edited.star = true;
}

export function removeCompanion(s: SystemInputs): void {
  s.companion = null;
  s.edited.star = true;
}

/** Changes a planet. The stage that is marked edited depends on which field changed. */
export function patchPlanet(s: SystemInputs, id: string, patch: Partial<PlanetBody>): void {
  const p = s.planets.find((x) => x.id === id);
  if (!p) return;
  Object.assign(p, patch);
  const keys = Object.keys(patch) as (keyof PlanetBody)[];
  if (keys.some((k) => CARD_FIELDS.includes(k))) s.edited.card = true;
  if (keys.some((k) => !CARD_FIELDS.includes(k))) s.edited.planets = true;
}

/** Adds a planet at a distance (default: past the outermost one), typed by the frost line. Returns its id. */
export function addPlanet(
  s: SystemInputs,
  seed: number,
  at?: { aAU?: number; periapsisDeg?: number; phaseDeg?: number },
): string {
  const sources = deriveSources(s);
  const outermost = Math.max(...s.planets.map((p) => p.semiMajorAU));
  const a = at?.aAU ?? outermost * 1.6;
  const id = newPlanetId(s);
  const rng = makeRng(seed, "add-planet", s.seedOffset, id);
  const p = randomPlanet(rng, id, a, sources.frostLineAU);
  p.name = `Planet ${s.planets.length + 1}`;
  if (at?.periapsisDeg !== undefined) p.periapsisDeg = at.periapsisDeg;
  if (at?.phaseDeg !== undefined) p.phaseDeg = at.phaseDeg;
  s.planets.push(p);
  s.planets.sort((x, y) => x.semiMajorAU - y.semiMajorAU);
  s.edited.planets = true;
  return id;
}

/**
 * Removes a planet. The world's own planet cannot be removed: choose another one first. In another
 * star's system (`anyPlanet`) no planet is the world's, so any one may go but the last (its moons
 * and rings go with it).
 */
export function removePlanet(s: SystemInputs, id: string, anyPlanet = false): boolean {
  if ((!anyPlanet && id === s.hostId) || s.planets.length <= 1) return false;
  s.planets = s.planets.filter((p) => p.id !== id);
  s.edited.planets = true;
  return true;
}

/** Makes a planet the one whose surface this world builds. Only rocky and ocean planets can. */
export function setHost(s: SystemInputs, id: string): boolean {
  const p = s.planets.find((x) => x.id === id);
  if (!p || !SURFACE_TYPES.includes(p.type)) return false;
  s.hostId = id;
  s.edited.card = true;
  return true;
}

export function toggleStageLock(s: SystemInputs, stage: BuiltSystemStage): void {
  s.locks[stage] = !s.locks[stage];
}

// ---- Stage rows ------------------------------------------------------------------------------------------

export interface SystemStageRow {
  id: SystemStageId;
  number: number;
  title: string;
  built: boolean;
  status: StageStatus;
  locked: boolean;
}

/** The status of each stage of the solar-system level: generated, edited by hand or locked. */
export function systemStageRows(s: SystemInputs): SystemStageRow[] {
  return SYSTEM_STAGES.map((d) => {
    if (!d.built) return { ...d, status: "empty", locked: false };
    // The clock is worked out from everything else: nothing to edit or lock.
    if (d.id === "clock") return { ...d, status: "generated", locked: false };
    const id = d.id as BuiltSystemStage;
    const locked = s.locks[id];
    const made =
      id === "moons"
        ? s.made.moons || s.moons.length + s.rings.length > 0
        : id === "small"
          ? s.made.small || s.belts.length + s.comets.length > 0
          : true;
    const status: StageStatus = locked
      ? "locked"
      : s.edited[id]
        ? "edited"
        : made
          ? "generated"
          : "empty";
    return { ...d, status, locked };
  });
}

// ---- Moving into the habitable zone ---------------------------------------------------------------------

/** The distance in the middle of the habitable zone (3 significant digits). */
export function habitableMiddleAU(s: SystemInputs): number {
  const hz = deriveSources(s).habitableZoneAU;
  return Number(((hz.inner + hz.outer) / 2).toPrecision(3));
}

/**
 * Moves a planet to the middle of the habitable zone (one change). Returns the new distance.
 * Without myth mode the world's own planet stays inside the range its surface model allows.
 */
export function moveIntoHabitableZone(
  s: SystemInputs,
  id: string,
  mythMode: boolean,
): number | null {
  const p = s.planets.find((x) => x.id === id);
  if (!p) return null;
  const [lo, hi] = orbitRangeAU(s, p, mythMode);
  const a = Number(Math.min(hi, Math.max(lo, habitableMiddleAU(s))).toPrecision(3));
  patchPlanet(s, id, { semiMajorAU: a });
  return a;
}

// ---- Words about what a planet's surface gets -------------------------------------------------------------

/** "1.47 million km", or "384,400 km" below a million: numbers with separators, one unit style. */
export function kmWords(km: number): string {
  if (km >= 1e6) return `${(km / 1e6).toFixed(2)} million km`;
  return `${Math.round(km).toLocaleString("en-US")} km`;
}

const signed = (c: number) => `${c < 0 ? "\u2212" : ""}${Math.abs(Math.round(c))}`;

/** "\u221218 \u00b0C (255 K)". */
export function tempWords(k: number): string {
  return `${signed(k - 273.15)} \u00b0C (${Math.round(k)} K)`;
}

const f2 = (v: number) => (v >= 10 ? v.toFixed(0) : v.toFixed(2));

/** "1.00" for the amount of starlight relative to Earth's. */
export const starlightWords = (flux: number): string => `${f2(flux)} \u00d7 Earth's`;

/**
 * One plain sentence group about a planet: "Gets as much light as Earth (1.00\u00d7). A year of 365
 * days. Not tidally locked. In the habitable zone."
 */
export function readoutSentence(s: SystemInputs, p: PlanetBody): string {
  const f = derivePlanet(s, p);
  const light =
    Math.abs(f.fluxMean - 1) < 0.05
      ? `Gets as much light as Earth (${f2(f.fluxMean)}\u00d7).`
      : f.fluxMean > 1
        ? `Gets ${f2(f.fluxMean)} times the light Earth gets.`
        : `Gets ${f2(f.fluxMean)} of the light Earth gets.`;
  const year =
    f.periodDays >= 2000
      ? `A year of ${f2(f.periodYears)} Earth years.`
      : `A year of ${Math.round(f.periodDays).toLocaleString("en-US")} days.`;
  const lock =
    f.lock.state === "locked"
      ? f.lock.basis === "chosen"
        ? "Tidally locked."
        : "Probably tidally locked."
      : f.lock.state === "resonance"
        ? "Probably in a 3:2 spin-orbit resonance."
        : "Not tidally locked.";
  const zone =
    f.zone === "inside"
      ? "In the habitable zone."
      : f.zone === "too-hot"
        ? "Too hot for the habitable zone."
        : "Too cold for the habitable zone.";
  return `${light} ${year} ${lock} ${zone}`;
}
