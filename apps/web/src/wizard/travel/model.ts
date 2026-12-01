/**
 * The travel-time tool, pure: how long it takes to get from one place of a map to another, by a
 * way of travelling (on foot, by horse, by ship, by magic) in a season, and where the time goes.
 *
 * It works on any map that is a `Grid` with the usual rasters, so the same code serves the
 * surface (the cube-sphere) and a region (a patch of finer cells, see `region/local.ts`). The
 * ground costs are the Civilisations stage's own (`landEdgeCosts`: terrain, climbs, rivers as
 * barriers and as roads, lakes as ferries), so a road the simulation built is a road here. On top
 * of them go the speed of the way of travelling, the road in use, and the season: snow, deep
 * cold, heat, mud, sea ice and, for ships, the wind.
 *
 * Costs are in days. Everything is deterministic: the same world, places, way and season always
 * give the same route and the same time.
 */
import type { Grid, Raster } from "../core/grid.ts";
import { type Vec3, angleBetween, clamp, cross, dot, normalise } from "../core/util.ts";
import { Scratch, shortestPath } from "../stages/civ/spatial.ts";
import { landMask, landmasses, neighbourKm } from "../stages/civ/terrain.ts";
import { isLocalGrid, localNeighbourKm } from "../region/local.ts";
import {
  CLIMB_M_PER_HOUR,
  FERRY_KM_PER_DAY,
  type Ground,
  TRAVEL_HOURS_PER_DAY,
  travelGround,
} from "./ground.ts";
import { SEASONS, type Season, TRAVEL_MODES, type TravelMode } from "./schema.ts";
import {
  ALPINE,
  FOREST,
  ICE,
  JUNGLE,
  OCEAN,
  ROCK,
  SAND,
  TAIGA,
  TUNDRA,
  WETLAND,
} from "../stages/biomes.ts";

export { SEASONS, type Season, TRAVEL_MODES, type TravelMode };

// ---- Ways of travelling, seasons ----------------------------------------------------------------------

export const MODE_INFO: Record<
  TravelMode,
  { title: string; short: string; kmPerDay: number; about: string }
> = {
  foot: {
    title: "On foot",
    short: "on foot",
    kmPerDay: 24,
    about: "A walking day, about 24 km over open ground. Roads help a little.",
  },
  horse: {
    title: "By horse",
    short: "by horse",
    kmPerDay: 40,
    about:
      "About 40 km a day over open ground. Roads help a lot; rough ground slows a horse more than a walker.",
  },
  ship: {
    title: "By ship",
    short: "by ship",
    kmPerDay: 110,
    about:
      "About 110 km a day with a fair wind. Both places must be on the sea or the same lake. The wind speeds it, slows it or stops it; sea ice can close the way.",
  },
  magic: {
    title: "By magic",
    short: "by magic",
    kmPerDay: 500,
    about: "A straight line over land and sea at 500 km a day. Weather and seasons do not slow it.",
  },
};

export const SEASON_TITLES: Record<Season, string> = {
  spring: "Spring",
  summer: "Summer",
  autumn: "Autumn",
  winter: "Winter",
};

/** The month (0 to 11) each season is read from in the northern half. The south is six months on. */
const SEASON_MONTH: Record<Season, number> = { spring: 3, summer: 6, autumn: 9, winter: 0 };

/** The month of the year (0..11) that stands for a season at a latitude (radians). */
export function seasonMonth(season: Season, lat: number): number {
  const m = SEASON_MONTH[season];
  return lat < 0 ? (m + 6) % 12 : m;
}

export type MonthlyName = "temp" | "snow" | "seaice" | "precip" | "windU" | "windV";

// ---- The world a route is found in -------------------------------------------------------------------------

/** A place a route can start or end at, or pass. */
export interface TravelPlace {
  id: string;
  name: string;
  kind: string;
  position: Vec3;
  /** Land places on the water's edge can be reached by ship. */
  port?: boolean;
}

export interface TravelWorld {
  grid: Grid;
  radiusKm: number;
  seaLevelM: number;
  height: Float32Array;
  biome: Uint8Array;
  river: Uint8Array;
  lake: Uint8Array;
  /** 0 none, 1 path, 2 secondary road, 3 main road. */
  road: Uint8Array | null;
  /** A monthly climate layer for a month (0..11), or undefined when the world has none. */
  monthly: (name: MonthlyName, month: number) => Raster | undefined;
  /** The cell holding a point, or -1 when the point is off this map. */
  cellAt: (v: Vec3) => number;
  /** The places on the map, for the stops a route passes. */
  places: readonly TravelPlace[];
}

interface Derived {
  land: Uint8Array;
  water: Uint8Array;
  km: Float32Array;
  ground: Ground;
  /** The width of a cell in km (the mean on the surface). */
  cellKm: number;
  scratch: Scratch;
  isle: Uint16Array;
  edges: Map<string, Float32Array>;
  cellClimate: Map<Season, CellClimate>;
}

