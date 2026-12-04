/**
 * The pipeline: the dependency graph (DAG) of the 11 stages, their statuses, and running them.
 *
 * Each stage reads a slice of the inputs and the outputs of the stages it depends on, and
 * produces rasters (layers on the cube-sphere grid) and features. A stage's results are cached
 * per grid resolution together with a hash of everything it was built from; a change to the
 * inputs therefore marks stale exactly the stages that depend on what changed, nothing more.
 *
 * Statuses (the spec's five):
 *   empty      never run (at this resolution)
 *   generated  run, and up to date
 *   edited     up to date, and the user has manual edits or region/feature locks on it
 *   stale      its inputs, or something upstream, changed since it ran
 *   locked     the user froze the stage: runs skip it and it never goes stale
 *
 * The flow of one stage run:  generate (or reuse)  ->  matchFeatures (keep ids)  ->  applyEdits
 * ->  applyLocks. The generated result is kept as `base` and the edited result as `outputs`, so
 * changing only the edits re-applies them in a moment without regenerating.
 *
 * Other code implements a stage by building a `StageDef` and calling `registerStage`.
 */
import {
  applyEdits,
  applyLocks,
  editsOf,
  hasEdits,
  isStageLocked,
  matchFeatures,
} from "./edits.ts";
import { type Grid, type Raster, fromEquirect, makeGrid } from "./grid.ts";
import { PREVIEW_N } from "./grid.ts";
import { type Rng, makeRng, stableHash } from "./util.ts";
import {
  type Feature,
  type ImportRef,
  type ImportedImage,
  STAGE_IDS,
  type StageId,
  type StageOutputs,
  type WorldInputs,
  stageOfLayer,
} from "./worldState.ts";

/** Bump when the hashing scheme changes, so nothing is mistaken for up to date. */
const HASH_VERSION = 1;

export type StageStatus = "empty" | "generated" | "edited" | "stale" | "locked";

/** Thrown by a stage that has no implementation yet. */
export class NotBuiltError extends Error {
  constructor(readonly stage: StageId) {
    super(`stage "${stage}" is not built yet`);
    this.name = "NotBuiltError";
  }
}

/** Thrown when a run is stopped through its `signal`. */
export class CancelledError extends Error {
  constructor() {
    super("run cancelled");
    this.name = "CancelledError";
  }
}

export interface Progress {
  stage: StageId;
  /** 0..1 within this stage. */
  fraction: number;
  label?: string | undefined;
  /** 0..1 across a runFrom / runAll batch (equals `fraction` for a single run). */
  overall: number;
}

export interface RunOptions {
  /** Grid size to build at. Default: the pipeline's current resolution. */
  n?: number;
  /** Set `aborted` to true to stop at the stage's next `throwIfCancelled()` check. */
  signal?: { readonly aborted: boolean };
  onProgress?: (p: Progress) => void;
  /** Regenerate even if nothing the stage depends on changed. */
  force?: boolean;
}

/** What a stage's `run` is given. */
export interface StageContext {
  readonly stage: StageId;
  readonly grid: Grid;
  readonly n: number;
  readonly inputs: WorldInputs;
  /** What `inputsOf` returned for this stage (the same value that was hashed). */
  readonly slice: unknown;
  /**
   * A seeded random source for this stage and world seed (independent of the grid size). Prefer
   * sampling position-based noise over drawing a random number per cell: per-cell draws give a
   * different world at each resolution.
   */
  readonly rng: Rng;
  /** The finished outputs of a stage this one declared as a dependency. Throws if it is not one. */
  upstream(dep: StageId): StageOutputs;
  /** Whether a declared dependency (an optional one, usually) has results to read. */
  has(dep: StageId): boolean;
  /** A raster by layer id from any declared dependency (e.g. "height.v0"). Throws if missing. */
  raster(layer: string): Raster;
  /** Reports progress, 0..1, with an optional label. */
  progress(fraction: number, label?: string): void;
  readonly cancelled: boolean;
  /** Throws `CancelledError` if the run was cancelled. Call it inside long loops (per row or per pass). */
  throwIfCancelled(): void;
  /**
   * An imported picture placed on the grid: raw pixel values (0..1) with NaN where the picture
   * does not reach, or null if the host cannot supply it. Map to metres with `ref.minM/maxM`.
   */
  importField(ref: ImportRef): Float32Array | null;
}

