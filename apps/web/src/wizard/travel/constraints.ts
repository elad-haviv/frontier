/**
 * The story-constraint layer, pure: facts the author says the world must satisfy, checked against
 * the world as it is. A statement holds or fails, and when it fails the check says why and offers
 * what could be changed to satisfy it: things the statement itself can bend (another way of
 * travelling, another season, another place, another number), which "Apply" does and writes down,
 * and changes to the world (a road), which are only proposals: nothing is built.
 */
import { BIOMES, BIOME_KINDS, type BiomeKind } from "@frontier/schema";
import { angleBetween } from "../core/util.ts";
import type { Vec3 } from "../core/util.ts";
import {
  type Route,
  type TravelPlace,
  type TravelWorld,
  MODE_INFO,
  COARSE_CELL_KM,
  cellKmOf,
  compassWord,
  daysText,
  planRoute,
  roundDays,
  seasonReport,
} from "./model.ts";
import {
  type Comparison,
  type Constraint,
  type NearConstraint,
  type PlaceRef,
  type TravelConstraint,
  type TravelMode,
  SEASONS,
  TRAVEL_MODES,
} from "./schema.ts";

export const COMPARISON_WORDS: Record<Comparison, string> = {
  atMost: "at most",
  about: "about",
  atLeast: "at least",
};

/** A kind of ground as it reads in a sentence ("jungle", not "Rainforest / jungle"). */
const BIOME_PROSE: Record<string, string> = {
  ocean: "sea",
  coast: "coast",
  ice: "ice",
  tundra: "tundra",
  taiga: "taiga",
  forest: "forest",
  jungle: "jungle",
  grassland: "grassland",
  savanna: "savanna",
  scrub: "scrubland",
  "desert-sand": "sand desert",
  "desert-rock": "rock desert",
  wetland: "marsh",
  alpine: "mountains",
  wasteland: "wasteland",
};

/** The name of a kind of ground for a sentence. */
export const biomeProse = (kind: string): string =>
  BIOME_PROSE[kind] ?? BIOMES[kind as BiomeKind]?.name.toLowerCase() ?? kind;

export type Status = "holds" | "fails" | "unknown";

/** One thing that could be changed. `patch` fixes the statement itself; without it, it is a proposal for the world. */
export interface Fix {
  id: string;
  text: string;
  patch?: Partial<Constraint>;
  /** What "bent" will say once the fix is applied. */
  bent?: string;
}

export interface Verdict {
  id: string;
  status: Status;
  /** One line: "31 days by ship in winter". */
  summary: string;
  /** Why it fails (or what the check could not do), one line each. */
  why: string[];
  fixes: Fix[];
  /** The route behind a travel statement, to show on the map. */
  route?: Route;
  /** The number measured: days for a travel statement, km for a near statement. */
  actual?: number;
}

/** A place as it is written in a statement. */
export const refOf = (p: TravelPlace): PlaceRef => ({
  id: p.id,
  label: p.name,
  position: p.position,
});

/** The place a reference points at now: a feature is found by its id, a point stays where it is. */
export function resolve(
  ref: PlaceRef,
  w: TravelWorld,
): { position: Vec3; name: string; id?: string } | null {
  if (ref.id === undefined) return { position: ref.position, name: ref.label };
  const p = w.places.find((x) => x.id === ref.id);
  return p ? { position: p.position, name: p.name, id: p.id } : null;
}

/**
 * Whether a measured number satisfies the statement. Pass the days as they are shown
 * (`Route.shownDays`), so what the card says, what is checked and what a fix offers are one number.
 */
export function satisfies(cmp: Comparison, actual: number, target: number): boolean {
  const a = roundDays(actual);
  if (cmp === "atMost") return a <= target;
  if (cmp === "atLeast") return a >= target;
  return Math.abs(a - target) <= Math.max(0.5, 0.15 * target);
}

/** How far off the number is, as a sentence part: "10 days too long". */
function gapText(
  cmp: Comparison,
  actual: number,
  target: number,
  mode: TravelMode,
  approx: boolean,
): string {
  const t = (d: number) => daysText(d, { mode, approx });
  if (cmp === "atMost") return `${t(actual - target)} too long`;
  if (cmp === "atLeast") return `${t(target - actual)} too short`;
  return actual > target ? `${t(actual - target)} too long` : `${t(target - actual)} too short`;
}

