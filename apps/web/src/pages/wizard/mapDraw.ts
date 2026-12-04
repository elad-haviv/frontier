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
  detail = false,
): PixelBuffer {
  const buf = bufferFor(slot, w, h);
  if (mode === "globe") renderGlobe(buf, grid, colours, camera.globe, { smooth, detail });
  else renderFlat(buf, grid, colours, camera.flat, { smooth, detail });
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

// ---- The travel tool and the regions, over the map ---------------------------------------------------

/** What the map draws for the travel tool, the regions of the surface and the area being picked. */
export interface TravelDraw {
  /** The route, from the first point to the last. */
  route: Vec3[] | null;
  mode: "foot" | "horse" | "ship" | "magic";
  a: Vec3 | null;
  b: Vec3 | null;
  /** Regions to outline on the surface, with their names. */
  regions: { id: string; name: string; ring: Vec3[]; selected: boolean }[];
  /** The area being picked for a new region, as a ring. */
  draft: Vec3[] | null;
}

export const NO_TRAVEL: TravelDraw = {
  route: null,
  mode: "foot",
  a: null,
  b: null,
  regions: [],
  draft: null,
};

/** A click on the map that sets a point (an end of the travel tool, the middle of a new region). */
export interface MapPick {
  on: boolean;
  onPick: (at: Vec3) => void;
  /** What the bar over the map says while picking ("Tap the map to set From"). */
  label?: string | undefined;
  /** Ends picking (the bar's Cancel button and the Escape key). */
  onCancel?: (() => void) | undefined;
}

function endMarker(
  ctx: CanvasRenderingContext2D,
  at: PixelPoint,
  letter: string,
  colour: string,
  unit: number,
  radius = 9,
): void {
  ctx.beginPath();
  ctx.arc(at.x, at.y, radius * unit, 0, Math.PI * 2);
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.lineWidth = 2 * unit;
  ctx.strokeStyle = "rgba(255,255,255,0.95)";
  ctx.stroke();
  ctx.fillStyle = "#fff";
  if (radius >= 7) {
    ctx.font = `700 ${11 * unit}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(letter, at.x, at.y + 0.5 * unit);
  }
}

/** Draws the regions' outlines, the area being picked, the route and its two ends. */
export function drawTravel(
  ctx: CanvasRenderingContext2D,
  mode: MapMode,
  w: number,
  h: number,
  camera: Camera,
  draw: TravelDraw,
  unit: number,
): void {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const r of draw.regions) {
    const ring = [...r.ring, r.ring[0]!];
    ctx.setLineDash([6 * unit, 4 * unit]);
    ctx.strokeStyle = "rgba(10,14,20,0.8)";
    ctx.lineWidth = 3.5 * unit;
    trace(ctx, ring, mode, w, h, camera);
    ctx.strokeStyle = r.selected ? "rgba(255,214,102,1)" : "rgba(255,255,255,0.92)";
    ctx.lineWidth = 1.8 * unit;
    trace(ctx, ring, mode, w, h, camera);
    ctx.setLineDash([]);
    const top = project(mode, r.ring[Math.floor(r.ring.length * 0.875)]!, w, h, camera);
    if (top && top.x > 0 && top.y > 0 && top.x < w && top.y < h) {
      ctx.font = `600 ${11 * unit}px system-ui, sans-serif`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      const tw = ctx.measureText(r.name).width;
      ctx.fillStyle = "rgba(14,18,26,0.82)";
      ctx.fillRect(top.x + 3 * unit, top.y + 3 * unit, tw + 8 * unit, 15 * unit);
      ctx.fillStyle = r.selected ? "#ffd666" : "#fff";
      ctx.fillText(r.name, top.x + 7 * unit, top.y + 5 * unit);
    }
  }
  if (draw.draft) {
    const ring = [...draw.draft, draw.draft[0]!];
    ctx.setLineDash([5 * unit, 4 * unit]);
    ctx.strokeStyle = "rgba(10,14,20,0.85)";
    ctx.lineWidth = 4 * unit;
    trace(ctx, ring, mode, w, h, camera);
    ctx.strokeStyle = "rgba(120,220,255,1)";
    ctx.lineWidth = 2.2 * unit;
    trace(ctx, ring, mode, w, h, camera);
    ctx.setLineDash([]);
  }
  if (draw.route && draw.route.length > 1) {
    ctx.strokeStyle = "rgba(10,14,20,0.85)";
    ctx.lineWidth = 6 * unit;
    ctx.setLineDash([]);
    trace(ctx, draw.route, mode, w, h, camera);
    ctx.strokeStyle =
      draw.mode === "ship"
        ? "rgba(140,210,255,1)"
        : draw.mode === "magic"
          ? "rgba(224,170,255,1)"
          : "rgba(255,226,120,1)";
    ctx.lineWidth = 3 * unit;
    ctx.setLineDash(
      draw.mode === "ship"
        ? [9 * unit, 5 * unit]
        : draw.mode === "magic"
          ? [2 * unit, 6 * unit]
          : [],
    );
    trace(ctx, draw.route, mode, w, h, camera);
    ctx.setLineDash([]);
  }
  // The markers shrink when the ends are close on the screen, so they never hide the line between them.
  const qa = draw.a ? project(mode, draw.a, w, h, camera) : null;
  const qb = draw.b ? project(mode, draw.b, w, h, camera) : null;
  const apart = qa && qb ? Math.hypot(qa.x - qb.x, qa.y - qb.y) / unit : Infinity;
  const radius = Math.max(3.5, Math.min(9, apart / 4));
  for (const [q, letter, colour] of [
    [qa, "A", "#2b8a57"],
    [qb, "B", "#c2410c"],
  ] as const) {
    if (q && q.x > -20 && q.y > -20 && q.x < w + 20 && q.y < h + 20)
      endMarker(ctx, q, letter, colour, unit, radius);
  }
  ctx.restore();
}