/** What each cell has in the month that stands for a season there. */
interface CellClimate {
  temp: Float32Array | null;
  snow: Float32Array | null;
  precip: Float32Array | null;
  seaIce: Float32Array | null;
  windU: Float32Array | null;
  windV: Float32Array | null;
}

interface Cached {
  road: Uint8Array | null;
  biome: Uint8Array;
  river: Uint8Array;
  lake: Uint8Array;
  sea: number;
  temp: Raster | undefined;
  derived: Derived;
}

/**
 * What is worked out from a map's rasters, kept while those rasters are the ones in use: a name
 * changed in the inputs makes a new `TravelWorld` but not new rasters, and must not redo the costs.
 */
const derivedOf = new WeakMap<Float32Array, Cached[]>();

function derive(w: TravelWorld): Derived {
  const temp = w.monthly("temp", 0);
  const list = derivedOf.get(w.height) ?? [];
  const hit = list.find(
    (c) =>
      c.road === w.road &&
      c.biome === w.biome &&
      c.river === w.river &&
      c.lake === w.lake &&
      c.sea === w.seaLevelM &&
      c.temp === temp,
  );
  if (hit) return hit.derived;
  const d = computeDerived(w);
  derivedOf.set(w.height, [
    ...list.slice(-3),
    {
      road: w.road,
      biome: w.biome,
      river: w.river,
      lake: w.lake,
      sea: w.seaLevelM,
      temp,
      derived: d,
    },
  ]);
  return d;
}

function computeDerived(w: TravelWorld): Derived {
  const g = w.grid;
  const land = landMask(w.height, w.seaLevelM, w.lake, w.biome);
  const water = new Uint8Array(g.count);
  for (let i = 0; i < g.count; i++) water[i] = land[i] ? 0 : 1;
  const km = isLocalGrid(g) ? localNeighbourKm(g) : neighbourKm(g, w.radiusKm);
  const ground = travelGround({
    grid: g,
    height: w.height,
    seaLevelM: w.seaLevelM,
    biome: w.biome,
    river: w.river,
    lake: w.lake,
    land,
    km,
  });
  const d: Derived = {
    land,
    water,
    km,
    ground,
    cellKm: isLocalGrid(g) ? g.cellKm : w.radiusKm * g.cellWidth,
    scratch: new Scratch(g),
    isle: landmasses(g, land).id,
    edges: new Map(),
    cellClimate: new Map(),
  };
  return d;
}

function climateFor(w: TravelWorld, d: Derived, season: Season): CellClimate {
  const hit = d.cellClimate.get(season);
  if (hit) return hit;
  const g = w.grid;
  const north = seasonMonth(season, 1);
  const south = seasonMonth(season, -1);
  const pick = (name: MonthlyName): Float32Array | null => {
    const a = w.monthly(name, north);
    const b = w.monthly(name, south);
    if (!a || !b) return null;
    const out = new Float32Array(g.count);
    for (let i = 0; i < g.count; i++) out[i] = (g.lat[i]! < 0 ? b : a)[i]!;
    return out;
  };
  const c: CellClimate = {
    temp: pick("temp"),
    snow: pick("snow"),
    precip: pick("precip"),
    seaIce: pick("seaice"),
    windU: pick("windU"),
    windV: pick("windV"),
  };
  d.cellClimate.set(season, c);
  return c;
}

// ---- Ground and weather factors --------------------------------------------------------------------------

/** How much of the way's speed a road gives: the effort per km on that road at best. */
const ROAD_FACTOR: Record<"foot" | "horse", readonly number[]> = {
  foot: [1, 1, 0.92, 0.85],
  horse: [1, 0.95, 0.85, 0.7],
};
/** How much of the weather a road keeps off the traveller. */
const ROAD_SHELTER = [1, 0.8, 0.5, 0.25] as const;

/** What slows a walker or rider in a cell in the season: each is 1 or more. */
interface Weather {
  snow: number;
  cold: number;
  heat: number;
  mud: number;
}

const WEATHER_WORDS: Record<keyof Weather, string> = {
  snow: "snow",
  cold: "deep cold",
  heat: "heat",
  mud: "mud and rain",
};

function weatherParts(w: TravelWorld, c: CellClimate, i: number, mode: "foot" | "horse"): Weather {
  const snow = c.snow ? c.snow[i]! / 100 : 0;
  const t = c.temp ? c.temp[i]! : 12;
  const b = w.biome[i]!;
  return {
    snow: 1 + snow * (mode === "foot" ? 0.9 : 1.1),
    cold: t < -15 ? 1.25 : 1,
    heat: (t > 36 ? 1.2 : 1) * ((b === SAND || b === ROCK) && t > 30 ? 1.1 : 1),
    mud: c.precip && c.precip[i]! > 120 && t > 2 && snow < 0.2 ? 1.15 : 1,
  };
}

