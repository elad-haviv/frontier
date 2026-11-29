/**
 * Seeded 3D noise sampled on the sphere, and the "noise stack" (spec stage 1): a short list of
 * layers, each a kind of noise with a scale, strength, number of octaves, optional domain warp,
 * blend mode and mask, mixed top to bottom like materials in a 3D paint program.
 *
 * Because every layer is a function of the cell's position in 3D space, and not of its place on a
 * flat map, the result has no seam and no pinching at the poles, and a preview grid and the full
 * grid sample the same continuous field (so a preview is a faithful, blurrier picture of the full
 * build). Everything is deterministic from the seed.
 */
import { z } from "zod";
import type { Grid } from "./grid.ts";
import { clamp, hashInts } from "./util.ts";

// ---- Base noises -----------------------------------------------------------------------------------
// Each returns a number roughly in [-1, 1] (the "signed" value) at a 3D point.

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

const GRAD3: readonly (readonly [number, number, number])[] = [
  [1, 1, 0],
  [-1, 1, 0],
  [1, -1, 0],
  [-1, -1, 0],
  [1, 0, 1],
  [-1, 0, 1],
  [1, 0, -1],
  [-1, 0, -1],
  [0, 1, 1],
  [0, -1, 1],
  [0, 1, -1],
  [0, -1, -1],
];

function gradDot(
  xi: number,
  yi: number,
  zi: number,
  s: number,
  dx: number,
  dy: number,
  dz: number,
) {
  const g = GRAD3[hashInts(xi, yi, zi, s) % 12]!;
  return g[0] * dx + g[1] * dy + g[2] * dz;
}

/** Classic gradient ("Perlin") noise. */
export function perlin(x: number, y: number, z: number, s: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = x - xi;
  const yf = y - yi;
  const zf = z - zi;
  const u = fade(xf);
  const v = fade(yf);
  const w = fade(zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return (
    1.15 *
    l(
      l(
        l(gradDot(xi, yi, zi, s, xf, yf, zf), gradDot(xi + 1, yi, zi, s, xf - 1, yf, zf), u),
        l(
          gradDot(xi, yi + 1, zi, s, xf, yf - 1, zf),
          gradDot(xi + 1, yi + 1, zi, s, xf - 1, yf - 1, zf),
          u,
        ),
        v,
      ),
      l(
        l(
          gradDot(xi, yi, zi + 1, s, xf, yf, zf - 1),
          gradDot(xi + 1, yi, zi + 1, s, xf - 1, yf, zf - 1),
          u,
        ),
        l(
          gradDot(xi, yi + 1, zi + 1, s, xf, yf - 1, zf - 1),
          gradDot(xi + 1, yi + 1, zi + 1, s, xf - 1, yf - 1, zf - 1),
          u,
        ),
        v,
      ),
      w,
    )
  );
}

/** Value noise: smooth interpolation between random numbers on the lattice. Blobbier than Perlin. */
export function valueNoise(x: number, y: number, z: number, s: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const u = fade(x - xi);
  const v = fade(y - yi);
  const w = fade(z - zi);
  const h = (a: number, b: number, c: number) => hashInts(a, b, c, s) / 2147483648 - 1;
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    l(
      l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u),
      l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u),
      v,
    ),
    w,
  );
}

const F3 = 1 / 3;
const G3 = 1 / 6;

