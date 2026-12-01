/**
 * The galaxy: a density map worked out from the shape and the seed, the facts about home's place
 * in it (how rich in metals, how many stars are being born, whether it lies in the habitable
 * band), the named zones, and the dots the map draws. Pure and deterministic.
 *
 * It is a model with the right shape, not a simulation: the Milky Way's numbers are the anchor
 * (100,000 light-years across, a metal-rich centre fading outwards by about 0.06 dex per 3,300
 * light-years, the habitable band between about 0.4 and 0.65 of the radius, arms that wind at 14
 * to 28 degrees) and other galaxies scale from them.
 */
import { makeRng } from "../core/util.ts";
import type { Galaxy } from "./schema.ts";

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/** The Milky Way's number of stars, in billions, at its size. */
const MILKY_WAY_STARS_BN = 200;
const MILKY_WAY_DIAMETER_LY = 100000;

export const radiusOf = (g: Galaxy): number => g.diameterLy / 2;

/** The winding angle of the arms: tight arms wind at about 14 degrees, loose ones at 28 (the default about 20). */
export const pitchRad = (g: Galaxy): number => (28 - 14 * g.tightness) * DEG;

/** The bar of a barred spiral: its half-length as a share of the radius. */
const barHalf = (g: Galaxy): number => Math.max(0.12, g.coreSize * 1.1);
const BAR_ANGLE = 0.6;

/** Where arm `k` is, as an angle, at radius `rn` (a share of the radius). */
export function armAngle(g: Galaxy, k: number, rn: number): number {
  const start = g.shape === "barred" ? barHalf(g) : Math.max(0.08, g.coreSize * 0.7);
  const base = g.shape === "barred" ? BAR_ANGLE : 0;
  return base + (k * TAU) / g.arms + Math.log(Math.max(rn, start) / start) / Math.tan(pitchRad(g));
}

/** An angle brought into (-π, π]. */
export const wrapPi = (a: number): number => {
  let x = a % TAU;
  if (x > Math.PI) x -= TAU;
  if (x < -Math.PI) x += TAU;
  return x;
};

/** How close a point is to an arm, 0 (between arms) to 1 (on the spine of one). */
export function armness(g: Galaxy, xLy: number, yLy: number): number {
  if (g.shape !== "spiral" && g.shape !== "barred") return 0;
  const R = radiusOf(g);
  const r = Math.hypot(xLy, yLy);
  const rn = r / R;
  if (rn < 0.04) return 0;
  const th = Math.atan2(yLy, xLy);
  let best = Infinity;
  for (let k = 0; k < g.arms; k++) best = Math.min(best, Math.abs(wrapPi(th - armAngle(g, k, rn))));
  // The arm is thin near the centre and widens outwards: 0.04 R plus 0.04 R times the radius.
  const along = best * r;
  return Math.exp(-((along / ((0.04 + 0.04 * rn) * R)) ** 2));
}

/** A few seeded blobs: an irregular galaxy has no pattern but is not smooth. */
function blobsOf(g: Galaxy, seed: number): { x: number; y: number; s: number; w: number }[] {
  const R = radiusOf(g);
  const rng = makeRng(seed, "galaxy-blobs");
  return Array.from({ length: 9 }, () => {
    const a = rng.range(0, TAU);
    const d = Math.sqrt(rng.next()) * 0.75 * R;
    return {
      x: Math.cos(a) * d,
      y: Math.sin(a) * d,
      s: rng.range(0.1, 0.22) * R,
      w: rng.range(0.5, 1),
    };
  });
}

/**
 * Star density at a point, 1 at the centre of the core down to nearly 0 at the rim. `sharp` is the
 * density the map's dots follow (arms about eleven times as dense as the gaps); the facts about home
 * (how crowded its sky is) use the softer one, since a neighbourhood is far smaller than an arm.
 */
