/**
 * Placing the shapes of an SVG file on a map (stage 52): the box they fill, at first fitted to the
 * whole map keeping the file's proportions, and the zones and paths they become.
 */
import { type Extent, imagePoint, type Position, type Turned } from "@frontier/geo";
import {
  type MapFeature,
  type MapFile,
  orderFeature,
  type PlanarSpace,
  wholeExtent,
} from "@frontier/schema";
import { addLayer, setLayer } from "./layerRows.ts";
import type { SvgShape } from "./svgShapes.ts";
import { newItemId } from "./viewUrl.ts";

/** The box the shapes fill at first: as large as the map allows, in its middle, in proportion. */
export function fitBox(space: PlanarSpace, aspect: number, seen?: Seen): Turned {
  const [x0, y0, x1, y1] = wholeExtent(space);
  // Most of what is on screen, or the whole map when the screen shows more.
  const w = Math.min(x1 - x0, seen?.width ?? Infinity);
  const h = Math.min(y1 - y0, seen?.height ?? Infinity);
  // On a globe a degree of longitude and of latitude count alike, as on the globe laid flat.
  const across = w / h > aspect ? h * aspect : w;
  const down = across / aspect;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const cx = seen
    ? space.kind === "sphere"
      ? seen.centre[0]
      : clamp(seen.centre[0], x0 + across / 2, x1 - across / 2)
    : (x0 + x1) / 2;
  const cy = seen ? clamp(seen.centre[1], y0 + down / 2, y1 - down / 2) : (y0 + y1) / 2;
  const extent: Extent = [cx - across / 2, cy - down / 2, cx + across / 2, cy + down / 2];
  return { extent };
}

/** What the screen shows, in the map's own units: its middle, and 60% of its width and height. */
export interface Seen {
  centre: Position;
  width: number;
  height: number;
}

/** The part of the map on screen, read through a view; null where the middle is off the map. */
export function seenThrough(
  view: { unproject(x: number, y: number): Position | null },
  width: number,
  height: number,
): Seen | null {
  const centre = view.unproject(width / 2, height / 2);
  const left = view.unproject(width * 0.2, height / 2);
  const right = view.unproject(width * 0.8, height / 2);
  const top = view.unproject(width / 2, height * 0.2);
  const bottom = view.unproject(width / 2, height * 0.8);
  if (!centre || !left || !right || !top || !bottom) return null;
  let across = Math.abs(right[0] - left[0]);
  if (across > 180 && across < 360) across = 360 - across;
  return { centre, width: across || Infinity, height: Math.abs(bottom[1] - top[1]) || Infinity };
}

/** A shape's points on the map, through the box. On a globe, kept near the front meridians. */
export function placePoints(
  space: PlanarSpace,
  box: Turned,
  shape: Pick<SvgShape, "points">,
): Position[] {
  const points = shape.points.map(([u, v]) => imagePoint(space.kind, box, u, v));
  if (space.kind !== "sphere" || points.length === 0) return points;
  const shift = 360 * Math.round(points[0]![0] / 360);
  return points.map(([lon, lat]) => [lon - shift, Math.max(-90, Math.min(90, lat))]);
}

export interface ImportChoice {
  /** "new": a new layer called `layerName`; else the id of the layer they go in. */
  layer: string;
  layerName: string;
  zoneStyle: string | null;
  pathStyle: string | null;
}

/** The map with the shapes as zones and paths, and the new features' ids. */
export function importShapes(
  map: MapFile,
  shapes: readonly SvgShape[],
  box: Turned,
  choice: ImportChoice,
): { map: MapFile; ids: string[]; layer: string } {
  const space = map.space as PlanarSpace;
  let next = map;
  let layer = choice.layer;
  if (layer === "new" || !map.layers.some((l) => l.id === layer)) {
    layer = newItemId();
    next = addLayer(next, layer, null).map;
    next = setLayer(next, layer, { name: choice.layerName.trim() || "Shapes" });
  }
  const made = shapes.flatMap((shape): MapFeature[] => {
    const points = placePoints(space, box, shape);
    if (points.length < (shape.closed ? 3 : 2)) return [];
    const style = shape.closed ? choice.zoneStyle : choice.pathStyle;
    const holes = shape.closed
      ? (shape.holes ?? []).map((h) => placePoints(space, box, { points: h }))
      : [];
    return [
      orderFeature({
        id: newItemId(),
        kind: shape.closed ? "zone" : "path",
        layer,
        points,
        ...(holes.length > 0 ? { rings: holes } : {}),
        ...(style ? { style } : {}),
        entry: null,
        label: shape.name,
        child: null,
      } as MapFeature),
    ];
  });
  return {
    map: { ...next, features: [...next.features, ...made] },
    ids: made.map((f) => f.id),
    layer,
  };
}

/** The file's name without its folder or ".svg", as the new layer's name. */
export const layerNameOf = (fileName: string): string =>
  fileName
    .split(/[\\/]/)
    .pop()!
    .replace(/\.svg$/i, "")
    .replace(/[_-]+/g, " ")
    .trim() || "Shapes";