/** Simplex noise (Gustavson): fewer directional artefacts than Perlin, same feel. */
export function simplex(x: number, y: number, z: number, s: number): number {
  const sk = (x + y + z) * F3;
  const i = Math.floor(x + sk);
  const j = Math.floor(y + sk);
  const k = Math.floor(z + sk);
  const t = (i + j + k) * G3;
  const x0 = x - (i - t);
  const y0 = y - (j - t);
  const z0 = z - (k - t);
  let i1: number, j1: number, k1: number, i2: number, j2: number, k2: number;
  if (x0 >= y0) {
    if (y0 >= z0) [i1, j1, k1, i2, j2, k2] = [1, 0, 0, 1, 1, 0];
    else if (x0 >= z0) [i1, j1, k1, i2, j2, k2] = [1, 0, 0, 1, 0, 1];
    else [i1, j1, k1, i2, j2, k2] = [0, 0, 1, 1, 0, 1];
  } else if (y0 < z0) [i1, j1, k1, i2, j2, k2] = [0, 0, 1, 0, 1, 1];
  else if (x0 < z0) [i1, j1, k1, i2, j2, k2] = [0, 1, 0, 0, 1, 1];
  else [i1, j1, k1, i2, j2, k2] = [0, 1, 0, 1, 1, 0];
  const corner = (ci: number, cj: number, ck: number, dx: number, dy: number, dz: number) => {
    const t2 = 0.6 - dx * dx - dy * dy - dz * dz;
    if (t2 < 0) return 0;
    const g = GRAD3[hashInts(ci, cj, ck, s) % 12]!;
    const t4 = t2 * t2;
    return t4 * t4 * (g[0] * dx + g[1] * dy + g[2] * dz);
  };
  return (
    32 *
    (corner(i, j, k, x0, y0, z0) +
      corner(i + i1, j + j1, k + k1, x0 - i1 + G3, y0 - j1 + G3, z0 - k1 + G3) +
      corner(i + i2, j + j2, k + k2, x0 - i2 + 2 * G3, y0 - j2 + 2 * G3, z0 - k2 + 2 * G3) +
      corner(i + 1, j + 1, k + 1, x0 - 1 + 0.5, y0 - 1 + 0.5, z0 - 1 + 0.5))
  );
}

/** Distance to the nearest of a jittered point in each lattice cell (F1), and the cell's own value. */
function voronoiCell(x: number, y: number, z: number, s: number): { f1: number; value: number } {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  let best = 9;
  let value = 0;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = xi + dx;
        const cy = yi + dy;
        const cz = zi + dz;
        const h = hashInts(cx, cy, cz, s);
        const px = cx + (h & 1023) / 1023;
        const py = cy + ((h >>> 10) & 1023) / 1023;
        const pz = cz + ((h >>> 20) & 1023) / 1023;
        const d = (px - x) * (px - x) + (py - y) * (py - y) + (pz - z) * (pz - z);
        if (d < best) {
          best = d;
          value = hashInts(cx, cy, cz, s + 91) / 2147483648 - 1;
        }
      }
    }
  }
  return { f1: Math.sqrt(best), value };
}

// ---- Layer kinds ------------------------------------------------------------------------------------

export const NOISE_KINDS = [
  "perlin",
  "simplex",
  "value",
  "ridged",
  "turbulence",
  "voronoi",
  "cells",
] as const;
export type NoiseKind = (typeof NOISE_KINDS)[number];

/** Human names for a UI. */
export const NOISE_KIND_LABELS: Record<NoiseKind, string> = {
  perlin: "Perlin (smooth gradient)",
  simplex: "Simplex (smooth, even)",
  value: "Value (soft blobs)",
  ridged: "Ridged (mountain chains)",
  turbulence: "Turbulence (billowy)",
  voronoi: "Voronoi (cell distance)",
  cells: "Cells (flat patches)",
};

/** One octave of a kind at a point, signed in about [-1, 1]. */
function octaveValue(kind: NoiseKind, x: number, y: number, z: number, s: number): number {
  switch (kind) {
    case "perlin":
      return perlin(x, y, z, s);
    case "simplex":
      return simplex(x, y, z, s);
    case "value":
      return valueNoise(x, y, z, s);
    case "ridged": {
      const r = 1 - Math.abs(perlin(x, y, z, s));
      return r * r * 2 - 1;
    }
    case "turbulence":
      return Math.abs(perlin(x, y, z, s)) * 2 - 1;
    case "voronoi":
      return 1 - 2 * Math.min(1, voronoiCell(x, y, z, s).f1 * 1.15);
    case "cells":
      return voronoiCell(x, y, z, s).value;
  }
}

/** Layers of octaves of one kind, summed and scaled to signed [-1, 1]. */
export function fbm(
  kind: NoiseKind,
  x: number,
  y: number,
  z: number,
  seed: number,
  octaves: number,
  lacunarity: number,
  gain: number,
): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    // Each octave gets its own lattice (a different seed) so octaves are not correlated.
    sum += amp * octaveValue(kind, x * f, y * f, z * f, seed + o * 101);
    norm += amp;
    amp *= gain;
    f *= lacunarity;
  }
  return sum / norm;
}

// ---- Layers and stacks ------------------------------------------------------------------------------

