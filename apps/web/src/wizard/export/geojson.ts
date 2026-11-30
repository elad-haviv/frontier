/** The world's features as GeoJSON: points as points, rivers as lines (split where they cross 180°). */
import { type Feature, type Vec3, vecToLatLon } from "../core/index.ts";
import { type FeatureRow, kindWords } from "../features/model.ts";

const DEG = 180 / Math.PI;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** `[longitude, latitude]` in degrees. */
export function lonLat(p: Vec3): [number, number] {
  const { lat, lon } = vecToLatLon(p);
  return [r2(lon * DEG), r2(lat * DEG)];
}

/** A line of points as runs that never jump across the 180° seam. */
export function splitAtSeam(points: readonly [number, number][]): [number, number][][] {
  const runs: [number, number][][] = [];
  let run: [number, number][] = [];
  for (const p of points) {
    const last = run[run.length - 1];
    if (last && Math.abs(p[0] - last[0]) > 180) {
      if (run.length >= 2) runs.push(run);
      run = [];
    }
    run.push(p);
  }
  if (run.length >= 2) runs.push(run);
  return runs;
}

export interface GeoJsonFeature {
  type: "Feature";
  geometry:
    | { type: "Point"; coordinates: [number, number] }
    | { type: "MultiLineString"; coordinates: [number, number][][] };
  properties: Record<string, unknown>;
}

export interface GeoJson {
  type: "FeatureCollection";
  features: GeoJsonFeature[];
}

export function featuresGeoJson(
  rows: readonly FeatureRow[],
  paths: readonly Feature[],
  names: Record<string, string | undefined> = {},
): GeoJson {
  const out: GeoJsonFeature[] = [];
  for (const r of rows) {
    if (r.geom !== "point") continue;
    out.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: lonLat(r.position) },
      properties: {
        ...r.props,
        id: r.id,
        kind: r.kind,
        kindName: kindWords(r.kind).singular,
        name: r.name,
        note: r.note || null,
        entry: r.entryPath,
      },
    });
  }
  for (const f of paths) {
    if (f.geom !== "path") continue;
    const runs = splitAtSeam(f.points.map(lonLat));
    if (runs.length === 0) continue;
    out.push({
      type: "Feature",
      geometry: { type: "MultiLineString", coordinates: runs },
      properties: { ...f.props, id: f.id, kind: f.kind, name: names[f.id] ?? null },
    });
  }
  return { type: "FeatureCollection", features: out };
}
