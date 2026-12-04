/**
 * Putting a coloured grid on screen: an orthographic globe and an equirectangular flat map,
 * both drawn by looking up, for each output pixel, the grid cell under it (inverse projection).
 * Also the maths a UI needs around that: which point of the world is under the pointer, and where
 * on screen a point of the world is, for drawing overlays and features.
 *
 * Pure: they fill plain `{ data, width, height }` RGBA buffers, no canvas, so it all runs in a
 * worker. Angles are radians. Pixel coordinates are continuous: pixel (i, j) covers
 * [i, i+1) by [j, j+1), so its centre is (i + 0.5, j + 0.5).
 */
import { type Grid, type Raster, cellAt, toEquirect } from "../core/grid.ts";
import { type Vec3, clamp, vecToLatLon } from "../core/util.ts";

/** A picture: RGBA bytes, row 0 at the top. */
export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export function makeBuffer(width: number, height: number): PixelBuffer {
  return { data: new Uint8ClampedArray(width * height * 4), width, height };
}

export interface PixelPoint {
  x: number;
  y: number;
}

export interface RenderOptions {
  /** Blend between neighbouring cells (bilinear) instead of showing square-ish cells. */
  smooth?: boolean;
  /**
   * Make up finer detail where a cell is many pixels across (a zoomed-in picture), instead of a
   * soft blend of a few cells: the point looked up is moved a little by noise, so an edge between
   * two kinds of ground runs in a curve, the blend between cells stays soft, and a faint grain
   * is added. Only for pictures of kinds of ground (the satellite view), never for a measured
   * quantity. Does nothing until a cell is wider than `DETAIL_FROM` pixels.
   */
  detail?: boolean;
}

/** How much of the made-up detail water gets: a little, so the sea stays smooth. */
export const WATER_DETAIL = 0.15;

/** How much of the bending of the cell edges water gets (the blend there stays the soft bilinear one). */
export const WATER_BEND = 0.6;

/** A cell this many pixels across or less is drawn as it is; wider, detail is made up. */
export const DETAIL_FROM = 6;

/** How much made-up detail a picture gets: 0 up to `DETAIL_FROM` pixels to a cell, 1 from 2.5 times as wide. */
export function detailAmount(cellPixels: number): number {
  return Math.max(0, Math.min(1, (cellPixels - DETAIL_FROM) / (DETAIL_FROM * 1.5)));
}

/** How many pixels a cell is across where a view is magnified: `pixelsPerRadian` times the cell's angle. */
export const cellPixels = (grid: Grid, pixelsPerRadian: number): number =>
  (pixelsPerRadian * (Math.PI / 2)) / grid.n;

