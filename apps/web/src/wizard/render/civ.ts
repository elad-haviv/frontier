/**
 * The Civilisations layer's colours: which map of the simulation is shown (states, population,
 * cultures, religions), at which of the six moments (the five keyframes and the present), the
 * colour of each owner, and the population ramp. Pure: no DOM.
 *
 * Owners (a state, a culture, a religion) are coloured from a small palette. A colour is chosen
 * from the owner's key (its feature id), so it is the same on every run and every time it is drawn,
 * and then moved to the nearest palette entry that no neighbour of the owner uses, so two states
 * that touch never share a colour. When there are no more owners than palette entries, each owner
 * gets an entry of its own, so no two on the map share a colour.
 */
import type { Grid, Raster } from "../core/grid.ts";
import { hashString } from "../core/util.ts";
import { KEYFRAMES } from "../stages/civ/types.ts";

export type Rgb = [number, number, number];

export const CIV_MAPS = ["states", "population", "cultures", "religions"] as const;
export type CivMap = (typeof CIV_MAPS)[number];

export const CIV_MAP_TITLES: Record<CivMap, string> = {
  states: "States",
  population: "Population",
  cultures: "Cultures",
  religions: "Religions",
};

const BASE_LAYER: Record<CivMap, string> = {
  states: "civilisations.state",
  population: "civilisations.population",
  cultures: "civilisations.culture",
  religions: "civilisations.religion",
};

/** The moments of the time control: the five keyframes (0..4) and the present (5). */
export const TIME_STEPS = KEYFRAMES + 1;
export const PRESENT_STEP = KEYFRAMES;

/** The raster that shows a map at a moment (0..4 a keyframe, 5 and anything above the present). */
export function civLayer(map: CivMap, step: number): string {
  const s = Math.max(0, Math.min(PRESENT_STEP, Math.round(step)));
  return s >= PRESENT_STEP ? BASE_LAYER[map] : `${BASE_LAYER[map]}.kf${s + 1}`;
}

/** The raster of owners behind a kind of feature, which a picked place is highlighted by. */
export const OWNER_LAYER: Record<string, CivMap | "people"> = {
  state: "states",
  culture: "cultures",
  religion: "religions",
  people: "people",
};

export function ownerLayer(kind: string, step: number): string | null {
  if (kind === "people") return "civilisations.people";
  const map = OWNER_LAYER[kind];
  return map && map !== "people" ? civLayer(map, step) : null;
}

// ---- Owner colours -----------------------------------------------------------------------------------

/** Fourteen colours that can be told apart on a grey ground, muted enough for paper and ink. */
export const OWNER_PALETTE: readonly Readonly<Rgb>[] = [
  [201, 88, 70],
  [80, 140, 204],
  [226, 176, 58],
  [88, 164, 104],
  [158, 100, 184],
  [54, 168, 170],
  [216, 118, 158],
  [142, 152, 56],
  [232, 134, 50],
  [112, 118, 204],
  [168, 118, 78],
  [118, 190, 78],
  [188, 74, 118],
  [198, 160, 118],
];

/**
 * A colour for every owner (1 and up) found in the rasters: from the hash of its key, then moved
 * to the nearest colour no touching owner has. The rasters are the maps of every moment, so an
 * owner keeps one colour through the whole history. `keyOf` gives the owner's stable key.
 */
