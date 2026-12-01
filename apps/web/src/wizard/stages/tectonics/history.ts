/**
 * Forward mode: the crust at the start of the history is carried by the plates for a span of
 * millions of years. Each plate turns rigidly about its Euler pole, so where everything is at any
 * moment is a closed form of the start (no step-by-step drift): a cell of the world at time t takes
 * what lies, at the start, where each plate would have to have come from to be there now.
 *
 * Where two plates cover the same cell the plates are closing: continental crust rides over
 * ocean crust (the ocean plate dives) and of two continents the lighter-ranked one stays on top
 * (a collision). Where no plate covers a cell the plates are opening: new ocean crust fills it,
 * and is given to the plate it grew from. A gap one cell wide between two continental cells is
 * only the grid's rounding, so it is closed with continental crust.
 */
import { type Grid, cellAt } from "../../core/grid.ts";
import { type Vec3, dot, normalise } from "../../core/util.ts";
import { type PlateSet } from "./generate.ts";
import { moveFor } from "./motion.ts";

/** The world at one moment. */
export interface Frame {
  myr: number;
  plate: Uint8Array;
  crust: Uint8Array;
  /** Where in the start's grid each cell's crust came from; -1 for new ocean crust. */
  src: Int32Array;
}

export interface Overlap {
  cell: number;
  /** The plate that stays on top, its source cell, and the one that is covered. */
  winner: number;
  winnerSrc: number;
  loser: number;
  loserSrc: number;
}

/**
 * The overlapped cells within `rings` steps of a cell that is not overlapped: the front of the
 * overlap, where the plates are meeting now.
 */
export function overlapFront(grid: Grid, overlaps: readonly Overlap[], rings: number): Set<number> {
  const covered = new Uint8Array(grid.count);
  for (const o of overlaps) covered[o.cell] = 1;
  const depth = new Int16Array(grid.count);
  let ring: number[] = [];
  for (const o of overlaps) {
    for (let k = 0; k < 8; k++) {
      const j = grid.nbr8[o.cell * 8 + k]!;
      if (j !== o.cell && !covered[j]) {
        depth[o.cell] = 1;
        ring.push(o.cell);
        break;
      }
    }
  }
  const out = new Set<number>(ring);
  for (let d = 2; d <= rings && ring.length > 0; d++) {
    const next: number[] = [];
    for (const i of ring) {
      for (let k = 0; k < 8; k++) {
        const j = grid.nbr8[i * 8 + k]!;
        if (j !== i && covered[j] && depth[j] === 0) {
          depth[j] = d;
          next.push(j);
          out.add(j);
        }
      }
    }
    ring = next;
  }
  return out;
}

/** A plate as a cap: the middle of its cells and how far they reach. */
interface Cap {
  centre: Vec3;
  cosReach: number;
}

function capsOf(grid: Grid, set: PlateSet): (Cap | null)[] {
  const n = set.plates.length;
  const sum = Array.from({ length: n }, () => [0, 0, 0] as Vec3);
  const has = new Uint8Array(n);
  for (let i = 0; i < grid.count; i++) {
    const p = set.start[i]!;
    sum[p]![0] += grid.x[i]!;
    sum[p]![1] += grid.y[i]!;
    sum[p]![2] += grid.z[i]!;
    has[p] = 1;
  }
  const caps: (Cap | null)[] = sum.map((s, p) =>
    has[p] ? { centre: normalise(s), cosReach: 1 } : null,
  );
  const reach = new Float64Array(n);
  for (let i = 0; i < grid.count; i++) {
    const c = caps[set.start[i]!];
    if (!c) continue;
    const d = Math.acos(
      Math.max(-1, Math.min(1, dot(c.centre, [grid.x[i]!, grid.y[i]!, grid.z[i]!]))),
    );
    if (d > reach[set.start[i]!]!) reach[set.start[i]!] = d;
  }
  return caps.map((c, p) =>
    c
      ? {
          centre: c.centre,
          cosReach: Math.cos(Math.min(Math.PI, reach[p]! + grid.cellWidth * 1.5)),
        }
      : null,
  );
}

export class Timeline {
  private readonly caps: (Cap | null)[];
  constructor(
    readonly grid: Grid,
    readonly set: PlateSet,
    readonly crust0: Uint8Array,
  ) {
    this.caps = capsOf(grid, set);
  }

