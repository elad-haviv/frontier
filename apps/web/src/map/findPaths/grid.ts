/**
 * The cell grid that terrain, water flow and routes are worked out on: coarser than the picture
 * (about half a megapixel of cells), since none of them needs a pixel's precision. What the grid
 * code asks of the map's shape is only which cells are neighbours and how long a step between two
 * of them is, so a globe's plate (wrapping columns, narrower cells towards the poles) can be
 * added as another `Grid` without touching the flood or the search.
 */
import type { Px } from "../findAreas/contour.ts";

export interface Grid {
  w: number;
  h: number;
  /** Pixels of the picture's working copy along one side of a cell. */
  cell: number;
  /**
   * Writes the neighbours of a cell into `out` and returns how many there are (at most eight).
   */
  neighbours(cell: number, out: Int32Array): number;
  /** How long the step between two neighbouring cells is, in cells. */
  stepLength(a: number, b: number): number;
  /**
   * On a globe's plate: whether the columns wrap (the plate goes all the way round), each row's
   * east-west step as a share of a north-south one (the cosine of its latitude), and each row's
   * latitude and a column's width in radians, for the great-circle estimate of a search.
   */
  globe?: Globe;
}

export interface Globe {
  round: boolean;
  across: Float32Array;
  lat: Float32Array;
  /** Radians of longitude a column, and of latitude a row. */
  colRad: number;
  rowRad: number;
}

/** The columns between two cells, taken the short way round on a plate that goes round. */
export function colsBetween(g: Grid, a: number, b: number): number {
  let dx = (b % g.w) - (a % g.w);
  if (g.globe?.round) {
    if (dx > g.w / 2) dx -= g.w;
    else if (dx < -g.w / 2) dx += g.w;
  }
  return dx;
}

/**
 * How long a step between two near cells is (a plain step, a knight's move or a tunnel's jump),
 * in cells of north-south length. On a globe an east-west step shrinks towards the poles.
 */
export function stepBetween(g: Grid, a: number, b: number): number {
  const dx = colsBetween(g, a, b);
  const ya = (a / g.w) | 0;
  const yb = (b / g.w) | 0;
  if (!g.globe) return Math.hypot(dx, yb - ya);
  const across = 0.5 * (g.globe.across[ya]! + g.globe.across[yb]!);
  return Math.hypot(dx * across, yb - ya);
}

/** The column `x` held to the grid: wrapped on a plate that goes round, else null off its edge. */
export function wrapCol(g: Grid, x: number): number | null {
  if (x >= 0 && x < g.w) return x;
  if (!g.globe?.round) return null;
  return ((x % g.w) + g.w) % g.w;
}

/**
 * A globe's grid over an equirectangular plate of `picW` × `picH` pixels covering `extent`
 * (`[west, south, east, north]`): the flat grid's cells, with columns that wrap when the plate goes
 * all the way round, and east-west steps scaled by the cosine of each row's latitude.
 */
export function sphereGrid(
  base: Grid,
  picW: number,
  picH: number,
  extent: readonly [number, number, number, number],
): Grid {
  const { w, h, cell } = base;
  const [west, south, east, north] = extent;
  const RAD = Math.PI / 180;
  const latPerPx = (north - south) / picH;
  const lonPerPx = (east - west) / picW;
  const lat = new Float32Array(h);
  const across = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    const mid = Math.min(picH, (y + 0.5) * cell);
    const phi = Math.max(-90, Math.min(90, north - mid * latPerPx)) * RAD;
    lat[y] = phi;
    // Never quite nothing at a pole, so a step there still takes a little time.
    across[y] = Math.max(0.02, Math.cos(phi)) * (lonPerPx / latPerPx);
  }
  const round = east - west >= 359.999;
  const globe: Globe = {
    round,
    across,
    lat,
    colRad: lonPerPx * cell * RAD,
    rowRad: latPerPx * cell * RAD,
  };
  const g: Grid = {
    w,
    h,
    cell,
    globe,
    neighbours(c, out) {
      const x = c % w;
      const y = (c / w) | 0;
      const row = y * w;
      let n = 0;
      const l = x > 0 ? x - 1 : round ? w - 1 : -1;
      const r = x < w - 1 ? x + 1 : round ? 0 : -1;
      if (y > 0) {
        if (l >= 0) out[n++] = row - w + l;
        out[n++] = c - w;
        if (r >= 0 && r !== l) out[n++] = row - w + r;
      }
      if (l >= 0) out[n++] = row + l;
      if (r >= 0 && r !== l) out[n++] = row + r;
      if (y < h - 1) {
        if (l >= 0) out[n++] = row + w + l;
        out[n++] = c + w;
        if (r >= 0 && r !== l) out[n++] = row + w + r;
      }
      return n;
    },
    stepLength: (a, b) => stepBetween(g, a, b),
  };
  return g;
}

