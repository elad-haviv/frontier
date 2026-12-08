/**
 * Images turned about their middle (stage 48). An image keeps its extent, the place it covers
 * before it is turned, and an angle: degrees clockwise as seen on the map, north or the top up. On
 * a flat map it turns in the plane; on a sphere it turns about the axis through its middle, so it
 * keeps its shape on the globe wherever it lies.
 */
import type { Extent, Position, Space } from "./space.js";

const RAD = Math.PI / 180;

/** The middle of an extent. */
export function extentMiddle([x0, y0, x1, y1]: Extent): Position {
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}

type Vec = [number, number, number];
const toVec = ([lon, lat]: Position): Vec => [
  Math.cos(lat * RAD) * Math.cos(lon * RAD),
  Math.cos(lat * RAD) * Math.sin(lon * RAD),
  Math.sin(lat * RAD),
];

/**
 * A position turned `degrees` clockwise about `centre`. On a sphere the longitude that comes
 * back is the one nearest the centre's, so a turned image does not split at the 180th meridian.
 */
export function turnAbout(
  kind: Space["kind"],
  centre: Position,
  p: Position,
  degrees: number,
): Position {
  if (!degrees) return p;
  const a = degrees * RAD;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  if (kind === "flat") {
    // y runs down the screen, so this turns clockwise as seen.
    const dx = p[0] - centre[0];
    const dy = p[1] - centre[1];
    return [centre[0] + dx * cos - dy * sin, centre[1] + dx * sin + dy * cos];
  }
  // Rodrigues' formula about the centre's axis. Seen from outside, a turn by the right-hand rule
  // is anticlockwise, so a clockwise turn is by minus the angle.
  const k = toVec(centre);
  const v = toVec(p);
  const s = -sin;
  const kv = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
  const cross: Vec = [
    k[1] * v[2] - k[2] * v[1],
    k[2] * v[0] - k[0] * v[2],
    k[0] * v[1] - k[1] * v[0],
  ];
  const r: Vec = [0, 1, 2].map((i) => v[i]! * cos + cross[i]! * s + k[i]! * kv * (1 - cos)) as Vec;
  const lat = Math.asin(Math.max(-1, Math.min(1, r[2]))) / RAD;
  let lon = Math.atan2(r[1], r[0]) / RAD;
  lon += 360 * Math.round((centre[0] - lon) / 360);
  return [lon, lat];
}

/** An image as these functions need it: where it lies before turning, and its turn. */
export interface Turned {
  extent: Extent;
  rotate?: number | undefined;
}

/**
 * The place of a point of an image: `u` across from its left, `v` down from its top, each 0 to 1,
 * turned with the image.
 */
export function imagePoint(kind: Space["kind"], image: Turned, u: number, v: number): Position {
  const [x0, y0, x1, y1] = image.extent;
  // On a sphere the extent's second number is south, and the image's top is north.
  const p: Position =
    kind === "sphere"
      ? [x0 + (x1 - x0) * u, y1 + (y0 - y1) * v]
      : [x0 + (x1 - x0) * u, y0 + (y1 - y0) * v];
  return image.rotate ? turnAbout(kind, extentMiddle(image.extent), p, image.rotate) : p;
}

/**
 * Where a place falls in an image, as `[u, v]` (see `imagePoint`); inside the image when both are
 * from 0 to 1.
 */
export function imageUV(kind: Space["kind"], image: Turned, p: Position): [number, number] {
  const [x0, y0, x1, y1] = image.extent;
  const middle = extentMiddle(image.extent);
  const q = image.rotate ? turnAbout(kind, middle, p, -image.rotate) : p;
  if (kind === "sphere") {
    const lon = q[0] + 360 * Math.round((middle[0] - q[0]) / 360);
    return [(lon - x0) / (x1 - x0), (y1 - q[1]) / (y1 - y0)];
  }
  return [(q[0] - x0) / (x1 - x0), (q[1] - y0) / (y1 - y0)];
}

/** A grid over a turned image: corner places, their places in the image, and the triangles. */
export function turnedGrid(
  kind: Space["kind"],
  image: Turned,
  columns: number,
  rows: number,
): { positions: Float32Array; uvs: Float32Array; triangles: Uint16Array } {
  const positions = new Float32Array((columns + 1) * (rows + 1) * 2);
  const uvs = new Float32Array(positions.length);
  let n = 0;
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= columns; c++) {
      const [x, y] = imagePoint(kind, image, c / columns, r / rows);
      positions[n] = x;
      positions[n + 1] = y;
      uvs[n] = c / columns;
      uvs[n + 1] = r / rows;
      n += 2;
    }
  }
  const triangles = new Uint16Array(columns * rows * 6);
  let t = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const a = r * (columns + 1) + c;
      const d = a + columns + 1;
      triangles.set([a, d, a + 1, a + 1, d, d + 1], t);
      t += 6;
    }
  }
  return { positions, uvs, triangles };
}
