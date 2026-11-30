/**
 * Drawing the world onto a 2D canvas: the coloured cells through the pure renderers, then the
 * vector overlays (graticule, rivers, wind arrows, feature points) on top. Everything here takes
 * the canvas context and plain data, so the React component only decides what to draw and when.
 */
import {
  type Feature,
  type FlatView,
  type GlobeCamera,
  type Grid,
  type PixelBuffer,
  type PixelPoint,
  type RenderWorld,
  type Vec3,
  featurePoints,
  graticule,
  makeBuffer,
  projectFlat,
  projectGlobe,
  renderFlat,
  renderGlobe,
  riverPolylines,
  windArrows,
  windOf,
} from "../../wizard/index.ts";

export type MapMode = "globe" | "flat";

export interface Camera {
  globe: GlobeCamera;
  flat: FlatView;
}

export const INITIAL_CAMERA: Camera = {
  globe: { lon: 0.3, lat: 0.25, zoom: 1 },
  flat: { centreLon: 0, centreLat: 0, zoom: 1 },
};

export interface Overlays {
  rivers: boolean;
  wind: boolean;
  graticule: boolean;
  features: boolean;
  /** Roads, sea lanes and gates (the Civilisations stage's routes). */
  routes: boolean;
}

/** The feature kinds that get a marker. Rivers are lines and have their own overlay. */
export const MARKED_KINDS = ["peak", "lake"] as const;

const buffers = new Map<string, PixelBuffer>();
/** A picture buffer of this size, kept and reused so dragging does not allocate every frame. */
function bufferFor(slot: string, w: number, h: number): PixelBuffer {
  const key = `${slot}:${w}x${h}`;
  let b = buffers.get(key);
  if (!b) {
    for (const k of buffers.keys()) if (k.startsWith(`${slot}:`)) buffers.delete(k);
    b = makeBuffer(w, h);
    buffers.set(key, b);
  }
  return b;
}

export function paintCells(
  slot: string,
  mode: MapMode,
  w: number,
  h: number,
  grid: Grid,
  colours: Uint8ClampedArray,
  camera: Camera,
  smooth: boolean,
): PixelBuffer {
  const buf = bufferFor(slot, w, h);
  if (mode === "globe") renderGlobe(buf, grid, colours, camera.globe, { smooth });
  else renderFlat(buf, grid, colours, camera.flat, { smooth });
  return buf;
}

/** Puts `right`'s pixels from column `from` onward over `left`'s, for the before/after split. */
export function splitBuffers(left: PixelBuffer, right: PixelBuffer, from: number): PixelBuffer {
  const out = bufferFor("split", left.width, left.height);
  out.data.set(left.data);
  const x0 = Math.max(0, Math.min(left.width, Math.round(from)));
  for (let y = 0; y < left.height; y++) {
    const a = (y * left.width + x0) * 4;
    const b = (y + 1) * left.width * 4;
    out.data.set(right.data.subarray(a, b), a);
  }
  return out;
}

export function project(
  mode: MapMode,
  v: Vec3,
  w: number,
  h: number,
  camera: Camera,
): PixelPoint | null {
  return mode === "globe" ? projectGlobe(v, w, h, camera.globe) : projectFlat(v, w, h, camera.flat);
}

/** Draws a path of world points, lifting the pen where the line goes round the back or over the seam. */
export function trace(
  ctx: CanvasRenderingContext2D,
  points: readonly Vec3[],
  mode: MapMode,
  w: number,
  h: number,
  camera: Camera,
): void {
  let pen = false;
  let last: PixelPoint | null = null;
  ctx.beginPath();
  for (const p of points) {
    const q = project(mode, p, w, h, camera);
    if (!q || (mode === "flat" && last && Math.abs(q.x - last.x) > w / 2)) {
      pen = false;
      last = q;
      continue;
    }
    if (pen) ctx.lineTo(q.x, q.y);
    else ctx.moveTo(q.x, q.y);
    pen = true;
    last = q;
  }
  ctx.stroke();
}

export interface Marker {
  id: string;
  kind: string;
  x: number;
  y: number;
  label: string;
}

