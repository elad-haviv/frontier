/**
 * Draws the map's live canvas, `.map-live`, above the features: the halo of what the pointer is
 * over, and while drawing, the line from the last point to the pointer. It is redrawn on its own
 * as the pointer moves, so hovering never redraws every feature.
 */
import type { Point } from "@frontier/geo";
import { casingOf, selectionOf } from "./mapStyles.ts";
import { type DrawnShape, markerRing, PATH_WIDTH, selectColour, ZONE_EDGE } from "./overlay.ts";

export interface LiveInput {
  width: number;
  height: number;
  /** The hovered feature's shapes as the overlay drew them (one per repeat), or none. */
  shapes: DrawnShape[];
  /** A hovered corner of the selected feature, on the screen. */
  corner?: Point | null;
  /**
   * The rubber band while drawing: the line the next click would make, and for a zone, fainter,
   * the side that would close it back to the first point.
   */
  band?: { line: Point[][]; closing: Point[][] } | null;
  /** Where the point being placed snaps to: a corner (a diamond) or an edge (a ring). */
  snap?: { screen: Point; kind: "corner" | "edge" } | null;
  /**
   * What a zone tool would make (stage 55), shown while the pointer is over its button: the new
   * outlines (each a ring, or a path's line), and what would go away, greyed.
   */
  preview?: { rings: Point[][]; lines: Point[][]; gone: Point[][] } | null;
  /** The box or loop being drawn to pick by (stage 54): a box's two corners, or a loop's points. */
  marquee?: { shape: "box" | "lasso"; points: Point[]; open?: boolean } | null;
  /**
   * The magnetic lasso (stage 71): the points laid down (small squares), and on a desktop the ring
   * round the pointer within which it looks for an edge.
   */
  magnetic?: { anchors: Point[]; reach: { at: Point; r: number } | null } | null;
  /**
   * The loupe over a finger (stage 71, phone): the picture under the finger, larger, with the line
   * drawn over it, in a circle above the finger so the finger does not hide it.
   */
  loupe?: {
    at: Point;
    image: CanvasImageSource;
    sx: number;
    sy: number;
    sw: number;
    sh: number;
    r: number;
    zoom: number;
  } | null;
}

/** The magnetic lasso's points and reach ring (stage 71). */
function drawMagnetic(ctx: CanvasRenderingContext2D, m: NonNullable<LiveInput["magnetic"]>): void {
  ctx.save();
  if (m.reach) {
    ctx.beginPath();
    ctx.arc(m.reach.at[0], m.reach.at[1], m.reach.r, 0, Math.PI * 2);
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const [x, y] of m.anchors) {
    ctx.fillStyle = PAPER;
    ctx.fillRect(x - 4.5, y - 4.5, 9, 9);
    ctx.fillStyle = INK;
    ctx.fillRect(x - 3, y - 3, 6, 6);
  }
  ctx.restore();
}

/** Where the loupe's circle sits: above the finger, or below it near the top. */
export function loupeCentre(at: Point, r: number, width: number): Point {
  const x = Math.max(r + 6, Math.min(width - r - 6, at[0]));
  const y = at[1] - 2 * r - 10 < 6 ? at[1] + 2 * r + 10 : at[1] - 2 * r - 10;
  return [x, y];
}

/** The loupe: the picture under the finger, larger, with the band over it (stage 71). */
function drawLoupe(
  ctx: CanvasRenderingContext2D,
  l: NonNullable<LiveInput["loupe"]>,
  band: LiveInput["band"],
  width: number,
): void {
  const [cx, cy] = loupeCentre(l.at, l.r, width);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, l.r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = PAPER;
  ctx.fill();
  ctx.clip();
  try {
    ctx.drawImage(l.image, l.sx, l.sy, l.sw, l.sh, cx - l.r, cy - l.r, 2 * l.r, 2 * l.r);
  } catch {
    // An image that cannot be drawn leaves the loupe plain.
  }
  if (band) {
    const near = (lines: Point[][]) =>
      lines.map((line) =>
        line.map(([x, y]): Point => [cx + (x - l.at[0]) * l.zoom, cy + (y - l.at[1]) * l.zoom]),
      );
    drawBand(ctx, near(band.line), 0.9);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, l.r, 0, Math.PI * 2);
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 6, cy);
  ctx.lineTo(cx + 6, cy);
  ctx.moveTo(cx, cy - 6);
  ctx.lineTo(cx, cy + 6);
  ctx.strokeStyle = INK;
  ctx.stroke();
}