/** The angle between two cells' middles on a globe, in radians. */
export function cellAngle(globe: Globe, w: number, a: number, b: number): number {
  const p1 = globe.lat[(a / w) | 0]!;
  const p2 = globe.lat[(b / w) | 0]!;
  const dl = ((b % w) - (a % w)) * globe.colRad;
  const s = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** A flat map's grid: eight neighbours, a diagonal step √2 long, nothing past the edges. */
export function flatGrid(w: number, h: number, cell = 1): Grid {
  return {
    w,
    h,
    cell,
    neighbours(c, out) {
      const x = c % w;
      const y = (c / w) | 0;
      let n = 0;
      const left = x > 0;
      const right = x < w - 1;
      if (y > 0) {
        if (left) out[n++] = c - w - 1;
        out[n++] = c - w;
        if (right) out[n++] = c - w + 1;
      }
      if (left) out[n++] = c - 1;
      if (right) out[n++] = c + 1;
      if (y < h - 1) {
        if (left) out[n++] = c + w - 1;
        out[n++] = c + w;
        if (right) out[n++] = c + w + 1;
      }
      return n;
    },
    stepLength(a, b) {
      const d = Math.abs(a - b);
      return d === 1 || d === w ? 1 : Math.SQRT2;
    },
  };
}

/** How many pixels a side a cell has, so the grid has at most `most` cells. */
export function cellSize(w: number, h: number, most = 500_000): number {
  return Math.max(1, Math.ceil(Math.sqrt((w * h) / most)));
}

/** The grid of a picture's working copy of `w` × `h` pixels. */
export function gridFor(w: number, h: number, most?: number): Grid {
  const cell = cellSize(w, h, most);
  return flatGrid(Math.max(1, Math.ceil(w / cell)), Math.max(1, Math.ceil(h / cell)), cell);
}

/** The middle of a cell, as a point of the picture's working copy. */
export function cellPx(g: Grid, c: number): Px {
  return [((c % g.w) + 0.5) * g.cell - 0.5, (((c / g.w) | 0) + 0.5) * g.cell - 0.5];
}

/**
 * A run of cells as points of the working copy. On a plate that goes round, a run that crosses
 * the edge carries on past it (x below 0 or past the width) rather than jumping across the picture;
 * the longitudes are wrapped when the line is written.
 */
export function cellsPx(g: Grid, cells: readonly number[]): Px[] {
  const out: Px[] = [];
  const turn = g.w * g.cell;
  let shift = 0;
  let last = -1;
  for (const c of cells) {
    const p = cellPx(g, c);
    if (g.globe?.round && last >= 0) {
      const dx = (c % g.w) - (last % g.w);
      if (dx > g.w / 2) shift -= turn;
      else if (dx < -g.w / 2) shift += turn;
    }
    last = c;
    out.push(shift ? [p[0] + shift, p[1]] : p);
  }
  return out;
}

/**
 * A point moved by whole turns of a round plate to lie within half a turn of `near`, so a line
 * through both has no jump across the picture. Unchanged on any other grid.
 */
export function besideOf(g: Grid, p: Px, near: Px): Px {
  if (!g.globe?.round) return p;
  const turn = g.w * g.cell;
  const k = Math.round((near[0] - p[0]) / turn);
  return k === 0 ? p : [p[0] + k * turn, p[1]];
}

/** The cell a point of the working copy is in, held to the grid (wrapped on a round plate). */
export function pxCell(g: Grid, [x0, y]: Px): number {
  const turn = g.w * g.cell;
  const x = g.globe?.round ? ((((x0 + 0.5) % turn) + turn) % turn) - 0.5 : x0;
  const cx = Math.max(0, Math.min(g.w - 1, Math.floor((x + 0.5) / g.cell)));
  const cy = Math.max(0, Math.min(g.h - 1, Math.floor((y + 0.5) / g.cell)));
  return cy * g.w + cx;
}

/**
 * A mask of pixels shrunk to the grid. `least` is how many of a cell's pixels must be set: 1 keeps
 * a thin line (any-pixel pooling), half of them takes the majority.
 */
export function pool(mask: Uint8Array, w: number, h: number, g: Grid, least: number): Uint8Array {
  const out = new Uint8Array(g.w * g.h);
  const c = g.cell;
  if (c === 1) {
    out.set(mask.subarray(0, out.length));
    return out;
  }
  for (let gy = 0; gy < g.h; gy++) {
    for (let gx = 0; gx < g.w; gx++) {
      let n = 0;
      for (let y = gy * c; y < Math.min(h, gy * c + c); y++) {
        for (let x = gx * c; x < Math.min(w, gx * c + c); x++) n += mask[y * w + x]!;
      }
      out[gy * g.w + gx] = n >= least ? 1 : 0;
    }
  }
  return out;
}

/** The mean of a field of pixels over each cell. */
export function poolMean(src: Float32Array, w: number, h: number, g: Grid): Float32Array {
  const out = new Float32Array(g.w * g.h);
  const c = g.cell;
  for (let gy = 0; gy < g.h; gy++) {
    for (let gx = 0; gx < g.w; gx++) {
      let s = 0;
      let n = 0;
      for (let y = gy * c; y < Math.min(h, gy * c + c); y++) {
        for (let x = gx * c; x < Math.min(w, gx * c + c); x++) {
          s += src[y * w + x]!;
          n++;
        }
      }
      out[gy * g.w + gx] = n ? s / n : 0;
    }
  }
  return out;
}

/**
 * A line of cells made closed to four-way steps: each cell with the four beside it. A river one
 * cell wide lets a diagonal step slip between two of its cells; thickened, it is a wall.
 */
export function thicken(mask: Uint8Array, g: Grid): Uint8Array {
  const out = new Uint8Array(mask.length);
  const { w, h } = g;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    out[i] = 1;
    const x = i % w;
    const y = (i / w) | 0;
    if (x > 0) out[i - 1] = 1;
    if (x < w - 1) out[i + 1] = 1;
    if (y > 0) out[i - w] = 1;
    if (y < h - 1) out[i + w] = 1;
  }
  return out;
}

