/**
 * Heat maps (stage 57): a grid of numbers over the map, drawn through a colour ramp, painted on
 * with brushes, and made from the world (the height map, markers' numbers, distance). Pure: the
 * grid is a Float32Array of values, row by row from the top (north) left (west).
 */
import type { HeatRamp, MapHeat } from "@frontier/schema";

/** The ramps' colours, from the lowest value to the highest. */
export const RAMPS: Record<Exclude<HeatRamp, "custom">, string[]> = {
  heat: ["#1a0f0a", "#5c1a12", "#a8301c", "#e0642a", "#f5b041", "#fff3b0"],
  coolwarm: ["#3b4cc0", "#8db0fe", "#f2f0ef", "#f49a7b", "#b40426"],
  rain: ["#fbfaf6", "#cfe3ee", "#8fbfdc", "#4a8cc2", "#1f5b9a", "#0b2f66"],
  height: ["#1d3f73", "#4b7fb6", "#a7cbe0", "#5f9e5a", "#a8b46a", "#9a7a4e", "#f4f1ea"],
  greys: ["#000000", "#ffffff"],
  viridis: ["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"],
};

export const RAMP_WORDS: Record<HeatRamp, string> = {
  heat: "Heat",
  coolwarm: "Cool–warm",
  rain: "Rain",
  height: "Height",
  greys: "Greys",
  viridis: "Viridis",
  custom: "Custom",
};

type Rgb = [number, number, number];
const rgbOf = (hex: string): Rgb => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];

/** A heat map's ramp colours. */
export function rampColours(heat: Pick<MapHeat, "ramp" | "stops">): string[] {
  if (heat.ramp === "custom")
    return heat.stops && heat.stops.length >= 2 ? heat.stops : RAMPS.greys;
  return RAMPS[heat.ramp];
}

/** The colour at `t`, 0 to 1, of a ramp of evenly spaced colours; in `steps` bands when given. */
export function rampAt(colours: readonly string[], t: number, steps?: number): Rgb {
  let u = Math.max(0, Math.min(1, t));
  if (steps && steps >= 2) u = Math.min(steps - 1, Math.floor(u * steps)) / (steps - 1);
  const f = u * (colours.length - 1);
  const i = Math.min(colours.length - 2, Math.floor(f));
  const a = rgbOf(colours[i]!);
  const b = rgbOf(colours[i + 1]!);
  const s = f - i;
  return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
}