/** A zone tool's result: what goes greyed, the new shape dashed in the selection's colour. */
function drawPreview(ctx: CanvasRenderingContext2D, p: NonNullable<LiveInput["preview"]>): void {
  const colour = selectColour();
  ctx.save();
  if (p.gone.length > 0) {
    ctx.beginPath();
    for (const ring of p.gone) {
      trace(ctx, ring);
      ctx.closePath();
    }
    ctx.fillStyle = "rgba(120, 120, 120, 0.45)";
    ctx.fill("evenodd");
  }
  if (p.rings.length > 0) {
    ctx.beginPath();
    for (const ring of p.rings) {
      trace(ctx, ring);
      ctx.closePath();
    }
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = colour;
    ctx.fill("evenodd");
    ctx.globalAlpha = 1;
  }
  ctx.setLineDash([7, 4]);
  for (const line of [...p.rings.map((r) => [...r, r[0]!]), ...p.lines]) {
    trace(ctx, line);
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  ctx.restore();
}

/** The box or loop that picks: a dashed edge in the selection's colour, faintly filled. */
function drawMarquee(ctx: CanvasRenderingContext2D, m: NonNullable<LiveInput["marquee"]>): void {
  const ring =
    m.shape === "box" && m.points.length === 2
      ? (() => {
          const [[x0, y0], [x1, y1]] = m.points as [Point, Point];
          return [
            [x0, y0],
            [x1, y0],
            [x1, y1],
            [x0, y1],
          ] as Point[];
        })()
      : m.points;
  if (ring.length < 2) return;
  trace(ctx, ring);
  if (m.open) {
    // A freehand path (stage 71) is a line, not a loop.
    drawBand(ctx, [ring], 0.85);
    return;
  }
  ctx.closePath();
  const colour = selectColour();
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

/** The mark of a snap, in the selection's colour so it reads over any picture. */
function drawSnap(ctx: CanvasRenderingContext2D, snap: NonNullable<LiveInput["snap"]>): void {
  const [x, y] = snap.screen;
  const r = 7;
  ctx.beginPath();
  if (snap.kind === "corner") {
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
  } else {
    ctx.arc(x, y, r - 1, 0, Math.PI * 2);
  }
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = selectColour();
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

const INK = "#2a2420";
const PAPER = "#fbf7f0";

/** The band in the look of the sketch it continues: ink on a paper casing. */
function drawBand(ctx: CanvasRenderingContext2D, lines: Point[][], strength: number): void {
  ctx.globalAlpha = strength;
  for (const line of lines) {
    trace(ctx, line);
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function trace(ctx: CanvasRenderingContext2D, points: Point[]): void {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
}

/**
 * The hover halo: the selection's look at half strength, sized from the line's own width. A
 * path's halo is cut away where its line and casing are, so it lies beside the line rather than
 * over it.
 */
export function drawLive(ctx: CanvasRenderingContext2D, input: LiveInput): void {
  const ratio = window.devicePixelRatio || 1;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, input.width, input.height);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (input.band) {
    drawBand(ctx, input.band.closing, 0.4);
    drawBand(ctx, input.band.line, 0.85);
  }
  if (input.snap) drawSnap(ctx, input.snap);
  if (input.marquee) drawMarquee(ctx, input.marquee);
  if (input.magnetic) drawMagnetic(ctx, input.magnetic);
  if (input.loupe) drawLoupe(ctx, input.loupe, input.band, input.width);
  if (input.preview) drawPreview(ctx, input.preview);
  if (input.shapes.length === 0 && !input.corner) return;
  const colour = selectColour();
  ctx.globalAlpha = 0.5;
  for (const s of input.shapes) {
    if (s.kind === "marker") {
      markerRing(ctx, s.at, s.radius ?? 7, colour);
    } else if (s.kind === "path") {
      trace(ctx, s.points);
      ctx.strokeStyle = colour;
      const width = s.width ?? PATH_WIDTH;
      ctx.lineWidth = selectionOf("path", width);
      ctx.stroke();
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "destination-out";
      ctx.lineWidth = casingOf(width);
      ctx.stroke();
      ctx.restore();
    } else {
      trace(ctx, s.points);
      ctx.strokeStyle = colour;
      ctx.lineWidth = selectionOf("zone", s.width ?? ZONE_EDGE);
      ctx.stroke();
    }
  }
  if (input.corner) {
    ctx.beginPath();
    ctx.arc(input.corner[0], input.corner[1], 10, 0, Math.PI * 2);
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
