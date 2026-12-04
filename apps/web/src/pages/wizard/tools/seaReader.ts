/**
 * Reading the sea off a coloured map: the author clicks the sea, says how close a colour must be,
 * says whether only the sea that touches the click counts (so a coast stops it, which is what lets
 * black line art work), leaves out boxes (a title, a watermark) and paints over mistakes (lettering
 * in the sea, an iceberg). The answer is a class for every pixel: land, sea, or "not the map".
 * Pixels that are not the map are never counted as sea (or land) in any share, and the mask the
 * world is made from gives them what their nearest neighbour has. Pure: no browser in here.
 */
import type { ImportPicture } from "./importModel.ts";
import { type Box, WORLD_BOX } from "./importModel.ts";

export const LAND = 0;
export const SEA = 1;
export const GAP = 2;
export type PixelClass = typeof LAND | typeof SEA | typeof GAP;

export interface RgbaPicture {
  width: number;
  height: number;
  /** RGBA bytes, row 0 at the north. */
  data: ArrayLike<number>;
}

/** A box left out, as shares of the picture across and down (0 to 1). */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** One brush stroke: a set of points (shares across and down, 0 to 1) painted with a round brush. */
export interface Stroke {
  paint: PixelClass;
  /** The brush's radius as a share of the picture's width. */
  radius: number;
  points: [number, number][];
}

export interface ReaderSettings {
  /** The clicked pixel as shares across and down; null before the sea has been clicked. */
  seed: [number, number] | null;
  /** How close a colour must be to the clicked one, 0 to 1 (of the longest distance between two colours). */
  tolerance: number;
  /** Only the sea that touches the click, stopped by coasts. */
  touching: boolean;
  /** Boxes left out and brush strokes, in the order they were made: a later mark paints over an earlier one. */
  marks: Mark[];
}

export type Mark = { kind: "box"; rect: Rect } | { kind: "stroke"; stroke: Stroke };

export const DEFAULT_READER: ReaderSettings = {
  seed: null,
  tolerance: 0.1,
  touching: true,
  marks: [],
};

/**
 * The slider's position (0 to 100) and the tolerance it means: a curve, so the low end has fine
 * steps (where a flat sea and its coast are told apart) and the high end is still reachable.
 */
export const toleranceOf = (position: number): number =>
  0.4 * (Math.min(100, Math.max(0, position)) / 100) ** 2;
export const positionOf = (tolerance: number): number =>
  Math.round(100 * Math.sqrt(Math.min(0.4, Math.max(0, tolerance)) / 0.4));

const MAX_DIST = Math.sqrt(3 * 255 * 255);

/** The colour at a pixel: the mean of the pixels within `r` of it, so a speck of texture does not decide. */
export function colourAt(p: RgbaPicture, x: number, y: number, r = 2): [number, number, number] {
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let n = 0;
  for (let yy = Math.max(0, y - r); yy <= Math.min(p.height - 1, y + r); yy++)
    for (let xx = Math.max(0, x - r); xx <= Math.min(p.width - 1, x + r); xx++) {
      const o = (yy * p.width + xx) * 4;
      sr += p.data[o]!;
      sg += p.data[o + 1]!;
      sb += p.data[o + 2]!;
      n++;
    }
  return [sr / n, sg / n, sb / n];
}

const pixelOf = (p: RgbaPicture, s: [number, number]): [number, number] => [
  Math.min(p.width - 1, Math.max(0, Math.floor(s[0] * p.width))),
  Math.min(p.height - 1, Math.max(0, Math.floor(s[1] * p.height))),
];

/** The pixel columns and rows a left-out box covers. */
function rectPixels(p: RgbaPicture, r: Rect): [number, number, number, number] {
  const x0 = Math.max(0, Math.floor(Math.min(r.x0, r.x1) * p.width));
  const x1 = Math.min(p.width, Math.ceil(Math.max(r.x0, r.x1) * p.width));
  const y0 = Math.max(0, Math.floor(Math.min(r.y0, r.y1) * p.height));
  const y1 = Math.min(p.height, Math.ceil(Math.max(r.y0, r.y1) * p.height));
  return [x0, y0, x1, y1];
}

