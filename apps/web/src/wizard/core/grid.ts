/**
 * The spherical grid every World Wizard raster lives on: a cube-sphere. The sphere is wrapped in
 * a cube, each of the six faces is cut into n by n cells, and every cell centre is pushed out to
 * the unit sphere. Unlike a latitude/longitude grid it has no poles to squash cells into slivers
 * and no seam at 180 degrees, so rivers, erosion and noise run across the whole globe without
 * special cases. Flat maps (equirectangular pictures) are only a view, an import or an export.
 *
 * Faces use an equal-angle mapping (a tangent warp), which keeps cells close to the same size:
 * the largest cell is about 1.3 times the area of the smallest, the small ones being at the
 * corners of the cube.
 *
 * Cell index = face * n * n + j * n + i, with i running along the face's "right" axis and j along
 * its "up" axis. Code outside this file should rarely need that; use the lookups below.
 */
import {
  type Vec3,
  angleBetween,
  clamp,
  cross,
  dot,
  normalise,
  smoothstep,
  vecToLatLon,
} from "./util.ts";

/** Cells per face edge for the quick preview: 6,144 cells, about 5.6 degrees (620 km) a cell. */
export const PREVIEW_N = 32;
/** Cells per face edge for the full build: 55,296 cells, about 1.9 degrees (210 km) a cell. */
export const FULL_N = 96;

/** Any raster on the grid: one value per cell. Masks and categories use Uint8Array. */
export type Raster = Float32Array | Uint8Array;

export interface Grid {
  /** Cells along one edge of a face. */
  readonly n: number;
  /** Total cells: 6 * n * n. */
  readonly count: number;
  /** Unit-vector coordinates of each cell centre. The y axis is the polar axis. */
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  /** Latitude (-pi/2 .. pi/2, north positive) and longitude (-pi .. pi) of each centre, radians. */
  readonly lat: Float32Array;
  readonly lon: Float32Array;
  /** Relative area of each cell on the unit sphere. They sum to 4 * pi. */
  readonly area: Float32Array;
  /**
   * The four edge neighbours of each cell, count * 4 entries: east, west, north, south in the
   * face's own axes. Correct across face edges. Always valid cell indices.
   */
  readonly nbr4: Int32Array;
  /**
   * The eight neighbours of each cell, count * 8 entries: the four above, then the diagonals NE,
   * NW, SE, SW. At the eight corners of the cube a cell only has seven distinct neighbours; the
   * missing diagonal slot holds the cell's own index, so every entry is a valid index. Skip
   * `nbr8[i*8+k] === i` when counting neighbours.
   */
  readonly nbr8: Int32Array;
  /** The typical angle across a cell, radians: sqrt(4 pi / count). */
  readonly cellWidth: number;
}

// Each face: its outward normal, and the "right" and "up" directions of its (i, j) axes.
const FACES: readonly { n: Vec3; r: Vec3; u: Vec3 }[] = [
  { n: [1, 0, 0], r: [0, 0, -1], u: [0, 1, 0] },
  { n: [-1, 0, 0], r: [0, 0, 1], u: [0, 1, 0] },
  { n: [0, 1, 0], r: [1, 0, 0], u: [0, 0, -1] },
  { n: [0, -1, 0], r: [1, 0, 0], u: [0, 0, 1] },
  { n: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] },
  { n: [0, 0, -1], r: [-1, 0, 0], u: [0, 1, 0] },
];

const QUARTER_PI = Math.PI / 4;

/** The unit vector for face coordinates u, v in [-1, 1] (values outside run onto the next face). */
function faceVec(face: number, u: number, v: number): Vec3 {
  const f = FACES[face]!;
  const a = Math.tan(u * QUARTER_PI);
  const b = Math.tan(v * QUARTER_PI);
  return normalise([
    f.n[0] + a * f.r[0] + b * f.u[0],
    f.n[1] + a * f.r[1] + b * f.u[1],
    f.n[2] + a * f.r[2] + b * f.u[2],
  ]);
}

