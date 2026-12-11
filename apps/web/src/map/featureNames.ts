/**
 * The names of paths and zones written on the map (stage 42). A path's name runs along its line,
 * just above it, at the gentlest stretch near the middle of the part on screen, sliding along the
 * line to find room; a long river is named again about every screen width, at places measured
 * from its middle. A zone's name goes at its visual centre, as a group's does (stage 19), while
 * the zone is wide enough on screen to hold it. Names give way to what is already written, in the
 * order of `writeNames`. All of it works on the screen, in pixels, so the same rules hold at any
 * zoom. See docs/designs/stage-42-map-path-and-zone-names.md.
 */
import {
  type Lettering,
  type MapStyle,
  STARTER_BIOME_STYLES,
  STARTER_STYLES,
} from "@frontier/schema";
import { simplify } from "@frontier/geo";
import { darker, nameFits, polylabel, ringArea } from "./groupLabel.ts";

type Point = [number, number];
/** A box on the screen: left, top, right, bottom. */
export type Box = [number, number, number, number];

/**
 * How a style's features are named: its own lettering, else that of the usual style of its id
 * (a River added before the field existed is still italic), else italic for a biome zone, upright
 * for a style the author made, and for a feature with no style upright on a path and spaced
 * capitals in a zone.
 */
export function letteringOf(
  kind: "path" | "zone",
  style: MapStyle | null,
  biome = false,
): Lettering {
  if (style?.lettering) return style.lettering;
  const usual = style
    ? [...STARTER_STYLES, ...STARTER_BIOME_STYLES].find((s) => s.id === style.id)?.lettering
    : undefined;
  if (usual) return usual;
  if (biome) return "italic";
  if (style) return "upright";
  return kind === "path" ? "upright" : "caps";
}

/** The look of a name: its size in pixels, the room between its letters in ems, and its letters. */
export interface NameLook {
  size: number;
  spacing: number;
  italic: boolean;
  caps: boolean;
}

/** The sizes of stage 42's table: water in italics, roads upright, realms in spaced capitals. */
export function nameLook(kind: "path" | "zone", lettering: Lettering): NameLook {
  if (lettering === "caps")
    return { size: kind === "zone" ? 15 : 13, spacing: 0.18, italic: false, caps: true };
  if (lettering === "italic") {
    return kind === "zone"
      ? { size: 14, spacing: 0.02, italic: true, caps: false }
      : { size: 13, spacing: 0.04, italic: true, caps: false };
  }
  return { size: 12, spacing: 0.03, italic: false, caps: false };
}

/** The font a name is written in: the map's label font, Georgia 600, at `scale` times its size. */
export const nameFont = (look: NameLook, scale = 1) =>
  `${look.italic ? "italic " : ""}600 ${look.size * scale}px Georgia, "Times New Roman", serif`;

/** The colour a name is written in: a darker shade of its line's, deeper for a biome's light fill. */
export const nameColour = (colour: string, biome: boolean) => darker(colour, biome ? 0.5 : 0.35);

/** One letter as written: the middle of its foot on the screen, and its turn in radians. */
export interface Letter {
  ch: string;
  x: number;
  y: number;
  angle: number;
}

/** A name written on the screen, kept so the saved picture can write it again, larger. */
export interface PlacedName {
  id: string;
  letters: Letter[];
  look: NameLook;
  colour: string;
  opacity: number;
}

/**
 * What a path's or zone's name does now, for its side bar: written; hidden at this zoom (too
 * small, or no gentle stretch long enough); hidden by other names; off screen; all names off in
 * Layers; turned off on the feature; no name to write; or written by its group instead.
 */
export type NameState = "shown" | "small" | "crowded" | "away" | "off" | "mine" | "none" | "group";

/** The words of a name as measured: each letter and its width, and the room between them. */
export interface Measured {
  letters: string[];
  widths: number[];
  gap: number;
  size: number;
}

const total = (m: Measured) =>
  m.widths.reduce((a, b) => a + b, 0) + m.gap * Math.max(0, m.letters.length - 1);

const overlaps = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** Whether any of the boxes overlaps any box already taken. */
export const blocked = (boxes: readonly Box[], taken: readonly Box[]) =>
  boxes.some((b) => taken.some((t) => overlaps(b, t)));

/** A line is kept this far inside the edge of the screen. */
const MARGIN = 4;
/** The line is looked at every few pixels. */
const STEP = 4;
/** How far a name slides along its line at each try. */
const SLIDE = 12;
/** The line may turn by this much under a name, and be this steep. */
export const MOST_TURN = (55 * Math.PI) / 180;
export const MOST_SLOPE = (60 * Math.PI) / 180;
/** A path needs its name's length and this much more. */
export const ROOM = 16;

