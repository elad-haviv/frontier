/**
 * The places of the world drawn on the map, and what the map tells the features panel about
 * clicks: the pure part, with no React. `MapView` calls `drawPins` after the overlays and hands
 * its pointer events to the handlers in `MapPins`.
 */
import type { Vec3 } from "../../../wizard/index.ts";
import { type Camera, type MapMode, type Marker, project } from "../mapDraw.ts";

export interface PinPoint {
  id: string;
  kind: string;
  position: Vec3;
  /** What the pointer shows when it is on the pin. */
  label: string;
  /** The place has a name: it is written beside the pin. */
  named: boolean;
  user: boolean;
  locked: boolean;
  /** A point the author may drag (not a line, not locked). */
  movable: boolean;
}

/** What the page gives the map to draw and to tell about clicks. */
export interface MapPins {
  points: readonly PinPoint[];
  selected: string | null;
  /** The next click on empty map adds a place. */
  placing: boolean;
  /** A request to turn the map to a place; a new `seq` is a new request. */
  fly: { seq: number; position: Vec3 } | null;
  /** A click: the pin under the pointer, or null on the bare map. */
  onPick: (id: string | null) => void;
  /** A click on the bare map while placing. */
  onPlace: (at: Vec3) => void;
  /** The selected pin was dragged somewhere else. */
  onMove: (id: string, to: Vec3) => void;
}

const COLOURS: Record<string, string> = {
  settlement: "#e8a35c",
  landmark: "#f2d28a",
  custom: "#f2d28a",
};
const colourOf = (kind: string): string => COLOURS[kind] ?? "#9ad1a0";

/** How near the pointer must be to a pin to pick it, in CSS pixels. */
export const PICK_REACH = 12;

/** The pin nearest the point (x, y), within reach. */
export function nearestPin(markers: readonly Marker[], x: number, y: number): Marker | null {
  let best: Marker | null = null;
  let bestD = PICK_REACH * PICK_REACH;
  for (const m of markers) {
    const d = (m.x - x) ** 2 + (m.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = m;
    }
  }
  return best;
}

/**
 * Draws the pins (the selected one with a ring, a dragged one at `drag`'s place) and returns where
 * each is, in the canvas' own pixels, for hit testing.
 */
export function drawPins(
  ctx: CanvasRenderingContext2D,
  mode: MapMode,
  w: number,
  h: number,
  camera: Camera,
  pins: Pick<MapPins, "points" | "selected">,
  unit: number,
  drag: { id: string; position: Vec3 } | null,
): Marker[] {
  const out: Marker[] = [];
  ctx.save();
  ctx.font = `${Math.round(11 * unit)}px system-ui, sans-serif`;
  ctx.textBaseline = "middle";
  for (const p of pins.points) {
    const at = drag && drag.id === p.id ? drag.position : p.position;
    const q = project(mode, at, w, h, camera);
    if (!q || q.x < 0 || q.y < 0 || q.x > w || q.y > h) continue;
    out.push({ id: p.id, kind: p.kind, x: q.x, y: q.y, label: p.label });
    const selected = pins.selected === p.id;
    ctx.beginPath();
    if (p.kind === "settlement") ctx.rect(q.x - 3 * unit, q.y - 3 * unit, 6 * unit, 6 * unit);
    else ctx.arc(q.x, q.y, 3 * unit, 0, Math.PI * 2);
    ctx.fillStyle = colourOf(p.kind);
    ctx.fill();
    ctx.lineWidth = unit;
    ctx.strokeStyle = p.locked ? "rgba(255,255,255,0.95)" : "rgba(10,14,20,0.85)";
    ctx.stroke();
    if (selected) {
      ctx.beginPath();
      ctx.arc(q.x, q.y, 7.5 * unit, 0, Math.PI * 2);
      ctx.lineWidth = 2 * unit;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
      ctx.lineWidth = unit;
      ctx.strokeStyle = "rgba(10,14,20,0.9)";
      ctx.stroke();
    }
    if (p.named || selected) {
      const text = p.named ? p.label : "";
      if (text) {
        ctx.lineWidth = 3 * unit;
        ctx.strokeStyle = "rgba(10,14,20,0.85)";
        ctx.strokeText(text, q.x + 6 * unit, q.y);
        ctx.fillStyle = "#f4f1ea";
        ctx.fillText(text, q.x + 6 * unit, q.y);
      }
    }
  }
  ctx.restore();
  return out;
}

/** Where a map should look to show a place: the globe's centre, or the flat map's. */
export function lookAt(camera: Camera, at: Vec3): void {
  const lat = Math.asin(Math.max(-1, Math.min(1, at[1])));
  const lon = Math.atan2(at[0], at[2]);
  camera.globe.lat = Math.max(-1.45, Math.min(1.45, lat));
  camera.globe.lon = lon;
  camera.flat.centreLat = Math.max(-1.4, Math.min(1.4, lat));
  camera.flat.centreLon = lon;
}
