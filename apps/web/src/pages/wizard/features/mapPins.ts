/**
 * The places of the world drawn on the map, and what the map tells the features panel about
 * clicks: the pure part, with no React. `MapView` calls `drawPins` after the overlays and hands
 * its pointer events to the handlers in `MapPins`.
 */
import type { Vec3 } from "../../../wizard/index.ts";
import { DEPOSIT_KINDS } from "../../../wizard/stages/resources.ts";
import { placeIcons } from "../../../wizard/markers/place.ts";
import {
  PLACE_KINDS,
  PLACE_WORDS,
  type PlaceKind,
  iconRank,
} from "../../../wizard/markers/sets.ts";
import { type Camera, type MapMode, type Marker, project } from "../mapDraw.ts";
import { ICON_GAP, type MarkerDraw, type PlacesSeen, pictureOf } from "./markerIcons.ts";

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
  /** How early its name is written: lower comes first, and a name that would overlap is left out. */
  rank: number;
  /** A settlement's size (hamlet, town, city, capital) and whether it lies in ruins: its mark follows. */
  size?: string;
  ruin?: boolean;
  /** What the pointer shows when it is more than the name drawn beside the pin. */
  hover?: string;
  /** A place the author brought (adopting a world): drawn as a diamond of its own, with its name in bold. */
  brought?: "given" | "inferred";
  /** What kind of place it is for a marker set's picture (see `placeKindOf`); none for a peak or a lake. */
  place?: PlaceKind;
}

const GREAT_LANDFORMS = new Set(["glacier", "canyon", "floodplain", "badlands", "oasis"]);

/**
 * The order names are written in: capitals, cities, ranges, peaks and natural wonders, lakes and
 * the great landforms (glaciers, canyons, floodplains, badlands, oases), the rest, towns, then
 * hamlets, resource deposits and springs. A ruin is written after the places that stand.
 */
export function labelRank(kind: string, props: Record<string, unknown>): number {
  if (kind === "settlement") {
    const size = props["size"];
    if (props["ruin"] === true) return 5;
    return size === "capital" ? 0 : size === "city" ? 1 : size === "town" ? 4 : 5;
  }
  if (kind === "holy-site") return 4;
  if (kind === "range" || kind === "peak" || kind === "wonder") return 2;
  if (kind === "lake" || GREAT_LANDFORMS.has(kind)) return 3;
  if (kind in DEPOSIT_KINDS) return 5;
  if (kind === "spring" || kind === "river-source") return 6;
  return 4;
}

/** Below this zoom the names of towns and springs are left out. */
export const SMALL_NAMES_ZOOM = 2;

export interface LabelBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rank: number;
  /** Always written (the picked one). */
  must?: boolean;
  /** Left out unless zoomed in. */
  small?: boolean;
  /** Written in bold (the author's own places). */
  bold?: boolean;
}

/**
 * Which names to write: in rank order (the picked one first), each only if its box does not
 * overlap one already chosen. Small names (towns, springs) wait for a zoom.
 */
export function chooseLabels(
  boxes: readonly LabelBox[],
  zoom: number,
  avoid: readonly LabelBox[] = [],
): Set<string> {
  const order = [...boxes].sort((a, b) => Number(!!b.must) - Number(!!a.must) || a.rank - b.rank);
  // Names already written (a state's, on the Civilisations layer) are not written over.
  const taken: LabelBox[] = [...avoid];
  const out = new Set<string>();
  for (const b of order) {
    if (b.small && !b.must && zoom < SMALL_NAMES_ZOOM) continue;
    const clash = taken.some(
      (t) => b.x < t.x + t.w && t.x < b.x + b.w && b.y < t.y + t.h && t.y < b.y + b.h,
    );
    if (clash && !b.must) continue;
    taken.push(b);
    out.add(b.id);
  }
  return out;
}

/** What the page gives the map to draw and to tell about clicks. */
export interface MapPins {
  points: readonly PinPoint[];
  selected: string | null;
  /** The next click on empty map adds a place. */
  placing: boolean;
  /** A request to turn the map to a place; a new `seq` is a new request. */
  fly: { seq: number; position: Vec3; span?: number } | null;
  /** A click: the pin under the pointer, or null on the bare map. */
  onPick: (id: string | null) => void;
  /** A click on the bare map while placing. */
  onPlace: (at: Vec3) => void;
  /** The selected pin was dragged somewhere else. */
  onMove: (id: string, to: Vec3) => void;
}

