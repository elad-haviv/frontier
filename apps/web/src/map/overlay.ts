/**
 * Draws a map's features on a canvas above its images, and reports where each one landed on the
 * screen so that a tap can find it.
 */
import {
  detailOf,
  drawingProjection,
  hasInside,
  onScreenTest,
  unitsPerPixel,
  outline,
  pointInPolygon,
  type Point,
  type Position,
  type Shape,
  type Space,
  type View,
  zoneOnPlate,
  zonePolygon,
} from "@frontier/geo";
import {
  biomeById,
  type CustomBiome,
  isLined,
  LABEL_LOOK,
  layerTree,
  lockedWithin,
  type MapFeature,
  type MapFile,
  type MapLabel,
  type MapStyle,
  planarSpace,
} from "@frontier/schema";
import { geoContains, geoOrthographic, geoPath } from "d3-geo";
import type { PointerKind } from "./gesture.ts";
import { autoAnchor, boxOf, clearOfMarkers, nameFits } from "./groupLabel.ts";
import {
  type Box,
  drawName,
  letteringOf,
  type NameCandidate,
  nameColour,
  nameLook,
  type NameState,
  type PlacedName,
  placeNames,
} from "./featureNames.ts";
import { ringArea } from "./biomes.ts";
import { isCurved, otherRings, outlineOf, PLUS_SIZE, plusHandles } from "./handles.ts";
import { patternFor } from "./patterns.ts";
import {
  flatTriangles,
  type GlLayer,
  globeTriangles,
  rgbaOf,
  trianglesOf,
  wholeInView,
} from "./glFeatures.ts";
import {
  drawChevrons,
  drawEnd,
  drawSteps,
  drawTunnel,
  type StretchLook,
  stretchSpan,
} from "./stretches.ts";
import {
  casingOf,
  dashOf,
  fillAlpha,
  paintOf,
  type Paint,
  selectionOf,
  undatedOf,
} from "./mapStyles.ts";

export interface OverlayInput {
  map: MapFile;
  view: View;
  /**
   * Ids of what is not shown: layers (a hidden layer's sublayers must be in it too, as
   * `hiddenWithin` gives) and single features.
   */
  hidden: ReadonlySet<string>;
  selected: string | null;
  /** The corner of the selected path or zone that is picked, if any. */
  selectedVertex: number | null;
  /** The icon image for a feature, once it has loaded. */
  iconFor: (feature: MapFeature) => HTMLImageElement | null;
  titleOf: (feature: MapFeature) => string;
  /** A path or zone being drawn, curved or not, or a line being measured. */
  sketch: { kind: "path" | "zone" | "measure"; points: Position[]; curve?: boolean } | null;
  /** Corner handles are shown while editing. */
  editing: boolean;
  /**
   * The "+" handles of the selected path or zone are shown, sized for the pointer that last
   * pressed the map; null hides them (another tool than Select).
   */
  pluses?: PointerKind | null;
  /** How strongly each feature is drawn, and whether with dashes, when the map is seen in time. */
  presence?: ReadonlyMap<string, { opacity: number; dashed: boolean }>;
  /** The library's path and zone styles; a feature without one is drawn in its layer's look. */
  styles?: readonly MapStyle[];
  /**
   * In points (stage 58): the paths and zones whose points are being edited, and the points
   * picked (keys "feature:ring:index"). Their corners are squares, filled when picked.
   */
  points?: { features: ReadonlySet<string>; picked: ReadonlySet<string> } | null;
  /** Features drawn as picked besides the selected one: a selected group's, or several picked. */
  picked?: ReadonlySet<string>;
  /** The dashed box around the selected group and its tag; faint while inside it. */
  groupBox?: { members: ReadonlySet<string>; tag: string; faint: boolean } | null;
  /** The names of groups written on the map, once for each group. */
  groupNames?: readonly GroupName[];
  /** Features and group names that cannot be picked on the map: those of locked groups. */
  unpickable?: ReadonlySet<string>;
  /**
   * Biome zones: the owner's own biomes, whether their patterns are drawn over their fills (a
   * view setting; a zone can also turn its own off), and Soft edges, which blurs their fills.
   */
  biomes?: { custom: readonly CustomBiome[]; patterns: boolean; soft: boolean };
  /**
   * The names of paths and zones (stage 42): whether they are written (Layers › Names); the names
   * placed on the screen before, to be written again `scale` times larger instead of placed anew
   * (the saved picture); and a report filled in with what was written and what each name did.
   */
  pathNames?: {
    on: boolean;
    again?: { placed: readonly PlacedName[]; scale: number };
    report?: NameReport;
  };
  /**
   * Images drawn between the zones (stage 48), in order: each at the start of its layer, its
   * `order` being the layer's place in the tree, and `draw` painting it on the canvas.
   */
  images?: readonly { order: number; draw: (ctx: CanvasRenderingContext2D) => void }[];
  /**
   * The view is moving under a finger or the wheel (stage 59): shapes are drawn a little coarser,
   * and names wait until it rests.
   */
  moving?: boolean;
  /**
   * Where WebGL can be used (stage 59, part C): plain zones and paths are drawn with it, laid onto
   * the canvas in their turn.
   */
  gl?: GlLayer | null;
}

/** What the names of paths and zones did at a draw. */
export interface NameReport {
  placed: PlacedName[];
  states: Map<string, NameState>;
}

/** A group's name as the overlay writes it. */
export interface GroupName {
  id: string;
  words: string;
  size: number;
  colour: string;
  rotate: number;
  spacing: number;
  /** Where it was put by hand, or null to place it by itself. */
  at: Position | null;
  members: ReadonlySet<string>;
  opacity: number;
  /** Selected: its box is drawn, as a selected label's, and it can be dragged. */
  ring: boolean;
}

/**
 * Where a feature landed on the screen; a marker also says how far it reaches from its middle,
 * and a path or zone how wide its line is, which sizes its hover halo.
 */
export type DrawnShape = Shape & { radius?: number; width?: number };

const INK = "#2a2420";
const PAPER = "#fbf7f0";
const PAPER_RGBA = rgbaOf(PAPER)!;

/** The width of a path's line, and of a zone's edge, in pixels, without a style. */
export const PATH_WIDTH = 2.5;
export const ZONE_EDGE = 1.5;