/** Paints a round dab of class `value` (centre and radius in pixels). */
export function paintDisc(
  cls: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  value: PixelClass,
): void {
  const r2 = radius * radius;
  for (
    let y = Math.max(0, Math.floor(cy - radius));
    y <= Math.min(h - 1, Math.ceil(cy + radius));
    y++
  )
    for (
      let x = Math.max(0, Math.floor(cx - radius));
      x <= Math.min(w - 1, Math.ceil(cx + radius));
      x++
    )
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) cls[y * w + x] = value;
}

/** A stroke painted along its points, with a dab at least every half radius. */
export function paintStroke(cls: Uint8Array, w: number, h: number, s: Stroke): void {
  const radius = Math.max(0.5, s.radius * w);
  let prev: [number, number] | null = null;
  for (const [u, v] of s.points) {
    const x = u * w;
    const y = v * h;
    if (prev) {
      const steps = Math.max(1, Math.ceil(Math.hypot(x - prev[0], y - prev[1]) / (radius / 2)));
      for (let k = 1; k <= steps; k++)
        paintDisc(
          cls,
          w,
          h,
          prev[0] + ((x - prev[0]) * k) / steps,
          prev[1] + ((y - prev[1]) * k) / steps,
          radius,
          s.paint,
        );
    } else paintDisc(cls, w, h, x, y, radius, s.paint);
    prev = [x, y];
  }
}

/**
 * The sea of a picture as the settings say, before brushes and left-out boxes: a pixel is sea when
 * its colour is within the tolerance of the clicked colour and, when `touching`, it can be reached
 * from the click through such pixels (four ways). Everything else is land.
 */
export function findSea(
  p: RgbaPicture,
  s: Pick<ReaderSettings, "seed" | "tolerance" | "touching">,
): Uint8Array {
  const { width: w, height: h } = p;
  const cls = new Uint8Array(w * h).fill(LAND);
  // Transparent pixels are not the map: they are neither sea nor land, and the fill never enters them.
  for (let i = 0; i < w * h; i++) if (p.data[i * 4 + 3]! < 128) cls[i] = GAP;
  if (!s.seed) return cls;
  const [sx, sy] = pixelOf(p, s.seed);
  const [cr, cg, cb] = colourAt(p, sx, sy);
  const limit = (s.tolerance * MAX_DIST) ** 2;
  const near = (i: number): boolean => {
    const o = i * 4;
    const dr = p.data[o]! - cr;
    const dg = p.data[o + 1]! - cg;
    const db = p.data[o + 2]! - cb;
    return dr * dr + dg * dg + db * db <= limit;
  };
  if (!s.touching) {
    for (let i = 0; i < w * h; i++) if (cls[i] === LAND && near(i)) cls[i] = SEA;
    return cls;
  }
  if (!near(sy * w + sx)) {
    // The click itself is the reference colour, so it is always sea.
    cls[sy * w + sx] = SEA;
  }
  const stack = new Int32Array(w * h);
  let top = 0;
  const start = sy * w + sx;
  cls[start] = SEA;
  stack[top++] = start;
  while (top > 0) {
    const i = stack[--top]!;
    const x = i % w;
    const y = (i - x) / w;
    const visit = (j: number) => {
      if (cls[j] === LAND && near(j)) {
        cls[j] = SEA;
        stack[top++] = j;
      }
    };
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (y > 0) visit(i - w);
    if (y < h - 1) visit(i + w);
  }
  return cls;
}

/** The sea found, then the boxes left out, then the brushes in the order they were painted. */
export function readMap(p: RgbaPicture, s: ReaderSettings, base?: Uint8Array): Uint8Array {
  const cls = base ? Uint8Array.from(base) : findSea(p, s);
  for (const m of s.marks) {
    if (m.kind === "stroke") paintStroke(cls, p.width, p.height, m.stroke);
    else {
      const [x0, y0, x1, y1] = rectPixels(p, m.rect);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) cls[y * p.width + x] = GAP;
    }
  }
  return cls;
}

