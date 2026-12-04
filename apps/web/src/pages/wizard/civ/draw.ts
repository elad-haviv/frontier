/**
 * What the Civilisations layer draws over the map: borders, the names of states (or cultures or
 * religions), routes, the outline of a picked territory and the picked event. Plain data in, canvas
 * calls out; the page decides what to draw (see `useCiv.ts`).
 */
import {
  type PixelBuffer,
  type Vec3,
  flatScale,
  globeRadius,
  pickFlat,
  pickGlobe,
} from "../../../wizard/index.ts";
import { type Camera, type MapMode, project, trace } from "../mapDraw.ts";
import { type LabelBox, accentColour } from "../features/mapPins.ts";

export interface CivLabel {
  id: string;
  text: string;
  position: Vec3;
  /** 0 is written first; names that would overlap a better one are left out. */
  rank: number;
  /** The territory's area on the unit sphere: a name wider than the land it is for is left out. */
  area: number;
  /** The owner's number in the map's raster: what `CivDraw.ownerAt` answers on its land. */
  owner?: number;
}

export interface CivRoute {
  id: string;
  kind: "road" | "sea-lane" | "portal";
  cls: "main" | "secondary" | "path";
  points: Vec3[];
}

/** Land where people live but no state rules: per-cell colours (the people's own; black elsewhere). */
export interface CivHatch {
  /** The grid size the colours are on. */
  n: number;
  colours: Uint8ClampedArray;
}

export interface CivDraw {
  /** The rings of every owner of the map shown (borders are drawn along them). */
  borders: Vec3[][];
  labels: CivLabel[];
  routes: CivRoute[];
  /** The picked territory's outline. */
  outline: Vec3[][];
  /** The picked event of the history. */
  event: { id: string; position: Vec3; title: string; importance: 1 | 2 | 3 } | null;
  /** Peopled land without a state, hatched in its people's colour. */
  hatch: CivHatch | null;
  /** Who owns the ground at a point (the map's raster value), so a name nudged aside stays on its land. */
  ownerAt?: ((v: Vec3) => number) | null;
}

export const NO_CIV: CivDraw = {
  borders: [],
  labels: [],
  routes: [],
  outline: [],
  event: null,
  hatch: null,
};

/** One round of Chaikin's corner cutting on a closed ring, kept on the unit sphere. */
function chaikin(ring: Vec3[]): Vec3[] {
  const out: Vec3[] = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    for (const [wa, wb] of [
      [0.75, 0.25],
      [0.25, 0.75],
    ] as const) {
      const x = a[0] * wa + b[0] * wb;
      const y = a[1] * wa + b[1] * wb;
      const z = a[2] * wa + b[2] * wb;
      const l = Math.hypot(x, y, z) || 1;
      out.push([x / l, y / l, z / l]);
    }
  }
  return out;
}

/** A ring with its staircase corners cut (two passes), for borders that follow the land, not the grid. */
export function smoothRing(ring: Vec3[], passes = 2): Vec3[] {
  if (ring.length < 4) return ring;
  let r = ring;
  for (let k = 0; k < passes; k++) r = chaikin(r);
  return r;
}

/**
 * Hatches peopled land that no state holds: a light tint of the people's colour under 45° stripes
 * every 6 picture pixels. `mask` is the people's colours painted on the map's grid (black where
 * there is none); `unit` is the picture's pixels per CSS pixel.
 */
export function hatchPeople(target: PixelBuffer, mask: PixelBuffer, unit: number): void {
  const { width: w, height: h, data } = target;
  const period = Math.max(4, Math.round(6 * unit));
  const thick = Math.max(2, Math.round(2 * unit));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const r = mask.data[o]!;
      const g = mask.data[o + 1]!;
      const b = mask.data[o + 2]!;
      if (r + g + b < 24 || data[o + 3]! === 0) continue;
      const stripe = (x + y) % period < thick;
      const k = stripe ? 0.75 : 0.3;
      data[o] = data[o]! * (1 - k) + r * k;
      data[o + 1] = data[o + 1]! * (1 - k) + g * k;
      data[o + 2] = data[o + 2]! * (1 - k) + b * k;
    }
  }
}

const clashes = (a: LabelBox, b: LabelBox): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Where each name of a territory goes. Best first, a name stays on its spot if nothing is there; if
 * a pin, a name already written or something over the map is, it is nudged (sideways by up to
 * half a width, up or down by up to four lines) to the nearest spot that is clear, and is left out only
 * if there is none. `marks` are the pins' marks, `taken` what is already written or lies over the
 * map. Gives the shift of each name that is written, and its box.
 */