  /** The world `myr` million years after the start. At 0 it is the start itself. */
  frameAt(myr: number, onOverlap?: (o: Overlap) => void): Frame {
    const { grid, set, crust0 } = this;
    const n = grid.count;
    const plate = new Uint8Array(n);
    const crust = new Uint8Array(n);
    const src = new Int32Array(n).fill(-2);
    if (myr === 0) {
      plate.set(set.start);
      crust.set(crust0);
      for (let i = 0; i < n; i++) src[i] = i;
      return { myr, plate, crust, src };
    }
    // The turn that takes a cell now back to where its crust was at the start, for each plate.
    const centres = this.caps.map((c, p) =>
      c ? moveFor(c.centre, set.plates[p]!.motion, myr) : null,
    );
    const back = set.plates.map((pl) => ({ pole: pl.motion.pole, angle: -pl.motion.rate * myr }));
    for (let i = 0; i < n; i++) {
      const v: Vec3 = [grid.x[i]!, grid.y[i]!, grid.z[i]!];
      let bestKey = Infinity;
      let bestP = -1;
      let bestS = -1;
      let second = -1;
      let secondS = -1;
      let secondKey = Infinity;
      for (let p = 0; p < set.plates.length; p++) {
        const cap = this.caps[p];
        if (!cap) continue;
        const c = centres[p]!;
        if (v[0] * c[0] + v[1] * c[1] + v[2] * c[2] < cap.cosReach) continue;
        const r = rotate(v, back[p]!.pole, back[p]!.angle);
        const s = cellAt(grid, r[0], r[1], r[2]);
        if (set.start[s] !== p) continue;
        // On top: continental crust first, then the lower rank.
        const key = (crust0[s] ? 0 : 1) + set.plates[p]!.rank * 0.5;
        if (key < bestKey) {
          second = bestP;
          secondS = bestS;
          secondKey = bestKey;
          bestKey = key;
          bestP = p;
          bestS = s;
        } else if (key < secondKey) {
          second = p;
          secondS = s;
          secondKey = key;
        }
      }
      if (bestP >= 0) {
        plate[i] = bestP;
        crust[i] = crust0[bestS]!;
        src[i] = bestS;
        if (second >= 0 && onOverlap) {
          onOverlap({ cell: i, winner: bestP, winnerSrc: bestS, loser: second, loserSrc: secondS });
        }
      }
    }
    this.fillGaps(plate, crust, src);
    return { myr, plate, crust, src };
  }

  /** The plate on top at a point `myr` after the start (-1 where the plates have opened a gap). */
  plateAtPoint(v: Vec3, myr: number): number {
    const { grid, set, crust0 } = this;
    if (myr === 0) return set.start[cellAt(grid, v[0], v[1], v[2])]!;
    let bestKey = Infinity;
    let bestP = -1;
    for (let p = 0; p < set.plates.length; p++) {
      const cap = this.caps[p];
      if (!cap) continue;
      const c = moveFor(cap.centre, set.plates[p]!.motion, myr);
      if (dot(v, c) < cap.cosReach) continue;
      const m = set.plates[p]!.motion;
      const r = rotate(v, m.pole, -m.rate * myr);
      const s = cellAt(grid, r[0], r[1], r[2]);
      if (set.start[s] !== p) continue;
      const key = (crust0[s] ? 0 : 1) + set.plates[p]!.rank * 0.5;
      if (key < bestKey) {
        bestKey = key;
        bestP = p;
      }
    }
    return bestP;
  }

  /** Gives every uncovered cell (src -2) new ocean crust and the plate it grew from. */
  private fillGaps(plate: Uint8Array, crust: Uint8Array, src: Int32Array): void {
    const { grid } = this;
    let gaps: number[] = [];
    for (let i = 0; i < grid.count; i++) if (src[i] === -2) gaps.push(i);
    if (gaps.length === 0) return;
    // Rounding gaps first: with continental crust on both sides they are closed with crust.
    const covered = (i: number) => src[i]! !== -2;
    const stitch = new Map<number, boolean>();
    for (const i of gaps) {
      let cont = 0;
      let all = 0;
      for (let k = 0; k < 8; k++) {
        const j = grid.nbr8[i * 8 + k]!;
        if (j === i || !covered(j)) continue;
        all++;
        if (crust[j]) cont++;
      }
      stitch.set(i, all >= 5 && cont >= 5);
    }
    for (let pass = 0; pass < 80 && gaps.length > 0; pass++) {
      const done: { i: number; p: number }[] = [];
      for (const i of gaps) {
        const votes = new Map<number, number>();
        for (let k = 0; k < 8; k++) {
          const j = grid.nbr8[i * 8 + k]!;
          if (j === i || !covered(j)) continue;
          votes.set(plate[j]!, (votes.get(plate[j]!) ?? 0) + 1);
        }
        if (votes.size === 0) continue;
        let best = -1;
        let bestN = 0;
        for (const [p, c] of [...votes].sort((a, b) => a[0] - b[0])) {
          if (c > bestN) {
            bestN = c;
            best = p;
          }
        }
        done.push({ i, p: best });
      }
      if (done.length === 0) break;
      for (const { i, p } of done) {
        plate[i] = p;
        crust[i] = stitch.get(i) ? 1 : 0;
        src[i] = -1;
      }
      gaps = gaps.filter((i) => src[i] === -2);
    }
    for (const i of gaps) src[i] = -1; // an isolated leftover (cannot happen on a connected grid)
  }
}

function rotate(v: Vec3, axis: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const kx = axis[1] * v[2] - axis[2] * v[1];
  const ky = axis[2] * v[0] - axis[0] * v[2];
  const kz = axis[0] * v[1] - axis[1] * v[0];
  const d = (axis[0] * v[0] + axis[1] * v[1] + axis[2] * v[2]) * (1 - c);
  return [
    v[0] * c + kx * s + axis[0] * d,
    v[1] * c + ky * s + axis[1] * d,
    v[2] * c + kz * s + axis[2] * d,
  ];
}