/** The slow-down of a cell in the season, 1 or more (snow, deep cold, heat, mud). */
function weatherSlow(w: TravelWorld, c: CellClimate, i: number, mode: "foot" | "horse"): number {
  const p = weatherParts(w, c, i, mode);
  return p.snow * p.cold * p.heat * p.mud;
}

/** The speed factor of a ship sailing from cell i to cell j in the wind of cell i. */
function sailFactor(w: TravelWorld, c: CellClimate, i: number, j: number): number {
  if (!c.windU || !c.windV) return 1;
  const g = w.grid;
  const p: Vec3 = [g.x[i]!, g.y[i]!, g.z[i]!];
  const q: Vec3 = [g.x[j]!, g.y[j]!, g.z[j]!];
  const east = normalise(cross([0, 1, 0], p));
  const north = cross(p, east);
  const u = c.windU[i]!;
  const v = c.windV[i]!;
  const speed = Math.hypot(u, v);
  const strength =
    speed < 2
      ? 0.55
      : speed < 12
        ? 0.55 + 0.045 * (speed - 2)
        : Math.max(0.7, 1 - 0.04 * (speed - 12));
  if (speed < 0.01) return strength;
  const wind: Vec3 = [
    (east[0] * u + north[0] * v) / speed,
    (east[1] * u + north[1] * v) / speed,
    (east[2] * u + north[2] * v) / speed,
  ];
  const along = dot(p, q);
  const dir = normalise([q[0] - along * p[0], q[1] - along * p[1], q[2] - along * p[2]]);
  const cos = clamp(dot(dir, wind), -1, 1);
  const bite = Math.min(1, speed / 6);
  const dirF = 1 + (cos >= 0 ? 0.25 : 0.55) * cos * bite;
  return strength * dirF;
}

// ---- Edge costs, in days -----------------------------------------------------------------------------------------

/** What an edge costs on the way: days with the season, days without it, and the kilometres. */
type EdgeFn = (i: number, k: number, seasonal: boolean) => number;

function edgeFn(
  w: TravelWorld,
  d: Derived,
  mode: "foot" | "horse" | "ship",
  season: Season,
  ignoreIce = false,
): EdgeFn {
  const g = w.grid;
  const c = climateFor(w, d, season);
  if (mode === "ship") {
    const base = MODE_INFO.ship.kmPerDay;
    return (i, k, seasonal) => {
      const j = g.nbr8[i * 8 + k]!;
      if (j === i || !d.water[i] || !d.water[j]) return Infinity;
      const km = d.km[i * 8 + k]!;
      if (!seasonal) return km / base;
      let ice = 0;
      if (c.seaIce && !ignoreIce) ice = Math.max(c.seaIce[i]!, c.seaIce[j]!);
      if (ice >= 60) return Infinity;
      return (km / (base * Math.max(0.2, sailFactor(w, c, i, j)))) * (1 + (ice / 100) * 1.5);
    };
  }
  const speed = MODE_INFO[mode].kmPerDay;
  const roads = ROAD_FACTOR[mode];
  const climbPerM = 1 / (CLIMB_M_PER_HOUR[mode] * TRAVEL_HOURS_PER_DAY);
  const { factor, rise, cross, ferry } = d.ground;
  return (i, k, seasonal) => {
    const e = i * 8 + k;
    const j = g.nbr8[e]!;
    const f = factor[e]!;
    if (j === i || f === Infinity) return Infinity;
    if (ferry[e]) {
      // A boat: the same for a walker and a rider, not slowed by snow or mud, shut by ice.
      if (seasonal && c.seaIce && Math.max(c.seaIce[i]!, c.seaIce[j]!) >= 60) return Infinity;
      return d.km[e]! / FERRY_KM_PER_DAY + cross[e]!;
    }
    let eff = f;
    if (mode === "horse" && eff > 1.5) eff = 1.5 + (eff - 1.5) * 1.4;
    const ri = w.road ? w.road[i]! : 0;
    const rj = w.road ? w.road[j]! : 0;
    const road = Math.min(ri, rj);
    if (road > 0) eff = Math.min(eff, roads[road]!);
    let days = (d.km[e]! * eff) / speed + rise[e]! * climbPerM;
    if (seasonal) {
      let m = 0.5 * (weatherSlow(w, c, i, mode) + weatherSlow(w, c, j, mode));
      if (road > 0) m = 1 + (m - 1) * ROAD_SHELTER[road]!;
      days *= m;
    }
    // A ford or a ferry over a big river is a delay, not a longer way; a road has its bridge.
    return days + (road > 0 ? 0 : cross[e]!);
  };
}