export const BLEND_MODES = [
  "normal",
  "add",
  "multiply",
  "overlay",
  "softLight",
  "hardLight",
] as const;
export type BlendMode = (typeof BLEND_MODES)[number];

/** A mask limits where a layer acts: 1 = full effect, 0 = none. */
export const maskSchema = z.discriminatedUnion("kind", [
  /** A band of latitudes, in degrees, with soft edges. */
  z.object({
    kind: z.literal("lat"),
    fromDeg: z.number().min(-90).max(90),
    toDeg: z.number().min(-90).max(90),
    featherDeg: z.number().min(0).max(90).default(10),
    invert: z.boolean().default(false),
  }),
  /** A ready-made shape. "blob" is a large random patch (different for every seed). */
  z.object({
    kind: z.literal("named"),
    name: z.enum(["poles", "equator", "north", "south", "east", "west", "blob"]),
    invert: z.boolean().default(false),
  }),
]);
export type LayerMask = z.infer<typeof maskSchema>;

export const noiseLayerSchema = z.object({
  /** Stable id inside the stack, for the UI. */
  id: z.string().default(""),
  enabled: z.boolean().default(true),
  kind: z.enum(NOISE_KINDS),
  /** Features across the globe: 1 gives a few huge shapes, 4 gives dozens. Default 1.5. */
  scale: z.number().positive().default(1.5),
  /** How strongly the layer is mixed in: 0 nothing, 1 full. */
  strength: z.number().min(0).max(1).default(1),
  octaves: z.number().int().min(1).max(10).default(5),
  lacunarity: z.number().min(1).max(4).default(2),
  gain: z.number().min(0.1).max(1).default(0.5),
  /** Domain warp: how far (in features) a slow noise pushes the sampling point. 0 = off. */
  warp: z.number().min(0).max(3).default(0),
  /** The size of the warp's own noise, relative to the layer scale. */
  warpScale: z.number().positive().default(0.7),
  blend: z.enum(BLEND_MODES).default("normal"),
  invert: z.boolean().default(false),
  mask: maskSchema.nullable().default(null),
  /** Added to the stack seed for this layer: a different shape without touching the others. */
  seedOffset: z.number().int().default(0),
});
export type NoiseLayer = z.infer<typeof noiseLayerSchema>;
/** What you write for a layer: everything but the kind is optional. */
export type NoiseLayerInput = z.input<typeof noiseLayerSchema>;
export const noiseStackSchema = z.array(noiseLayerSchema);
export type NoiseStack = NoiseLayer[];

/** Fills in a layer's defaults. */
export function layer(input: NoiseLayerInput): NoiseLayer {
  return noiseLayerSchema.parse(input);
}

function maskValue(
  mask: LayerMask,
  lat: number,
  lon: number,
  x: number,
  y: number,
  z: number,
  seed: number,
) {
  let m: number;
  if (mask.kind === "lat") {
    const a = (Math.min(mask.fromDeg, mask.toDeg) * Math.PI) / 180;
    const b = (Math.max(mask.fromDeg, mask.toDeg) * Math.PI) / 180;
    const f = Math.max(1e-6, (mask.featherDeg * Math.PI) / 180);
    m = clamp((lat - a) / f + 0.5, 0, 1) * clamp((b - lat) / f + 0.5, 0, 1);
  } else {
    const soft = (t: number) => clamp(t, 0, 1);
    switch (mask.name) {
      case "poles":
        m = soft((Math.abs(lat) - 0.9) / 0.5);
        break;
      case "equator":
        m = soft(1 - Math.abs(lat) / 0.9);
        break;
      case "north":
        m = soft(lat / 0.5 + 0.5);
        break;
      case "south":
        m = soft(-lat / 0.5 + 0.5);
        break;
      case "east":
        m = soft(x / 0.3 + 0.5);
        break;
      case "west":
        m = soft(-x / 0.3 + 0.5);
        break;
      default:
        m = soft(
          fbm("perlin", x * 0.9 + 5, y * 0.9 + 5, z * 0.9 + 5, seed + 777, 2, 2, 0.5) * 2.2 + 0.5,
        );
        break;
    }
  }
  void lon;
  return mask.invert ? 1 - m : m;
}

