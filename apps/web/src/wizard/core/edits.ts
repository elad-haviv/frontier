/**
 * The editing contract (spec "חוזה עריכה"): manual work survives regeneration.
 *
 *  - Override layer: edits are stored as non-destructive operations (`EditOp`, defined with the
 *    rest of the inputs in worldState.ts) and replayed on top of every generation, at any grid
 *    resolution, because they are described on the sphere (centre, radius in radians).
 *  - Locks: a region lock stores the values a layer had inside a disc (sparsely, so it survives a
 *    reload); a feature lock stores the feature itself. Applied last, so regeneration cannot
 *    change them. A stage lock freezes a whole stage (the pipeline honours it).
 *  - Stable ids: `featureId` names a feature from its seed, kind and place, and `matchFeatures`
 *    carries the old ids onto a regenerated set so names and encyclopedia links survive.
 *  - Undo/redo: `History`, one stack per world over `WorldInputs` snapshots.
 *
 * The order the pipeline uses after a stage generates is: matchFeatures, applyEdits, applyLocks.
 */
import { type Brush, type Grid, type Raster, brushCells, cellAt, makeGrid } from "./grid.ts";
import {
  type EditOp,
  type Feature,
  type FeatureLock,
  type Lock,
  type RegionLock,
  type StageId,
  type StageOutputs,
  type WorldInputs,
  stageOfLayer,
} from "./worldState.ts";
import {
  type Vec3,
  angleBetween,
  clamp,
  cross,
  dot,
  hashText,
  meanDirection,
  normalise,
  rotateAbout,
} from "./util.ts";

export type { EditOp, Lock, RegionLock, FeatureLock };

// ---- Brushes -------------------------------------------------------------------------------------------

/** The brush's default step for raise and lower when an op gives no `amount` (layer units). */
export const DEFAULT_BRUSH_AMOUNT = 0.05;

/**
 * Applies one brush stroke to a raster in place. Float rasters change gradually by the brush
 * weight; Uint8 rasters (masks, categories) change only where strength times weight is at least
 * half, because they cannot hold a blend.
 */
export function applyBrush(grid: Grid, raster: Raster, op: Extract<EditOp, { op: "brush" }>): void {
  const brush: Brush = brushCells(grid, op.centre, op.radius, op.edge);
  const { cells, weight } = brush;
  const isByte = raster instanceof Uint8Array;
  const amount = op.amount ?? DEFAULT_BRUSH_AMOUNT;
  const put = (cell: number, v: number) => {
    raster[cell] = isByte ? Math.round(clamp(v, 0, 255)) : v;
  };

  if (op.mode === "smooth") {
    // Average each cell with its neighbours, from a snapshot so the result does not depend on order.
    const passes = Math.max(1, Math.round(op.strength * 3));
    for (let p = 0; p < passes; p++) {
      const next = new Float64Array(cells.length);
      for (let k = 0; k < cells.length; k++) {
        const c = cells[k]!;
        let sum = raster[c]!;
        for (let m = 0; m < 8; m++) sum += raster[grid.nbr8[c * 8 + m]!]!;
        const mean = sum / 9;
        next[k] = raster[c]! + (mean - raster[c]!) * weight[k]! * Math.min(1, op.strength * 1.5);
      }
      for (let k = 0; k < cells.length; k++) put(cells[k]!, next[k]!);
    }
    return;
  }

  for (let k = 0; k < cells.length; k++) {
    const c = cells[k]!;
    const t = op.strength * weight[k]!;
    const cur = raster[c]!;
    switch (op.mode) {
      case "raise":
        put(c, cur + amount * t);
        break;
      case "lower":
        put(c, cur - amount * t);
        break;
      case "set":
      case "paint":
      case "land":
      case "sea": {
        const target = op.value ?? (op.mode === "land" ? 1 : op.mode === "sea" ? 0 : cur);
        if (isByte) {
          if (t >= 0.5) put(c, target);
        } else {
          put(c, cur + (target - cur) * t);
        }
        break;
      }
    }
  }
}

// ---- Features ----------------------------------------------------------------------------------------------

/** One representative point of a feature: its position, or the mean direction of its points. */
export function featureAnchor(f: Feature): Vec3 {
  if (f.geom === "point") return f.position;
  if (f.geom === "path") return meanDirection(f.points);
  return meanDirection(f.rings[0] ?? []);
}

function mapPoints(f: Feature, fn: (p: Vec3) => Vec3): Feature {
  if (f.geom === "point") return { ...f, position: fn(f.position) };
  if (f.geom === "path") return { ...f, points: f.points.map(fn) };
  return { ...f, rings: f.rings.map((r) => r.map(fn)) };
}