function edgesOf(
  w: TravelWorld,
  d: Derived,
  mode: "foot" | "horse" | "ship",
  season: Season,
  ignoreIce = false,
): Float32Array {
  const key = `${mode}:${season}${ignoreIce ? ":open" : ""}`;
  const hit = d.edges.get(key);
  if (hit) return hit;
  const fn = edgeFn(w, d, mode, season, ignoreIce);
  const out = new Float32Array(w.grid.count * 8);
  for (let i = 0; i < w.grid.count; i++) {
    for (let k = 0; k < 8; k++) out[i * 8 + k] = fn(i, k, true);
  }
  d.edges.set(key, out);
  return out;
}

// ---- Routes ------------------------------------------------------------------------------------------------------------

export interface BreakdownRow {
  id: string;
  label: string;
  km: number;
  days: number;
}

export interface RoutePass {
  id: string;
  name: string;
  /** How far along the route, in km. */
  atKm: number;
}

export interface Route {
  ok: true;
  mode: TravelMode;
  season: Season;
  /** From the first point to the last, on the unit sphere: what the map draws. */
  points: Vec3[];
  /** The cells of the way (none for magic). */
  cells: number[];
  km: number;
  straightKm: number;
  days: number;
  /**
   * `days` as it is shown everywhere (the big line, the breakdown total, a story statement and its
   * fixes): tenths under ten days, whole days above, and whole days from three days on a coarse map.
   */
  shownDays: number;
  /** True on a map whose cells are wide (the surface): the figures are approximate. */
  approx: boolean;
  /** The width of a cell of the map this was worked out on, in km. */
  cellKm: number;
  /** Where the time goes, longest first. Their days add up to `days` less the season's share. */
  breakdown: BreakdownRow[];
  /** Days the season (snow, cold, heat, mud, sea ice, the wind) added; negative when it helped. */
  seasonDays: number;
  /** What the season did, in words (this season alone; `seasonReport` compares the four). */
  seasonNote: string;
  /** The main thing the season did to this way: "snow", "deep cold", "heat", "mud and rain", "head winds", "sea ice" ("" when nothing). */
  seasonCause: string;
  /** Km of the way on a road. */
  roadKm: number;
  passes: RoutePass[];
}

export interface NoRoute {
  ok: false;
  reason: string;
  hint?: string;
}

export type RouteResult = Route | NoRoute;

const km3 = (a: Vec3, b: Vec3, radiusKm: number): number => angleBetween(a, b) * radiusKm;

/** A map with cells wider than this (km) gives times that are only approximate. */
export const COARSE_CELL_KM = 40;

/**
 * Rounds a time in days for showing: tenths under ten days, whole days above; on a coarse map
 * (`approx`) whole days from three days on, since the tenths mean nothing there.
 */
export function roundDays(days: number, approx = false): number {
  if (approx && days >= 3) return Math.round(days);
  return days < 10 ? Math.round(days * 10) / 10 : Math.round(days);
}

/**
 * "6.5 days", "52 days (about 7 weeks)", "123 days (about 4 months)", "about 3 hours". A day of
 * travel is eight hours on the move (a magic day is the whole twenty-four).
 */
export function daysText(days: number, opts: { mode?: TravelMode; approx?: boolean } = {}): string {
  if (!Number.isFinite(days)) return "no way through";
  if (days < 0.95) {
    const hours = days * (opts.mode === "magic" ? 24 : TRAVEL_HOURS_PER_DAY);
    if (hours < 1) return "under an hour";
    const h = hours < 3 ? Math.round(hours * 2) / 2 : Math.round(hours);
    return `about ${h} ${h === 1 ? "hour" : "hours"}`;
  }
  const r = roundDays(days, opts.approx ?? false);
  const base = `${r} ${r === 1 ? "day" : "days"}`;
  if (r >= 60) {
    const months = Math.round(r / 30.4);
    return `${base} (about ${months} ${months === 1 ? "month" : "months"})`;
  }
  if (r >= 14) {
    const weeks = Math.round(r / 7);
    return `${base} (about ${weeks} ${weeks === 1 ? "week" : "weeks"})`;
  }
  return base;
}

/** The time of a route as the screen says it: "about" in front on a coarse map, where the figure is rough. */
export function timeText(r: Pick<Route, "shownDays" | "mode" | "approx">): string {
  const t = daysText(r.shownDays, { mode: r.mode, approx: r.approx });
  return r.approx && !/^(about|under)/.test(t) ? `about ${t}` : t;
}

const BIOME_CLASS = (b: number): { id: string; label: string } => {
  if (b === FOREST || b === TAIGA || b === JUNGLE)
    return { id: "forest", label: "Forest and jungle" };
  if (b === SAND || b === ROCK) return { id: "desert", label: "Desert" };
  if (b === WETLAND) return { id: "marsh", label: "Marsh" };
  if (b === ICE || b === TUNDRA || b === ALPINE) return { id: "cold", label: "Ice and tundra" };
  return { id: "open", label: "Open ground" };
};

