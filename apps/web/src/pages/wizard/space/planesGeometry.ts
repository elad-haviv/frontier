/** Where the lines, dots and names of the planes diagram go, so that a portal never runs through another plane or a name. Pure. */
export type Pt = [number, number];

export interface Curve {
  /** The control point of the quadratic curve, or null for a straight line. */
  ctrl: Pt | null;
}

/** The distance from a point to the segment ab. */
export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * The curve of a portal from a to b. When the straight line passes within `r + 4` of another plane
 * it bends away from it (the control point is the middle pushed `2 × (r + 6)` along the normal, on
 * the side away from that plane). `spread` shifts a portal sideways when two join the same planes.
 */
export function portalCurve(a: Pt, b: Pt, others: readonly Pt[], r: number, spread = 0): Curve {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const n: Pt = [-dy / len, dx / len];
  let push = 0;
  let nearest = Infinity;
  for (const o of others) {
    const d = distToSegment(o, a, b);
    if (d < r + 4 && d < nearest) {
      nearest = d;
      // Away from that plane: the side of the normal opposite to where it lies.
      const side = (o[0] - mx) * n[0] + (o[1] - my) * n[1] >= 0 ? -1 : 1;
      push = side * 2 * (r + 6);
    }
  }
  const off = push + spread * 2;
  if (off === 0) return { ctrl: null };
  return { ctrl: [mx + n[0] * off, my + n[1] * off] };
}

/** A point on the portal's curve (t from 0 to 1). */
export function curvePoint(a: Pt, b: Pt, c: Curve, t: number): Pt {
  if (!c.ctrl) return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const u = 1 - t;
  return [
    u * u * a[0] + 2 * u * t * c.ctrl[0] + t * t * b[0],
    u * u * a[1] + 2 * u * t * c.ctrl[1] + t * t * b[1],
  ];
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const near = (p: Pt, b: Box, d: number): boolean =>
  p[0] > b.x - d && p[0] < b.x + b.w + d && p[1] > b.y - d && p[1] < b.y + b.h + d;

/** The dot of a portal: the middle of its curve, slid to 0.35 or 0.65 when that is within 7 units of a name. */
export function portalDot(a: Pt, b: Pt, c: Curve, labels: readonly Box[]): Pt {
  // First choice: clear of every name by 7 units; failing that, clear by 2 units, further along the line.
  for (const [ts, d] of [
    [[0.5, 0.35, 0.65], 7],
    [[0.5, 0.35, 0.65, 0.25, 0.75, 0.2, 0.8], 2],
  ] as const) {
    for (const t of ts) {
      const p = curvePoint(a, b, c, t);
      if (!labels.some((l) => near(p, l, d))) return p;
    }
  }
  // No clear place: the point of the line that lies furthest from every name and body.
  let best = curvePoint(a, b, c, 0.5);
  let bestD = -Infinity;
  for (let i = 3; i <= 17; i++) {
    const p = curvePoint(a, b, c, i / 20);
    const d = Math.min(...labels.map((l) => boxDist(p, l)), 99);
    if (d > bestD + 1e-9) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** The distance from a point to a box (0 inside). */
const boxDist = (p: Pt, b: Box): number =>
  Math.hypot(
    Math.max(b.x - p[0], 0, p[0] - (b.x + b.w)),
    Math.max(b.y - p[1], 0, p[1] - (b.y + b.h)),
  );

/** The name goes above its plane when more of its lines leave below, else below. */
export function labelAbove(centre: Pt, ends: readonly Pt[]): boolean {
  const below = ends.filter((e) => e[1] > centre[1]).length;
  const above = ends.length - below;
  return below > above;
}

/** The box of a plane's name: `fs` is the font size in diagram units. */
export function labelBox(centre: Pt, r: number, text: string, fs: number, above: boolean): Box {
  const w = text.length * fs * 0.56 + 2;
  const h = fs + 2;
  return {
    x: centre[0] - w / 2,
    y: above ? centre[1] - r - 1.5 - h : centre[1] + r + 1.5,
    w,
    h,
  };
}

/** Points along a portal's curve, for testing whether a name sits on a line. */
export function sampleCurve(a: Pt, b: Pt, c: Curve, n = 16): Pt[] {
  return Array.from({ length: n + 1 }, (_, i) => curvePoint(a, b, c, i / n));
}

/**
 * Which side a plane's name goes: the side with fewer portal lines through its box; when both are
 * equally clear, the side with fewer lines leaving it (`labelAbove`). `lines` are sampled portal curves.
 */
export function chooseAbove(
  centre: Pt,
  r: number,
  text: string,
  fs: number,
  ends: readonly Pt[],
  lines: readonly (readonly Pt[])[],
  /** The lines that end at this plane: a name on one of those is worse than a line passing by. */
  own: readonly (readonly Pt[])[] = [],
): boolean {
  const hits = (above: boolean): number => {
    const b = labelBox(centre, r, text, fs, above);
    let n = 0;
    for (const line of lines) if (line.some((p) => near(p, b, 1.5))) n++;
    for (const line of own) if (line.some((p) => near(p, b, 1.5))) n += 3;
    return n;
  };
  const up = hits(true);
  const down = hits(false);
  if (up !== down) return up < down;
  return labelAbove(centre, ends);
}

/** A plane's body as a box, so a portal's dot stays off it. */
export const bodyBox = (centre: Pt, r: number): Box => ({
  x: centre[0] - r,
  y: centre[1] - r,
  w: 2 * r,
  h: 2 * r,
});
