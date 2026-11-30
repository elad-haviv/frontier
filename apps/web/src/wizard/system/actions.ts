/**
 * Small, pure changes to a system (they write into the draft they are given). The screen calls
 * them inside `session.edit(label, (d) => editSystem(d, (s) => ...))`. Each marks the stage it
 * belongs to as "edited by hand": the star's values are stage 1, a planet's place and size and
 * type are stage 3, and its tilt, day, spin and tidal locking are stage 4 (the planet card).
 */
import { makeRng } from "../core/util.ts";
import { derivePlanet, deriveSources } from "./derive.ts";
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

/** Removes a planet. The world's own planet cannot be removed: choose another one first. */
export function removePlanet(s: SystemInputs, id: string): boolean {
  if (id === s.hostId || s.planets.length <= 1) return false;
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
    const id = d.id as BuiltSystemStage;
    const locked = s.locks[id];
    const status: StageStatus = locked ? "locked" : s.edited[id] ? "edited" : "generated";
    return { ...d, status, locked };
  });
}

// ---- A sentence about what a planet's surface gets -----------------------------------------------------------

const f2 = (v: number) => (v >= 10 ? v.toFixed(0) : v >= 1 ? v.toFixed(2) : v.toFixed(2));

/** "Flux 0.92 of Earth's, year 1.3 Earth years, likely not tidally locked, inside the habitable zone." */
export function readoutSentence(s: SystemInputs, p: PlanetBody): string {
  const f = derivePlanet(s, p);
  const year =
    f.periodYears >= 0.2 ? `${f2(f.periodYears)} Earth years` : `${f2(f.periodDays)} Earth days`;
  const lock =
    f.lock.state === "locked"
      ? f.lock.basis === "chosen"
        ? "tidally locked"
        : "likely tidally locked"
      : f.lock.state === "resonance"
        ? "likely in a 3:2 spin-orbit resonance"
        : f.lock.basis === "chosen"
          ? "not tidally locked"
          : "likely not tidally locked";
  const zone =
    f.zone === "inside"
      ? "inside the habitable zone"
      : f.zone === "too-hot"
        ? "too hot for the habitable zone"
        : "too cold for the habitable zone";
  return `Flux ${f2(f.fluxMean)} of Earth's, year ${year}, ${lock}, ${zone}.`;
}
