/**
 * Data for the vector overlays the UI draws on a 2D canvas over the globe or flat map: wind
 * arrows, rivers, feature markers and a latitude/longitude grid. Everything here is positions as
 * unit vectors; the UI passes them through `projectGlobe` / `projectFlat` to get pixels.
 */
import { type Grid, type Raster, cellAt } from "../core/grid.ts";
import type { Feature, Props } from "../core/worldState.ts";
import { type Vec3, latLonToVec, meanDirection, normalise } from "../core/util.ts";

export interface WindArrow {
  /** Where the arrow starts. */
  position: Vec3;
  /** The unit direction the wind blows toward, tangent to the sphere at `position`. */
  direction: Vec3;
  /** East and north components and speed, m/s. */
  u: number;
  v: number;
  speed: number;
}

/**
 * Wind arrows on an even lattice: rows `spacingDeg` apart in latitude, and in each row as many
 * arrows as fit at that latitude, so they are about `spacingDeg` apart everywhere. Wind is read
 * from the nearest cell of the east (`u`) and north (`v`) rasters.
 */
export function windArrows(grid: Grid, u: Raster, v: Raster, spacingDeg: number): WindArrow[] {
  const out: WindArrow[] = [];
  const step = (Math.max(0.5, spacingDeg) * Math.PI) / 180;
  const rows = Math.max(1, Math.round(Math.PI / step));
  for (let r = 0; r < rows; r++) {
    const lat = (0.5 - (r + 0.5) / rows) * Math.PI;
    const cl = Math.cos(lat);
    const count = Math.max(1, Math.round((2 * Math.PI * cl) / step));
    for (let k = 0; k < count; k++) {
      const lon = ((k + 0.5) / count - 0.5) * 2 * Math.PI;
      const p = latLonToVec(lat, lon);
      const c = cellAt(grid, p[0], p[1], p[2]);
      const wu = u[c]!;
      const wv = v[c]!;
      const speed = Math.hypot(wu, wv);
      // East = (cos lon, 0, -sin lon); north = (-sin lat sin lon, cos lat, -sin lat cos lon).
      const sl = Math.sin(lat);
      const east: Vec3 = [Math.cos(lon), 0, -Math.sin(lon)];
      const north: Vec3 = [-sl * Math.sin(lon), cl, -sl * Math.cos(lon)];
      const direction =
        speed > 1e-9
          ? normalise([
              (east[0] * wu + north[0] * wv) / speed,
              (east[1] * wu + north[1] * wv) / speed,
              (east[2] * wu + north[2] * wv) / speed,
            ])
          : east;
      out.push({ position: p, direction, u: wu, v: wv, speed });
    }
  }
  return out;
}

export interface RiverLine {
  id: string;
  points: Vec3[];
  flow: number;
}

const flowOf = (props: Props): number => {
  const f = props["flow"];
  return typeof f === "number" && Number.isFinite(f) ? f : 0;
};

/** The river features (paths) with at least `minFlow`, for drawing as lines. */
export function riverPolylines(features: readonly Feature[], minFlow = 0): RiverLine[] {
  const out: RiverLine[] = [];
  for (const f of features) {
    if (f.kind !== "river" || f.geom !== "path" || f.points.length < 2) continue;
    const flow = flowOf(f.props);
    if (flow >= minFlow) out.push({ id: f.id, points: f.points, flow });
  }
  return out;
}

export interface FeaturePoint {
  id: string;
  kind: string;
  position: Vec3;
  props: Props;
}

/**
 * One marker position per feature of the given kinds: the point itself, or the middle of a path,
 * or the centre of a polygon's outer ring.
 */
export function featurePoints(
  features: readonly Feature[],
  kinds: readonly string[],
): FeaturePoint[] {
  const want = new Set(kinds);
  const out: FeaturePoint[] = [];
  for (const f of features) {
    if (!want.has(f.kind)) continue;
    let position: Vec3 | undefined;
    if (f.geom === "point") position = f.position;
    else if (f.geom === "path") position = f.points[Math.floor(f.points.length / 2)];
    else if (f.rings[0] && f.rings[0].length > 0) position = meanDirection(f.rings[0]);
    if (position) out.push({ id: f.id, kind: f.kind, position, props: f.props });
  }
  return out;
}

export interface GraticuleLine {
  kind: "meridian" | "parallel";
  /** The longitude or latitude of the line, degrees. */
  degrees: number;
  /** True for the equator and the prime meridian. */
  major: boolean;
  points: Vec3[];
}

/**
 * Meridians and parallels every `stepDeg` degrees, each as a polyline sampled every 2 degrees.
 * Parallels stop short of the poles; meridians run pole to pole.
 */
export function graticule(stepDeg: number): GraticuleLine[] {
  const step = Math.max(1, stepDeg);
  const rad = Math.PI / 180;
  const out: GraticuleLine[] = [];
  const sample = 2;
  for (let lat = -90 + step; lat < 90; lat += step) {
    const points: Vec3[] = [];
    for (let lon = -180; lon <= 180; lon += sample) points.push(latLonToVec(lat * rad, lon * rad));
    out.push({ kind: "parallel", degrees: lat, major: Math.abs(lat) < 1e-9, points });
  }
  for (let lon = -180; lon < 180; lon += step) {
    const points: Vec3[] = [];
    for (let lat = -90; lat <= 90; lat += sample) points.push(latLonToVec(lat * rad, lon * rad));
    out.push({ kind: "meridian", degrees: lon, major: Math.abs(lon) < 1e-9, points });
  }
  return out;
}