export interface StageDef {
  id: StageId;
  /** The spec's stage number, 1..11, for the pipeline panel. */
  number: number;
  title: string;
  /** Stages whose outputs this one reads. Defines the DAG. */
  deps: readonly StageId[];
  /**
   * Stages this one reads when they have results, and does without when they have none (the
   * eroded heights, for the stages that read heights). They are never run for it, but they sit
   * before it in the order, they are part of what it was made from (so running one later makes
   * this stage out of date), and they count as upstream for "re-run what is downstream".
   */
  optionalDeps?: readonly StageId[];
  /** False until the stage has a real `run`. The UI can grey it out; batch runs skip it. */
  built: boolean;
  /** True for the stages in the MVP. */
  mvp: boolean;
  /**
   * For a stage the author may leave out (tectonic plates): true while it is switched off. Runs of
   * "everything" or "from here" pass it by; running it by name still builds it. A stage that is
   * off leaves the stages that read it as they are without it.
   */
  skipWhen?(inputs: WorldInputs): boolean;
  /**
   * Set on a stage that does not apply to the body being built (a moon has no rain, so no Water): the
   * reason, in plain words. Such a stage is never built, runs of everything pass it by, and the panel
   * lists it dashed with this reason. Stages that read it do without it (a moon's own stage set).
   */
  unavailable?: string;
  /**
   * The slice of the inputs this stage reads: its own settings and any planet values or events
   * it uses. It is hashed, so list everything that should make the stage stale and nothing else.
   * (The world seed, the stage's edits and its dependencies are added automatically.)
   */
  inputsOf(inputs: WorldInputs): unknown;
  run(ctx: StageContext): StageOutputs | Promise<StageOutputs>;
}

// ---- The registry of stages ---------------------------------------------------------------------------

/** The planet values that shape climate (not gravity or biosphere). Sea level is here: it sets the coast. */
const climatePlanet = (i: WorldInputs) => {
  const {
    radiusEarth,
    axialTiltDeg,
    dayHours,
    spin,
    fluxEarth,
    eccentricity,
    greenhouseOffsetC,
    seaLevelM,
  } = i.planet;
  return {
    radiusEarth,
    axialTiltDeg,
    dayHours,
    spin,
    fluxEarth,
    eccentricity,
    greenhouseOffsetC,
    seaLevelM,
  };
};

function stub(
  id: StageId,
  number: number,
  title: string,
  deps: StageId[],
  mvp: boolean,
  inputsOf: (i: WorldInputs) => unknown,
): StageDef {
  return {
    id,
    number,
    title,
    deps,
    built: false,
    mvp,
    inputsOf,
    run: () => {
      throw new NotBuiltError(id);
    },
  };
}

function defaultStages(): StageDef[] {
  return [
    stub("crust", 1, "Land and sea", [], true, (i) => i.stages.crust),
    stub("plates", 2, "Tectonic plates", ["crust"], false, (i) => ({
      radius: i.planet.radiusEarth,
      events: i.events,
    })),
    stub("height", 3, "Heights", ["crust"], true, (i) => ({
      settings: i.stages.height,
      gravityG: i.planet.gravityG,
      mythMode: i.mythMode,
      events: i.events,
    })),
    stub("climate", 4, "Climate", ["height"], true, (i) => ({
      settings: i.stages.climate,
      planet: climatePlanet(i),
    })),
    stub("water", 5, "Water", ["height", "climate"], true, (i) => ({
      settings: i.stages.water,
      seaLevelM: i.planet.seaLevelM,
      events: i.events,
    })),
    stub("erosion", 6, "Erosion", ["height", "climate", "water"], false, () => null),
    stub("biomes", 7, "Biomes", ["height", "climate", "water"], true, (i) => ({
      settings: i.stages.biomes,
      biosphere: i.planet.biosphere,
    })),
    stub("resources", 8, "Resources", ["height", "biomes"], false, (i) => ({ events: i.events })),
    stub("landmarks", 9, "Landmarks", ["height", "water", "biomes"], false, (i) => ({
      userFeatures: i.userFeatures,
      events: i.events,
    })),
    stub("life", 10, "Life", ["biomes"], false, () => null),
    stub(
      "civilisations",
      11,
      "Civilisations",
      ["biomes", "water", "resources", "landmarks"],
      false,
      () => null,
    ),
  ];
}

