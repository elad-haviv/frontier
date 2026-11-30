/**
 * Colour ramps and legends for every World Wizard view. Pure functions from a value (metres,
 * degrees, millimetres, ...) to an RGB triple, so the map and its legend can never disagree: the
 * legend colours are produced by calling the very same ramp at the labelled values.
 *
 * Every ramp function takes an optional `out` triple to write into, so painting a whole raster
 * allocates nothing.
 */
import { BIOMES, BIOME_KINDS } from "@frontier/schema";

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
] as const;
export type ViewId = (typeof VIEW_IDS)[number];

export interface LegendContext {
  /** The planet's sea level, so a height legend can say "above sea level". */
  seaLevelM?: number;
  /** The month shown (1..12) or "year"; changes the precipitation scale. */
  month?: number | "year";
}

export interface LegendStop {
  colour: string;
  label: string;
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

/** The sea colour in the water view (a muted dark blue, so lakes and rivers stand out). */
export const WATER_OCEAN: Readonly<Rgb> = [34, 60, 92];
