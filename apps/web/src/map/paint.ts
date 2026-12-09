/**
 * Paint items (stage 56): the pixels of a colour, a gradient or a noise pattern across a paint
 * item's frame. Pure, with no DOM: the map page puts the pixels in a canvas, and the map's renderer
 * draws them as it draws a picture, so paint goes through the same projections as images.
 *
 * Noise is sampled in three dimensions. On a globe each pixel is taken to its place on the sphere,
 * so a frame that goes all the way round has no seam at 180°. On a flat map the third dimension
 * only keeps patterns of different seeds apart.
 */
import type { MapPaint, NoisePattern } from "@frontier/schema";

type Noise = Extract<MapPaint, { kind: "noise" }>;
type Vec = [number, number, number];

/** A small seeded random number source (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0 || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The lattice of a seed: a shuffled table of 0–255, twice over. */
function lattice(seed: number): Uint8Array {
  const random = seeded(seed);
  const p = new Uint8Array(512);
  const order = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  for (let i = 0; i < 512; i++) p[i] = order[i & 255]!;
  return p;
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function grad(hash: number, x: number, y: number, z: number): number {
  const h = hash & 15;
  const u = h < 8 ? x : y;
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
}

/** Perlin's improved noise in three dimensions, about -1 to 1. */
function perlin(p: Uint8Array, x: number, y: number, z: number): number {
  const X = Math.floor(x) & 255;
  const Y = Math.floor(y) & 255;
  const Z = Math.floor(z) & 255;
  x -= Math.floor(x);
  y -= Math.floor(y);
  z -= Math.floor(z);
  const u = fade(x);
  const v = fade(y);
  const w = fade(z);
  const A = p[X]! + Y;
  const AA = p[A]! + Z;
  const AB = p[A + 1]! + Z;
  const B = p[X + 1]! + Y;
  const BA = p[B]! + Z;
  const BB = p[B + 1]! + Z;
  return lerp(
    lerp(
      lerp(grad(p[AA]!, x, y, z), grad(p[BA]!, x - 1, y, z), u),
      lerp(grad(p[AB]!, x, y - 1, z), grad(p[BB]!, x - 1, y - 1, z), u),
      v,
    ),
    lerp(
      lerp(grad(p[AA + 1]!, x, y, z - 1), grad(p[BA + 1]!, x - 1, y, z - 1), u),
      lerp(grad(p[AB + 1]!, x, y - 1, z - 1), grad(p[BB + 1]!, x - 1, y - 1, z - 1), u),
      v,
    ),
    w,
  );
}

/** A lattice point's own value, 0 to 1. */
const corner = (p: Uint8Array, x: number, y: number, z: number) =>
  p[(p[(p[x & 255]! + (y & 255)) & 511]! + (z & 255)) & 511]! / 255;

/** Value noise: smooth steps between random values at the lattice points, 0 to 1. */
function valueNoise(p: Uint8Array, x: number, y: number, z: number): number {
  const [X, Y, Z] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [u, v, w] = [fade(x - X), fade(y - Y), fade(z - Z)];
  const c = (i: number, j: number, k: number) => corner(p, X + i, Y + j, Z + k);
  return lerp(
    lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}

/** A random number for a point of space, 0 to 1: the same point gives the same number. */
function hash3(p: Uint8Array, x: number, y: number, z: number, salt = 0): number {
  const h =
    Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647);
  return corner(p, (h ^ salt) & 1023, (h >>> 10) & 1023, (h >>> 20) & 1023);
}

/** Worley noise: the distances to the nearest and second nearest of points scattered in cells. */
function worley(p: Uint8Array, x: number, y: number, z: number): [number, number] {
  const [X, Y, Z] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  let f1 = Infinity;
  let f2 = Infinity;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (let k = -1; k <= 1; k++) {
        const cx = X + i;
        const cy = Y + j;
        const cz = Z + k;
        const dx = cx + hash3(p, cx, cy, cz, 1) - x;
        const dy = cy + hash3(p, cx, cy, cz, 2) - y;
        const dz = cz + hash3(p, cx, cy, cz, 3) - z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < f1) {
          f2 = f1;
          f1 = d;
        } else if (d < f2) f2 = d;
      }
    }
  }
  return [f1, f2];
}

interface Fractal {
  octaves: number;
  roughness: number;
  lacunarity: number;
}

