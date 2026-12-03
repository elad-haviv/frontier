/**
 * The stars around home. They are not stored: each is found from the world seed and a cell of
 * space, so a neighbourhood of any size can be shown without keeping its stars, and a star keeps
 * its id when the neighbourhood grows. What is stored is only what the author did to them: stars
 * added, values changed, stars removed, and the systems made for them.
 */
import { makeRng, hashString } from "../core/util.ts";
import { type StarFacts, deriveStar, lifetimeGyr } from "../system/star.ts";
import { CROWDS, type NbEdit, type NbStar, type SpaceInputs } from "./schema.ts";
import { densityAt, galaxyFacts, homePosition } from "./galaxy.ts";

const CELL = 6;
export const HOME_STAR_ID = "home";

export interface NeighbourStar {
  id: string;
  name: string;
  /** Light-years from home, with z above the galaxy's plane. */
  x: number;
  y: number;
  z: number;
  distLy: number;
  massSolar: number;
  ageGyr: number;
  spectral: string;
  cls: StarFacts["spectralClass"];
  typeName: string;
  tempK: number;
  colour: string;
  luminosity: number;
  lifetimeGyr: number;
  lifeStage: StarFacts["lifeStage"];
  /** Could hold a world with life: a calm star with time enough, not near its end. */
  candidate: boolean;
  /** A system was made for it. */
  defined: boolean;
  home: boolean;
  /** Added by the author. */
  added: boolean;
  /** The author changed a value of a star the seed made. */
  edited: boolean;
  note: string;
  entry?: string;
}

export interface NeighbourContext {
  seed: number;
  /** The home star, from the system level. */
  home: StarFacts;
  /** No star is older than this (billions of years). */
  universeAgeGyr: number;
}

const SYLLABLES = [
  "al",
  "be",
  "co",
  "da",
  "el",
  "fa",
  "gi",
  "ha",
  "il",
  "ju",
  "ka",
  "lo",
  "mi",
  "na",
  "or",
  "pe",
  "qui",
  "ra",
  "sa",
  "to",
  "ul",
  "ve",
  "wa",
  "xe",
  "yo",
  "zu",
];
const ENDS = ["ia", "on", "us", "ar", "eth", "ix", "or", "un", "is", "ae"];

/** A name for a star that has none: two syllables and an ending, the same for an id every time. */
export function starNameOf(id: string): string {
  const h = hashString(`star-name:${id}`) >>> 0;
  const a = SYLLABLES[h % SYLLABLES.length]!;
  const b = SYLLABLES[Math.floor(h / 26) % SYLLABLES.length]!;
  const c = ENDS[Math.floor(h / 676) % ENDS.length]!;
  return (a + b + c).replace(/^./, (ch) => ch.toUpperCase());
}

/** A mass drawn from a rough initial mass function: mostly red dwarfs, a few giants. */
function drawMass(u: number, v: number): number {
  if (u < 0.74) return 0.09 + 0.5 * Math.pow(v, 1.3);
  if (u < 0.87) return 0.6 + 0.25 * v;
  if (u < 0.94) return 0.85 + 0.25 * v;
  if (u < 0.975) return 1.1 + 0.5 * v;
  if (u < 0.993) return 1.6 + 0.9 * v;
  if (u < 0.9985) return 2.5 + 5.5 * v;
  return 8 + 30 * v * v;
}

function poisson(mean: number, u: number): number {
  let k = 0;
  let p = Math.exp(-mean);
  let c = p;
  while (u > c && k < 60) {
    k++;
    p *= mean / k;
    c += p;
  }
  return k;
}

function make(
  s: Pick<NbStar, "id" | "name" | "massSolar" | "ageGyr" | "x" | "y" | "z" | "color" | "note">,
  flags: Pick<NeighbourStar, "defined" | "home" | "added" | "edited">,
  entry: string | undefined,
): NeighbourStar {
  const f = deriveStar({ massSolar: s.massSolar, ageGyr: s.ageGyr, color: s.color });
  const dist = Math.hypot(s.x, s.y, s.z);
  const candidate =
    f.massSolar >= 0.45 && f.massSolar <= 1.5 && f.ageGyr >= 1.5 && f.lifeFraction <= 0.8;
  return {
    id: s.id,
    name: s.name || starNameOf(s.id),
    x: s.x,
    y: s.y,
    z: s.z,
    distLy: dist,
    massSolar: f.massSolar,
    ageGyr: f.ageGyr,
    spectral: f.spectralType,
    cls: f.spectralClass,
    typeName: f.typeName,
    tempK: f.temperatureK,
    colour: f.colour,
    luminosity: f.luminositySolar,
    lifetimeGyr: f.lifetimeGyr,
    lifeStage: f.lifeStage,
    candidate,
    ...flags,
    note: s.note,
    ...(entry ? { entry } : {}),
  };
}