/** A CSS gradient of a heat map's ramp, left to right, for the legend and the panel. */
export function rampCss(heat: Pick<MapHeat, "ramp" | "stops" | "steps">): string {
  const colours = rampColours(heat);
  const steps = heat.steps;
  if (steps && steps >= 2) {
    const bands = Array.from({ length: steps }, (_, k) => {
      const [r, g, b] = rampAt(colours, k / (steps - 1));
      const c = `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;
      return `${c} ${(k / steps) * 100}% ${((k + 1) / steps) * 100}%`;
    });
    return `linear-gradient(90deg, ${bands.join(", ")})`;
  }
  return `linear-gradient(90deg, ${colours.join(", ")})`;
}

/** The grid's values as pixels through the heat map's ramp. */
export function heatPixels(
  values: Float32Array,
  w: number,
  h: number,
  heat: Pick<MapHeat, "ramp" | "stops" | "steps" | "range">,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(w * h * 4);
  const colours = rampColours(heat);
  const [lo, hi] = heat.range;
  // A table of 1024 colours: the grid is large.
  const table = new Uint8ClampedArray(1024 * 3);
  for (let k = 0; k < 1024; k++) table.set(rampAt(colours, k / 1023, heat.steps), k * 3);
  for (let i = 0; i < w * h; i++) {
    const t = (values[i]! - lo) / (hi - lo);
    const k = Math.max(0, Math.min(1023, Math.round(t * 1023))) * 3;
    out[i * 4] = table[k]!;
    out[i * 4 + 1] = table[k + 1]!;
    out[i * 4 + 2] = table[k + 2]!;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** Values to the 16-bit greys they are kept as, and back. */
export function toGreys(values: Float32Array, range: readonly [number, number]): Uint16Array {
  const [lo, hi] = range;
  const out = new Uint16Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const t = (values[i]! - lo) / (hi - lo);
    out[i] = Math.max(0, Math.min(65535, Math.round(t * 65535)));
  }
  return out;
}
export function fromGreys(greys: Uint16Array, range: readonly [number, number]): Float32Array {
  const [lo, hi] = range;
  const out = new Float32Array(greys.length);
  for (let i = 0; i < greys.length; i++) out[i] = lo + ((hi - lo) * greys[i]!) / 65535;
  return out;
}

/**
 * How many cells a heat map has a side: about one for two of the picture's pixels (a flat map's
 * units are usually its picture's pixels), at most 2048; 1024 along the long side of a map
 * measured in a few large units.
 */
export function gridSize(
  space: { kind: "sphere" } | { kind: "flat"; width: number; height: number },
): { w: number; h: number } {
  if (space.kind === "sphere") return { w: 2048, h: 1024 };
  const long = Math.max(space.width, space.height);
  const f = long < 512 ? 1024 / long : Math.min(0.5, 2048 / long);
  return {
    w: Math.max(8, Math.round(space.width * f)),
    h: Math.max(8, Math.round(space.height * f)),
  };
}

/** The value at a place of the frame, `u` and `v` 0 to 1 from the top left; null outside it. */
export function valueAt(
  values: Float32Array,
  w: number,
  h: number,
  u: number,
  v: number,
): number | null {
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  // Bilinear, between the four cells about the place.
  const x = Math.max(0, Math.min(w - 1, u * w - 0.5));
  const y = Math.max(0, Math.min(h - 1, v * h - 0.5));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const sx = x - x0;
  const sy = y - y0;
  const a = values[y0 * w + x0]!;
  const b = values[y0 * w + x1]!;
  const c = values[y1 * w + x0]!;
  const d = values[y1 * w + x1]!;
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

/** A value said plainly: about two significant figures, with its unit. */
export function sayValue(value: number, unit: string): string {
  const a = Math.abs(value);
  const n =
    a >= 1000
      ? Math.round(value / 10) * 10
      : a >= 100
        ? Math.round(value)
        : a >= 10
          ? Math.round(value * 10) / 10
          : Math.round(value * 100) / 100;
  const text = n.toLocaleString("en-GB");
  return unit ? `${text} ${unit}` : text;
}

// ---- Brushes ------------------------------------------------------------------------------------

export type BrushMode = "raise" | "lower" | "set" | "smooth" | "erase";
export const BRUSH_MODES: [BrushMode, string][] = [
  ["raise", "Raise"],
  ["lower", "Lower"],
  ["set", "Set"],
  ["smooth", "Smooth"],
  ["erase", "Erase"],
];

export interface Brush {
  mode: BrushMode;
  /** The radius, in cells across (east–west at the middle of the dab). */
  radius: number;
  /** 0 to 1: how much one dab does. */
  strength: number;
  /** 0 hard edge to 1 soft all the way in. */
  softness: number;
  /** What Set paints. */
  value: number;
}

/** How much of a dab reaches a cell at `d`, 0 at its middle to 1 at its edge. */
export function falloff(d: number, softness: number): number {
  if (d >= 1) return 0;
  const hard = 1 - softness;
  if (d <= hard) return 1;
  const s = (d - hard) / Math.max(1e-6, softness);
  // Smooth to nothing at the edge.
  return 0.5 * (1 + Math.cos(Math.PI * s));
}

/**
 * One dab of a brush at cell `(cx, cy)`, changing `values` in place. `stretch` widens it
 * east–west (on a globe laid flat, 1 / cos of the latitude, so the dab is round on the globe).
 * Returns the cells changed, as `[x0, y0, x1, y1]`, or null.
 */
export function dab(
  values: Float32Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  brush: Brush,
  range: readonly [number, number],
  stretch = 1,
  wrap = false,
): [number, number, number, number] | null {
  const [lo, hi] = range;
  const ry = Math.max(0.75, brush.radius);
  const rx = Math.min(w / 2, ry * stretch);
  const y0 = Math.max(0, Math.floor(cy - ry));
  const y1 = Math.min(h - 1, Math.ceil(cy + ry));
  const x0 = Math.floor(cx - rx);
  const x1 = Math.ceil(cx + rx);
  if (y0 > y1 || (!wrap && (x1 < 0 || x0 > w - 1))) return null;
  const cellOf = (x: number) => (wrap ? ((x % w) + w) % w : x);
  // Smooth reads the values as they were before the dab.
  let before: Float32Array | null = null;
  if (brush.mode === "smooth") before = values.slice();
  const k = Math.max(1, Math.round(ry / 3));
  const step = brush.strength * (hi - lo) * 0.08;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const gx = cellOf(x);
      if (gx < 0 || gx > w - 1) continue;
      const d = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry);
      const f = falloff(d, brush.softness);
      if (f <= 0) continue;
      const i = y * w + gx;
      const v = values[i]!;
      let next = v;
      switch (brush.mode) {
        case "raise":
          next = v + step * f;
          break;
        case "lower":
          next = v - step * f;
          break;
        case "set":
          next = v + (brush.value - v) * Math.min(1, brush.strength * f * 1.5);
          break;
        case "erase":
          next = v + (lo - v) * Math.min(1, brush.strength * f * 1.5);
          break;
        case "smooth": {
          let sum = 0;
          let n = 0;
          for (let dy = -k; dy <= k; dy++) {
            const yy = y + dy;
            if (yy < 0 || yy >= h) continue;
            for (let dx = -k; dx <= k; dx++) {
              const xx = cellOf(gx + dx);
              if (xx < 0 || xx >= w) continue;
              sum += before![yy * w + xx]!;
              n += 1;
            }
          }
          next = v + (sum / n - v) * Math.min(1, brush.strength * f);
          break;
        }
      }
      values[i] = Math.max(lo, Math.min(hi, next));
    }
  }
  return [Math.max(0, cellOf(x0)), y0, Math.min(w - 1, cellOf(x1)), y1];
}

/** The dabs along a stroke from one cell to the next, a third of the radius apart. */
export function strokeDabs(
  from: [number, number],
  to: [number, number],
  radius: number,
): [number, number][] {
  const d = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const n = Math.max(1, Math.ceil(d / Math.max(0.5, radius / 3)));
  return Array.from({ length: n }, (_, k) => {
    const t = (k + 1) / n;
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
  });
}

// ---- Sources ------------------------------------------------------------------------------------

/** A grid of one value. */
export const blankGrid = (w: number, h: number, value: number): Float32Array =>
  new Float32Array(w * h).fill(value);

/** A picture's greys (0 to 1, `sw` × `sh`) laid on the grid, bilinearly, as values in `range`. */
export function resampled(
  src: Float32Array,
  sw: number,
  sh: number,
  w: number,
  h: number,
  range: readonly [number, number],
): Float32Array {
  const [lo, hi] = range;
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const g = valueAt(src, sw, sh, (x + 0.5) / w, (y + 0.5) / h) ?? 0;
      out[y * w + x] = lo + (hi - lo) * g;
    }
  }
  return out;
}

/**
 * Markers' numbers spread round each one: each marker's number is shared over a soft disc of
 * `radius` cells, so the grid holds a density (the number per cell; the caller scales it to an
 * area). `cellArea` is each row's area, to share by area on a globe; left out: all the same.
 */
export function spreadMarkers(
  w: number,
  h: number,
  points: { x: number; y: number; value: number }[],
  radius: number,
  stretchOf: (y: number) => number = () => 1,
  wrap = false,
): Float32Array {
  const out = new Float32Array(w * h);
  const r = Math.max(0.75, radius);
  for (const p of points) {
    const s = stretchOf(p.y);
    const rx = Math.min(w / 2, r * s);
    const cells: [number, number][] = [];
    let total = 0;
    for (let y = Math.max(0, Math.floor(p.y - r)); y <= Math.min(h - 1, Math.ceil(p.y + r)); y++) {
      for (let x = Math.floor(p.x - rx); x <= Math.ceil(p.x + rx); x++) {
        const gx = wrap ? ((x % w) + w) % w : x;
        if (gx < 0 || gx >= w) continue;
        const f = falloff(Math.hypot((x + 0.5 - p.x) / rx, (y + 0.5 - p.y) / r), 1);
        if (f <= 0) continue;
        cells.push([y * w + gx, f]);
        total += f;
      }
    }
    if (total === 0) {
      const i = Math.min(h - 1, Math.max(0, Math.floor(p.y))) * w;
      const gx = Math.min(w - 1, Math.max(0, Math.floor(p.x)));
      out[i + gx]! += p.value;
      continue;
    }
    for (const [i, f] of cells) out[i]! += (p.value * f) / total;
  }
  return out;
}

/**
 * The distance of each cell from the nearest seed cell, in cells, by a two-pass chamfer (3–4)
 * transform: within a few per cent of the straight distance. `stretch` widens a row's cells
 * east–west (a globe laid flat). Cells with no seed anywhere get Infinity.
 */
export function distanceGrid(
  w: number,
  h: number,
  seeds: Uint8Array,
  stretchOf: (y: number) => number = () => 1,
): Float32Array {
  const d = new Float32Array(w * h).fill(Infinity);
  for (let i = 0; i < w * h; i++) if (seeds[i]) d[i] = 0;
  const diag = (y: number) => Math.hypot(1, 1 / stretchOf(y));
  const side = (y: number) => 1 / stretchOf(y);
  for (let y = 0; y < h; y++) {
    const sx = side(y);
    const dg = diag(y);
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i]!;
      if (x > 0) v = Math.min(v, d[i - 1]! + sx);
      if (y > 0) {
        v = Math.min(v, d[i - w]! + 1);
        if (x > 0) v = Math.min(v, d[i - w - 1]! + dg);
        if (x < w - 1) v = Math.min(v, d[i - w + 1]! + dg);
      }
      d[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    const sx = side(y);
    const dg = diag(y);
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i]!;
      if (x < w - 1) v = Math.min(v, d[i + 1]! + sx);
      if (y < h - 1) {
        v = Math.min(v, d[i + w]! + 1);
        if (x < w - 1) v = Math.min(v, d[i + w + 1]! + dg);
        if (x > 0) v = Math.min(v, d[i + w - 1]! + dg);
      }
      d[i] = v;
    }
  }
  return d;
}

/** Marks the cells along a line of cells, for distance seeds. */
export function markLine(
  seeds: Uint8Array,
  w: number,
  h: number,
  a: [number, number],
  b: [number, number],
): void {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2));
  for (let k = 0; k <= n; k++) {
    const x = Math.floor(a[0] + ((b[0] - a[0]) * k) / n);
    const y = Math.floor(a[1] + ((b[1] - a[1]) * k) / n);
    if (x >= 0 && x < w && y >= 0 && y < h) seeds[y * w + x] = 1;
  }
}

/** The smallest and largest finite values of a grid, as a range to draw it in. */
export function rangeOf(values: Float32Array): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  if (!Number.isFinite(lo)) return [0, 1];
  return niceRange(lo, hi);
}

/** A range widened to round numbers, never empty. */
export function niceRange(lo: number, hi: number): [number, number] {
  if (hi <= lo) return [lo, lo + 1];
  const span = hi - lo;
  const unit = 10 ** Math.floor(Math.log10(span)) / 2;
  const a = Math.floor(lo / unit) * unit;
  const b = Math.ceil(hi / unit) * unit;
  return [a, b > a ? b : a + unit];
}
