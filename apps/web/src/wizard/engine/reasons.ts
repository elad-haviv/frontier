/**
 * Saying why a stage is stale, in a few words. The pipeline knows that a stage is stale (its input
 * hash changed) but not why, so the engine keeps what each stage's slice of the inputs looked like
 * when it last ran and compares. Pure, so it is tested without a pipeline.
 */

/** What the person knows each key of a stage's slice as. Keys not listed are shown as written. */
const WORDS: Record<string, string> = {
  source: "the land's shape",
  landFraction: "the land's shape",
  seedOffset: "the land's shape",
  preset: "the land's shape",
  stack: "the land's shape",
  import: "the land's shape",
  mountainScale: "mountain scale",
  roughness: "roughness",
  gravityG: "gravity",
  mythMode: "myth mode",
  events: "events",
  tempOffsetC: "temperature offset",
  precipScale: "rain scale",
  radiusEarth: "radius",
  axialTiltDeg: "axial tilt",
  dayHours: "day length",
  spin: "spin direction",
  fluxEarth: "starlight",
  eccentricity: "eccentricity",
  tideRangeM: "tides",
  greenhouseOffsetC: "greenhouse offset",
  seaLevelM: "sea level",
  iceAge: "ice age",
  strength: "erosion strength",
  years: "how long erosion runs",
  deposition: "deposition",
  slopes: "crumbling slopes",
  abundance: "abundance",
  riverThresholdPct: "river threshold",
  model: "biome model",
  biosphere: "biosphere",
  userFeatures: "placed features",
  forced: "your places",
  tidallyLocked: "tidal locking",
  enabled: "whether tectonics is used",
  mode: "how the plates are made",
  count: "the number of plates",
  reroll: "the plates' layout",
  spanMyr: "the length of the history",
  hotspots: "the hotspots",
  overrides: "a plate's motion",
  paint: "the plate boundaries",
  star: "the star",
  orbit: "this world's orbit",
  // A moon's surface.
  highlands: "the share of highlands",
  craters: "the craters",
  radiusKm: "the moon's size",
  solarDayHours: "the sun's day",
  heating: "the planet's pull",
  flux: "starlight",
  tilt: "axial tilt",
  ecc: "eccentricity",
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The names of the leaves that differ between two slices, in the order they appear. Objects are
 * walked into (a slice is `{settings: {...}, planet: {...}}` for some stages); anything else is
 * compared whole.
 */
export function changedKeys(before: unknown, after: unknown): string[] {
  const out: string[] = [];
  const walk = (a: unknown, b: unknown, key: string | null) => {
    if (same(a, b)) return;
    const objects =
      a &&
      b &&
      typeof a === "object" &&
      typeof b === "object" &&
      !Array.isArray(a) &&
      !Array.isArray(b);
    if (objects) {
      const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
      for (const k of keys)
        walk((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], k);
      return;
    }
    if (key !== null && !out.includes(key)) out.push(key);
  };
  walk(before, after, null);
  return out;
}

export interface StaleFacts {
  /** The stage's slice when it last ran, and now. */
  before: unknown;
  after: unknown;
  /** The world seed when it last ran, and now. */
  seedBefore: number | undefined;
  seedAfter: number;
  /** The titles of the stages it reads that were re-run since it was, or are stale themselves. */
  upstream: readonly string[];
  /** The titles of the stages it reads that were changed by hand (a brush stroke, a lock). */
  edited?: readonly string[];
}

const list = (items: string[]): string =>
  items.length <= 3
    ? items.join(", ")
    : `${items.slice(0, 3).join(", ")} and ${items.length - 3} more`;

const sentence = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** The value at the first key called `key`, however deep in the slice. */
function valueAt(slice: unknown, key: string): unknown {
  if (!slice || typeof slice !== "object") return undefined;
  const o = slice as Record<string, unknown>;
  if (key in o) return o[key];
  for (const v of Object.values(o)) {
    const found = valueAt(v, key);
    if (found !== undefined) return found;
  }
  return undefined;
}

/**
 * "Sea level changed", "The land's shape changed", "Myth mode turned on", "Heights changed",
 * "Heights edited by hand", or null if unclear.
 */
export function explainStale(f: StaleFacts): string | null {
  let keys = changedKeys(f.before, f.after);
  // The solar system explains the card values it derives: the star, or this world's orbit, not
  // "starlight". The same cause reads the same before and after an undo; "Starlight changed" is
  // said only when neither the star nor the orbit is known to have changed.
  if (keys.includes("star") || keys.includes("orbit")) {
    keys = keys.filter(
      (k) => !["fluxEarth", "eccentricity", "dayHours", "tidallyLocked"].includes(k),
    );
  }
  const own = [...new Set(keys.map((k) => WORDS[k] ?? k))];
  if (f.seedBefore !== undefined && f.seedBefore !== f.seedAfter) own.unshift("world seed");
  if (own.length === 1 && keys[0] === "mythMode") {
    return `Myth mode turned ${valueAt(f.after, "mythMode") ? "on" : "off"}`;
  }
  if (own.length > 0) return `${sentence(list(own))} changed`;
  if (f.upstream.length > 0) return `${sentence(list([...f.upstream]))} changed`;
  if (f.edited && f.edited.length > 0) return `${sentence(list([...f.edited]))} edited by hand`;
  return null;
}