/** Three noise values in -1..1 from one hash of a lattice point. */
function lattice(ix: number, iy: number, iz: number, out: Float64Array, k: number): void {
  let h = Math.imul(ix, 0x27d4eb2d) + Math.imul(iy, 0x165667b1) + Math.imul(iz, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  out[k] = (h & 1023) / 511.5 - 1;
  out[k + 1] = ((h >>> 10) & 1023) / 511.5 - 1;
  out[k + 2] = ((h >>> 20) & 1023) / 511.5 - 1;
}

const corner = new Float64Array(24);

/** Smooth value noise in 3D with three independent channels, written into `out[0..2]`. */
function noise3(x: number, y: number, z: number, out: Float64Array): void {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const fz = Math.floor(z);
  const tx = x - fx;
  const ty = y - fy;
  const tz = z - fz;
  const u = tx * tx * (3 - 2 * tx);
  const v = ty * ty * (3 - 2 * ty);
  const w = tz * tz * (3 - 2 * tz);
  for (let c = 0; c < 8; c++)
    lattice(fx + (c & 1), fy + ((c >> 1) & 1), fz + (c >> 2), corner, c * 3);
  for (let ch = 0; ch < 3; ch++) {
    const c0 = corner[ch]!;
    const x0 = c0 + (corner[3 + ch]! - c0) * u;
    const c2 = corner[6 + ch]!;
    const x1 = c2 + (corner[9 + ch]! - c2) * u;
    const c4 = corner[12 + ch]!;
    const x2 = c4 + (corner[15 + ch]! - c4) * u;
    const c6 = corner[18 + ch]!;
    const x3 = c6 + (corner[21 + ch]! - c6) * u;
    const y0 = x0 + (x1 - x0) * v;
    const y1 = x2 + (x3 - x2) * v;
    out[ch] = y0 + (y1 - y0) * w;
  }
}

const noiseA = new Float64Array(3);
const noiseB = new Float64Array(3);

// ---- Smooth sampling -----------------------------------------------------------------------------------

/**
 * Writes the colour at a point into `data[o..o+3]`: the cell's own colour, or with `smooth` a
 * bilinear blend of it with the three neighbours the point leans toward. The neighbours come from
 * the grid's own neighbour tables, so blending is right across cube-face edges. Returns nothing;
 * alpha is left to the caller.
 */
function lookup(
  grid: Grid,
  colours: Uint8ClampedArray,
  x: number,
  y: number,
  z: number,
  smooth: boolean,
  data: Uint8ClampedArray,
  o: number,
  detail = 0,
): void {
  let grain = 1;
  let c = cellAt(grid, x, y, z);
  if (detail > 0) {
    // The point is bent by smooth noise of about a cell, so a boundary between two cells is a curve
    // and not a straight line along the grid. Water bends a little less (and keeps a soft blend).
    // (A cell is water where it is clearly more blue than red.)
    const k0 = c * 4;
    const water = colours[k0 + 2]! - colours[k0]! > 40;
    const cell = Math.PI / 2 / grid.n;
    const f1 = 0.7 / cell;
    const f2 = 1.9 / cell;
    noise3(x * f1, y * f1, z * f1, noiseA);
    noise3(x * f2 + 17.3, y * f2 - 4.1, z * f2 + 9.7, noiseB);
    const amp = detail * cell * (water ? WATER_BEND : 1);
    x += amp * (0.75 * noiseA[0]! + 0.4 * noiseB[0]!);
    y += amp * (0.75 * noiseA[1]! + 0.4 * noiseB[1]!);
    z += amp * (0.75 * noiseA[2]! + 0.4 * noiseB[2]!);
    const len = Math.hypot(x, y, z);
    x /= len;
    y /= len;
    z /= len;
    grain = 1 + detail * (water ? WATER_DETAIL : 1) * 0.05 * noiseA[2]!;
    c = cellAt(grid, x, y, z);
  }
  if (!smooth) {
    const k = c * 4;
    data[o] = colours[k]!;
    data[o + 1] = colours[k + 1]!;
    data[o + 2] = colours[k + 2]!;
    return;
  }
  const gx = grid.x;
  const gy = grid.y;
  const gz = grid.z;
  const n4 = grid.nbr4;
  const east = n4[c * 4]!;
  const west = n4[c * 4 + 1]!;
  const north = n4[c * 4 + 2]!;
  const south = n4[c * 4 + 3]!;
  const dx = x - gx[c]!;
  const dy = y - gy[c]!;
  const dz = z - gz[c]!;
  // How far along the east-west and north-south axes of the cell the point lies, in cells.
  const ex = gx[east]! - gx[west]!;
  const ey = gy[east]! - gy[west]!;
  const ez = gz[east]! - gz[west]!;
  const nx = gx[north]! - gx[south]!;
  const ny = gy[north]! - gy[south]!;
  const nz = gz[north]! - gz[south]!;
  const a = (2 * (dx * ex + dy * ey + dz * ez)) / (ex * ex + ey * ey + ez * ez + 1e-30);
  const b = (2 * (dx * nx + dy * ny + dz * nz)) / (nx * nx + ny * ny + nz * nz + 1e-30);
  const ta = Math.min(1, Math.abs(a));
  const tb = Math.min(1, Math.abs(b));
  const sideX = a >= 0 ? east : west;
  const sideY = b >= 0 ? north : south;
  const diag = grid.nbr8[c * 8 + (a >= 0 ? (b >= 0 ? 4 : 6) : b >= 0 ? 5 : 7)]!;
  const w0 = (1 - ta) * (1 - tb);
  const w1 = ta * (1 - tb);
  const w2 = (1 - ta) * tb;
  const w3 = ta * tb;
  const k0 = c * 4;
  const k1 = sideX * 4;
  const k2 = sideY * 4;
  const k3 = diag * 4;
  for (let ch = 0; ch < 3; ch++) {
    data[o + ch] =
      colours[k0 + ch]! * w0 +
      colours[k1 + ch]! * w1 +
      colours[k2 + ch]! * w2 +
      colours[k3 + ch]! * w3;
  }
  if (grain !== 1) {
    data[o] = data[o]! * grain;
    data[o + 1] = data[o + 1]! * grain;
    data[o + 2] = data[o + 2]! * grain;
  }
}

// ---- Globe ---------------------------------------------------------------------------------------------

/** Where the globe looks: the point at the centre, and how much it is magnified (1 fits the view). */
export interface GlobeCamera {
  lon: number;
  lat: number;
  zoom: number;
}

/** The globe's radius in pixels in a w by h view. At zoom 1 it fills 96% of the shorter side. */
export function globeRadius(w: number, h: number, camera: GlobeCamera): number {
  return 0.48 * Math.min(w, h) * camera.zoom;
}

interface Basis {
  f: Vec3;
  e: Vec3;
  n: Vec3;
}

function basisOf(camera: GlobeCamera): Basis {
  const cl = Math.cos(camera.lat);
  const sl = Math.sin(camera.lat);
  const so = Math.sin(camera.lon);
  const co = Math.cos(camera.lon);
  const f: Vec3 = [cl * so, sl, cl * co];
  const e: Vec3 = [co, 0, -so];
  // North = f x e.
  const n: Vec3 = [f[1] * e[2] - f[2] * e[1], f[2] * e[0] - f[0] * e[2], f[0] * e[1] - f[1] * e[0]];
  return { f, e, n };
}

/**
 * Draws the globe into `target` by inverse orthographic projection: north up, the camera point at
 * the centre. Each pixel inside the disc gets its cell's colour darkened toward the limb; pixels
 * outside are fully transparent, and the rim is anti-aliased.
 */
export function renderGlobe(
  target: PixelBuffer,
  grid: Grid,
  cellColours: Uint8ClampedArray,
  camera: GlobeCamera,
  opts: RenderOptions = {},
): void {
  const { width: w, height: h, data } = target;
  const smooth = opts.smooth === true;
  const R = globeRadius(w, h, camera);
  const detail = smooth && opts.detail === true ? detailAmount(cellPixels(grid, R)) : 0;
  const { f, e, n } = basisOf(camera);
  for (let py = 0; py < h; py++) {
    const sy = (h / 2 - (py + 0.5)) / R;
    for (let px = 0; px < w; px++) {
      const o = (py * w + px) * 4;
      let sx = (px + 0.5 - w / 2) / R;
      let y = sy;
      const r2 = sx * sx + y * y;
      let cover = 1;
      let mu = 0;
      if (r2 >= 1) {
        const r = Math.sqrt(r2);
        cover = clamp((1 - r) * R + 0.5, 0, 1);
        if (cover <= 0) {
          data[o] = 0;
          data[o + 1] = 0;
          data[o + 2] = 0;
          data[o + 3] = 0;
          continue;
        }
        sx /= r;
        y /= r;
      } else {
        mu = Math.sqrt(1 - r2);
        if (R * (1 - Math.sqrt(r2)) < 0.5) cover = clamp((1 - Math.sqrt(r2)) * R + 0.5, 0, 1);
      }
      const vx = f[0] * mu + e[0] * sx + n[0] * y;
      const vy = f[1] * mu + e[1] * sx + n[1] * y;
      const vz = f[2] * mu + e[2] * sx + n[2] * y;
      lookup(grid, cellColours, vx, vy, vz, smooth, data, o, detail);
      const limb = 0.4 + 0.6 * Math.sqrt(mu);
      data[o] = data[o]! * limb;
      data[o + 1] = data[o + 1]! * limb;
      data[o + 2] = data[o + 2]! * limb;
      data[o + 3] = 255 * cover;
    }
  }
}

/** The point of the world under pixel (px, py), or null off the disc. */
export function pickGlobe(
  px: number,
  py: number,
  w: number,
  h: number,
  camera: GlobeCamera,
): Vec3 | null {
  const R = globeRadius(w, h, camera);
  const sx = (px - w / 2) / R;
  const sy = (h / 2 - py) / R;
  const r2 = sx * sx + sy * sy;
  if (!(r2 <= 1)) return null;
  const mu = Math.sqrt(1 - r2);
  const { f, e, n } = basisOf(camera);
  return [
    f[0] * mu + e[0] * sx + n[0] * sy,
    f[1] * mu + e[1] * sx + n[1] * sy,
    f[2] * mu + e[2] * sx + n[2] * sy,
  ];
}

/** Where a point of the world is on screen, or null when it is on the far side of the globe. */
export function projectGlobe(
  vec: Vec3,
  w: number,
  h: number,
  camera: GlobeCamera,
): PixelPoint | null {
  const { f, e, n } = basisOf(camera);
  const depth = vec[0] * f[0] + vec[1] * f[1] + vec[2] * f[2];
  if (depth < 0) return null;
  const R = globeRadius(w, h, camera);
  const sx = vec[0] * e[0] + vec[1] * e[1] + vec[2] * e[2];
  const sy = vec[0] * n[0] + vec[1] * n[1] + vec[2] * n[2];
  return { x: w / 2 + sx * R, y: h / 2 - sy * R };
}

// ---- Flat map --------------------------------------------------------------------------------------------

/**
 * An equirectangular view: longitude and latitude map to x and y at the same scale. At zoom 1 the
 * whole world fits (a 2:1 view is filled exactly; a taller one has bars above and below, a wider
 * one repeats the world sideways). `centreLat` defaults to 0.
 */
export interface FlatView {
  centreLon: number;
  centreLat?: number;
  zoom?: number;
}

/** Pixels per radian of a flat view in a w by h picture. */
export function flatScale(w: number, h: number, view: FlatView): number {
  return Math.min(w / (2 * Math.PI), h / Math.PI) * (view.zoom ?? 1);
}

const wrapPi = (a: number): number => a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));

