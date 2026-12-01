/**
 * Drawing a constellation as a figure people would draw: 4 to 8 bright stars inside a cap of 15 to
 * 40 degrees, none closer than 3 degrees to another, joined by the shortest lines that connect them
 * plus one closing line that makes a triangle or a box (the "body"), with a spine of at least three
 * lines and a shape no more than 4:1. Pure; the stars come in already chosen by the caller.
 */
import { type Vec3, normalise } from "../core/util.ts";

export interface FigureStar {
  id: string;
  dir: Vec3;
}

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const angleBetween = (a: Vec3, b: Vec3): number =>
  Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
const DEG = Math.PI / 180;

/** Flat positions of the stars round a centre direction (a gnomonic projection: lines stay straight). */
function flatten(centre: Vec3, stars: readonly FigureStar[]): [number, number][] {
  const helper: Vec3 = Math.abs(centre[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const e1 = normalise([
    centre[1] * helper[2] - centre[2] * helper[1],
    centre[2] * helper[0] - centre[0] * helper[2],
    centre[0] * helper[1] - centre[1] * helper[0],
  ]);
  const e2: Vec3 = [
    centre[1] * e1[2] - centre[2] * e1[1],
    centre[2] * e1[0] - centre[0] * e1[2],
    centre[0] * e1[1] - centre[1] * e1[0],
  ];
  return stars.map((s) => {
    const k = Math.max(0.2, dot(s.dir, centre));
    return [dot(s.dir, e1) / k, dot(s.dir, e2) / k];
  });
}

/** The stars of a figure around `seed`: the nearest first, none within 3 degrees of one taken. */
export function pickFigureStars(
  seed: FigureStar,
  pool: readonly FigureStar[],
  capRad: number,
  want: number,
): FigureStar[] {
  const near = pool
    .filter((s) => s.id !== seed.id && angleBetween(s.dir, seed.dir) <= capRad)
    .sort((a, b) => angleBetween(a.dir, seed.dir) - angleBetween(b.dir, seed.dir));
  const out = [seed];
  for (const s of near) {
    if (out.length >= want) break;
    if (out.every((t) => angleBetween(t.dir, s.dir) >= 3 * DEG)) out.push(s);
  }
  return out;
}

const longestPath = (n: number, edges: readonly [number, number][]): number => {
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const [a, b] of edges) {
    adj[a]!.push(b);
    adj[b]!.push(a);
  }
  const far = (from: number): [number, number] => {
    const dist = new Array<number>(n).fill(-1);
    dist[from] = 0;
    const q = [from];
    let last = from;
    while (q.length) {
      const at = q.shift()!;
      last = at;
      for (const m of adj[at]!)
        if (dist[m] === -1) {
          dist[m] = dist[at]! + 1;
          q.push(m);
        }
    }
    return [last, dist[last]!];
  };
  return far(far(0)[0])[1];
};

/** How elongated a set of flat points is: the long side over the short side of their bounding box along the best of 12 directions. */
function elongation(pts: readonly [number, number][]): number {
  let best = Infinity;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const us = pts.map(([x, y]) => x * c + y * s);
    const vs = pts.map(([x, y]) => -x * s + y * c);
    const w = Math.max(...us) - Math.min(...us);
    const h = Math.max(...vs) - Math.min(...vs);
    best = Math.min(best, Math.max(w, h) / Math.max(1e-9, Math.min(w, h)));
  }
  return best;
}

/** The lines of a figure, or null when the stars do not make a good one. Star ids in `lines` are the given ones. */
export function drawFigure(stars: readonly FigureStar[]): [string, string][] | null {
  if (stars.length < 4) return null;
  const centre = normalise(
    stars.reduce<Vec3>((p, s) => [p[0] + s.dir[0], p[1] + s.dir[1], p[2] + s.dir[2]], [0, 0, 0]),
  );
  const flat = flatten(centre, stars);
  const dist = (i: number, j: number): number =>
    Math.hypot(flat[i]![0] - flat[j]![0], flat[i]![1] - flat[j]![1]);
  // The shortest lines that join them all (grown from the first star).
  const inTree = [0];
  const rest = stars.map((_, i) => i).slice(1);
  const edges: [number, number][] = [];
  while (rest.length) {
    let best = { r: 0, from: 0, d: Infinity };
    rest.forEach((s, r) => {
      for (const t of inTree) {
        const d = dist(s, t);
        if (d < best.d) best = { r, from: t, d };
      }
    });
    const [s] = rest.splice(best.r, 1);
    if (s === undefined) break;
    edges.push([best.from, s]);
    inTree.push(s);
  }
  if (longestPath(stars.length, edges) < 3) return null;
  if (elongation(flat) > 4) return null;
  // One closing line: the shortest that makes a triangle or a box whose corners are all over 30 degrees.
  const adj: number[][] = Array.from({ length: stars.length }, () => []);
  for (const [a, b] of edges) {
    adj[a]!.push(b);
    adj[b]!.push(a);
  }
  const pathBetween = (a: number, b: number): number[] | null => {
    const prev = new Map<number, number>([[a, -1]]);
    const q = [a];
    while (q.length) {
      const at = q.shift()!;
      if (at === b) break;
      for (const m of adj[at]!)
        if (!prev.has(m)) {
          prev.set(m, at);
          q.push(m);
        }
    }
    if (!prev.has(b)) return null;
    const out: number[] = [];
    for (let c = b; c !== -1; c = prev.get(c)!) out.unshift(c);
    return out;
  };
  const cornerOk = (cycle: number[]): boolean =>
    cycle.every((v, i) => {
      const p = flat[cycle[(i + cycle.length - 1) % cycle.length]!]!;
      const n = flat[cycle[(i + 1) % cycle.length]!]!;
      const c = flat[v]!;
      const ux = p[0] - c[0];
      const uy = p[1] - c[1];
      const vx = n[0] - c[0];
      const vy = n[1] - c[1];
      const a = Math.acos(
        Math.max(
          -1,
          Math.min(1, (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1)),
        ),
      );
      return a > 30 * DEG;
    });
  const treeHas = (a: number, b: number): boolean =>
    edges.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const options: { a: number; b: number; d: number }[] = [];
  for (let a = 0; a < stars.length; a++)
    for (let b = a + 1; b < stars.length; b++)
      if (!treeHas(a, b)) options.push({ a, b, d: dist(a, b) });
  options.sort((x, y) => x.d - y.d);
  let closing: [number, number] | null = null;
  for (const o of options) {
    const path = pathBetween(o.a, o.b);
    if (!path || path.length > 4) continue;
    if (cornerOk(path)) {
      closing = [o.a, o.b];
      break;
    }
  }
  const all = closing ? [...edges, closing] : edges;
  return all.map(([a, b]) => [stars[a]!.id, stars[b]!.id]);
}
