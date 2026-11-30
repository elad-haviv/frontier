/**
 * Small shared helpers for the World Wizard core: seeded random numbers, stable hashing and unit
 * vector maths. Everything here is pure and has no DOM, React or storage in it, so it is safe to
 * run in a Web Worker. Every random thing in the wizard goes through these so that the same seed
 * and the same inputs always rebuild the same world.
 */

/** A point on the unit sphere (or a direction), as [x, y, z]. The y axis runs pole to pole. */
export type Vec3 = [number, number, number];

// ---- Seeded random numbers ------------------------------------------------------------------------

/** A small, fast seeded generator (mulberry32). Returns numbers in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seeded random source with the few helpers stages tend to want. */
export interface Rng {
  /** The next number in [0, 1). */
  next(): number;
  /** A number in [min, max). */
  range(min: number, max: number): number;
  /** An integer in [0, n). */
  int(n: number): number;
  /** One of the items, uniformly. */
  pick<T>(items: readonly T[]): T;
  /** A uniformly random point on the unit sphere. */
  onSphere(): Vec3;
  /** A new, independent source derived from this one's seed and a label. */
  fork(label: string | number): Rng;
}

/**
 * A seeded {@link Rng}. The salts (a stage id, a layer index, ...) are mixed into the seed, so
 * `makeRng(seed, "crust")` and `makeRng(seed, "height")` are independent but both repeatable.
 */
export function makeRng(seed: number, ...salts: (string | number)[]): Rng {
  let s = seed | 0;
  for (const salt of salts)
    s = hashInts(s, typeof salt === "number" ? salt : hashString(salt), 7, 3);
  const next = mulberry32(s);
  const rng: Rng = {
    next,
    range: (min, max) => min + (max - min) * next(),
    int: (n) => Math.floor(next() * n),
    pick: (items) => items[Math.floor(next() * items.length)]!,
    onSphere: () => {
      const z = next() * 2 - 1;
      const t = next() * 2 * Math.PI;
      const q = Math.sqrt(1 - z * z);
      return [q * Math.cos(t), z, q * Math.sin(t)];
    },
    fork: (label) => makeRng(s, label),
  };
  return rng;
}

// ---- Hashing --------------------------------------------------------------------------------------

/** A 32-bit integer hash of four integers: the lattice hash behind the noise. */
export function hashInts(x: number, y: number, z: number, s: number): number {
  let n =
    Math.imul(x | 0, 374761393) ^
    Math.imul(y | 0, 668265263) ^
    Math.imul(z | 0, 1440662683) ^
    Math.imul(s | 0, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return (n ^ (n >>> 16)) >>> 0;
}

/** A 32-bit hash of a string (FNV-1a). */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** JSON with object keys sorted, so equal values always give equal text. Undefined is dropped. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && !Number.isFinite(value)) return "null";
    return JSON.stringify(value) ?? "null";
  }
  if (ArrayBuffer.isView(value)) {
    return `[${Array.from(value as unknown as ArrayLike<number>).join(",")}]`;
  }
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

/** A 53-bit hash of a string (cyrb53), as 14 hex characters. Not secure, just stable. */
export function hashText(text: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const n = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return n.toString(16).padStart(14, "0");
}

/** The stable hash of any JSON-like value (key order does not matter). */
export function stableHash(value: unknown): string {
  return hashText(stableStringify(value));
}

// ---- Unit vectors ---------------------------------------------------------------------------------

export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export const length = (a: Vec3): number => Math.sqrt(dot(a, a));

/** The vector scaled to length 1 (the +x axis for a zero vector, so callers never see NaN). */
export function normalise(a: Vec3): Vec3 {
  const l = length(a);
  return l < 1e-12 ? [1, 0, 0] : [a[0] / l, a[1] / l, a[2] / l];
}

/** The great-circle angle between two unit vectors, in radians. */
export function angleBetween(a: Vec3, b: Vec3): number {
  // atan2 of the cross and dot is accurate for tiny and for near-opposite angles alike.
  return Math.atan2(length(cross(a, b)), dot(a, b));
}

/** The unit vector at a latitude and longitude (radians). lon 0 faces +z; +lon turns toward +x. */
export function latLonToVec(lat: number, lon: number): Vec3 {
  const c = Math.cos(lat);
  return [c * Math.sin(lon), Math.sin(lat), c * Math.cos(lon)];
}

/** The latitude and longitude (radians) of a unit vector. */
export function vecToLatLon(v: Vec3): { lat: number; lon: number } {
  return { lat: Math.asin(Math.max(-1, Math.min(1, v[1]))), lon: Math.atan2(v[0], v[2]) };
}

/** The point halfway round the sphere between the mean direction of some points. */
export function meanDirection(points: readonly Vec3[]): Vec3 {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const p of points) {
    x += p[0];
    y += p[1];
    z += p[2];
  }
  return normalise([x, y, z]);
}

/** Turns a vector about a unit axis by an angle (Rodrigues' formula). */
export function rotateAbout(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = cross(axis, v);
  const d = dot(axis, v) * (1 - c);
  return [
    v[0] * c + k[0] * s + axis[0] * d,
    v[1] * c + k[1] * s + axis[1] * d,
    v[2] * c + k[2] * s + axis[2] * d,
  ];
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const smoothstep = (t: number): number => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

/** A number rounded to `sig` significant figures: 685,200 to 690,000 at 2, 9,027,100 to 9,000,000. */
export function roundSig(n: number, sig = 2): number {
  if (!Number.isFinite(n) || n === 0) return n;
  const mag = Math.floor(Math.log10(Math.abs(n)));
  const unit = Math.pow(10, Math.max(0, mag - sig + 1));
  return Math.round(n / unit) * unit;
}
