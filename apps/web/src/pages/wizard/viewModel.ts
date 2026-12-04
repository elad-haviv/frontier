/**
 * The screen's pure logic, kept out of the components so it can be tested without a browser:
 * which layer a stage shows, why a layer is unavailable, the months, and the status words.
 */
import {
  ICE_AGE_COOLING_C,
  iceSeaEquivalentM,
  landIce,
  snowShare,
} from "../../wizard/stages/ice.ts";
import {
  AIRLESS_VIEWS,
  AIRLESS_VIEW_TITLES,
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
  plates: "plates",
  height: "height",
  climate: "temperature",
  water: "water",
  erosion: "erosion",
  biomes: "biomes",
  resources: "resources",
  life: "life",
  civilisations: "civ",
};

/**
 * The layer a stage shows when it is picked in the pipeline, so the author sees what it made.
 * Landmarks make places: the satellite picture, with the Places overlay on.
 */
export const PICK_VIEW: Partial<Record<StageId, ViewId>> = {
  ...STAGE_VIEW,
  landmarks: "satellite",
};

/** The stages that make places, which the map shows as pins when they are picked. */
export const PICK_SHOWS_PLACES: ReadonlySet<StageId> = new Set<StageId>([
  "landmarks",
  "civilisations",
]);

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

/** The letters under the month control's track, January to December. */
export const MONTH_INITIALS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"] as const;

export const monthOf = (v: MonthValue): number | "year" => (v === 0 ? "year" : v);
export const monthLabel = (v: MonthValue, long = false): string =>
  v === 0 ? "Year" : long ? MONTH_NAMES[v - 1]! : MONTH_NAMES[v - 1]!.slice(0, 3);

/** The next month, going round; "Year" is left out so playing cycles January to December. */
export function stepMonth(v: MonthValue, by: 1 | -1): MonthValue {
  if (v === 0) return by === 1 ? 1 : 12;
  return ((v - 1 + by + 12) % 12) + 1;
}

/** A status as a row shows it: the stages' own, and "off" for the optional stage that is left out. */
export type RowStatus = StageStatus | "off";

export const STATUS_WORDS: Record<RowStatus, string> = {
  off: "Off (optional)",
  empty: "Empty",
  generated: "Generated",
  edited: "Edited by hand",
  stale: "Out of date",
  locked: "Locked",
};

/** A short explanation of each status, for a tooltip and the key. */
export const STATUS_HELP: Record<RowStatus, string> = {
  off: "Optional, and left out of this world. Turn it on in its own panel.",
  empty: "Not run yet.",
  generated: "Run, and up to date.",
  edited: "Up to date, with changes made by hand.",
  stale: "Something it depends on changed since it ran.",
  locked: "Frozen: running everything leaves it alone.",
};

/** A few words under a stage's title where the title alone promises too much. */
export const STAGE_SUB: Partial<Record<StageId, string>> = {
  plates: "Optional: leave it out and the world is built without plates.",
};

export interface LayerChoice {
  id: ViewId;
  title: string;
  /** Where the switcher puts it, when the world has its own groups (a moon's surface). */
  group?: string;
  /** Why it cannot be shown yet, or null when it can. */
  disabled: string | null;
}

/** The layers in three groups, as the switcher draws them (the keys follow the order of VIEWS). */
export const LAYER_GROUPS: readonly { title: string; ids: readonly ViewId[] }[] = [
  { title: "Ground", ids: ["satellite", "crust", "plates", "height", "erosion"] },
  { title: "Air and water", ids: ["temperature", "precipitation", "wind", "water", "ice"] },
  { title: "Life and use", ids: ["biomes", "resources", "life", "civ"] },
];

/** The choices split into the groups, in the groups' order; a layer in no group goes in the last. */
export function groupLayers(
  choices: readonly LayerChoice[],
): { title: string; items: LayerChoice[] }[] {
  if (choices.some((c) => c.group)) {
    const titles = [...new Set(choices.map((c) => c.group ?? "Layers"))];
    return titles.map((t) => ({
      title: t,
      items: choices.filter((c) => (c.group ?? "Layers") === t),
    }));
  }
  const placed = new Set<ViewId>(LAYER_GROUPS.flatMap((g) => g.ids));
  return LAYER_GROUPS.map((g, k) => ({
    title: g.title,
    items: [
      ...g.ids.flatMap((id) => choices.filter((c) => c.id === id)),
      ...(k === LAYER_GROUPS.length - 1 ? choices.filter((c) => !placed.has(c.id)) : []),
    ],
  })).filter((g) => g.items.length > 0);
}

