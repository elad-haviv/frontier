import type { Vec3 } from "../../../wizard/index.ts";
import { vecToLatLon } from "../../../wizard/index.ts";
import { type PlaceRef, type TravelWorld, kmBetween } from "../../../wizard/travel/index.ts";

/** "Point at 41.3° N, 12.2° E". */
export function pointLabel(at: Vec3): string {
  const { lat, lon } = vecToLatLon(at);
  const deg = (r: number) => Math.abs((r * 180) / Math.PI).toFixed(1);
  return `Point at ${deg(lat)}° ${lat < 0 ? "S" : "N"}, ${deg(lon)}° ${lon < 0 ? "W" : "E"}`;
}

/**
 * What a click on the map means as a place: the nearest place of the map when one is close (within
 * `reachKm`), else a free point.
 */
export function refAt(world: TravelWorld, at: Vec3, reachKm: number, moved = false): PlaceRef {
  let best: { id: string; name: string; position: Vec3; d: number } | null = null;
  for (const p of world.places) {
    const d = kmBetween(world, p.position, at);
    if (d <= reachKm && (!best || d < best.d))
      best = { id: p.id, name: p.name, position: p.position, d };
  }
  return best
    ? { id: best.id, label: best.name, position: best.position }
    : { label: moved ? `${pointLabel(at)} (moved to the shore)` : pointLabel(at), position: at };
}