const registry = new Map<StageId, StageDef>(defaultStages().map((d) => [d.id, d]));

/**
 * Registers (or replaces) a stage implementation. Call it once at module load, from the module
 * that implements the stage, before creating a Pipeline. Keep the stage's id, number and title;
 * set `built: true`; list real `deps`.
 */
export function registerStage(def: StageDef): void {
  if (!(STAGE_IDS as readonly string[]).includes(def.id)) {
    throw new Error(`unknown stage id "${def.id}"`);
  }
  registry.set(def.id, def);
}

/** The registered stages in spec order (by number). */
export function listStages(): StageDef[] {
  return [...registry.values()].sort((a, b) => a.number - b.number);
}

/** Puts the registry back to the 11 unbuilt stubs (for tests). */
export function resetStageRegistry(): void {
  registry.clear();
  for (const d of defaultStages()) registry.set(d.id, d);
}

// ---- Diffs ----------------------------------------------------------------------------------------------

export interface LayerDiff {
  layer: string;
  /** Share of the sphere's area whose value changed. */
  changedFraction: number;
  meanAbsDelta: number;
  maxAbsDelta: number;
  /** Area-weighted mean of (after - before): positive when the layer went up. NaN with no before. */
  meanDelta?: number;
  /** Area-weighted mean of the layer before. NaN with no before. */
  meanBefore?: number;
}

export interface Preview {
  stage: StageId;
  n: number;
  /** What is committed now, or null if the stage was empty. */
  before: StageOutputs | null;
  /** What committing would give. */
  after: StageOutputs;
  /** Per layer in `after`: how much it differs from `before`. */
  layers: LayerDiff[];
  featuresKept: number;
  featuresAdded: number;
  featuresRemoved: number;
}

/** How much two sets of outputs differ, layer by layer, for a before/after view. */
export function diffOutputs(
  grid: Grid,
  before: StageOutputs | null,
  after: StageOutputs,
): LayerDiff[] {
  const total = 4 * Math.PI;
  return Object.keys(after.rasters).map((layer) => {
    const a = after.rasters[layer]!;
    const b = before?.rasters[layer];
    if (!b || b.length !== a.length) {
      return {
        layer,
        changedFraction: 1,
        meanAbsDelta: Number.NaN,
        maxAbsDelta: Number.NaN,
        meanDelta: Number.NaN,
        meanBefore: Number.NaN,
      };
    }
    let changed = 0;
    let sum = 0;
    let signed = 0;
    let before0 = 0;
    let max = 0;
    for (let i = 0; i < a.length; i++) {
      const w = grid.area[i]!;
      before0 += b[i]! * w;
      const delta = a[i]! - b[i]!;
      const d = Math.abs(delta);
      if (d > 0) {
        changed += w;
        sum += d * w;
        signed += delta * w;
        if (d > max) max = d;
      }
    }
    return {
      layer,
      changedFraction: changed / total,
      meanAbsDelta: sum / total,
      maxAbsDelta: max,
      meanDelta: signed / total,
      meanBefore: before0 / total,
    };
  });
}

// ---- The pipeline ------------------------------------------------------------------------------------------

interface Entry {
  genHash: string;
  editsHash: string;
  finalHash: string;
  /** As generated, before edits and locks. */
  base: StageOutputs;
  /** After edits and locks: what everything downstream and the UI reads. */
  outputs: StageOutputs;
}

interface Pending extends Entry {
  stage: StageId;
  n: number;
  before: StageOutputs | null;
  regenerated: boolean;
}

export interface PipelineOptions {
  /** Use these stages instead of the registry. */
  stages?: readonly StageDef[];
  /** Finds the pixels of an imported picture. Without it, imports read as unavailable. */
  resolveImport?: (ref: ImportRef) => ImportedImage | undefined;
  /** The grid size runs use by default. Default PREVIEW_N. */
  resolution?: number;
}