/** A stretch of a line on the screen, looked at every STEP pixels; `s` is along the whole line. */
interface Run {
  xs: number[];
  ys: number[];
  s: number[];
}

/**
 * The parts of a line that are on the screen, each looked at every STEP pixels, with how far
 * along the whole line each point is; and the length of the whole line.
 */
export function onScreenRuns(
  line: readonly Point[],
  width: number,
  height: number,
): { runs: Run[]; length: number } {
  const [x0, y0, x1, y1] = [MARGIN, MARGIN, width - MARGIN, height - MARGIN];
  const runs: Run[] = [];
  let run: Run | null = null;
  let along = 0;
  const push = (x: number, y: number, s: number) => {
    if (!run) {
      run = { xs: [], ys: [], s: [] };
      runs.push(run);
    }
    const n = run.s.length;
    if (n > 0) {
      // Points in between, so the run is looked at every STEP pixels.
      const [px, py, ps] = [run.xs[n - 1]!, run.ys[n - 1]!, run.s[n - 1]!];
      const steps = Math.floor((s - ps) / STEP);
      for (let k = 1; k <= steps; k++) {
        const t = (k * STEP) / (s - ps);
        if (t >= 1) break;
        run.xs.push(px + (x - px) * t);
        run.ys.push(py + (y - py) * t);
        run.s.push(ps + k * STEP);
      }
      if (s - run.s[run.s.length - 1]! < 1e-6) return;
    }
    run.xs.push(x);
    run.ys.push(y);
    run.s.push(s);
  };
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1]!;
    const [bx, by] = line[i]!;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    // The part of the segment inside the screen (Liang and Barsky's clipping).
    let t0 = 0;
    let t1 = 1;
    const sides: [number, number][] = [
      [-dx, ax - x0],
      [dx, x1 - ax],
      [-dy, ay - y0],
      [dy, y1 - ay],
    ];
    let inside = len > 0;
    for (const [p, q] of sides) {
      if (!inside) break;
      if (p === 0) {
        if (q < 0) inside = false;
      } else {
        const r = q / p;
        if (p < 0) t0 = Math.max(t0, r);
        else t1 = Math.min(t1, r);
        if (t0 > t1) inside = false;
      }
    }
    if (inside) {
      if (t0 > 0) run = null;
      if (!run) push(ax + dx * t0, ay + dy * t0, along + len * t0);
      push(ax + dx * t1, ay + dy * t1, along + len * t1);
      if (t1 < 1) run = null;
    } else {
      run = null;
    }
    along += len;
  }
  return { runs: runs.filter((r) => r.s.length >= 2), length: along };
}

/** A point along a line and the way it goes there, `u` pixels from its start. */
function pointAt(xs: number[], ys: number[], cum: number[], u: number): Point {
  let i = 1;
  while (i < cum.length - 1 && cum[i]! < u) i++;
  const span = cum[i]! - cum[i - 1]! || 1;
  const t = Math.max(0, Math.min(1, (u - cum[i - 1]!) / span));
  return [xs[i - 1]! + (xs[i]! - xs[i - 1]!) * t, ys[i - 1]! + (ys[i]! - ys[i - 1]!) * t];
}

/**
 * The letters of a name laid along a stretch of a run, from `a` to `b` along the line, read left
 * to right and lifted `lift` pixels above it; null when the stretch is not gentle (it turns or
 * climbs too much) or too short.
 */
