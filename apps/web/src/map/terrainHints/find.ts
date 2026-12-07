/**
 * Finding hints: what a painted map's picture says about height, read the way a person reads it.
 * Water joined to the map's edge is sea and its edge the coast; enclosed water is a lake; a blue
 * line is a river, flowing to the sea or a lake at one end (or into the river it joins, or towards
 * the end drawn wider); crowds of small dark marks wider than tall are mountain symbols, whose
 * spine is a ridge and whose largest symbols are peaks; short level greenish strokes are reeds,
 * a marsh; red-brown lines are roads, a weak hint of gentle ground. Since stage 40, a line with a
 * row of short ticks on one side (hachures) is a cliff, high on the side the ticks hang from, and
 * low arcs with no point (⌒) drawn close together are hills. Forests are looked at and left out:
 * they grow on hills and plains alike. No DOM: it runs in the worker and under the tests.
 */
import type { Px } from "../findAreas/contour.ts";
import { boxMean } from "../findAreas/ink.ts";
import type { LabPicture } from "../findAreas/lab.ts";
import { inkMasks, type PictureGround } from "../findPaths/classes.ts";
import { lineLength, simplifyOpen, smoothOpen } from "../findPaths/lines.ts";
import type { TraceReply } from "../findPaths/protocol.ts";
import { outlineOf, type Piece, pieces, stepsFrom } from "./masks.ts";
import type { Found, FoundHint } from "./types.ts";

export interface HintPicture {
  pic: LabPicture;
  ground: PictureGround;
  /** Follows the painted line nearest a point, as Find paths' Trace does (with its branches). */
  trace: (at: Px) => TraceReply;
  /** Kilometres a pixel of the working copy, for the sizes said in words; null without a scale. */
  kmPerPx?: number | null;
}

/** Found hints at or above this start in use; the others wait (decision 2). */
export const LIKELY = 0.7;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const COMPASS = [
  "east",
  "south-east",
  "south",
  "south-west",
  "west",
  "north-west",
  "north",
  "north-east",
];
/** The way from a line's first point to its last, as a compass word (north is up). */
export const compass = (line: readonly Px[]): string => {
  const a = line[0]!;
  const b = line[line.length - 1]!;
  return COMPASS[((Math.round(Math.atan2(b[1] - a[1], b[0] - a[0]) / (Math.PI / 4)) % 8) + 8) % 8]!;
};

interface Symbol_ {
  x: number;
  y: number;
  w: number;
}