export interface RunResult {
  stage: StageId;
  n: number;
  /** "generated": the stage ran. "reused": nothing it depends on changed; only edits were re-applied. */
  action: "generated" | "reused" | "skipped-locked";
}

export interface BatchReport {
  ran: RunResult[];
  skipped: { stage: StageId; reason: "not-built" | "locked" | "blocked" }[];
}

export interface StageSummary {
  id: StageId;
  number: number;
  title: string;
  deps: readonly StageId[];
  built: boolean;
  mvp: boolean;
  status: StageStatus;
}

const ARCHIVE_CAP = 16;

/**
 * The live state of one world: its inputs, the registered stages, and every stage's cached
 * results per grid resolution. This is the "WorldState" the UI works with; only `inputs` is
 * worth saving.
 */
export class Pipeline {
  private current: WorldInputs;
  private readonly defs = new Map<StageId, StageDef>();
  private readonly order: StageId[] = [];
  private readonly entries = new Map<number, Map<StageId, Entry>>();
  private readonly pending = new Map<string, Pending>();
  private readonly archive = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  private version = 0;
  private expectedCache: {
    inputs: WorldInputs;
    version: number;
    n: number;
    map: Map<StageId, Expected>;
  } | null = null;
  private readonly resolveImport: NonNullable<PipelineOptions["resolveImport"]>;
  /** The grid size used when a call does not say. */
  resolution: number;

  constructor(inputs: WorldInputs, opts: PipelineOptions = {}) {
    this.current = inputs;
    this.resolution = opts.resolution ?? PREVIEW_N;
    this.resolveImport = opts.resolveImport ?? (() => undefined);
    const defs = opts.stages ?? [...registry.values()];
    for (const d of defs) this.defs.set(d.id, d);
    this.order.push(...topoOrder(this.defs));
  }

  get inputs(): WorldInputs {
    return this.current;
  }

  /** Calls `fn` after any change to inputs or committed results. Returns an unsubscribe function. */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed(): void {
    this.version++;
    this.expectedCache = null;
    for (const fn of this.listeners) fn();
  }

  // ---- Structure --------------------------------------------------------------------------------------

  /** The stages with their current status, in spec order, for the pipeline panel. */
  stages(n = this.resolution): StageSummary[] {
    return [...this.defs.values()]
      .sort((a, b) => a.number - b.number)
      .map((d) => ({
        id: d.id,
        number: d.number,
        title: d.title,
        deps: allDeps(d),
        built: d.built,
        mvp: d.mvp,
        status: this.status(d.id, n),
      }));
  }

  def(id: StageId): StageDef {
    const d = this.defs.get(id);
    if (!d) throw new Error(`stage "${id}" is not in this pipeline`);
    return d;
  }

  /** True while an optional stage is switched off (see `StageDef.skipWhen`). */
  isOff(id: StageId): boolean {
    return this.def(id).skipWhen?.(this.current) ?? false;
  }

  /** Everything that depends on a stage, directly or not, in run order. */
  dependents(id: StageId): StageId[] {
    const set = new Set<StageId>([id]);
    for (const s of this.order) {
      if (allDeps(this.def(s)).some((d) => set.has(d))) set.add(s);
    }
    set.delete(id);
    return this.order.filter((s) => set.has(s));
  }

  // ---- Hashes and status --------------------------------------------------------------------------------

  private expected(n: number): Map<StageId, Expected> {
    const c = this.expectedCache;
    if (c && c.n === n && c.inputs === this.current && c.version === this.version) return c.map;
    const map = new Map<StageId, Expected>();
    const entries = this.entries.get(n);
    for (const id of this.order) {
      const entry = entries?.get(id);
      if (entry && isStageLocked(this.current.locks, id)) {
        map.set(id, { gen: entry.genHash, edits: entry.editsHash, final: entry.finalHash });
        continue;
      }
      const def = this.def(id);
      map.set(
        id,
        hashes(
          this.current,
          def,
          (d) => map.get(d)?.final ?? null,
          // An optional stage that has no results is not part of what this one was made from.
          (d) => (entries?.get(d) ? (map.get(d)?.final ?? null) : null),
        ),
      );
    }
    this.expectedCache = { inputs: this.current, version: this.version, n, map };
    return map;
  }

