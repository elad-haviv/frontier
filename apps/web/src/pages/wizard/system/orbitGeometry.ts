/**
 * The orbit view's maths, kept out of the component so it can be tested: Kepler's equation, where
 * a planet is at a time, an ellipse as an SVG path, and the two radial scales ("readable" and "to
 * scale"). The view is a square of `SIZE` units with the star at the middle; y points up on the
 * page, so it is flipped when drawn.
 */
import {
  type PlanetBody,
  type SystemInputs,
  type SystemSources,
  deriveSources,
} from "../../../wizard/system/index.ts";

/** Half the side of the view, in view units; the outermost thing fits inside `RADIUS`. */
export const SIZE = 100;
export const RADIUS = 90;

export type ScaleMode = "readable" | "scale";

export interface ViewScale {
  mode: ScaleMode;
  /** The distance (AU) that reaches the edge. */
  maxAU: number;
  /** The exponent: radius = RADIUS * (au / maxAU) ^ power. 1 is to scale, 0.5 is the square root. */
  power: number;
}

/** Solves Kepler's equation M = E - e sin E for the eccentric anomaly E. */
export function solveKepler(meanAnomaly: number, e: number): number {
  let m = meanAnomaly % (2 * Math.PI);
  if (m > Math.PI) m -= 2 * Math.PI;
  let E = e < 0.8 ? m : Math.PI * Math.sign(m || 1);
  for (let i = 0; i < 30; i++) {
    const d = (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-10) break;
  }
  return E;
}

/** Distance (AU) and direction (radians, counter-clockwise from the right) of a planet at `tYears`. */
export function planetAt(
  p: Pick<PlanetBody, "semiMajorAU" | "eccentricity" | "periapsisDeg" | "phaseDeg">,
  centralMassSolar: number,
  tYears: number,
): { r: number; theta: number } {
  const a = p.semiMajorAU;
  const e = p.eccentricity;
  const period = Math.sqrt((a * a * a) / centralMassSolar);
  const M = (p.phaseDeg * Math.PI) / 180 + (2 * Math.PI * tYears) / period;
  const E = solveKepler(M, e);
  const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  return { r: a * (1 - e * Math.cos(E)), theta: nu + (p.periapsisDeg * Math.PI) / 180 };
}

/** The farthest thing the view must show: the outermost aphelion, the habitable zone, the frost line. */
export function extentAU(
  system: SystemInputs,
  sources: SystemSources = deriveSources(system),
): number {
  const far = Math.max(...system.planets.map((p) => p.semiMajorAU * (1 + p.eccentricity)));
  const stars =
    system.companion && sources.mode === "primary" ? system.companion.separationAU * 1.1 : 0;
  // Belts are drawn too, so the outermost one fits (a world without belts is drawn as before).
  const belts = Math.max(0, ...system.belts.map((b) => b.outerAU * 1.06));
  return Math.max(
    far * 1.08,
    belts,
    sources.habitableZoneAU.outer * 1.15,
    sources.frostLineAU * 1.1,
    stars,
    0.01,
  );
}

/**
 * The scale for a mode. Readable uses the square root of the distance, so inner and outer planets
 * both show; when the habitable zone would then be a pinprick (a red dwarf) the curve flattens
 * further, toward a logarithm. To scale is linear and says so.
 */
export function viewScale(
  system: SystemInputs,
  mode: ScaleMode,
  sources: SystemSources = deriveSources(system),
): ViewScale {
  const maxAU = extentAU(system, sources);
  if (mode === "scale") return { mode, maxAU, power: 1 };
  const inner = sources.habitableZoneAU.inner;
  const atHalf = RADIUS * Math.sqrt(inner / maxAU);
  const power =
    atHalf >= 14 ? 0.5 : Math.max(0.16, Math.log(14 / RADIUS) / Math.log(inner / maxAU));
  return { mode, maxAU, power };
}

export const radiusOfAU = (au: number, v: ViewScale): number =>
  RADIUS * Math.pow(Math.max(au, 0) / v.maxAU, v.power);

export const auOfRadius = (r: number, v: ViewScale): number =>
  v.maxAU * Math.pow(Math.max(r, 0.0001) / RADIUS, 1 / v.power);

/** A point of the view (x right, y down, as SVG wants it) for a distance and a direction. */
export function pointAt(r: number, theta: number, v: ViewScale): [number, number] {
  const q = radiusOfAU(r, v);
  return [q * Math.cos(theta), -q * Math.sin(theta)];
}

/** The ellipse of an orbit as an SVG path, truly elliptical (the star is at one focus). */
export function orbitPath(
  p: Pick<PlanetBody, "semiMajorAU" | "eccentricity" | "periapsisDeg">,
  v: ViewScale,
  steps = 128,
): string {
  const a = p.semiMajorAU;
  const e = p.eccentricity;
  const w = (p.periapsisDeg * Math.PI) / 180;
  let d = "";
  for (let i = 0; i <= steps; i++) {
    const nu = (i / steps) * 2 * Math.PI;
    const r = (a * (1 - e * e)) / (1 + e * Math.cos(nu));
    const [x, y] = pointAt(r, nu + w, v);
    d += `${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  return `${d}Z`;
}

/** A ring between two distances, as an SVG path that is filled with the even-odd rule. */
export function ringPath(innerAU: number, outerAU: number, v: ViewScale): string {
  const ri = radiusOfAU(innerAU, v);
  const ro = radiusOfAU(outerAU, v);
  const circle = (r: number) => `M${-r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  return circle(ro) + circle(ri);
}

/** The direction (radians, counter-clockwise from the right) of a point of the view. */
export const angleOfPoint = (x: number, y: number): number => Math.atan2(-y, x);

/** Where the two stars of a close pair are, around their common centre, at `tYears`. */
export function binaryPositions(
  sources: SystemSources,
  companion: { separationAU: number; eccentricity: number; phaseDeg: number },
  tYears: number,
): { primary: { r: number; theta: number }; secondary: { r: number; theta: number } } {
  const m1 = sources.primary.massSolar;
  const m2 = sources.secondary?.massSolar ?? 0;
  const rel = planetAt(
    {
      semiMajorAU: companion.separationAU,
      eccentricity: companion.eccentricity,
      periapsisDeg: 0,
      phaseDeg: companion.phaseDeg,
    },
    m1 + m2,
    tYears,
  );
  const f2 = m1 / (m1 + m2);
  const f1 = m2 / (m1 + m2);
  return {
    primary: { r: rel.r * f1, theta: rel.theta + Math.PI },
    secondary: { r: rel.r * f2, theta: rel.theta },
  };
}