function lay(run: Run, a: number, b: number, text: Measured, lift: number): Letter[] | null {
  const from = Math.max(0, Math.ceil((a - run.s[0]!) / STEP - 1e-9));
  let xs: number[] = [];
  let ys: number[] = [];
  for (let i = from; i < run.s.length && run.s[i]! <= b + 1e-9; i++) {
    xs.push(run.xs[i]!);
    ys.push(run.ys[i]!);
  }
  if (xs.length < 3) return null;
  // Read left to right: a line drawn east to west is written from its far end.
  if (xs[xs.length - 1]! < xs[0]!) {
    xs = xs.reverse();
    ys = ys.reverse();
  }
  const n = xs.length;
  const slope = Math.atan2(ys[n - 1]! - ys[0]!, xs[n - 1]! - xs[0]!);
  if (Math.abs(slope) > MOST_SLOPE) return null;
  let turn = 0;
  let least = 0;
  let most = 0;
  let before = Math.atan2(ys[1]! - ys[0]!, xs[1]! - xs[0]!);
  for (let i = 2; i < n; i++) {
    const way = Math.atan2(ys[i]! - ys[i - 1]!, xs[i]! - xs[i - 1]!);
    let d = way - before;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    turn += d;
    least = Math.min(least, turn);
    most = Math.max(most, turn);
    before = way;
  }
  if (most - least > MOST_TURN) return null;
  // The baseline: the stretch moved above itself, along the way it is read.
  const bx: number[] = [];
  const by: number[] = [];
  for (let i = 0; i < n; i++) {
    const [px, py] = [xs[Math.max(0, i - 1)]!, ys[Math.max(0, i - 1)]!];
    const [qx, qy] = [xs[Math.min(n - 1, i + 1)]!, ys[Math.min(n - 1, i + 1)]!];
    const len = Math.hypot(qx - px, qy - py) || 1;
    bx.push(xs[i]! + ((qy - py) / len) * lift);
    by.push(ys[i]! - ((qx - px) / len) * lift);
  }
  const cum = [0];
  for (let i = 1; i < n; i++)
    cum.push(cum[i - 1]! + Math.hypot(bx[i]! - bx[i - 1]!, by[i]! - by[i - 1]!));
  const width = total(text);
  let at = (cum[n - 1]! - width) / 2;
  if (at < 0) return null;
  return text.letters.map((ch, i) => {
    const w = text.widths[i]!;
    const [sx, sy] = pointAt(bx, by, cum, at);
    const [ex, ey] = pointAt(bx, by, cum, at + w);
    at += w + text.gap;
    return { ch, x: (sx + ex) / 2, y: (sy + ey) / 2, angle: Math.atan2(ey - sy, ex - sx) };
  });
}

/** The boxes around a name's letters, for what may not overlap it. */
export function letterBoxes(letters: readonly Letter[], text: Measured): Box[] {
  return letters.map((l, i) => {
    const a = Math.max(text.widths[i]! / 2, text.size * 0.3) + 1;
    const b = text.size * 0.45;
    // The middle of the letter is above its foot.
    const [cx, cy] = [
      l.x + Math.sin(l.angle) * text.size * 0.35,
      l.y - Math.cos(l.angle) * text.size * 0.35,
    ];
    const [c, s] = [Math.abs(Math.cos(l.angle)), Math.abs(Math.sin(l.angle))];
    const hx = c * a + s * b;
    const hy = s * a + c * b;
    return [cx - hx, cy - hy, cx + hx, cy + hy];
  });
}

export type Placement =
  { state: "shown"; names: Letter[][] } | { state: "small" | "crowded" | "away" };

/**
 * Where a path's name is written along its lines on the screen: at the places measured from the
 * middle of the whole line, every `every` pixels (a screen width), that are on screen, or else at
 * the middle of the longest part on screen; each slid along the line, either way, to the nearest
 * gentle stretch that is clear of the boxes taken. The boxes of what is written are added to
 * `taken`. With `force` (the selected path) a name that finds no clear stretch is written over
 * the others at the first gentle one.
 */
