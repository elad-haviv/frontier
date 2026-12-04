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

/**
 * How strongly fields, forests and meadows show on the terrain and states pictures. A province or
 * a kingdom (500 km or less) shows them fully; a realm (1,000 km) is a speckle of them cell by
 * cell that hides the land and the states, so they fade to 40% there. The Land use layer, which
 * is about them, always shows them in full.
 */
export function landUseShare(widthKm: number): number {
  return clamp(1 - ((widthKm - 500) / 500) * 0.6, 0.4, 1);
}

/** One RGBA colour per cell for a layer of the region. */
export function regionColours(b: RegionBuild, layer: RegionLayer): Uint8ClampedArray {
  const n = b.grid.count;
  const calm = landUseShare(b.grid.widthKm);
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
      if (u === USE_FOREST) base = mix(base, FOREST_C, 0.5 * calm);
      else if (u === USE_FIELD) base = mix(base, FIELD, 0.55 * calm);
      else if (u === USE_MEADOW) base = mix(base, MEADOW, 0.35 * calm);
      else if (u === USE_BUILT) base = mix(base, BUILT, 0.8 * Math.max(calm, 0.6));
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

// ---- The picture: cells drawn smoothly ----------------------------------------------------------------------------------

const lattice = (x: number, y: number, seed: number): number => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5;
};

