/**
 * Small bodies (spec stage 6): belts of asteroids or icy bodies, and comets. Made from the seed
 * (belts where a giant planet stops material from gathering, an icy belt past the outermost
 * planet, a few long comet orbits), derived (periods, returns, the share of meteors every planet
 * gets) and edited like everything else. Pure.
 *
 * Simplifications: belts are bands between two distances (no inclination: the system is flat);
 * a comet's period is Kepler's third law around the star; its nucleus does not change; the
 * "meteor index" is a relative number (see `meteorIndex`), not a count of impacts.
 */
import { type Rng, makeRng } from "../core/util.ts";
import { deriveSources } from "./derive.ts";
import { newId } from "./moons.ts";
import { type Belt, type BeltMaterial, type Comet, type SystemInputs } from "./schema.ts";
import type { SystemSources } from "./derive.ts";

const logUniform = (rng: Rng, lo: number, hi: number) =>
  Math.exp(rng.range(Math.log(lo), Math.log(hi)));
const round = (v: number, digits = 3) => Number(v.toPrecision(digits));

export const BELT_COLORS: Record<BeltMaterial, string> = {
  rocky: "#9c8f7c",
  metallic: "#b9a37a",
  icy: "#a9c3d2",
};

// ---- Derived -----------------------------------------------------------------------------------------------------

export interface BeltFacts {
  /** Years to circle the star at the inner and the outer edge. */
  innerPeriodYears: number;
  outerPeriodYears: number;
  /** The planets whose orbits run through the belt. */
  crossedBy: string[];
  /** Whether it lies beyond the frost line (ice survives). */
  beyondFrost: boolean;
  warnings: string[];
}

export function deriveBelt(
  system: SystemInputs,
  belt: Belt,
  sources: SystemSources = deriveSources(system),
): BeltFacts {
  const m = sources.centralMassSolar;
  const per = (a: number) => Math.sqrt((a * a * a) / m);
  const crossedBy = system.planets
    .filter(
      (p) =>
        p.semiMajorAU * (1 - p.eccentricity) < belt.outerAU &&
        p.semiMajorAU * (1 + p.eccentricity) > belt.innerAU,
    )
    .map((p) => p.id);
  const beyondFrost = (belt.innerAU + belt.outerAU) / 2 > sources.frostLineAU;
  const warnings: string[] = [];
  if (belt.outerAU <= belt.innerAU)
    warnings.push("The outer edge must be farther out than the inner edge.");
  if (crossedBy.length > 0) {
    const names = crossedBy.map((id) => system.planets.find((p) => p.id === id)?.name || id);
    warnings.push(
      `${names.join(" and ")} orbit${names.length > 1 ? "" : "s"} inside this belt: a planet clears a gap along its path, so a belt there would be thin.`,
    );
  }
  if (belt.material === "icy" && !beyondFrost && belt.innerAU < sources.frostLineAU * 0.8) {
    warnings.push(
      "Ice does not last this close to the star: past the frost line it would be an icy belt.",
    );
  }
  return {
    innerPeriodYears: per(belt.innerAU),
    outerPeriodYears: per(belt.outerAU),
    crossedBy,
    beyondFrost,
    warnings,
  };
}

export interface CometFacts {
  periodYears: number;
  perihelionAU: number;
  aphelionAU: number;
  /** Years from time zero of the clock to its next closest point. */
  nextPerihelionYears: number;
  warnings: string[];
}

export function deriveComet(
  system: SystemInputs,
  c: Comet,
  sources: SystemSources = deriveSources(system),
): CometFacts {
  const periodYears = Math.sqrt(c.semiMajorAU ** 3 / sources.centralMassSolar);
  const perihelionAU = c.semiMajorAU * (1 - c.eccentricity);
  const since = c.sincePerihelionYears % periodYears;
  const warnings: string[] = [];
  if (perihelionAU < 2.5 * sources.primary.radiusSolar * 0.00465) {
    warnings.push("It grazes the star's surface: it would be swallowed at its closest.");
  }
  const reach = system.companion && sources.mode === "primary" ? sources.stableInsideAU : Infinity;
  if (c.semiMajorAU * (1 + c.eccentricity) > reach) {
    warnings.push("Its far end passes the second star: its orbit would not last.");
  }
  return {
    periodYears,
    perihelionAU,
    aphelionAU: c.semiMajorAU * (1 + c.eccentricity),
    nextPerihelionYears: periodYears - since,
    warnings,
  };
}

