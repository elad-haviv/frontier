/**
 * Building a heat map's numbers from where they come from (stage 57), for New heat map and for
 * Rebuild: the source's settings in, a grid of values with its range and unit out, or the reason
 * it cannot be made.
 */
import type { HeatSource, MapFile } from "@frontier/schema";
import { api, imageUrl } from "../api.ts";
import { terrainExtent } from "./findPaths/page.ts";
import { niceRange } from "./heat.ts";
import {
  blankOf,
  distanceFrom,
  fromMarkers,
  heatFrame,
  type HeatFrame,
  heightsOn,
  kmPerCell,
  rangeOf,
} from "./heatSources.ts";
import { readGreyPng } from "./terrainHints/png.ts";
import type { Names } from "./useMapFile.ts";

export interface Built {
  frame: HeatFrame;
  values: Float32Array;
  range: [number, number];
  /** The unit the source gives, when it gives one. */
  unit: string;
}

/** A height picture's greys, 0 to 1, white high unless inverted; at full depth when it has it. */
async function heightGreys(path: string, invert: boolean) {
  const res = await fetch(imageUrl(path), { credentials: "same-origin" });
  if (!res.ok) throw new Error("The height map could not be read.");
  const bytes = new Uint8Array(await res.arrayBuffer());
  const deep = await readGreyPng(bytes);
  let w: number;
  let h: number;
  let g: Float32Array;
  if (deep) {
    ({ w, h } = deep);
    g = new Float32Array(w * h);
    for (let i = 0; i < g.length; i++) g[i] = deep.grey[i]! / 65535;
  } else {
    const bitmap = await createImageBitmap(new Blob([bytes as BlobPart]));
    const s = Math.max(1, Math.sqrt((bitmap.width * bitmap.height) / 4_000_000));
    w = Math.max(1, Math.round(bitmap.width / s));
    h = Math.max(1, Math.round(bitmap.height / s));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const data = ctx.getImageData(0, 0, w, h).data;
    g = new Float32Array(w * h);
    for (let i = 0; i < g.length; i++) {
      g[i] = (data[i * 4]! * 0.299 + data[i * 4 + 1]! * 0.587 + data[i * 4 + 2]! * 0.114) / 255;
    }
  }
  if (invert) for (let i = 0; i < g.length; i++) g[i] = 1 - g[i]!;
  return { w, h, g };
}

/** A number from a property's value as an entry writes it: 1200, "1,200", "about 1200". */
export function numberOf(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const m = value.replace(/,(?=\d{3})/g, "").match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

/** The words of the map's own unit of length, for a map with no scale. */
export function lengthWords(map: MapFile, frame: HeatFrame): string {
  if (kmPerCell(frame) !== null) return "km";
  if (frame.space.kind === "sphere") return "degrees";
  return map.space.kind === "flat" ? map.space.unit || "units" : "units";
}

/** Km to one of the map's units (a degree of latitude on a globe), or 1 with no scale. */
export function kmPerUnitOf(frame: HeatFrame): number {
  const km = kmPerCell(frame);
  if (km === null) return 1;
  const unitsPerCell =
    frame.space.kind === "sphere"
      ? (frame.extent[3] - frame.extent[1]) / frame.h
      : (frame.extent[2] - frame.extent[0]) / frame.w;
  return km / unitsPerCell;
}

/**
 * The numbers of a source over the whole map. `blank` takes its range; the others work theirs
 * out. Temperature and rain are made by Suggest biomes, not here.
 */
export async function buildHeat(
  map: MapFile,
  names: Names,
  source: HeatSource,
  blank: [number, number] = [0, 100],
): Promise<Built | string> {
  const frame = heatFrame(map);
  switch (source.kind) {
    case "blank":
      return { frame, values: blankOf(frame, blank[0]), range: blank, unit: "" };
    case "height": {
      const terrain = map.space.kind !== "sphere" ? (map.terrain ?? null) : null;
      if (!terrain) return "This map has no height map.";
      try {
        const { w, h, g } = await heightGreys(terrain.image, terrain.invert === true);
        const range: [number, number] = terrain.range
          ? [terrain.range[0], terrain.range[1]]
          : [0, 1];
        return {
          frame,
          values: heightsOn(frame, g, w, h, terrainExtent(map, terrain), range),
          range,
          unit: terrain.range ? (terrain.rangeUnit ?? "m") : "",
        };
      } catch {
        return "The height map could not be read.";
      }
    }
    case "markers": {
      let table;
      try {
        table = await api.typeTable(source.type);
      } catch {
        return "The type's entries could not be read.";
      }
      const column = table.columns.find((c) => c.key === source.property);
      const byPath = new Map(table.rows.map((row) => [row.path, row]));
      const points: { at: [number, number]; value: number }[] = [];
      for (const f of map.features) {
        if (f.kind !== "marker" || !f.entry) continue;
        if (source.layer && f.layer !== source.layer) continue;
        const n = names[f.entry];
        if (n?.type !== source.type) continue;
        const row = byPath.get(n.path);
        const value = numberOf(row?.values[source.property] ?? column?.value);
        if (value !== null) points.push({ at: f.at as [number, number], value });
      }
      if (points.length === 0) return `No marker of ${source.type} has a ${source.property}.`;
      const made = fromMarkers(frame, points, source.radius);
      const [, top] = rangeOf(made.values);
      return {
        frame,
        values: made.values,
        range: [0, top],
        unit: `${source.property.toLowerCase()} / ${made.perKm ? "km" : lengthWords(map, frame)}²`,
      };
    }
    case "distance": {
      const made = distanceFrom(frame, map, source.layer);
      if (!made) return "That layer has no paths or markers.";
      const [, top] = rangeOf(made.values);
      return {
        frame,
        values: made.values,
        range: top > 0 ? [0, top] : niceRange(0, 0),
        unit: made.perKm ? "km" : lengthWords(map, frame),
      };
    }
    case "temperature":
    case "rain":
      return "Temperature and rain are made again in Suggest biomes.";
  }
}
