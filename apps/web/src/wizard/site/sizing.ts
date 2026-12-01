/**
 * How big the site map is and what it is made of, from the people the place has at its largest:
 * the number of buildings, the width of the map, the pattern the town grows in, and whether it has
 * walls. Pure.
 */
import { type SiteClassId, SITE_CLASSES, siteClassOf } from "./kinds.ts";
import { roll, strSeed } from "./geom.ts";
import type { PlaceIntake } from "./intake.ts";
import type { SiteGround } from "./ground.ts";
import type { SiteInput, SitePattern } from "./schema.ts";

export interface Sizing {
  cls: (typeof SITE_CLASSES)[number];
  classId: SiteClassId;
  /** People the map is made for. */
  pop: number;
  /** How many buildings are drawn at the largest (a block stands in for several in a great city). */
  n: number;
  /** How much bigger than a house each footprint is drawn (1 up to about 2.3). */
  k: number;
  /** Ground a building takes, with its yard and its share of the street, in square metres. */
  areaPer: number;
  /** The radius of the built-up part at its largest, in metres. */
  rPeak: number;
  widthM: number;
}

const PEOPLE_PER_BUILDING = 6;
const MAX_BUILDINGS = 2600;

const nice = (v: number): number => {
  const step = v < 1000 ? 20 : v < 3000 ? 50 : 100;
  return Math.round(v / step) * step;
};

export function sizingOf(pop: number, widthOverride: number | null): Sizing {
  const cls = siteClassOf(pop);
  const homes = pop / PEOPLE_PER_BUILDING;
  const n = Math.max(8, Math.min(MAX_BUILDINGS, Math.round(homes * 1.12)));
  const k = Math.max(1, Math.sqrt(homes / MAX_BUILDINGS));
  const rural = cls.id === "hamlet" || cls.id === "village";
  const areaPer = (rural ? 450 : 175) * k * k;
  const rPeak = Math.sqrt((n * areaPer) / Math.PI);
  const widthM = widthOverride ?? nice(Math.max(420, Math.min(6000, rPeak * 4.4)));
  return {
    cls,
    classId: cls.id,
    pop,
    n,
    k,
    areaPer,
    rPeak: Math.min(rPeak, widthM * 0.43),
    widthM,
  };
}

/** What the people there build in: a pattern from their technology, their enemies and the land. */
export function patternFor(
  intake: PlaceIntake,
  ground: SiteGround,
  site: Pick<SiteInput, "pattern">,
  sz: Sizing,
  seed: number,
): SitePattern {
  if (site.pattern !== "auto") return site.pattern;
  if (sz.classId === "hamlet" || sz.classId === "village") return "organic";
  if (intake.threat >= 2 || (intake.capital && intake.tech >= 0.5 && intake.threat >= 1))
    return "fortified";
  // How flat the middle of the map is.
  let flat = 0;
  let total = 0;
  const n = ground.n;
  for (let j = Math.floor(n * 0.3); j < n * 0.7; j++)
    for (let i = Math.floor(n * 0.3); i < n * 0.7; i++) {
      total++;
      if (ground.water[j * n + i] === 0 && ground.slope[j * n + i]! < 0.07) flat++;
    }
  const flatShare = flat / Math.max(1, total);
  const planned = roll(seed ^ strSeed(intake.placeId), 5) < 0.45;
  // A planned town needs the tools (iron or better), flat land and a builder with a plan.
  if (intake.tech >= 0.4 && flatShare > 0.8 && planned) return "grid";
  return "organic";
}

export function wantsWall(
  intake: PlaceIntake,
  site: Pick<SiteInput, "walls" | "keyframes">,
  pattern: SitePattern,
  sz: Sizing,
): boolean {
  if (site.walls === "none") return false;
  if (site.walls === "yes") return true;
  if (site.keyframes.some((k) => k.kind === "wall")) return true;
  if (sz.classId === "hamlet") return false;
  if (pattern === "fortified") return true;
  if (sz.classId === "village") return false;
  return (
    intake.threat >= 1 ||
    (sz.classId !== "town" && intake.tech >= 0.4) ||
    (intake.capital && intake.tech >= 0.3)
  );
}