/** All the times (years from time zero) a comet is at its closest point within a span. */
export function cometReturns(
  system: SystemInputs,
  c: Comet,
  fromYears: number,
  toYears: number,
  sources: SystemSources = deriveSources(system),
): number[] {
  const f = deriveComet(system, c, sources);
  const out: number[] = [];
  for (
    let t = f.nextPerihelionYears - f.periodYears;
    t <= toYears && out.length < 50;
    t += f.periodYears
  ) {
    if (t >= fromYears) out.push(t);
  }
  return out;
}

/**
 * A relative number for how often meteors fall on a planet: belts nearby (the closer and the
 * thicker, the more), comets that cross its orbit, and a ring (a source of dust). 1 is about what
 * Earth gets from the Sun's own system; it feeds the surface's meteor events later.
 */
export function meteorIndex(system: SystemInputs, planetId: string): number {
  const p = system.planets.find((x) => x.id === planetId);
  if (!p) return 0;
  let v = 0.4;
  for (const b of system.belts) {
    const mid = Math.sqrt(b.innerAU * b.outerAU);
    const d = Math.abs(Math.log(p.semiMajorAU / mid));
    v += (b.density * 1.2) / (1 + 9 * d * d);
  }
  for (const c of system.comets) {
    const q = c.semiMajorAU * (1 - c.eccentricity);
    const aph = c.semiMajorAU * (1 + c.eccentricity);
    if (q < p.semiMajorAU * 1.2 && aph > p.semiMajorAU * 0.8) v += 0.12;
  }
  v += system.rings.some((r) => r.hostId === planetId) ? 0.2 : 0;
  return v;
}

export const meteorWords = (v: number): string =>
  v < 0.6 ? "few meteors" : v < 1.2 ? "a moderate number of meteors" : "many meteors";

// ---- Making them -------------------------------------------------------------------------------------------------------

/** Belts and comets for the system. Locked ones stay; the rest are made again. Mutates the draft. */
export function generateSmallInto(seed: number, system: SystemInputs): void {
  const s = deriveSources(system);
  const rng = makeRng(seed, "small", system.seedOffset);
  const belts: Belt[] = system.belts.filter((b) => b.locked);
  const comets: Comet[] = system.comets.filter((c) => c.locked);
  const sorted = [...system.planets].sort((a, b) => a.semiMajorAU - b.semiMajorAU);
  // A belt where a giant keeps material from gathering: the gap just inside its orbit.
  const gaps: { inner: number; outer: number; w: number }[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const g = sorted[i]!;
    const n = sorted[i - 1]!;
    if (g.type !== "gas-giant" && g.type !== "ice-giant") continue;
    const lo = n.semiMajorAU * (1 + n.eccentricity) * 1.15;
    const hi = g.semiMajorAU * (1 - g.eccentricity) * 0.72;
    if (hi > lo * 1.25) gaps.push({ inner: lo, outer: hi, w: hi / lo });
  }
  gaps.sort((a, b) => b.w - a.w);
  const r1 = rng.fork("belts");
  for (const gap of gaps.slice(0, 2)) {
    const w = gap.outer / gap.inner;
    const inner = round(gap.inner * (w > 2 ? r1.range(1, 1.3) : 1), 3);
    const outer = round(Math.min(gap.outer, inner * r1.range(1.3, 1.8)), 3);
    const beyond = Math.sqrt(inner * outer) > s.frostLineAU;
    const mat: BeltMaterial = beyond ? "icy" : r1.next() < 0.25 ? "metallic" : "rocky";
    if (belts.some((b) => b.innerAU < outer && b.outerAU > inner)) continue;
    belts.push({
      id: newId("b", [...system.belts, ...belts]),
      name: "",
      innerAU: inner,
      outerAU: outer,
      density: round(r1.range(0.25, 0.8), 2),
      material: mat,
      locked: false,
    });
  }
  // The outer belt, past the last planet.
  const far = Math.max(...system.planets.map((p) => p.semiMajorAU * (1 + p.eccentricity)));
  const outerCap = s.stableInsideAU * 0.9;
  const oi = round(far * r1.range(1.35, 1.9), 3);
  const oo = round(oi * r1.range(1.4, 2.1), 3);
  if (oo < outerCap && !belts.some((b) => b.innerAU < oo && b.outerAU > oi)) {
    belts.push({
      id: newId("b", [...system.belts, ...belts]),
      name: "",
      innerAU: oi,
      outerAU: oo,
      density: round(r1.range(0.1, 0.45), 2),
      material: "icy",
      locked: false,
    });
  }
  // Comets: long ellipses with a closest point inside the planets.
  const r2 = rng.fork("comets");
  const count = 3 + r2.int(4);
  for (let i = 0; i < count; i++) {
    // Two or three come back within a few centuries; the rest are long-period.
    const a =
      i < 3
        ? logUniform(r2, Math.max(6, far * 0.9), Math.max(40, far * 4))
        : logUniform(r2, Math.max(30, far * 3), Math.max(120, far * 12));
    const q = logUniform(r2, 0.25, 2.5) * Math.max(0.3, Math.sqrt(s.luminosity));
    const e = Math.min(0.99, Math.max(0.5, 1 - q / a));
    const period = Math.sqrt((a * a * a) / s.centralMassSolar);
    comets.push({
      id: newId("c", [...system.comets, ...comets]),
      name: "",
      semiMajorAU: round(a, 3),
      eccentricity: round(e, 3),
      periapsisDeg: Math.round(r2.range(0, 360)),
      sincePerihelionYears: round(r2.range(0, period), 4),
      radiusKm: round(logUniform(r2, 0.5, 30), 2),
      locked: false,
    });
  }
  system.belts = belts.sort((x, y) => x.innerAU - y.innerAU);
  system.comets = comets;
  system.made.small = true;
}