/** Marks every cell a line (in working-copy pixels) passes through, with `value`. */
export function drawLine(
  into: Uint8Array | Int32Array,
  g: Grid,
  line: readonly Px[],
  value: number,
): void {
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)]!;
    const b = line[i]!;
    const steps = Math.max(1, Math.ceil((Math.hypot(b[0] - a[0], b[1] - a[1]) / g.cell) * 2));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      if (x < -0.5 || y < -0.5 || x >= g.w * g.cell - 0.5 || y >= g.h * g.cell - 0.5) continue;
      into[pxCell(g, [x, y])] = value;
    }
  }
}

/** Marks every cell whose middle is inside a closed ring (even-odd), with `value`. */
export function fillRing(into: Uint8Array, g: Grid, ring: readonly Px[], value: number): void {
  if (ring.length < 3) return;
  const crossings: number[] = [];
  for (let gy = 0; gy < g.h; gy++) {
    const py = (gy + 0.5) * g.cell - 0.5;
    crossings.length = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[j]!;
      const [bx, by] = ring[i]!;
      if (ay > py !== by > py) crossings.push(ax + ((py - ay) * (bx - ax)) / (by - ay));
    }
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const from = Math.max(0, Math.ceil((crossings[k]! + 0.5) / g.cell - 0.5));
      const to = Math.min(g.w - 1, Math.floor((crossings[k + 1]! + 0.5) / g.cell - 0.5));
      for (let gx = from; gx <= to; gx++) into[gy * g.w + gx] = value;
    }
  }
}