const COLOURS: Record<string, string> = {
  settlement: "#e8a35c",
  "holy-site": "#c9a6f0",
  landmark: "#f2d28a",
  custom: "#f2d28a",
  flora: "#4aa84a",
  grazer: "#e2aa32",
  predator: "#d2463c",
};
const colourOf = (kind: string): string =>
  COLOURS[kind] ?? (kind in DEPOSIT_KINDS ? "#c9a0e0" : "#9ad1a0");

const RUIN = "#a49d8f";

/** A settlement's mark: a dot for a hamlet, a square for a town, a larger one for a city, a star for a capital; a ruin is broken. */
function settlementMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: string | undefined,
  ruin: boolean,
  locked: boolean,
  unit: number,
): void {
  const edge = locked ? "rgba(255,255,255,0.95)" : "rgba(10,14,20,0.85)";
  ctx.beginPath();
  if (ruin) {
    // A hollow square with a cross through it, in grey: a place that was.
    const r = 3.4 * unit;
    ctx.rect(x - r, y - r, 2 * r, 2 * r);
    ctx.fillStyle = "rgba(60,58,52,0.55)";
    ctx.fill();
    ctx.lineWidth = unit;
    ctx.strokeStyle = RUIN;
    ctx.setLineDash([2 * unit, 1.5 * unit]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x - r, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.moveTo(x + r, y - r);
    ctx.lineTo(x - r, y + r);
    ctx.lineWidth = 1.2 * unit;
    ctx.strokeStyle = RUIN;
    ctx.stroke();
    return;
  }
  if (size === "capital") {
    const r = 6.2 * unit;
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const rr = k % 2 === 0 ? r : r * 0.45;
      if (k === 0) ctx.moveTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
      else ctx.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
    }
    ctx.closePath();
  } else if (size === "hamlet") ctx.arc(x, y, 2.2 * unit, 0, Math.PI * 2);
  else {
    const r = (size === "city" ? 4.6 : size === "town" ? 3.2 : 3) * unit;
    ctx.rect(x - r, y - r, 2 * r, 2 * r);
  }
  ctx.fillStyle = COLOURS["settlement"]!;
  ctx.fill();
  ctx.lineWidth = (size === "city" || size === "capital" ? 1.4 : 1) * unit;
  ctx.strokeStyle = edge;
  ctx.stroke();
  if (size === "city") {
    // A city has a dot in its square.
    ctx.beginPath();
    ctx.arc(x, y, 1.3 * unit, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(10,14,20,0.85)";
    ctx.fill();
  }
}

/** The page's accent colour, for the ring round the picked pin. */
export function accentColour(): string {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    return v || "#c2641a";
  } catch {
    return "#c2641a";
  }
}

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