/**
 * The last flat view's cell-per-pixel table. Redrawing the same view with new colours (the month
 * slider, a stage finishing) then skips the expensive part, finding each pixel's cell.
 */
let flatCache: { key: string; cells: Int32Array } | null = null;

function flatCells(w: number, h: number, grid: Grid, view: FlatView): Int32Array {
  const key = `${grid.n}|${w}|${h}|${view.centreLon}|${view.centreLat ?? 0}|${view.zoom ?? 1}`;
  if (flatCache?.key === key) return flatCache.cells;
  const s = flatScale(w, h, view);
  const centreLat = view.centreLat ?? 0;
  const sinLon = new Float64Array(w);
  const cosLon = new Float64Array(w);
  for (let px = 0; px < w; px++) {
    const lon = view.centreLon + (px + 0.5 - w / 2) / s;
    sinLon[px] = Math.sin(lon);
    cosLon[px] = Math.cos(lon);
  }
  const cells = new Int32Array(w * h);
  const half = Math.PI / 2;
  for (let py = 0; py < h; py++) {
    const lat = centreLat - (py + 0.5 - h / 2) / s;
    if (lat > half || lat < -half) {
      cells.fill(-1, py * w, (py + 1) * w);
      continue;
    }
    const cl = Math.cos(lat);
    const sl = Math.sin(lat);
    for (let px = 0; px < w; px++) {
      cells[py * w + px] = cellAt(grid, cl * sinLon[px]!, sl, cl * cosLon[px]!);
    }
  }
  flatCache = { key, cells };
  return cells;
}

