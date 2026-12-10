/**
 * Shapes from an SVG file (stage 52, docs/designs/stage-50-53-map-editor.md): the file's closed
 * shapes as rings and its open lines as lines, in the file's own box from 0 to 1 across and down,
 * with the names it gives them. Curves and arcs are flattened to points and then thinned; every
 * transform is applied. Pictures, text, `<use>` and what lies in `<defs>` are left out and counted.
 * A ring inside another ring of the same shape is that zone's hole (stage 55), and is counted.
 */

export type Pt = [number, number];

export interface SvgShape {
  /** The name the file gives it (an Inkscape label, a title, or an id that reads as words). */
  name: string | null;
  /** A closed ring (a zone) or an open line (a path). */
  closed: boolean;
  /** From 0 to 1 across and down the file's box. */
  points: Pt[];
  /** A zone's holes (stage 55), in the same units. */
  holes?: Pt[][];
}

export interface SvgRead {
  shapes: SvgShape[];
  /** The file's box, across over down: the shapes are placed keeping it. */
  aspect: number;
  /** Things that are not shapes (pictures, text, uses), left out. */
  skipped: number;
  /** Rings inside rings, kept as the holes of their zones (stage 55). */
  holes: number;
}

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m: Matrix, [x, y]: Pt): Pt => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

const numbers = (s: string): number[] =>
  (s.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []).map(Number);

/** An SVG `transform` attribute as one matrix. */
export function parseTransform(text: string | null): Matrix {
  let m = IDENTITY;
  if (!text) return m;
  for (const [, name, args] of text.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const a = numbers(args!);
    const rad = ((a[0] ?? 0) * Math.PI) / 180;
    let n: Matrix = IDENTITY;
    switch (name) {
      case "matrix":
        if (a.length === 6) n = a as Matrix;
        break;
      case "translate":
        n = [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0];
        break;
      case "scale":
        n = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0];
        break;
      case "rotate": {
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        const [cx = 0, cy = 0] = a.slice(1);
        n = times(times([1, 0, 0, 1, cx, cy], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -cx, -cy]);
        break;
      }
      case "skewX":
        n = [1, 0, Math.tan(rad), 1, 0, 0];
        break;
      case "skewY":
        n = [1, Math.tan(rad), 0, 1, 0, 0];
        break;
    }
    m = times(m, n);
  }
  return m;
}

const CURVE_STEPS = 12;

/** The points of an elliptical arc, as SVG gives it, without its first point. */
function arcPoints(
  from: Pt,
  rxIn: number,
  ryIn: number,
  angle: number,
  large: boolean,
  sweep: boolean,
  to: Pt,
): Pt[] {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0 || (from[0] === to[0] && from[1] === to[1])) return [to];
  const phi = (angle * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (from[0] - to[0]) / 2;
  const dy = (from[1] - to[1]) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const grow = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (grow > 1) {
    rx *= Math.sqrt(grow);
    ry *= Math.sqrt(grow);
  }
  const sign = large === sweep ? -1 : 1;
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const k = sign * Math.sqrt(Math.max(0, num / den));
  const cx1 = (k * rx * y1) / ry;
  const cy1 = (-k * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (from[0] + to[0]) / 2;
  const cy = sin * cx1 + cos * cy1 + (from[1] + to[1]) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const steps = Math.max(4, Math.ceil((Math.abs(dt) / (Math.PI / 2)) * 8));
  const out: Pt[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = t1 + (dt * i) / steps;
    const ex = rx * Math.cos(t);
    const ey = ry * Math.sin(t);
    out.push([cos * ex - sin * ey + cx, sin * ex + cos * ey + cy]);
  }
  out[out.length - 1] = to;
  return out;
}

/** A path's `d` as its pieces: each a run of points, closed or not. */
export function parsePathData(d: string): { points: Pt[]; closed: boolean }[] {
  const pieces: { points: Pt[]; closed: boolean }[] = [];
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  let i = 0;
  let cmd = "";
  let at: Pt = [0, 0];
  let start: Pt = [0, 0];
  let lastCtrl: Pt | null = null;
  let lastKind = "";
  let piece: { points: Pt[]; closed: boolean } | null = null;
  const num = () => Number(tokens[i++]);
  const hasNum = () => i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]!);
  const add = (p: Pt) => {
    if (!piece) {
      piece = { points: [at], closed: false };
      pieces.push(piece);
    }
    piece.points.push(p);
    at = p;
  };
  const cubic = (c1: Pt, c2: Pt, to: Pt) => {
    const p0 = at;
    for (let s = 1; s <= CURVE_STEPS; s++) {
      const t = s / CURVE_STEPS;
      const u = 1 - t;
      add([
        u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * to[0],
        u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * to[1],
      ]);
    }
  };
  const quad = (c: Pt, to: Pt) => {
    const p0 = at;
    for (let s = 1; s <= CURVE_STEPS; s++) {
      const t = s / CURVE_STEPS;
      const u = 1 - t;
      add([
        u * u * p0[0] + 2 * u * t * c[0] + t * t * to[0],
        u * u * p0[1] + 2 * u * t * c[1] + t * t * to[1],
      ]);
    }
  };
  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i]!)) cmd = tokens[i++]!;
    else if (!cmd) {
      i++;
      continue;
    }
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const pt = (): Pt => {
      const x = num();
      const y = num();
      return rel ? [at[0] + x, at[1] + y] : [x, y];
    };
    if (C === "Z") {
      if (piece) {
        (piece as { closed: boolean }).closed = true;
        piece = null;
      }
      at = start;
      lastKind = "Z";
      continue;
    }
    if (!hasNum()) {
      i++;
      continue;
    }
    switch (C) {
      case "M": {
        at = pt();
        start = at;
        piece = null;
        // Numbers after a moveto are lines to.
        cmd = rel ? "l" : "L";
        break;
      }
      case "L":
        add(pt());
        break;
      case "H": {
        const x = num();
        add([rel ? at[0] + x : x, at[1]]);
        break;
      }
      case "V": {
        const y = num();
        add([at[0], rel ? at[1] + y : y]);
        break;
      }
      case "C": {
        const c1 = pt();
        const c2 = pt();
        const to = pt();
        cubic(c1, c2, to);
        lastCtrl = c2;
        break;
      }
      case "S": {
        const c1: Pt =
          lastCtrl && (lastKind === "C" || lastKind === "S")
            ? [2 * at[0] - lastCtrl[0], 2 * at[1] - lastCtrl[1]]
            : at;
        const c2 = pt();
        const to = pt();
        cubic(c1, c2, to);
        lastCtrl = c2;
        break;
      }
      case "Q": {
        const c = pt();
        const to = pt();
        quad(c, to);
        lastCtrl = c;
        break;
      }
      case "T": {
        const c: Pt =
          lastCtrl && (lastKind === "Q" || lastKind === "T")
            ? [2 * at[0] - lastCtrl[0], 2 * at[1] - lastCtrl[1]]
            : at;
        const to = pt();
        quad(c, to);
        lastCtrl = c;
        break;
      }
      case "A": {
        const rx = num();
        const ry = num();
        const angle = num();
        const large = num() !== 0;
        const sweep = num() !== 0;
        const to = pt();
        for (const p of arcPoints(at, rx, ry, angle, large, sweep, to)) add(p);
        break;
      }
      default:
        i++;
    }
    lastKind = C;
  }
  return pieces.filter((p) => p.points.length >= 2);
}