/** How many statements name a place (so deleting it would leave them unchecked). */
export function statementsUsing(list: readonly Constraint[], placeId: string): number {
  return list.filter((c) =>
    c.kind === "travel" ? c.from.id === placeId || c.to.id === placeId : c.place.id === placeId,
  ).length;
}

/** The place of the map nearest to where a place that is gone used to be, as a fix. */
function nearestFix(
  w: TravelWorld,
  ref: PlaceRef,
  which: "from" | "to" | "place",
  skip: readonly string[],
): Fix[] {
  let best: { p: TravelPlace; km: number } | null = null;
  for (const p of w.places) {
    if (skip.includes(p.id)) continue;
    const km = angleBetween(p.position, ref.position) * w.radiusKm;
    if (!best || km < best.km) best = { p, km };
  }
  if (!best) return [];
  const km = best.km < 10 ? Math.max(1, Math.round(best.km)) : Math.round(best.km / 5) * 5;
  return [
    {
      id: `nearest:${best.p.id}`,
      text: `Use the nearest place instead: ${best.p.name} (${km.toLocaleString("en")} km from where ${ref.label} was).`,
      patch: { [which]: refOf(best.p) } as Partial<Constraint>,
      bent: `Used ${best.p.name} instead of ${ref.label}.`,
    },
  ];
}

/** The statement in words. */
export function statementText(c: Constraint): string {
  if (c.kind === "travel") {
    return `${c.from.label} to ${c.to.label}: ${COMPARISON_WORDS[c.cmp]} ${daysText(c.days, { mode: c.mode })} ${MODE_INFO[c.mode].short} in ${c.season}`;
  }
  return `${c.place.label} is within ${c.km.toLocaleString("en")} km of ${biomeProse(c.biome)}`;
}

// ---- Travel ----------------------------------------------------------------------------------------------------------------

function whyTravel(c: TravelConstraint, r: Route, seasonNote: string): string[] {
  const out: string[] = [];
  const t = (d: number) => daysText(d, { mode: c.mode, approx: r.approx });
  out.push(
    `The way is ${Math.round(r.km).toLocaleString("en")} km (${Math.round(r.straightKm).toLocaleString("en")} km in a straight line) and takes ${t(r.shownDays)}; ${COMPARISON_WORDS[c.cmp]} ${daysText(c.days, { mode: c.mode })} was asked, so it is ${gapText(c.cmp, r.shownDays, c.days, c.mode, r.approx)}.`,
  );
  const top = r.breakdown[0];
  if (top && r.breakdown.length > 1 && top.days >= 0.3 * r.days) {
    out.push(
      `Most of the time goes on one kind of ground: ${top.label.toLowerCase()}, ${Math.round(top.km).toLocaleString("en")} km and ${t(roundDays(top.days, r.approx))}.`,
    );
  }
  if (Math.abs(r.seasonDays) >= 0.08 * r.days && Math.abs(r.seasonDays) >= 0.5)
    out.push(seasonNote);
  if (c.mode === "foot" || c.mode === "horse") {
    const share = r.km > 0 ? r.roadKm / r.km : 0;
    out.push(
      share < 0.05
        ? "There is hardly any road on the way."
        : `${Math.round(share * 100)}% of the way is on a road.`,
    );
  }
  return out;
}

/** "310 km south-west of Cazoa": where a place is, to say which one a fix means. */
function whereText(w: TravelWorld, p: TravelPlace, of: { position: Vec3; name: string }): string {
  const km = angleBetween(p.position, of.position) * w.radiusKm;
  const kmText = km < 10 ? `${Math.max(1, Math.round(km))}` : `${Math.round(km / 10) * 10}`;
  return `${Number(kmText).toLocaleString("en")} km ${compassWord(of.position, p.position)} of ${of.name}`;
}