function blendValue(mode: BlendMode, a: number, b: number): number {
  switch (mode) {
    case "normal":
      return b;
    case "add":
      return clamp(a + b - 0.5, 0, 1);
    case "multiply":
      return a * b;
    case "overlay":
      return a < 0.5 ? 2 * a * b : 1 - 2 * (1 - a) * (1 - b);
    case "hardLight":
      return b < 0.5 ? 2 * a * b : 1 - 2 * (1 - a) * (1 - b);
    case "softLight": {
      const d = a <= 0.25 ? ((16 * a - 12) * a + 4) * a : Math.sqrt(a);
      return b <= 0.5 ? a - (1 - 2 * b) * a * (1 - a) : a + (2 * b - 1) * (d - a);
    }
  }
}

export interface EvalOptions {
  /** Stretch the result to span exactly 0..1 (default true). */
  normalise?: boolean;
}

/** The unit signed value of a layer at a point, mapped to 0..1 (before blending). */
function layerValue(l: NoiseLayer, x: number, y: number, z: number, seed: number): number {
  let px = x * l.scale + 11.37;
  let py = y * l.scale + 7.91;
  let pz = z * l.scale + 3.53;
  if (l.warp > 0) {
    const ws = l.scale * l.warpScale;
    const wx = fbm("perlin", x * ws, y * ws, z * ws, seed + 1, 2, 2, 0.5);
    const wy = fbm("perlin", x * ws, y * ws, z * ws, seed + 2, 2, 2, 0.5);
    const wz = fbm("perlin", x * ws, y * ws, z * ws, seed + 3, 2, 2, 0.5);
    px += l.warp * wx * 2;
    py += l.warp * wy * 2;
    pz += l.warp * wz * 2;
  }
  const s = fbm(l.kind, px, py, pz, seed, l.octaves, l.lacunarity, l.gain);
  // Most of a sum of octaves sits well inside [-1, 1]; widen it so the final 0..1 uses the range.
  const v = clamp(0.5 + 0.5 * s * 1.6, 0, 1);
  return l.invert ? 1 - v : v;
}

/**
 * Evaluates one layer on its own over a grid (0..1, not stretched). Handy for a layer thumbnail.
 */
export function evalLayer(l: NoiseLayer, seed: number, grid: Grid, index = 0): Float32Array {
  const out = new Float32Array(grid.count);
  const s = hashInts(seed, index, l.seedOffset, 11) | 0;
  for (let i = 0; i < grid.count; i++) {
    out[i] = layerValue(l, grid.x[i]!, grid.y[i]!, grid.z[i]!, s);
  }
  return out;
}

/**
 * Mixes the stack, top layer last, into one field. Starts from flat mid-grey (0.5); each enabled
 * layer is blended over what is below it by its blend mode, then faded in by strength times its
 * mask. The result is stretched to span 0..1 unless `normalise` is false.
 *
 * The same `(stack, seed)` gives the same field at any grid size, apart from the stretch (which
 * uses the actual minimum and maximum, so a coarse grid can differ by a hair). When you need a
 * resolution-independent cut, such as "30% land", use `areaQuantile` rather than a fixed number.
 */
export function evalStack(
  stack: readonly NoiseLayer[],
  seed: number,
  grid: Grid,
  opts: EvalOptions = {},
): Float32Array {
  const acc = new Float32Array(grid.count).fill(0.5);
  stack.forEach((l, index) => {
    if (!l.enabled || l.strength <= 0) return;
    const s = hashInts(seed, index, l.seedOffset, 11) | 0;
    const mask = l.mask;
    for (let i = 0; i < grid.count; i++) {
      const x = grid.x[i]!;
      const y = grid.y[i]!;
      const z = grid.z[i]!;
      const v = layerValue(l, x, y, z, s);
      const a = acc[i]!;
      const m = mask ? maskValue(mask, grid.lat[i]!, grid.lon[i]!, x, y, z, s) : 1;
      acc[i] = a + (blendValue(l.blend, a, v) - a) * l.strength * m;
    }
  });
  if (opts.normalise ?? true) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < acc.length; i++) {
      const v = acc[i]!;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const span = hi - lo;
    if (span > 1e-9) for (let i = 0; i < acc.length; i++) acc[i] = (acc[i]! - lo) / span;
    else acc.fill(0.5);
  }
  return acc;
}

// ---- Presets --------------------------------------------------------------------------------------------

