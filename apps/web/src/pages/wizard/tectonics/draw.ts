/**
 * Drawing the plates' vectors over the map: boundary lines in a pattern each (so the kinds are told
 * apart without colour), a drift arrow per plate, hot spots and their chains of islands.
 */
import type { PixelPoint, Vec3 } from "../../../wizard/index.ts";
import { BOUNDARY_RGB, HOTSPOT_RGB } from "../../../wizard/render/palettes.ts";
import { type Camera, type MapMode, project, trace } from "../mapDraw.ts";
import type { TectonicsDraw } from "./model.ts";

const css = (c: readonly number[], a = 1): string => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const UNDER = "rgba(10,12,16,0.65)";

/** A line's points on the screen, split where it goes round the back or over the seam. */
function screenRuns(
  points: readonly Vec3[],
  mode: MapMode,
  w: number,
  h: number,
  camera: Camera,
): { p: PixelPoint; v: Vec3 }[][] {
  const runs: { p: PixelPoint; v: Vec3 }[][] = [];
  let cur: { p: PixelPoint; v: Vec3 }[] = [];
  let last: PixelPoint | null = null;
  for (const v of points) {
    const q = project(mode, v, w, h, camera);
    if (!q || (mode === "flat" && last && Math.abs(q.x - last.x) > w / 2)) {
      if (cur.length > 1) runs.push(cur);
      cur = [];
      last = q;
      if (!q) continue;
    }
    cur.push({ p: q, v });
    last = q;
  }
  if (cur.length > 1) runs.push(cur);
  return runs;
}

/** Walks a screen polyline, calling `at` every `step` px with the point and the unit direction there. */
function along(
  run: readonly { p: PixelPoint }[],
  step: number,
  at: (x: number, y: number, dx: number, dy: number) => void,
): void {
  let carry = step / 2;
  for (let i = 1; i < run.length; i++) {
    const a = run[i - 1]!.p;
    const b = run[i]!.p;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-6) continue;
    const dx = (b.x - a.x) / len;
    const dy = (b.y - a.y) / len;
    let d = carry;
    while (d <= len) {
      at(a.x + dx * d, a.y + dy * d, dx, dy);
      d += step;
    }
    carry = d - len;
  }
}

/**
 * A polyline moved sideways by `off` px (to the left of its direction of travel on screen). The
 * direction at a point is taken from its nearest neighbours that are not the same point, so a
 * repeated point does not turn the line to nothing (and a spike out to the side).
 */
function offset(run: readonly { p: PixelPoint }[], off: number): PixelPoint[] {
  const same = (a: PixelPoint, b: PixelPoint) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
  return run.map((_, i) => {
    const here = run[i]!.p;
    let lo = i;
    while (lo > 0 && same(run[lo]!.p, here)) lo--;
    let hi = i;
    while (hi < run.length - 1 && same(run[hi]!.p, here)) hi++;
    const a = run[lo]!.p;
    const b = run[hi]!.p;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-6) return here;
    return { x: here.x - ((b.y - a.y) / len) * off, y: here.y + ((b.x - a.x) / len) * off };
  });
}