function travelFixes(c: TravelConstraint, w: TravelWorld, r: Route | null): Fix[] {
  const a = resolve(c.from, w);
  const b = resolve(c.to, w);
  if (!a || !b) return [];
  const plan = (patch: Partial<TravelConstraint>, end?: { position: Vec3; id?: string }) => {
    const m = patch.mode ?? c.mode;
    const s = patch.season ?? c.season;
    return planRoute(w, {
      from: a.position,
      to: end?.position ?? b.position,
      mode: m,
      season: s,
      ends: [a.id ?? "", end?.id ?? b.id ?? ""],
    });
  };
  const holds = (x: Route) => satisfies(c.cmp, x.shownDays, c.days);
  const show = (x: Route) => daysText(x.shownDays, { mode: x.mode, approx: x.approx });
  // Fixes in the order an author would try them: the number, the season, the other end, the way of
  // travelling (magic last), and a road as a proposal for the world.
  const byNumber: Fix[] = [];
  const bySeason: Fix[] = [];
  const byPlace: Fix[] = [];
  const byMode: Fix[] = [];
  const byMagic: Fix[] = [];
  const byRoad: Fix[] = [];
  if (r) {
    // The number the card shows, so that an applied fix always holds.
    const target = Math.max(0.5, r.shownDays);
    byNumber.push({
      id: "days",
      text: `Change the number to ${daysText(target, { mode: c.mode, approx: r.approx })}, which is what the world gives.`,
      patch: { days: target },
      bent: `Changed the time from ${daysText(c.days, { mode: c.mode })} to ${daysText(target, { mode: c.mode, approx: r.approx })}.`,
    });
  }
  if (c.mode !== "magic") {
    for (const season of SEASONS) {
      if (season === c.season) continue;
      const x = plan({ season });
      if (x.ok && holds(x)) {
        bySeason.push({
          id: `season:${season}`,
          text: `Go in ${season} instead: ${show(x)}.`,
          patch: { season },
          bent: `Went in ${season} instead of ${c.season}.`,
        });
      }
    }
  }
  // Another place at the far end, near the first. Not one that is far from what was asked for.
  const near = [...w.places]
    .filter((p) => p.id !== a.id && p.id !== b.id)
    .map((p) => ({ p, d: angleBetween(p.position, b.position) }))
    .sort((x, y) => x.d - y.d)
    .slice(0, 8);
  for (const { p } of near) {
    if (byPlace.length >= 2) break;
    const x = plan({}, p);
    if (!x.ok || !holds(x)) continue;
    if (c.cmp === "atLeast" && x.shownDays > 1.5 * c.days) continue;
    if (c.cmp === "atMost" && x.shownDays < 0.5 * c.days) continue;
    byPlace.push({
      id: `place:${p.id}`,
      text: `Use ${p.name} (${whereText(w, p, b)}) instead: ${show(x)}.`,
      patch: { to: refOf(p) },
      bent: `Used ${p.name} instead of ${b.name}.`,
    });
  }
  for (const mode of TRAVEL_MODES) {
    if (mode === c.mode) continue;
    const x = plan({ mode });
    if (x.ok && holds(x)) {
      (mode === "magic" ? byMagic : byMode).push({
        id: `mode:${mode}`,
        text: `Travel ${MODE_INFO[mode].short} instead: ${show(x)}.`,
        patch: { mode },
        bent: `Went ${MODE_INFO[mode].short} instead of ${MODE_INFO[c.mode].short}.`,
      });
    }
  }
  // A road: only for a statement that is too slow, and only a proposal.
  if (
    r &&
    r.cells.length > 1 &&
    (c.mode === "foot" || c.mode === "horse") &&
    c.cmp !== "atLeast" &&
    r.days > c.days
  ) {
    const road = new Uint8Array(w.grid.count);
    if (w.road) road.set(w.road);
    let added = 0;
    for (const cell of r.cells) {
      if (road[cell]! < 3) {
        road[cell] = 3;
        added++;
      }
    }
    if (added > 0) {
      const built = { ...w, road };
      const x = planRoute(built, {
        from: a.position,
        to: b.position,
        mode: c.mode,
        season: c.season,
        ends: [a.id ?? "", b.id ?? ""],
      });
      if (x.ok && holds(x)) {
        const km = Math.round((r.km * added) / r.cells.length);
        byRoad.push({
          id: "road",
          text: `Proposal for the world: a main road along this way (about ${km.toLocaleString("en")} km of new road) would make it ${show(x)}. Nothing is built.`,
        });
      }
    }
  }
  // Magic is offered only as the last of the fixes, unless the statement is already about magic.
  return [...byNumber, ...bySeason, ...byPlace, ...byMode, ...byRoad, ...byMagic];
}

