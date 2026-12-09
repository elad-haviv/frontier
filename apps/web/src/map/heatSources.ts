/**
 * Where a heat map's numbers come from (stage 57): a blank grid, a copy of the height map, markers'
 * numbers spread round them, or the distance from a layer's paths and markers. Each makes a grid
 * laid over the whole map: a flat map's rectangle, or a globe laid flat.
 */
import type { HeatSource, MapFile, PlanarSpace } from "@frontier/schema";
import { planarSpace, wholeExtent } from "@frontier/schema";
import { unitKm } from "./findPaths/travel.ts";
import {
  blankGrid,
  distanceGrid,
  gridSize,
  markLine,
  rangeOf,
  resampled,
  spreadMarkers,
} from "./heat.ts";

export interface HeatFrame {
  space: PlanarSpace;
  extent: [number, number, number, number];
  w: number;
  h: number;
}

/** The grid a new heat map of this map has, over the whole map. */
export function heatFrame(map: MapFile): HeatFrame {
  const space = planarSpace(map.space);
  return { space, extent: wholeExtent(space), ...gridSize(space) };
}

/** A position of the map as a place on the grid, in cells from the top left. */
export function toCell(frame: HeatFrame, [px, py]: readonly [number, number]): [number, number] {
  const [x0, y0, x1, y1] = frame.extent;
  if (frame.space.kind === "sphere") {
    return [((px - x0) / (x1 - x0)) * frame.w, ((y1 - py) / (y1 - y0)) * frame.h];
  }
  return [((px - x0) / (x1 - x0)) * frame.w, ((py - y0) / (y1 - y0)) * frame.h];
}

/** On a globe laid flat, how much wider than tall a round thing is on row `y`; 1 on a flat map. */
export function stretchOf(frame: HeatFrame): (y: number) => number {
  if (frame.space.kind !== "sphere") return () => 1;
  const [, south, , north] = frame.extent;
  // Both cells' sides in degrees are the same size here, so only the latitude counts.
  return (y) => {
    const lat = north - ((y + 0.5) / frame.h) * (north - south);
    return 1 / Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  };
}

/**
 * Kilometres along one cell, north–south (the same east–west at the equator or on a flat map);
 * null when the map has no scale.
 */
export function kmPerCell(frame: HeatFrame): number | null {
  const s = frame.space;
  if (s.kind === "sphere") {
    const km = unitKm(s.unit);
    if (s.radius === null || km === null) return null;
    return (((s.radius * km * Math.PI) / 180) * (frame.extent[3] - frame.extent[1])) / frame.h;
  }
  const km = s.scale !== null ? unitKm(s.unit) : null;
  if (km === null || s.scale === null) return null;
  return (s.scale * km * (frame.extent[2] - frame.extent[0])) / frame.w;
}

/** The map's own units along one cell, for a map with no scale. */
export const unitsPerCell = (frame: HeatFrame): number =>
  (frame.extent[2] - frame.extent[0]) / frame.w;

/** A blank grid at the lowest value. */
export const blankOf = (frame: HeatFrame, low: number): Float32Array =>
  blankGrid(frame.w, frame.h, low);

/**
 * A height map's greys (0 to 1, `sw` × `sh`, inverted already if need be) lying over `at` of the
 * map, as heights in `range` on the heat map's grid. Outside the height map: the lowest.
 */
export function heightsOn(
  frame: HeatFrame,
  src: Float32Array,
  sw: number,
  sh: number,
  at: readonly [number, number, number, number],
  range: readonly [number, number],
): Float32Array {
  const whole = at.every((v, i) => v === frame.extent[i]);
  if (whole) return resampled(src, sw, sh, frame.w, frame.h, range);
  const out = new Float32Array(frame.w * frame.h).fill(range[0]);
  const [ax0, ay0, ax1, ay1] = at;
  const [x0, y0, x1, y1] = frame.extent;
  const sphere = frame.space.kind === "sphere";
  for (let y = 0; y < frame.h; y++) {
    const py = sphere
      ? y1 - ((y + 0.5) / frame.h) * (y1 - y0)
      : y0 + ((y + 0.5) / frame.h) * (y1 - y0);
    const v = sphere ? (ay1 - py) / (ay1 - ay0) : (py - ay0) / (ay1 - ay0);
    if (v < 0 || v > 1) continue;
    for (let x = 0; x < frame.w; x++) {
      const px = x0 + ((x + 0.5) / frame.w) * (x1 - x0);
      const u = (px - ax0) / (ax1 - ax0);
      if (u < 0 || u > 1) continue;
      const fx = Math.min(sw - 1, Math.max(0, Math.floor(u * sw)));
      const fy = Math.min(sh - 1, Math.max(0, Math.floor(v * sh)));
      out[y * frame.w + x] = range[0] + (range[1] - range[0]) * src[fy * sw + fx]!;
    }
  }
  return out;
}

