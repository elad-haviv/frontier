/**
 * Colour ramps and legends for every World Wizard view. Pure functions from a value (metres,
 * degrees, millimetres, ...) to an RGB triple, so the map and its legend can never disagree: the
 * legend colours are produced by calling the very same ramp at the labelled values.
 *
 * Every ramp function takes an optional `out` triple to write into, so painting a whole raster
 * allocates nothing.
 */
import { BIOMES, BIOME_KINDS } from "@frontier/schema";
import { LIFE_MAPS, SPECIES_RGB, type SpeciesKind, isRangeLayer } from "../stages/lifeIds.ts";
import { RESOURCE_NAMES, type ResourceId } from "../stages/resourceIds.ts";
import {
  type CivMap,
  OWNER_PALETTE,
  POPULATION_MARKS,
  civTitle,
  populationRgb,
  rgbCss,
} from "./civ.ts";

export type Rgb = [number, number, number];
/** One ramp stop: value, then red, green, blue (0..255). */
type Stop = readonly [number, number, number, number];

/** What a cell with no data is painted. */
export const NO_DATA: Readonly<Rgb> = [58, 61, 66];

/** Walks a sorted list of stops and blends between the two around `v` (clamped at the ends). */
export function rampInto(stops: readonly Stop[], v: number, out: Rgb): Rgb {
  if (!(v === v)) {
    out[0] = NO_DATA[0];
    out[1] = NO_DATA[1];
    out[2] = NO_DATA[2];
    return out;
  }
  const first = stops[0]!;
  if (v <= first[0]) {
    out[0] = first[1];
    out[1] = first[2];
    out[2] = first[3];
    return out;
  }
  const last = stops[stops.length - 1]!;
  if (v >= last[0]) {
    out[0] = last[1];
    out[1] = last[2];
    out[2] = last[3];
    return out;
  }
  let k = 1;
  while (stops[k]![0] < v) k++;
  const a = stops[k - 1]!;
  const b = stops[k]!;
  const t = (v - a[0]) / (b[0] - a[0]);
  out[0] = a[1] + (b[1] - a[1]) * t;
  out[1] = a[2] + (b[2] - a[2]) * t;
  out[2] = a[3] + (b[3] - a[3]) * t;
  return out;
}