  /** The hashes this stage would have if it ran now, using what its dependencies actually hold. */
  private actual(id: StageId, n: number): Expected {
    const entries = this.entries.get(n);
    const held = (d: StageId) => entries?.get(d)?.finalHash ?? null;
    return hashes(this.current, this.def(id), held, held);
  }

  status(id: StageId, n = this.resolution): StageStatus {
    const d = this.statusDetail(id, n);
    if (!d.hasOutputs) return "empty";
    if (d.locked) return "locked";
    if (d.stale) return "stale";
    return d.edited ? "edited" : "generated";
  }

  /** The status broken into its parts, since a stage can be stale and edited at once. */
  statusDetail(id: StageId, n = this.resolution) {
    const entry = this.entries.get(n)?.get(id);
    const locked = isStageLocked(this.current.locks, id);
    const stale = !!entry && !locked && entry.genHash !== this.expected(n).get(id)!.gen;
    return {
      hasOutputs: !!entry,
      locked,
      stale,
      edited: hasEdits(this.current, id),
    };
  }

  statuses(n = this.resolution): Record<StageId, StageStatus> {
    const out = {} as Record<StageId, StageStatus>;
    for (const id of this.order) out[id] = this.status(id, n);
    return out;
  }

  // ---- Reading results ------------------------------------------------------------------------------------

  /** The committed outputs of a stage (edits and locks included), or null if empty. */
  outputs(id: StageId, n = this.resolution): StageOutputs | null {
    return this.entries.get(n)?.get(id)?.outputs ?? null;
  }

  /** The stage's outputs as generated, before the user's edits and locks. */
  baseOutputs(id: StageId, n = this.resolution): StageOutputs | null {
    return this.entries.get(n)?.get(id)?.base ?? null;
  }

  /** A raster by layer id (the owning stage is the first segment of the id), or null. */
  raster(layer: string, n = this.resolution): Raster | null {
    const stage = stageOfLayer(layer);
    return stage ? (this.outputs(stage, n)?.rasters[layer] ?? null) : null;
  }

  /** Every feature of every stage at this resolution. */
  features(n = this.resolution): Feature[] {
    const out: Feature[] = [];
    for (const id of this.order) out.push(...(this.outputs(id, n)?.features ?? []));
    return out;
  }

  /** The resolutions that hold any results. */
  resolutions(): number[] {
    return [...this.entries.keys()]
      .filter((n) => this.entries.get(n)!.size > 0)
      .sort((a, b) => a - b);
  }

  /**
   * Remembers the results at a grid size; the function it returns puts them back (and drops open
   * previews), for a run that can be taken back.
   */
  checkpoint(n = this.resolution): () => void {
    const saved = new Map(this.entries.get(n) ?? []);
    return () => {
      if (saved.size > 0) this.entries.set(n, new Map(saved));
      else this.entries.delete(n);
      this.pending.clear();
      this.changed();
    };
  }

  /** Forgets results (all, or one resolution). Inputs are untouched; stages become empty. */
  clear(n?: number): void {
    if (n === undefined) this.entries.clear();
    else this.entries.delete(n);
    this.pending.clear();
    this.changed();
  }

  // ---- Changing inputs ---------------------------------------------------------------------------------------

  /**
   * Gives the pipeline new inputs (from `updateInputs`, or from `History.undo/redo`). Stages that
   * depend on what changed become stale. A change to only a stage's edits or locks is applied at
   * once, without regenerating, and its dependents go stale. Open previews are dropped.
   */
  setInputs(next: WorldInputs): void {
    if (next === this.current) return;
    this.current = next;
    this.pending.clear();
    this.version++;
    this.expectedCache = null;
    for (const [n, entries] of this.entries) {
      const grid = makeGrid(n);
      const exp = this.expected(n);
      for (const id of this.order) {
        const entry = entries.get(id);
        if (!entry || isStageLocked(next.locks, id)) continue;
        const want = exp.get(id)!;
        if (entry.genHash === want.gen && entry.editsHash !== want.edits) {
          entries.set(id, this.withEdits(entry, id, grid, want));
        }
      }
    }
    this.changed();
  }

