/**
 * What the Civilisations layer draws over the map: borders, the names of states (or cultures or
 * religions), routes, the outline of a picked territory and the picked event. Plain data in, canvas
 * calls out; the page decides what to draw (see `useCiv.ts`).
 */
import { type Vec3, flatScale, globeRadius } from "../../../wizard/index.ts";
import { type Camera, type MapMode, project, trace } from "../mapDraw.ts";
import { type LabelBox, accentColour, chooseLabels } from "../features/mapPins.ts";

export interface CivLabel {
  id: string;
  text: string;
  position: Vec3;
  /** 0 is written first; names that would overlap a better one are left out. */
  rank: number;
  /** The territory's area on the unit sphere: a name wider than the land it is for is left out. */
  area: number;
}

export interface CivRoute {
  id: string;
  kind: "road" | "sea-lane" | "portal";
  cls: "main" | "secondary" | "path";
  points: Vec3[];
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
}

export const NO_CIV: CivDraw = { borders: [], labels: [], routes: [], outline: [], event: null };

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
  haloFor: "dark" | "light" = "dark",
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

  // Names, best first, none over another.
  ctx.font = `700 ${Math.round(11 * unit)}px system-ui, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const boxes: LabelBox[] = [];
  const spots = new Map<string, { x: number; y: number; text: string }>();
  // How many pixels a radian of the sphere is, to tell whether a name fits the land it names.
  const pixelsPerRadian =
    mode === "globe" ? globeRadius(w, h, camera.globe) : flatScale(w, h, camera.flat);
  for (const l of civ.labels) {
    const q = project(mode, l.position, w, h, camera);
    if (!q || q.x < 0 || q.y < 0 || q.x > w || q.y > h) continue;
    const width = ctx.measureText(l.text).width + 6 * unit;
    // Seen from afar a state is smaller than its name: the name waits for a zoom.
    if (width > 1.7 * Math.sqrt(l.area) * pixelsPerRadian) continue;
    const height = 14 * unit;
    spots.set(l.id, { x: q.x, y: q.y, text: l.text });
    boxes.push({
      id: l.id,
      x: q.x - width / 2,
      y: q.y - height / 2,
      w: width,
      h: height,
      rank: l.rank,
    });
  }
  const chosen = chooseLabels(boxes, 1);
  for (const id of chosen) {
    const t = spots.get(id)!;
    ctx.lineWidth = 3.5 * unit;
    ctx.strokeStyle = "rgba(14,12,10,0.82)";
    ctx.strokeText(t.text, t.x, t.y);
    ctx.fillStyle = "#fbf6ea";
    ctx.fillText(t.text, t.x, t.y);
  }

  // The picked event, with its title beside it.
  if (civ.event) {
    const q = project(mode, civ.event.position, w, h, camera);
    if (q && q.x >= 0 && q.y >= 0 && q.x <= w && q.y <= h) {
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
      // The title goes above the marker, clear of the place's own name beside it.
      ctx.textAlign = "center";
      const title =
        civ.event.title.length > 46 ? `${civ.event.title.slice(0, 45)}…` : civ.event.title;
      ctx.lineWidth = 3.5 * unit;
      ctx.strokeStyle = "rgba(14,12,10,0.85)";
      ctx.strokeText(title, q.x, q.y - 17 * unit);
      ctx.fillStyle = "#fbf6ea";
      ctx.fillText(title, q.x, q.y - 17 * unit);
    }
  }
  ctx.restore();
  return boxes.filter((b) => chosen.has(b.id));
}