// ---- Editing --------------------------------------------------------------------------------------------------------------

export function addBelt(s: SystemInputs, at?: { innerAU?: number; outerAU?: number }): string {
  const sources = deriveSources(s);
  const far = Math.max(...s.planets.map((p) => p.semiMajorAU * (1 + p.eccentricity)));
  const inner = at?.innerAU ?? round(far * 1.5, 3);
  const outer = at?.outerAU ?? round(inner * 1.5, 3);
  const id = newId("b", s.belts);
  s.belts.push({
    id,
    name: "",
    innerAU: inner,
    outerAU: outer,
    density: 0.4,
    material: Math.sqrt(inner * outer) > sources.frostLineAU ? "icy" : "rocky",
    locked: false,
  });
  s.belts.sort((x, y) => x.innerAU - y.innerAU);
  s.edited.small = true;
  return id;
}

export function patchBelt(s: SystemInputs, id: string, patch: Partial<Belt>): void {
  const b = s.belts.find((x) => x.id === id);
  if (!b) return;
  Object.assign(b, patch);
  if (!("locked" in patch && Object.keys(patch).length === 1)) s.edited.small = true;
}

export function removeBelt(s: SystemInputs, id: string): void {
  s.belts = s.belts.filter((b) => b.id !== id);
  s.edited.small = true;
}

export function addComet(s: SystemInputs, seed: number): string {
  const sources = deriveSources(s);
  const id = newId("c", s.comets);
  const rng = makeRng(seed, "add-comet", s.seedOffset, id);
  const far = Math.max(...s.planets.map((p) => p.semiMajorAU * (1 + p.eccentricity)));
  const a = round(Math.max(20, far * 3), 3);
  const q = Math.max(0.3, Math.sqrt(sources.luminosity));
  s.comets.push({
    id,
    name: "",
    semiMajorAU: a,
    eccentricity: round(1 - q / a, 3),
    periapsisDeg: Math.round(rng.range(0, 360)),
    sincePerihelionYears: 0,
    radiusKm: 5,
    locked: false,
  });
  s.edited.small = true;
  return id;
}

export function patchComet(s: SystemInputs, id: string, patch: Partial<Comet>): void {
  const c = s.comets.find((x) => x.id === id);
  if (!c) return;
  Object.assign(c, patch);
  if (!("locked" in patch && Object.keys(patch).length === 1)) s.edited.small = true;
}

export function removeComet(s: SystemInputs, id: string): void {
  s.comets = s.comets.filter((c) => c.id !== id);
  s.edited.small = true;
}

export const beltLabel = (s: SystemInputs, b: Belt): string =>
  b.name ||
  `${b.material === "icy" ? "Icy belt" : b.material === "metallic" ? "Metal-rich belt" : "Asteroid belt"}${s.belts.filter((x) => x.material === b.material).length > 1 ? ` ${s.belts.filter((x) => x.material === b.material).indexOf(b) + 1}` : ""}`;
export const cometLabel = (s: SystemInputs, c: Comet): string =>
  c.name || `Comet ${s.comets.indexOf(c) + 1}`;