export function densityAt(g: Galaxy, xLy: number, yLy: number, seed = 1, sharp = false): number {
  const R = radiusOf(g);
  const r = Math.hypot(xLy, yLy);
  const rn = r / R;
  if (rn > 1.02) return 0;
  const core = Math.exp(-((rn / Math.max(0.05, g.coreSize * 0.7)) ** 2));
  switch (g.shape) {
    case "elliptical":
      return Math.min(1, Math.exp(-((rn / 0.38) ** 0.9)) * 1.1);
    case "irregular": {
      let d = 0.12 * Math.exp(-rn * 2.5);
      for (const b of blobsOf(g, seed))
        d += b.w * Math.exp(-(((xLy - b.x) ** 2 + (yLy - b.y) ** 2) / (b.s * b.s)));
      return Math.min(1, d);
    }
    default: {
      const disc = Math.exp(-rn / (sharp ? 0.45 : 0.3)) * (1 - Math.exp(-rn * 14));
      const arm = armness(g, xLy, yLy);
      let bar = 0;
      if (g.shape === "barred") {
        const along = xLy * Math.cos(BAR_ANGLE) + yLy * Math.sin(BAR_ANGLE);
        const across = -xLy * Math.sin(BAR_ANGLE) + yLy * Math.cos(BAR_ANGLE);
        bar =
          Math.exp(-((across / (0.05 * R)) ** 2)) * Math.exp(-((along / (barHalf(g) * R)) ** 4));
      }
      return Math.min(
        1,
        core * 0.9 + disc * (sharp ? 0.1 + 1.0 * arm : 0.28 + 0.85 * arm) + bar * 0.8,
      );
    }
  }
}

/** Where home is, in light-years from the centre. */
export function homePosition(g: Galaxy): { x: number; y: number } {
  const r = g.homeRadius * radiusOf(g);
  const a = g.homeAngleDeg * DEG;
  return { x: r * Math.cos(a), y: r * Math.sin(a) };
}

/** Iron content at a radius (a share of the radius), in dex against the Sun: rich in the centre, poorer outwards. */
export function metallicityAtRadius(g: Galaxy, rn: number): number {
  const shift = g.shape === "elliptical" ? 0.15 : g.shape === "irregular" ? -0.45 : 0;
  const m = 0.9 * (0.51 - rn) + shift;
  return Math.round(Math.max(-1.5, Math.min(0.5, m)) * 100) / 100;
}

/** How many stars are being born here, against the Sun's neighbourhood (1). */
export function starFormationAt(g: Galaxy, xLy: number, yLy: number, seed = 1): number {
  const R = radiusOf(g);
  const rn = Math.hypot(xLy, yLy) / R;
  let v: number;
  switch (g.shape) {
    case "elliptical":
      v = 0.03;
      break;
    case "irregular":
      v = 0.4 + 1.8 * densityAt(g, xLy, yLy, seed);
      break;
    default:
      v =
        (0.25 + 1.6 * armness(g, xLy, yLy)) *
        Math.exp(-(rn - 0.51) / 0.45) *
        (rn < g.coreSize * 0.6 ? 0.15 : 1);
  }
  return Math.round(Math.max(0, v) * 100) / 100;
}

export interface Zone {
  id: "core" | "disc" | "edge";
  name: string;
  /** Inner and outer radius, light-years. */
  from: number;
  to: number;
  about: string;
}

export interface GalaxyFacts {
  radiusLy: number;
  /** Billions of stars. */
  starsBillion: number;
  /** The band where life has enough metals and not too much radiation: radii in light-years. */
  habitable: { inner: number; outer: number };
  homeRadiusLy: number;
  homeInBand: boolean;
  /** Iron content at home, dex. */
  homeMetallicity: number;
  /** Star formation at home against the Sun's neighbourhood. */
  homeStarFormation: number;
  /** Local star density at home against the Sun's neighbourhood (1). */
  homeDensity: number;
  zones: Zone[];
  /** Plain sentence for home's place. */
  homeSentence: string;
  /** Plain sentence for the size. */
  sizeSentence: string;
}

const compact = (v: number): string =>
  v >= 1e6 ? `${(v / 1e6).toFixed(1)} million` : Math.round(v).toLocaleString("en-US");

/** Star density at home against the average at the Milky Way's radius (0.51 of the radius) in the same galaxy. */
function densityRelative(g: Galaxy, seed: number): number {
  const home = homePosition(g);
  const ref = 0.51 * radiusOf(g);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    sum += densityAt(g, ref * Math.cos(a), ref * Math.sin(a), seed);
  }
  const mean = Math.max(0.02, sum / 12);
  return (
    Math.round(Math.max(0.05, Math.min(8, densityAt(g, home.x, home.y, seed) / mean)) * 100) / 100
  );
}