/** "#rrggbb" for a triple. */
export function rgbHex(c: readonly number[]): string {
  const h = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${h(c[0]!)}${h(c[1]!)}${h(c[2]!)}`;
}

/** The triple for "#rrggbb". */
export function hexRgb(hex: string): Rgb {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

// ---- Height (hypsometric) -------------------------------------------------------------------------

/** Metres relative to sea level. Sea: deep navy to pale shelf. Land: green, tan, brown, snow. */
const HEIGHT_STOPS: readonly Stop[] = [
  [-8000, 8, 22, 52],
  [-4000, 16, 44, 88],
  [-1000, 40, 92, 140],
  [-200, 86, 152, 190],
  [-1, 120, 180, 205],
  [1, 92, 140, 84],
  [300, 124, 160, 88],
  [800, 176, 172, 104],
  [1500, 182, 146, 98],
  [2500, 138, 108, 86],
  [4000, 160, 150, 146],
  [5500, 244, 244, 244],
];
/** The hypsometric colour of a height in metres above (+) or below (-) sea level. */
export const heightRgb = (relM: number, out: Rgb = [0, 0, 0]): Rgb =>
  rampInto(HEIGHT_STOPS, relM, out);

/** Satellite ocean: by depth in metres below sea level (negative), teal shallows to dark deeps. */
const OCEAN_STOPS: readonly Stop[] = [
  [-7000, 6, 18, 44],
  [-4000, 12, 36, 76],
  [-1500, 22, 62, 110],
  [-300, 40, 100, 150],
  [-50, 70, 150, 180],
  [0, 98, 172, 186],
];
export const oceanRgb = (relM: number, out: Rgb = [0, 0, 0]): Rgb =>
  rampInto(OCEAN_STOPS, relM, out);

// ---- Temperature, precipitation, wind ----------------------------------------------------------------

const TEMP_STOPS: readonly Stop[] = [
  [-40, 90, 60, 160],
  [-30, 60, 90, 190],
  [-15, 90, 150, 220],
  [0, 200, 230, 240],
  [10, 150, 200, 120],
  [20, 240, 220, 110],
  [30, 225, 120, 60],
  [40, 160, 40, 40],
];
/** Degrees Celsius. */
export const tempRgb = (c: number, out: Rgb = [0, 0, 0]): Rgb => rampInto(TEMP_STOPS, c, out);

/** The most rain a ramp shows: a month's, and a year's. */
export const PRECIP_MAX_MONTH_MM = 300;
export const PRECIP_MAX_YEAR_MM = 3000;
const PRECIP_STOPS: readonly Stop[] = [
  [0, 226, 204, 150],
  [0.15, 190, 200, 140],
  [0.4, 90, 170, 150],
  [0.7, 40, 110, 150],
  [1, 24, 60, 120],
];
/**
 * Millimetres of rain: in one month by default, or in a year with `annual`. The ramp runs on the
 * square root so dry lands are still told apart.
 */
export function precipRgb(mm: number, annual = false, out: Rgb = [0, 0, 0]): Rgb {
  const max = annual ? PRECIP_MAX_YEAR_MM : PRECIP_MAX_MONTH_MM;
  return rampInto(PRECIP_STOPS, Math.sqrt(Math.max(0, mm) / max), out);
}

export const WIND_MAX_MS = 20;
const WIND_STOPS: readonly Stop[] = [
  [0, 236, 240, 232],
  [5, 160, 205, 190],
  [10, 70, 150, 170],
  [15, 70, 90, 160],
  [20, 70, 30, 110],
];
/** Wind speed in metres per second. */
export const windRgb = (ms: number, out: Rgb = [0, 0, 0]): Rgb => rampInto(WIND_STOPS, ms, out);

// ---- Crust ----------------------------------------------------------------------------------------

export const CRUST_LAND: Readonly<Rgb> = [196, 176, 140];
export const CRUST_SEA: Readonly<Rgb> = [38, 68, 100];
/** Continental or oceanic crust; `field` (0..1) lightens the continents toward their cores. */
export function crustRgb(continental: boolean, field: number, out: Rgb = [0, 0, 0]): Rgb {
  const t = continental ? 0.75 + 0.25 * Math.max(0, Math.min(1, field)) : 1;
  const base = continental ? CRUST_LAND : CRUST_SEA;
  out[0] = base[0] * t;
  out[1] = base[1] * t;
  out[2] = base[2] * t;
  return out;
}

// ---- Tectonic plates --------------------------------------------------------------------------------

/**
 * Twelve muted fills for the plates, chosen to stay clear of the four boundary-line hues (red,
 * violet, yellow, cyan) and the hotspot orange. A plate's fill is light over continental crust and
 * the same hue darker (30% lightness) over oceanic crust.
 */
export const PLATE_LAND_HEX = [
  "#c9b79c",
  "#a9c3a0",
  "#b5b0cf",
  "#d1a9a0",
  "#9fbcc4",
  "#cdbf8e",
  "#b7a5b8",
  "#a7b59a",
  "#c4a68b",
  "#9fb1c9",
  "#c3c0a6",
  "#b2a39a",
] as const;
/** The same colour at a given lightness (HSL), hue and saturation kept. */
function withLightness(c: Rgb, l: number): Rgb {
  const r = c[0] / 255;
  const g = c[1] / 255;
  const b = c[2] / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  const l0 = (mx + mn) / 2;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l0 - 1));
  let h = 0;
  if (d !== 0) {
    if (mx === r) h = ((((g - b) / d) % 6) + 6) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  const k = (1 - Math.abs(2 * l - 1)) * sat;
  const x = k * (1 - Math.abs((h % 2) - 1));
  const m = l - k / 2;
  const [r1, g1, b1] =
    h < 1
      ? [k, x, 0]
      : h < 2
        ? [x, k, 0]
        : h < 3
          ? [0, k, x]
          : h < 4
            ? [0, x, k]
            : h < 5
              ? [x, 0, k]
              : [k, 0, x];
  return [255 * (r1! + m), 255 * (g1! + m), 255 * (b1! + m)];
}
const PLATE_LAND: readonly Rgb[] = PLATE_LAND_HEX.map(hexRgb);
const PLATE_SEA: readonly Rgb[] = PLATE_LAND.map((c) => withLightness(c, 0.3));

/**
 * Which of the twelve fills each plate gets: greedy colouring over which plates touch, so two
 * neighbours never share one (while twelve are enough, which they are for a map of plates). Cached
 * per plate map.
 */
const slotCache = new WeakMap<Uint8Array, number[]>();
export function plateSlots(
  grid: { count: number; nbr4: ArrayLike<number> },
  plate: Uint8Array,
): number[] {
  const hit = slotCache.get(plate);
  if (hit) return hit;
  let top = 0;
  for (let i = 0; i < grid.count; i++) top = Math.max(top, plate[i]!);
  const touch: Set<number>[] = Array.from({ length: top + 1 }, () => new Set<number>());
  for (let i = 0; i < grid.count; i++) {
    const a = plate[i]!;
    for (let q = 0; q < 4; q++) {
      const b = plate[grid.nbr4[i * 4 + q]!]!;
      if (a !== b) {
        touch[a]!.add(b);
        touch[b]!.add(a);
      }
    }
  }
  const slot: number[] = new Array(top + 1).fill(-1);
  for (let p = 0; p <= top; p++) {
    const used = new Set<number>();
    for (const q of touch[p]!) if (slot[q]! >= 0) used.add(slot[q]!);
    let s = 0;
    while (used.has(s) && s < PLATE_LAND.length - 1) s++;
    slot[p] = s;
  }
  slotCache.set(plate, slot);
  return slot;
}

/** A plate's colour from its slot (see `plateSlots`): light over continental crust, dark over oceanic. */
export function plateRgb(slot: number, continental: boolean, out: Rgb = [0, 0, 0]): Rgb {
  const t = (continental ? PLATE_LAND : PLATE_SEA)[slot % PLATE_LAND.length]!;
  out[0] = t[0];
  out[1] = t[1];
  out[2] = t[2];
  return out;
}

/** The colour of each kind of plate boundary, and of a hotspot, on the map and in the key. */
export const BOUNDARY_RGB = {
  subduction: [224, 82, 58],
  collision: [176, 75, 209],
  rift: [242, 194, 48],
  transform: [51, 182, 201],
} as const satisfies Record<string, Rgb>;
export const HOTSPOT_RGB: Readonly<Rgb> = [255, 138, 0];

// ---- Biomes -----------------------------------------------------------------------------------------

/** The names of the biome kinds, in raster-index order. */
export const BIOME_NAMES: readonly string[] = BIOME_KINDS.map((k) => BIOMES[k].name);
/** The colour of each biome kind in the biome view: the map style colour the schema gives it. */
export const BIOME_RGB: readonly Rgb[] = BIOME_KINDS.map((k) => hexRgb(BIOMES[k].style.color));
/** The colour of each biome kind as seen from orbit (satellite view), in raster-index order. */
export const SAT_BIOME_RGB: readonly Rgb[] = [
  [20, 50, 90], // ocean
  [214, 200, 150], // coast
  [236, 242, 246], // ice
  [140, 142, 120], // tundra
  [58, 84, 64], // taiga
  [72, 110, 58], // forest
  [30, 86, 48], // jungle
  [150, 164, 86], // grassland
  [176, 160, 84], // savanna
  [150, 140, 92], // scrub
  [222, 196, 140], // desert-sand
  [170, 140, 108], // desert-rock
  [86, 116, 88], // wetland
  [128, 124, 114], // alpine
  [100, 90, 84], // wasteland
];

// ---- Water colours ---------------------------------------------------------------------------------

export const LAKE_FRESH: Readonly<Rgb> = [58, 116, 168];
export const LAKE_SALT: Readonly<Rgb> = [96, 150, 168];
export const ICE: Readonly<Rgb> = [226, 236, 244];
export const SNOW: Readonly<Rgb> = [246, 247, 249];
/** River colour by size class 1..4 in the water view, small and pale to large and strong. */
export const RIVER_RGB: readonly Rgb[] = [
  [0, 0, 0],
  [130, 180, 222],
  [90, 150, 210],
  [50, 110, 190],
  [24, 70, 160],
];

// ---- Ice, erosion, resources ----------------------------------------------------------------------

/** The ice view's colours: told apart by lightness and by a pattern (dots, hatching), not by tint alone. */
export const ICE_SHEET: Readonly<Rgb> = [255, 255, 255];
export const GLACIER: Readonly<Rgb> = [188, 215, 238];
/** Permanent land ice by thickness: thin glacier blue at the edge, thick white in the middle. */
const ICE_THICK_STOPS: readonly Stop[] = [
  [0, GLACIER[0], GLACIER[1], GLACIER[2]],
  [2500, ICE_SHEET[0], ICE_SHEET[1], ICE_SHEET[2]],
];
export const iceThicknessRgb = (m: number, out: Rgb = [0, 0, 0]): Rgb =>
  rampInto(ICE_THICK_STOPS, m, out);
/** Land with nothing on it in the ice view, and the snow laid over it (dotted on the map). */
export const BARE_LAND: Readonly<Rgb> = [125, 119, 108];
export const SEASONAL_SNOW: Readonly<Rgb> = [233, 228, 218];
/** Sea ice (hatched on the map). */
export const SEA_ICE: Readonly<Rgb> = [143, 184, 216];
/** The sea in the ice and erosion views: one flat dark colour, with no shallows glow. */
export const FLAT_SEA: Readonly<Rgb> = [27, 36, 51];

/**
 * Net change in metres: negative is rock taken away (warm), positive is silt laid down (green),
 * with a mid grey where nothing changed, so land that did not change is not read as snow.
 */
export const EROSION_RANGE_M = 300;
const EROSION_STOPS: readonly Stop[] = [
  [-1, 156, 63, 30],
  [-0.316, 212, 154, 114],
  [0, 125, 119, 108],
  [0.316, 143, 191, 154],
  [1, 47, 125, 91],
];
/** The colour of a net height change in metres (a square-root scale, so small changes show). */
export function erosionRgb(netM: number, out: Rgb = [0, 0, 0]): Rgb {
  const t = Math.sqrt(Math.min(1, Math.abs(netM) / EROSION_RANGE_M));
  return rampInto(EROSION_STOPS, netM < 0 ? -t : t, out);
}

/** The colour each resource is drawn in; the map fades from the ground to this as it gets likelier. */
export const RESOURCE_RGB: Record<ResourceId, Readonly<Rgb>> = {
  metals: [226, 128, 38],
  coal: [112, 70, 150],
  oil: [196, 60, 120],
  salt: [236, 244, 250],
  stone: [182, 170, 156],
  fertile: [112, 190, 70],
  timber: [30, 120, 62],
  fish: [64, 180, 200],
  water: [60, 130, 230],
  game: [214, 170, 60],
};

/** The colours of the Life layer's maps of the whole world (vegetation, people, crops, grazing). */
export const LIFE_RGB: Record<string, Readonly<Rgb>> = {
  "life.vegetation": [62, 168, 74],
  "life.habitability": [236, 168, 58],
  "life.crops": [196, 204, 52],
  "life.pasture": [128, 176, 96],
};
/** The colour of the sea where algae grow thick in the Life layer. */
export const ALGAE_RGB: Readonly<Rgb> = [47, 111, 143];

// ---- Legends ----------------------------------------------------------------------------------------

export const VIEW_IDS = [
  "satellite",
  "crust",
  "height",
  "temperature",
  "precipitation",
  "wind",
  "water",
  "biomes",
  "ice",
  "erosion",
  "resources",
  "life",
  "civ",
  "plates",
] as const;
export type ViewId = (typeof VIEW_IDS)[number];

export interface LegendContext {
  /** The planet's sea level, so a height legend can say "above sea level". */
  seaLevelM?: number;
  /** The month shown (1..12) or "year"; changes the precipitation scale. */
  month?: number | "year";
  /** Which resource the resources view shows. */
  resource?: ResourceId;
  /** The layer the Life view shows (`life.vegetation`, or a species' range), its name and colour. */
  life?: string;
  lifeName?: string;
  lifeRole?: SpeciesKind;
  /** The Civilisations view: the map, the moment in words, and the owners to list (name and colour). */
  civ?: { map: CivMap; when: string; entries?: readonly { label: string; colour: string }[] };
  /** The Plates view: the length of each kind of boundary in the frame (km) and how many hot spots there are. */
  plates?: { lengthKm: Partial<Record<keyof typeof BOUNDARY_RGB, number>>; hotspots: number };
}

export interface LegendStop {
  colour: string;
  label: string;
  /** Drawn over the colour on the map: dots or diagonal hatching. */
  pattern?: "dots" | "hatch";
  /** How a swatch is drawn when it is not a plain square: "plate", "line-<kind>", "line-hotspot" or "arrow". */
  mark?: string;
  /** The value the colour is the ramp's colour for, when the legend is a ramp. */
  value?: number;
}

export interface Legend {
  title: string;
  /** "ramp" blends from one stop to the next; "categories" are separate swatches. */
  kind: "ramp" | "categories";
  stops: LegendStop[];
}

const rampLegend = (
  title: string,
  values: readonly number[],
  colour: (v: number) => Rgb,
  label: (v: number) => string,
): Legend => ({
  title,
  kind: "ramp",
  stops: values.map((v) => ({ value: v, colour: rgbHex(colour(v)), label: label(v) })),
});

const signed = (v: number): string => (v > 0 ? `+${v}` : `${v}`);

const MONTH_LONG = [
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
];

/** The key for a view: title and colour stops, built from the same ramps the view paints with. */
export function legendOf(view: ViewId, ctx: LegendContext = {}): Legend {
  const annual = ctx.month === undefined || ctx.month === "year";
  switch (view) {
    case "height":
      return rampLegend(
        "Height above sea level (m)",
        [-6000, -3000, -1000, -200, 0, 300, 800, 1500, 2500, 4000, 5500],
        heightRgb,
        (v) => signed(v),
      );
    case "temperature":
      return rampLegend(
        annual ? "Mean temperature (°C)" : "Temperature this month (°C)",
        [-40, -30, -20, -10, 0, 10, 20, 30, 40],
        tempRgb,
        (v) => `${v}`,
      );
    case "precipitation":
      return rampLegend(
        annual ? "Rainfall per year (mm)" : "Rainfall this month (mm)",
        annual ? [0, 250, 500, 1000, 2000, 3000] : [0, 25, 50, 100, 200, 300],
        (v) => precipRgb(v, annual),
        (v) => `${v}`,
      );
    case "wind":
      return rampLegend(
        annual ? "Mean wind speed (m/s)" : "Wind speed this month (m/s)",
        [0, 5, 10, 15, 20],
        windRgb,
        (v) => `${v}`,
      );
    case "crust":
      return {
        title: "Land and sea",
        kind: "categories",
        stops: [
          { colour: rgbHex(crustRgb(true, 0.5)), label: "Continental crust" },
          { colour: rgbHex(crustRgb(false, 0)), label: "Oceanic crust" },
        ],
      };
    case "plates": {
      const km = ctx.plates?.lengthKm;
      const row = (kind: keyof typeof BOUNDARY_RGB, words: string): LegendStop[] => {
        if (km && !(km[kind]! > 0)) return [];
        const len = km ? ` · ${Math.round(km[kind]!).toLocaleString("en-US")} km` : "";
        return [{ colour: rgbHex(BOUNDARY_RGB[kind]), label: words + len, mark: `line-${kind}` }];
      };
      return {
        title: "Tectonic plates",
        kind: "categories",
        stops: [
          {
            colour: PLATE_LAND_HEX[0],
            label: "Each colour is one plate: light over land crust, dark over ocean crust",
            mark: "plate",
          },
          ...row("subduction", "Ocean plate dives under"),
          ...row("collision", "Plates crush together"),
          ...row("rift", "Plates pull apart"),
          ...row("transform", "Plates slide past each other"),
          ...(!ctx.plates || ctx.plates.hotspots > 0
            ? [{ colour: rgbHex(HOTSPOT_RGB), label: "Hot spot chain", mark: "line-hotspot" }]
            : []),
          { colour: "#ffffff", label: "Plate's drift (longer is faster)", mark: "arrow" },
        ],
      };
    }
    case "biomes":
      return {
        title: "Biomes",
        kind: "categories",
        stops: BIOME_NAMES.map((name, i) => ({ colour: rgbHex(BIOME_RGB[i]!), label: name })),
      };
    case "water":
      return {
        title: "Water",
        kind: "categories",
        stops: [
          { colour: rgbHex(WATER_OCEAN), label: "Sea" },
          { colour: rgbHex(LAKE_FRESH), label: "Fresh lake" },
          { colour: rgbHex(LAKE_SALT), label: "Salt lake" },
          { colour: rgbHex(RIVER_RGB[1]!), label: "Small river" },
          { colour: rgbHex(RIVER_RGB[4]!), label: "Great river" },
        ],
      };
    case "ice":
      return {
        title: annual
          ? "Ice and snow, average of the year"
          : `Ice and snow in ${MONTH_LONG[(ctx.month as number) - 1] ?? "this month"}`,
        kind: "categories",
        stops: [
          { colour: rgbHex(ICE_SHEET), label: "Ice sheet" },
          { colour: rgbHex(GLACIER), label: "Glacier, thin ice" },
          { colour: rgbHex(SEASONAL_SNOW), label: "Seasonal snow", pattern: "dots" },
          { colour: rgbHex(SEA_ICE), label: "Sea ice", pattern: "hatch" },
          { colour: rgbHex(BARE_LAND), label: "Bare ground" },
          { colour: rgbHex(FLAT_SEA), label: "Open sea" },
        ],
      };
    case "erosion":
      return rampLegend(
        "Rock worn away (−) and silt laid down (+), metres",
        [-300, -100, -30, 0, 30, 100, 300],
        erosionRgb,
        (v) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0"),
      );
    case "resources": {
      const id = ctx.resource ?? "metals";
      const hi = RESOURCE_RGB[id];
      return {
        title: `${RESOURCE_NAMES[id]}: how likely, %`,
        kind: "ramp",
        stops: [0, 25, 50, 75, 100].map((v) => ({
          value: v,
          colour: rgbHex(resourceMix([60, 62, 66], hi, v / 100)),
          label: `${v}`,
        })),
      };
    }
    case "life": {
      const layer = ctx.life ?? "life.vegetation";
      const range = isRangeLayer(layer);
      const hi = range
        ? SPECIES_RGB[ctx.lifeRole ?? "flora"]
        : (LIFE_RGB[layer] ?? LIFE_RGB["life.vegetation"]!);
      const title = range
        ? `${ctx.lifeName ?? "Species"}: how well each place suits it, %`
        : layer === "life.vegetation"
          ? "Plants on land, algae at sea, %"
          : `${LIFE_MAPS.find((m) => m.layer === layer)?.name ?? "Life"}, %`;
      return {
        title,
        kind: "ramp",
        stops: (range ? [30, 50, 75, 100] : [0, 25, 50, 75, 100]).map((v) => ({
          value: v,
          colour: rgbHex(resourceMix([60, 62, 66], hi, v / 100)),
          label: `${v}`,
        })),
      };
    }
    case "civ": {
      const civ = ctx.civ ?? { map: "states" as const, when: "now" };
      const title = civTitle(civ.map, civ.when);
      if (civ.map === "population") {
        return {
          title: `People per km², ${civ.when}`,
          kind: "ramp",
          stops: POPULATION_MARKS.map((v, k) => ({
            value: v,
            colour: rgbCss(populationRgb(v)),
            // The ramp stops at its darkest colour: the last mark is "60 or more".
            label: k === POPULATION_MARKS.length - 1 ? `${v}+` : `${v}`,
          })),
        };
      }
      const named = (civ.entries ?? []).map((e) => ({ colour: e.colour, label: e.label }));
      const noun = civ.map === "states" ? "state" : civ.map === "cultures" ? "culture" : "faith";
      // With nothing to list the key says what a colour is, or (when the map was drawn and is
      // empty at that moment) that there is none yet.
      const stops =
        named.length > 0
          ? [...named, { colour: "#70726f", label: "Land no one holds" }]
          : civ.entries
            ? [{ colour: "#70726f", label: `No ${noun} yet: all land is unheld` }]
            : [
                { colour: rgbCss(OWNER_PALETTE[0]!), label: `Each ${noun}, in its own colour` },
                { colour: "#70726f", label: "Land no one holds" },
              ];
      return { title, kind: "categories", stops };
    }
    case "satellite":
      return {
        title: "Satellite",
        kind: "categories",
        stops: [
          { colour: rgbHex(oceanRgb(-3000)), label: "Deep sea" },
          { colour: rgbHex(oceanRgb(-20)), label: "Shallows" },
          { colour: rgbHex(ICE), label: "Ice and snow" },
          { colour: rgbHex(SAT_BIOME_RGB[10]!), label: "Desert" },
          { colour: rgbHex(SAT_BIOME_RGB[7]!), label: "Grassland" },
          { colour: rgbHex(SAT_BIOME_RGB[5]!), label: "Forest" },
          { colour: rgbHex(SAT_BIOME_RGB[6]!), label: "Jungle" },
          { colour: rgbHex(SAT_BIOME_RGB[13]!), label: "Mountain" },
        ],
      };
  }
}

/** A colour a fraction of the way from `a` to `b`. */
export function resourceMix(a: Readonly<Rgb>, b: Readonly<Rgb>, t: number): Rgb {
  const k = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** The sea colour in the water view (a muted dark blue, so lakes and rivers stand out). */
export const WATER_OCEAN: Readonly<Rgb> = [34, 60, 92];