/** How far a marker reaches from its middle: its icon, or its dot with the paper edge. */
export const markerRadius = (icon: boolean) => (icon ? 14 : 7);

/**
 * The colour that marks the selection and the hover, from `--map-select` in styles.css, read
 * once per draw so that it follows the theme.
 */
export function selectColour(): string {
  if (typeof document === "undefined") return "#c2410c";
  const value = getComputedStyle(document.documentElement).getPropertyValue("--map-select");
  return value.trim() || "#c2410c";
}

/** The two rings around a selected or hovered marker: paper, and the accent outside it. */
export function markerRing(
  ctx: CanvasRenderingContext2D,
  [x, y]: Point,
  radius: number,
  colour: string,
): void {
  ctx.beginPath();
  ctx.arc(x, y, radius + 2.5, 0, Math.PI * 2);
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, radius + 5, 0, Math.PI * 2);
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

/**
 * The screen lines of an outline, as `outline` gives it: one per repeat of the picture, or per
 * visible stretch.
 */
export function screenLines(view: View, stepped: Position[]): Point[][] {
  return projectLines(view, stepped).map(thin);
}

/**
 * A screen line without the points closer than half a pixel or so to the one kept before them
 * (stage 59): a detailed coastline seen from afar has many points to a pixel, which cost time to
 * draw and change nothing. The first and last points are always kept.
 */
export function thin(line: Point[]): Point[] {
  if (line.length < 3) return line;
  const kept: Point[] = [line[0]!];
  let [lx, ly] = line[0]!;
  const last = line.length - 1;
  for (let i = 1; i < last; i++) {
    const p = line[i]!;
    if (Math.abs(p[0] - lx) + Math.abs(p[1] - ly) < 0.7) continue;
    kept.push(p);
    [lx, ly] = p;
  }
  kept.push(line[last]!);
  return kept.length === line.length ? line : kept;
}

function projectLines(view: View, stepped: Position[]): Point[][] {
  if (view.lines) return view.lines(stepped);
  if (view.state.kind === "globe") {
    const out: Point[][] = [];
    let run: Point[] = [];
    for (const p of stepped) {
      const s = view.project(p);
      if (s) run.push(s);
      else if (run.length) {
        out.push(run);
        run = [];
      }
    }
    if (run.length) out.push(run);
    return out;
  }
  const base = stepped.map((p) => view.projectClamped(p).point);
  return view.repeats().map((shift) => base.map(([x, y]): Point => [x + shift, y]));
}

function trace(ctx: CanvasRenderingContext2D, points: Point[]): void {
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
}

/** The screen lines of a run of control points, curved or not, open or closed. */
export function lines(
  space: Space,
  view: View,
  points: Position[],
  close: boolean,
  curve = false,
): Point[][] {
  return screenLines(view, outline(space, points, { curve, closed: close }).line);
}

/**
 * A zone on the ball, filled by d3 so that it is cut cleanly at the edge of the disc. `ring` is
 * the zone's closed outline.
 */
function fillOnGlobe(
  ctx: CanvasRenderingContext2D,
  view: View,
  rings: Position[][],
  fill: () => void = () => ctx.fill(),
): void {
  const filled = rings.filter(hasInside);
  if (view.state.kind !== "globe" || filled.length === 0) return;
  const projection = geoOrthographic()
    .rotate([-view.state.lon, -view.state.lat])
    .scale(view.state.k)
    .translate([view.width / 2, view.height / 2])
    .clipAngle(90);
  ctx.beginPath();
  // Each ring is its own polygon in one path: filled by the even-odd rule, a hole stays empty.
  const path = geoPath(projection, ctx);
  for (const ring of filled) path(zonePolygon(ring));
  fill();
}

/**
 * On the ball, a press is inside a zone when it is inside what is filled: the press taken back to
 * the globe, tested against the same polygon the fill uses.
 */
function insideOnGlobe(view: View, rings: Position[][]): (p: Point) => boolean {
  const polygons = rings.filter(hasInside).map(zonePolygon);
  return ([x, y]) => {
    const at = polygons.length > 0 ? view.unproject(x, y) : null;
    if (at === null) return false;
    // Inside an odd number of its rings: not in a hole.
    return polygons.filter((p) => geoContains(p, at)).length % 2 === 1;
  };
}

/**
 * Fills a zone's rings (its own outline first) as each kind of view needs, by the even-odd rule.
 * `tapBy` is told the screen pieces a projection or a flat globe cuts it into. Also used to mask
 * paint and images by zones (stage 56).
 */
function fillRings(
  ctx: CanvasRenderingContext2D,
  view: View,
  ring: Position[],
  allRings: Position[][],
  fillAll: () => void,
  tapBy: (pieces: Point[][]) => void = () => {},
): void {
  if (view.state.kind === "globe") fillOnGlobe(ctx, view, allRings, fillAll);
  if (view.rings && hasInside(ring)) {
    // In a projection the zone is filled as the pieces it is cut into, and tapped by them too.
    ctx.beginPath();
    const pieces = allRings.flatMap((r) => view.rings!(r)).map(thin);
    for (const piece of pieces) {
      trace(ctx, piece);
      ctx.closePath();
    }
    tapBy(pieces);
    fillAll();
  }
  if (view.state.kind === "plate") {
    // On a globe laid flat the inside is not simply the closed outline: a zone may be cut by
    // the edge of the picture, or reach up to a pole across the whole width.
    const lon = view.state.lon;
    const rings = allRings.flatMap((r) =>
      zoneOnPlate(r, lon).map((piece) => thin(piece.map((p) => view.projectClamped(p).point))),
    );
    for (const shift of view.repeats()) {
      ctx.beginPath();
      const moved = rings.map((r) => r.map(([x, y]): Point => [x + shift, y]));
      for (const r of moved) {
        trace(ctx, r);
        ctx.closePath();
      }
      tapBy(moved);
      fillAll();
    }
  }
  // On a flat map the inside is measured flat: a position is not a longitude and latitude
  // there, and a large zone of a picture's pixels is no shape on a globe.
  if (view.state.kind === "flat" && ring.length >= 4 && ringArea(ring) > 1e-9) {
    ctx.beginPath();
    for (const r of allRings) for (const line of screenLines(view, r)) trace(ctx, line);
    fillAll();
  }
}