/** Draws the flat map into `target`. Rows beyond the poles are transparent. */
export function renderFlat(
  target: PixelBuffer,
  grid: Grid,
  cellColours: Uint8ClampedArray,
  view: FlatView,
  opts: RenderOptions = {},
): void {
  const { width: w, height: h, data } = target;
  if (opts.smooth !== true) {
    const cells = flatCells(w, h, grid, view);
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i]! * 4;
      const o = i * 4;
      if (c < 0) {
        data[o + 3] = 0;
        continue;
      }
      data[o] = cellColours[c]!;
      data[o + 1] = cellColours[c + 1]!;
      data[o + 2] = cellColours[c + 2]!;
      data[o + 3] = 255;
    }
    return;
  }
  const s = flatScale(w, h, view);
  const detail = opts.detail === true ? detailAmount(cellPixels(grid, s)) : 0;
  const centreLat = view.centreLat ?? 0;
  const sinLon = new Float64Array(w);
  const cosLon = new Float64Array(w);
  for (let px = 0; px < w; px++) {
    const lon = view.centreLon + (px + 0.5 - w / 2) / s;
    sinLon[px] = Math.sin(lon);
    cosLon[px] = Math.cos(lon);
  }
  const half = Math.PI / 2;
  for (let py = 0; py < h; py++) {
    const lat = centreLat - (py + 0.5 - h / 2) / s;
    const row = py * w * 4;
    if (lat > half || lat < -half) {
      data.fill(0, row, row + w * 4);
      continue;
    }
    const cl = Math.cos(lat);
    const sl = Math.sin(lat);
    for (let px = 0; px < w; px++) {
      const o = row + px * 4;
      lookup(grid, cellColours, cl * sinLon[px]!, sl, cl * cosLon[px]!, true, data, o, detail);
      data[o + 3] = 255;
    }
  }
}