/** The cell of the water beside a place (or the place's own cell on the water). -1 when none. */
function waterCellNear(w: TravelWorld, d: Derived, cell: number, to: Vec3): number {
  if (cell < 0) return -1;
  if (d.water[cell]) return cell;
  const g = w.grid;
  let best = -1;
  let bestD = Infinity;
  for (let k = 0; k < 8; k++) {
    const j = g.nbr8[cell * 8 + k]!;
    if (j === cell || !d.water[j]) continue;
    const dd = angleBetween([g.x[j]!, g.y[j]!, g.z[j]!], to);
    if (dd < bestD) {
      bestD = dd;
      best = j;
    }
  }
  return best;
}

function smoothOpen(points: Vec3[], passes = 2): Vec3[] {
  let p = points;
  for (let r = 0; r < passes; r++) {
    if (p.length < 3) return p;
    const out: Vec3[] = [p[0]!];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i]!;
      const b = p[i + 1]!;
      out.push(
        normalise([
          0.75 * a[0] + 0.25 * b[0],
          0.75 * a[1] + 0.25 * b[1],
          0.75 * a[2] + 0.25 * b[2],
        ]),
      );
      out.push(
        normalise([
          0.25 * a[0] + 0.75 * b[0],
          0.25 * a[1] + 0.75 * b[1],
          0.25 * a[2] + 0.75 * b[2],
        ]),
      );
    }
    out.push(p[p.length - 1]!);
    p = out;
  }
  return p;
}

function passesOf(
  w: TravelWorld,
  path: readonly number[],
  cumKm: readonly number[],
  skip: readonly string[],
): RoutePass[] {
  if (w.places.length === 0) return [];
  const g = w.grid;
  const near = new Map<number, number>();
  path.forEach((c, idx) => {
    if (!near.has(c)) near.set(c, idx);
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[c * 8 + k]!;
      if (j !== c && !near.has(j)) near.set(j, idx);
    }
  });
  const out: RoutePass[] = [];
  for (const p of w.places) {
    if (skip.includes(p.id)) continue;
    const c = w.cellAt(p.position);
    const idx = c >= 0 ? near.get(c) : undefined;
    if (idx !== undefined) out.push({ id: p.id, name: p.name, atKm: Math.round(cumKm[idx] ?? 0) });
  }
  return out.sort((a, b) => a.atKm - b.atKm);
}

export interface PlanInput {
  from: Vec3;
  to: Vec3;
  /** Ids to leave out of the places a route passes (the two ends). */
  ends?: readonly string[];
  mode: TravelMode;
  season: Season;
}

/** Finds the quickest way between two points and says where the time goes. */
export function planRoute(w: TravelWorld, input: PlanInput, quiet = false): RouteResult {
  const { from, to, mode, season } = input;
  const g = w.grid;
  const straightKm = km3(from, to, w.radiusKm);
  const ends = input.ends ?? [];
  if (mode === "magic") {
    // A straight line: sampled along the great circle, about one point to a cell.
    const steps = Math.max(
      2,
      Math.min(400, Math.ceil(straightKm / Math.max(1, w.radiusKm * g.cellWidth))),
    );
    const points: Vec3[] = [];
    const ang = angleBetween(from, to);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      if (ang < 1e-9) points.push(from);
      else {
        const a = Math.sin((1 - t) * ang) / Math.sin(ang);
        const b = Math.sin(t * ang) / Math.sin(ang);
        points.push([a * from[0] + b * to[0], a * from[1] + b * to[1], a * from[2] + b * to[2]]);
      }
    }
    const days = straightKm / MODE_INFO.magic.kmPerDay;
    const cellKm = isLocalGrid(g) ? g.cellKm : w.radiusKm * g.cellWidth;
    const approx = cellKm > COARSE_CELL_KM;
    return {
      ok: true,
      mode,
      season,
      points,
      cells: [],
      km: straightKm,
      straightKm,
      days,
      shownDays: roundDays(days, approx),
      approx,
      cellKm,
      breakdown: [{ id: "straight", label: "Straight line", km: straightKm, days }],
      seasonDays: 0,
      seasonNote: "Weather and seasons do not slow magic.",
      seasonCause: "",
      roadKm: 0,
      passes: [],
    };
  }

  const d = derive(w);
  const a = w.cellAt(from);
  const b = w.cellAt(to);
  if (a < 0 || b < 0) {
    return {
      ok: false,
      reason: "One of the places is outside this map.",
      hint: "Pick places that are on the map.",
    };
  }

  if (mode === "ship") {
    const wa = waterCellNear(w, d, a, from);
    const wb = waterCellNear(w, d, b, to);
    if (wa < 0)
      return {
        ok: false,
        reason: "The first place is not on the sea or a lake, so no ship can leave from it.",
        hint: "Pick a port, or travel on foot or by horse.",
      };
    if (wb < 0)
      return {
        ok: false,
        reason: "The second place is not on the sea or a lake, so no ship can reach it.",
        hint: "Pick a port, or travel on foot or by horse.",
      };
    const edges = edgesOf(w, d, "ship", season);
    const p = shortestPath(g, edges, wa, wb, d.scratch);
    if (!p) {
      // Is the sea frozen, or are the two places on different waters? Try again without the ice.
      const open = quiet
        ? null
        : shortestPath(g, edgesOf(w, d, "ship", season, true), wa, wb, d.scratch);
      if (open) {
        let best: Route | null = null;
        for (const other of SEASONS) {
          if (other === season) continue;
          const q = planRoute(w, { ...input, season: other }, true);
          if (q.ok && (!best || q.days < best.days)) best = q;
        }
        const when = best?.season;
        const days = best;
        return {
          ok: false,
          reason: `The sea is frozen on the way in ${season}.${
            when && days
              ? ` In ${when} it takes ${daysText(days.shownDays, { approx: days.approx })}.`
              : " It is frozen in every season."
          }`,
          hint: when ? `Try ${when}, or go overland.` : "Go overland, or by magic.",
        };
      }
      return {
        ok: false,
        reason: "No ship can get from one to the other: they are on different waters.",
        hint: "Go overland, or by magic.",
      };
    }
    return finish(w, d, input, p.path, edges, "ship", ends, [from, to]);
  }

  const edges = edgesOf(w, d, mode, season);
  const ok = (c: number): boolean => d.land[c]! > 0 || w.lake[c]! > 0;
  if (!ok(a) || !ok(b)) {
    return {
      ok: false,
      reason: `${!ok(a) ? "The first" : "The second"} place is in the sea, so nobody can walk or ride there.`,
      hint: "Pick a place on land, or go by ship.",
    };
  }
  const p = shortestPath(g, edges, a, b, d.scratch);
  if (!p) {
    return {
      ok: false,
      reason:
        d.isle[a] !== d.isle[b]
          ? "There is no way over land: the two places are on different islands."
          : "There is no way through: the ground between them cannot be crossed.",
      hint: "Go by ship, or by magic.",
    };
  }
  return finish(w, d, input, p.path, edges, mode, ends, [from, to]);
}