/**
 * Fills a zone of one ring with WebGL, as `fillRings` does on the canvas, and tells `tapBy` the
 * pieces as that does. False where it cannot (a piece within another on a ball's edge, which the
 * canvas fills by the even-odd rule): nothing is drawn then.
 */
function glFill(
  gl: GlLayer,
  view: View,
  ring: Position[],
  colour: readonly [number, number, number, number],
  tapBy: (pieces: Point[][]) => void,
): boolean {
  const state = view.state;
  if (state.kind === "flat") {
    if (ring.length < 4 || ringArea(ring) <= 1e-9) return true;
    const triangles = flatTriangles(ring);
    for (const piece of projectLines(view, ring)) gl.fill(piece, triangles, colour);
    return true;
  }
  if (state.kind === "globe") {
    if (!hasInside(ring)) return true;
    const kept = wholeInView(ring, state.lon, state.lat) ? globeTriangles(ring) : null;
    if (kept) {
      gl.fill(
        ring.map((p) => view.projectClamped(p).point),
        kept,
        colour,
      );
      return true;
    }
    const pieces = recordPath((context) => {
      const projection = geoOrthographic()
        .rotate([-state.lon, -state.lat])
        .scale(state.k)
        .translate([view.width / 2, view.height / 2])
        .clipAngle(90);
      geoPath(projection, context)(zonePolygon(ring));
    });
    if (pieces.length > 1) return false;
    for (const piece of pieces) gl.fill(piece, trianglesOf(piece), colour);
    return true;
  }
  if (view.rings) {
    if (!hasInside(ring)) return true;
    const pieces = view.rings(ring);
    for (const piece of pieces) gl.fill(piece, trianglesOf(piece), colour);
    tapBy(pieces.map(thin));
    return true;
  }
  if (state.kind === "plate") {
    const { pieces, triangles } = onPlate(ring, state.lon);
    const screen = pieces.map((piece) => piece.map((p) => view.projectClamped(p).point));
    for (const shift of view.repeats()) {
      const moved = screen.map((r) => r.map(([x, y]): Point => [x + shift, y]));
      moved.forEach((piece, i) => gl.fill(piece, triangles[i]!, colour));
      tapBy(moved.map(thin));
    }
    return true;
  }
  return false;
}

/** A ring cut as a globe laid flat at `lon` cuts it, with each piece's triangles: kept a while. */
function onPlate(ring: Position[], lon: number): { pieces: Position[][]; triangles: number[][] } {
  const was = plates.get(ring);
  if (was && was.lon === lon) return was;
  const pieces = zoneOnPlate(ring, lon);
  const made = {
    lon,
    pieces,
    triangles: pieces.map((piece) => trianglesOf(piece as unknown as Point[])),
  };
  plates.set(ring, made);
  return made;
}

const plates = new WeakMap<
  Position[],
  { lon: number; pieces: Position[][]; triangles: number[][] }
>();

/** The closed pieces d3 traces, gathered instead of drawn. */
function recordPath(trace: (context: CanvasRenderingContext2D) => void): Point[][] {
  const pieces: Point[][] = [];
  let piece: Point[] = [];
  const context = {
    moveTo(x: number, y: number) {
      if (piece.length > 2) pieces.push(piece);
      piece = [[x, y]];
    },
    lineTo(x: number, y: number) {
      piece.push([x, y]);
    },
    closePath() {},
    arc() {},
  };
  trace(context as unknown as CanvasRenderingContext2D);
  if (piece.length > 2) pieces.push(piece);
  return pieces;
}

/** Fills the zone `f` on its own, as it is drawn: the path a mask by zones is cut by. */
export function fillZone(
  ctx: CanvasRenderingContext2D,
  view: View,
  space: Space,
  f: MapFeature,
  fill: () => void,
): void {
  if (f.kind !== "zone") return;
  const ring = outlineOf(space, f).line;
  const allRings = [ring, ...otherRings(space, f)].filter(hasInsideOr(view));
  fillRings(ctx, view, ring, allRings, fill);
}

/** Whether a point of the screen is inside an odd number of rings: in the zone, not a hole. */
function evenOdd(pieces: Point[][]): (p: Point) => boolean {
  return (p) => pieces.filter((r) => r.length >= 3 && pointInPolygon(p, r)).length % 2 === 1;
}

/** The rings worth drawing: on a globe, those with an inside; on a flat map, any. */
const hasInsideOr = (view: View) => (ring: Position[]) =>
  view.state.kind === "flat" || hasInside(ring);

/** A zone with more points than this is traced through them thinned (see `zoneRing`). */
const DENSE = 4000;

/** How far apart, in pixels, the corners of the selected path or zone are drawn at the least. */
const CORNER_SPACING = 8;

/**
 * A test of points on the screen, met one after another: whether each lies at least `gap`
 * pixels from the last one that passed. Points off the screen never pass.
 */
function spacedOut(view: View): (s: Point, gap: number) => boolean {
  let last: Point | null = null;
  const pad = 10;
  // Where the picture repeats across the screen, a point off it may be drawn at a repeat.
  const once = view.repeats().length === 1;
  return (s, gap) => {
    if (s[1] < -pad || s[1] > view.height + pad) return false;
    if (once && (s[0] < -pad || s[0] > view.width + pad)) return false;
    if (last && Math.abs(s[0] - last[0]) < gap && Math.abs(s[1] - last[1]) < gap) return false;
    last = s;
    return true;
  };
}

/** A "+" handle: a paper disc with a plus in ink. */
function plus(ctx: CanvasRenderingContext2D, [x, y]: Point): void {
  const r = PLUS_SIZE / 2;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = PAPER;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - r / 2, y);
  ctx.lineTo(x + r / 2, y);
  ctx.moveTo(x, y - r / 2);
  ctx.lineTo(x, y + r / 2);
  ctx.lineWidth = 2;
  ctx.stroke();
}

/**
 * Strokes the line traced on `ctx` in a look: its colour, width and dashes, butt-capped when
 * dashed. The solid round look is put back after.
 */