  private withEdits(entry: Entry, id: StageId, grid: Grid, want: Expected): Entry {
    const e = editsOf(this.current, id);
    const outputs = applyLocks(id, applyEdits(id, entry.base, e.ops, grid), e.locks, grid);
    return { ...entry, outputs, editsHash: want.edits, finalHash: want.final };
  }

  // ---- Running -------------------------------------------------------------------------------------------------

  /**
   * Builds one stage and commits it. Missing dependencies are built first. If nothing the stage
   * depends on changed (and `force` is not set) the earlier generation is reused and only the
   * edits are re-applied. A locked stage that already has results is left alone.
   */
  async run(id: StageId, opts: RunOptions = {}): Promise<RunResult> {
    const n = opts.n ?? this.resolution;
    const p = await this.compute(id, n, opts, undefined);
    if (!p) return { stage: id, n, action: "skipped-locked" };
    this.commitPending(p);
    return { stage: id, n, action: p.regenerated ? "generated" : "reused" };
  }

  /** Builds a stage and everything downstream of it, in order ("re-run what is downstream"). */
  async runFrom(id: StageId, opts: RunOptions = {}): Promise<BatchReport> {
    return this.batch([id, ...this.dependents(id)], opts, id);
  }

  /** Builds every built stage, in order. Stages not built yet are skipped, not errors. */
  async runAll(opts: RunOptions = {}): Promise<BatchReport> {
    return this.batch(this.order, opts);
  }

  private async batch(
    ids: readonly StageId[],
    opts: RunOptions,
    named?: StageId,
  ): Promise<BatchReport> {
    const report: BatchReport = { ran: [], skipped: [] };
    const n = opts.n ?? this.resolution;
    const total = ids.length;
    for (let k = 0; k < total; k++) {
      const id = ids[k]!;
      if (opts.signal?.aborted) throw new CancelledError();
      if (!this.def(id).built) {
        report.skipped.push({ stage: id, reason: "not-built" });
        continue;
      }
      if (id !== named && this.isOff(id)) continue;
      try {
        const p = await this.compute(id, n, opts, { index: k, total });
        if (!p) {
          report.skipped.push({ stage: id, reason: "locked" });
          continue;
        }
        this.commitPending(p);
        report.ran.push({ stage: id, n, action: p.regenerated ? "generated" : "reused" });
      } catch (e) {
        // A stage whose upstream cannot be built (an unbuilt dependency) is skipped, not fatal.
        if (e instanceof NotBuiltError) report.skipped.push({ stage: id, reason: "blocked" });
        else throw e;
      }
    }
    return report;
  }

  /**
   * Computes what a run would give without committing it, so the UI can show before and after.
   * Follow with `commit(id)` to accept or `discard(id)` to drop it. A new input (`setInputs`)
   * drops all open previews.
   */
  async preview(id: StageId, opts: RunOptions = {}): Promise<Preview> {
    const n = opts.n ?? this.resolution;
    const p = await this.compute(id, n, { ...opts, force: opts.force ?? true }, undefined);
    if (!p) throw new Error(`stage "${id}" is locked`);
    this.pending.set(`${n}:${id}`, p);
    const grid = makeGrid(n);
    const prevIds = new Set((p.before?.features ?? []).map((f) => f.id));
    const nowIds = new Set(p.outputs.features.map((f) => f.id));
    return {
      stage: id,
      n,
      before: p.before,
      after: p.outputs,
      layers: diffOutputs(grid, p.before, p.outputs),
      featuresKept: p.outputs.features.filter((f) => prevIds.has(f.id)).length,
      featuresAdded: p.outputs.features.filter((f) => !prevIds.has(f.id)).length,
      featuresRemoved: [...prevIds].filter((x) => !nowIds.has(x)).length,
    };
  }

  /** The stages with an open preview at a resolution. */
  previews(n = this.resolution): StageId[] {
    return [...this.pending.values()].filter((p) => p.n === n).map((p) => p.stage);
  }

  /**
   * Accepts the open preview of a stage (or all open previews), making it the stage's results.
   * Throws if what the preview was computed from has changed since.
   */
  commit(id?: StageId, n = this.resolution): StageId[] {
    const list = [...this.pending.values()].filter(
      (p) => p.n === n && (id === undefined || p.stage === id),
    );
    list.sort((a, b) => this.order.indexOf(a.stage) - this.order.indexOf(b.stage));
    for (const p of list) this.commitPending(p);
    return list.map((p) => p.stage);
  }