/** Smooth value noise in [-0.5, 0.5] at a point (in lattice units). */
function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = lattice(x0, y0, seed);
  const b = lattice(x0 + 1, y0, seed);
  const c = lattice(x0, y0 + 1, seed);
  const d = lattice(x0 + 1, y0 + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export interface RegionPicture {
  width: number;
  height: number;
  /** RGBA, north at the top. */
  data: Uint8ClampedArray;
}

/** A part of the region, in its own coordinates: 0 to 1 from the west and from the north. */
export interface RegionWindow {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Rows `rowFrom` to `rowTo` (exclusive) of a picture of `window`, `width` by `height` pixels, written
 * into `data` (RGBA, north at the top). Each pixel takes the colour of a cell near it, picked through
 * a little noise, so a coast or a field edge runs in a curve instead of stepping; the heights are a
 * continuous ramp and are blended. `fine` adds a faint grain to the colour (never to where a cell is read, so the shapes
 * are the same at every size), for a picture whose pixels are a fraction of a cell.
 */
export function regionRows(
  b: RegionBuild,
  layer: RegionLayer,
  cells: Uint8ClampedArray,
  window: RegionWindow,
  width: number,
  height: number,
  data: Uint8ClampedArray,
  rowFrom: number,
  rowTo: number,
  fine = false,
): void {
  const side = b.grid.side;
  const smooth = layer === "heights";
  for (let py = rowFrom; py < rowTo; py++) {
    // Row 0 of the picture is the north edge; row 0 of the cells is the south.
    const cy = (1 - (window.y0 + ((py + 0.5) / height) * (window.y1 - window.y0))) * side;
    for (let px = 0; px < width; px++) {
      const cx = (window.x0 + ((px + 0.5) / width) * (window.x1 - window.x0)) * side;
      const o = (py * width + px) * 4;
      if (smooth) {
        const gx = Math.max(0, Math.min(side - 1.001, cx - 0.5));
        const gy = Math.max(0, Math.min(side - 1.001, cy - 0.5));
        const x0 = Math.floor(gx);
        const y0 = Math.floor(gy);
        const tx = gx - x0;
        const ty = gy - y0;
        for (let k = 0; k < 3; k++) {
          const a = cells[(y0 * side + x0) * 4 + k]!;
          const bb = cells[(y0 * side + x0 + 1) * 4 + k]!;
          const c = cells[((y0 + 1) * side + x0) * 4 + k]!;
          const d = cells[((y0 + 1) * side + x0 + 1) * 4 + k]!;
          data[o + k] =
            a * (1 - tx) * (1 - ty) + bb * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
        }
        data[o + 3] = 255;
        continue;
      }
      // Two octaves of noise move where the cell is read from, by up to half a cell.
      const nx = valueNoise(cx * 1.25, cy * 1.25, 3) + 0.5 * valueNoise(cx * 3.1, cy * 3.1, 5);
      const ny = valueNoise(cx * 1.25, cy * 1.25, 4) + 0.5 * valueNoise(cx * 3.1, cy * 3.1, 6);
      const sx = Math.max(0, Math.min(side - 1, Math.floor(cx + 0.7 * nx)));
      const sy = Math.max(0, Math.min(side - 1, Math.floor(cy + 0.7 * ny)));
      const i = (sy * side + sx) * 4;
      // The fine detail is in the colour only, never in which cell is read, so the shapes of the
      // coasts and fields are the same as in the whole-region picture: only the focus changes.
      const grain = fine ? 1 + 0.07 * valueNoise(cx * 9.3, cy * 9.3, 7) : 1;
      data[o] = cells[i]! * grain;
      data[o + 1] = cells[i + 1]! * grain;
      data[o + 2] = cells[i + 2]! * grain;
      data[o + 3] = 255;
    }
  }
}

export interface RegionPicture {
  width: number;
  height: number;
  /** RGBA, north at the top. */
  data: Uint8ClampedArray;
}

const WHOLE: RegionWindow = { x0: 0, y0: 0, x1: 1, y1: 1 };

/** The pixels to a side of the picture of the whole region: a few to a cell. */
export const pictureSize = (side: number): number => side * Math.max(2, Math.ceil(480 / side));

/**
 * The layer as a picture a few pixels to a cell (about 480 across), with the edges between kinds of
 * ground bent instead of stepped (see `regionRows`).
 */
export function regionPicture(
  b: RegionBuild,
  layer: RegionLayer,
  cells: Uint8ClampedArray = regionColours(b, layer),
): RegionPicture {
  const w = pictureSize(b.grid.side);
  const data = new Uint8ClampedArray(w * w * 4);
  regionRows(b, layer, cells, WHOLE, w, w, data, 0, w);
  return { width: w, height: w, data };
}

/**
 * What makes one window picture different from another: the zoom, the part and the pixel ratio, to
 * three decimals. A screen that repaints with the view where it was (a hover) has the same key, so
 * the picture being made for it is not started over.
 */
export function planKey(zoom: number, window: RegionWindow, dpr: number): string {
  return [zoom, window.x0, window.y0, window.x1, window.y1, dpr].map((n) => n.toFixed(3)).join("|");
}

/** The most pixels a window picture may have: it is made in the background, row by row. */
export const WINDOW_MAX_PIXELS = 2_600_000;
/** How much more than the screen shows a window picture covers, each side, so a pan stays inside it. */
export const WINDOW_MARGIN = 0.25;

export interface WindowPlan {
  window: RegionWindow;
  width: number;
  height: number;
  /** The picture's pixels to a pixel of the screen (the screen's own, with its device ratio). */
  pixelsPerPixel: number;
}

/**
 * What to draw so a zoomed-in region is sharp: a picture of the part on the screen (and a margin),
 * at the screen's own pixels (`dpr` to a CSS pixel), not the whole region's few hundred pixels
 * stretched. `fit` is the CSS pixels the whole region spans at this zoom, `cx` and `cy` the middle of
 * the view in region coordinates. Null while the whole-region picture already has a pixel for every
 * screen pixel (zoomed out): nothing is gained. Larger than `WINDOW_MAX_PIXELS`, the picture is made
 * coarser, not larger.
 */
export function planWindow(p: {
  side: number;
  fit: number;
  cx: number;
  cy: number;
  cssW: number;
  cssH: number;
  dpr: number;
}): WindowPlan | null {
  const need = p.fit * p.dpr;
  if (need <= pictureSize(p.side) * 1.05) return null;
  const halfW = p.cssW / 2 / p.fit;
  const halfH = p.cssH / 2 / p.fit;
  const mx = halfW * 2 * WINDOW_MARGIN;
  const my = halfH * 2 * WINDOW_MARGIN;
  const window: RegionWindow = {
    x0: Math.max(0, p.cx - halfW - mx),
    y0: Math.max(0, p.cy - halfH - my),
    x1: Math.min(1, p.cx + halfW + mx),
    y1: Math.min(1, p.cy + halfH + my),
  };
  let scale = need;
  const area = (window.x1 - window.x0) * (window.y1 - window.y0) * scale * scale;
  if (area > WINDOW_MAX_PIXELS) scale *= Math.sqrt(WINDOW_MAX_PIXELS / area);
  return {
    window,
    width: Math.max(1, Math.round((window.x1 - window.x0) * scale)),
    height: Math.max(1, Math.round((window.y1 - window.y0) * scale)),
    pixelsPerPixel: scale / need,
  };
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
    // A ramp from this region's own lowest land to its highest, in metres above the sea.
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < b.grid.count; i++) {
      const rel = b.height[i]! - b.seaLevelM;
      if (rel <= 0 || b.lake[i]) continue;
      lo = Math.min(lo, rel);
      hi = Math.max(hi, rel);
    }
    if (!(hi > lo)) return [water, { colour: css(heightRgb(100)), label: "Flat land" }];
    const m = (v: number) => `${(Math.round(v / 10) * 10).toLocaleString("en")} m`;
    return [
      water,
      ...[0, 0.25, 0.5, 0.75, 1].map((t) => ({
        colour: css(heightRgb(lo + (hi - lo) * t)),
        label:
          t === 0 ? `${m(lo)} (lowest)` : t === 1 ? `${m(hi)} (highest)` : m(lo + (hi - lo) * t),
      })),
      { colour: "transparent", label: "Shaded as if lit from the north-west" },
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
