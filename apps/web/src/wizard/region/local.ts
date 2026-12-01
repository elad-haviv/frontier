/**
 * The grid of a region: a square patch of the sphere cut into n by n cells, seen from above its
 * middle (a gnomonic projection, so a straight line on the patch is a great circle). It has the
 * same shape as the surface's `Grid` (unit-vector centres, eight neighbours, areas) so the code
 * that works on the surface, such as the movement costs and the shortest path, works on it too.
 * The one thing that differs is finding the cell of a point: use `localCellAt`, never `cellAt`.
 */
import type { Grid } from "../core/grid.ts";
import { type Vec3, cross, dot, normalise, vecToLatLon } from "../core/util.ts";

export interface LocalGrid extends Grid {
  /** Cells along a side (equal to `n`). */
  readonly side: number;
  readonly centre: Vec3;
  readonly east: Vec3;
  readonly north: Vec3;
  /** The tangent of the half-width in radians: the edge of the patch in tangent-plane units. */
  readonly reach: number;
  readonly widthKm: number;
  readonly cellKm: number;
}

export function isLocalGrid(g: Grid): g is LocalGrid {
  return "side" in g && "reach" in g;
}

export function makeLocalGrid(
  centre: Vec3,
  widthKm: number,
  side: number,
  radiusKm: number,
): LocalGrid {
  const c = normalise(centre);
  const pole = Math.abs(c[1]) > 0.9999;
  const east = normalise(cross(pole ? [0, 0, 1] : [0, 1, 0], c));
  const north = cross(c, east);
  const half = widthKm / radiusKm / 2;
  const reach = Math.tan(half);
  const count = side * side;
  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const z = new Float32Array(count);
  const lat = new Float32Array(count);
  const lon = new Float32Array(count);
  const area = new Float32Array(count);
  const du = (2 * reach) / side;
  for (let j = 0; j < side; j++) {
    const V = reach * (((j + 0.5) / side) * 2 - 1);
    for (let i = 0; i < side; i++) {
      const U = reach * (((i + 0.5) / side) * 2 - 1);
      const p = normalise([
        c[0] + U * east[0] + V * north[0],
        c[1] + U * east[1] + V * north[1],
        c[2] + U * east[2] + V * north[2],
      ]);
      const k = j * side + i;
      x[k] = p[0];
      y[k] = p[1];
      z[k] = p[2];
      const ll = vecToLatLon(p);
      lat[k] = ll.lat;
      lon[k] = ll.lon;
      area[k] = (du * du) / Math.pow(1 + U * U + V * V, 1.5);
    }
  }
  const nbr4 = new Int32Array(count * 4);
  const nbr8 = new Int32Array(count * 8);
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const k = j * side + i;
      const at = (ii: number, jj: number): number =>
        ii < 0 || jj < 0 || ii >= side || jj >= side ? k : jj * side + ii;
      const e = at(i + 1, j);
      const w = at(i - 1, j);
      const n = at(i, j + 1);
      const s = at(i, j - 1);
      nbr4.set([e, w, n, s], k * 4);
      nbr8.set(
        [e, w, n, s, at(i + 1, j + 1), at(i - 1, j + 1), at(i + 1, j - 1), at(i - 1, j - 1)],
        k * 8,
      );
    }
  }
  return {
    n: side,
    side,
    count,
    x,
    y,
    z,
    lat,
    lon,
    area,
    nbr4,
    nbr8,
    cellWidth: widthKm / radiusKm / side,
    centre: c,
    east,
    north,
    reach,
    widthKm,
    cellKm: widthKm / side,
  };
}

/** The cell holding a point of the sphere, or -1 when the point is off the patch. */
export function localCellAt(g: LocalGrid, v: Vec3): number {
  const d = dot(v, g.centre);
  if (d <= 1e-6) return -1;
  const t = dot(v, g.east) / d / g.reach;
  const u = dot(v, g.north) / d / g.reach;
  if (t < -1 || t >= 1 || u < -1 || u >= 1) return -1;
  const i = Math.floor(((t + 1) / 2) * g.side);
  const j = Math.floor(((u + 1) / 2) * g.side);
  return j * g.side + i;
}

/** The centre of a cell as a unit vector. */
export const localVec = (g: Grid, i: number): Vec3 => [g.x[i]!, g.y[i]!, g.z[i]!];

/** The column and row of a cell (row 0 is the south edge). */
export const localColRow = (g: LocalGrid, i: number): { col: number; row: number } => ({
  col: i % g.side,
  row: Math.floor(i / g.side),
});

/**
 * The distance in km from each cell to each of its eight neighbours (0 where there is none).
 * Worked out from the cell size, not from the unit vectors: at a few km a cell the vectors differ
 * by less than a float can hold, and `neighbourKm` would give 0.
 */
export function localNeighbourKm(g: LocalGrid): Float32Array {
  const out = new Float32Array(g.count * 8);
  for (let i = 0; i < g.count; i++) {
    for (let k = 0; k < 8; k++) {
      if (g.nbr8[i * 8 + k] !== i) out[i * 8 + k] = g.cellKm * (k < 4 ? 1 : Math.SQRT2);
    }
  }
  return out;
}

/** The point of the sphere at a fractional position on the patch: `fx`, `fy` in cells, a cell's middle at the cell number plus a half. */
export function localPoint(g: LocalGrid, fx: number, fy: number): Vec3 {
  const U = g.reach * ((fx / g.side) * 2 - 1);
  const V = g.reach * ((fy / g.side) * 2 - 1);
  return normalise([
    g.centre[0] + U * g.east[0] + V * g.north[0],
    g.centre[1] + U * g.east[1] + V * g.north[1],
    g.centre[2] + U * g.east[2] + V * g.north[2],
  ]);
}