function stroke(ctx: CanvasRenderingContext2D, pts: readonly PixelPoint[]): void {
  ctx.beginPath();
  pts.forEach((q, i) => (i === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
  ctx.stroke();
}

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
  // Chains of volcanic islands first, under the boundaries: dots, never dashes.
  ctx.strokeStyle = css(HOTSPOT_RGB, 0.95);
  ctx.setLineDash([unit * 0.1, unit * 4]);
  ctx.lineWidth = unit * 2.4;
  for (const t of d.tracks) trace(ctx, t, mode, w, h, camera);
  ctx.setLineDash([]);
  // The plate whose row is open in the panel: a white band along its edge, centred on the edge (on
  // the boundary line where it runs along one) and drawn before the boundaries, so that they lie
  // over it and keep their own patterns and colours, and the band shows as a halo round them.
  for (const ring of d.outline) {
    for (const run of screenRuns(ring, mode, w, h, camera)) {
      for (const [style, width] of [
        ["rgba(10,12,16,0.7)", unit * 8],
        ["rgba(255,255,255,0.95)", unit * 6],
      ] as const) {
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        stroke(
          ctx,
          run.map((q) => q.p),
        );
      }
    }
  }
  for (const l of d.lines) {
    const runs = screenRuns(l.points, mode, w, h, camera);
    const colour = css(BOUNDARY_RGB[l.kind]);
    for (const run of runs) {
      if (l.kind === "rift") {
        // Two thin lines side by side: the ground pulling apart.
        for (const [style, width] of [
          [UNDER, unit * 3.6],
          [colour, unit * 1.2],
        ] as const) {
          ctx.strokeStyle = style;
          ctx.lineWidth = width;
          stroke(ctx, offset(run, unit * 1.5));
          stroke(ctx, offset(run, -unit * 1.5));
        }
        continue;
      }
      const dashed = l.kind === "transform";
      ctx.strokeStyle = UNDER;
      ctx.lineWidth = unit * (l.kind === "collision" ? 5.2 : 4.2);
      if (dashed) ctx.setLineDash([unit * 6, unit * 4]);
      stroke(
        ctx,
        run.map((r) => r.p),
      );
      ctx.strokeStyle = colour;
      ctx.lineWidth = unit * (l.kind === "collision" ? 3.4 : 2.4);
      stroke(
        ctx,
        run.map((r) => r.p),
      );
      ctx.setLineDash([]);
      if (l.kind === "subduction") {
        // Teeth on the side of the plate that stays on top, pointing the way the other one dives.
        ctx.fillStyle = colour;
        along(run, unit * 14, (x, y, dx, dy) => {
          // Left of the direction of travel is (dy, -dx) on a screen whose y runs down.
          const sx = l.side > 0 ? dy : -dy;
          const sy = l.side > 0 ? -dx : dx;
          const base = unit * 3.2;
          ctx.beginPath();
          ctx.moveTo(x - dx * base, y - dy * base);
          ctx.lineTo(x + dx * base, y + dy * base);
          ctx.lineTo(x + sx * unit * 5, y + sy * unit * 5);
          ctx.closePath();
          ctx.fill();
        });
      } else if (l.kind === "collision") {
        ctx.strokeStyle = colour;
        ctx.lineWidth = unit * 1.4;
        along(run, unit * 10, (x, y, dx, dy) => {
          ctx.beginPath();
          ctx.moveTo(x + dy * unit * 4, y - dx * unit * 4);
          ctx.lineTo(x - dy * unit * 4, y + dx * unit * 4);
          ctx.stroke();
        });
      }
    }
  }
  for (const a of d.arrows) {
    const from = project(mode, a.position, w, h, camera);
    if (!from) continue;
    const tip = project(
      mode,
      [
        a.position[0] + a.direction[0] * 0.05,
        a.position[1] + a.direction[1] * 0.05,
        a.position[2] + a.direction[2] * 0.05,
      ],
      w,
      h,
      camera,
    );
    if (!tip) continue;
    // Whatever the zoom, the shaft is 28 to 60 px long: longer for a faster plate.
    const px = unit * (28 + 32 * Math.min(1, a.speed / 12));
    const dx = tip.x - from.x;
    const dy = tip.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const end = { x: from.x + (dx / len) * px, y: from.y + (dy / len) * px };
    arrow(ctx, from, end, unit);
    if (a.share > 0.05) {
      ctx.font = `600 ${unit * 11}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = unit * 3;
      ctx.strokeStyle = "rgba(10,12,16,0.85)";
      ctx.fillStyle = "#fff";
      const text = `${a.speed.toFixed(a.speed < 10 ? 1 : 0)} cm/yr`;
      const tx = from.x - (dx / len) * unit * 4 + 0;
      const ty = from.y + unit * 12;
      ctx.strokeText(text, tx, ty);
      ctx.fillText(text, tx, ty);
    }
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
  const head = unit * 9;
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