/** The solid angle of the spherical triangle abc (Van Oosterom and Strackee). */
function triangleArea(a: Vec3, b: Vec3, c: Vec3): number {
  const num = Math.abs(dot(a, cross(b, c)));
  const den = 1 + dot(a, b) + dot(b, c) + dot(c, a);
  return 2 * Math.atan2(num, den);
}

const grids = new Map<number, Grid>();

/** The grid with n cells along each face edge. Built once per n and then shared (read only). */
export function makeGrid(n: number): Grid {
  const hit = grids.get(n);
  if (hit) return hit;
  const g = buildGrid(n);
  grids.set(n, g);
  return g;
}

function buildGrid(n: number): Grid {
  if (!Number.isInteger(n) || n < 2) throw new Error(`grid size must be an integer >= 2, got ${n}`);
  const per = n * n;
  const count = 6 * per;
  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const z = new Float32Array(count);
  const lat = new Float32Array(count);
  const lon = new Float32Array(count);
  const area = new Float32Array(count);

  // Areas are the same on all six faces, so work them out once, then scale to sum to 4 pi.
  const faceArea = new Float64Array(per);
  let total = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const u0 = (2 * i) / n - 1;
      const u1 = (2 * (i + 1)) / n - 1;
      const v0 = (2 * j) / n - 1;
      const v1 = (2 * (j + 1)) / n - 1;
      const c00 = faceVec(0, u0, v0);
      const c10 = faceVec(0, u1, v0);
      const c11 = faceVec(0, u1, v1);
      const c01 = faceVec(0, u0, v1);
      const a = triangleArea(c00, c10, c11) + triangleArea(c00, c11, c01);
      faceArea[j * n + i] = a;
      total += a;
    }
  }
  const scale = (4 * Math.PI) / (6 * total);

  for (let f = 0; f < 6; f++) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const idx = f * per + j * n + i;
        const v = faceVec(f, (2 * (i + 0.5)) / n - 1, (2 * (j + 0.5)) / n - 1);
        x[idx] = v[0];
        y[idx] = v[1];
        z[idx] = v[2];
        const ll = vecToLatLon(v);
        lat[idx] = ll.lat;
        lon[idx] = ll.lon;
        area[idx] = faceArea[j * n + i]! * scale;
      }
    }
  }

  const nbr4 = new Int32Array(count * 4);
  const nbr8 = new Int32Array(count * 8);
  // East, west, north, south, then the diagonals NE, NW, SE, SW.
  const OFFSETS: readonly (readonly [number, number])[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ];
  for (let f = 0; f < 6; f++) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const idx = f * per + j * n + i;
        for (let k = 0; k < 8; k++) {
          const [di, dj] = OFFSETS[k]!;
          const ii = i + di;
          const jj = j + dj;
          let nb: number;
          if (ii >= 0 && ii < n && jj >= 0 && jj < n) {
            nb = f * per + jj * n + ii;
          } else {
            // Off the face: take the point the offset cell's centre would have, unfolded flat past
            // the edge, and find which cell it falls in on the neighbouring face.
            const v = faceVec(f, (2 * (ii + 0.5)) / n - 1, (2 * (jj + 0.5)) / n - 1);
            nb = cellAtN(n, v[0], v[1], v[2]);
          }
          if (k >= 4) {
            // A corner cell's off-corner diagonal can land on itself or on another neighbour.
            let dup = nb === idx;
            for (let m = 0; m < k && !dup; m++) dup = nbr8[idx * 8 + m] === nb;
            if (dup) nb = idx;
          }
          nbr8[idx * 8 + k] = nb;
          if (k < 4) nbr4[idx * 4 + k] = nb;
        }
      }
    }
  }

  return {
    n,
    count,
    x,
    y,
    z,
    lat,
    lon,
    area,
    nbr4,
    nbr8,
    cellWidth: Math.sqrt((4 * Math.PI) / count),
  };
}

// ---- Looking cells up -----------------------------------------------------------------------------

