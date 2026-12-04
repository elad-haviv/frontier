/**
 * How the layers of a world with no air look (a moon's surface, FW-11): bare grey ground lit from
 * one side, with no sea, snow, rivers or plants. The ordinary views are drawn for an Earth-like
 * planet (sea level, biomes, snow), so a moon has its own colours for the four layers it has
 * (Satellite, Ground, Height, Temperature) and every other layer is flat grey.
 *
 * Pure functions of a `RenderWorld`; `views.ts` hands over to them when the world says it has no air.
 */
import type { Raster } from "../core/grid.ts";
import { type Legend, type Rgb, NO_DATA, rampInto, rgbHex } from "./palettes.ts";
import type { RenderWorld, ViewOptions } from "./views.ts";
import type { ViewId } from "./palettes.ts";

/** What a view needs to know about an airless world. */
export interface AirlessInfo {
  /** The greatest height or depth from the average ground, in metres (the scale of the height layer). */
  reliefM: number;
}

/** The scale of an airless world's heights, read from its first heights; a round number of metres. */
export function airlessOf(rasters: Readonly<Record<string, Raster | undefined>>): AirlessInfo {
  const h = rasters["height.v0"];
  let top = 0;
  if (h) for (let i = 0; i < h.length; i++) top = Math.max(top, Math.abs(h[i]!));
  return { reliefM: Math.max(500, Math.ceil(top / 500) * 500) };
}

/** The layers a moon's surface has (the rest are not for a world with no air). */
export const AIRLESS_VIEWS: readonly ViewId[] = ["satellite", "crust", "height", "temperature"];

/** Names of the layers on a moon, where the Earth's words do not fit. */
export const AIRLESS_VIEW_TITLES: Partial<Record<ViewId, string>> = {
  crust: "Ground",
  temperature: "Heat and cold",
};

const HIGHLAND: Rgb = [176, 171, 162];
const PLAIN: Rgb = [92, 91, 96];

const HEIGHT_FRACTIONS = [
  [-1, 40, 44, 74],
  [-0.5, 84, 98, 140],
  [-0.12, 150, 156, 160],
  [0.12, 178, 168, 146],
  [0.5, 214, 190, 150],
  [1, 248, 245, 240],
] as const;

const heightStops = (reliefM: number) =>
  HEIGHT_FRACTIONS.map(([f, r, g, b]) => [f * reliefM, r, g, b] as const);

/** Degrees Celsius: cold deep blue to hot red, over the range an airless moon has. */
const TEMP_STOPS = [
  [-230, 72, 40, 140],
  [-170, 60, 80, 190],
  [-100, 90, 150, 220],
  [-20, 200, 230, 240],
  [20, 150, 200, 120],
  [60, 240, 220, 110],
  [100, 225, 120, 60],
  [130, 160, 40, 40],
] as const;

const mixTo = (a: Rgb, b: Readonly<Rgb>, t: number, out: Rgb): Rgb => {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
};

function grey(world: RenderWorld): Uint8ClampedArray {
  const out = new Uint8ClampedArray(world.grid.count * 4);
  for (let i = 0; i < world.grid.count; i++) {
    out[i * 4] = NO_DATA[0];
    out[i * 4 + 1] = NO_DATA[1];
    out[i * 4 + 2] = NO_DATA[2];
    out[i * 4 + 3] = 255;
  }
  return out;
}

const put = (out: Uint8ClampedArray, i: number, c: Rgb, f = 1): void => {
  out[i * 4] = Math.max(0, Math.min(255, c[0] * f));
  out[i * 4 + 1] = Math.max(0, Math.min(255, c[1] * f));
  out[i * 4 + 2] = Math.max(0, Math.min(255, c[2] * f));
  out[i * 4 + 3] = 255;
};

type Shade = (
  grid: RenderWorld["grid"],
  h: Raster,
  sea: number,
  o?: { exaggeration?: number; radiusM?: number },
) => Float32Array;