function stroke(
  ctx: CanvasRenderingContext2D,
  colour: string,
  paint: Pick<Paint, "width" | "dash" | "cap">,
): void {
  ctx.strokeStyle = colour;
  ctx.lineWidth = paint.width;
  ctx.setLineDash(paint.dash);
  ctx.lineCap = paint.cap;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineCap = "round";
}

/**
 * An undated line: over the line in its own look, a narrower dotted stroke in the paper colour,
 * so that it looks perforated. Dotted is none of the styles' patterns, so it is never taken for one.
 */
function perforate(ctx: CanvasRenderingContext2D, width: number): void {
  const dots = undatedOf(width);
  stroke(ctx, PAPER, { width: dots.width, dash: dots.dash, cap: "butt" });
}

/**
 * A sample of a style, for the Styles tab and the legend: a curved line for a path, a filled
 * patch for a zone, drawn with the overlay's own strokes. A style without a colour is drawn in
 * `fallback`, which stands for "its layer's colour".
 */
export function drawSample(
  ctx: CanvasRenderingContext2D,
  style: Pick<MapStyle, "for" | "color" | "width" | "dash" | "fill">,
  width: number,
  height: number,
  fallback = "#7d746b",
): void {
  const ratio = window.devicePixelRatio || 1;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const colour = style.color ?? fallback;
  const dash = dashOf(style.dash, style.width);
  const look = { width: style.width, dash, cap: dash.length > 0 ? "butt" : "round" } as const;
  const pad = Math.max(4, style.width + 3);
  ctx.beginPath();
  if (style.for === "path") {
    const [left, right] = [pad, width - pad];
    ctx.moveTo(left, height * 0.65);
    ctx.bezierCurveTo(
      width * 0.35,
      height * 0.05,
      width * 0.65,
      height * 0.95,
      right,
      height * 0.35,
    );
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = casingOf(style.width);
    ctx.stroke();
  } else {
    ctx.rect(pad, pad, width - pad * 2, height - pad * 2);
    ctx.fillStyle = colour + fillAlpha(style.fill ?? 0.2, false);
    ctx.fill();
  }
  stroke(ctx, colour, look);
}

/** Where a place is drawn on the screen: once on a globe, once per repeat of a flat picture. */
/** How much of a label is seen at this point of a globe: all of it, fading in the outer tenth. */
export function rimFade(view: View, [x, y]: Point): number {
  const state = view.state;
  if (state.kind !== "globe") return 1;
  const r = Math.hypot(x - view.width / 2, y - view.height / 2) / state.k;
  return Math.max(0.15, Math.min(1, (1 - r) / 0.1));
}

function spotsOf(view: View, at: Position): Point[] {
  return view.state.kind === "globe"
    ? [view.project(at)].filter((p): p is Point => p !== null)
    : view.repeats().map((shift): Point => {
        const p = view.projectClamped(at).point;
        return [p[0] + shift, p[1]];
      });
}

/** The font a label is written in, at its size. */
export const labelFont = (size: number) => `600 ${size}px Georgia, "Times New Roman", serif`;

/**
 * Writes a label centred on a point of the screen, turned and spaced as it says, with a paper
 * halo so it reads over any picture; with `ring`, a box in that colour marks it as selected.
 * Gives the four corners of the box around its words.
 */
export function drawLabel(
  ctx: CanvasRenderingContext2D,
  label: MapLabel,
  [x, y]: Point,
  ring: string | null,
): Point[] {
  const size = label.size ?? LABEL_LOOK.size;
  ctx.font = labelFont(size);
  const letters = [...label.label];
  const gap = (label.spacing ?? LABEL_LOOK.spacing) * size;
  const widths = letters.map((l) => ctx.measureText(l).width);
  const width = widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, letters.length - 1);
  const half = { w: width / 2 + 4, h: size * 0.65 };
  const turn = ((label.rotate ?? LABEL_LOOK.rotate) * Math.PI) / 180;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  if (ring) {
    ctx.strokeStyle = ring;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 3]);
    ctx.strokeRect(-half.w, -half.h, half.w * 2, half.h * 2);
    ctx.setLineDash([]);
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = Math.max(3, size / 6);
  ctx.fillStyle = label.color ?? LABEL_LOOK.color;
  // Letter by letter, so the spacing is the same in every browser.
  let left = -width / 2;
  letters.forEach((letter, i) => {
    ctx.strokeText(letter, left, 0);
    ctx.fillText(letter, left, 0);
    left += widths[i]! + gap;
  });
  ctx.restore();
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return (
    [
      [-half.w, -half.h],
      [half.w, -half.h],
      [half.w, half.h],
      [-half.w, half.h],
    ] as Point[]
  ).map(([px, py]): Point => [x + px * c - py * s, y + px * s + py * c]);
}