function evalTravel(c: TravelConstraint, w: TravelWorld, withFixes: boolean): Verdict {
  const a = resolve(c.from, w);
  const b = resolve(c.to, w);
  if (!a || !b) {
    const gone = !a ? c.from.label : c.to.label;
    return {
      id: c.id,
      status: "unknown",
      summary: "Cannot be checked",
      why: [
        `${gone} is not on this map any more (it was deleted or has fallen to ruin). Pick another place.`,
      ],
      fixes: withFixes
        ? nearestFix(w, !a ? c.from : c.to, !a ? "from" : "to", [
            c.from.id ?? "",
            c.to.id ?? "",
          ])
        : [],
    };
  }
  const r = planRoute(w, {
    from: a.position,
    to: b.position,
    mode: c.mode,
    season: c.season,
    ends: [a.id ?? "", b.id ?? ""],
  });
  if (!r.ok) {
    return {
      id: c.id,
      status: "fails",
      summary: `No way ${MODE_INFO[c.mode].short} in ${c.season}`,
      why: [r.reason, ...(r.hint ? [r.hint] : [])],
      fixes: withFixes ? travelFixes(c, w, null) : [],
    };
  }
  const ok = satisfies(c.cmp, r.shownDays, c.days);
  const summary = `Takes ${daysText(r.shownDays, { mode: c.mode, approx: r.approx })}`;
  if (ok)
    return {
      id: c.id,
      status: "holds",
      summary,
      why: [],
      fixes: [],
      route: r,
      actual: r.shownDays,
    };
  // The comparison of the four seasons costs three more searches, so it is made only for the open card.
  const seasonNote = withFixes
    ? seasonReport(
        w,
        {
          from: a.position,
          to: b.position,
          mode: c.mode,
          season: c.season,
          ends: [a.id ?? "", b.id ?? ""],
        },
        r,
      ).note
    : r.seasonNote;
  return {
    id: c.id,
    status: "fails",
    summary,
    why: whyTravel(c, r, seasonNote),
    fixes: withFixes ? travelFixes(c, w, r) : [],
    route: r,
    actual: r.shownDays,
  };
}

// ---- Near a biome ---------------------------------------------------------------------------------------------------

/** The distance in km from a point to the nearest cell of a biome, and where that cell is. */
export function nearestBiome(
  w: TravelWorld,
  from: Vec3,
  biome: number,
): { km: number; at: Vec3 } | null {
  const g = w.grid;
  let best = Infinity;
  let at: Vec3 | null = null;
  for (let i = 0; i < g.count; i++) {
    if (w.biome[i] !== biome) continue;
    const v: Vec3 = [g.x[i]!, g.y[i]!, g.z[i]!];
    const d = angleBetween(from, v);
    if (d < best) {
      best = d;
      at = v;
    }
  }
  // A place standing in a cell of the biome is next to it.
  const own = w.cellAt(from);
  if (own >= 0 && w.biome[own] === biome) return { km: 0, at: from };
  return at ? { km: best * w.radiusKm, at } : null;
}

const roundTo = (v: number, step: number): number => Math.max(step, Math.round(v / step) * step);

/** A distance in km, rounded to what the map can tell: tens on a coarse map, whole km otherwise. */
function kmRound(km: number, cellKm: number): string {
  return (cellKm > COARSE_CELL_KM ? roundTo(km, 10) : Math.round(km)).toLocaleString("en");
}

/** "96 km from jungle"; on a coarse map "about 210 km from jungle", or "within about 210 km of jungle" under one cell. */
function distanceFrom(km: number, cellKm: number, word: string): string {
  if (cellKm <= COARSE_CELL_KM) return `${Math.round(km).toLocaleString("en")} km from ${word}`;
  if (km < cellKm) return `within about ${roundTo(cellKm, 10).toLocaleString("en")} km of ${word}`;
  return `about ${roundTo(km, 10).toLocaleString("en")} km from ${word}`;
}