/** The weight of each row: the area it stands for on the sphere. */
function rowWeights(h: number, box: Box): Float64Array {
  const out = new Float64Array(h);
  const d = Math.PI / 180;
  for (let y = 0; y < h; y++) {
    const lat = box.latMaxDeg - ((y + 0.5) / h) * (box.latMaxDeg - box.latMinDeg);
    out[y] = Math.max(0.0005, Math.cos(lat * d));
  }
  return out;
}

export interface ReadShare {
  /** Land as a share of what is the map (sea and land, not the gaps), by area; 0 when nothing is the map. */
  land: number;
  /** The share of the picture that is not the map. */
  gap: number;
}

/** The land share by area, with pixels that are not the map left out of both sides. */
export function readShare(cls: Uint8Array, w: number, h: number, box: Box = WORLD_BOX): ReadShare {
  const rows = rowWeights(h, box);
  let land = 0;
  let sea = 0;
  let gap = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = cls[y * w + x];
      if (c === LAND) land += rows[y]!;
      else if (c === SEA) sea += rows[y]!;
      else gap += rows[y]!;
    }
  const mapped = land + sea;
  return { land: mapped > 0 ? land / mapped : 0, gap: gap + mapped > 0 ? gap / (gap + mapped) : 0 };
}

/**
 * The land mask the world is made from: 1 for land and 0 for sea. Pixels that are not the map take
 * what the nearest pixel that is the map has (found by spreading outwards), so they add no coast of
 * their own; with no map at all, they are sea.
 */
export function maskOf(cls: Uint8Array, w: number, h: number): ImportPicture {
  const pixels = new Float32Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  const seen = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (cls[i] !== GAP) {
      pixels[i] = cls[i] === LAND ? 1 : 0;
      seen[i] = 1;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = queue[head++]!;
    const x = i % w;
    const y = (i - x) / w;
    const spread = (j: number) => {
      if (!seen[j]) {
        seen[j] = 1;
        pixels[j] = pixels[i]!;
        queue[tail++] = j;
      }
    };
    if (x > 0) spread(i - 1);
    if (x < w - 1) spread(i + 1);
    if (y > 0) spread(i - w);
    if (y < h - 1) spread(i + w);
  }
  return { width: w, height: h, pixels };
}

/** The colours of the overlay on the picture: sea tinted blue, left-out pixels hatched grey, land clear. */
export function overlayPixels(p: RgbaPicture, cls: Uint8Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(p.width * p.height * 4);
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) {
      const i = y * p.width + x;
      const o = i * 4;
      let r = p.data[o]!;
      let g = p.data[o + 1]!;
      let b = p.data[o + 2]!;
      if (cls[i] === LAND) {
        // Land is tinted lightly, so the legend's swatches match what is on the picture.
        r = r * 0.8 + 201 * 0.2;
        g = g * 0.8 + 185 * 0.2;
        b = b * 0.8 + 143 * 0.2;
      } else if (cls[i] === SEA) {
        r = r * 0.45 + 20 * 0.55;
        g = g * 0.45 + 90 * 0.55;
        b = b * 0.45 + 220 * 0.55;
      } else if (cls[i] === GAP) {
        const stripe = (x + y) % 6 < 3;
        r = stripe ? 120 : 190;
        g = stripe ? 120 : 190;
        b = stripe ? 120 : 190;
      }
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = 255;
    }
  return out;
}

/** The words for the land share, saying what was left out. */
export function readWords(share: ReadShare): string {
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  return share.gap > 0.0005
    ? `Land is ${pct(share.land)} of the map. ${pct(share.gap)} of the picture is left out and counts as neither sea nor land.`
    : `Land is ${pct(share.land)} of the map.`;
}