/** The text a feature shows when the pointer is on it. */
export function featureLabel(kind: string, props: Record<string, unknown>, name?: string): string {
  const base = kind.charAt(0).toUpperCase() + kind.slice(1);
  const bits: string[] = [];
  if (typeof props["heightM"] === "number") bits.push(`${props["heightM"].toLocaleString()} m`);
  if (typeof props["areaKm2"] === "number") bits.push(`${props["areaKm2"].toLocaleString()} km²`);
  if (props["salt"] === true) bits.push("salt");
  const detail = bits.length ? `, ${bits.join(", ")}` : "";
  return name ? `${name} (${kind}${detail})` : `${base}${detail}`;
}

export interface OverlayInput {
  world: RenderWorld;
  features: readonly Feature[];
  overlays: Overlays;
  month: number | "year";
  forceWind: boolean;
  meta: Record<string, { name?: string | undefined }>;
}

/** Draws the overlays and returns where each feature marker is, for hovering. */
export function drawOverlays(
  ctx: CanvasRenderingContext2D,
  mode: MapMode,
  w: number,
  h: number,
  camera: Camera,
  input: OverlayInput,
  unit: number,
): Marker[] {
  const { overlays, world, features } = input;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (overlays.graticule) {
    for (const line of graticule(30)) {
      ctx.strokeStyle = line.major ? "rgba(255,255,255,0.5)" : "rgba(255,255,255,0.22)";
      ctx.lineWidth = unit;
      trace(ctx, line.points, mode, w, h, camera);
    }
  }
  if (overlays.rivers) {
    ctx.strokeStyle = "rgba(120,190,240,0.95)";
    for (const r of riverPolylines(features)) {
      ctx.lineWidth = unit * (1 + Math.min(2.5, Math.log10(1 + r.flow) * 0.5));
      trace(ctx, r.points, mode, w, h, camera);
    }
  }
  if (overlays.wind || input.forceWind) {
    const wind = windOf(world, input.month);
    if (wind) {
      ctx.strokeStyle = "rgba(255,255,255,0.8)";
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.lineWidth = unit * 1.2;
      const spacing = mode === "globe" ? 12 : 10;
      for (const a of windArrows(world.grid, wind.u, wind.v, spacing)) {
        if (a.speed < 0.5) continue;
        const from = project(mode, a.position, w, h, camera);
        if (!from) continue;
        const len = 0.05 * Math.min(1, 0.3 + a.speed / 12);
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
        const dx = tip.x - from.x;
        const dy = tip.y - from.y;
        const d = Math.hypot(dx, dy);
        if (d < 2 || d > w / 3) continue;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(tip.x, tip.y);
        const head = Math.min(6 * unit, d * 0.5);
        const ang = Math.atan2(dy, dx);
        ctx.moveTo(tip.x, tip.y);
        ctx.lineTo(tip.x - head * Math.cos(ang - 0.5), tip.y - head * Math.sin(ang - 0.5));
        ctx.moveTo(tip.x, tip.y);
        ctx.lineTo(tip.x - head * Math.cos(ang + 0.5), tip.y - head * Math.sin(ang + 0.5));
        ctx.stroke();
      }
    }
  }
  const markers: Marker[] = [];
  if (overlays.features) {
    for (const p of featurePoints(features, MARKED_KINDS)) {
      const q = project(mode, p.position, w, h, camera);
      if (!q || q.x < 0 || q.y < 0 || q.x > w || q.y > h) continue;
      markers.push({
        id: p.id,
        kind: p.kind,
        x: q.x,
        y: q.y,
        label: featureLabel(p.kind, p.props, input.meta[p.id]?.name),
      });
      ctx.beginPath();
      ctx.arc(q.x, q.y, 2.8 * unit, 0, Math.PI * 2);
      ctx.fillStyle = p.kind === "peak" ? "rgba(255,255,255,0.95)" : "rgba(255,220,140,0.95)";
      ctx.fill();
      ctx.lineWidth = unit;
      ctx.strokeStyle = "rgba(10,14,20,0.8)";
      ctx.stroke();
    }
  }
  ctx.restore();
  return markers;
}
