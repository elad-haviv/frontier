/**
 * Suggest biomes' regions: the biome of each cell made into a few zones. Patches smaller than the
 * smallest zone join the neighbour they share most border with. The borders are traced once, from
 * the one grid, as arcs between the points where three regions meet (or the map's edge, the
 * coast, or a drawn zone), and each arc is smoothed and simplified once; each region's outline
 * (its holes filled: what lies inside is drawn on top of it) is made of its arcs, so two
 * neighbours keep exactly the same points along their border (stage 41). Cells already in a
 * biome zone on the map are left out: a suggestion never covers what is drawn, and where it meets
 * one it takes that zone's own points along the stretch they share.
 */
import { BIOME_KINDS, type BiomeKind } from "@frontier/schema";
import type { Px } from "../findAreas/contour.ts";
import { simplifyOpen } from "./lines.ts";
import { SEA } from "./climate.ts";

export interface Region {
  kind: BiomeKind;
  /** How many cells it covers. */
  cells: number;
  /** The first of its cells, which names it among runs with other settings. */
  first: number;
  /** Its outline, in cells: the middle of cell (x, y) is at (x + 0.5, y + 0.5). */
  ring: Px[];
  /** The cell deepest inside it, for its name. */
  deepest: number;
}

/** Biome zones already on the map, as the regions keep clear of them and meet them. */
export interface Drawn {
  /** The index + 1 in `rings` of the zone that holds each cell; 0 for none. */
  at: Uint16Array;
  /** Each zone's outline, in cells as a region's is. */
  rings: Px[][];
}

const near4 = (i: number, w: number, n: number): number[] => {
  const x = i % w;
  return [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w].filter((j) => j >= 0 && j < n);
};

/** The regions of a labelled grid, the largest first. */
export function regionsOf(
  labelIn: Uint8Array,
  w: number,
  h: number,
  drawn: Drawn | null,
  minCells: number,
): Region[] {
  const n = w * h;
  const L = Uint8Array.from(labelIn);
  const free = (i: number) => L[i] !== SEA && !(drawn && drawn.at[i]);
  const comp = new Int32Array(n);
  const stack = new Int32Array(n);
  let comps: { id: number; lab: number; cells: number[] }[] = [];
  const label = () => {
    comp.fill(-1);
    comps = [];
    for (let s = 0; s < n; s++) {
      if (comp[s]! >= 0 || !free(s)) continue;
      const id = comps.length;
      const lab = L[s]!;
      const cells: number[] = [];
      let sp = 0;
      stack[sp++] = s;
      comp[s] = id;
      while (sp) {
        const i = stack[--sp]!;
        cells.push(i);
        for (const j of near4(i, w, n)) {
          if (comp[j]! >= 0 || !free(j) || L[j] !== lab) continue;
          comp[j] = id;
          stack[sp++] = j;
        }
      }
      comps.push({ id, lab, cells });
    }
  };
  label();
  // Small patches join the neighbour they share most border with.
  for (let round = 0; round < 3; round++) {
    let changed = false;
    const small = comps
      .filter((c) => c.cells.length < minCells)
      .sort((a, b) => a.cells.length - b.cells.length);
    for (const c of small) {
      const tally = new Map<number, number>();
      for (const i of c.cells) {
        for (const j of near4(i, w, n)) {
          if (!free(j) || comp[j] === c.id) continue;
          tally.set(L[j]!, (tally.get(L[j]!) ?? 0) + 1);
        }
      }
      let best = -1;
      let most = 0;
      for (const [k, v] of tally) if (v > most) [best, most] = [k, v];
      if (best >= 0 && best !== c.lab) {
        for (const i of c.cells) L[i] = best;
        changed = true;
      }
    }
    if (!changed) break;
    label();
  }
  const kept = comps.filter((c) => c.cells.length >= Math.min(25, minCells));
  // How deep inside its region each cell lies, for the place of its name.
  const depth = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  for (const c of kept) {
    for (const i of c.cells) {
      const x = i % w;
      const y = (i / w) | 0;
      const edge =
        x === 0 ||
        y === 0 ||
        x === w - 1 ||
        y === h - 1 ||
        near4(i, w, n).some((j) => comp[j] !== c.id);
      if (edge) {
        depth[i] = 0;
        queue[tail++] = i;
      }
    }
  }
  while (head < tail) {
    const i = queue[head++]!;
    for (const j of near4(i, w, n)) {
      if (depth[j]! >= 0 || comp[j] !== comp[i]) continue;
      depth[j] = depth[i]! + 1;
      queue[tail++] = j;
    }
  }
  // Each cell's owner for the borders: a region kept (its index), a drawn zone (−2 and down), or
  // nothing (−1: the sea, a patch too small to keep, or outside the map).
  const owner = new Int32Array(n).fill(NONE);
  kept.forEach((c, k) => {
    for (const i of c.cells) owner[i] = k;
  });
  if (drawn) for (let i = 0; i < n; i++) if (drawn.at[i]) owner[i] = zoneOwner(drawn.at[i]! - 1);
  const rings = ringsOf(owner, w, h, kept.length, drawn?.rings ?? []);
  const out: Region[] = [];
  kept.forEach((c, k) => {
    const ring = rings[k]!;
    if (ring.length < 3) return;
    let deepest = c.cells[0]!;
    for (const i of c.cells) if (depth[i]! > depth[deepest]!) deepest = i;
    out.push({
      kind: BIOME_KINDS[c.lab]!,
      cells: c.cells.length,
      first: Math.min(...c.cells),
      ring,
      deepest,
    });
  });
  return out.sort((a, b) => b.cells - a.cells);
}