export function placeNames(
  spots: readonly LabelBox[],
  marks: readonly LabelBox[],
  taken: readonly LabelBox[],
  /** Whether a nudged spot is still on the name's own land (the first spot is never asked). */
  onLand?: (box: LabelBox) => boolean,
): Map<string, { dx: number; dy: number; box: LabelBox }> {
  const out = new Map<string, { dx: number; dy: number; box: LabelBox }>();
  const placed: LabelBox[] = [...taken];
  for (const s of [...spots].sort((a, b) => a.rank - b.rank)) {
    // Up to half a width sideways and up to four lines up or down, up first.
    const tries: [number, number][] = [];
    for (const j of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8])
      for (const k of [0, 1, -1, 2, -2]) tries.push([k * 0.25 * s.w, j === 0 ? 0 : -j * 0.5 * s.h]);
    const cost = ([x, y]: [number, number]) => Math.hypot(x / 2, y) + (y > 0 ? 4 : 0);
    tries.sort((a, b) => cost(a) - cost(b));
    for (const [dx, dy] of tries) {
      const box = { ...s, x: s.x + dx, y: s.y + dy };
      if ((dx !== 0 || dy !== 0) && onLand && !onLand(box)) continue;
      if (marks.some((m) => clashes(box, m)) || placed.some((t) => clashes(box, t))) continue;
      placed.push(box);
      out.set(s.id, { dx, dy, box });
      break;
    }
  }
  return out;
}

/**
 * Whether a name's box is still over its own land: the middle of it and at least two thirds of a
 * 3 by 3 spread of points over it are the owner's. `at` says who owns the ground at a pixel.
 */
export function ownerStays(
  box: LabelBox,
  owner: number | undefined,
  at: (x: number, y: number) => number | null,
): boolean {
  if (owner === undefined) return true;
  if (at(box.x + box.w / 2, box.y + box.h / 2) !== owner) return false;
  let mine = 0;
  for (const fx of [0.08, 0.5, 0.92])
    for (const fy of [0.15, 0.5, 0.85])
      if (at(box.x + box.w * fx, box.y + box.h * fy) === owner) mine++;
  return mine >= 6;
}

const closed = (ring: Vec3[]): Vec3[] => (ring.length > 0 ? [...ring, ring[0]!] : ring);

const EVENT_COLOUR = { 1: "#8fb4d8", 2: "#f0b64a", 3: "#e0553c" } as const;

