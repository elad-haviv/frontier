/**
 * The sky behind a world's sky view, from the space level: the stars of the neighbourhood where
 * they really are (their apparent brightness from their size and distance), a field of distant
 * stars that crowds towards the galaxy's plane and its centre as much as home's place says, the
 * band of the galaxy itself, and the constellations each people drew between them.
 *
 * A world whose space level has not made its sky keeps the old field of random stars
 * (`starField` in the clock), so nothing changes until the author runs the stage.
 */
import { type Vec3, makeRng, normalise } from "../core/util.ts";
import {
  type NeighbourStar,
  type NeighbourContext,
  HOME_STAR_ID,
  neighbourhoodOf,
} from "./neighbourhood.ts";
import { galaxyFacts, homePosition, wrapPi } from "./galaxy.ts";
import { HOME_CULTURE, type SpaceInputs } from "./schema.ts";
import { NO_PEOPLES, type PeoplesView, matchPeoples } from "./peoples.ts";

export interface SkyStar {
  id: string;
  /** Direction from home, in the clock's frame. */
  dir: Vec3;
  /** Apparent magnitude: smaller is brighter. */
  mag: number;
  color: string;
  /** Position in the galaxy's own coordinates, radians (longitude from the galaxy's centre, latitude from its plane): the chart's frame. */
  l: number;
  b: number;
  /** A name, for the stars of the neighbourhood. */
  name: string;
}

export interface SkyConstellation {
  id: string;
  cultureId: string;
  name: string;
  myth: string;
  lines: [Vec3, Vec3][];
  /** The middle of the figure, for its label. */
  centre: Vec3;
}

export interface SkyField {
  stars: SkyStar[];
  /** The band of the galaxy: the plane's normal, its half-width in radians and how bright it is, 0 to 1; `centreL` is the longitude of the galaxy's centre (the chart is centred on it). */
  band: { normal: Vec3; halfWidth: number; strength: number; centre: Vec3; centreL: number } | null;
  constellations: SkyConstellation[];
}

const COLOURS = ["#cfe0ff", "#ffffff", "#fff2d6", "#ffd9a8", "#ffbf9a"];
const MAX_BACKGROUND = 1100;

/** Three axes: two in the galaxy's plane and one across it, set at random for a world (the sky has no up). */
function frameOf(seed: number): { gx: Vec3; gy: Vec3; gz: Vec3 } {
  const rng = makeRng(seed, "sky-frame");
  const gz = rng.onSphere();
  const t = rng.onSphere();
  const gx = normalise([
    t[0] - gz[0] * (t[0] * gz[0] + t[1] * gz[1] + t[2] * gz[2]),
    t[1] - gz[1] * (t[0] * gz[0] + t[1] * gz[1] + t[2] * gz[2]),
    t[2] - gz[2] * (t[0] * gz[0] + t[1] * gz[1] + t[2] * gz[2]),
  ]);
  const gy: Vec3 = [
    gz[1] * gx[2] - gz[2] * gx[1],
    gz[2] * gx[0] - gz[0] * gx[2],
    gz[0] * gx[1] - gz[1] * gx[0],
  ];
  return { gx, gy, gz };
}

/** Apparent magnitude of a star from its luminosity (in Suns) and distance (light-years). */
export function apparentMagnitude(luminosity: number, distLy: number): number {
  const pc = Math.max(0.05, distLy / 3.2616);
  return 4.83 - 2.5 * Math.log10(Math.max(1e-6, luminosity)) + 5 * Math.log10(pc) - 5;
}

const toDir = (f: ReturnType<typeof frameOf>, x: number, y: number, z: number): Vec3 =>
  normalise([
    f.gx[0] * x + f.gy[0] * y + f.gz[0] * z,
    f.gx[1] * x + f.gy[1] * y + f.gz[1] * z,
    f.gx[2] * x + f.gy[2] * y + f.gz[2] * z,
  ]);

export interface SkyOptions {
  /** Only this people's constellations are drawn. */
  cultureId?: string;
}