/** No region: the sea, a patch too small to keep, or outside the map. */
const NONE = -1;
/** The owner that stands for drawn zone `z`, and back. */
const zoneOwner = (z: number) => -2 - z;
const zoneOf = (owner: number) => -2 - owner;

/** One stretch of border between two owners, from junction to junction, or a loop with none. */
interface Arc {
  /** Its points, as keys of the half-cell lattice; a loop's first is not repeated. */
  keys: number[];
  /** The owners either side. */
  sides: [number, number];
  closed: boolean;
}

/**
 * The outer ring of each region of `owner` (numbered from 0 to `count` − 1), in cells, made of
 * arcs traced once from the grid. Points are kept on a lattice of half cells: (2x + 1, 2y + 1)
 * is the middle of cell (x, y), (2x + 2, 2y + 1) the middle of the side between it and the cell
 * to its right, and (2x + 2, 2y + 2) the corner the four cells round it share. A border runs
 * between the middles of sides (marching squares); where three owners, or two across a corner,
 * meet in a square of four cells it goes through the square's corner, which is a junction.
 */
export function ringsOf(
  owner: Int32Array,
  w: number,
  h: number,
  count: number,
  zones: readonly Px[][],
): Px[][] {
  const HW = 2 * w + 2;
  const K = (px: number, py: number) => py * HW + px;
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= w || y >= h ? NONE : owner[y * w + x]!;
  const adj = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    (adj.get(a) ?? adj.set(a, []).get(a)!).push(b);
    (adj.get(b) ?? adj.set(b, []).get(b)!).push(a);
  };
  /** Each junction's four cells (top left, top right, bottom right, bottom left) and the middles of its sides (top, right, bottom, left; −1 where no border crosses). */
  const junctions = new Map<number, { cells: number[]; mids: number[] }>();
  for (let y = -1; y < h; y++) {
    for (let x = -1; x < w; x++) {
      const cells = [at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)];
      const [a, b, c, d] = cells as [number, number, number, number];
      if (a === b && b === c && c === d) continue;
      const sides = [
        K(2 * x + 2, 2 * y + 1),
        K(2 * x + 3, 2 * y + 2),
        K(2 * x + 2, 2 * y + 3),
        K(2 * x + 1, 2 * y + 2),
      ];
      const mids = [a !== b, b !== c, c !== d, d !== a].map((cut, i) => (cut ? sides[i]! : -1));
      const crossed = mids.filter((m) => m >= 0);
      if (crossed.length === 2) link(crossed[0]!, crossed[1]!);
      else {
        const corner = K(2 * x + 2, 2 * y + 2);
        for (const m of crossed) link(corner, m);
        junctions.set(corner, { cells, mids });
      }
    }
  }
  /** The owners either side of the middle of a side. */
  const sidesOf = (m: number): [number, number] => {
    const px = m % HW;
    const py = (m - px) / HW;
    return px % 2 === 0
      ? [at(px / 2 - 1, (py - 1) / 2), at(px / 2, (py - 1) / 2)]
      : [at((px - 1) / 2, py / 2 - 1), at((px - 1) / 2, py / 2)];
  };

  // The arcs: from each junction along each border that leaves it, then the loops left over.
  const arcs: Arc[] = [];
  const seen = new Set<number>();
  const walk = (from: number, first: number): number[] => {
    seen.add(from);
    const keys = [from, first];
    let prev = from;
    let cur = first;
    for (let guard = 0; guard < 8 * (w + 2) * (h + 2); guard++) {
      seen.add(cur);
      const nb = adj.get(cur)!;
      const next = nb[0] !== prev ? nb[0]! : nb[1]!;
      if (next === from && !junctions.has(next)) break;
      keys.push(next);
      if (junctions.has(next)) break;
      prev = cur;
      cur = next;
    }
    return keys;
  };
  for (const [j, { mids }] of junctions) {
    for (const m of mids) {
      if (m < 0 || seen.has(m)) continue;
      arcs.push({ keys: walk(j, m), sides: sidesOf(m), closed: false });
    }
  }
  for (const m of adj.keys()) {
    if (seen.has(m) || junctions.has(m)) continue;
    const keys = walk(m, adj.get(m)![0]!);
    arcs.push({ keys, sides: sidesOf(m), closed: true });
  }

  // Where each junction is drawn: on a drawn zone's own line when it touches one, so the arcs
  // that meet there and that zone share the point.
  const point = (k: number): Px => [(k % HW) / 2, Math.floor(k / HW) / 2];
  const placeOf = new Map<number, Px>();
  for (const [j, { cells }] of junctions) {
    let best: Px | null = null;
    let near = Infinity;
    for (const o of cells) {
      if (o >= NONE || !zones[zoneOf(o)]) continue;
      const p = onRing(zones[zoneOf(o)]!, point(j));
      if (p.d < near) [best, near] = [p.at, p.d];
    }
    placeOf.set(j, best ?? point(j));
  }

  // Each arc smoothed and simplified once; one along a drawn zone takes the zone's own points.
  const lines: Px[][] = arcs.map((arc) => {
    const zone = arc.sides.find((o) => o < NONE);
    const used = arc.sides.some((o) => o >= 0);
    if (!used) return [];
    if (zone !== undefined && zones[zoneOf(zone)]) {
      const ring = zones[zoneOf(zone)]!;
      if (arc.closed) return ring.map((q) => [q[0], q[1]] as Px);
      const mid = point(arc.keys[arc.keys.length >> 1]!);
      return alongRing(ring, placeOf.get(arc.keys[0]!)!, placeOf.get(arc.keys.at(-1)!)!, mid);
    }
    let p: Px[] = arc.keys.map((k, i) =>
      !arc.closed && (i === 0 || i === arc.keys.length - 1) ? placeOf.get(k)! : point(k),
    );
    // Smoothed twice (an open arc's ends stay where they are), then thinned.
    for (let t = 0; t < 2; t++) {
      const m = p.length;
      p = p.map((q, i) => {
        if (!arc.closed && (i === 0 || i === m - 1)) return q;
        const a = p[(i - 1 + m) % m]!;
        const c = p[(i + 1) % m]!;
        return [(a[0] + 2 * q[0] + c[0]) / 4, (a[1] + 2 * q[1] + c[1]) / 4];
      });
    }
    return arc.closed ? simplifyClosed(p, 0.55) : simplifyOpen(p, 0.55);
  });

  // Each region's rings, arc after arc round its corners at the junctions; the largest is kept.
  const ends = new Map<string, { arc: number; start: boolean }>();
  arcs.forEach((arc, i) => {
    if (arc.closed) return;
    ends.set(`${arc.keys[0]}:${arc.keys[1]}`, { arc: i, start: true });
    ends.set(`${arc.keys.at(-1)}:${arc.keys.at(-2)}`, { arc: i, start: false });
  });
  /** The side by which a border of `region` leaves junction `j`, after coming in by `m`. */
  const turn = (j: number, m: number, region: number): number => {
    const { cells, mids } = junctions.get(j)!;
    const i = mids.indexOf(m);
    const step = cells[(i + 1) % 4] === region ? 1 : 3;
    let k = (i + step) % 4;
    while (mids[k]! < 0) k = (k + step) % 4;
    return mids[k]!;
  };
  const byRegion: number[][] = Array.from({ length: count }, () => []);
  arcs.forEach((arc, i) => {
    for (const o of new Set(arc.sides)) if (o >= 0) byRegion[o]!.push(i);
  });
  return byRegion.map((list, region) => {
    const used = new Set<number>();
    let best: Px[] = [];
    let bestArea = 0;
    for (const first of list) {
      if (used.has(first)) continue;
      used.add(first);
      const ring: Px[] = [...lines[first]!];
      if (!arcs[first]!.closed) {
        let keys = arcs[first]!.keys;
        for (let guard = 0; guard <= list.length; guard++) {
          const j = keys.at(-1)!;
          const next = ends.get(`${j}:${turn(j, keys.at(-2)!, region)}`);
          if (!next || next.arc === first) break;
          used.add(next.arc);
          const arc = arcs[next.arc]!;
          const line = next.start ? lines[next.arc]! : [...lines[next.arc]!].reverse();
          ring.push(...line.slice(1));
          keys = next.start ? arc.keys : [...arc.keys].reverse();
        }
        ring.pop();
      }
      const area = Math.abs(signedArea(ring));
      if (area > bestArea) [best, bestArea] = [ring, area];
    }
    return best;
  });
}

