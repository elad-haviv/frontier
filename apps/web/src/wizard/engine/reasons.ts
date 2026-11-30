/**
 * Saying why a stage is stale, in a few words. The pipeline knows that a stage is stale (its input
 * hash changed) but not why, so the engine keeps what each stage's slice of the inputs looked like
 * when it last ran and compares. Pure, so it is tested without a pipeline.
 */

/** What the person knows each key of a stage's slice as. Keys not listed are shown as written. */
const WORDS: Record<string, string> = {
  source: "land source",
  landFraction: "land share",
  seedOffset: "the roll",
  preset: "preset",
  stack: "noise stack",
  import: "imported picture",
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
  fluxEarth: "stellar flux",
  eccentricity: "eccentricity",
  greenhouseOffsetC: "greenhouse offset",
  seaLevelM: "sea level",
  riverThresholdPct: "river threshold",
  model: "biome model",
  biosphere: "biosphere",
  userFeatures: "placed features",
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
}

const list = (items: string[]): string =>
  items.length <= 3
    ? items.join(", ")
    : `${items.slice(0, 3).join(", ")} and ${items.length - 3} more`;

/** "Sea level changed", "Land share, preset changed", "Upstream changed: Heights", or null if unclear. */
export function explainStale(f: StaleFacts): string | null {
  const own = changedKeys(f.before, f.after).map((k) => WORDS[k] ?? k);
  if (f.seedBefore !== undefined && f.seedBefore !== f.seedAfter) own.unshift("world seed");
  if (own.length > 0) {
    const text = list(own);
    return `${text.charAt(0).toUpperCase()}${text.slice(1)} changed`;
  }
  if (f.upstream.length > 0) return `Upstream changed: ${list([...f.upstream])}`;
  return null;
}
