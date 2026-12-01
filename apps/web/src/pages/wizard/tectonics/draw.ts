/** Drawing the plates' vectors over the map: boundary lines, a motion arrow per plate, hotspots and their island chains. */
import type { PixelPoint } from "../../../wizard/index.ts";
import { BOUNDARY_RGB, HOTSPOT_RGB } from "../../../wizard/render/palettes.ts";
import { type Camera, type MapMode, project, trace } from "../mapDraw.ts";
import type { TectonicsDraw } from "./model.ts";

const css = (c: readonly number[], a = 1): string => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export function drawTectonics(
  ctx: CanvasRenderingContext2D,
  mode: MapMode,
  w: number,
  h: number,
  camera: Camera,
  d: TectonicsDraw,
  unit: number,
): void {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // Island chains first, under the boundaries.
  ctx.strokeStyle = css(HOTSPOT_RGB, 0.9);
  ctx.setLineDash([unit * 3, unit * 3]);
  ctx.lineWidth = unit * 1.6;
  for (const t of d.tracks) trace(ctx, t, mode, w, h, camera);
  ctx.setLineDash([]);
  for (const l of d.lines) {
    // A dark edge under the colour, so a line reads on every layer.
    ctx.strokeStyle = "rgba(10,12,16,0.65)";
    ctx.lineWidth = unit * 4.2;
    trace(ctx, l.points, mode, w, h, camera);
    ctx.strokeStyle = css(BOUNDARY_RGB[l.kind]);
    ctx.lineWidth = unit * 2.4;
    if (l.kind === "transform") ctx.setLineDash([unit * 5, unit * 3]);
    trace(ctx, l.points, mode, w, h, camera);
    ctx.setLineDash([]);
  }
  for (const a of d.arrows) {
    const from = project(mode, a.position, w, h, camera);
    if (!from) continue;
    const len = 0.05 * Math.min(1.6, 0.35 + a.speed / 6);
    const tip = project(
      mode,
      [
        a.position[0] + a.direction[0] * len,
        a.position[1] + a.direction[1] * len,
        a.position[2] + a.direction[2] * len,
      ],
      w,
      h,
      camera,
    );
    if (!tip) continue;
    arrow(ctx, from, tip, unit);
  }
  for (const p of d.hotspots) {
    const q = project(mode, p, w, h, camera);
    if (!q) continue;
    ctx.beginPath();
    ctx.arc(q.x, q.y, unit * 5, 0, Math.PI * 2);
    ctx.fillStyle = css(HOTSPOT_RGB, 0.95);
    ctx.fill();
    ctx.lineWidth = unit * 1.6;
    ctx.strokeStyle = "rgba(10,12,16,0.85)";
    ctx.stroke();
  }
  ctx.restore();
}

function arrow(ctx: CanvasRenderingContext2D, a: PixelPoint, b: PixelPoint, unit: number): void {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const head = unit * 6;
  for (const [style, width] of [
    ["rgba(10,12,16,0.8)", unit * 4.6],
    ["rgba(255,255,255,0.95)", unit * 2.4],
  ] as const) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x - head * Math.cos(ang - 0.45), b.y - head * Math.sin(ang - 0.45));
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - head * Math.cos(ang + 0.45), b.y - head * Math.sin(ang + 0.45));
    ctx.stroke();
  }
}