function cellAtN(n: number, x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  let face: number;
  if (ax >= ay && ax >= az) face = x > 0 ? 0 : 1;
  else if (ay >= az) face = y > 0 ? 2 : 3;
  else face = z > 0 ? 4 : 5;
  const f = FACES[face]!;
  const dn = f.n[0] * x + f.n[1] * y + f.n[2] * z;
  const a = (f.r[0] * x + f.r[1] * y + f.r[2] * z) / dn;
  const b = (f.u[0] * x + f.u[1] * y + f.u[2] * z) / dn;
  const u = Math.atan(a) / QUARTER_PI;
  const v = Math.atan(b) / QUARTER_PI;
  const i = Math.min(n - 1, Math.max(0, Math.floor(((u + 1) / 2) * n)));
  const j = Math.min(n - 1, Math.max(0, Math.floor(((v + 1) / 2) * n)));
  return face * n * n + j * n + i;
}

/** The cell containing a point on the sphere (the vector need not be exactly unit length). */
export function cellAt(grid: { readonly n: number }, x: number, y: number, z: number): number {
  return cellAtN(grid.n, x, y, z);
}

/** The cell containing a latitude and longitude, in radians. */
export function cellAtLatLon(grid: { readonly n: number }, lat: number, lon: number): number {
  const c = Math.cos(lat);
  return cellAtN(grid.n, c * Math.sin(lon), Math.sin(lat), c * Math.cos(lon));
}

/** The centre of a cell as a unit vector. */
export function cellVec(grid: Grid, i: number): Vec3 {
  return [grid.x[i]!, grid.y[i]!, grid.z[i]!];
}

/** The great-circle distance between two cell centres, in radians (multiply by the radius). */
export function distance(grid: Grid, i: number, j: number): number {
  return angleBetween(cellVec(grid, i), cellVec(grid, j));
}

/** Which cube face a cell is on (0..5). Useful for telling edge neighbours apart in tests. */
export function faceOf(grid: Grid, i: number): number {
  return Math.floor(i / (grid.n * grid.n));
}

// ---- Reading values at points ---------------------------------------------------------------------

/**
 * A value at any point on the sphere. Float rasters are blended smoothly from the nearest cell and
 * its neighbours (a tent filter 1.5 cells wide), so a coarse raster reads without blocks and a
 * constant field stays exactly constant. Pass `smooth = false` (always right for masks and
 * categories) to read the nearest cell only.
 */
export function sample(grid: Grid, field: Raster, v: Vec3, smooth = true): number {
  const c = cellAt(grid, v[0], v[1], v[2]);
  if (!smooth || field instanceof Uint8Array) return field[c]!;
  return smoothAt(grid, field, c, v[0], v[1], v[2]);
}

function smoothAt(grid: Grid, field: Raster, c: number, x: number, y: number, z: number): number {
  const reach = 1.5 * grid.cellWidth;
  let sum = 0;
  let wsum = 0;
  for (let k = -1; k < 8; k++) {
    const j = k < 0 ? c : grid.nbr8[c * 8 + k]!;
    if (k >= 0 && j === c) continue;
    const dx = grid.x[j]! - x;
    const dy = grid.y[j]! - y;
    const dz = grid.z[j]! - z;
    const w = 1 - Math.sqrt(dx * dx + dy * dy + dz * dz) / reach;
    if (w <= 0) continue;
    sum += w * field[j]!;
    wsum += w;
  }
  return wsum > 0 ? sum / wsum : field[c]!;
}

/**
 * Moves a raster from one resolution to another. Float rasters are smoothed when going finer and
 * area-averaged when going coarser, so the global mean is preserved; Uint8 rasters (masks,
 * categories) are copied from the nearest cell and never blended.
 */