export interface NoisePreset {
  id: string;
  name: string;
  /** One line for the quick-start gallery. */
  blurb: string;
  /** The share of the surface that is continental crust when the stack is cut. 0..1. */
  landFraction: number;
  stack: NoiseStack;
}

const L = layer;

/** The quick-start gallery: ready-made stacks. Land fraction is what the crust stage cuts at. */
export const NOISE_PRESETS: readonly NoisePreset[] = [
  {
    id: "continents",
    name: "Continents",
    blurb: "A handful of broad continents with ragged coasts, like Earth.",
    landFraction: 0.3,
    stack: [
      L({ kind: "perlin", scale: 1.1, octaves: 5, warp: 0.35 }),
      L({ kind: "ridged", scale: 3, octaves: 4, blend: "add", strength: 0.25, seedOffset: 5 }),
    ],
  },
  {
    id: "archipelago",
    name: "Archipelago",
    blurb: "Many small and medium islands scattered across open ocean.",
    landFraction: 0.15,
    stack: [
      L({ kind: "perlin", scale: 3.4, octaves: 5, warp: 0.5 }),
      L({ kind: "value", scale: 7, octaves: 3, blend: "add", strength: 0.35, seedOffset: 3 }),
    ],
  },
  {
    id: "pangaea",
    name: "Pangaea",
    blurb: "One supercontinent ringed by a single world ocean.",
    landFraction: 0.35,
    stack: [
      L({ kind: "perlin", scale: 0.65, octaves: 4, warp: 0.25 }),
      L({ kind: "simplex", scale: 2.4, octaves: 4, blend: "add", strength: 0.2, seedOffset: 2 }),
    ],
  },
  {
    id: "two-worlds",
    name: "Two worlds",
    blurb: "Two large landmasses on opposite sides, separated by wide oceans.",
    landFraction: 0.3,
    stack: [
      L({
        kind: "perlin",
        scale: 1.3,
        octaves: 5,
        warp: 0.3,
        mask: { kind: "named", name: "east", invert: false },
      }),
      L({
        kind: "perlin",
        scale: 1.3,
        octaves: 5,
        warp: 0.3,
        seedOffset: 9,
        mask: { kind: "named", name: "west", invert: false },
      }),
      L({ kind: "simplex", scale: 3, octaves: 3, blend: "add", strength: 0.2, seedOffset: 4 }),
    ],
  },
  {
    id: "shattered",
    name: "Shattered",
    blurb: "A broken world of angular islands, straits and rift valleys.",
    landFraction: 0.3,
    stack: [
      L({ kind: "cells", scale: 2.2, octaves: 1 }),
      L({ kind: "ridged", scale: 2.6, octaves: 4, blend: "overlay", strength: 0.6, seedOffset: 7 }),
      L({ kind: "voronoi", scale: 3.2, octaves: 2, blend: "add", strength: 0.3, seedOffset: 8 }),
    ],
  },
  {
    id: "inland-seas",
    name: "Inland seas",
    blurb: "Mostly land, cut by large enclosed seas and gulfs.",
    landFraction: 0.58,
    stack: [
      L({ kind: "perlin", scale: 1.2, octaves: 5, warp: 0.5 }),
      L({
        kind: "turbulence",
        scale: 2.2,
        octaves: 3,
        blend: "add",
        strength: 0.35,
        seedOffset: 6,
      }),
    ],
  },
  {
    id: "water-world",
    name: "Water world",
    blurb: "Open ocean with only a few scattered island chains.",
    landFraction: 0.05,
    stack: [
      L({ kind: "perlin", scale: 2.6, octaves: 6, warp: 0.4 }),
      L({ kind: "ridged", scale: 4.5, octaves: 3, blend: "add", strength: 0.3, seedOffset: 1 }),
    ],
  },
  {
    id: "highlands",
    name: "Highlands",
    blurb: "Rugged, mountainous land with many ranges and few lowlands.",
    landFraction: 0.45,
    stack: [
      L({ kind: "perlin", scale: 1.5, octaves: 5, warp: 0.4 }),
      L({ kind: "ridged", scale: 2.8, octaves: 5, blend: "overlay", strength: 0.7, seedOffset: 2 }),
    ],
  },
];

/** Looks up a preset by id; falls back to the first. */
export function presetById(id: string): NoisePreset {
  return NOISE_PRESETS.find((p) => p.id === id) ?? NOISE_PRESETS[0]!;
}