/** The feature turned rigidly on the sphere so its anchor lies at `to`. */
export function moveFeature(f: Feature, to: Vec3): Feature {
  const from = featureAnchor(f);
  const target = normalise(to);
  const axisRaw = cross(from, target);
  const angle = angleBetween(from, target);
  if (angle < 1e-9) return f;
  const axis = normalise(axisRaw);
  return mapPoints(f, (p) => rotateAbout(p, axis, angle));
}

/**
 * A feature's id from its world seed, kind and place. Nearby positions round to the same id, but
 * regeneration moves things a little, so ids are only truly kept by `matchFeatures`.
 */
export function featureId(seed: number, kind: string, position: Vec3): string {
  const q = (v: number) => Math.round(v * 200);
  return `${kind}-${hashText(`${seed}|${kind}|${q(position[0])},${q(position[1])},${q(position[2])}`).slice(0, 8)}`;
}

export interface MatchResult {
  /** `next`, with ids replaced by the previous ids where a match was found. */
  features: Feature[];
  /** Ids (after matching) that were also in `previous`. */
  kept: string[];
  /** Ids in the new set that match nothing before. */
  added: string[];
  /** Ids from `previous` that match nothing now. */
  removed: string[];
}

/**
 * Carries ids from the previous generation onto a fresh one, so the names and encyclopedia links
 * that hang on a feature id survive regeneration. Two features match when they are the same kind
 * and their anchors lie within `tolerance` radians (default 0.06, about 380 km on Earth); each
 * previous feature is used at most once, nearest pairs first.
 *
 * A feature a stage gave an id of its own (`props.idFixed`, as the species of the Life stage do,
 * from the seed and the kind of creature) keeps that id and is never matched by place: its id
 * does not depend on where it lies, and layers are named after it.
 */
export function matchFeatures(
  previousAll: readonly Feature[],
  nextAll: readonly Feature[],
  tolerance = 0.06,
): MatchResult {
  const isFixed = (f: Feature) => f.props["idFixed"] === true;
  const previous = previousAll.filter((f) => !isFixed(f));
  const next = nextAll.filter((f) => !isFixed(f));
  // Bucket the previous anchors in a coarse 3D grid so matching stays near-linear.
  const cell = tolerance;
  const key = (kind: string, p: Vec3) =>
    `${kind}|${Math.floor(p[0] / cell)}|${Math.floor(p[1] / cell)}|${Math.floor(p[2] / cell)}`;
  const buckets = new Map<string, number[]>();
  const prevAnchor = previous.map(featureAnchor);
  previous.forEach((f, i) => {
    const k = key(f.kind, prevAnchor[i]!);
    const list = buckets.get(k);
    if (list) list.push(i);
    else buckets.set(k, [i]);
  });

  const pairs: { d: number; p: number; n: number }[] = [];
  next.forEach((f, n) => {
    const a = featureAnchor(f);
    const bx = Math.floor(a[0] / cell);
    const by = Math.floor(a[1] / cell);
    const bz = Math.floor(a[2] / cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = buckets.get(`${f.kind}|${bx + dx}|${by + dy}|${bz + dz}`);
          if (!list) continue;
          for (const p of list) {
            const d = angleBetween(prevAnchor[p]!, a);
            if (d <= tolerance) pairs.push({ d, p, n });
          }
        }
      }
    }
  });
  pairs.sort((a, b) => a.d - b.d || a.p - b.p || a.n - b.n);

  const usedPrev = new Set<number>();
  const idOf = new Map<number, string>();
  for (const { p, n } of pairs) {
    if (usedPrev.has(p) || idOf.has(n)) continue;
    usedPrev.add(p);
    idOf.set(n, previous[p]!.id);
  }

  // A new, unmatched feature must not take any id the previous generation used, or it would
  // inherit that feature's name and links.
  const taken = new Set(previous.map((f) => f.id));
  const features = next.map((f, n) => {
    const matched = idOf.get(n);
    if (matched !== undefined) return { ...f, id: matched } as Feature;
    let id = f.id;
    let suffix = 2;
    while (taken.has(id)) id = `${f.id}-${suffix++}`;
    taken.add(id);
    return id === f.id ? f : ({ ...f, id } as Feature);
  });

  // The fixed ones go back where they were in the list, with their own ids.
  const placed = [...features];
  const all = nextAll.map((f) => (isFixed(f) ? f : placed.shift()!));
  const prevIds = new Set(previousAll.map((f) => f.id));
  const kept: string[] = [];
  const added: string[] = [];
  for (const f of all) (prevIds.has(f.id) ? kept : added).push(f.id);
  const nowIds = new Set(all.map((f) => f.id));
  const removed = previousAll.filter((f) => !nowIds.has(f.id)).map((f) => f.id);
  return { features: all, kept, added, removed };
}

// ---- Applying edits -------------------------------------------------------------------------------------------