/** The point of the world under pixel (px, py) of a flat view, or null above or below the poles. */
export function pickFlat(
  px: number,
  py: number,
  w: number,
  h: number,
  view: FlatView,
): Vec3 | null {
  const s = flatScale(w, h, view);
  const lat = (view.centreLat ?? 0) - (py - h / 2) / s;
  if (lat > Math.PI / 2 || lat < -Math.PI / 2) return null;
  const lon = view.centreLon + (px - w / 2) / s;
  const cl = Math.cos(lat);
  return [cl * Math.sin(lon), Math.sin(lat), cl * Math.cos(lon)];
}

/**
 * Where a point of the world is on a flat view. The x is the copy of the world nearest the
 * centre, so a line crossing the seam at 180 degrees jumps by about one world width: a polyline
 * drawer should break the line when consecutive x values differ by more than half of that.
 * Returns null only for a non-finite vector.
 */
export function projectFlat(vec: Vec3, w: number, h: number, view: FlatView): PixelPoint | null {
  if (!Number.isFinite(vec[0] + vec[1] + vec[2])) return null;
  const s = flatScale(w, h, view);
  const { lat, lon } = vecToLatLon(vec);
  return {
    x: w / 2 + wrapPi(lon - view.centreLon) * s,
    y: h / 2 - (lat - (view.centreLat ?? 0)) * s,
  };
}

// ---- Pictures for export -----------------------------------------------------------------------------------

/** A 2:1 equirectangular picture of the whole world, west edge at -180 degrees, for export. */
export function renderEquirect(
  grid: Grid,
  cellColours: Uint8ClampedArray,
  w: number,
  h: number,
  smooth = false,
): PixelBuffer {
  const target = makeBuffer(w, h);
  renderFlat(target, grid, cellColours, { centreLon: 0 }, { smooth });
  return target;
}

export interface GreyOptions {
  /** The height shown as black. Default: the lowest height. */
  lowM?: number;
  /** The height shown as white. Default: the highest height. */
  highM?: number;
  /** Sea level in the same metres as `heights`. Default 0. */
  seaLevelM?: number;
}

export interface GreyPicture {
  /** The grey picture as RGBA (white is high). */
  pixels: PixelBuffer;
  /** The same as one byte per pixel. */
  grey: Uint8ClampedArray;
  /** Sea level as a grey, 0..1, on the same scale as the picture. */
  seaLevel: number;
  /** The metres range black and white stand for. */
  lowM: number;
  highM: number;
}

/**
 * A height picture for a map's terrain: white high, black low, over a metres range, with the sea
 * level reported as a 0..1 grey. Smooth from the grid, 2:1, west edge at -180 degrees.
 */
export function heightsToGrey(
  grid: Grid,
  heights: Raster,
  w: number,
  h: number,
  opts: GreyOptions = {},
): GreyPicture {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < grid.count; i++) {
    const v = heights[i]!;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const lowM = opts.lowM ?? lo;
  let highM = opts.highM ?? hi;
  if (!(highM > lowM)) highM = lowM + 1;
  const seaM = opts.seaLevelM ?? 0;
  const pic = toEquirect(grid, heights, w, h);
  const grey = new Uint8ClampedArray(w * h);
  const pixels = makeBuffer(w, h);
  const span = highM - lowM;
  for (let i = 0; i < pic.length; i++) {
    const g = Math.round(clamp((pic[i]! - lowM) / span, 0, 1) * 255);
    grey[i] = g;
    const o = i * 4;
    pixels.data[o] = g;
    pixels.data[o + 1] = g;
    pixels.data[o + 2] = g;
    pixels.data[o + 3] = 255;
  }
  return { pixels, grey, seaLevel: clamp((seaM - lowM) / span, 0, 1), lowM, highM };
}