/** An ellipse's ring. */
function ellipse(cx: number, cy: number, rx: number, ry: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < 48; i++) {
    const t = (i / 48) * 2 * Math.PI;
    out.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
  }
  return out;
}

/** Douglas–Peucker: the line with fewer points, none further than `tolerance` from it. */
export function thin(points: Pt[], tolerance: number): Pt[] {
  if (points.length <= 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = points[a]!;
    const [bx, by] = points[b]!;
    const len = Math.hypot(bx - ax, by - ay);
    let far = -1;
    let most = tolerance;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i]!;
      const dist =
        len === 0
          ? Math.hypot(px - ax, py - ay)
          : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len;
      if (dist > most) {
        most = dist;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function inside([x, y]: Pt, ring: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

const MACHINE =
  /^(path|rect|circle|ellipse|polygon|polyline|line|g|layer|svg|shape|group|use)\s*\d*$/i;

/** A name from an id, when it reads as words: "Kingdom_of_Vey" is, "path1234" is not. */
export function nameFromId(id: string | null): string | null {
  if (!id) return null;
  const words = id.replace(/[_-]+/g, " ").trim();
  if (!/[a-z]{2}/i.test(words) || MACHINE.test(words) || /\d{3}/.test(words)) return null;
  return words;
}

function nameOf(el: Element): string | null {
  const label = el.getAttribute("inkscape:label") ?? el.getAttributeNS?.(INKSCAPE, "label");
  if (label?.trim()) return label.trim();
  const title = [...el.children].find((c) => c.localName === "title")?.textContent?.trim();
  if (title) return title;
  return nameFromId(el.getAttribute("id"));
}
const INKSCAPE = "http://www.inkscape.org/namespaces/inkscape";

const LEFT_OUT = new Set([
  "defs",
  "clipPath",
  "mask",
  "symbol",
  "marker",
  "pattern",
  "metadata",
  "style",
  "script",
]);
const NOT_SHAPES = new Set(["image", "text", "use", "foreignObject"]);

/** Reads an SVG file's text. Throws when it is not an SVG file. */
export function readSvgShapes(text: string): SvgRead {
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const root = doc.documentElement;
  if (!root || root.localName !== "svg" || doc.getElementsByTagName("parsererror").length) {
    throw new Error("This is not an SVG file.");
  }
  const raw: { name: string | null; closed: boolean; points: Pt[]; holes?: Pt[][] }[] = [];
  let skipped = 0;
  let holes = 0;
  const num = (el: Element, a: string) => Number.parseFloat(el.getAttribute(a) ?? "0") || 0;
  const walk = (el: Element, m: Matrix, groupName: string | null) => {
    const tag = el.localName;
    if (LEFT_OUT.has(tag)) return;
    if (
      el.getAttribute("display") === "none" ||
      /display\s*:\s*none/.test(el.getAttribute("style") ?? "")
    ) {
      return;
    }
    if (NOT_SHAPES.has(tag)) {
      skipped++;
      return;
    }
    const here = times(m, parseTransform(el.getAttribute("transform")));
    const name = nameOf(el);
    let pieces: { points: Pt[]; closed: boolean }[] = [];
    switch (tag) {
      case "svg":
      case "g":
      case "a":
      case "switch":
        for (const child of el.children)
          walk(child, here, tag === "g" ? (name ?? groupName) : groupName);
        return;
      case "path":
        pieces = parsePathData(el.getAttribute("d") ?? "");
        break;
      case "rect": {
        const x = num(el, "x");
        const y = num(el, "y");
        const w = num(el, "width");
        const h = num(el, "height");
        if (w > 0 && h > 0) {
          pieces = [
            {
              points: [
                [x, y],
                [x + w, y],
                [x + w, y + h],
                [x, y + h],
              ],
              closed: true,
            },
          ];
        }
        break;
      }
      case "circle": {
        const r = num(el, "r");
        if (r > 0) pieces = [{ points: ellipse(num(el, "cx"), num(el, "cy"), r, r), closed: true }];
        break;
      }
      case "ellipse": {
        const rx = num(el, "rx");
        const ry = num(el, "ry");
        if (rx > 0 && ry > 0) {
          pieces = [{ points: ellipse(num(el, "cx"), num(el, "cy"), rx, ry), closed: true }];
        }
        break;
      }
      case "polygon":
      case "polyline": {
        const n = numbers(el.getAttribute("points") ?? "");
        const points: Pt[] = [];
        for (let i = 0; i + 1 < n.length; i += 2) points.push([n[i]!, n[i + 1]!]);
        pieces = [{ points, closed: tag === "polygon" }];
        break;
      }
      case "line":
        pieces = [
          {
            points: [
              [num(el, "x1"), num(el, "y1")],
              [num(el, "x2"), num(el, "y2")],
            ],
            closed: false,
          },
        ];
        break;
      default:
        return;
    }
    const rings: { points: Pt[]; at: number }[] = [];
    for (const piece of pieces) {
      let points = piece.points.map((p) => apply(here, p));
      const [fx, fy] = points[0]!;
      const [lx, ly] = points[points.length - 1]!;
      const ends = Math.hypot(fx - lx, fy - ly);
      const size = Math.max(...points.map((p) => Math.abs(p[0] - fx) + Math.abs(p[1] - fy)), 1e-9);
      const closed = piece.closed || (points.length > 3 && ends < size * 1e-3);
      if (closed && ends < size * 1e-3) points = points.slice(0, -1);
      if (closed) {
        if (points.length < 3) continue;
        // A ring inside an earlier ring of the same shape is that ring's hole.
        const around = rings.find((r) => inside(points[0]!, r.points));
        if (around) {
          holes++;
          const owner = raw[around.at]!;
          owner.holes = [...(owner.holes ?? []), points];
          continue;
        }
        rings.push({ points, at: raw.length });
      }
      raw.push({ name: name ?? groupName, closed, points });
    }
  };
  walk(root, IDENTITY, null);

  // The file's box: its viewBox, or else its width and height, or else what the shapes cover.
  const box = numbers(root.getAttribute("viewBox") ?? "");
  let [x0, y0, w, h] = box.length === 4 ? box : [0, 0, num(root, "width"), num(root, "height")];
  if (!(w! > 0 && h! > 0)) {
    const all = raw.flatMap((s) => s.points);
    if (all.length === 0) return { shapes: [], aspect: 1, skipped, holes };
    const xs = all.map((p) => p[0]);
    const ys = all.map((p) => p[1]);
    x0 = Math.min(...xs);
    y0 = Math.min(...ys);
    w = Math.max(...xs) - x0 || 1;
    h = Math.max(...ys) - y0 || 1;
  }
  const scale = Math.max(w!, h!);
  const tolerance = 0.0008;
  const shapes: SvgShape[] = [];
  for (const s of raw) {
    const points = thin(
      s.points.map(([x, y]): Pt => [(x - x0!) / w!, (y - y0!) / h!]),
      (tolerance * scale) / Math.min(w!, h!),
    );
    const holes = (s.holes ?? [])
      .map((ring) =>
        thin(
          ring.map(([x, y]): Pt => [(x - x0!) / w!, (y - y0!) / h!]),
          (tolerance * scale) / Math.min(w!, h!),
        ),
      )
      .filter((ring) => ring.length >= 3);
    if (points.length >= (s.closed ? 3 : 2)) {
      shapes.push({ ...s, points, ...(holes.length > 0 ? { holes } : {}) });
    }
  }
  // The same name on several shapes is numbered: "Isles", "Isles 2", …
  const seen = new Map<string, number>();
  for (const s of shapes) {
    if (!s.name) continue;
    const n = (seen.get(s.name) ?? 0) + 1;
    seen.set(s.name, n);
    if (n > 1) s.name = `${s.name} ${n}`;
  }
  return { shapes, aspect: w! / h!, skipped, holes };
}