/** Layers of Perlin noise, each finer and fainter, shaped by `each`; 0 to 1. */
function layered(p: Uint8Array, [x, y, z]: Vec, f: Fractal, each: (n: number) => number): number {
  let sum = 0;
  let amp = 1;
  let total = 0;
  let freq = 1;
  for (let o = 0; o < f.octaves; o++) {
    sum += amp * each(perlin(p, x * freq, y * freq, z * freq));
    total += amp;
    amp *= f.roughness;
    freq *= f.lacunarity;
  }
  return total > 0 ? sum / total : 0;
}

const fbm = (p: Uint8Array, at: Vec, f: Fractal) => (layered(p, at, f, (n) => n) + 1) / 2;

/** One pattern's value at a point of noise space, 0 to 1. */
export function noiseAt(
  pattern: NoisePattern,
  p: Uint8Array,
  at: Vec,
  f: Fractal = { octaves: 5, roughness: 0.5, lacunarity: 2 },
): number {
  const [x, y, z] = at;
  switch (pattern) {
    case "uniform":
      return hash3(p, Math.floor(x * 4), Math.floor(y * 4), Math.floor(z * 4));
    case "gaussian": {
      // Box–Muller from two numbers of the point: most values near the middle.
      const a = Math.max(1e-6, hash3(p, Math.floor(x * 4), Math.floor(y * 4), Math.floor(z * 4)));
      const b = hash3(p, Math.floor(x * 4), Math.floor(y * 4), Math.floor(z * 4), 7);
      return 0.5 + 0.16 * Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b);
    }
    case "value":
      return valueNoise(p, x, y, z);
    case "perlin":
      return (perlin(p, x, y, z) + 1) / 2;
    case "fbm":
      return fbm(p, at, f);
    case "turbulence":
      return Math.min(1, 1.6 * layered(p, at, f, Math.abs));
    case "ridged":
      return layered(p, at, f, (n) => (1 - Math.abs(n)) ** 2);
    case "warped": {
      // Domain warping: fBm read at a place moved by three more fBm fields.
      const q: Vec = [
        fbm(p, [x + 1.7, y + 9.2, z], f),
        fbm(p, [x + 8.3, y + 2.8, z + 4.1], f),
        fbm(p, [x + 3.1, y + 5.9, z + 7.7], f),
      ];
      return fbm(p, [x + 4 * q[0], y + 4 * q[1], z + 4 * q[2]], f);
    }
    case "cells":
      return Math.min(1, worley(p, x, y, z)[0]);
    case "cracks": {
      const [f1, f2] = worley(p, x, y, z);
      return Math.min(1, (f2 - f1) * 3);
    }
  }
}

type Rgb = [number, number, number];
const rgbOf = (hex: string): Rgb => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];

/** How many pixels a side the paint is made at, for a frame of this shape. */
export function paintSize(paint: MapPaint, aspect: number): { w: number; h: number } {
  if (paint.kind === "colour") return { w: 4, h: 4 };
  const long = paint.kind === "gradient" ? 256 : 512;
  const a = Math.max(0.05, Math.min(20, aspect));
  return a >= 1
    ? { w: long, h: Math.max(2, Math.round(long / a)) }
    : { w: Math.max(2, Math.round(long * a)), h: long };
}

/** Where a frame lies, for noise on a globe: `[west, south, east, north]`; null on a flat map. */
export type Sphere = [number, number, number, number] | null;

/**
 * The paint's pixels, `w` by `h`, as RGBA from the top left. `aspect` is the frame's width over
 * its height on a flat map. On a globe, `sphere` is the frame's extent.
 */
export function paintPixels(
  paint: MapPaint,
  w: number,
  h: number,
  aspect = w / h,
  sphere: Sphere = null,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(w * h * 4);
  if (paint.kind === "colour") {
    const [r, g, b] = rgbOf(paint.colour);
    for (let i = 0; i < w * h; i++) out.set([r, g, b, 255], i * 4);
    return out;
  }
  if (paint.kind === "gradient") {
    const stops = [...paint.stops]
      .sort((a, b) => a.at - b.at)
      .map((s) => ({ at: s.at, rgb: rgbOf(s.colour) }));
    const angle = ((paint.angle ?? 0) * Math.PI) / 180;
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    const reach = (Math.abs(dx) + Math.abs(dy)) / 2;
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const u = (i + 0.5) / w - 0.5;
        const v = (j + 0.5) / h - 0.5;
        const t =
          paint.shape === "radial"
            ? Math.min(1, Math.hypot(u, v) / 0.5)
            : Math.max(0, Math.min(1, 0.5 + (u * dx + v * dy) / (2 * reach)));
        out.set([...colourAt(stops, t), 255], (j * w + i) * 4);
      }
    }
    return out;
  }
  return noisePixels(paint, w, h, aspect, sphere, out);
}