export function resample<T extends Raster>(from: Grid, to: Grid, field: T): T {
  if (from.n === to.n) return field.slice() as T;
  if (field instanceof Uint8Array) {
    const out = new Uint8Array(to.count);
    for (let i = 0; i < to.count; i++) out[i] = field[cellAt(from, to.x[i]!, to.y[i]!, to.z[i]!)]!;
    return out as T;
  }
  const out = new Float32Array(to.count);
  if (to.n < from.n) {
    const sum = new Float64Array(to.count);
    const wsum = new Float64Array(to.count);
    for (let i = 0; i < from.count; i++) {
      const t = cellAt(to, from.x[i]!, from.y[i]!, from.z[i]!);
      sum[t] = sum[t]! + field[i]! * from.area[i]!;
      wsum[t] = wsum[t]! + from.area[i]!;
    }
    for (let i = 0; i < to.count; i++) {
      out[i] =
        wsum[i]! > 0 ? sum[i]! / wsum[i]! : sample(from, field, [to.x[i]!, to.y[i]!, to.z[i]!]);
    }
  } else {
    for (let i = 0; i < to.count; i++) {
      out[i] = sample(from, field, [to.x[i]!, to.y[i]!, to.z[i]!]);
    }
  }
  return out as T;
}

/** The area-weighted mean of a float raster over the whole sphere. */
export function areaMean(grid: Grid, field: Raster): number {
  let s = 0;
  for (let i = 0; i < grid.count; i++) s += field[i]! * grid.area[i]!;
  return s / (4 * Math.PI);
}

/**
 * The value above which `fraction` (0..1) of the sphere's area lies. This is how "30% land" turns
 * a noise field into a coastline-independent threshold: cut the field at this value.
 */
export function areaQuantile(grid: Grid, field: Raster, fraction: number): number {
  const order = new Uint32Array(grid.count);
  for (let i = 0; i < grid.count; i++) order[i] = i;
  order.sort((a, b) => field[b]! - field[a]!);
  const want = clamp(fraction, 0, 1) * 4 * Math.PI;
  let got = 0;
  for (let k = 0; k < order.length; k++) {
    const i = order[k]!;
    got += grid.area[i]!;
    if (got >= want) return field[i]!;
  }
  return field[order[order.length - 1]!]!;
}

// ---- Flat maps: views, imports and exports ----------------------------------------------------------

/**
 * A raster as an equirectangular picture, w by h, row 0 at the north pole, column 0 at longitude
 * -180. Always returns floats. For export, previews and pictures.
 */
export function toEquirect(grid: Grid, field: Raster, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  const smooth = field instanceof Float32Array;
  for (let py = 0; py < h; py++) {
    const lat = (0.5 - (py + 0.5) / h) * Math.PI;
    const cl = Math.cos(lat);
    const sl = Math.sin(lat);
    for (let px = 0; px < w; px++) {
      const lon = ((px + 0.5) / w - 0.5) * 2 * Math.PI;
      const vx = cl * Math.sin(lon);
      const vz = cl * Math.cos(lon);
      const c = cellAt(grid, vx, sl, vz);
      out[py * w + px] = smooth ? smoothAt(grid, field, c, vx, sl, vz) : field[c]!;
    }
  }
  return out;
}

export interface FromEquirectOptions {
  /** The latitudes (radians) of the picture's top and bottom edges. Default +pi/2 and -pi/2. */
  latMax?: number;
  latMin?: number;
  /** The longitudes (radians) of the picture's left and right edges. Default -pi and +pi. */
  lonMin?: number;
  lonMax?: number;
  /** What to put in cells the picture does not cover. Default NaN, so the caller can tell. */
  outside?: number;
  /** Blend between pixels (right for heights). False takes the nearest pixel (masks). Default true. */
  smooth?: boolean;
}

/**
 * Places an equirectangular picture on the grid. The picture may cover only a latitude band or a
 * longitude span (a hemisphere, a regional map); cells outside it get `opts.outside`. Pixel
 * values are read as they are: scale them to your own units afterwards.
 */