export function galaxyFacts(g: Galaxy, seed = 1): GalaxyFacts {
  const R = radiusOf(g);
  const scale = (g.diameterLy / MILKY_WAY_DIAMETER_LY) ** 2;
  const starsBillion = Math.round(
    MILKY_WAY_STARS_BN *
      scale *
      (g.shape === "elliptical" ? 2.2 : g.shape === "irregular" ? 0.15 : 1),
  );
  const innerN = Math.max(0.3, g.coreSize * 1.6);
  const outerN = Math.min(0.95, innerN + 0.24);
  const habitable =
    g.shape === "irregular"
      ? { inner: 0.2 * R, outer: 0.7 * R }
      : { inner: Math.round(innerN * R), outer: Math.round(outerN * R) };
  const hr = g.homeRadius * R;
  const home = homePosition(g);
  const homeInBand = hr >= habitable.inner && hr <= habitable.outer;
  const homeMetallicity = metallicityAtRadius(g, g.homeRadius);
  const homeStarFormation = starFormationAt(g, home.x, home.y, seed);
  const homeDensity = densityRelative(g, seed);
  const where =
    g.homeRadius < g.coreSize * 0.8
      ? "in the crowded core"
      : g.homeRadius > 0.8
        ? "far out on the rim"
        : "in the disc";
  const sky =
    homeDensity > 2.5
      ? "The sky is crowded and bright."
      : homeDensity < 0.4
        ? "The sky is nearly empty."
        : "The sky has a fair number of stars.";
  const homeSentence = `Home is ${compact(hr)} light-years from the centre, ${where}. ${
    homeInBand
      ? "That is inside the galaxy's habitable band."
      : hr < habitable.inner
        ? "That is inside the habitable band: too much radiation and too many exploding stars for life."
        : "That is outside the habitable band: too few heavy elements to build rocky planets."
  } ${sky}`;
  const zones: Zone[] = [
    {
      id: "core",
      name: "The Core",
      from: 0,
      to: Math.round(g.coreSize * R),
      about: "Old, dense and bright, with a huge black hole at the middle.",
    },
    {
      id: "disc",
      name: "The Disc",
      from: Math.round(g.coreSize * R),
      to: Math.round(0.8 * R),
      about: "Where the arms are and where stars are being born.",
    },
    {
      id: "edge",
      name: "The Rim",
      from: Math.round(0.8 * R),
      to: Math.round(R),
      about: "Thin, old and poor in heavy elements.",
    },
  ];
  return {
    radiusLy: R,
    starsBillion,
    habitable,
    homeRadiusLy: hr,
    homeInBand,
    homeMetallicity,
    homeStarFormation,
    homeDensity,
    zones,
    homeSentence,
    sizeSentence: `${compact(g.diameterLy)} light-years across, about ${starsBillion.toLocaleString("en-US")} billion stars.`,
  };
}

export interface DotKit {
  /** Dots of old stars, young stars (in the arms), and the core's glow points, in light-years from the centre. */
  old: [number, number][];
  young: [number, number][];
}

/** The dots the map draws: found by rejection against the density map, the same for a seed every time. */
export function galaxyDots(g: Galaxy, seed: number, roll: number, n = 3000): DotKit {
  const R = radiusOf(g);
  const rng = makeRng(seed, "galaxy-dots", roll);
  const old: [number, number][] = [];
  const young: [number, number][] = [];
  let tries = 0;
  while (old.length + young.length < n && tries < n * 50) {
    tries++;
    const x = rng.range(-R, R);
    const y = rng.range(-R, R);
    if (x * x + y * y > R * R) continue;
    const d = densityAt(g, x, y, seed, true);
    if (rng.next() > d) continue;
    const arm = armness(g, x, y);
    const isYoung = g.shape === "irregular" ? rng.next() < 0.6 : arm > 0.35 && rng.next() < 0.75;
    (isYoung ? young : old).push([x, y]);
  }
  return { old, young };
}

/** Points along one arm, for drawing its spine. */
export function armSpine(g: Galaxy, k: number, steps = 60): [number, number][] {
  const R = radiusOf(g);
  const out: [number, number][] = [];
  const start = g.shape === "barred" ? barHalf(g) : Math.max(0.08, g.coreSize * 0.7);
  for (let i = 0; i <= steps; i++) {
    const rn = start + ((0.97 - start) * i) / steps;
    const a = armAngle(g, k, rn);
    out.push([rn * R * Math.cos(a), rn * R * Math.sin(a)]);
  }
  return out;
}

/** The ends of the bar, light-years from the centre, or null when there is none. */
export function barEnds(g: Galaxy): [[number, number], [number, number]] | null {
  if (g.shape !== "barred") return null;
  const h = barHalf(g) * radiusOf(g);
  return [
    [h * Math.cos(BAR_ANGLE), h * Math.sin(BAR_ANGLE)],
    [-h * Math.cos(BAR_ANGLE), -h * Math.sin(BAR_ANGLE)],
  ];
}