/** The key of the layer at this place in the list: 1 to 9, then 0, then Shift+1, Shift+2 and Shift+3 for the eleventh to thirteenth. */
export const layerKeyText = (index: number): string =>
  index < 9 ? String(index + 1) : index === 9 ? "0" : `Shift+${index - 9}`;

/** The layer switcher's buttons, in order, with the reason for each that has no data yet. */
export function layerChoices(
  world: RenderWorld,
  stages: readonly StageRow[],
  platesOff = false,
): LayerChoice[] {
  return VIEWS.map((v) => {
    if (v.id === "plates" && platesOff)
      return {
        id: v.id,
        title: v.title,
        disabled: "Tectonic plates are off. Turn them on in stage 2.",
      };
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

/**
 * The layers a moon's surface has, under its own names and groups (the rest are for a world with
 * air and water): Satellite, Ground and Height, then Heat and cold.
 */
export function moonChoices(choices: readonly LayerChoice[]): LayerChoice[] {
  return AIRLESS_VIEWS.flatMap((id) => {
    const c = choices.find((x) => x.id === id);
    if (!c) return [];
    return [
      {
        ...c,
        title: AIRLESS_VIEW_TITLES[id] ?? c.title,
        group: id === "temperature" ? "Heat" : "Ground",
      },
    ];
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

/**
 * What the ice would hold back with no ice age, from the same frame: the climate's own rule
 * (`landIce`) run again on the temperatures warmed by the ice age's cooling. Null when the months
 * of the climate are not in the frame. An approximation: the rain is taken as it is now.
 */
export function iceWithoutIceAgeM(
  frame: Frame | null,
  seaLevelM: number,
  iceAge: number,
): number | null {
  const h = frame?.rasters["height.v0"];
  if (!frame || !h) return null;
  const grid = makeGrid(frame.n);
  const temps: ArrayLike<number>[] = [];
  const rains: ArrayLike<number>[] = [];
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, "0");
    const t = frame.rasters[`climate.temp.${mm}`];
    const p = frame.rasters[`climate.precip.${mm}`];
    if (!t || !p) return null;
    temps.push(t);
    rains.push(p);
  }
  const cool = ICE_AGE_COOLING_C * Math.max(0, Math.min(1, iceAge));
  const land = new Uint8Array(grid.count);
  const sea = new Uint8Array(grid.count);
  const tempMax = new Float32Array(grid.count);
  const snowMm = new Float32Array(grid.count);
  for (let i = 0; i < grid.count; i++) {
    land[i] = h[i]! > seaLevelM ? 1 : 0;
    sea[i] = land[i] ? 0 : 1;
    let max = -Infinity;
    let snow = 0;
    for (let m = 0; m < 12; m++) {
      const t = temps[m]![i]! + cool;
      if (t > max) max = t;
      snow += rains[m]![i]! * snowShare(t);
    }
    tempMax[i] = max;
    snowMm[i] = snow;
  }
  return iceSeaEquivalentM(grid, landIce({ grid, land, tempMax, snowMm }), sea);
}

/** The ice's figures for the Climate controls: what it holds, and what the ice age adds to that. */
export function iceFigures(
  frame: Frame | null,
  seaLevelM: number,
  iceAge: number,
): { holds: number; extra: number } | null {
  const holds = iceHoldsM(frame, seaLevelM);
  if (holds === null) return null;
  if (iceAge <= 0) return { holds, extra: 0 };
  const base = iceWithoutIceAgeM(frame, seaLevelM, iceAge);
  return { holds, extra: base === null ? 0 : Math.max(0, holds - base) };
}

/**
 * The stages above the picked one that are out of date or were never run, in order: what has to
 * run first for the picked stage to be made from the world as it is now. Locked stages are left
 * alone.
 */
export function staleChain(stages: readonly StageRow[], selected: StageId): StageRow[] {
  const by = new Map(stages.map((s) => [s.id, s]));
  const above = new Set<StageId>();
  const walk = (id: StageId): void => {
    for (const d of by.get(id)?.deps ?? []) {
      if (above.has(d)) continue;
      above.add(d);
      walk(d);
    }
  };
  walk(selected);
  return stages.filter(
    (s) =>
      above.has(s.id) &&
      s.built &&
      !s.locked &&
      !(s.off && !s.hasOutputs) &&
      (s.status === "stale" || !s.hasOutputs),
  );
}

/** "Run Climate → Erosion (3)": what the primary button says for a chain of out-of-date stages. */
export function chainLabel(chain: readonly StageRow[], picked: StageRow): string {
  const first = chain[0];
  return first
    ? `Run ${first.title} → ${picked.title} (${chain.length + 1})`
    : `Run ${picked.title}`;
}
