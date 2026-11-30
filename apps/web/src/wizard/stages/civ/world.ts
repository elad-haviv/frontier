/**
 * The mutable state of one simulation run, and the small helpers every part of it shares: the
 * event log, unique names, great-circle distances between cells.
 */
import { type Grid } from "../../core/grid.ts";
import { type Rng, clamp, makeRng } from "../../core/util.ts";
import {
  type CivInput,
  ERA_CAP,
  type HistoryEvent,
  KEYFRAMES,
  type Keyframe,
  keyframeYears,
} from "./types.ts";
import {
  type SimCulture,
  type SimPeople,
  type SimReligion,
  type SimSettlement,
  type SimState,
} from "./types.ts";
import { Scratch } from "./spatial.ts";
import { type Terrain, buildTerrain } from "./terrain.ts";

export interface Sim {
  inp: CivInput;
  g: Grid;
  t: Terrain;
  rng: Rng;
  scratch: Scratch;
  years: number;
  /** The year now: -years at the start, 0 at the end. */
  year: number;
  ticks: number;
  stepsPerTick: number;
  dt: number;
  /** The technology ceiling of the era (0..1). */
  techCap: number;
  /** Km between settlements before another can be founded. */
  apartKm: number;
  settlementCap: number;
  // Demography.
  pop: Float32Array;
  K: Float32Array;
  /** Index + 1 of the people / culture living in the cell, 0 for nobody. */
  cp: Uint8Array;
  cc: Uint8Array;
  popList: number[];
  inList: Uint8Array;
  // Entities.
  peoples: SimPeople[];
  cultures: SimCulture[];
  religions: SimReligion[];
  states: SimState[];
  settlements: SimSettlement[];
  events: HistoryEvent[];
  taken: Set<string>;
  /** The largest dot product of each cell with any settlement ever founded (-2 none). */
  nearDot: Float32Array;
  /** The author's settlements not yet founded. */
  pendingForced: import("./types.ts").ForcedSite[];
  // Territory from the last tick.
  stateOf: Uint8Array;
  /** The settlement (index) whose catchment each cell is in, -1 none. */
  catchOf: Int32Array;
  statePop: Float64Array;
  stateCells: Int32Array;
  stateArea: Float64Array;
  /** Pairs of states that touch: key a * 256 + b (a < b) to the number of border cell pairs and a sample cell. */
  borders: Map<number, { count: number; cells: number[] }>;
  /** What the land of each state can feed (people). */
  stateCap: Float64Array;
  /** Contact between peoples (a * 16 + b). */
  contact: Set<number>;
  keyframes: Keyframe[];
  keyframeAt: Set<number>;
  tickIndex: number;
  /** Tech of each people at each tick (for dating roads). */
  techLog: number[][];
  warLog: Map<number, number>;
  anomalyDone: Set<number>;
  manualDone: Set<number>;
  seq: number;
}

export function makeSim(inp: CivInput, grid: Grid): Sim {
  const t = buildTerrain(inp);
  const cfg = inp.settings;
  const years = cfg.years;
  // Enough ticks for every keyframe to have a tick of its own, and about as many as ever for speed.
  const m = clamp(Math.round(years / 840), 2, 4);
  const ticks = (KEYFRAMES + 1) * m;
  const stepsPerTick = clamp(Math.round(years / ticks / 22), 1, 4);
  const dt = years / (ticks * stepsPerTick);
  const n = grid.count;
  // Settlements spread out so that the cap covers the land that can be lived on.
  let liveKm2 = 0;
  for (let i = 0; i < n; i++) {
    if (inp.score[i]! >= 0.12) liveKm2 += t.areaKm2[i]!;
  }
  const cap = Math.max(1, cfg.settlements);
  const apartKm = Math.max(80, 0.55 * Math.sqrt(Math.max(1, liveKm2) / cap));
  const sim: Sim = {
    inp,
    g: grid,
    t,
    rng: makeRng(inp.seed, "civilisations", "sim"),
    scratch: new Scratch(grid),
    years,
    year: -years,
    ticks,
    stepsPerTick,
    dt,
    techCap: clamp(ERA_CAP[cfg.era] + 0.18 * cfg.magic, 0.1, 1),
    apartKm,
    settlementCap: cap,
    pop: new Float32Array(n),
    K: new Float32Array(n),
    cp: new Uint8Array(n),
    cc: new Uint8Array(n),
    popList: [],
    inList: new Uint8Array(n),
    peoples: [],
    cultures: [],
    religions: [],
    states: [],
    settlements: [],
    events: [],
    taken: new Set(),
    nearDot: new Float32Array(n).fill(-2),
    pendingForced: [...(inp.forced ?? [])],
    stateOf: new Uint8Array(n),
    catchOf: new Int32Array(n).fill(-1),
    statePop: new Float64Array(256),
    stateCap: new Float64Array(256),
    stateCells: new Int32Array(256),
    stateArea: new Float64Array(256),
    borders: new Map(),
    contact: new Set(),
    keyframes: [],
    keyframeAt: new Set(),
    tickIndex: 0,
    techLog: [],
    warLog: new Map(),
    anomalyDone: new Set(),
    manualDone: new Set(),
    seq: 0,
  };
  // Each keyframe is taken at the end of the tick nearest its year (never two on one tick).
  const tickYears = years / ticks;
  let last = -1;
  for (const y of keyframeYears(years)) {
    const tick = clamp(Math.round((y + years) / tickYears) - 1, last + 1, ticks - 2);
    sim.keyframeAt.add(tick);
    last = tick;
  }
  return sim;
}

/**
 * A random source for one decision, keyed by what is deciding and the tick (not by how many
 * numbers were drawn before): the same state in the same tick makes the same choice however many
 * other places the world has, so a coarse run and a fine one tell much the same story.
 */
export function keyed(s: Sim, ...salts: (string | number)[]): Rng {
  return makeRng(s.inp.seed, "civ", s.tickIndex, ...salts);
}

/** Records an event in the history. The list is sorted by year at the end of the run. */
export function emit(
  s: Sim,
  e: Partial<HistoryEvent> & Pick<HistoryEvent, "type" | "title" | "text" | "year">,
): HistoryEvent {
  const ev: HistoryEvent = {
    seq: s.seq++,
    kind: "event",
    importance: 1,
    cell: null,
    path: null,
    states: [],
    settlements: [],
    cultures: [],
    religions: [],
    peoples: [],
    pinned: false,
    source: "simulation",
    ...e,
  };
  s.events.push(ev);
  return ev;
}

/** Km between two cells (great circle). */
export function kmBetween(s: Sim, a: number, b: number): number {
  const g = s.g;
  const d = g.x[a]! * g.x[b]! + g.y[a]! * g.y[b]! + g.z[a]! * g.z[b]!;
  return Math.acos(clamp(d, -1, 1)) * s.inp.radiusKm;
}

/** The year as words for event text: "year 340 of the history" is not nice, so "340 years before the present". */
export function yearWords(year: number): string {
  return year >= 0
    ? "the present"
    : `${Math.round(-year).toLocaleString("en")} years before the present`;
}

export const techOf = (s: Sim, people: number): number => s.peoples[people]?.tech ?? 0;

export const aliveSettlements = (s: Sim): SimSettlement[] =>
  s.settlements.filter((x) => x.died === null);

export const aliveStates = (s: Sim): SimState[] => s.states.filter((x) => x.fell === null);
