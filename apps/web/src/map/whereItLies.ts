/**
 * Where a flat map lies on a globe (stage 41), as Suggest biomes reads its latitude and span: the
 * places whose "Map of this place" is the map, from the server, made into a band of latitude.
 * A zone or path gives its north and south edges; a marker its latitude, the span coming from
 * the map's own scale; a map inside a flat map that is on a globe gets its share of that map's
 * band. See docs/designs/stage-41-globe-child-biomes.md.
 */
import { latBand, outline, type Position, type Space } from "@frontier/geo";
import type { PlacedOn } from "../api.ts";
import { unitKm } from "./findPaths/travel.ts";

/** Kilometres in a degree of latitude on Earth, for a globe without a radius. */
export const EARTH_KM_PER_DEGREE = 111;

export interface Whereabouts {
  globe: { id: string; title: string };
  /** The place on the globe, or on the flat map in between. */
  place: { id: string; kind: PlacedOn["feature"]["kind"]; name: string | null };
  /** The flat map this one lies in, which lies on the globe; null for a place on the globe. */
  via: { id: string; title: string; place: string } | null;
  /** The middle latitude, and the span in degrees; null: what the map's scale gives. */
  lat: number;
  span: number | null;
  /** The band's south and north, when there is a span. */
  south: number;
  north: number;
  /** The globe's km in a degree: from its radius, or Earth's. */
  kmPerDegree: number;
  /** The globe has a radius of its own. */
  radius: boolean;
  /** The place's shapes on the globe (for a map inside a flat map, that map's place). */
  shapes: PlacedOn["shapes"];
  /** The place on the globe is a marker. */
  marker: boolean;
}

/** A globe's km in a degree of latitude: from its radius in its unit, or else Earth's. */
export function kmPerDegree(space: PlacedOn["map"]["space"]): number {
  if (space.kind !== "sphere" || space.radius === null) return EARTH_KM_PER_DEGREE;
  const km = unitKm(space.unit);
  return km === null ? EARTH_KM_PER_DEGREE : (2 * Math.PI * space.radius * km) / 360;
}

/** The south and north of a place on a globe: all of its shapes (a group's pieces) together. */
function bandOnGlobe(p: PlacedOn): { south: number; north: number; point: boolean } | null {
  let south = Infinity;
  let north = -Infinity;
  for (const s of p.shapes) {
    if (s.points.length === 0) continue;
    const b = latBand(s.points as Position[], s.curve, s.closed);
    south = Math.min(south, b.south);
    north = Math.max(north, b.north);
  }
  if (!Number.isFinite(south)) return null;
  return { south, north, point: p.feature.kind === "marker" };
}

/** The top and bottom of a place on a flat map, from the lines the map draws. */
function rowsOnFlat(p: PlacedOn): { top: number; bottom: number } | null {
  if (p.map.space.kind !== "flat") return null;
  let top = Infinity;
  let bottom = -Infinity;
  for (const s of p.shapes) {
    if (s.points.length === 0) continue;
    const { line } = outline(p.map.space as Space, s.points as Position[], {
      curve: s.curve,
      closed: s.closed,
    });
    for (const q of line) {
      top = Math.min(top, q[1]);
      bottom = Math.max(bottom, q[1]);
    }
  }
  return Number.isFinite(top) ? { top, bottom } : null;
}

const clampLat = (v: number) => Math.max(-90, Math.min(90, v));

/**
 * Where a map lies, from where it is placed: the places on globes first, by the globe's title,
 * then those through a flat map. `northSouthKm` is the map's own height in km (null without a
 * scale), which gives a marker its span; `parentKm` gives the same for a flat map in between.
 */
export function whereItLies(
  placedOn: readonly PlacedOn[],
  northSouthKm: number | null,
  parentKm: (space: PlacedOn["map"]["space"]) => number | null,
): Whereabouts[] {
  const direct: Whereabouts[] = [];
  const through: Whereabouts[] = [];
  for (const p of placedOn) {
    if (p.map.space.kind === "sphere") {
      const band = bandOnGlobe(p);
      if (!band) continue;
      const perDegree = kmPerDegree(p.map.space);
      const radius = p.map.space.radius !== null;
      const base = {
        globe: { id: p.map.id, title: p.map.title },
        place: p.feature,
        via: null,
        kmPerDegree: perDegree,
        radius,
        shapes: p.shapes,
        marker: band.point,
      };
      if (band.point) {
        const lat = band.north;
        const span = northSouthKm !== null ? northSouthKm / perDegree : null;
        const half = (span ?? 0) / 2;
        direct.push({
          ...base,
          lat,
          span,
          south: clampLat(lat - half),
          north: clampLat(lat + half),
        });
      } else {
        direct.push({
          ...base,
          lat: (band.south + band.north) / 2,
          span: Math.max(0.1, band.north - band.south),
          south: band.south,
          north: band.north,
        });
      }
      continue;
    }
    // Inside a flat map: its share of the rows of that map, whose band comes from its globe.
    const rows = rowsOnFlat(p);
    const height = p.map.space.kind === "flat" ? p.map.space.height : 0;
    if (!rows || height <= 0) continue;
    const above = whereItLies(p.placedOn ?? [], parentKm(p.map.space), parentKm);
    for (const a of above) {
      if (a.via) continue;
      const span = a.span ?? (a.north - a.south > 0 ? a.north - a.south : null);
      if (span === null) continue;
      const top = a.lat + span / 2;
      const at = (y: number) => clampLat(top - (Math.max(0, Math.min(height, y)) / height) * span);
      const north = at(rows.top);
      const south = at(rows.bottom);
      const point = p.feature.kind === "marker";
      const own = northSouthKm !== null ? northSouthKm / a.kmPerDegree : null;
      const lat = (north + south) / 2;
      through.push({
        globe: a.globe,
        place: p.feature,
        via: { id: p.map.id, title: p.map.title, place: a.place.name ?? p.map.title },
        lat,
        span: point ? own : Math.max(0.1, north - south),
        south: point && own !== null ? clampLat(lat - own / 2) : south,
        north: point && own !== null ? clampLat(lat + own / 2) : north,
        kmPerDegree: a.kmPerDegree,
        radius: a.radius,
        shapes: a.shapes,
        marker: a.marker,
      });
    }
  }
  const byTitle = (a: Whereabouts, b: Whereabouts) => a.globe.title.localeCompare(b.globe.title);
  return [...direct.sort(byTitle), ...through.sort(byTitle)];
}

/** "41° N", "3° S", "0°". */
export function latText(lat: number): string {
  const r = Math.round(lat);
  return r === 0 ? "0°" : `${Math.abs(r)}° ${r < 0 ? "S" : "N"}`;
}

/** "10°", "9.7°". */
export function spanText(span: number): string {
  return `${(Math.round(span * 10) / 10).toFixed(1).replace(/\.0$/, "")}°`;
}

/** "41 degrees north", for a screen reader. */
export function latWords(lat: number): string {
  const r = Math.round(lat);
  return r === 0 ? "0 degrees" : `${Math.abs(r)} degrees ${r < 0 ? "south" : "north"}`;
}
