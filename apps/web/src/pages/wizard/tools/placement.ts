/**
 * Where a part of the world lies: the size of a map from the scale bar drawn on it, the box of
 * latitude and longitude that size makes round a centre, and the small world the box is dragged
 * on. The map is taken as flat over the part it covers (the same assumption the picture's frame
 * has already): a kilometre is the same length across and up on the picture, and a degree of
 * longitude is shorter by the cosine of the latitude. Projections are later; this is not one.
 * Pure: no browser in here.
 */
import { type Box, boxProblem } from "./importModel.ts";

export const EARTH_RADIUS_KM = 6371;
const RAD = Math.PI / 180;

export type LengthUnit = "km" | "mi";
export const KM_PER_UNIT: Record<LengthUnit, number> = { km: 1, mi: 1.609344 };

/** A point on a picture as shares across and down (0 to 1). */
export type Point = [number, number];

/** Kilometres a pixel stands for, from a scale bar drawn between two points and its length; null when it cannot be told. */
export function kmPerPixel(
  a: Point,
  b: Point,
  length: number,
  unit: LengthUnit,
  width: number,
  height: number,
): number | null {
  const px = Math.hypot((b[0] - a[0]) * width, (b[1] - a[1]) * height);
  if (!(px >= 2) || !(length > 0) || !Number.isFinite(length)) return null;
  return (length * KM_PER_UNIT[unit]) / px;
}

/** How big the whole picture is on the ground, in kilometres. */
export function sizeKm(
  perPixel: number,
  width: number,
  height: number,
): { widthKm: number; heightKm: number } {
  return { widthKm: perPixel * width, heightKm: perPixel * height };
}

/** Degrees of latitude that a length north to south covers. */
export const latSpanDeg = (km: number, radiusKm = EARTH_RADIUS_KM): number => km / radiusKm / RAD;

/** Degrees of longitude that a length east to west covers at a latitude. */
export const lonSpanDeg = (km: number, latDeg: number, radiusKm = EARTH_RADIUS_KM): number =>
  km / (radiusKm * Math.max(0.02, Math.cos(latDeg * RAD))) / RAD;

export interface Centre {
  lat: number;
  lon: number;
}

export interface Placed {
  box: Box;
  /** The size did not fit round the centre: the box was pushed back inside the globe, or cut at a pole. */
  moved: boolean;
  /** Wider than the globe: the box is the full circle of longitude. */
  wraps: boolean;
  /** Taller than the globe (more than 180 degrees of latitude): there is no box. */
  tooTall: boolean;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * The box a picture of this size covers when its centre is at `centre`. A box that would cross
 * a pole is cut there; one that would cross the date line is moved back inside it (a part that
 * straddles the line is not offered: the globe's longitude runs from -180 to 180).
 */
export function boxAround(
  centre: Centre,
  widthKm: number,
  heightKm: number,
  radiusKm = EARTH_RADIUS_KM,
): Placed {
  let moved = false;
  const latSpan = latSpanDeg(heightKm, radiusKm);
  const tooTall = latSpan > 180;
  // A part near a pole is moved back inside (as for longitude), never cut: its size stays what the scale says.
  let latMin = centre.lat - Math.min(180, latSpan) / 2;
  let latMax = centre.lat + Math.min(180, latSpan) / 2;
  if (latMax > 90) {
    latMin -= latMax - 90;
    latMax = 90;
    moved = true;
  }
  if (latMin < -90) {
    latMax += -90 - latMin;
    latMin = -90;
    moved = true;
  }
  // The width is measured along the middle of what is left of the picture.
  const midLat = (latMin + latMax) / 2;
  const lonSpan = lonSpanDeg(widthKm, midLat, radiusKm);
  const wraps = lonSpan >= 360;
  const span = Math.min(360, lonSpan);
  let lonMin = centre.lon - span / 2;
  let lonMax = centre.lon + span / 2;
  if (lonMin < -180) {
    lonMax += -180 - lonMin;
    lonMin = -180;
    moved = true;
  }
  if (lonMax > 180) {
    lonMin -= lonMax - 180;
    lonMax = 180;
    moved = true;
  }
  return {
    box: {
      latMinDeg: round2(Math.max(-90, latMin)),
      latMaxDeg: round2(Math.min(90, latMax)),
      lonMinDeg: round2(Math.max(-180, lonMin)),
      lonMaxDeg: round2(Math.min(180, lonMax)),
    },
    moved,
    wraps,
    tooTall,
  };
}

/** The middle of a box. */
export const centreOf = (b: Box): Centre => ({
  lat: (b.latMinDeg + b.latMaxDeg) / 2,
  lon: (b.lonMinDeg + b.lonMaxDeg) / 2,
});

/**
 * What the small world shows while a box is dragged on it: a window of the globe round the box,
 * three times as wide and as tall (so there is room to move), never wider than the world, with
 * the world's own 2 to 1 shape kept.
 */
export function viewFor(b: Box): Box {
  const c = centreOf(b);
  const w = Math.max(b.lonMaxDeg - b.lonMinDeg, 2 * (b.latMaxDeg - b.latMinDeg), 6);
  const lonSpan = Math.min(360, w * 3);
  const latSpan = Math.min(180, lonSpan / 2);
  let lonMin = c.lon - lonSpan / 2;
  let latMin = c.lat - latSpan / 2;
  lonMin = Math.min(180 - lonSpan, Math.max(-180, lonMin));
  latMin = Math.min(90 - latSpan, Math.max(-90, latMin));
  return {
    lonMinDeg: lonMin,
    lonMaxDeg: lonMin + lonSpan,
    latMinDeg: latMin,
    latMaxDeg: latMin + latSpan,
  };
}

/** The point of the globe under a spot on the small world (shares across and down) when it shows `view`. */
export function pointOnView(view: Box, x: number, y: number): Centre {
  return {
    lon: view.lonMinDeg + x * (view.lonMaxDeg - view.lonMinDeg),
    lat: view.latMaxDeg - y * (view.latMaxDeg - view.latMinDeg),
  };
}

/** Where a point of the globe is on the small world, as shares across and down (may lie outside 0 to 1). */
export function spotOnView(view: Box, p: Centre): { x: number; y: number } {
  return {
    x: (p.lon - view.lonMinDeg) / (view.lonMaxDeg - view.lonMinDeg),
    y: (view.latMaxDeg - p.lat) / (view.latMaxDeg - view.latMinDeg),
  };
}

const nf = (n: number) => Math.round(n).toLocaleString("en");
const deg = (v: number, p: string, n: string) => `${Math.abs(round2(v))}°${v >= 0 ? p : n}`;

/** "3,200 km across and 1,900 km tall, centred on 20°N 10°E." */
export function placedWords(widthKm: number, heightKm: number, c: Centre): string {
  return `${nf(widthKm)} km across and ${nf(heightKm)} km tall, centred on ${deg(c.lat, "N", "S")} ${deg(c.lon, "E", "W")}.`;
}

/** Why a placement cannot be used, or null. */
export function placementProblem(p: Placed): string | null {
  if (p.tooTall)
    return "This is taller than the whole world. Check the length you typed, or choose the whole world.";
  if (p.wraps)
    return "This is wider than the whole world. Check the length you typed, or choose the whole world.";
  return boxProblem(p.box);
}