/**
 * Re-applies the stage's edit ops on top of freshly generated outputs, in order, and returns new
 * outputs (the input is not changed; untouched rasters are shared, touched ones are copied).
 * Ops for other stages are ignored, as are brushes on a layer the output does not have, and
 * feature ops whose feature is gone.
 */
export function applyEdits(
  stageId: StageId,
  outputs: StageOutputs,
  ops: readonly EditOp[],
  grid: Grid,
): StageOutputs {
  const mine = ops.filter((o) => o.stage === stageId);
  if (mine.length === 0) return outputs;
  const rasters = { ...outputs.rasters };
  const copied = new Set<string>();
  let features = outputs.features.slice();
  for (const op of mine) {
    if (op.op === "brush") {
      const src = rasters[op.layer];
      if (!src || src.length !== grid.count) continue;
      if (!copied.has(op.layer)) {
        rasters[op.layer] = src.slice();
        copied.add(op.layer);
      }
      applyBrush(grid, rasters[op.layer]!, op);
    } else if (op.op === "feature-add") {
      features = features.filter((f) => f.id !== op.feature.id);
      features.push(op.feature);
    } else if (op.op === "feature-delete") {
      features = features.filter((f) => f.id !== op.featureId);
    } else if (op.op === "feature-move") {
      features = features.map((f) => (f.id === op.featureId ? moveFeature(f, op.to) : f));
    } else {
      features = features.map((f) =>
        f.id === op.featureId ? ({ ...f, props: { ...f.props, name: op.name } } as Feature) : f,
      );
    }
  }
  return { rasters, features };
}

// ---- Locks ------------------------------------------------------------------------------------------------------

let lockCounter = 0;
const newId = (prefix: string, seed: string) =>
  `${prefix}-${hashText(`${seed}|${lockCounter++}`).slice(0, 8)}`;

/**
 * Locks a disc of the sphere on some layers of a stage: captures the layers' current values
 * inside it. Capture from the finest resolution you have; it applies at any resolution.
 * Store the returned lock in `inputs.locks`.
 */
export function lockRegion(
  grid: Grid,
  outputs: StageOutputs,
  stage: StageId,
  layerIds: readonly string[],
  centre: Vec3,
  radius: number,
  id?: string,
): RegionLock {
  const { cells } = brushCells(grid, centre, radius, "hard");
  const layers: RegionLock["layers"] = {};
  for (const layer of layerIds) {
    const src = outputs.rasters[layer];
    if (!src || src.length !== grid.count) continue;
    layers[layer] = { cells: Array.from(cells), values: Array.from(cells, (c) => src[c]!) };
  }
  return {
    kind: "region",
    id: id ?? newId("lock", `${stage}${centre.join()}`),
    stage,
    centre: [...centre],
    radius,
    n: grid.n,
    layers,
  };
}

/** Locks one feature as it is now. */
export function lockFeature(feature: Feature, id?: string): FeatureLock {
  return {
    kind: "feature",
    id: id ?? newId("lock", feature.id),
    stage: feature.stage as StageId,
    featureId: feature.id,
    snapshot: structuredClone(feature),
  };
}

/** Freezes a whole stage. */
export function lockStage(stage: StageId, id?: string): Lock {
  return { kind: "stage", id: id ?? `lock-stage-${stage}`, stage };
}

/** True if the stage has a stage lock in this list. */
export function isStageLocked(locks: readonly Lock[], stage: StageId): boolean {
  return locks.some((l) => l.kind === "stage" && l.stage === stage);
}

/**
 * Puts locked values back: region locks restore the captured values inside their disc (at the
 * resolution of `grid`, whatever it was captured on), and feature locks restore the feature as it
 * was, replacing any regenerated feature with that id. Returns new outputs.
 */
export function applyLocks(
  stageId: StageId,
  outputs: StageOutputs,
  locks: readonly Lock[],
  grid: Grid,
): StageOutputs {
  const mine = locks.filter((l) => l.stage === stageId && l.kind !== "stage");
  if (mine.length === 0) return outputs;
  const rasters = { ...outputs.rasters };
  const copied = new Set<string>();
  let features = outputs.features;
  for (const lock of mine) {
    if (lock.kind === "region") {
      const { cells } = brushCells(grid, lock.centre, lock.radius, "hard");
      const sourceGrid = makeGrid(lock.n);
      for (const [layer, cap] of Object.entries(lock.layers)) {
        const target = rasters[layer];
        if (!target || target.length !== grid.count) continue;
        if (!copied.has(layer)) {
          rasters[layer] = target.slice();
          copied.add(layer);
        }
        const captured = new Map<number, number>();
        cap.cells.forEach((c, k) => captured.set(c, cap.values[k]!));
        const out = rasters[layer]!;
        for (const c of cells) {
          // The cell of the capture grid under this cell's centre; on the same grid, itself.
          const src =
            lock.n === grid.n ? c : cellAt(sourceGrid, grid.x[c]!, grid.y[c]!, grid.z[c]!);
          const v = captured.get(src);
          if (v !== undefined) out[c] = v;
        }
      }
    } else if (lock.kind === "feature") {
      features = features.filter((f) => f.id !== lock.featureId);
      features.push(lock.snapshot);
    }
  }
  return { rasters, features };
}