function signedArea(p: readonly Px[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[i]!;
    const r = p[(i + 1) % p.length]!;
    a += q[0] * r[1] - r[0] * q[1];
  }
  return a / 2;
}

/** The point of a closed ring nearest `p`: the side it is on, how far along it, and how far off. */
function onRing(ring: readonly Px[], p: Px): { at: Px; s: number; d: number } {
  let best = { at: ring[0]!, s: 0, d: Infinity };
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
    const q: Px = [a[0] + t * dx, a[1] + t * dy];
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < best.d) best = { at: q, s: i + t, d };
  }
  return best;
}

/**
 * A closed ring's own points from (near) `from` to (near) `to`, going the way round that passes
 * `via`: the stretch of a drawn zone that a region runs along.
 */
export function alongRing(ring: readonly Px[], from: Px, to: Px, via: Px): Px[] {
  const m = ring.length;
  const a = onRing(ring, from);
  const b = onRing(ring, to);
  const v = onRing(ring, via);
  const ahead = (x: number, y: number) => (((y - x) % m) + m) % m;
  const forward = ahead(a.s, v.s) <= ahead(a.s, b.s);
  const out: Px[] = [a.at];
  if (forward) {
    let i = Math.floor(a.s) + 1;
    for (let k = 0; k < m && ahead(a.s, i) < ahead(a.s, b.s); k++, i++) {
      out.push([ring[i % m]![0], ring[i % m]![1]]);
    }
  } else {
    let i = Math.ceil(a.s) - 1;
    for (let k = 0; k < m && ahead(i, a.s) < ahead(b.s, a.s); k++, i--) {
      const q = ring[((i % m) + m) % m]!;
      out.push([q[0], q[1]]);
    }
  }
  out.push(b.at);
  return out;
}

function simplifyClosed(p: Px[], eps: number): Px[] {
  if (p.length < 8) return p;
  let far = 0;
  let most = 0;
  for (let i = 1; i < p.length; i++) {
    const d = Math.hypot(p[i]![0] - p[0]![0], p[i]![1] - p[0]![1]);
    if (d > most) {
      most = d;
      far = i;
    }
  }
  const a = simplifyOpen(p.slice(0, far + 1), eps);
  const b = simplifyOpen([...p.slice(far), p[0]!], eps);
  return [...a, ...b.slice(1, -1)];
}