function finish(
  w: TravelWorld,
  d: Derived,
  input: PlanInput,
  path: number[],
  edges: Float32Array,
  mode: "foot" | "horse" | "ship",
  ends: readonly string[],
  [from, to]: [Vec3, Vec3],
): Route {
  const g = w.grid;
  const cellVec = (c: number): Vec3 => [g.x[c]!, g.y[c]!, g.z[c]!];
  const fn = edgeFn(w, d, mode, input.season);
  const climate = climateFor(w, d, input.season);
  const rows = new Map<string, BreakdownRow>();
  const cumKm: number[] = [0];
  let km = 0;
  let days = 0;
  let calm = 0;
  let roadKm = 0;
  // Where the season's extra days came from, by cause.
  const causes = new Map<string, number>();
  const addCause = (name: string, dd: number) => causes.set(name, (causes.get(name) ?? 0) + dd);
  let firstRow: { id: string; label: string; pace: number; calmPace: number } | null = null;
  let lastRow: { id: string; label: string; pace: number; calmPace: number } | null = null;
  const add = (id: string, label: string, k: number, dd: number) => {
    const r = rows.get(id) ?? { id, label, km: 0, days: 0 };
    r.km += k;
    r.days += dd;
    rows.set(id, r);
  };
  for (let s = 0; s + 1 < path.length; s++) {
    const i = path[s]!;
    const j = path[s + 1]!;
    let k = 0;
    for (; k < 8; k++) if (g.nbr8[i * 8 + k] === j) break;
    const e = edges[i * 8 + k]!;
    const stepKm = d.km[i * 8 + k]!;
    const calmE = fn(i, k, false);
    km += stepKm;
    days += e;
    calm += calmE;
    cumKm.push(km);
    if (e - calmE > 1e-9) seasonCauses(w, climate, mode, i, j, e - calmE, addCause);
    else if (mode === "ship" && e - calmE < -1e-9) addCause("fair winds", e - calmE);
    let cls: { id: string; label: string };
    if (mode === "ship") cls = { id: "sea", label: "At sea" };
    else {
      const ri = w.road ? w.road[i]! : 0;
      const rj = w.road ? w.road[j]! : 0;
      const road = Math.min(ri, rj);
      const dh = Math.abs(w.height[i]! - w.height[j]!);
      if (d.ground.ferry[i * 8 + k]) cls = { id: "ferry", label: "Ferry over a lake" };
      else if (road > 0) {
        roadKm += stepKm;
        cls = ROAD_CLASS[road]!;
      } else if (d.ground.cross[i * 8 + k]! > 0)
        cls = { id: "river", label: "Crossing a big river" };
      else if (dh > 800 || dh / (stepKm * 1000) > 0.04)
        cls = { id: "mountain", label: "Mountains" };
      else if (Math.max(w.height[i]!, w.height[j]!) - w.seaLevelM > 1000)
        cls = { id: "high", label: "High ground" };
      else cls = BIOME_CLASS(w.biome[j]!);
    }
    add(cls.id, cls.label, stepKm, e);
    const info = { ...cls, pace: e / stepKm, calmPace: calmE / stepKm };
    firstRow ??= info;
    lastRow = info;
  }
  // The two ends join the places to the first and last cell of the way, at the pace of the way there.
  const startKm = km3(from, cellVec(path[0]!), w.radiusKm);
  const endKm = km3(cellVec(path[path.length - 1]!), to, w.radiusKm);
  const open = BIOME_CLASS(-1);
  const fallbackPace = 1 / MODE_INFO[mode].kmPerDay;
  for (const [extra, row] of [
    [startKm, firstRow],
    [endKm, lastRow],
  ] as const) {
    if (extra <= 0) continue;
    const r = row ?? {
      ...(mode === "ship" ? { id: "sea", label: "At sea" } : open),
      pace: fallbackPace,
      calmPace: fallbackPace,
    };
    km += extra;
    days += extra * r.pace;
    calm += extra * r.calmPace;
    add(r.id, r.label, extra, extra * r.pace);
  }
  const points = smoothOpen([from, ...path.map(cellVec), to]);
  const seasonDays = days - calm;
  const breakdown = [...rows.values()].sort((x, y) => y.days - x.days);
  const approx = d.cellKm > COARSE_CELL_KM;
  let cause = "";
  let top = 0;
  for (const [name, dd] of causes)
    if (Math.abs(dd) > Math.abs(top)) {
      top = dd;
      cause = name;
    }
  return {
    ok: true,
    mode,
    season: input.season,
    points,
    cells: path,
    km,
    straightKm: km3(from, to, w.radiusKm),
    days,
    shownDays: roundDays(days, approx),
    approx,
    cellKm: d.cellKm,
    breakdown,
    seasonDays,
    seasonNote: seasonSentence(mode, input.season, seasonDays, days, cause, approx),
    seasonCause: cause,
    roadKm,
    passes: passesOf(w, path, cumKm, ends),
  };
}