export function ownerColours(
  grid: Grid,
  rasters: readonly (ArrayLike<number> | undefined)[],
  keyOf: (owner: number) => string,
): Map<number, Rgb> {
  const touch = new Map<number, Set<number>>();
  const seen = new Set<number>();
  for (const r of rasters) {
    if (!r) continue;
    for (let i = 0; i < grid.count; i++) {
      const a = r[i]!;
      if (a === 0) continue;
      seen.add(a);
      for (let k = 0; k < 4; k++) {
        const j = grid.nbr4[i * 4 + k]!;
        const b = r[j]!;
        if (j === i || b === 0 || b === a) continue;
        let s = touch.get(a);
        if (!s) touch.set(a, (s = new Set()));
        s.add(b);
      }
    }
  }
  const n = OWNER_PALETTE.length;
  const prefer = new Map<number, number>();
  for (const o of seen) prefer.set(o, hashString(keyOf(o)) % n);
  // The owners are coloured in the order of their keys, so the order never depends on the numbering.
  const order = [...seen].sort((a, b) => {
    const ka = keyOf(a);
    const kb = keyOf(b);
    return ka < kb ? -1 : ka > kb ? 1 : a - b;
  });
  const slot = new Map<number, number>();
  // With no more owners than colours, every owner has a colour of its own (neighbours or not).
  const unique = seen.size <= n;
  const used = new Set<number>();
  for (const o of order) {
    const taken = new Set<number>();
    if (unique) for (const u of used) taken.add(u);
    else
      for (const t of touch.get(o) ?? []) {
        const s = slot.get(t);
        if (s !== undefined) taken.add(s);
      }
    const want = prefer.get(o)!;
    let pick = want;
    for (let d = 0; d < n; d++) {
      const up = (want + d) % n;
      const down = (want - d + n) % n;
      if (!taken.has(up)) {
        pick = up;
        break;
      }
      if (!taken.has(down)) {
        pick = down;
        break;
      }
    }
    slot.set(o, pick);
    used.add(pick);
  }
  const out = new Map<number, Rgb>();
  for (const o of seen) {
    const c = OWNER_PALETTE[slot.get(o)!]!;
    out.set(o, [c[0], c[1], c[2]]);
  }
  return out;
}

// ---- Population ------------------------------------------------------------------------------------

/**
 * People per square kilometre at the legend's marks: the stops of the ramp (0.5 times 2.6 to the
 * power of 0 to 5, rounded), so every mark is a colour the map really has. The last is "60 or more".
 */
export const POPULATION_MARKS = [0.5, 2, 5, 10, 25, 60] as const;
const POPULATION_STOPS: readonly (readonly [number, number, number, number])[] = [
  [0, 248, 226, 150],
  [1, 244, 196, 98],
  [2, 232, 142, 60],
  [3, 204, 84, 44],
  [4, 160, 42, 40],
  [5, 104, 22, 48],
];

/** The colour of a density: a ramp on the logarithm, so a hamlet's fields and a city's streets both show. */
export function populationRgb(perKm2: number, out: Rgb = [0, 0, 0]): Rgb {
  const t = Math.max(0, Math.min(5, Math.log(Math.max(perKm2, 1e-6) / 0.5) / Math.log(2.6)));
  let k = 1;
  while (k < POPULATION_STOPS.length - 1 && POPULATION_STOPS[k]![0] < t) k++;
  const a = POPULATION_STOPS[k - 1]!;
  const b = POPULATION_STOPS[k]!;
  const f = (t - a[0]) / (b[0] - a[0]);
  out[0] = a[1] + (b[1] - a[1]) * f;
  out[1] = a[2] + (b[2] - a[2]) * f;
  out[2] = a[3] + (b[3] - a[3]) * f;
  return out;
}

/** Below this density a cell counts as empty land. */
export const EMPTY_DENSITY = 0.05;

/** What the civ view is told: the map, the moment, the owners' colours and what to highlight. */
export interface CivViewOptions {
  map: CivMap;
  /** 0..4 a keyframe, 5 the present. */
  step: number;
  /** Colours of the owners of the shown map (states, cultures or religions). */
  colours?: ReadonlyMap<number, Rgb>;
  /** A picked place's territory: the layer of owners it is in and its number. Others are dimmed. */
  highlight?: { layer: string; index: number };
}

/** How a map is described in a sentence: "States in year −1,600". */
export function civTitle(map: CivMap, yearText: string): string {
  return `${CIV_MAP_TITLES[map]}, ${yearText}`;
}

export function rgbCss(c: readonly number[]): string {
  const h = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${h(c[0]!)}${h(c[1]!)}${h(c[2]!)}`;
}

/** The cells of each owner and their area share, for the legend's order. */
export function ownerCells(grid: Grid, raster: Raster): Map<number, number> {
  const out = new Map<number, number>();
  for (let i = 0; i < grid.count; i++) {
    const v = raster[i]!;
    if (v > 0) out.set(v, (out.get(v) ?? 0) + grid.area[i]!);
  }
  return out;
}
