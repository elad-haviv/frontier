/**
 * Turns a raster of owners (state, culture, religion ids) into polygon rings for display, with no
 * gaps and no overlaps: every edge between two cells with different owners is traced once, the
 * rings of two neighbours share their border exactly. Outer rings run counter-clockwise seen from
 * outside the sphere, holes clockwise.
 */
import { type Grid } from "../../core/grid.ts";
import { type Vec3, normalise } from "../../core/util.ts";

type Owners = Uint8Array | Uint16Array | Int32Array;

/** The rings of every owner id (1 and up; 0 is nobody) of the raster. */
export function outlines(grid: Grid, owner: Owners): Map<number, Vec3[][]> {
  const nb4 = grid.nbr4;
  const nb8 = grid.nbr8;
  const keyCache = new Map<string, Vec3>();
  const vertexKey = (cells: number[]): string => {
    const u = [...new Set(cells)].sort((a, b) => a - b);
    const key = u.join(",");
    if (!keyCache.has(key)) {
      let x = 0;
      let y = 0;
      let z = 0;
      for (const c of u) {
        x += grid.x[c]!;
        y += grid.y[c]!;
        z += grid.z[c]!;
      }
      keyCache.set(key, normalise([x, y, z]));
    }
    return key;
  };
  interface Edge {
    from: string;
    to: string;
  }
  const edges = new Map<number, Edge[]>();
  const add = (id: number, from: string, to: string) => {
    let list = edges.get(id);
    if (!list) edges.set(id, (list = []));
    list.push({ from, to });
  };
  const n = grid.count;
  for (let i = 0; i < n; i++) {
    const o = owner[i]!;
    if (o === 0) continue;
    const e = nb4[i * 4]!;
    const w = nb4[i * 4 + 1]!;
    const no = nb4[i * 4 + 2]!;
    const s = nb4[i * 4 + 3]!;
    const ne = nb8[i * 8 + 4]!;
    const nw = nb8[i * 8 + 5]!;
    const se = nb8[i * 8 + 6]!;
    const sw = nb8[i * 8 + 7]!;
    const differs = (j: number) => j === i || owner[j] !== o;
    // Counter-clockwise: east side runs SE to NE, north side NE to NW, west NW to SW, south SW to SE.
    if (differs(e)) add(o, vertexKey([i, e, s, se]), vertexKey([i, e, no, ne]));
    if (differs(no)) add(o, vertexKey([i, e, no, ne]), vertexKey([i, w, no, nw]));
    if (differs(w)) add(o, vertexKey([i, w, no, nw]), vertexKey([i, w, s, sw]));
    if (differs(s)) add(o, vertexKey([i, w, s, sw]), vertexKey([i, e, s, se]));
  }
  const out = new Map<number, Vec3[][]>();
  for (const [id, list] of edges) {
    const byFrom = new Map<string, number[]>();
    list.forEach((ed, k) => {
      const a = byFrom.get(ed.from);
      if (a) a.push(k);
      else byFrom.set(ed.from, [k]);
    });
    const used = new Uint8Array(list.length);
    const rings: Vec3[][] = [];
    for (let k0 = 0; k0 < list.length; k0++) {
      if (used[k0]) continue;
      const ring: Vec3[] = [];
      let k = k0;
      const startKey = list[k0]!.from;
      for (let guard = 0; guard < list.length + 1; guard++) {
        used[k] = 1;
        const ed = list[k]!;
        ring.push(keyCache.get(ed.from)!);
        if (ed.to === startKey) break;
        const next = (byFrom.get(ed.to) ?? []).find((m) => !used[m]);
        if (next === undefined) break;
        k = next;
      }
      if (ring.length >= 3) rings.push(ring);
    }
    out.set(id, rings);
  }
  return out;
}

/** The rings of one set of cells. */
export function outlineOfCells(grid: Grid, cells: ArrayLike<number>): Vec3[][] {
  const owner = new Uint8Array(grid.count);
  for (let k = 0; k < cells.length; k++) owner[cells[k]!] = 1;
  return outlines(grid, owner).get(1) ?? [];
}