  /** Throws away an open preview (or all of them). */
  discard(id?: StageId, n = this.resolution): void {
    for (const [key, p] of [...this.pending]) {
      if (p.n === n && (id === undefined || p.stage === id)) this.pending.delete(key);
    }
  }

  private commitPending(p: Pending): void {
    if (this.actual(p.stage, p.n).gen !== p.genHash) {
      throw new Error(`the preview of "${p.stage}" is out of date; run it again`);
    }
    let map = this.entries.get(p.n);
    if (!map) {
      map = new Map();
      this.entries.set(p.n, map);
    }
    const old = map.get(p.stage);
    if (old && old.genHash !== p.genHash) this.remember(p.n, p.stage, old);
    map.set(p.stage, {
      genHash: p.genHash,
      editsHash: p.editsHash,
      finalHash: p.finalHash,
      base: p.base,
      outputs: p.outputs,
    });
    this.pending.delete(`${p.n}:${p.stage}`);
    this.changed();
  }

  /** The generated features of a stage at the finest other resolution that holds any, or undefined. */
  private featuresAtOtherResolution(id: StageId, n: number): Feature[] | undefined {
    let best: { n: number; features: Feature[] } | undefined;
    for (const [m, map] of this.entries) {
      const e = map.get(id);
      if (m !== n && e && (!best || m > best.n)) best = { n: m, features: e.base.features };
    }
    return best?.features;
  }

  /** Keeps a replaced result for a while so undo can bring it back without recomputing. */
  private remember(n: number, id: StageId, entry: Entry): void {
    const key = `${n}|${id}|${entry.genHash}`;
    this.archive.delete(key);
    this.archive.set(key, entry);
    while (this.archive.size > ARCHIVE_CAP) this.archive.delete(this.archive.keys().next().value!);
  }

  private async compute(
    id: StageId,
    n: number,
    opts: RunOptions,
    batch: { index: number; total: number } | undefined,
  ): Promise<Pending | null> {
    const def = this.def(id);
    const existing = this.entries.get(n)?.get(id);
    if (existing && isStageLocked(this.current.locks, id)) return null;
    if (!def.built) throw new NotBuiltError(id);
    const report = (stage: StageId, fraction: number, label?: string) => {
      if (!opts.onProgress) return;
      const overall = batch ? (batch.index + fraction) / batch.total : fraction;
      opts.onProgress({ stage, fraction, label, overall });
    };
    const cancelled = () => !!opts.signal?.aborted;

    // Dependencies with no results at all are built first (stale ones are left as they are).
    for (const d of def.deps) {
      if (!this.entries.get(n)?.get(d)) {
        await this.run(d, { ...opts, n, force: false });
      }
    }
    if (cancelled()) throw new CancelledError();

    const grid = makeGrid(n);
    const want = this.actual(id, n);
    const e = editsOf(this.current, id);
    let base: StageOutputs;
    let regenerated = false;
    const archived = this.archive.get(`${n}|${id}|${want.gen}`);
    if (!opts.force && existing && existing.genHash === want.gen) {
      base = existing.base;
    } else if (!opts.force && archived) {
      base = archived.base;
    } else {
      regenerated = true;
      const entries = this.entries.get(n)!;
      const slice = def.inputsOf(this.current);
      const ctx: StageContext = {
        stage: id,
        grid,
        n,
        inputs: this.current,
        slice,
        rng: makeRng(this.current.seed, id),
        upstream: (dep) => {
          if (!allDeps(def).includes(dep))
            throw new Error(`stage "${id}" did not declare "${dep}" as a dependency`);
          const o = entries.get(dep)?.outputs;
          if (!o) throw new Error(`stage "${dep}" has no results`);
          return o;
        },
        has: (dep) => allDeps(def).includes(dep) && !!entries.get(dep),
        raster: (layer) => {
          const owner = stageOfLayer(layer);
          const r =
            owner && allDeps(def).includes(owner)
              ? entries.get(owner)?.outputs.rasters[layer]
              : undefined;
          if (!r) throw new Error(`layer "${layer}" is not available to stage "${id}"`);
          return r;
        },
        progress: (f, label) => report(id, Math.max(0, Math.min(1, f)), label),
        get cancelled() {
          return cancelled();
        },
        throwIfCancelled: () => {
          if (cancelled()) throw new CancelledError();
        },
        importField: (ref) => {
          const img = this.resolveImport(ref);
          if (!img) return null;
          const d = Math.PI / 180;
          return fromEquirect(grid, img.pixels, img.width, img.height, {
            latMin: ref.latMinDeg * d,
            latMax: ref.latMaxDeg * d,
            lonMin: ref.lonMinDeg * d,
            lonMax: ref.lonMaxDeg * d,
            smooth: ref.smooth ?? ref.kind === "heightmap",
          });
        },
      };
      report(id, 0);
      const result = await def.run(ctx);
      if (cancelled()) throw new CancelledError();
      for (const [layer, r] of Object.entries(result.rasters)) {
        if (r.length !== grid.count) {
          throw new Error(
            `stage "${id}" layer "${layer}" has ${r.length} cells, expected ${grid.count}`,
          );
        }
      }
      // Keep feature ids steady across regeneration (names and links hang on them).
      // At a resolution that has not built this stage yet, ids are carried over from another
      // resolution's features (the coarse preview and the full build name the same places), with
      // a wider tolerance because cell centres differ.
      const sameN = existing?.base.features;
      const other = sameN ? undefined : this.featuresAtOtherResolution(id, n);
      const matched = matchFeatures(
        sameN ?? other ?? [],
        result.features,
        other ? 0.14 : undefined,
      );
      base = { rasters: result.rasters, features: matched.features };
      report(id, 1);
    }

    const outputs = applyLocks(id, applyEdits(id, base, e.ops, grid), e.locks, grid);
    return {
      stage: id,
      n,
      genHash: want.gen,
      editsHash: want.edits,
      finalHash: want.final,
      base,
      outputs,
      before: existing?.outputs ?? null,
      regenerated,
    };
  }
}

