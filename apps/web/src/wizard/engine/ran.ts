/**
 * What each stage last ran with, in a form small enough to save, so reopening a world can build
 * every stage as it was and show the ones that are out of date as out of date.
 *
 * A stage reads a few parts of the inputs (its `inputsOf`, plus the seed). The engine remembers,
 * per stage, those parts as they were when the stage last ran (and, for the stages it was built
 * from, as they were then). Saved, each of those is only the DIFFERENCE from the inputs the world
 * is saved with, cut down to the values the stage really reads, so a world with nothing out of
 * date saves nothing here and one with a changed sea level saves a few bytes per stage.
 *
 * Edits and locks are not part of this: they are applied at once and are always the current ones.
 */
import type { StageId, WorldInputs } from "../core/index.ts";

/** A difference between two sets of inputs: nested objects, with `DEL` marking a removed key. */
export type Patch = Record<string, unknown>;

/** The saved record: patches shared between stages by index. */
export interface RanRecord {
  versions: Patch[];
  stages: Partial<Record<StageId, { own?: number; chain?: Partial<Record<StageId, number>> }>>;
}

export const EMPTY_RAN: RanRecord = { versions: [], stages: {} };

const DEL = { $del: 1 };
const isDel = (v: unknown): boolean =>
  !!v && typeof v === "object" && (v as { $del?: unknown }).$del === 1;
const isPlain = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v) && !isDel(v);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** What a stage's run can read of the inputs, apart from its upstream results. */
export interface Projection {
  seed: number;
  mythMode: boolean;
  planet: WorldInputs["planet"];
  /** The solar system: what a stage reads of the star and the orbit (see `systemKeys`). */
  system: WorldInputs["system"];
  events: WorldInputs["events"];
  stages: Partial<WorldInputs["stages"]>;
  /** A moon's size and day, when this is a moon's surface (left out for a planet, so its record is as it was). */
  body?: WorldInputs["body"];
}

export function projectOf(inputs: WorldInputs, stage: StageId): Projection {
  const own = (inputs.stages as Record<string, unknown>)[stage];
  return {
    seed: inputs.seed,
    mythMode: inputs.mythMode,
    planet: inputs.planet,
    system: inputs.system,
    events: inputs.events,
    stages: own === undefined ? {} : ({ [stage]: own } as Partial<WorldInputs["stages"]>),
    ...(inputs.body ? { body: inputs.body } : {}),
  };
}

/** What changes `old` into `now`'s shape: apply it to `now` to get `old`. Null when equal. */
export function diffPatch(now: unknown, old: unknown): Patch | null {
  if (!isPlain(now) || !isPlain(old)) return null;
  const out: Patch = {};
  for (const k of new Set([...Object.keys(now), ...Object.keys(old)])) {
    const a = now[k];
    const b = old[k];
    if (same(a, b)) continue;
    if (b === undefined) out[k] = DEL;
    else if (isPlain(a) && isPlain(b)) {
      const d = diffPatch(a, b);
      if (d) out[k] = d;
    } else out[k] = b;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** `target` with the patch applied. Untouched branches are shared, not copied. */
export function applyPatch<T>(target: T, patch: Patch | null | undefined): T {
  if (!patch) return target;
  const walk = (t: unknown, p: unknown): unknown => {
    if (isPlain(t) && isPlain(p)) {
      const out: Record<string, unknown> = { ...t };
      for (const [k, v] of Object.entries(p)) {
        if (isDel(v)) delete out[k];
        else out[k] = walk(t[k], v);
      }
      return out;
    }
    return p;
  };
  return walk(target, patch) as T;
}

interface Leaf {
  path: string[];
  value: unknown;
}

function leavesOf(patch: Patch, path: string[] = []): Leaf[] {
  const out: Leaf[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (isPlain(v)) out.push(...leavesOf(v, [...path, k]));
    else out.push({ path: [...path, k], value: v });
  }
  return out;
}

function fromLeaves(leaves: readonly Leaf[]): Patch {
  const root: Patch = {};
  for (const { path, value } of leaves) {
    let at = root;
    for (const k of path.slice(0, -1)) at = (at[k] ??= {}) as Patch;
    at[path[path.length - 1]!] = value;
  }
  return root;
}

/**
 * Cuts a patch down to the values `read` (a stage's `inputsOf`) really depends on: a value whose
 * removal leaves what the stage reads unchanged is dropped. The seed is always kept when it differs.
 */
export function trimPatch(
  patch: Patch | null,
  base: WorldInputs,
  read: (i: WorldInputs) => unknown,
): Patch | null {
  if (!patch) return null;
  const key = (p: Patch) => JSON.stringify(read(applyPatch(base, p)) ?? null);
  const want = key(patch);
  let keep = leavesOf(patch);
  for (const leaf of [...keep]) {
    if (leaf.path[0] === "seed") continue;
    const without = keep.filter((l) => l !== leaf);
    if (key(fromLeaves(without)) === want) keep = without;
  }
  return keep.length > 0 ? fromLeaves(keep) : null;
}