/** A pin's own shape, as the wizard has always drawn it: used with no marker set, and for a kind the set has no picture for. */
function drawShape(
  ctx: CanvasRenderingContext2D,
  p: PinPoint,
  q: { x: number; y: number },
  unit: number,
): void {
  if (p.brought) {
    // The author's own place: an 11 px diamond in the accent colour with a 2 px white edge. One the
    // wizard chose the spot for is hollow, so the two are told apart.
    const r = 5.5 * unit;
    ctx.beginPath();
    ctx.moveTo(q.x, q.y - r);
    ctx.lineTo(q.x + r, q.y);
    ctx.lineTo(q.x, q.y + r);
    ctx.lineTo(q.x - r, q.y);
    ctx.closePath();
    ctx.fillStyle = p.brought === "given" ? accentColour() : "rgba(255,255,255,0.9)";
    ctx.fill();
    ctx.lineWidth = 2 * unit;
    ctx.strokeStyle = p.brought === "given" ? "#ffffff" : accentColour();
    ctx.stroke();
  } else if (p.kind === "settlement" && (p.size || p.ruin)) {
    settlementMark(ctx, q.x, q.y, p.size, p.ruin === true, p.locked, unit);
  } else if (p.kind === "volcano") {
    // A red triangle 11 px wide and 10 high with a white dot near its apex.
    ctx.beginPath();
    ctx.moveTo(q.x, q.y - 5 * unit);
    ctx.lineTo(q.x + 5.5 * unit, q.y + 5 * unit);
    ctx.lineTo(q.x - 5.5 * unit, q.y + 5 * unit);
    ctx.closePath();
    ctx.fillStyle = "#d2452b";
    ctx.fill();
    ctx.lineWidth = 1.5 * unit;
    ctx.strokeStyle = p.locked ? "rgba(255,255,255,0.95)" : "#11161e";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(q.x, q.y - 1.5 * unit, 1.5 * unit, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
  } else {
    ctx.beginPath();
    if (p.kind === "settlement") ctx.rect(q.x - 3 * unit, q.y - 3 * unit, 6 * unit, 6 * unit);
    else if (p.kind === "holy-site") {
      ctx.moveTo(q.x, q.y - 4.5 * unit);
      ctx.lineTo(q.x + 3.6 * unit, q.y);
      ctx.lineTo(q.x, q.y + 4.5 * unit);
      ctx.lineTo(q.x - 3.6 * unit, q.y);
      ctx.closePath();
    } else ctx.arc(q.x, q.y, 3 * unit, 0, Math.PI * 2);
    ctx.fillStyle = colourOf(p.kind);
    ctx.fill();
    ctx.lineWidth = unit;
    ctx.strokeStyle = p.locked ? "rgba(255,255,255,0.95)" : "rgba(10,14,20,0.85)";
    ctx.stroke();
  }
}

/** The colour of the dot a place becomes when its icon does not fit: its kind's colour, grey for a ruin. */
export const dotColour = (p: Pick<PinPoint, "kind" | "ruin">): string =>
  p.ruin ? RUIN : colourOf(p.kind);

/**
 * Which pins are drawn as icons. Only places whose picture has arrived take part; the rest keep
 * their shapes. Every place handed in is weighed, also one that is off the screen, so sliding a
 * flat map never changes which of two neighbours has the icon.
 */
export function iconPins(
  spots: readonly { p: PinPoint; x: number; y: number }[],
  reach: { size: number; gap: number },
): Set<string> {
  return placeIcons(
    spots.map(({ p, x, y }) => ({
      id: p.id,
      x,
      y,
      rank: p.place ? iconRank(p.place) : 9,
      must: !!p.brought,
    })),
    reach.size,
    reach.gap,
  );
}

/** Beyond this angle from the middle of the globe's view a place is a dot; beyond `LIMB_HIDE` it is not drawn. */
export const LIMB_DOT = (60 * Math.PI) / 180;
export const LIMB_HIDE = (84 * Math.PI) / 180;

/**
 * What a place with an icon may be on the globe by where it is: near the edge the ground is seen
 * side-on, and an upright icon there would hang over space. So past about 60° from the middle of
 * the view it is a dot, and past about 84° it is left out. (The flat map has no edge like this.)
 */
export function limbState(
  position: Vec3,
  globe: { lat: number; lon: number },
): "icon" | "dot" | "hidden" {
  const c = Math.cos(globe.lat);
  const cos =
    position[0] * c * Math.sin(globe.lon) +
    position[1] * Math.sin(globe.lat) +
    position[2] * c * Math.cos(globe.lon);
  const angle = Math.acos(Math.max(-1, Math.min(1, cos)));
  return angle > LIMB_HIDE ? "hidden" : angle > LIMB_DOT ? "dot" : "icon";
}

/**
 * The icon-or-dot choice of the last full drawing of a map. While the map is being dragged or
 * zoomed the choice is kept as it was (`hold`), so nothing flickers under the finger; it is made
 * again when the map is let go. A place that comes into view meanwhile is a dot until then.
 */
export interface IconMemo {
  icons: Set<string> | null;
}

/**
 * Where the marks of the pins will be, as boxes in the canvas' pixels: what the names of states
 * (written before the pins) are kept off, so a pin never lies over a name. A box is a little larger
 * than the mark it stands for (an icon with its ring, a shape with its edge).
 */
export function pinMarkBoxes(
  mode: MapMode,
  w: number,
  h: number,
  camera: Camera,
  pins: Pick<MapPins, "points" | "selected">,
  unit: number,
  drag: { id: string; position: Vec3 } | null,
  markers: MarkerDraw | null = null,
): LabelBox[] {
  const size = (markers?.size ?? 0) * unit;
  const out: LabelBox[] = [];
  for (const p of pins.points) {
    const at = drag && drag.id === p.id ? drag.position : p.position;
    const q = project(mode, at, w, h, camera);
    if (!q || q.x < -20 * unit || q.y < -20 * unit || q.x > w + 20 * unit || q.y > h + 20 * unit)
      continue;
    const selected = pins.selected === p.id;
    let r = 6.5 * unit;
    if (markers && pictureOf(markers, p.place, size)) {
      if (mode === "globe" && limbState(at, camera.globe) === "hidden" && !selected) continue;
      r = size / 2 + (p.brought ? 7 : 3) * unit;
    }
    if (selected) r = Math.max(r, 12 * unit);
    out.push({ id: `mark:${p.id}`, x: q.x - r, y: q.y - r, w: 2 * r, h: 2 * r, rank: -2 });
  }
  return out;
}

/**
 * Draws the pins (the selected one with a ring, a dragged one at `drag`'s place) and returns where
 * each is, in the canvas' own pixels, for hit testing.
 *
 * With a marker set (`markers`), a place whose kind has a picture is drawn as that icon, or as a
 * dot in its kind's colour when the icon would overlap one already placed; names are written only
 * beside icons. `seen` is told what was drawn, for the key.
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
  avoid: readonly LabelBox[] = [],
  markers: MarkerDraw | null = null,
  seen?: (what: PlacesSeen) => void,
  memo?: IconMemo,
  hold = false,
): Marker[] {
  const out: Marker[] = [];
  ctx.save();
  ctx.font = `${Math.round(11 * unit)}px system-ui, sans-serif`;
  ctx.textBaseline = "middle";
  const boxes: LabelBox[] = [];
  const spots = new Map<string, { x: number; y: number; text: string }>();
  const ruined = new Set(pins.points.filter((p) => p.ruin).map((p) => p.id));
  const brought = new Set(pins.points.filter((p) => p.brought).map((p) => p.id));
  // Volcanoes are drawn last, over the other pins, so the few of them can be found among the many dots.
  const ordered = [
    ...pins.points.filter((p) => p.kind !== "volcano"),
    ...pins.points.filter((p) => p.kind === "volcano"),
  ];
  const size = (markers?.size ?? 0) * unit;
  const where = new Map<string, { x: number; y: number }>();
  const withPicture: { p: PinPoint; x: number; y: number }[] = [];
  // Places with a picture that are too near the globe's edge for an icon: dots, whatever fits.
  const hasPicture = new Set<string>();
  for (const p of ordered) {
    const at = drag && drag.id === p.id ? drag.position : p.position;
    const q = project(mode, at, w, h, camera);
    if (!q) continue;
    if (markers && pictureOf(markers, p.place, size)) {
      const limb = mode === "globe" ? limbState(at, camera.globe) : "icon";
      // The picked place is never left out: it would vanish from under its ring.
      if (limb === "hidden" && pins.selected !== p.id) continue;
      hasPicture.add(p.id);
      if (limb === "icon") withPicture.push({ p, x: q.x, y: q.y });
    }
    where.set(p.id, q);
  }
  let asIcon = new Set<string>();
  if (markers) {
    if (hold && memo?.icons) {
      // Mid-gesture: the choice of the last full drawing, less what has slid to the edge.
      const here = new Set(withPicture.map((s) => s.p.id));
      asIcon = new Set([...memo.icons].filter((id) => here.has(id)));
    } else {
      asIcon = iconPins(withPicture, { size, gap: ICON_GAP * unit });
      if (memo) memo.icons = asIcon;
    }
  }
  const kinds = new Set<PlaceKind>();
  const report = { dots: false, given: false, inferred: false };
  const iconBoxes: LabelBox[] = [];
  // Dots go under everything else, so an icon or a shape is never hidden by one.
  const passes = markers ? (["dot", "rest"] as const) : (["rest"] as const);
  for (const pass of passes) {
    for (const p of ordered) {
      const q = where.get(p.id);
      const dot = hasPicture.has(p.id) && !asIcon.has(p.id);
      if (!q || dot !== (pass === "dot")) continue;
      if (q.x < 0 || q.y < 0 || q.x > w || q.y > h) continue;
      const selected = pins.selected === p.id;
      const picture = asIcon.has(p.id) ? pictureOf(markers, p.place, size) : null;
      // What the pointer shows, and a screen reader hears: the place and its kind, never the
      // picture's file name.
      const kindWord = markers && p.place && p.named ? PLACE_WORDS[p.place].toLowerCase() : "";
      out.push({
        id: p.id,
        kind: p.kind,
        x: q.x,
        y: q.y,
        label: p.hover ?? (kindWord ? `${p.label}, ${kindWord}` : p.label),
      });
      // How far the mark reaches to the right of the place: its name starts after it.
      let half = 5 * unit;
      if (dot) {
        report.dots = true;
        ctx.beginPath();
        ctx.arc(q.x, q.y, 2.4 * unit, 0, Math.PI * 2);
        ctx.fillStyle = dotColour(p);
        ctx.fill();
        ctx.lineWidth = unit;
        ctx.strokeStyle = "rgba(10,14,20,0.85)";
        ctx.stroke();
      } else if (picture) {
        kinds.add(p.place!);
        if (p.locked) {
          // A locked place keeps a white edge, as its shape does: a white glow round the icon.
          ctx.shadowColor = "#ffffff";
          ctx.shadowBlur = 2.5 * unit;
          for (let k = 0; k < 3; k++)
            ctx.drawImage(picture.source, q.x - picture.w / 2, q.y - picture.h / 2);
          ctx.shadowColor = "transparent";
          ctx.shadowBlur = 0;
        }
        ctx.drawImage(picture.source, q.x - picture.w / 2, q.y - picture.h / 2);
        half = picture.w / 2 + unit;
        iconBoxes.push({
          id: `icon:${p.id}`,
          x: q.x - picture.w / 2,
          y: q.y - picture.h / 2,
          w: picture.w,
          h: picture.h,
          rank: -2,
        });
        if (p.brought) {
          // The author's own place keeps its icon at the usual size, inside a thin ring: a whole
          // ring for a place they put there, a dashed one where the wizard chose the spot.
          if (p.brought === "given") report.given = true;
          else report.inferred = true;
          const r = size / 2 + 3 * unit;
          half = r + unit;
          ctx.beginPath();
          ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
          ctx.lineWidth = 3.2 * unit;
          ctx.strokeStyle = "rgba(10,14,20,0.7)";
          ctx.stroke();
          if (p.brought === "inferred") ctx.setLineDash([4 * unit, 3 * unit]);
          ctx.lineWidth = 1.6 * unit;
          ctx.strokeStyle = "#ffffff";
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else drawShape(ctx, p, q, unit);
      if (selected) {
        // The picked pin: a ring in the accent colour, 2 px thick, with a white halo. It is 22 px
        // across round a shape and wide enough to clear an icon (and its own ring).
        const r = picture ? size / 2 + (p.brought ? 7 : 4) * unit : 11 * unit;
        ctx.beginPath();
        ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
        ctx.lineWidth = 4 * unit;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.lineWidth = 2 * unit;
        ctx.strokeStyle = accentColour();
        ctx.stroke();
        if (picture) half = r + 2 * unit;
      }
      // The picked place says what it is even when the map's names are left out. A place that
      // became a dot has no name beside it until it is zoomed to (or picked).
      if ((p.named || selected) && p.label && (!dot || selected)) {
        const width = ctx.measureText(p.label).width + 4 * unit;
        const height = 13 * unit;
        spots.set(p.id, { x: q.x + half + unit, y: q.y, text: p.label });
        boxes.push({
          id: p.id,
          x: q.x + half,
          y: q.y - height / 2,
          w: width,
          h: height,
          rank: p.brought ? -1 : p.rank,
          must: selected,
          small: !p.brought && p.rank >= 5,
          ...(p.brought ? { bold: true } : {}),
        });
      }
    }
  }
  if (markers && seen) {
    seen({ kinds: PLACE_KINDS.filter((k) => kinds.has(k)), ...report });
  }
  const zoom = (mode === "globe" ? camera.globe.zoom : camera.flat.zoom) ?? 1;
  // A name is not written over an icon either.
  for (const id of chooseLabels(boxes, zoom, [...avoid, ...iconBoxes])) {
    const t = spots.get(id)!;
    const bold = brought.has(id);
    if (bold) ctx.font = `bold ${Math.round(11 * unit)}px system-ui, sans-serif`;
    ctx.lineWidth = 3 * unit;
    ctx.strokeStyle = "rgba(10,14,20,0.85)";
    ctx.strokeText(t.text, t.x, t.y);
    ctx.fillStyle = ruined.has(id) ? "#c9c3b4" : "#f4f1ea";
    ctx.fillText(t.text, t.x, t.y);
    if (bold) ctx.font = `${Math.round(11 * unit)}px system-ui, sans-serif`;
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

/** What a press on the map did once the pointer was let go. */
export type PressOutcome =
  | { kind: "move"; id: string }
  | { kind: "pick"; id: string }
  | { kind: "place" }
  | { kind: "unpick" }
  | { kind: "none" };

/**
 * What a press on the map (a down and an up of one pointer) means. `pinId` is the pin under the
 * pointer when it went down; `moved` says it travelled; `dragging` that a pin was being dragged.
 * While a place is being added, a click anywhere on the map, on a pin too, adds it.
 */
export function pressOutcome(p: {
  pinId: string | null;
  moved: boolean;
  dragging: string | null;
  placing: boolean;
  selected: string | null;
}): PressOutcome {
  if (p.dragging && !p.placing) return { kind: "move", id: p.dragging };
  if (p.moved) return { kind: "none" };
  if (p.placing) return { kind: "place" };
  if (p.pinId) return { kind: "pick", id: p.pinId };
  return p.selected ? { kind: "unpick" } : { kind: "none" };
}
