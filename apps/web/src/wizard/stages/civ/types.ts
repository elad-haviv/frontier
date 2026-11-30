/**
 * Types of the civilisations simulation (stage 11). The simulation is a pure function of plain
 * rasters and settings (see `sim.ts`), so it can be tested without the pipeline. Everything here
 * is indices into the simulation's own arrays; `features.ts` turns it into features with ids.
 */
import { type Grid } from "../../core/grid.ts";
import { type Vec3 } from "../../core/util.ts";
import { type CivEra, type CivilisationSettings, type WorldEvent } from "../../core/worldState.ts";

export type CivSettings = CivilisationSettings;

/** The technology (0..1) each era ends at: the ceiling of the world's progress. */
export const ERA_CAP: Record<CivEra, number> = {
  tribal: 0.22,
  bronze: 0.4,
  iron: 0.55,
  medieval: 0.75,
  renaissance: 0.95,
};

/** Number of keyframes before the present that the simulation keeps rasters for. */
export const KEYFRAMES = 12;

/** How far into the history the first keyframe is (a share of the years): near the start. */
const FIRST_KEYFRAME_SHARE = 0.03;

/**
 * The years (0 is the present, the past is negative) of keyframes 1..KEYFRAMES: the first a little
 * after the history begins, then even steps, the last one a step before the present.
 */
export function keyframeYears(years: number): number[] {
  const out: number[] = [];
  const first = years * FIRST_KEYFRAME_SHARE;
  const step = (years - first) / KEYFRAMES;
  for (let k = 0; k < KEYFRAMES; k++) out.push(Math.round(-years + first + step * k));
  return out;
}

export type StateType = "tribe" | "city-state" | "kingdom" | "empire" | "theocracy";
export type SettlementSize = "hamlet" | "town" | "city" | "capital";
export type ReligionStructure = "animism" | "ancestor" | "pantheon" | "monotheism";

/** Pop at which a settlement counts as a town and as a city. */
export const TOWN_POP = 1500;
export const CITY_POP = 8000;
/**
 * A town is at least this share of the biggest place, a city this share: with the rank-size rule
 * of `settle.ts` that makes about half the places hamlets, a third towns, and a few cities.
 */
export const TOWN_SHARE = 0.015;
export const CITY_SHARE = 0.07;

export interface ForcedSite {
  /** The feature id the settlement keeps (the author's own, or a locked one). */
  id: string;
  cell: number;
  source: "user" | "edit" | "lock";
}

/** A food map: all 0..1 per cell. */
export interface FoodMaps {
  crops: Float32Array;
  pasture: Float32Array;
  habit: Float32Array;
}

export interface LandmarkSite {
  id: string;
  kind: string;
  position: Vec3;
  name?: string;
}

/** What the simulation reads. */
export interface CivInput {
  grid: Grid;
  seed: number;
  radiusKm: number;
  seaLevelM: number;
  settings: CivSettings;
  height: Float32Array;
  tempMean: Float32Array;
  precip: Float32Array;
  biome: Uint8Array;
  river: Uint8Array;
  lake: Uint8Array;
  food: FoodMaps;
  /** How well each cell suits a settlement, 0..1 (`scoreSites`), and why. */
  score: Float32Array;
  reasons: string[][];
  /** Resource maps in percent, where the resources stage has run. */
  resources?: Partial<
    Record<
      "fertile" | "water" | "metals" | "coal" | "salt" | "stone" | "timber" | "fish" | "game",
      Uint8Array
    >
  >;
  landmarks?: LandmarkSite[];
  /** Manual or world events the simulation takes in (invasion, plague, famine, meteor-impact). */
  worldEvents?: WorldEvent[];
  forced?: ForcedSite[];
  /** True when the stage should say that no one lives here (used by callers, kept for tests). */
  mythMode?: boolean;
}

export interface SimSettlement {
  idx: number;
  cell: number;
  born: number;
  died: number | null;
  people: number;
  culture: number;
  religion: number;
  state: number;
  /** Urban population now. */
  pop: number;
  peak: number;
  port: boolean;
  score: number;
  reasons: string;
  name: string;
  forcedId: string | null;
  forcedSource: ForcedSite["source"] | null;
  /** Trade goods this place has in surplus. */
  goods: string[];
  /** Population at each keyframe and at the end (null before it was founded). */
  growth: (number | null)[];
  /** The rank (1 = most populous) at the end. */
  rank: number;
  /** The year it first counted as a town / a city, or null. */
  townAt: number | null;
  cityAt: number | null;
}

export interface SimPeople {
  idx: number;
  name: string;
  flavour: number;
  home: number;
  tech: number;
  race: string;
  culture: number;
  pop: number;
}

export interface SimCulture {
  idx: number;
  name: string;
  parent: number;
  born: number;
  ended: number | null;
  people: number;
  flavour: number;
  shifts: [string, string][];
  core: number;
  traits: string[];
  lastSplit: number;
}

export interface SimReligion {
  idx: number;
  name: string;
  parent: number;
  born: number;
  ended: number | null;
  structure: ReligionStructure;
  domains: string[];
  origin: number;
  holyCell: number;
  holyLandmark: string | null;
  deity: string;
  /** What it grew from (a meteor impact, a mountain...). */
  anomaly: string | null;
  lastSplit: number;
}

export interface SimState {
  idx: number;
  name: string;
  people: number;
  born: number;
  fell: number | null;
  capital: number;
  /** The capital's name (a city-state is named after it). */
  capitalName: string;
  type: StateType;
  religion: number;
  suzerain: number;
  parent: number;
  /** The ids of those it conquered or split from, for the rule tree. */
  cultureOfCapital: number;
  lastWar: number;
  peakCells: number;
  /** Cells the state held when it fell. */
  lastCells: Int32Array | null;
  leaderTitle: string;
  rulers: { name: string; from: number; dynasty: string }[];
  /** Why it ended. */
  fellHow: string | null;
}

export interface HistoryEvent {
  seq: number;
  year: number;
  type: string;
  /** What kind of feature it becomes: a point event, a battle point, or a path. */
  kind: "event" | "battle" | "campaign";
  importance: 1 | 2 | 3;
  title: string;
  text: string;
  cell: number | null;
  path: number[] | null;
  states: number[];
  settlements: number[];
  cultures: number[];
  religions: number[];
  peoples: number[];
  pinned: boolean;
  source: "simulation" | "manual";
}

export interface SimRoute {
  idx: number;
  a: number;
  b: number;
  kind: "road" | "sea-lane" | "portal";
  path: number[];
  km: number;
  cost: number;
  traffic: number;
  goods: string[];
  cls: 1 | 2 | 3;
  from: number;
  to: number | null;
  name: string;
}

export interface Keyframe {
  year: number;
  state: Uint8Array;
  culture: Uint8Array;
  religion: Uint8Array;
  population: Float32Array;
}

export interface CivResult {
  peoples: SimPeople[];
  cultures: SimCulture[];
  religions: SimReligion[];
  states: SimState[];
  settlements: SimSettlement[];
  routes: SimRoute[];
  events: HistoryEvent[];
  keyframes: Keyframe[];
  /** The present, per cell (index = value, 0 = none). */
  state: Uint8Array;
  culture: Uint8Array;
  religion: Uint8Array;
  people: Uint8Array;
  /** People per square kilometre. */
  population: Float32Array;
  /** What the land could feed at the end, people per square kilometre. */
  capacity: Float32Array;
  road: Uint8Array;
  /** The cells each state held when it fell, by state idx (alive states are in `state`). */
  totalPop: number;
  years: number;
}
