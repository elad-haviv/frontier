/**
 * The screen's pure logic, kept out of the components so it can be tested without a browser:
 * which layer a stage shows, why a layer is unavailable, the months, and the status words.
 */
import { iceSeaEquivalentM } from "../../wizard/stages/ice.ts";
import {
  type RenderWorld,
  type StageId,
  type StageStatus,
  type ViewId,
  VIEWS,
  makeGrid,
  stageOfLayer,
  viewHasData,
} from "../../wizard/index.ts";
import type { Frame, StageRow } from "../../wizard/engine/index.ts";

/** The layer that shows a stage's own result, for the before/after comparison. */
export const STAGE_VIEW: Partial<Record<StageId, ViewId>> = {
  crust: "crust",
  height: "height",
  climate: "temperature",
  water: "water",
  erosion: "erosion",
  biomes: "biomes",
  resources: "resources",
};

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** The month control's value: 0 is the whole year, 1 to 12 are the months. */
export type MonthValue = number;

export const monthOf = (v: MonthValue): number | "year" => (v === 0 ? "year" : v);
export const monthLabel = (v: MonthValue, long = false): string =>
  v === 0 ? "Year" : long ? MONTH_NAMES[v - 1]! : MONTH_NAMES[v - 1]!.slice(0, 3);

/** The next month, going round; "Year" is left out so playing cycles January to December. */
export function stepMonth(v: MonthValue, by: 1 | -1): MonthValue {
  if (v === 0) return by === 1 ? 1 : 12;
  return ((v - 1 + by + 12) % 12) + 1;
}

export const STATUS_WORDS: Record<StageStatus, string> = {
  empty: "Empty",
  generated: "Generated",
  edited: "Edited by hand",
  stale: "Out of date",
  locked: "Locked",
};

/** A short explanation of each status, for a tooltip and the key. */
export const STATUS_HELP: Record<StageStatus, string> = {
  empty: "Not run yet.",
  generated: "Run, and up to date.",
  edited: "Up to date, with changes made by hand.",
  stale: "Something it depends on changed since it ran.",
  locked: "Frozen: running everything leaves it alone.",
};

/** A few words under a stage's title where the title alone promises too much. */
export const STAGE_SUB: Partial<Record<StageId, string>> = {
  civilisations: "Settlement sites for now",
};

export interface LayerChoice {
  id: ViewId;
  title: string;
  /** Why it cannot be shown yet, or null when it can. */
  disabled: string | null;
}

/** The layer switcher's buttons, in order, with the reason for each that has no data yet. */
export function layerChoices(world: RenderWorld, stages: readonly StageRow[]): LayerChoice[] {
  return VIEWS.map((v) => {
    if (viewHasData(v, world)) return { id: v.id, title: v.title, disabled: null };
    const owners = [...new Set(v.needs.map((l) => stageOfLayer(l)).filter((s) => !!s))];
    const names = owners.map((o) => stages.find((s) => s.id === o)?.title ?? o).join(" or ");
    return {
      id: v.id,
      title: v.title,
      disabled: names ? `Run ${names} first.` : "Nothing to show yet.",
    };
  });
}

/** What to say about the world's state in one line, for the pipeline panel. */
export function staleCount(stages: readonly StageRow[]): number {
  return stages.filter((s) => s.built && s.status === "stale").length;
}

export const builtCount = (stages: readonly StageRow[]): number =>
  stages.filter((s) => s.built && s.hasOutputs).length;

/** Sea level handle's range, in metres, as in the spec's mock-up. */
export const SEA_MIN = -600;
export const SEA_MAX = 600;
export const SEA_STEP = 10;

export const clampSea = (m: number): number =>
  Math.max(SEA_MIN, Math.min(SEA_MAX, Math.round(m / SEA_STEP) * SEA_STEP));

/** "+120 m", "0 m", "−60 m" (a real minus sign). */
export const seaText = (m: number): string => `${m > 0 ? "+" : m < 0 ? "−" : ""}${Math.abs(m)} m`;

/**
 * The metres of sea level the ice of a frame holds back (its volume spread over the sea), or null
 * when the climate has not been built.
 */
export function iceHoldsM(frame: Frame | null, seaLevelM: number): number | null {
  const thick = frame?.rasters["climate.ice.thickness"];
  const h = frame?.rasters["height.v0"];
  if (!frame || !thick || !h) return null;
  const sea = new Uint8Array(h.length);
  for (let i = 0; i < h.length; i++) sea[i] = h[i]! <= seaLevelM ? 1 : 0;
  return iceSeaEquivalentM(makeGrid(frame.n), thick, sea);
}