/** Draws the layer's overlay. `unit` is the canvas' pixels per CSS pixel. */
export function drawCiv(
  ctx: CanvasRenderingContext2D,
  mode: MapMode,
  w: number,
  h: number,
  camera: Camera,
  civ: CivDraw,
  unit: number,
  avoid: readonly LabelBox[] = [],
  haloFor: "dark" | "light" = "dark",
  /** The pins' marks: a name is moved off them, never written over one. */
  marks: readonly LabelBox[] = [],
): LabelBox[] {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Routes under the borders: a light casing so each reads on grey and on colour.
  const casing = haloFor === "dark" ? "rgba(255,250,240,0.6)" : "rgba(20,16,12,0.5)";
  for (const r of civ.routes) {
    const base = r.cls === "main" ? 2.4 : r.cls === "secondary" ? 1.6 : 1.1;
    if (r.kind === "sea-lane") {
      ctx.setLineDash([6 * unit, 5 * unit]);
      ctx.lineWidth = (base + 1.6) * unit;
      ctx.strokeStyle = casing;
      trace(ctx, r.points, mode, w, h, camera);
      ctx.lineWidth = base * unit;
      ctx.strokeStyle = "#2f7fc0";
      trace(ctx, r.points, mode, w, h, camera);
    } else if (r.kind === "portal") {
      ctx.setLineDash([2 * unit, 4 * unit]);
      ctx.lineWidth = (base + 2) * unit;
      ctx.strokeStyle = casing;
      trace(ctx, r.points, mode, w, h, camera);
      ctx.lineWidth = (base + 0.4) * unit;
      ctx.strokeStyle = "#8a3fc4";
      trace(ctx, r.points, mode, w, h, camera);
    } else {
      ctx.setLineDash(r.cls === "path" ? [3 * unit, 3 * unit] : []);
      ctx.lineWidth = (base + 1.6) * unit;
      ctx.strokeStyle = casing;
      trace(ctx, r.points, mode, w, h, camera);
      ctx.lineWidth = base * unit;
      ctx.strokeStyle = r.cls === "main" ? "#4a2c12" : "#7a5230";
      trace(ctx, r.points, mode, w, h, camera);
    }
  }
  ctx.setLineDash([]);

  // Borders: every owner's ring, so a shared border is drawn twice and lies exactly on itself.
  if (civ.borders.length > 0) {
    ctx.lineWidth = 1.3 * unit;
    ctx.strokeStyle = "rgba(24,18,12,0.72)";
    for (const ring of civ.borders) trace(ctx, closed(ring), mode, w, h, camera);
  }
  if (civ.outline.length > 0) {
    for (const [width, style] of [
      [4.5, "#ffffff"],
      [2.4, accentColour()],
    ] as const) {
      ctx.lineWidth = width * unit;
      ctx.strokeStyle = style;
      for (const ring of civ.outline) trace(ctx, closed(ring), mode, w, h, camera);
    }
  }

  // The picked event's title: a dark pill above its marker. It is written first and wins, so the
  // names of states and places step aside for it.
  const boxes: LabelBox[] = [];
  const pill: {
    x: number;
    y: number;
    w: number;
    h: number;
    text: string;
    q: { x: number; y: number };
  } | null = (() => {
    if (!civ.event) return null;
    const q = project(mode, civ.event.position, w, h, camera);
    if (!q || q.x < 0 || q.y < 0 || q.x > w || q.y > h) return null;
    ctx.font = `600 ${Math.round(12 * unit)}px system-ui, sans-serif`;
    const text = civ.event.title.length > 46 ? `${civ.event.title.slice(0, 45)}…` : civ.event.title;
    const width = ctx.measureText(text).width + 16 * unit;
    const height = 12 * unit + 8 * unit;
    return {
      x: Math.max(2 * unit, Math.min(w - width - 2 * unit, q.x - width / 2)),
      y: q.y - 22 * unit - height / 2,
      w: width,
      h: height,
      text,
      q,
    };
  })();

  // Names of territories: spaced capitals, best first, none over another.
  ctx.font = `600 ${Math.round(12 * unit)}px system-ui, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const spacing = 0.08 * 12 * unit;
  const withSpacing = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ("letterSpacing" in withSpacing) withSpacing.letterSpacing = `${spacing}px`;
  const spots = new Map<string, { x: number; y: number; text: string }>();
  // How many pixels a radian of the sphere is, to tell whether a name fits the land it names.
  const pixelsPerRadian =
    mode === "globe" ? globeRadius(w, h, camera.globe) : flatScale(w, h, camera.flat);
  for (const l of civ.labels) {
    const q = project(mode, l.position, w, h, camera);
    if (!q || q.x < 0 || q.y < 0 || q.x > w || q.y > h) continue;
    const text = l.text.toUpperCase();
    const width = ctx.measureText(text).width + 6 * unit;
    // Seen from afar a state is smaller than its name: the name waits for a zoom.
    if (width > 1.7 * Math.sqrt(l.area) * pixelsPerRadian) continue;
    const height = 14 * unit;
    spots.set(l.id, { x: q.x, y: q.y, text });
    boxes.push({
      id: l.id,
      x: q.x - width / 2,
      y: q.y - height / 2,
      w: width,
      h: height,
      rank: l.rank,
    });
  }
  const pillBox: LabelBox[] = pill
    ? [{ id: "event-title", x: pill.x, y: pill.y, w: pill.w, h: pill.h, rank: -1, must: true }]
    : [];
  // The names are moved off the pins' marks, and off the event's title, which wins.
  const owners = new Map(civ.labels.map((l) => [l.id, l.owner]));
  const ownerAt = civ.ownerAt;
  const onLand = ownerAt
    ? (box: LabelBox) =>
        ownerStays(box, owners.get(box.id), (x, y) => {
          const v =
            mode === "globe"
              ? pickGlobe(x, y, w, h, camera.globe)
              : pickFlat(x, y, w, h, camera.flat);
          return v ? ownerAt(v) : null;
        })
    : undefined;
  const placed = placeNames(boxes, marks, [...avoid, ...pillBox], onLand);
  for (const [id, at] of placed) {
    const t = spots.get(id);
    if (!t) continue;
    ctx.lineWidth = 3 * unit;
    ctx.strokeStyle = "rgb(14 12 10 / 0.6)";
    ctx.strokeText(t.text, t.x + at.dx, t.y + at.dy);
    ctx.fillStyle = "rgb(251 246 234 / 0.85)";
    ctx.fillText(t.text, t.x + at.dx, t.y + at.dy);
  }
  if ("letterSpacing" in withSpacing) withSpacing.letterSpacing = "0px";

  // The picked event: its marker, a leader line and the title in its pill.
  if (civ.event && pill) {
    const { q } = pill;
    ctx.beginPath();
    ctx.arc(q.x, q.y, 9 * unit, 0, Math.PI * 2);
    ctx.lineWidth = 4 * unit;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.lineWidth = 2 * unit;
    ctx.strokeStyle = EVENT_COLOUR[civ.event.importance];
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(q.x, q.y, 3.4 * unit, 0, Math.PI * 2);
    ctx.fillStyle = EVENT_COLOUR[civ.event.importance];
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(q.x, q.y - 9 * unit);
    ctx.lineTo(q.x, pill.y + pill.h);
    ctx.lineWidth = unit;
    ctx.strokeStyle = "rgb(251 246 234 / 0.8)";
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(pill.x, pill.y, pill.w, pill.h, 4 * unit);
    ctx.fillStyle = "rgb(17 21 28 / 0.92)";
    ctx.fill();
    ctx.lineWidth = unit;
    ctx.strokeStyle = EVENT_COLOUR[civ.event.importance];
    ctx.stroke();
    ctx.font = `600 ${Math.round(12 * unit)}px system-ui, sans-serif`;
    ctx.fillStyle = "#fbf6ea";
    ctx.fillText(pill.text, pill.x + pill.w / 2, pill.y + pill.h / 2);
  }
  ctx.restore();
  return [...pillBox, ...[...placed.values()].map((p) => p.box)];
}
