/**
 * How a plate moves on the sphere. A plate is a rigid cap that turns about an Euler pole (a unit
 * vector) at a steady rate: every point of it travels along a small circle round the pole, and the
 * speed grows from nothing at the pole to the most at 90 degrees from it. This is the only motion
 * the tectonics stage knows, so it is also the only thing the timeline and the boundary
 * classification have to agree on.
 *
 * Units: angles in radians, rates in radians per million years (Myr), speeds in centimetres a year
 * (1 km per Myr is 1 mm a year, so a rate in rad/Myr times the radius in km is mm/yr).
 */
import {
  type Vec3,
  cross,
  dot,
  normalise,
  rotateAbout,
  latLonToVec,
  vecToLatLon,
} from "../../core/util.ts";

const RAD = Math.PI / 180;
const EARTH_KM = 6371;

export interface Motion {
  /** The Euler pole: a unit vector. */
  pole: Vec3;
  /** Radians per Myr; positive turns counter-clockwise seen from above the pole. */
  rate: number;
}

/** A motion from the pole's latitude and longitude and a rate in degrees per Myr. */
export function motionOf(poleLatDeg: number, poleLonDeg: number, rateDegMyr: number): Motion {
  return { pole: latLonToVec(poleLatDeg * RAD, poleLonDeg * RAD), rate: rateDegMyr * RAD };
}

/** The pole's latitude and longitude, and the rate, in degrees and degrees per Myr. */
export function motionDegrees(m: Motion): { poleLat: number; poleLon: number; rateDegMyr: number } {
  const { lat, lon } = vecToLatLon(m.pole);
  return { poleLat: lat / RAD, poleLon: lon / RAD, rateDegMyr: m.rate / RAD };
}

/** Where a point is after the plate has turned for `myr` million years. */
export function moveFor(v: Vec3, m: Motion, myr: number): Vec3 {
  return rotateAbout(v, m.pole, m.rate * myr);
}

/** The velocity at a point, a tangent vector in radians per Myr (unit sphere). */
export function velocityAt(v: Vec3, m: Motion): Vec3 {
  const c = cross(m.pole, v);
  return [c[0] * m.rate, c[1] * m.rate, c[2] * m.rate];
}

/** How fast the plate moves at a point, in cm a year. */
export function speedCmYr(v: Vec3, m: Motion, radiusKm = EARTH_KM): number {
  const c = cross(m.pole, v);
  return Math.hypot(c[0], c[1], c[2]) * Math.abs(m.rate) * radiusKm * 0.1;
}

/** East and north unit vectors at a point (the y axis is the pole of the planet). */
export function eastNorth(v: Vec3): { east: Vec3; north: Vec3 } {
  const { lat, lon } = vecToLatLon(v);
  const sl = Math.sin(lat);
  const cl = Math.cos(lat);
  return {
    east: [Math.cos(lon), 0, -Math.sin(lon)],
    north: [-sl * Math.sin(lon), cl, -sl * Math.cos(lon)],
  };
}

/** Velocity split into east and north, in cm a year. */
export function eastNorthCmYr(v: Vec3, m: Motion, radiusKm = EARTH_KM): { e: number; n: number } {
  const vel = velocityAt(v, m);
  const { east, north } = eastNorth(v);
  const k = radiusKm * 0.1;
  return { e: dot(vel, east) * k, n: dot(vel, north) * k };
}

/** The compass direction (degrees clockwise from north) and speed (cm a year) at a point. */
export function headingAt(
  v: Vec3,
  m: Motion,
  radiusKm = EARTH_KM,
): { azimuthDeg: number; speed: number } {
  const { e, n } = eastNorthCmYr(v, m, radiusKm);
  const speed = Math.hypot(e, n);
  const az = (Math.atan2(e, n) / RAD + 360) % 360;
  return { azimuthDeg: speed < 1e-9 ? 0 : az, speed };
}

/**
 * A motion that carries the point `centre` in the compass direction `azimuthDeg` at `speed` cm a
 * year, with the pole `poleAngle` radians from the centre (so the plate also turns as it goes).
 * The inverse of `headingAt` at the centre.
 */
export function motionFromHeading(
  centre: Vec3,
  azimuthDeg: number,
  speed: number,
  poleAngle: number,
  radiusKm = EARTH_KM,
): Motion {
  const { east, north } = eastNorth(centre);
  const a = azimuthDeg * RAD;
  const dir = normalise([
    east[0] * Math.sin(a) + north[0] * Math.cos(a),
    east[1] * Math.sin(a) + north[1] * Math.cos(a),
    east[2] * Math.sin(a) + north[2] * Math.cos(a),
  ]);
  const side = cross(centre, dir);
  const phi = Math.min(Math.PI - 0.2, Math.max(0.2, poleAngle));
  const pole = normalise([
    centre[0] * Math.cos(phi) + side[0] * Math.sin(phi),
    centre[1] * Math.cos(phi) + side[1] * Math.sin(phi),
    centre[2] * Math.cos(phi) + side[2] * Math.sin(phi),
  ]);
  const rate = speed / (radiusKm * 0.1) / Math.sin(phi);
  return { pole, rate };
}

/** The angle between a plate's pole and a point (radians). */
export function poleDistance(v: Vec3, m: Motion): number {
  return Math.acos(Math.max(-1, Math.min(1, dot(v, m.pole))));
}
