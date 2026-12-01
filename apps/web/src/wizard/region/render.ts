/**
 * The colours of a region's layers, pure: one colour per cell, row 0 at the south edge. The
 * screen puts them on a canvas, flipped so north is up, and draws the roads and places over them.
 */
import { BIOME_RGB, SAT_BIOME_RGB, LAKE_FRESH, LAKE_SALT } from "../render/palettes.ts";
import { OWNER_PALETTE } from "../render/civ.ts";
import { BIOME_NAMES } from "../render/palettes.ts";
import { clamp } from "../core/util.ts";
import { OCEAN } from "../stages/biomes.ts";
import { type RegionBuild, USE_BUILT, USE_FIELD, USE_FOREST, USE_MEADOW } from "./generate.ts";

export const REGION_LAYERS = [
  { id: "terrain", title: "Terrain" },
  { id: "heights", title: "Heights" },
  { id: "biomes", title: "Biomes" },
  { id: "land", title: "Land use" },
  { id: "states", title: "States" },
] as const;
export type RegionLayer = (typeof REGION_LAYERS)[number]["id"];

type Rgb = readonly [number, number, number];

const mix = (a: Rgb, b: Rgb, t: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

const RIVER: Rgb = [74, 142, 214];
const FIELD: Rgb = [214, 196, 108];
const FOREST_C: Rgb = [38, 82, 46];
const MEADOW: Rgb = [138, 178, 92];
const BUILT: Rgb = [176, 150, 118];

/** Heights as a ramp: sea by depth, then lowland green through brown to snow. */
const LAND_STOPS: readonly [number, Rgb][] = [
  [0, [88, 138, 84]],
  [250, [142, 168, 92]],
  [600, [196, 184, 112]],
  [1200, [168, 134, 90]],
  [2200, [128, 100, 82]],
  [3500, [186, 180, 176]],
  [5000, [246, 246, 248]],
];
export function heightRgb(rel: number): [number, number, number] {
  if (rel <= 0) return mix([20, 60, 110], [88, 150, 196], clamp(1 + rel / 3500, 0, 1));
  for (let k = 1; k < LAND_STOPS.length; k++) {
    const [h1, c1] = LAND_STOPS[k]!;
    if (rel <= h1) {
      const [h0, c0] = LAND_STOPS[k - 1]!;
      return mix(c0, c1, (rel - h0) / (h1 - h0));
    }
  }
  return [...LAND_STOPS[LAND_STOPS.length - 1]![1]];
}

/** How lit a cell is by a low sun from the north-west, about 0.78 to 1.2. */
function shade(b: RegionBuild, i: number): number {
  const g = b.grid;
  const s = g.side;
  const x = i % s;
  const y = Math.floor(i / s);
  const at = (xx: number, yy: number) => b.height[clamp(yy, 0, s - 1) * s + clamp(xx, 0, s - 1)]!;
  const dx = (at(x + 1, y) - at(x - 1, y)) / (2 * g.cellKm * 1000);
  const dy = (at(x, y + 1) - at(x, y - 1)) / (2 * g.cellKm * 1000);
  // Light from the north-west (up and left on the map): slopes facing it are bright. Exaggerated.
  const lit = (-dx + dy) * 9;
  return clamp(1 + lit * 1.4, 0.72, 1.28);
}

const SEA_DEEP: Rgb = [16, 46, 86];
const SEA_SHALLOW: Rgb = [58, 120, 170];

/** One RGBA colour per cell for a layer of the region. */
export function regionColours(b: RegionBuild, layer: RegionLayer): Uint8ClampedArray {
  const n = b.grid.count;
  const out = new Uint8ClampedArray(n * 4);
  const sea = b.seaLevelM;
  const s = b.grid.side;
  for (let i = 0; i < n; i++) {
    const rel = b.height[i]! - sea;
    const water = rel <= 0;
    let c: [number, number, number];
    const lakeC = b.lake[i] === 2 ? LAKE_SALT : LAKE_FRESH;
    if (water) c = mix(SEA_DEEP, SEA_SHALLOW, clamp(1 + rel / 2500, 0, 1));
    else if (b.lake[i]) c = [...lakeC];
    else if (layer === "heights") {
      const sh = shade(b, i);
      const h = heightRgb(rel);
      c = [h[0] * sh, h[1] * sh, h[2] * sh];
    } else if (layer === "biomes") {
      const k = BIOME_RGB[b.biome[i]!] ?? BIOME_RGB[OCEAN]!;
      const sh = 0.9 + (shade(b, i) - 1) * 0.5;
      c = [k[0] * sh, k[1] * sh, k[2] * sh];
    } else if (layer === "land") {
      const u = b.landuse[i]!;
      const base =
        u === USE_FOREST
          ? FOREST_C
          : u === USE_FIELD
            ? FIELD
            : u === USE_MEADOW
              ? MEADOW
              : u === USE_BUILT
                ? BUILT
                : ([204, 200, 182] as Rgb);
      const sh = 0.92 + (shade(b, i) - 1) * 0.4;
      c = [base[0] * sh, base[1] * sh, base[2] * sh];
    } else {
      // Terrain (and the base of States): the satellite colours, with the fields and forests on them.
      let base: Rgb = SAT_BIOME_RGB[b.biome[i]!] ?? SAT_BIOME_RGB[7]!;
      const u = b.landuse[i]!;
      if (u === USE_FOREST) base = mix(base, FOREST_C, 0.5);
      else if (u === USE_FIELD) base = mix(base, FIELD, 0.55);
      else if (u === USE_MEADOW) base = mix(base, MEADOW, 0.35);
      else if (u === USE_BUILT) base = mix(base, BUILT, 0.8);
      const sh = shade(b, i);
      c = [base[0] * sh, base[1] * sh, base[2] * sh];
      if (layer === "states" && b.state[i]) {
        const o = OWNER_PALETTE[(b.state[i]! - 1) % OWNER_PALETTE.length]!;
        c = mix(c, o, 0.5);
      }
    }
    const r = b.river[i]!;
    if (r > 0 && !water && !b.lake[i]) c = mix(c, RIVER, 0.55 + 0.12 * r);
    out[i * 4] = c[0];
    out[i * 4 + 1] = c[1];
    out[i * 4 + 2] = c[2];
    out[i * 4 + 3] = 255;
  }
  // Big rivers are wider than a cell.
  for (let i = 0; i < n; i++) {
    if (b.river[i]! < 3 || b.lake[i] || b.height[i]! <= sea) continue;
    for (const j of [i - 1, i + 1, i - s, i + s]) {
      if (j < 0 || j >= n || b.river[j] || b.height[j]! <= sea) continue;
      const k = j * 4;
      out[k] = out[k]! * 0.6 + RIVER[0] * 0.4;
      out[k + 1] = out[k + 1]! * 0.6 + RIVER[1] * 0.4;
      out[k + 2] = out[k + 2]! * 0.6 + RIVER[2] * 0.4;
    }
  }
  return out;
}

export interface LegendItem {
  colour: string;
  label: string;
}

const css = (c: Rgb): string => `rgb(${Math.round(c[0])} ${Math.round(c[1])} ${Math.round(c[2])})`;

/** What the colours of a layer mean, for the key. */
export function regionLegend(b: RegionBuild, layer: RegionLayer): LegendItem[] {
  const water: LegendItem = { colour: css(SEA_SHALLOW), label: "Sea and lakes" };
  const river: LegendItem = { colour: css(RIVER), label: "Rivers" };
  if (layer === "heights") {
    return [
      water,
      { colour: css(heightRgb(100)), label: "Lowland" },
      { colour: css(heightRgb(900)), label: "Hills" },
      { colour: css(heightRgb(2400)), label: "Mountains" },
      { colour: css(heightRgb(5000)), label: "Snow" },
    ];
  }
  if (layer === "land") {
    return [
      { colour: css(FIELD), label: "Fields" },
      { colour: css(FOREST_C), label: "Forest" },
      { colour: css(MEADOW), label: "Meadow" },
      { colour: css(BUILT), label: "Built-up" },
      { colour: css([204, 200, 182]), label: "Wild land" },
      water,
    ];
  }
  if (layer === "biomes") {
    const seen = new Set<number>();
    for (let i = 0; i < b.grid.count; i++) if (b.height[i]! > b.seaLevelM) seen.add(b.biome[i]!);
    return [
      ...[...seen]
        .sort((a, c) => a - c)
        .map((k) => ({ colour: css(BIOME_RGB[k]!), label: BIOME_NAMES[k] ?? "Land" })),
      water,
      river,
    ];
  }
  if (layer === "states") {
    const seen = new Set<number>();
    for (let i = 0; i < b.grid.count; i++) if (b.state[i]) seen.add(b.state[i]!);
    return [
      ...[...seen]
        .sort((a, c) => a - c)
        .map((k) => ({
          colour: css(OWNER_PALETTE[(k - 1) % OWNER_PALETTE.length]!),
          label: b.stateNames.get(k) ?? `State ${k}`,
        })),
      water,
    ];
  }
  return [
    { colour: css(FIELD), label: "Fields" },
    { colour: css(FOREST_C), label: "Forest" },
    water,
    river,
  ];
}