/**
 * Markers' numbers spread over `radius` (the map's units, degrees on a globe), as a density: the
 * number for each km² when the map has a scale, otherwise for each square of the map's units.
 */
export function fromMarkers(
  frame: HeatFrame,
  points: { at: readonly [number, number]; value: number }[],
  radius: number,
): { values: Float32Array; perKm: boolean } {
  const sphere = frame.space.kind === "sphere";
  const cellsPerUnit = sphere
    ? frame.h / (frame.extent[3] - frame.extent[1])
    : frame.w / (frame.extent[2] - frame.extent[0]);
  const stretch = stretchOf(frame);
  const cells = points.map((p) => {
    const [x, y] = toCell(frame, p.at);
    return { x, y, value: p.value };
  });
  const grid = spreadMarkers(frame.w, frame.h, cells, radius * cellsPerUnit, stretch, sphere);
  // From a number in each cell to a number for each unit of area.
  const km = kmPerCell(frame);
  const side = km ?? unitsPerCell(frame);
  for (let y = 0; y < frame.h; y++) {
    const area = (side * side) / stretch(y);
    for (let x = 0; x < frame.w; x++) grid[y * frame.w + x]! /= area;
  }
  return { values: grid, perKm: km !== null };
}

/**
 * The distance of each place from the nearest path or marker of a layer: km when the map has a
 * scale, otherwise the map's own units. Null when the layer has none.
 */
export function distanceFrom(
  frame: HeatFrame,
  map: MapFile,
  layer: string,
): { values: Float32Array; perKm: boolean } | null {
  const seeds = new Uint8Array(frame.w * frame.h);
  let any = false;
  const sphere = frame.space.kind === "sphere";
  for (const f of map.features) {
    if (f.layer !== layer) continue;
    if (f.kind === "marker") {
      const [x, y] = toCell(frame, f.at as [number, number]);
      const cx = Math.floor(x);
      const cy = Math.floor(y);
      if (cx >= 0 && cx < frame.w && cy >= 0 && cy < frame.h) {
        seeds[cy * frame.w + cx] = 1;
        any = true;
      }
    } else if (f.kind === "path" || f.kind === "zone") {
      const pts = f.points.map((p) => toCell(frame, p as [number, number]));
      if (f.kind === "zone" && pts.length > 2) pts.push(pts[0]!);
      for (let i = 1; i < pts.length; i++) {
        // Across the edge of a globe laid flat: no line the long way round.
        if (sphere && Math.abs(pts[i]![0] - pts[i - 1]![0]) > frame.w / 2) continue;
        markLine(seeds, frame.w, frame.h, pts[i - 1]!, pts[i]!);
        any = true;
      }
    }
  }
  if (!any) return null;
  const d = distanceGrid(frame.w, frame.h, seeds, stretchOf(frame));
  const km = kmPerCell(frame);
  const side = km ?? unitsPerCell(frame);
  for (let i = 0; i < d.length; i++) d[i] = Number.isFinite(d[i]!) ? d[i]! * side : 0;
  return { values: d, perKm: km !== null };
}

/** The words of each source, for the sheet and the panel. */
export const SOURCE_WORDS: Record<HeatSource["kind"], string> = {
  blank: "Blank",
  height: "The height map",
  temperature: "Temperature",
  rain: "Rain",
  markers: "From markers",
  distance: "Distance",
};

export { rangeOf };