/** Looks at a picture once for everything it says about height. */
export function findHints(src: HintPicture): Found {
  const t0 = performance.now();
  const { pic, ground } = src;
  const { w, h } = pic;
  const g = ground.grid;
  const gw = g.w;
  const gh = g.h;
  const gn = gw * gh;
  const c = g.cell;
  /** Sizes are tuned on a picture 960 pixels across; a larger picture's land is drawn larger. */
  const S = Math.max(w, h) / 960;
  const hints: FoundHint[] = [];
  const notUsed: string[] = [];
  const cellOf = (p: Px) => {
    const x = Math.max(0, Math.min(gw - 1, Math.floor((p[0] + 0.5) / c)));
    const y = Math.max(0, Math.min(gh - 1, Math.floor((p[1] + 0.5) / c)));
    return y * gw + x;
  };
  const cellMiddle = (i: number): Px => [
    ((i % gw) + 0.5) * c - 0.5,
    (((i / gw) | 0) + 0.5) * c - 0.5,
  ];
  const area = (cells: number) => {
    const k = src.kmPerPx;
    return k ? `${Math.round(cells * c * c * k * k).toLocaleString("en")} km²` : null;
  };

  // ---- Water: joined to the map's edge it is sea; enclosed and larger than a pond, a lake.
  const water = pieces(ground.water, gw, gh);
  const sea = new Uint8Array(gn);
  const lake = new Uint8Array(gn);
  let seaCells = 0;
  for (const p of water.list) {
    if (!p.edge) continue;
    for (const i of p.cells) sea[i] = 1;
    seaCells += p.cells.length;
  }
  if (seaCells > 0) {
    hints.push({
      kind: "sea",
      conf: 0.97,
      why: `Blue-grey water joined to the map's edge (${Math.round((seaCells / gn) * 100)}% of the picture). The sea floor deepens away from the shore.`,
    });
    hints.push({
      kind: "coast",
      conf: 0.95,
      why: "Where the sea meets the land: held at sea level.",
    });
  }
  const leastLake = Math.max(400 * S * S, 0.0004 * w * h) / (c * c);
  for (const p of water.list) {
    // Larger than a pond, and not a wide stretch of a river's ink.
    if (p.edge || p.cells.length < leastLake) continue;
    const m = new Uint8Array(gn);
    for (const i of p.cells) m[i] = 1;
    // At least ten pixels across somewhere: deeper inside than a river's ink is wide.
    const inside = stepsFrom(
      m.map((v) => 1 - v),
      gw,
      gh,
      64,
    );
    let deepest = 0;
    for (const i of p.cells) deepest = Math.max(deepest, inside[i]!);
    if (deepest * c < 5) continue;
    for (const i of p.cells) lake[i] = 1;
    const ring = outlineOf(m, gw, gh, c, Math.max(1.2, c * 0.8));
    if (!ring) continue;
    const size = area(p.cells.length);
    hints.push({
      kind: "lake",
      points: ring,
      conf: 0.86,
      why: `Blue-grey water enclosed by land${size ? ` (${size})` : ""}: a lake fills a hollow, flat on top.`,
    });
  }

  // ---- Painted rivers, each followed end to end with its branches.
  const reach = Math.max(1, Math.round((10 * S) / c));
  const wetAt = (p: Px): "sea" | "lake" | null => {
    const i = cellOf(p);
    const x = i % gw;
    const y = (i / gw) | 0;
    let found: "sea" | "lake" | null = null;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
        const v = yy * gw + xx;
        if (sea[v]) return "sea";
        if (lake[v]) found = "lake";
      }
    }
    return found;
  };
  const { dark } = inkMasks(pic);
  let meanA = 0;
  let meanB = 0;
  {
    const stride = Math.max(1, Math.floor((w * h) / 40_000));
    let k = 0;
    for (let i = 0; i < w * h; i += stride) {
      meanA += pic.A[i]!;
      meanB += pic.B[i]!;
      k++;
    }
    meanA /= k;
    meanB /= k;
  }
  /** How much blue ink there is round a point: a river is drawn wider downstream. */
  const inkWidth = (p: Px) => {
    let k = 0;
    const r = Math.max(3, Math.round(5 * S));
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = Math.round(p[0] + dx);
        const y = Math.round(p[1] + dy);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const i = y * w + x;
        if (dark[i] && pic.B[i]! < meanB - 6) k++;
      }
    }
    return k;
  };
  const covered = new Uint8Array(gn);
  const coverR = Math.max(1, Math.ceil((6 * S) / c));
  const cover = (line: readonly Px[]) => {
    for (let k = 0; k < line.length; k++) {
      const a = line[Math.max(0, k - 1)]!;
      const b = line[k]!;
      const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / c));
      for (let s = 0; s <= steps; s++) {
        const i = cellOf([a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps]);
        const x = i % gw;
        const y = (i / gw) | 0;
        for (let dy = -coverR; dy <= coverR; dy++) {
          for (let dx = -coverR; dx <= coverR; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < gw && yy < gh) covered[yy * gw + xx] = 1;
          }
        }
      }
    }
  };
  const coverCell = (i: number) => {
    const x = i % gw;
    const y = (i / gw) | 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < gw && yy < gh) covered[yy * gw + xx] = 1;
      }
    }
  };
  /** Whether most of a line lies where a line already found does: the same line found again. */
  const foundBefore = (line: readonly Px[]) => {
    let on = 0;
    for (const p of line) if (covered[cellOf(p)]) on++;
    return on > line.length * 0.5;
  };
  /** An uncovered cell of a mask with the most uncovered cells of it round it; -1 when none. */
  const seedIn = (mask: Uint8Array) => {
    let seed = -1;
    let best = 0;
    for (let i = 0; i < gn; i++) {
      if (!mask[i] || covered[i] || ground.water[i]) continue;
      let k = 0;
      const x = i % gw;
      const y = (i / gw) | 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
          const v = yy * gw + xx;
          if (mask[v] && !covered[v]) k++;
        }
      }
      if (k > best) {
        best = k;
        seed = i;
      }
      if (k >= 7) break;
    }
    return best >= 4 ? seed : -1;
  };
  const shortest = 30 * S;
  for (let guard = 0; guard < 30; guard++) {
    const seed = seedIn(ground.river);
    if (seed < 0) break;
    const r = src.trace(cellMiddle(seed));
    if (!r.ok || r.kind !== "river" || r.loop) {
      coverCell(seed);
      if (r.ok) cover(r.points);
      continue;
    }
    const again = foundBefore(r.points);
    cover(r.points);
    for (const b of r.branches) cover(b);
    if (again || lineLength(r.points) < shortest) continue;
    let main = r.points.slice();
    const e0 = wetAt(main[0]!);
    const e1 = wetAt(main[main.length - 1]!);
    let why: string;
    let conf: number;
    if ((e1 && !e0) || (e1 === "sea" && e0 !== "sea")) {
      why = `Blue line that reaches the ${e1} at its ${compass(main)} end: it flows that way.`;
      conf = 0.92;
    } else if (e0) {
      main.reverse();
      why = `Blue line that reaches the ${e0} at its ${compass(main)} end: it flows that way.`;
      conf = 0.92;
    } else {
      const a = inkWidth(main[Math.floor(main.length * 0.1)]!);
      const b = inkWidth(main[Math.floor(main.length * 0.9)]!);
      if (a > b) main.reverse();
      why = `Drawn wider at its ${compass(main)} end: probably flows that way.`;
      conf = 0.62;
    }
    main = simplifyOpen(main, 1.2 * Math.max(1, S));
    hints.push({ kind: "river", points: main, conf, why });
    for (const branch of r.branches) {
      let line = branch.slice();
      if (lineLength(line) < shortest) continue;
      // A branch ends on the river it joins, which is where it flows; unless it rises by water.
      if (wetAt(line[0]!) && !wetAt(line[line.length - 1]!)) line = line.reverse();
      hints.push({
        kind: "river",
        points: simplifyOpen(line, 1.2 * Math.max(1, S)),
        conf: 0.84,
        why: "Joins a larger river: flows into it, so it lies above it.",
      });
    }
  }

  // ---- Painted roads: a weak hint that the ground is gentle.
  for (let guard = 0; guard < 12; guard++) {
    const seed = seedIn(ground.road);
    if (seed < 0) break;
    const r = src.trace(cellMiddle(seed));
    if (!r.ok || r.kind !== "road") {
      coverCell(seed);
      if (r.ok) cover(r.points);
      continue;
    }
    const again = foundBefore(r.points);
    cover(r.points);
    if (again || lineLength(r.points) < shortest * 2) continue;
    hints.push({
      kind: "road",
      points: simplifyOpen(r.points, 1.5 * Math.max(1, S)),
      conf: 0.35,
      why: "A road: roads keep to gentle ground and cross ranges at passes. A weak hint.",
    });
  }

  // ---- Mountain symbols: small dark marks wider than tall, not blue, red or green.
  const n = w * h;
  const cand = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!dark[i]) continue;
    const a = pic.A[i]!;
    const b = pic.B[i]!;
    if (b < meanB - 8 || a > meanA + 14 || a < meanA - 6) continue;
    cand[i] = 1;
  }
  const marks = pieces(cand, w, h, true);

  // ---- Cliffs: a line with a row of short ticks on one side of it (hachures), stage 40.
  const combs = new Set<number>();
  marks.list.forEach((p, k) => {
    const found = hachures(p, cand, w, h, S, (q) => ground.water[cellOf(q)] === 1);
    if (!found) return;
    combs.add(k);
    hints.push(found);
  });

  const symbols: Symbol_[] = [];
  const hillMarks: Symbol_[] = [];
  marks.list.forEach((p, k) => {
    if (combs.has(k)) return;
    const sw = p.x1 - p.x0 + 1;
    const sh = p.y1 - p.y0 + 1;
    const count = p.cells.length;
    // A hill mark (⌒, stage 40): much wider than tall, rounded, with one top and no point.
    if (sw >= 8 && sh >= 3 && count >= 8 && sw / sh >= 2.1 && sh <= 14 * Math.max(1, S)) {
      if (ground.water[cellOf([(p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2])]) return;
      let a = 0;
      for (const i of p.cells) a += pic.A[i]!;
      if (a / count < meanA - 4) return;
      if (oneRoundTop(p, w)) {
        hillMarks.push({ x: (p.x0 + p.x1) / 2, y: (p.y0 + p.y1) / 2, w: sw });
        return;
      }
    }
    if (count < 10 || sh < 5 || sh > 40 * Math.max(1, S) || sw < 8) return;
    if (sw / sh < 1.05 || count > sw * sh * 0.7) return;
    if (ground.water[cellOf([(p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2])]) return;
    // Green as a whole (reeds, trees), its edges blended with the ground: not a mountain.
    let a = 0;
    for (const i of p.cells) a += pic.A[i]!;
    if (a / count < meanA - 4) return;
    // A chain of symbols drawn touching: cut into pieces about as wide as tall-and-a-half.
    const n = sw > 3 * sh ? Math.round(sw / (1.6 * sh)) : 1;
    if (n > 8) return;
    for (let j = 0; j < n; j++) {
      symbols.push({ x: p.x0 + ((j + 0.5) * sw) / n, y: (p.y0 + p.y1) / 2, w: sw / n });
    }
  });
  const allWidths = symbols.map((s) => s.w).sort((a, b) => a - b);
  const medAll = allWidths[allWidths.length >> 1] ?? 15;
  /** A symbol's width against the picture's usual one, as a height 0 to 1. */
  const sizeToH = (sw: number) => 0.32 + 0.62 * clamp01((sw / medAll - 0.6) / 0.87);
  const symG = new Float32Array(gn);
  for (const s of symbols) symG[cellOf([s.x, s.y])] = symG[cellOf([s.x, s.y])]! + 1;
  const density = boxMean(
    boxMean(symG, gw, gh, Math.max(1, Math.round((32 * S) / c))),
    gw,
    gh,
    Math.max(1, Math.round((24 * S) / c)),
  );
  let densest = 0;
  for (let i = 0; i < gn; i++) if (density[i]! > densest) densest = density[i]!;
  const high = new Uint8Array(gn);
  for (let i = 0; i < gn; i++) high[i] = density[i]! > densest * 0.2 && !ground.water[i] ? 1 : 0;
  const ranges = pieces(high, gw, gh, true);
  const leastRange = (1200 * S * S) / (c * c);
  const ranked = ranges.list
    .filter((p) => p.cells.length >= leastRange)
    .sort((a, b) => b.cells.length - a.cells.length);
  for (const p of ranked) {
    const m = new Uint8Array(gn);
    for (const i of p.cells) m[i] = 1;
    const mine = symbols.filter((s) => m[cellOf([s.x, s.y])]);
    if (mine.length < 8) continue;
    const ws = mine.map((s) => s.w).sort((a, b) => a - b);
    const med = ws[ws.length >> 1]!;
    const ring = outlineOf(m, gw, gh, c, 4 * Math.max(1, S));
    if (!ring) continue;
    hints.push({
      kind: "highland",
      points: ring,
      h: sizeToH(ws[Math.floor(ws.length * 0.15)]!) * 0.8,
      h2: sizeToH(ws[Math.floor(ws.length * 0.9)]!),
      conf: Math.min(0.9, 0.55 + mine.length / 200),
      why: `${mine.length} mountain symbols drawn close together: high ground.`,
    });
    // The spine: the symbols' main direction, then the size-weighted middle of each stretch.
    let sx = 0;
    let sy = 0;
    let sw = 0;
    for (const s of mine) {
      const wt = s.w * s.w;
      sx += s.x * wt;
      sy += s.y * wt;
      sw += wt;
    }
    sx /= sw;
    sy /= sw;
    let cxx = 0;
    let cxy = 0;
    let cyy = 0;
    for (const s of mine) {
      const wt = s.w * s.w;
      const dx = s.x - sx;
      const dy = s.y - sy;
      cxx += wt * dx * dx;
      cxy += wt * dx * dy;
      cyy += wt * dy * dy;
    }
    const th = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    const ux = Math.cos(th);
    const uy = Math.sin(th);
    const along = mine.map((s) => (s.x - sx) * ux + (s.y - sy) * uy);
    const lo = Math.min(...along);
    const hi = Math.max(...along);
    // Only a chain longer than it is wide has a spine.
    const across = Math.sqrt(Math.max(0, (cxx + cyy) / sw - (hi - lo) ** 2 / 12));
    const bins = Math.max(3, Math.min(8, Math.round((hi - lo) / (70 * S))));
    const spine: { p: Px; w: number }[] = [];
    for (let b = 0; b < bins; b++) {
      let ax = 0;
      let ay = 0;
      let aw = 0;
      let sumW = 0;
      let count = 0;
      mine.forEach((s, k) => {
        const t = (along[k]! - lo) / (hi - lo + 1e-6);
        if (Math.floor(t * bins) !== b) return;
        const wt = s.w ** 3;
        ax += s.x * wt;
        ay += s.y * wt;
        aw += wt;
        sumW += s.w;
        count++;
      });
      if (aw) spine.push({ p: [ax / aw, ay / aw], w: sumW / count });
    }
    if (spine.length >= 2 && hi - lo > 1.5 * across) {
      const ridgeW = spine.reduce((a, s) => a + s.w, 0) / spine.length;
      const line = smoothOpen(
        spine.map((s) => s.p),
        1,
      );
      hints.push({
        kind: "ridge",
        points: line,
        h: sizeToH(ridgeW + medAll * 0.13),
        conf: 0.76,
        why: `The spine of a chain of ${mine.length} mountain symbols, through where they are drawn largest.`,
      });
    }
    // Peaks: the largest symbols, well apart (artists draw higher peaks bigger).
    const big = mine.slice().sort((a, b) => b.w - a.w);
    const apart = 95 * S;
    const peaks: Symbol_[] = [];
    for (const s of big) {
      if (peaks.length >= 3 || s.w < ws[Math.floor(ws.length * 0.8)]!) break;
      if (peaks.some((q) => Math.hypot(q.x - s.x, q.y - s.y) < apart)) continue;
      peaks.push(s);
    }
    for (const s of peaks) {
      const near = mine.filter((q) => Math.hypot(q.x - s.x, q.y - s.y) < 40 * S);
      const mw = near.reduce((a, q) => a + q.w, 0) / near.length;
      hints.push({
        kind: "peak",
        at: [s.x, s.y],
        h: sizeToH(mw + medAll * 0.2),
        conf: Math.min(0.88, 0.5 + (0.06 * ((s.w - med) * 15)) / medAll + 0.03 * near.length),
        why: `Mountain symbols drawn largest here (${Math.round(s.w)} px wide, against ${Math.round(med)} px elsewhere): likely a summit.`,
      });
    }
  }

  // ---- Hill marks drawn close together: rolling ground, lower than mountains (stage 40).
  if (hillMarks.length >= 6) {
    const hillG = new Float32Array(gn);
    for (const s of hillMarks) hillG[cellOf([s.x, s.y])] = hillG[cellOf([s.x, s.y])]! + 1;
    const d = boxMean(
      boxMean(hillG, gw, gh, Math.max(1, Math.round((28 * S) / c))),
      gw,
      gh,
      Math.max(1, Math.round((20 * S) / c)),
    );
    let most = 0;
    for (let i = 0; i < gn; i++) if (d[i]! > most) most = d[i]!;
    const m = new Uint8Array(gn);
    for (let i = 0; i < gn; i++) m[i] = d[i]! > most * 0.2 && !ground.water[i] ? 1 : 0;
    for (const p of pieces(m, gw, gh, true).list.sort((a, b) => b.cells.length - a.cells.length)) {
      const own = new Uint8Array(gn);
      for (const i of p.cells) own[i] = 1;
      const mine = hillMarks.filter((s) => own[cellOf([s.x, s.y])]);
      if (mine.length < 6) continue;
      const ring = outlineOf(own, gw, gh, c, 3 * Math.max(1, S));
      if (!ring) continue;
      hints.push({
        kind: "hills",
        points: ring,
        h: 0.15,
        h2: 0.35,
        conf: Math.min(0.86, 0.56 + mine.length / 80),
        why: `${mine.length} hill marks (⌒, wider than tall, no point) drawn close together: rolling ground, lower than mountains.`,
      });
    }
  }

  // ---- Reed marks: short level greenish strokes with tufts; marsh lies very low and flat.
  {
    const reeds = new Float32Array(gn);
    let found = 0;
    const shortRun = Math.max(5, Math.round(6 * S));
    const longRun = Math.max(12, Math.round(14 * S));
    for (let y = 2; y < h - 3; y++) {
      let run = 0;
      for (let x = 0; x <= w; x++) {
        const i = y * w + x;
        const on =
          x < w &&
          dark[i] === 1 &&
          pic.A[i]! < meanA - 4 &&
          pic.B[i]! < meanB + 4 &&
          pic.B[i]! > meanB - 30;
        if (on) {
          run++;
          continue;
        }
        if (run >= shortRun && run <= longRun) {
          // A level stroke, not the top of a filled shape: little ink just below it.
          let below = 0;
          for (let k = x - run; k < x; k++) below += dark[(y + 2) * w + k] ? 1 : 0;
          if (below < 3 && !ground.water[cellOf([x - run / 2, y])]) {
            const ci = cellOf([x - run / 2, y]);
            reeds[ci] = reeds[ci]! + 1;
            found++;
          }
        }
        run = 0;
      }
    }
    if (found > 6) {
      const d = boxMean(
        boxMean(reeds, gw, gh, Math.max(1, Math.round((16 * S) / c))),
        gw,
        gh,
        Math.max(1, Math.round((12 * S) / c)),
      );
      let most = 0;
      for (let i = 0; i < gn; i++) if (d[i]! > most) most = d[i]!;
      const m = new Uint8Array(gn);
      for (let i = 0; i < gn; i++) m[i] = d[i]! > most * 0.25 && !ground.water[i] ? 1 : 0;
      const ring = outlineOf(m, gw, gh, c, 3 * Math.max(1, S));
      if (ring) {
        hints.push({
          kind: "marsh",
          points: ring,
          h: 0.01,
          conf: 0.72,
          why: `${found} reed marks (short level strokes with tufts): marsh lies very low and flat.`,
        });
      }
    }
  }

  // ---- What says nothing about height.
  {
    const forests = pieces(ground.forest, gw, gh).list.filter(
      (p) => p.cells.length * c * c > 800 * S * S,
    ).length;
    if (forests > 0) {
      notUsed.push(
        `${forests} forest${forests > 1 ? "s" : ""} (green, with tree marks). Forests grow on hills and plains alike: they say nothing about height, so they are not used.`,
      );
    }
  }
  return { hints, notUsed, ms: performance.now() - t0 };
}

/**
 * Whether a mark's top is one rounded hump (⌒), not a point (^) and not two tops side by side:
 * the topmost ink of each column falls away from one top on both sides, never rising again, and
 * the top is broad. A point's top is a column or two wide; an arc's a third of its width or so.
 */
function oneRoundTop(p: Piece, w: number): boolean {
  const sw = p.x1 - p.x0 + 1;
  const tops = new Array<number>(sw).fill(Infinity);
  for (const i of p.cells) {
    const x = (i % w) - p.x0;
    const y = (i / w) | 0;
    if (y < tops[x]!) tops[x] = y;
  }
  let best = 0;
  for (let x = 1; x < sw; x++) if (tops[x]! < tops[best]!) best = x;
  // The top is about in the middle.
  if (best < sw * 0.2 || best > sw * 0.8) return false;
  for (const step of [1, -1]) {
    let deepest = tops[best]!;
    for (let x = best + step; x >= 0 && x < sw; x += step) {
      const t = tops[x]!;
      if (t === Infinity) continue;
      if (t < deepest - 1.5) return false;
      deepest = Math.max(deepest, t);
    }
  }
  // Broad on top: the columns within a pixel of the top.
  let broad = 0;
  for (let x = 0; x < sw; x++) if (tops[x]! <= tops[best]! + 1) broad++;
  return broad >= Math.max(3, sw * 0.22);
}

/**
 * A cliff drawn as hachures: a line with a row of short ticks all on one side of it, about evenly
 * spaced. The mark is cut into stretches along its length; in each, the line is the direction and
 * offset where most of the ink lines up, and the ticks are the ink beside it, counted as runs a
 * few pixels off the line. Ink on both sides (crossed hatching), ticks that are long, or no line
 * at all, is not a cliff; nor is a row along the water's edge (shore ripples, painted surf). The
 * cliff runs so that its ticks are on its right: high on its left, as the Cliff tool draws it.
 */
function hachures(
  p: Piece,
  ink: Uint8Array,
  w: number,
  h: number,
  S: number,
  wet: (q: Px) => boolean,
): FoundHint | null {
  const bw = p.x1 - p.x0 + 1;
  const bh = p.y1 - p.y0 + 1;
  const long = Math.max(bw, bh);
  if (long < 40 * S || long > 0.5 * Math.max(w, h) || p.cells.length < 30) return null;
  const xs = p.cells.map((i) => i % w);
  const ys = p.cells.map((i) => (i / w) | 0);
  const n = xs.length;
  // The mark's main direction.
  let mx = 0;
  let my = 0;
  for (let k = 0; k < n; k++) {
    mx += xs[k]!;
    my += ys[k]!;
  }
  mx /= n;
  my /= n;
  let cxx = 0;
  let cxy = 0;
  let cyy = 0;
  for (let k = 0; k < n; k++) {
    const dx = xs[k]! - mx;
    const dy = ys[k]! - my;
    cxx += dx * dx;
    cxy += dx * dy;
    cyy += dy * dy;
  }
  const th0 = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const ux = Math.cos(th0);
  const uy = Math.sin(th0);
  const along = xs.map((x, k) => (x - mx) * ux + (ys[k]! - my) * uy);
  let lo = Infinity;
  let hi = -Infinity;
  for (const t of along) {
    lo = Math.min(lo, t);
    hi = Math.max(hi, t);
  }
  const L = Math.max(10, 20 * S);
  const bins = Math.max(1, Math.round((hi - lo) / L));
  const span = (hi - lo) / bins;
  const tickMost = Math.max(6, 14 * S);
  const at = (x: number, y: number) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    return xi >= 0 && yi >= 0 && xi < w && yi < h && ink[yi * w + xi] === 1;
  };
  type Stretch = { side: 1 | -1; ticks: number; mid: Px; nx: number; ny: number } | null;
  const stretches: Stretch[] = [];
  for (let b = 0; b < bins; b++) {
    const mine: number[] = [];
    for (let k = 0; k < n; k++) {
      const t = (along[k]! - lo) / span;
      if (Math.min(bins - 1, Math.floor(t)) === b) mine.push(k);
    }
    if (mine.length < span) {
      stretches.push(null);
      continue;
    }
    // The line: the direction and offset where most of the stretch's ink lines up.
    let best = { count: 0, a: th0, o: 0 };
    for (let da = -0.6; da <= 0.6001; da += 0.05) {
      const a = th0 + da;
      const nx = -Math.sin(a);
      const ny = Math.cos(a);
      const hist = new Map<number, number>();
      for (const k of mine) {
        const o = Math.round(xs[k]! * nx + ys[k]! * ny);
        hist.set(o, (hist.get(o) ?? 0) + 1);
      }
      for (const [o, c] of hist) {
        const count = c + (hist.get(o - 1) ?? 0) + (hist.get(o + 1) ?? 0);
        if (count > best.count) best = { count, a, o };
      }
    }
    const nx = -Math.sin(best.a);
    const ny = Math.cos(best.a);
    const dx = Math.cos(best.a);
    const dy = Math.sin(best.a);
    let plus = 0;
    let minus = 0;
    let far = 0;
    let lx = 0;
    let ly = 0;
    let ln = 0;
    let t0 = Infinity;
    let t1 = -Infinity;
    for (const k of mine) {
      const d = xs[k]! * nx + ys[k]! * ny - best.o;
      if (Math.abs(d) <= 1.5) {
        lx += xs[k]!;
        ly += ys[k]!;
        ln++;
        const t = xs[k]! * dx + ys[k]! * dy;
        t0 = Math.min(t0, t);
        t1 = Math.max(t1, t);
      } else if (d > 1.5 && d <= tickMost + 2) plus++;
      else if (d < -1.5 && d >= -tickMost - 2) minus++;
      else far++;
    }
    // A line runs the length of the stretch.
    if (ln < span || t1 - t0 < span * 0.7) {
      stretches.push(null);
      continue;
    }
    const side: 1 | -1 = plus >= minus ? 1 : -1;
    const strong = Math.max(plus, minus);
    const weak = Math.min(plus, minus);
    // Ticks on one side only, short, and enough of them.
    if (strong < 4 || weak * 3 > strong || far * 4 > strong) {
      stretches.push(null);
      continue;
    }
    // The ticks, counted as runs of ink a few pixels off the line.
    const cx = lx / ln;
    const cy = ly / ln;
    const off = Math.min(3.5, tickMost * 0.5);
    let runs = 0;
    let on = false;
    const tm = cx * dx + cy * dy;
    for (let t = t0 - tm; t <= t1 - tm; t += 0.5) {
      const x = cx + dx * t + nx * off * side;
      const y = cy + dy * t + ny * off * side;
      const now = at(x, y);
      if (now && !on) runs++;
      on = now;
    }
    if (runs < 1 || runs > (t1 - t0) / 2) {
      stretches.push(null);
      continue;
    }
    // Normals point along the mark's main direction's right.
    const flipN = dx * ux + dy * uy < 0 ? -1 : 1;
    stretches.push({
      side: (side * flipN) as 1 | -1,
      ticks: runs,
      mid: [cx, cy],
      nx: nx * flipN,
      ny: ny * flipN,
    });
  }
  // The longest run of stretches with ticks on the same side.
  let bestRun: NonNullable<Stretch>[] = [];
  let cur: NonNullable<Stretch>[] = [];
  for (const st of stretches) {
    if (st && (cur.length === 0 || cur[0]!.side === st.side)) cur.push(st);
    else cur = st ? [st] : [];
    if (cur.length > bestRun.length) bestRun = cur.slice();
  }
  const ticks = bestRun.reduce((a, s) => a + s.ticks, 0);
  if (bestRun.length < 3 || ticks < 8) return null;
  const side = bestRun[0]!.side;
  // Not along the water's edge: shore ripples and painted surf.
  const reach = tickMost + 8 * S;
  let shore = 0;
  for (const st of bestRun) {
    for (const sgn of [1, -1]) {
      const q: Px = [st.mid[0] + st.nx * reach * sgn, st.mid[1] + st.ny * reach * sgn];
      if (wet(q)) {
        shore++;
        break;
      }
    }
  }
  if (shore * 2 > bestRun.length) return null;
  let points: Px[] = simplifyOpen(
    bestRun.map((st) => st.mid),
    1.2 * Math.max(1, S),
  );
  // Ticks on the right as drawn: with them on the left, the line runs the other way.
  if (side < 0) points = points.reverse();
  let nx = 0;
  let ny = 0;
  for (const st of bestRun) {
    nx += st.nx * side;
    ny += st.ny * side;
  }
  const low = compassOf(nx, ny);
  const highSide = compassOf(-nx, -ny);
  return {
    kind: "cliff",
    points,
    h: 0.14,
    // Cliffs always wait for review in this first version (decision 3).
    conf: Math.min(0.69, 0.33 + 0.01 * ticks),
    why: `${ticks} short ticks in a row along a line, all on its ${low} side: hachures. A cliff, high on its ${highSide} side.`,
  };
}

const compassOf = (x: number, y: number): string =>
  COMPASS[((Math.round(Math.atan2(y, x) / (Math.PI / 4)) % 8) + 8) % 8]!;