// ---- Internals ---------------------------------------------------------------------------------------------

interface Expected {
  gen: string;
  edits: string;
  final: string;
}

/** Every stage a stage reads, the ones it needs and the ones it uses when they are there. */
const allDeps = (d: StageDef): readonly StageId[] =>
  d.optionalDeps && d.optionalDeps.length > 0 ? [...d.deps, ...d.optionalDeps] : d.deps;

function hashes(
  inputs: WorldInputs,
  def: StageDef,
  depFinal: (dep: StageId) => string | null,
  optionalFinal: (dep: StageId) => string | null,
): Expected {
  const gen = stableHash({
    v: HASH_VERSION,
    stage: def.id,
    seed: inputs.seed,
    slice: def.inputsOf(inputs) ?? null,
    deps: def.deps.map((d) => [d, depFinal(d)]),
    // Left out when there are none, so stages without optional parts hash as they always did.
    ...(def.optionalDeps && def.optionalDeps.length > 0
      ? { optional: def.optionalDeps.map((d) => [d, optionalFinal(d)]) }
      : {}),
  });
  const edits = stableHash(editsOf(inputs, def.id));
  return { gen, edits, final: stableHash({ gen, edits }) };
}

function topoOrder(defs: Map<StageId, StageDef>): StageId[] {
  const out: StageId[] = [];
  const state = new Map<StageId, 1 | 2>();
  const visit = (id: StageId, path: StageId[]) => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1)
      throw new Error(`stage dependency cycle: ${[...path, id].join(" -> ")}`);
    const def = defs.get(id);
    if (!def) throw new Error(`stage "${id}" is depended on but not registered`);
    state.set(id, 1);
    for (const d of allDeps(def)) {
      // An optional stage that is not in this pipeline is simply not there to be read.
      if (!def.deps.includes(d) && !defs.has(d)) continue;
      visit(d, [...path, id]);
    }
    state.set(id, 2);
    out.push(id);
  };
  const ids = [...defs.keys()].sort((a, b) => defs.get(a)!.number - defs.get(b)!.number);
  for (const id of ids) visit(id, []);
  return out;
}
