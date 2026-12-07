/** The pure parts of the embeds (stage 44): what a chronicle strip draws, and how big a tree is. */
import type { ChronicleFile } from "@frontier/schema";
import { allSpanPoints } from "@frontier/time";

export interface StripBar {
  id: string;
  name: string;
  /** Fractions of the strip's width, 0 to 1. */
  from: number;
  to: number;
  /** The row inside the lane, counted from 0. */
  row: number;
  /** An event with no length, drawn as a dot. */
  point: boolean;
}

export interface Strip {
  lanes: { id: string; name: string; color: string; rows: number; bars: StripBar[] }[];
  /** The years the strip runs from and to; null when no span has a date. */
  years: [number, number] | null;
  /** Spans without dates, which the strip does not draw. */
  undated: number;
}

/** A chronicle as lanes of bars on one ruler, for the strip an entry shows. */
export function stripOf(chronicle: ChronicleFile): Strip {
  const points = allSpanPoints(chronicle.spans);
  const finite: number[] = [];
  const range = new Map<string, [number, number]>();
  for (const s of chronicle.spans) {
    const p = points.get(s.id);
    if (!p?.start && !p?.end) continue;
    const a = p.start?.lo ?? p.end?.lo ?? NaN;
    const b = p.end?.hi ?? p.start?.hi ?? NaN;
    if (!Number.isFinite(a) && !Number.isFinite(b)) continue;
    range.set(s.id, [a, b]);
    for (const n of [a, b]) if (Number.isFinite(n)) finite.push(n);
  }
  if (finite.length === 0) {
    return {
      lanes: chronicle.lanes.map((l) => ({
        id: l.id,
        name: l.name,
        color: l.color,
        rows: 1,
        bars: [],
      })),
      years: null,
      undated: chronicle.spans.length,
    };
  }
  const lo = Math.min(...finite);
  const hi = Math.max(...finite);
  const pad = Math.max((hi - lo) * 0.03, 1);
  const y0 = lo - pad;
  const y1 = hi + pad;
  const at = (n: number, open: number) => (Number.isFinite(n) ? (n - y0) / (y1 - y0) : open);
  const lanes = chronicle.lanes.map((l) => {
    const bars: StripBar[] = [];
    const ends: number[] = [];
    const spans = chronicle.spans
      .filter((s) => s.lane === l.id && range.has(s.id))
      .sort((a, b) => range.get(a.id)![0] - range.get(b.id)![0]);
    for (const s of spans) {
      const [a, b] = range.get(s.id)!;
      const from = Math.max(0, at(a, 0));
      const to = Math.min(1, at(b, 1));
      let row = ends.findIndex((e) => e <= from);
      if (row === -1) row = ends.length;
      ends[row] = Math.max(to, from + 0.02);
      bars.push({ id: s.id, name: s.name || "(unnamed)", from, to, row, point: a === b });
    }
    return { id: l.id, name: l.name, color: l.color, rows: Math.max(1, ends.length), bars };
  });
  return {
    lanes,
    years: [y0, y1],
    undated: chronicle.spans.length - range.size,
  };
}

/** The most people a tree embed draws before it offers the whole tree. */
export const MOST_PEOPLE = 12;

/** The most generations to show so that no more than MOST_PEOPLE are drawn (at least one). */
export function gensFor(count: (gens: number) => number, deepest = 8): number {
  let best = 1;
  for (let g = 1; g <= deepest; g++) {
    if (count(g) > MOST_PEOPLE) break;
    best = g;
  }
  return best;
}