export function fromEquirect(
  grid: Grid,
  pixels: ArrayLike<number>,
  w: number,
  h: number,
  opts: FromEquirectOptions = {},
): Float32Array {
  const latMax = opts.latMax ?? Math.PI / 2;
  const latMin = opts.latMin ?? -Math.PI / 2;
  const lonMin = opts.lonMin ?? -Math.PI;
  const lonMax = opts.lonMax ?? Math.PI;
  const outside = opts.outside ?? Number.NaN;
  const smooth = opts.smooth ?? true;
  const fullLon = lonMax - lonMin >= 2 * Math.PI - 1e-6;
  const out = new Float32Array(grid.count);
  for (let i = 0; i < grid.count; i++) {
    const lat = grid.lat[i]!;
    let lon = grid.lon[i]!;
    // Bring the longitude into the picture's span, whichever way round it was given.
    while (lon < lonMin) lon += 2 * Math.PI;
    while (lon > lonMin + 2 * Math.PI) lon -= 2 * Math.PI;
    if (lat > latMax || lat < latMin || (!fullLon && lon > lonMax)) {
      out[i] = outside;
      continue;
    }
    const fx = ((lon - lonMin) / (lonMax - lonMin)) * w - 0.5;
    const fy = ((latMax - lat) / (latMax - latMin)) * h - 0.5;
    if (!smooth) {
      const px = Math.min(w - 1, Math.max(0, Math.round(fx)));
      const py = Math.min(h - 1, Math.max(0, Math.round(fy)));
      out[i] = pixels[py * w + px]!;
      continue;
    }
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const wrapX = (px: number) => (fullLon ? ((px % w) + w) % w : Math.min(w - 1, Math.max(0, px)));
    const clampY = (py: number) => Math.min(h - 1, Math.max(0, py));
    const xa = wrapX(x0);
    const xb = wrapX(x0 + 1);
    const ya = clampY(y0);
    const yb = clampY(y0 + 1);
    const top = pixels[ya * w + xa]! * (1 - tx) + pixels[ya * w + xb]! * tx;
    const bottom = pixels[yb * w + xa]! * (1 - tx) + pixels[yb * w + xb]! * tx;
    out[i] = top * (1 - ty) + bottom * ty;
  }
  return out;
}

// ---- Brushes ----------------------------------------------------------------------------------------

export interface Brush {
  /** The cells inside the brush. */
  cells: Int32Array;
  /** 0..1 for each cell: 1 at the centre, falling to 0 at the rim (or 1 throughout if hard). */
  weight: Float32Array;
}

const scratch = new WeakMap<Grid, { stamp: Int32Array; tick: number }>();

/**
 * The cells within `radius` radians (great-circle) of a point, with a 0..1 falloff weight. Found by
 * flooding out from the cell under the centre, so a small brush costs a few cells, not the whole
 * grid. The cell under the centre is always included, even for a brush smaller than a cell.
 * `edge` "hard" gives every cell weight 1; "soft" (the default) is a smooth falloff.
 */
export function brushCells(
  grid: Grid,
  centre: Vec3,
  radius: number,
  edge: "soft" | "hard" = "soft",
): Brush {
  let s = scratch.get(grid);
  if (!s) {
    s = { stamp: new Int32Array(grid.count), tick: 0 };
    scratch.set(grid, s);
  }
  s.tick++;
  const tick = s.tick;
  const c = normalise(centre);
  const start = cellAt(grid, c[0], c[1], c[2]);
  const cells: number[] = [];
  const weight: number[] = [];
  const queue: number[] = [start];
  s.stamp[start] = tick;
  const cosR = Math.cos(Math.min(radius, Math.PI));
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]!;
    const d = c[0] * grid.x[i]! + c[1] * grid.y[i]! + c[2] * grid.z[i]!;
    const inside = d >= cosR || i === start;
    if (!inside) continue;
    cells.push(i);
    if (edge === "hard") weight.push(1);
    else {
      const ang = Math.acos(clamp(d, -1, 1));
      weight.push(radius > 0 ? smoothstep(1 - ang / radius) : 1);
    }
    for (let k = 0; k < 4; k++) {
      const nb = grid.nbr4[i * 4 + k]!;
      if (s.stamp[nb] !== tick) {
        s.stamp[nb] = tick;
        queue.push(nb);
      }
    }
  }
  const w = new Float32Array(weight);
  // A soft brush smaller than a cell would give the centre cell ~0; keep it painting something.
  if (edge === "soft" && cells.length === 1) w[0] = Math.max(w[0]!, 0.5);
  return { cells: Int32Array.from(cells), weight: w };
}