export function placeAlong(
  lines: readonly (readonly Point[])[],
  text: Measured,
  opts: {
    width: number;
    height: number;
    /** From the middle of the line to the foot of the letters. */
    lift: number;
    taken: Box[];
    force?: boolean;
    /** How far apart the names of a long line are; a screen width. */
    every?: number;
  },
): Placement {
  const need = total(text) + ROOM;
  const every = Math.max(opts.every ?? opts.width, need * 2);
  let seen = false;
  let long = false;
  let gentle = false;
  const names: Letter[][] = [];
  for (const line of lines) {
    const { runs, length } = onScreenRuns(line, opts.width, opts.height);
    if (runs.length === 0) continue;
    seen = true;
    // The places measured from the middle that are on screen, each with its run.
    const tries: { run: Run; at: number; reach: number }[] = [];
    for (const run of runs) {
      const [r0, r1] = [run.s[0]!, run.s[run.s.length - 1]!];
      if (r1 - r0 < need) continue;
      long = true;
      const k0 = Math.ceil((r0 + need / 2 - length / 2) / every);
      const k1 = Math.floor((r1 - need / 2 - length / 2) / every);
      for (let k = k0; k <= k1; k++)
        tries.push({ run, at: length / 2 + k * every, reach: every / 2 });
    }
    if (tries.length === 0) {
      const longest = runs.reduce((a, b) =>
        b.s[b.s.length - 1]! - b.s[0]! > a.s[a.s.length - 1]! - a.s[0]! ? b : a,
      );
      const [r0, r1] = [longest.s[0]!, longest.s[longest.s.length - 1]!];
      if (r1 - r0 >= need) tries.push({ run: longest, at: (r0 + r1) / 2, reach: r1 - r0 });
    }
    for (const { run, at, reach } of tries) {
      const [r0, r1] = [run.s[0]!, run.s[run.s.length - 1]!];
      let first: Letter[] | null = null;
      let found: Letter[] | null = null;
      for (let k = 0; k * SLIDE <= reach; k++) {
        for (const off of k === 0 ? [0] : [k * SLIDE, -k * SLIDE]) {
          const c = at + off;
          if (c - need / 2 < r0 || c + need / 2 > r1) continue;
          const letters = lay(run, c - need / 2, c + need / 2, text, opts.lift);
          if (!letters) continue;
          gentle = true;
          first ??= letters;
          if (!blocked(letterBoxes(letters, text), opts.taken)) {
            found = letters;
            break;
          }
        }
        if (found) break;
      }
      const chosen = found ?? (opts.force && names.length === 0 ? first : null);
      if (!chosen) continue;
      opts.taken.push(...letterBoxes(chosen, text));
      names.push(chosen);
    }
  }
  if (names.length > 0) return { state: "shown", names };
  if (!seen) return { state: "away" };
  return { state: !long || !gentle ? "small" : "crowded" };
}

/**
 * Where a zone's name is written: at the visual centre of its largest piece on the screen, moved
 * up or down a line to clear what is taken, while the piece is wide enough to hold it (the group
 * rule) and the name lies wholly on the screen. With `force` (the selected zone) it is written
 * whatever its size and whatever is in the way. The name's box is added to `taken`.
 */
export function placeInZone(
  rings: readonly (readonly Point[])[],
  text: Measured,
  opts: { width: number; height: number; taken: Box[]; force?: boolean },
): { state: "shown"; letters: Letter[] } | { state: "small" | "crowded" | "away" } {
  const width = total(text);
  const onScreen = rings.filter((r) => {
    if (r.length < 3) return false;
    const [x0, y0, x1, y1] = boundsOf(r);
    return x1 > 0 && x0 < opts.width && y1 > 0 && y0 < opts.height;
  });
  if (onScreen.length === 0) return { state: "away" };
  const ring = onScreen.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a));
  const [x0, y0, x1, y1] = boundsOf(ring);
  const [w, h] = [x1 - x0, y1 - y0];
  if (!opts.force && !nameFits(w, width)) return { state: "small" };
  // The zone's holes are kept clear of, as is the rest of it (stage 55). The centre is searched
  // for on outlines a pixel coarse (stage 59): a detailed coast has too many points to search, and
  // a pixel moves no name.
  const holes = onScreen.filter((r) => r !== ring).map((r) => simplify(r, 1));
  const at = polylabel(simplify(ring, 1), Math.max(1, Math.min(w, h) / 60), holes);
  const half = { w: width / 2 + 4, h: text.size * 0.65 };
  const boxAt = ([x, y]: Point): Box => [x - half.w, y - half.h, x + half.w, y + half.h];
  const inside = (b: Box) =>
    b[0] >= 2 && b[1] >= 2 && b[2] <= opts.width - 2 && b[3] <= opts.height - 2;
  if (!inside(boxAt(at))) return { state: "away" };
  const line = half.h * 2 + 4;
  let spot: Point | null = null;
  for (const step of [0, 1, -1, 2, -2]) {
    const tried: Point = [at[0], at[1] + step * line];
    const box = boxAt(tried);
    if (inside(box) && !blocked([box], opts.taken)) {
      spot = tried;
      break;
    }
  }
  if (!spot && !opts.force) return { state: "crowded" };
  spot ??= at;
  opts.taken.push(boxAt(spot));
  // Upright, the letters' feet a little below the middle, so the words sit on it.
  let x = spot[0] - width / 2;
  const foot = spot[1] + text.size * 0.35;
  const letters = text.letters.map((ch, i) => {
    const w = text.widths[i]!;
    const letter = { ch, x: x + w / 2, y: foot, angle: 0 };
    x += w + text.gap;
    return letter;
  });
  return { state: "shown", letters };
}