export function drawOverlay(ctx: CanvasRenderingContext2D, input: OverlayInput): DrawnShape[] {
  const { map, view } = input;
  const isPicked = (id: string) => id === input.selected || input.picked?.has(id) === true;
  const accent =
    input.selected || (input.picked?.size ?? 0) > 0 || input.groupBox ? selectColour() : "";
  const ratio = window.devicePixelRatio || 1;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const gl = input.gl?.usable ? input.gl : null;
  gl?.begin(view.width, view.height, ratio);
  /** Lays what WebGL gathered onto the canvas: before anything the canvas draws over it. */
  const flushGl = () => gl?.flush(ctx);

  if (view.state.kind === "globe") {
    ctx.beginPath();
    ctx.arc(view.width / 2, view.height / 2, view.state.k, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(42, 36, 32, 0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  if (view.state.kind === "projected") {
    // The map's outline, as the ball has its rim.
    ctx.beginPath();
    geoPath(drawingProjection(view.state, view.width, view.height), ctx)({ type: "Sphere" });
    ctx.strokeStyle = "rgba(42, 36, 32, 0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  const shapes: DrawnShape[] = [];
  const colours = new Map(map.layers.map((l) => [l.id, l.color]));
  // Layers are drawn in the order of their tree: a layer, then its sublayers over it.
  const order = new Map(layerTree(map.layers).map((n, i) => [n.layer.id, i]));
  // Within a layer, biome zones lie under its other zones, the largest first, so that a smaller
  // one (an oasis) lies over a larger (its desert): what is seen is what counts.
  const biomeOf = (f: MapFeature) =>
    f.kind === "zone" && f.biome ? biomeById(f.biome, input.biomes?.custom ?? []) : null;
  const areaOf = new Map<string, number>();
  for (const f of map.features)
    if (biomeOf(f)) areaOf.set(f.id, ringArea((f as { points: Position[] }).points));
  const features = map.features
    .filter((f) => !input.hidden.has(f.layer) && !input.hidden.has(f.id))
    .map((f, i) => ({ f, i }))
    .sort(
      (a, b) =>
        (order.get(a.f.layer) ?? 0) - (order.get(b.f.layer) ?? 0) ||
        (areaOf.has(a.f.id) ? 0 : 1) - (areaOf.has(b.f.id) ? 0 : 1) ||
        (areaOf.get(b.f.id) ?? 0) - (areaOf.get(a.f.id) ?? 0) ||
        a.i - b.i,
    )
    .map((x) => x.f);
  // Patterns are anchored to the map, so they move with it as it is panned.
  const patternOrigin: [number, number] =
    view.state.kind === "flat" ? view.projectClamped([0, 0]).point : [0, 0];

  /** Sets the strength for one feature, and says whether it is undated; `plain` puts it back. */
  const look = (f: MapFeature): { opacity: number; dashed: boolean } => {
    const style = input.presence?.get(f.id) ?? { opacity: 1, dashed: false };
    ctx.globalAlpha = style.opacity;
    return style;
  };
  const styles = input.styles ?? [];
  const plain = () => {
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  };

  // Images between the zones: each before the first zone of a layer drawn after its own.
  const images = input.images ?? [];
  let nextImage = 0;
  const imagesUpTo = (layerAt: number) => {
    while (nextImage < images.length && images[nextImage]!.order <= layerAt) {
      flushGl();
      ctx.save();
      images[nextImage]!.draw(ctx);
      ctx.restore();
      nextImage += 1;
    }
  };

  // Drawn at the detail seen, and only when on screen (stage 59): see `lod.ts` in @frontier/geo.
  // While the view moves, a little coarser. What is picked or in a group is always drawn, and at
  // the still detail even while moving, as its frame, handles and group box are measured from what
  // is drawn: within half a pixel of the whole line. A shape of many thousand points drawn whole
  // made a globe crawl while it was picked. What is being edited in points is drawn whole.
  const still = 0.5 * unitsPerPixel(view.state);
  const tolerance = input.moving ? 4 * still : still;
  const seen = onScreenTest(view.state, view.width, view.height, 40);
  const whole = (f: MapFeature) =>
    isPicked(f.id) || (f.group ?? null) !== null || input.points?.features.has(f.id) === true;
  const atDetail = (f: MapFeature, line: Position[]) =>
    input.points?.features.has(f.id) === true ? line : detailOf(line, whole(f) ? still : tolerance);
  // A zone of very many points is traced through its points thinned to the still detail first:
  // tracing every point again at each step of a drag made a big coastline crawl. Its points are
  // all kept in the map; only the drawn line is thinner, within half a pixel.
  const zoneRing = (f: Extract<MapFeature, { kind: "zone" }>) =>
    f.points.length > DENSE && input.points?.features.has(f.id) !== true
      ? outline(planarSpace(map.space), detailOf(f.points, still), {
          curve: isCurved(f),
          closed: true,
        }).line
      : outlineOf(planarSpace(map.space), f).line;
  const shows = (f: MapFeature, lines: readonly Position[][]) =>
    seen === null || whole(f) || lines.some(seen);

  // Zones first, then paths, then markers, so the small things stay reachable.
  for (const f of features) {
    if (f.kind !== "zone") continue;
    imagesUpTo(order.get(f.layer) ?? 0);
    const fullRing = zoneRing(f);
    const fullRings = [fullRing, ...otherRings(planarSpace(map.space), f)];
    if (!shows(f, fullRings)) continue;
    const undated = look(f).dashed;
    const paint = paintOf(f, colours.get(f.layer), styles);
    const colour = paint.colour;
    const picked = isPicked(f.id);
    ctx.fillStyle = colour + fillAlpha(paint.fill, picked);
    // A biome zone: its fill, softened at the edge with Soft edges, then its pattern over it.
    const biome = biomeOf(f);
    const pattern =
      biome?.pattern && input.biomes?.patterns !== false && f.kind === "zone" && f.pattern !== false
        ? patternFor(ctx, biome.pattern, colour, ratio, patternOrigin)
        : null;
    const soft = biome !== null && input.biomes?.soft === true;
    // A zone of several rings (stage 55) is filled by the even-odd rule: a hole is left empty.
    const fillAll = () => {
      if (soft) ctx.filter = "blur(5px)";
      ctx.fill("evenodd");
      if (soft) ctx.filter = "none";
      if (!pattern) return;
      const was = ctx.fillStyle;
      ctx.fillStyle = pattern;
      ctx.fill("evenodd");
      ctx.fillStyle = was;
    };
    // The closed outlines: what is drawn, filled and tapped. The first is the zone's own.
    const ring = atDetail(f, fullRing);
    const allRings = [ring, ...fullRings.slice(1).map((r) => atDetail(f, r))].filter(
      hasInsideOr(view),
    );
    const several = allRings.length > 1;
    /** The shapes the zone is tapped by: each piece, inside by the even-odd rule of all of them. */
    const tapBy = (pieces: Point[][]) => {
      const inside = several ? evenOdd(pieces) : undefined;
      for (const piece of pieces) {
        shapes.push({
          id: f.id,
          kind: "zone",
          points: piece,
          width: paint.width,
          ...(inside ? { inside } : {}),
        });
      }
    };
    // Plain zones of one ring are drawn with WebGL, where it is used: the rest on the canvas.
    const fillColour = rgbaOf(colour + fillAlpha(paint.fill, picked), ctx.globalAlpha);
    const edgeColour = rgbaOf(colour);
    const byGl =
      gl !== null &&
      !picked &&
      !pattern &&
      !soft &&
      !undated &&
      paint.dash.length === 0 &&
      ctx.globalAlpha === 1 &&
      allRings.length === 1 &&
      fillColour !== null &&
      edgeColour !== null &&
      glFill(gl, view, ring, fillColour, tapBy);
    if (!byGl) {
      flushGl();
      fillRings(ctx, view, ring, allRings, fillAll, tapBy);
    }
    const inside = view.state.kind === "globe" ? insideOnGlobe(view, allRings) : undefined;
    const drawnRings = allRings.map((r) => screenLines(view, r));
    const flatPieces: Point[][] = [];
    for (const drawn of drawnRings) {
      for (const line of drawn) {
        flatPieces.push(line);
        if (byGl) {
          gl.stroke(line, paint.width, edgeColour);
          continue;
        }
        ctx.beginPath();
        trace(ctx, line);
        if (picked) {
          // The selection: an accent outline under the zone's own edge.
          ctx.strokeStyle = accent;
          ctx.lineWidth = selectionOf("zone", paint.width);
          ctx.stroke();
        }
        stroke(ctx, colour, paint);
        if (undated) perforate(ctx, paint.width);
      }
    }
    if (view.state.kind !== "plate" && view.state.kind !== "projected") {
      if (inside) {
        for (const line of flatPieces) {
          shapes.push({ id: f.id, kind: "zone", points: line, width: paint.width, inside });
        }
      } else tapBy(flatPieces);
    }
  }
  imagesUpTo(Infinity);
  for (const f of features) {
    if (f.kind !== "path") continue;
    const undated = look(f).dashed;
    const paint = paintOf(f, colours.get(f.layer), styles);
    const drawnLine = outlineOf(planarSpace(map.space), f);
    if (!shows(f, [drawnLine.line])) continue;
    // Plain paths are drawn with WebGL, where it is used: the rest on the canvas.
    const lineColour = rgbaOf(paint.colour);
    const pathByGl =
      gl !== null &&
      !isPicked(f.id) &&
      !undated &&
      paint.dash.length === 0 &&
      ctx.globalAlpha === 1 &&
      !f.stretches?.length &&
      !f.endAs &&
      lineColour !== null;
    if (!pathByGl) flushGl();
    for (const line of screenLines(view, atDetail(f, drawnLine.line))) {
      shapes.push({ id: f.id, kind: "path", points: line, width: paint.width });
      if (pathByGl) {
        gl.stroke(line, casingOf(paint.width), PAPER_RGBA);
        gl.stroke(line, paint.width, lineColour);
        continue;
      }
      ctx.beginPath();
      trace(ctx, line);
      if (isPicked(f.id)) {
        // The selection: an accent casing under the paper casing and the line.
        ctx.strokeStyle = accent;
        ctx.lineWidth = selectionOf("path", paint.width);
        ctx.stroke();
      }
      ctx.strokeStyle = PAPER;
      ctx.lineWidth = casingOf(paint.width);
      ctx.stroke();
      stroke(ctx, paint.colour, paint);
      if (undated) perforate(ctx, paint.width);
    }
    // Tunnels, steps and climbs (Find paths), and a river's end inland, over the line.
    if (f.stretches?.length || f.endAs) {
      const look: StretchLook = {
        colour: paint.colour,
        width: paint.width,
        casing: casingOf(paint.width),
        paper: PAPER,
        ink: INK,
      };
      const { line, spans } = drawnLine;
      const part = (i: number, j: number) =>
        line.slice(spans[i] ?? 0, (j < spans.length ? spans[j]! : line.length - 1) + 1);
      for (const s of f.stretches ?? []) {
        const span = stretchSpan(f.points, s);
        if (!span) continue;
        if (s.kind === "climb" && (f.steepShown === false || !s.grade)) continue;
        // A climb's grade is for the way from `from` to `to`; the drawn piece runs first to last.
        const forward = f.points[span[0]]![0] === s.from[0] && f.points[span[0]]![1] === s.from[1];
        for (const piece of screenLines(view, part(span[0], span[1]))) {
          if (s.kind === "tunnel") drawTunnel(ctx, piece, look);
          else if (s.kind === "steps") drawSteps(ctx, piece, look);
          else drawChevrons(ctx, piece, forward ? s.grade! : -s.grade!, look);
        }
      }
      if (f.endAs && f.points.length >= 2) {
        for (const piece of screenLines(view, part(f.points.length - 2, f.points.length - 1))) {
          drawEnd(ctx, piece, f.endAs, look);
        }
      }
      ctx.setLineDash([]);
    }
  }

  flushGl();
  plain();

  // Markers in the order of the file, so a later one lies above an earlier one.
  const labels: { title: string; x: number; y: number; picked: boolean; opacity: number }[] = [];
  for (const f of features) {
    if (f.kind !== "marker") continue;
    const style = look(f);
    ctx.setLineDash([]);
    const colour = colours.get(f.layer) ?? INK;
    for (const [x, y] of spotsOf(view, f.at)) {
      if (x < -40 || x > view.width + 40 || y < -40 || y > view.height + 40) continue;
      const picked = isPicked(f.id);
      const icon = input.iconFor(f);
      const radius = markerRadius(icon !== null);
      let below = 9;
      if (icon) {
        const size = 28;
        ctx.drawImage(icon, x - size / 2, y - size / 2, size, size);
        below = size / 2 + 2;
      } else {
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fillStyle = colour;
        ctx.fill();
        ctx.strokeStyle = PAPER;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (picked) {
        markerRing(ctx, [x, y], radius, accent);
        below = radius + 9;
      }
      if (style.dashed) {
        // Undated: a dashed ring, outside the ring that marks the selection.
        ctx.beginPath();
        ctx.arc(x, y, icon ? 25 : 16, 0, Math.PI * 2);
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      shapes.push({ id: f.id, kind: "marker", at: [x, y], radius });
      const title = input.titleOf(f);
      if (title) labels.push({ title, x, y: y + below, picked, opacity: style.opacity });
    }
  }

  plain();

  // Labels above every marker, those of later features first, where there is room.
  const taken: [number, number, number, number][] = [];
  ctx.font = "600 13px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (let i = labels.length - 1; i >= 0; i--) {
    const { title, x, y, picked, opacity } = labels[i]!;
    const half = ctx.measureText(title).width / 2 + 3;
    const box: [number, number, number, number] = [x - half, y, x + half, y + 16];
    const clash = taken.some(
      (t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1],
    );
    if (clash && !picked) continue;
    taken.push(box);
    ctx.globalAlpha = opacity;
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 3;
    ctx.strokeText(title, x, y);
    ctx.fillStyle = INK;
    ctx.fillText(title, x, y);
  }

  plain();

  // Labels written on the map, above everything else, in the order of the file.
  for (const f of features) {
    if (f.kind !== "label") continue;
    // Seen in time, a label fades as a marker does.
    look(f);
    const seen = ctx.globalAlpha;
    for (const at of spotsOf(view, f.at)) {
      // On a globe a label fades as it nears the rim, as the land under it turns away (stage 49).
      ctx.globalAlpha = seen * rimFade(view, at);
      // Tapped and hovered by the box around its words, as a zone is by its outline.
      const box = drawLabel(ctx, f, at, isPicked(f.id) ? accent : null);
      shapes.push({ id: f.id, kind: "zone", points: box, width: 1 });
    }
  }

  plain();

  // Each group's name, once for the group, over its pieces as they are drawn now.
  const kindOf = new Map(features.map((f) => [f.id, f.kind]));
  const markerSpots = shapes.flatMap((s) => (s.kind === "marker" ? [s.at] : []));
  for (const g of input.groupNames ?? []) {
    const mine = shapes.filter((s) => g.members.has(s.id));
    const points = mine.flatMap((s) => (s.kind === "marker" ? [s.at] : s.points));
    const box = boxOf(points);
    if (!box) continue;
    const look = { size: g.size, spacing: g.spacing };
    const width = labelWidth(ctx, g.words, look);
    // Zoomed far out, a small group drops its name rather than cover the map in words.
    if (!nameFits(box[2] - box[0], width)) continue;
    const half = { w: width / 2 + 4, h: g.size * 0.65 };
    let at: Point | null = g.at ? (spotsOf(view, g.at)[0] ?? null) : null;
    if (!at) {
      const auto = autoAnchor(
        mine.flatMap((s) => (s.kind === "zone" && kindOf.get(s.id) === "zone" ? [s.points] : [])),
        mine.flatMap((s): Point[] =>
          s.kind === "marker" ? [s.at] : kindOf.get(s.id) === "zone" ? [] : s.points,
        ),
      );
      if (!auto) continue;
      const above: Point = auto.above ? [auto.at[0], box[1] - half.h - 6] : auto.at;
      at = clearOfMarkers(above, half, markerSpots);
    }
    ctx.globalAlpha = g.opacity;
    const corners = drawLabel(
      ctx,
      {
        id: g.id,
        kind: "label",
        layer: "",
        at: [0, 0],
        entry: null,
        child: null,
        label: g.words,
        size: g.size,
        color: g.colour,
        rotate: g.rotate,
        spacing: g.spacing,
      },
      at,
      g.ring ? accent : null,
    );
    shapes.push({ id: g.id, kind: "zone", points: corners, width: 1 });
  }

  plain();

  // The names of paths and zones, clear of every name and marker written before them.
  if (input.pathNames?.again) {
    const { placed, scale } = input.pathNames.again;
    for (const name of placed) drawName(ctx, name, scale);
  } else if (input.pathNames && !input.moving) {
    writePathNames(ctx, input, features, shapes, taken, colours);
  }

  plain();

  // The selected group: a dashed box around all its pieces, with a tag that names it.
  if (input.groupBox) {
    const { members, tag, faint } = input.groupBox;
    const box = boxOf(
      shapes
        .filter((s) => members.has(s.id))
        .flatMap((s) => (s.kind === "marker" ? [s.at] : s.points)),
    );
    if (box) {
      const [x0, y0, x1, y1] = [box[0] - 10, box[1] - 10, box[2] + 10, box[3] + 10];
      ctx.globalAlpha = faint ? 0.45 : 1;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      ctx.setLineDash([]);
      ctx.font = "600 11px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const w = ctx.measureText(tag).width + 12;
      ctx.fillStyle = accent;
      ctx.fillRect(x0, y0 - 18, w, 17);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(tag, x0 + 6, y0 - 9.5);
    }
  }

  plain();

  // Corner handles of the selected path or zone, and its "+" handles between them; none for a
  // feature in a locked layer, or locked itself, which cannot be changed on the map.
  const locked = lockedWithin(map.layers);
  const chosen = features.find(
    (f) => f.id === input.selected && !locked.has(f.layer) && f.locked !== true,
  );
  const inPoints = input.editing && input.points ? input.points : null;
  if (inPoints) {
    const editingNow = features.filter(
      (f) => inPoints.features.has(f.id) && !locked.has(f.layer) && f.locked !== true && isLined(f),
    );
    const pick = selectColour();
    for (const f of editingNow) {
      if (input.pluses) {
        for (const h of plusHandles(planarSpace(map.space), view, f, input.pluses)) {
          for (const shift of view.repeats()) plus(ctx, [h.screen[0] + shift, h.screen[1]]);
        }
      }
    }
    for (const f of editingNow) {
      const rings = [
        f.points,
        ...((f.kind === "zone" ? f.rings : undefined) ?? []),
      ] as Position[][];
      // All the squares go in two paths, the picked and the rest, each filled and stroked once:
      // a shape of many thousand points is drawn as fast as one of a few (stage 59).
      const rest = new Path2D();
      const on = new Path2D();
      const spaced = spacedOut(view);
      rings.forEach((ring, r) =>
        ring.forEach((p, i) => {
          const s = view.project(p);
          if (!s) return;
          const isOn = inPoints.picked.has(`${f.id}:${r}:${i}`);
          // A square on top of the one before shows nothing new.
          if (!isOn && !spaced(s, 1.5)) return;
          const half = isOn ? 5 : 4;
          for (const shift of view.repeats()) {
            (isOn ? on : rest).rect(s[0] + shift - half, s[1] - half, half * 2, half * 2);
          }
        }),
      );
      ctx.lineWidth = 1.5;
      ctx.fillStyle = PAPER;
      ctx.fill(rest);
      ctx.strokeStyle = INK;
      ctx.stroke(rest);
      ctx.fillStyle = pick;
      ctx.fill(on);
      ctx.strokeStyle = PAPER;
      ctx.stroke(on);
    }
  }
  if (!inPoints && input.editing && chosen && isLined(chosen) && input.pluses) {
    for (const h of plusHandles(planarSpace(map.space), view, chosen, input.pluses)) {
      for (const shift of view.repeats()) plus(ctx, [h.screen[0] + shift, h.screen[1]]);
    }
  }
  if (!inPoints && input.editing && chosen && isLined(chosen)) {
    // The corners, as one path filled and stroked once; a corner too close on the screen to the
    // one drawn before it is left out, as it would only thicken a dark band along a shape of many
    // points. The selected corner is always drawn, over the rest.
    const corners = new Path2D();
    const spaced = spacedOut(view);
    // A thinned run of the corners is enough to choose from: the ones left out lie on the line
    // between those drawn, within a pixel or two of it.
    const shown = detailOf(chosen.points, 2 * unitsPerPixel(view.state));
    for (const p of shown) {
      const s = view.project(p);
      if (!s || !spaced(s, CORNER_SPACING)) continue;
      for (const shift of view.repeats()) {
        corners.moveTo(s[0] + shift + 5, s[1]);
        corners.arc(s[0] + shift, s[1], 5, 0, Math.PI * 2);
      }
    }
    const v = input.selectedVertex;
    const selectedPoint = v === null || v === undefined ? undefined : chosen.points[v];
    const selectedAt: Point | null = selectedPoint ? view.project(selectedPoint) : null;
    ctx.fillStyle = PAPER;
    ctx.fill(corners);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke(corners);
    const at: Point | null = selectedAt;
    if (at) {
      for (const shift of view.repeats()) {
        ctx.beginPath();
        ctx.arc(at[0] + shift, at[1], 7, 0, Math.PI * 2);
        ctx.fillStyle = INK;
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  if (input.sketch && input.sketch.points.length > 0) {
    const { kind, points } = input.sketch;
    ctx.setLineDash(kind === "measure" ? [6, 5] : []);
    const curve = kind !== "measure" && input.sketch.curve === true;
    for (const line of lines(planarSpace(map.space), view, points, kind === "zone", curve)) {
      ctx.beginPath();
      trace(ctx, line);
      ctx.strokeStyle = PAPER;
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const p of points) {
      const s = view.project(p);
      if (!s) continue;
      ctx.beginPath();
      ctx.arc(s[0], s[1], 4, 0, Math.PI * 2);
      ctx.fillStyle = INK;
      ctx.fill();
    }
  }
  // A feature in a locked layer or group is drawn but cannot be found by a tap: what lies under
  // it can.
  const unpickable = input.unpickable;
  if (locked.size === 0 && !unpickable?.size) return shapes;
  const layerOf = new Map(features.map((f) => [f.id, f.layer]));
  return shapes.filter((s) => !locked.has(layerOf.get(s.id) ?? "") && !unpickable?.has(s.id));
}

/** How wide words are written in a label's font, size and spacing. */
export function labelWidth(
  ctx: CanvasRenderingContext2D,
  words: string,
  look: { size: number; spacing: number },
): number {
  ctx.font = labelFont(look.size);
  const letters = [...words];
  const gap = look.spacing * look.size;
  return (
    letters.reduce((sum, l) => sum + ctx.measureText(l).width, 0) +
    gap * Math.max(0, letters.length - 1)
  );
}

/**
 * Places and writes the names of the paths and zones drawn now (stage 42), after the labels, the
 * group names and the markers' names, which they give way to, and says in `pathNames.report` what
 * each did.
 */
function writePathNames(
  ctx: CanvasRenderingContext2D,
  input: OverlayInput,
  features: readonly MapFeature[],
  shapes: readonly DrawnShape[],
  markerNames: readonly Box[],
  colours: ReadonlyMap<string, string>,
): void {
  const { on, report } = input.pathNames!;
  const states = new Map<string, NameState>();
  const candidates: NameCandidate[] = [];
  // A zone in a group that writes its name is named by the group.
  const byGroup = new Set((input.groupNames ?? []).flatMap((g) => [...g.members]));
  const kinds = new Map(features.map((f) => [f.id, f.kind]));
  // Each feature's lines on the screen, gathered once (stage 59): looking them up in every shape
  // for every feature took time in the square of the map's size.
  const linesOf = new Map<string, Point[][]>();
  for (const s of shapes) {
    if (s.kind === "marker") continue;
    const known = linesOf.get(s.id);
    if (known) known.push(s.points);
    else linesOf.set(s.id, [s.points]);
  }
  for (const f of features) {
    if (f.kind !== "path" && f.kind !== "zone") continue;
    const words = input.titleOf(f).trim();
    const opacity = input.presence?.get(f.id)?.opacity ?? 1;
    if (!words) states.set(f.id, "none");
    else if (!on) states.set(f.id, "off");
    else if (f.nameOnMap === false) states.set(f.id, "mine");
    else if (f.kind === "zone" && byGroup.has(f.id)) states.set(f.id, "group");
    // Not there at the year shown (drawn faint while editing): nothing is written.
    else if (opacity < 0.3) states.set(f.id, "away");
    else {
      const paint = paintOf(f, colours.get(f.layer), input.styles ?? []);
      const biome = f.kind === "zone" && biomeById(f.biome, input.biomes?.custom ?? []) !== null;
      candidates.push({
        id: f.id,
        kind: f.kind,
        words,
        look: nameLook(f.kind, letteringOf(f.kind, paint.style, biome)),
        colour: nameColour(paint.colour, biome),
        opacity,
        lines: linesOf.get(f.id) ?? [],
        lineWidth: paint.width,
      });
    }
  }
  // What was written before: the markers and their names, the labels and the group names.
  const taken: Box[] = [...markerNames];
  for (const s of shapes) {
    if (s.kind === "marker") {
      const r = s.radius ?? 7;
      taken.push([s.at[0] - r, s.at[1] - r, s.at[0] + r, s.at[1] + r]);
    } else if (kinds.get(s.id) === "label" || !kinds.has(s.id)) {
      const box = boxOf(s.points);
      if (box) taken.push(box);
    }
  }
  const done = placeNames(ctx, candidates, {
    width: input.view.width,
    height: input.view.height,
    taken,
    selected: input.selected,
  });
  for (const name of done.placed) drawName(ctx, name);
  for (const [id, state] of done.states) states.set(id, state);
  if (report) {
    report.placed = done.placed;
    report.states = states;
  }
}