function colourAt(stops: { at: number; rgb: Rgb }[], t: number): Rgb {
  if (t <= stops[0]!.at) return stops[0]!.rgb;
  for (let k = 1; k < stops.length; k++) {
    const b = stops[k]!;
    if (t <= b.at) {
      const a = stops[k - 1]!;
      const s = b.at > a.at ? (t - a.at) / (b.at - a.at) : 1;
      return [
        lerp(a.rgb[0], b.rgb[0], s),
        lerp(a.rgb[1], b.rgb[1], s),
        lerp(a.rgb[2], b.rgb[2], s),
      ];
    }
  }
  return stops[stops.length - 1]!.rgb;
}

function noisePixels(
  paint: Noise,
  w: number,
  h: number,
  aspect: number,
  sphere: Sphere,
  out: Uint8ClampedArray<ArrayBuffer>,
): Uint8ClampedArray<ArrayBuffer> {
  const p = lattice(paint.seed);
  const f: Fractal = {
    octaves: paint.octaves ?? 5,
    roughness: paint.roughness ?? 0.5,
    lacunarity: paint.lacunarity ?? 2,
  };
  const contrast = paint.contrast ?? 1;
  const [lo, hi] = [rgbOf(paint.colours[0]), rgbOf(paint.colours[1])];
  const offset = (paint.seed % 997) * 1.37;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const u = (i + 0.5) / w;
      const v = (j + 0.5) / h;
      let at: Vec;
      if (sphere) {
        const [west, south, east, north] = sphere;
        const lon = ((west + (east - west) * u) * Math.PI) / 180;
        const lat = ((north + (south - north) * v) * Math.PI) / 180;
        // About `scale` features across the frame's width, measured round the equator.
        const across = Math.max(1e-3, ((east - west) * Math.PI) / 180);
        const k = paint.scale / across;
        at = [
          Math.cos(lat) * Math.cos(lon) * k,
          Math.cos(lat) * Math.sin(lon) * k,
          Math.sin(lat) * k + offset,
        ];
      } else {
        at = [u * paint.scale, (v * paint.scale) / aspect, offset];
      }
      const n = noiseAt(paint.pattern, p, at, f);
      const t = Math.max(0, Math.min(1, 0.5 + (n - 0.5) * contrast));
      out.set(
        [lerp(lo[0], hi[0], t), lerp(lo[1], hi[1], t), lerp(lo[2], hi[2], t), 255],
        (j * w + i) * 4,
      );
    }
  }
  return out;
}

/** What new paint is: a warm wash over the whole map, multiplied in. */
export const NEW_PAINT: MapPaint = { kind: "colour", colour: "#c9a26b" };

/** The settings a pattern starts with when it is chosen. */
export function noiseDefaults(pattern: NoisePattern, seed: number): Noise {
  const fractal = ["fbm", "turbulence", "ridged", "warped"].includes(pattern);
  return {
    kind: "noise",
    pattern,
    colours: ["#ffffff", "#5a4632"],
    scale: pattern === "uniform" || pattern === "gaussian" ? 120 : fractal ? 4 : 8,
    seed,
    ...(fractal ? { octaves: 5, roughness: 0.5, lacunarity: 2 } : {}),
  };
}

/** The words of each pattern, by family, for the panel. */
export const PATTERN_FAMILIES: { family: string; patterns: [NoisePattern, string][] }[] = [
  {
    family: "Grain",
    patterns: [
      ["uniform", "Uniform"],
      ["gaussian", "Gaussian"],
    ],
  },
  {
    family: "Smooth",
    patterns: [
      ["value", "Value"],
      ["perlin", "Perlin"],
    ],
  },
  {
    family: "Fractal",
    patterns: [
      ["fbm", "fBm"],
      ["turbulence", "Turbulence"],
      ["ridged", "Ridged"],
      ["warped", "Warped"],
    ],
  },
  {
    family: "Cells",
    patterns: [
      ["cells", "Cells"],
      ["cracks", "Cracks"],
    ],
  },
];