/** Measures a name's letters in its look, on a canvas. */
export function measureName(
  ctx: CanvasRenderingContext2D,
  words: string,
  look: NameLook,
): Measured {
  ctx.font = nameFont(look);
  const letters = [...(look.caps ? words.toLocaleUpperCase() : words)];
  return {
    letters,
    widths: letters.map((l) => ctx.measureText(l).width),
    gap: look.spacing * look.size,
    size: look.size,
  };
}

/** The box round a line's points: left, top, right, bottom. */
function boundsOf(points: readonly Point[]): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of points) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

const PAPER = "#fbf7f0";

/**
 * Writes a placed name letter by letter, each turned with its line, on a paper halo; `scale`
 * writes it that many times larger, at its place on a screen that many times larger (the saved
 * picture).
 */
export function drawName(ctx: CanvasRenderingContext2D, name: PlacedName, scale = 1): void {
  ctx.save();
  ctx.globalAlpha = name.opacity;
  ctx.font = nameFont(name.look, scale);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = 3 * scale;
  ctx.fillStyle = name.colour;
  for (const l of name.letters) {
    ctx.save();
    ctx.translate(l.x * scale, l.y * scale);
    ctx.rotate(l.angle);
    ctx.strokeText(l.ch, 0, 0);
    ctx.restore();
  }
  for (const l of name.letters) {
    ctx.save();
    ctx.translate(l.x * scale, l.y * scale);
    ctx.rotate(l.angle);
    ctx.fillText(l.ch, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

/** A path or zone whose name may be written, as the overlay found it on the screen. */
export interface NameCandidate {
  id: string;
  kind: "path" | "zone";
  words: string;
  look: NameLook;
  colour: string;
  opacity: number;
  /** Its lines (a path) or pieces (a zone) on the screen. */
  lines: Point[][];
  /** The width of its line, so the name sits clear of it. */
  lineWidth: number;
}

/**
 * Places the names of paths and zones on the screen, in the order of stage 42: the selected
 * feature's first (always written), then zones, larger first, then paths, longer first, each
 * left out where it would overlap a name already placed. `taken` holds what was written before
 * (labels, group names, markers and their names). Gives what was written, and what each did.
 */
export function placeNames(
  ctx: CanvasRenderingContext2D,
  candidates: readonly NameCandidate[],
  opts: { width: number; height: number; taken: Box[]; selected: string | null },
): { placed: PlacedName[]; states: Map<string, NameState> } {
  const size = (c: NameCandidate) =>
    c.kind === "zone"
      ? Math.max(0, ...c.lines.map((r) => (r.length >= 3 ? ringArea(r) : 0)))
      : c.lines.reduce((sum, l) => {
          let s = 0;
          for (let i = 1; i < l.length; i++)
            s += Math.hypot(l[i]![0] - l[i - 1]![0], l[i]![1] - l[i - 1]![1]);
          return sum + s;
        }, 0);
  const order = candidates
    .map((c) => ({ c, size: size(c) }))
    .sort(
      (a, b) =>
        Number(b.c.id === opts.selected) - Number(a.c.id === opts.selected) ||
        (a.c.kind === "zone" ? 0 : 1) - (b.c.kind === "zone" ? 0 : 1) ||
        b.size - a.size,
    )
    .map((x) => x.c);
  const placed: PlacedName[] = [];
  const states = new Map<string, NameState>();
  for (const c of order) {
    const text = measureName(ctx, c.words, c.look);
    const force = c.id === opts.selected;
    const base = { width: opts.width, height: opts.height, taken: opts.taken, force };
    const done =
      c.kind === "zone"
        ? placeInZone(c.lines, text, base)
        : placeAlong(c.lines, text, { ...base, lift: c.lineWidth / 2 + 2 + c.look.size * 0.22 });
    states.set(c.id, done.state);
    if (done.state !== "shown") continue;
    const all = "letters" in done ? [done.letters] : done.names;
    for (const letters of all) {
      placed.push({ id: c.id, letters, look: c.look, colour: c.colour, opacity: c.opacity });
    }
  }
  return { placed, states };
}

/** What the side bar says of a feature's name, from what it did at the last draw. */
export function nameNote(state: NameState): string {
  switch (state) {
    case "shown":
      return "Written at this zoom.";
    case "small":
      return "Hidden at this zoom: zoom in.";
    case "crowded":
      return "Hidden here: other names are in the way.";
    case "away":
      return "Off screen.";
    case "off":
      return "Names of paths and zones are off in Layers.";
    case "mine":
      return "Not written on the map.";
    case "group":
      return "Its group's name is written instead.";
    case "none":
      return "Give it a name or an entry to write it.";
  }
}