/** The star count the seed's cells give for the whole neighbourhood, before the author's changes. */
function generated(space: SpaceInputs, ctx: NeighbourContext): NbStar[] {
  const st = space.stars;
  const density = CROWDS.find((c) => c.id === st.crowd)!.perLy3;
  const facts = galaxyFacts(space.galaxy, ctx.seed);
  const mean = density * Math.max(0.3, Math.min(2, facts.homeDensity)) * CELL ** 3;
  const R = st.radiusLy;
  const n = Math.ceil(R / CELL);
  const out: NbStar[] = [];
  for (let ix = -n; ix < n; ix++)
    for (let iy = -n; iy < n; iy++)
      for (let iz = -n; iz < n; iz++) {
        // Skip cells that cannot reach the sphere.
        const cx = (ix + 0.5) * CELL;
        const cy = (iy + 0.5) * CELL;
        const cz = (iz + 0.5) * CELL;
        if (Math.hypot(cx, cy, cz) > R + CELL * 0.87) continue;
        const rng = makeRng(ctx.seed, "nbhd", space.stars.roll, ix, iy, iz);
        const count = poisson(mean, rng.next());
        for (let k = 0; k < count; k++) {
          const x = (ix + rng.next()) * CELL;
          const y = (iy + rng.next()) * CELL;
          // The disc is thin: stars crowd towards its plane.
          const z = (iz + rng.next()) * CELL * 0.55;
          const mass = drawMass(rng.next(), rng.next());
          const life = lifetimeGyr(mass);
          const age = Math.min(
            rng.range(0.2, Math.max(0.5, ctx.universeAgeGyr - 1.5)),
            life * rng.range(0.05, 0.95),
          );
          const d = Math.hypot(x, y, z);
          if (d > R || d < 0.6) continue;
          out.push({
            id: `s${space.stars.roll}.${ix}.${iy}.${iz}.${k}`,
            name: "",
            massSolar: Math.round(mass * 1000) / 1000,
            ageGyr: Math.round(age * 100) / 100,
            x: Math.round(x * 100) / 100,
            y: Math.round(y * 100) / 100,
            z: Math.round(z * 100) / 100,
            color: null,
            note: "",
          });
        }
      }
  return out;
}

/** A star with the author's changes put over it; a change that holds no value leaves the star's own. */
function mergeEdit(s: NbStar, e: NbEdit): NbStar {
  const out = { ...s };
  for (const [k, v] of Object.entries(e))
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  return out;
}

/** A star with a system takes its mass and age from the system's star: the one source for both. */
function fromSystem(space: SpaceInputs, s: NbStar): NbStar {
  const sys = space.systems[s.id];
  return sys ? { ...s, massSolar: sys.star.massSolar, ageGyr: sys.star.ageGyr } : s;
}

/**
 * Home and the stars around it, nearest first: those the seed made within the radius, minus those
 * the author removed, with their changes, plus those they added.
 */
export function neighbourhoodOf(space: SpaceInputs, ctx: NeighbourContext): NeighbourStar[] {
  const removed = new Set(space.stars.removed);
  const defined = (id: string) => id in space.systems;
  const out: NeighbourStar[] = [
    make(
      {
        id: HOME_STAR_ID,
        name: "",
        massSolar: ctx.home.massSolar,
        ageGyr: ctx.home.ageGyr,
        x: 0,
        y: 0,
        z: 0,
        color: ctx.home.colour,
        note: "",
      },
      { defined: true, home: true, added: false, edited: false },
      undefined,
    ),
  ];
  for (const s of generated(space, ctx)) {
    if (removed.has(s.id)) continue;
    const e = space.stars.edits[s.id];
    const merged = fromSystem(space, e ? mergeEdit(s, e) : s);
    out.push(
      make(merged, { defined: defined(s.id), home: false, added: false, edited: !!e }, e?.entry),
    );
  }
  for (const s of space.stars.added)
    out.push(
      make(
        fromSystem(space, s),
        { defined: defined(s.id), home: false, added: true, edited: false },
        s.entry,
      ),
    );
  const first = out.shift()!;
  out.sort((a, b) => a.distLy - b.distLy || a.id.localeCompare(b.id));
  return [first, ...out];
}

/** Where home lies in the galaxy's own frame; a star's place there is home's plus its offset. */
export function galacticPosition(
  space: SpaceInputs,
  s: Pick<NeighbourStar, "x" | "y">,
): { x: number; y: number } {
  const h = homePosition(space.galaxy);
  return { x: h.x + s.x, y: h.y + s.y };
}

/** The galaxy's density where a neighbourhood star is: used to tell how crowded a region is. */
export const densityNear = (
  space: SpaceInputs,
  seed: number,
  s: Pick<NeighbourStar, "x" | "y">,
): number => {
  const p = galacticPosition(space, s);
  return densityAt(space.galaxy, p.x, p.y, seed);
};
