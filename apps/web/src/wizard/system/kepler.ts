/** Kepler's equation and the units the moon, clock and sky code share. Pure. */

export const DEG = Math.PI / 180;
export const AU_KM = 1.495978707e8;
export const R_SUN_KM = 695700;
export const M_SUN_KG = 1.98847e30;
export const M_EARTH_KG = 5.9722e24;
export const R_EARTH_KM = 6371;
export const M_MOON_KG = 7.342e22;
export const R_MOON_KM = 1737.4;
export const G_SI = 6.6743e-11;
export const YEAR_DAYS = 365.25;

export const wrap360 = (d: number): number => ((d % 360) + 360) % 360;
export const wrap180 = (d: number): number => wrap360(d + 180) - 180;

/** Solves Kepler's equation M = E - e sin E for the eccentric anomaly E (radians). */
export function solveKepler(meanAnomaly: number, e: number): number {
  let m = meanAnomaly % (2 * Math.PI);
  if (m > Math.PI) m -= 2 * Math.PI;
  if (m < -Math.PI) m += 2 * Math.PI;
  let E = e < 0.8 ? m : Math.PI * Math.sign(m || 1);
  for (let i = 0; i < 40; i++) {
    const d = (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

/** True anomaly (radians) and distance as a fraction of the semi-major axis, from the mean anomaly. */
export function anomalyAt(meanAnomaly: number, e: number): { nu: number; r: number } {
  const E = solveKepler(meanAnomaly, e);
  const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  return { nu, r: 1 - e * Math.cos(E) };
}

/** Mean anomaly (radians, 0 to 2 pi) at a true anomaly. */
export function meanFromTrue(nu: number, e: number): number {
  const E =
    2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
  const m = E - e * Math.sin(E);
  return ((m % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
}

/** Kepler's third law: the period in seconds for a semi-major axis in metres and the masses in kg. */
export function periodSeconds(aM: number, massKg: number): number {
  return 2 * Math.PI * Math.sqrt((aM * aM * aM) / (G_SI * massKg));
}

export type Vec3 = [number, number, number];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const norm = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec3): Vec3 => {
  const n = norm(a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
/** The angle between two directions, radians. */
export const angleBetween = (a: Vec3, b: Vec3): number => Math.atan2(norm(cross(a, b)), dot(a, b));