/** The distant stars and the band, from the galaxy and home's place in it. */
export function skyFieldOf(
  space: SpaceInputs,
  ctx: NeighbourContext,
  stars: readonly NeighbourStar[] = neighbourhoodOf(space, ctx),
): SkyField {
  const seed = ctx.seed;
  const f = frameOf(seed);
  const facts = galaxyFacts(space.galaxy, seed);
  const home = homePosition(space.galaxy);
  const centreL = Math.atan2(-home.y, -home.x);
  const dens = facts.homeDensity;
  const elliptical = space.galaxy.shape === "elliptical";
  const count = Math.round(Math.max(250, Math.min(MAX_BACKGROUND, 300 + 360 * dens)));
  const pBand = elliptical ? 0.05 : Math.min(0.65, 0.18 + 0.35 * Math.sqrt(Math.min(dens, 4)));
  const rng = makeRng(seed, "sky-background");
  const out: SkyStar[] = [];
  for (let i = 0; i < MAX_BACKGROUND; i++) {
    // Always draw the same numbers for star i, so a star keeps its id and place as the count changes.
    const inBand = rng.next() < pBand;
    const bandB = (rng.next() + rng.next() + rng.next() - 1.5) * 0.28;
    const l0 = rng.next() * Math.PI * 2;
    const toCentre = rng.next() < 0.3;
    const lc = centreL + (rng.next() + rng.next() - 1) * 1.1;
    const isoB = Math.asin(rng.next() * 2 - 1);
    const mag = 1 + 4.8 * Math.pow(rng.next(), 0.55);
    const colour = COLOURS[rng.int(COLOURS.length)]!;
    if (i >= count) continue;
    const b = inBand ? bandB : isoB;
    // The chart reads longitude as -π…π; `dir` does not care, so wrapping changes no star's place in the sky.
    const l = wrapPi(inBand && toCentre ? lc : l0);
    out.push({
      id: `b${i}`,
      dir: toDir(f, Math.cos(b) * Math.cos(l), Math.cos(b) * Math.sin(l), Math.sin(b)),
      mag,
      color: colour,
      l,
      b,
      name: "",
    });
  }
  for (const s of stars) {
    if (s.id === HOME_STAR_ID) continue;
    const d = Math.hypot(s.x, s.y, s.z);
    if (d < 0.01) continue;
    out.push({
      id: s.id,
      dir: toDir(f, s.x / d, s.y / d, s.z / d),
      mag: apparentMagnitude(s.luminosity, s.distLy),
      color: s.colour,
      l: Math.atan2(s.y, s.x),
      b: Math.asin(Math.max(-1, Math.min(1, s.z / d))),
      name: s.name,
    });
  }
  const byId = new Map(out.map((s) => [s.id, s]));
  const constellations: SkyConstellation[] = [];
  for (const c of space.sky.constellations) {
    const lines: [Vec3, Vec3][] = [];
    for (const [a, b] of c.lines) {
      const sa = byId.get(a);
      const sb = byId.get(b);
      if (sa && sb) lines.push([sa.dir, sb.dir]);
    }
    const used = c.stars.map((id) => byId.get(id)).filter((s): s is SkyStar => !!s);
    if (lines.length === 0 && used.length === 0) continue;
    const sum = used.reduce<Vec3>(
      (p, s) => [p[0] + s.dir[0], p[1] + s.dir[1], p[2] + s.dir[2]],
      [0, 0, 0],
    );
    constellations.push({
      id: c.id,
      cultureId: c.cultureId,
      name: c.name,
      myth: c.myth,
      lines,
      centre: used.length ? normalise(sum) : [0, 1, 0],
    });
  }
  const strength = elliptical ? 0.08 : Math.max(0.05, Math.min(1, dens / 2.2));
  return {
    stars: out,
    band: {
      normal: f.gz,
      halfWidth: 0.2 + 0.1 * Math.min(1, dens / 3),
      strength,
      centre: toDir(f, Math.cos(centreL), Math.sin(centreL), 0),
      centreL,
    },
    constellations,
  };
}

/**
 * The peoples that have a set, the shared one first. A set that stands for a people of the History
 * goes by that people's name now when the History is known, else by the name copied when it was made.
 */
export function skyCultures(
  space: SpaceInputs,
  view: PeoplesView = NO_PEOPLES,
): { id: string; name: string }[] {
  const real = space.sky.cultures.filter((c) => c.id !== HOME_CULTURE.id);
  const match = matchPeoples(real, view.status === "known" ? view.peoples : []);
  return [
    { id: HOME_CULTURE.id, name: HOME_CULTURE.name },
    ...real.map((c) => ({ id: c.id, name: match.get(c.id)?.name || c.name || HOME_CULTURE.name })),
  ];
}

/** Only the peoples that have drawn constellations: what the sky seen from the world offers. */
export function skyCulturesWithFigures(
  space: SpaceInputs,
  view: PeoplesView = NO_PEOPLES,
): { id: string; name: string }[] {
  return skyCultures(space, view).filter((c) =>
    space.sky.constellations.some((k) => k.cultureId === c.id),
  );
}

/** The brightest stars first: those a person can pick for a constellation. */
export const brightest = (field: SkyField, n: number): SkyStar[] =>
  [...field.stars].sort((a, b) => a.mag - b.mag || a.id.localeCompare(b.id)).slice(0, n);