/** Per layer, how many cells the stage's region locks pin (0 if none): for showing locks in a UI. */
export function lockedCells(stageId: StageId, locks: readonly Lock[], grid: Grid): Uint8Array {
  const out = new Uint8Array(grid.count);
  for (const lock of locks) {
    if (lock.kind !== "region" || lock.stage !== stageId) continue;
    for (const c of brushCells(grid, lock.centre, lock.radius, "hard").cells) out[c] = 1;
  }
  return out;
}

/** The edit ops and locks that belong to one stage, as a single value (hashed by the pipeline). */
export function editsOf(inputs: WorldInputs, stage: StageId) {
  return {
    ops: inputs.edits.filter((o) => o.stage === stage),
    locks: inputs.locks.filter((l) => l.stage === stage && l.kind !== "stage"),
  };
}

/** True if the stage has any manual edits or region/feature locks. */
export function hasEdits(inputs: WorldInputs, stage: StageId): boolean {
  const e = editsOf(inputs, stage);
  return e.ops.length > 0 || e.locks.length > 0;
}

/** The stage a brush op's layer belongs to, if it names one (a guard for UIs building ops). */
export function brushStage(layer: string): StageId | undefined {
  return stageOfLayer(layer);
}

// ---- Undo / redo ---------------------------------------------------------------------------------------------------

interface Step {
  inputs: WorldInputs;
  label: string;
  key?: string | undefined;
}

/** How many steps of history a world keeps. */
export const HISTORY_CAP = 60;

/**
 * One undo/redo stack per world, over `WorldInputs` snapshots. Inputs are immutable values, so a
 * snapshot is just the object (no copying). A "step" is whatever you push as one: a seed change
 * plus the run it triggers, a whole brush stroke. Use `coalesceKey` so a slider drag or a stroke
 * that updates many times lands as one step.
 *
 * After `undo()` or `redo()`, give the returned inputs to `Pipeline.setInputs`; the pipeline
 * keeps recent results by hash, so going back is usually instant.
 */
export class History {
  private past: Step[] = [];
  private future: Step[] = [];
  private head: Step;

  constructor(
    initial: WorldInputs,
    readonly cap = HISTORY_CAP,
  ) {
    this.head = { inputs: initial, label: "start" };
  }

  /** The inputs now. */
  get current(): WorldInputs {
    return this.head.inputs;
  }
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
  /** Labels of the steps that can be undone, oldest first. */
  get undoLabels(): string[] {
    return this.past
      .map((e) => e.label)
      .concat(this.head.label)
      .slice(1);
  }
  /** Labels of the steps that can be redone, the next one last. */
  get redoLabels(): string[] {
    return this.future.map((e) => e.label);
  }
  /** The number of steps held (undo steps only). */
  get size(): number {
    return this.past.length;
  }

  /**
   * Records new inputs as a step. With a `coalesceKey` equal to the previous step's, replaces that
   * step instead of adding one. Clears the redo stack.
   */
  push(next: WorldInputs, label = "change", coalesceKey?: string): WorldInputs {
    if (next === this.head.inputs) return next;
    this.future = [];
    if (coalesceKey !== undefined && this.head.key === coalesceKey && this.past.length > 0) {
      this.head = { inputs: next, label, key: coalesceKey };
      return next;
    }
    this.past.push(this.head);
    if (this.past.length > this.cap) this.past.shift();
    this.head = { inputs: next, label, key: coalesceKey };
    return next;
  }

  /** Changes the current inputs with `fn` and records the result as one step. */
  apply(label: string, fn: (draft: WorldInputs) => void, coalesceKey?: string): WorldInputs {
    const draft = structuredClone(this.head.inputs);
    fn(draft);
    return this.push(draft, label, coalesceKey);
  }

  /** Steps back; returns the inputs to use, or null if there is nothing to undo. */
  undo(): WorldInputs | null {
    const prev = this.past.pop();
    if (!prev) return null;
    this.future.push(this.head);
    this.head = { ...prev, key: undefined };
    return this.head.inputs;
  }

  /** Steps forward again; returns the inputs to use, or null. */
  redo(): WorldInputs | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(this.head);
    this.head = { ...next, key: undefined };
    return this.head.inputs;
  }
}

// Used by code that needs the plain dot product on feature anchors without importing util.
export const anchorDistance = (a: Feature, b: Feature): number =>
  Math.acos(clamp(dot(featureAnchor(a), featureAnchor(b)), -1, 1));