const ROAD_CLASS: Record<number, { id: string; label: string }> = {
  3: { id: "road", label: "Main road" },
  2: { id: "road2", label: "Secondary road" },
  1: { id: "track", label: "Track" },
};

/** Shares the extra days of one edge among the things that slowed it (by the log of each slow-down). */
function seasonCauses(
  w: TravelWorld,
  c: CellClimate,
  mode: "foot" | "horse" | "ship",
  i: number,
  j: number,
  extra: number,
  add: (name: string, days: number) => void,
): void {
  const parts: [string, number][] = [];
  if (mode === "ship") {
    const ice = c.seaIce ? Math.max(c.seaIce[i]!, c.seaIce[j]!) : 0;
    parts.push(["sea ice", 1 + (ice / 100) * 1.5]);
    parts.push(["head winds and calms", 1 / Math.max(0.2, sailFactor(w, c, i, j))]);
  } else {
    const a = weatherParts(w, c, i, mode);
    const b = weatherParts(w, c, j, mode);
    for (const key of Object.keys(WEATHER_WORDS) as (keyof Weather)[])
      parts.push([WEATHER_WORDS[key], 0.5 * (a[key] + b[key])]);
  }
  let total = 0;
  for (const [, m] of parts) total += Math.max(0, Math.log(m));
  if (total <= 1e-9) return;
  for (const [name, m] of parts) {
    const share = Math.max(0, Math.log(m)) / total;
    if (share > 0) add(name, extra * share);
  }
}

function seasonSentence(
  mode: TravelMode,
  season: Season,
  seasonDays: number,
  days: number,
  cause: string,
  approx: boolean,
): string {
  const title = SEASON_TITLES[season];
  if (Math.abs(seasonDays) < 0.05 * Math.max(1, days) && Math.abs(seasonDays) < 0.5)
    return `${title} changes this way very little.`;
  const t = daysText(Math.abs(seasonDays), { approx });
  if (mode === "ship") {
    return seasonDays > 0
      ? `${title} adds about ${t} to a calm sea (${cause}).`
      : `The winds of ${season} save about ${t} against a calm sea.`;
  }
  return seasonDays > 0
    ? `${title} adds about ${t} to this way${cause ? ` (${cause})` : ""}.`
    : `${title} makes it about ${t} quicker.`;
}

export interface SeasonReport {
  /** The time in each season as shown, or null where there is no way. */
  shown: Record<Season, number | null>;
  /** The sentence that compares them. */
  note: string;
}