/** The colours of one view of an airless world, or null when the view is one the ordinary code draws. */
export function airlessCells(
  view: ViewId,
  world: RenderWorld,
  opts: ViewOptions,
  shade: Shade,
): Uint8ClampedArray {
  const info = world.airless ?? { reliefM: 3000 };
  const { grid } = world;
  const heights = world.raster("height.v0");
  const mask = world.raster("crust.mask");
  const field = world.raster("crust.field");
  const c: Rgb = [0, 0, 0];
  const light = heights ? shade(grid, heights, -1e9, { exaggeration: 40 }) : undefined;
  const out = new Uint8ClampedArray(grid.count * 4);
  switch (view) {
    case "satellite":
    case "crust": {
      if (!mask && !field && !heights) return grey(world);
      const nb = grid.nbr8;
      for (let i = 0; i < grid.count; i++) {
        // The edge between highland and plain is one cell wide at most: blend each cell with its
        // neighbours (centre 4, sides 2, corners 1, out of 16) so it is not a staircase of cells.
        let high = 0.5;
        if (mask) {
          let sum = 4 * (mask[i]! > 0 ? 1 : 0);
          for (let k = 0; k < 8; k++) sum += (k < 4 ? 2 : 1) * (mask[nb[i * 8 + k]!]! > 0 ? 1 : 0);
          high = sum / 16;
        } else if (field) high = field[i]! > 0.5 ? 1 : 0;
        mixTo(PLAIN, HIGHLAND, high, c);
        const rise = heights ? 0.9 + 0.2 * (heights[i]! / info.reliefM) : 1;
        const f = view === "satellite" ? rise * (1 + 0.55 * (light ? light[i]! : 0)) : 1;
        put(out, i, c, f);
      }
      return out;
    }
    case "height": {
      if (!heights) return grey(world);
      const stops = heightStops(info.reliefM);
      for (let i = 0; i < grid.count; i++) {
        rampInto(stops, heights[i]!, c);
        put(out, i, c, 1 + 0.3 * (light ? light[i]! : 0));
      }
      return out;
    }
    case "temperature": {
      // On an airless world the control under the map is the time of day, not the month (the
      // months of a moon barely differ): "year" is the average, 1 is noon, 2 is midnight.
      const m = opts.month;
      const t =
        (m === 1 ? world.raster("climate.temp.max") : undefined) ??
        (m === 2 ? world.raster("climate.temp.min") : undefined) ??
        world.raster("climate.temp.mean");
      if (!t) return grey(world);
      for (let i = 0; i < grid.count; i++) {
        rampInto(TEMP_STOPS, t[i]!, c);
        put(out, i, c);
      }
      return out;
    }
    default:
      return grey(world);
  }
}

const signed = (v: number): string =>
  v > 0 ? `+${v.toLocaleString("en")}` : v.toLocaleString("en");

/** The key of a layer of an airless world, built from the same colours the layer is painted with. */
export function airlessLegend(
  view: ViewId,
  info: AirlessInfo,
  month: number | "year" = "year",
): Legend {
  const c: Rgb = [0, 0, 0];
  switch (view) {
    case "crust":
      return {
        title: "Ground",
        kind: "categories",
        stops: [
          { colour: rgbHex(HIGHLAND), label: "Highlands: old, bright, thick with craters" },
          { colour: rgbHex(PLAIN), label: "Plains: dark, low and smoother" },
        ],
      };
    case "height": {
      const stops = heightStops(info.reliefM);
      return {
        title: "Height from the average ground (m)",
        kind: "ramp",
        stops: [-1, -0.5, 0, 0.5, 1].map((f) => ({
          value: f * info.reliefM,
          colour: rgbHex(rampInto(stops, f * info.reliefM, [...c] as Rgb)),
          label: signed(f * info.reliefM),
        })),
      };
    }
    case "temperature":
      return {
        title:
          month === 1
            ? "Noon, at the hottest of the year (°C)"
            : month === 2
              ? "Midnight, at the coldest of the year (°C)"
              : "Average over a whole day (°C)",
        kind: "ramp",
        stops: [-200, -150, -100, -50, 0, 50, 100].map((v) => ({
          value: v,
          colour: rgbHex(rampInto(TEMP_STOPS, v, [0, 0, 0])),
          label: `${v}`,
        })),
      };
    default:
      return {
        title: "Satellite",
        kind: "categories",
        stops: [
          { colour: rgbHex(HIGHLAND), label: "Highlands" },
          { colour: rgbHex(PLAIN), label: "Plains" },
        ],
      };
  }
}