function evalNear(c: NearConstraint, w: TravelWorld, withFixes: boolean): Verdict {
  const p = resolve(c.place, w);
  const bi = BIOME_KINDS.indexOf(c.biome as BiomeKind);
  const word = biomeProse(c.biome);
  const cellKm = cellKmOf(w);
  if (!p || bi < 0) {
    return {
      id: c.id,
      status: "unknown",
      summary: "Cannot be checked",
      why: [
        !p
          ? `${c.place.label} is not on this map any more. Pick another place.`
          : "That kind of ground is not known.",
      ],
      fixes: withFixes && !p ? nearestFix(w, c.place, "place", [c.place.id ?? ""]) : [],
    };
  }
  const n = nearestBiome(w, p.position, bi);
  if (n && n.km <= c.km) {
    return {
      id: c.id,
      status: "holds",
      summary: n.km < 1 ? `Stands in ${word}` : distanceFrom(n.km, cellKm, word),
      why: [],
      fixes: [],
      actual: n.km,
    };
  }
  const fixes: Fix[] = [];
  if (withFixes) {
    if (n) {
      const km = Math.ceil(n.km / 10) * 10;
      fixes.push({
        id: "km",
        text: `Widen it to ${km.toLocaleString("en")} km, which is what the world gives.`,
        patch: { km },
        bent: `Widened the distance from ${c.km.toLocaleString("en")} km to ${km.toLocaleString("en")} km.`,
      });
    }
    // Other places of the map that are close enough.
    const cand = w.places
      .filter((x) => x.id !== p.id)
      .map((x) => ({
        x,
        near: nearestBiome(w, x.position, bi),
        d: angleBetween(x.position, p.position),
      }))
      .filter((e) => e.near && e.near.km <= c.km)
      .sort((a, b) => a.d - b.d)
      .slice(0, 2);
    for (const e of cand) {
      fixes.unshift({
        id: `place:${e.x.id}`,
        text: `Use ${e.x.name} instead: ${e.near!.km < 1 ? `it stands in ${word}` : distanceFrom(e.near!.km, cellKm, word)}.`,
        patch: { place: refOf(e.x) },
        bent: `Used ${e.x.name} instead of ${p.name}.`,
      });
    }
  }
  return {
    id: c.id,
    status: "fails",
    summary: n ? distanceFrom(n.km, cellKm, word) : `No ${word} on this map`,
    why: [
      n
        ? `The nearest ${word} is ${cellKm > COARSE_CELL_KM && n.km < cellKm ? "within about" : cellKm > COARSE_CELL_KM ? "about" : ""} ${kmRound(n.km, cellKm)} km to the ${compassWord(p.position, n.at)}, further than the ${c.km.toLocaleString("en")} km asked for.`.replace(
            "  ",
            " ",
          )
        : `There is no ${word} anywhere on this map.`,
    ],
    fixes,
    ...(n ? { actual: n.km } : {}),
  };
}

// ---- All of them -----------------------------------------------------------------------------------------------------

/** Checks a statement. `withFixes` also works out what could be changed to satisfy a failing one (it takes longer). */
export function evaluate(c: Constraint, w: TravelWorld, withFixes = false): Verdict {
  return c.kind === "travel" ? evalTravel(c, w, withFixes) : evalNear(c, w, withFixes);
}

export function evaluateAll(
  list: readonly Constraint[],
  w: TravelWorld | null,
): Map<string, Verdict> {
  const out = new Map<string, Verdict>();
  for (const c of list) {
    out.set(
      c.id,
      w
        ? evaluate(c, w)
        : {
            id: c.id,
            status: "unknown",
            summary: "Cannot be checked yet",
            why: ["Build the world first: heights, water and biomes are needed."],
            fixes: [],
          },
    );
  }
  return out;
}

/** Counts for a badge: how many hold, fail, cannot be checked. */
export function tally(v: Iterable<Verdict>): { holds: number; fails: number; unknown: number } {
  const t = { holds: 0, fails: 0, unknown: 0 };
  for (const x of v)
    t[x.status === "holds" ? "holds" : x.status === "fails" ? "fails" : "unknown"]++;
  return t;
}

/** A constraint with a fix applied, and what was bent written down. */
export function applyFix(c: Constraint, fix: Fix): Constraint {
  if (!fix.patch) return c;
  const bent = [c.bent, fix.bent].filter(Boolean).join(" ");
  return { ...c, ...fix.patch, bent } as Constraint;
}