/** The trip in all four seasons and one sentence on how they compare (the edges are cached by season). */
export function seasonReport(w: TravelWorld, input: PlanInput, route: Route): SeasonReport {
  const shown = {} as Record<Season, number | null>;
  const raw: Partial<Record<Season, number>> = {};
  let slowest: Season | null = null;
  let quickest: Season | null = null;
  for (const season of SEASONS) {
    const r = season === route.season ? route : planRoute(w, { ...input, season }, true);
    shown[season] = r.ok ? r.shownDays : null;
    if (!r.ok) continue;
    raw[season] = r.days;
    if (slowest === null || r.days > raw[slowest]!) slowest = season;
    if (quickest === null || r.days < raw[quickest]!) quickest = season;
  }
  const title = SEASON_TITLES[route.season];
  const closed = SEASONS.filter((s) => shown[s] === null);
  const closedNote =
    closed.length > 0 ? ` No way in ${closed.join(" or ")} (the sea is frozen).` : "";
  if (input.mode === "magic" || slowest === null || quickest === null)
    return { shown, note: route.seasonNote };
  const hi = shown[slowest]!;
  const lo = shown[quickest]!;
  const diff = (a: number, b: number) => daysText(Math.abs(a - b), { approx: route.approx });
  if (hi - lo < Math.max(0.5, 0.05 * lo) && closed.length === 0)
    return {
      shown,
      note: `The season makes little difference to this trip: the four are within ${diff(hi, lo)}.`,
    };
  const mine = shown[route.season]!;
  const why = route.seasonCause ? `: ${causeSentence(route.seasonCause, input.mode)}` : "";
  let note: string;
  if (mine >= hi) {
    note = `${title} is the slowest season for this trip (${diff(mine, lo)} more than ${quickest})${why}.`;
  } else if (mine <= lo) {
    note = `${title} is the quickest season for this trip (${diff(hi, mine)} less than ${slowest}).`;
  } else {
    note = `${title} takes ${diff(mine, lo)} more than ${quickest} and ${diff(hi, mine)} less than ${slowest}${why}.`;
  }
  return { shown, note: note + closedNote };
}

function causeSentence(cause: string, mode: TravelMode): string {
  if (mode === "ship") return cause === "sea ice" ? "sea ice slows the ships" : cause;
  return `${cause} slows the way`;
}

/** The compass word for the direction from one point to another ("north-east"). */
export function compassWord(from: Vec3, to: Vec3): string {
  const east = normalise(cross([0, 1, 0], from));
  const north = cross(from, east);
  const x = dot(to, east);
  const y = dot(to, north);
  const a = (Math.atan2(x, y) * 180) / Math.PI;
  const names = [
    "north",
    "north-east",
    "east",
    "south-east",
    "south",
    "south-west",
    "west",
    "north-west",
  ];
  return names[Math.round(((a + 360) % 360) / 45) % 8]!;
}

/**
 * Moves a point that was clicked in the sea to the nearest bit of land within two cells (for a
 * walker or rider), so a click near the coast is not "in the sea". Returns the point and whether it moved.
 */
export function snapToShore(
  w: TravelWorld,
  at: Vec3,
  mode: TravelMode,
): { at: Vec3; moved: boolean } {
  if (mode === "ship" || mode === "magic") return { at, moved: false };
  const c = w.cellAt(at);
  if (c < 0) return { at, moved: false };
  const g = w.grid;
  const isLand = (i: number): boolean =>
    w.height[i]! > w.seaLevelM && !w.lake[i] && w.biome[i] !== OCEAN;
  if (isLand(c) || w.lake[c]) return { at, moved: false };
  let ring = [c];
  const seen = new Set<number>(ring);
  for (let depth = 0; depth < 2; depth++) {
    const next: number[] = [];
    let best = -1;
    let bestD = Infinity;
    for (const i of ring) {
      for (let k = 0; k < 8; k++) {
        const j = g.nbr8[i * 8 + k]!;
        if (j === i || seen.has(j)) continue;
        seen.add(j);
        next.push(j);
        if (!isLand(j)) continue;
        const d = angleBetween([g.x[j]!, g.y[j]!, g.z[j]!], at);
        if (d < bestD) {
          bestD = d;
          best = j;
        }
      }
    }
    if (best >= 0) return { at: [g.x[best]!, g.y[best]!, g.z[best]!], moved: true };
    ring = next;
  }
  return { at, moved: false };
}

/** The width of a cell of a map in km (the mean on the surface). */
export const cellKmOf = (w: TravelWorld): number =>
  isLocalGrid(w.grid) ? w.grid.cellKm : w.radiusKm * w.grid.cellWidth;

/** Whether a place has water beside it, so a ship can use it. */
export function isPort(w: TravelWorld, position: Vec3): boolean {
  const c = w.cellAt(position);
  if (c < 0) return false;
  const d = derive(w);
  return waterCellNear(w, d, c, position) >= 0;
}

/** The kilometres between two points of the map, along the surface. */
export const kmBetween = (w: TravelWorld, a: Vec3, b: Vec3): number => km3(a, b, w.radiusKm);
