/**
 * The World Wizard's controller: everything the screen does that is not drawing. It holds the
 * world's inputs and their undo history, talks to the engine (a pipeline in a worker), keeps the
 * latest frame to draw from, runs the coarse-then-full pattern, holds the before/after comparison,
 * and saves the inputs to the server. The React page only reads its `state` and calls its methods.
 *
 * The pattern the spec asks for: after a run, a coarse world (PREVIEW_N) is built first and drawn
 * at once; the full resolution (FULL_N) is then built in the background with progress and a
 * Cancel, and replaces the coarse picture when it is complete.
 */
import { WORLD_MAX_BYTES, type SaveWorldRequest, type WorldResponse } from "@frontier/schema";
import { isRangeLayer } from "../../wizard/stages/lifeIds.ts";
import {
  FULL_N,
  History,
  PREVIEW_N,
  type Grid,
  type ImportRef,
  type Raster,
  type StageId,
  type StageStatus,
  type WorldInputs,
  isStageLocked,
  lockRegion,
  lockStage,
  makeGrid,
  parseInputs,
  serialiseInputs,
  stageOfLayer,
  updateInputs,
} from "../../wizard/core/index.ts";
import {
  type Frame,
  type ImportPicture,
  type PreviewSummary,
  type PreviewWords,
  type RanRecord,
  type Snapshot,
  type StageRow,
  type WizardEngine,
  EMPTY_RAN,
  applyPatch,
  describePreview,
  erosionSentence,
  erosionSummary,
  isCancelled,
  stageLine,
} from "../../wizard/engine/index.ts";
import { settlementsSkipped } from "../../wizard/stages/civilisations.ts";

import { SHAPES } from "../../wizard/markers/sets.ts";
import {
  defaultMoonWorld,
  editMoonWorld,
  moonSurfaceOf,
  moonViewOf,
  pruneMoonWorlds,
} from "../../wizard/moon/surface.ts";
import { staleChain } from "./viewModel.ts";
import { civCompareLines } from "./civ/compareText.ts";

/** The share of the surface (0..1) that is land: above the sea in the first heights. */
function landShareOf(grid: Grid, heights: Raster | undefined, seaM: number): number | undefined {
  if (!heights) return undefined;
  let land = 0;
  for (let i = 0; i < grid.count; i++) if (heights[i]! > seaM) land += grid.area[i]!;
  return land / (4 * Math.PI);
}

export interface WorldsApi {
  world(id: string): Promise<WorldResponse>;
  saveWorld(id: string, body: SaveWorldRequest): Promise<WorldResponse>;
}

export type SaveState = "saved" | "saving" | "failed" | "stale";

/** What one stage changed in a run of several. */
export interface BatchPart {
  stage: StageId;
  title: string;
  changed: boolean;
  /** "Climate: 0.2 °C cooler, rain −1%." */
  line: string;
  /** The per-layer sentences behind the line, for a "Details" fold. */
  details: string[];
}

export interface Compare {
  /** The stage whose layer the map shows (for a run of several, the one that changed most). */
  stage: StageId;
  summary: PreviewSummary;
  words: PreviewWords;
  before: Frame;
  after: Frame;
  /**
   * The history (or the species) is among what was run: the new world is a coarse sketch of it,
   * while `before` is the full-size world the person was looking at, when there was one.
   */
  sketch?: boolean;
  /** Present when several stages were run together: one comparison, one Confirm or Cancel. */
  batch?: { parts: BatchPart[] };
  /**
   * A Given picture is being replaced: its stage was opened for this one run and goes back to
   * locked on Confirm (as one undo step) or stays exactly as it was on Cancel.
   */
  given?: { stages: StageId[] };
}

/** The inputs without the stage locks of `stages`: how a locked stage is opened for one run. */
export function openStages(inputs: WorldInputs, stages: readonly StageId[]): WorldInputs {
  return updateInputs(inputs, (d) => {
    d.locks = d.locks.filter((l) => !(l.kind === "stage" && stages.includes(l.stage)));
  });
}

export interface SessionState {
  phase: "loading" | "ready" | "failed";
  error: string | null;
  /** The world is not there (a 404): trying again cannot help. */
  missing: boolean;
  name: string;
  /** What the screen works on: the planet's inputs, or (on a moon) the moon's working view of them. */
  inputs: WorldInputs;
  /** The planet's own inputs, the saved world; the same as `inputs` unless a moon is open. */
  home: WorldInputs;
  /** The id of the moon whose surface is open, or null for the planet. */
  body: string | null;
  canUndo: boolean;
  canRedo: boolean;
  /** The name of the step Undo would take back ("Nadaae: planet d distance"), or null. */
  undoLabel: string | null;
  stages: StageRow[];
  /** What each stage that is out of date last ran with (saved with the world, see engine/ran.ts). */
  ran: RanRecord;
  /** The world has been built at least once, so reopening it builds it again. */
  built: boolean;
  /** What the map draws: the coarse world, then the full one. Null before anything is built. */
  frame: Frame | null;
  /** Work the person waits for (a coarse run or preview). */
  busy: { label: string; fraction: number } | null;
  /** The full resolution being built in the background. */
  refining: { fraction: number } | null;
  /**
   * The frame drawn is the coarse one and the full-size one is on its way. What a coarse run
   * makes of the people and the species (their names, their number) is not what the full-size run
   * will make, so the screen shows it as a sketch until the full size lands.
   */
  fullPending: boolean;
  /** The sea level being dragged, before it is let go. */
  liveSeaM: number | null;
  compare: Compare | null;
  /** How the last comparison ended, so the screen can go back to what it showed before it. */
  compareEnded: "kept" | "cancelled" | null;
  save: { state: SaveState; message: string };
  /** A sentence for a polite live region. */
  notice: string;
  /** The asset ids of imported pictures the world refers to but that could not be found or read. */
  missingImports: string[];
  /** What the places are drawn with on every map of this world: "shapes" or a marker set's name. */
  markers: string;
}

/** The imported pictures in a set of inputs, once each. */
export function importRefs(inputs: WorldInputs): ImportRef[] {
  const out = new Map<string, ImportRef>();
  for (const r of [inputs.stages.crust.import, inputs.stages.height.import]) {
    if (r && !out.has(r.assetId)) out.set(r.assetId, r);
  }
  return [...out.values()];
}

/** Whether inputs hold work a re-roll of the seed would throw away. */
export function hasManualWork(inputs: WorldInputs): boolean {
  return (
    inputs.edits.length > 0 ||
    inputs.userFeatures.length > 0 ||
    inputs.locks.some((l) => l.kind !== "stage")
  );
}

/**
 * The record the server keeps: the inputs, plus what the page remembers beside them. `have` is
 * the stages that had results and `ran` what the ones that are out of date last ran with; without
 * them (a world saved by an older version, or a new one) everything is built from the inputs.
 */
export function recordOf(
  inputs: WorldInputs,
  built: boolean,
  parts?: { have: readonly StageId[]; ran: RanRecord },
  markers: string = SHAPES,
  moons?: Record<string, MoonParts>,
): Record<string, unknown> {
  const wizard: Record<string, unknown> = { built };
  if (parts && built) {
    wizard.have = parts.have;
    if (parts.ran.versions.length > 0) wizard.ran = parts.ran;
  }
  // The marker set is how the maps look, not what the world is: it is kept here, beside the
  // inputs, so choosing one never makes a stage out of date. Shapes is the absence of a choice.
  if (markers && markers !== SHAPES) wizard.markers = { set: markers };
  // What each moon's surface had built (a moon never opened has nothing here).
  if (moons && Object.keys(moons).length > 0) wizard.moons = moons;
  return { ...(JSON.parse(serialiseInputs(inputs)) as Record<string, unknown>), wizard };
}

/** What one moon's surface had built when the world was saved (see `recordOf`). */
export interface MoonParts {
  built: boolean;
  have: StageId[];
  ran?: RanRecord;
}

/** The stages that have results, for `recordOf`. */
export function stagesWithResults(rows: readonly StageRow[]): StageId[] {
  return rows.filter((r) => r.built && r.hasOutputs).map((r) => r.id);
}

/** Reads the saved part of `recordOf` back; null for a record that has none. */
function savedParts(raw: unknown): { have: StageId[]; ran: RanRecord } | null {
  const w = (raw as { wizard?: { have?: unknown; ran?: unknown } } | null)?.wizard;
  if (!w || !Array.isArray(w.have)) return null;
  const ran = w.ran as RanRecord | undefined;
  const ok =
    ran && Array.isArray(ran.versions) && ran.stages && typeof ran.stages === "object" ? ran : null;
  return { have: w.have.filter((x): x is StageId => typeof x === "string"), ran: ok ?? EMPTY_RAN };
}

/** Reads what each moon's surface had built, from a saved record; nothing for a world with none. */
export function savedMoonParts(raw: unknown): Record<string, MoonParts> {
  const m = (raw as { wizard?: { moons?: unknown } } | null)?.wizard?.moons;
  const out: Record<string, MoonParts> = {};
  if (!m || typeof m !== "object") return out;
  for (const [id, v] of Object.entries(m as Record<string, unknown>)) {
    const w = v as { built?: unknown; have?: unknown; ran?: unknown } | null;
    if (!w || w.built !== true || !Array.isArray(w.have)) continue;
    const ran = w.ran as RanRecord | undefined;
    const ok =
      ran && Array.isArray(ran.versions) && ran.stages && typeof ran.stages === "object"
        ? ran
        : undefined;
    out[id] = {
      built: true,
      have: w.have.filter((x): x is StageId => typeof x === "string"),
      ...(ok ? { ran: ok } : {}),
    };
  }
  return out;
}

/**
 * The marker set a saved world draws its places with. A world saved before there was a choice (or
 * with anything unreadable here) draws the wizard's own shapes.
 */
export function savedMarkers(raw: unknown): string {
  const set = (raw as { wizard?: { markers?: { set?: unknown } } } | null)?.wizard?.markers?.set;
  return typeof set === "string" && set.trim() ? set : SHAPES;
}

const LAST_MARKERS = "frontier.wizard.markers";

/** The marker set this author chose last, in this browser: a new world starts with it. */
export function lastMarkers(): string {
  try {
    return localStorage.getItem(LAST_MARKERS) || SHAPES;
  } catch {
    return SHAPES;
  }
}

function rememberMarkers(set: string): void {
  try {
    localStorage.setItem(LAST_MARKERS, set);
  } catch {
    // A browser that keeps nothing: the next new world starts with shapes.
  }
}

/** Bytes kept free under the server's limit, for what it adds around the inputs. */
const SIZE_MARGIN = 4096;

/**
 * The moon whose surface a step changed, "" for the planet's own (or neither). A step that changes
 * one moon's work only is that moon's; anything else is the planet's.
 */
export function changedBody(a: WorldInputs, b: WorldInputs): string | null {
  const ids = new Set([...Object.keys(a.moonWorlds ?? {}), ...Object.keys(b.moonWorlds ?? {})]);
  const moons = [...ids].filter(
    (id) => JSON.stringify(a.moonWorlds?.[id]) !== JSON.stringify(b.moonWorlds?.[id]),
  );
  if (moons.length !== 1) return null;
  const strip = (w: WorldInputs) => serialiseInputs({ ...w, moonWorlds: undefined });
  return strip(a) === strip(b) ? moons[0]! : null;
}

const failureText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const codeOf = (e: unknown): string => (e as { code?: string } | null)?.code ?? "";

export interface SessionOptions {
  worldId: string;
  api: WorldsApi;
  engine: WizardEngine;
  /** Makes an engine for a moon's surface (it runs the moon's stages, not the planet's). */
  moonEngine?: () => WizardEngine;
  /** Build the full resolution in the background after a run. Default true. */
  refine?: boolean;
  /** Milliseconds to wait after a change before saving. Default 700. */
  saveDelay?: number;
  /** Fetches and decodes an imported picture again when a world is opened; null when it is gone. */
  loadImport?: (ref: ImportRef) => Promise<ImportPicture | null>;
}

/** What the screen holds for one body (the planet or a moon) while another is open. */
interface Slice {
  stages: StageRow[];
  ran: RanRecord;
  built: boolean;
  frame: Frame | null;
  dataVersion: string;
  opened: { have: StageId[]; ran: RanRecord } | null;
  reopened: boolean;
}

export class WizardSession {
  state: SessionState;
  private readonly listeners = new Set<() => void>();
  private history: History;
  private revision = 1;
  private disposed = false;
  private refineJob: { cancel(): void; done: Promise<unknown> } | null = null;
  private busyJob: { cancel(): void } | null = null;
  private dataVersion = "";
  /** A reopened world builds its full resolution as it was saved, stale stages included. */
  private reopened = false;
  /** What a saved world said it had, until it has been built again (so a failed open loses nothing). */
  private opened: { have: StageId[]; ran: RanRecord } | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private saving = false;
  private dirty = false;
  /** Serialises everything that changes the world, so a slider drag cannot overtake itself. */
  private chain: Promise<unknown> = Promise.resolve();
  /** What each stage's status was when the world left a set of inputs, to restore it on a return. */
  private readonly seen = new WeakMap<WorldInputs, Map<StageId, StageStatus>>();
  /** The moon whose surface is open (null: the planet). One engine and one slice per moon visited. */
  private bodyId: string | null = null;
  private readonly moonEngines = new Map<string, WizardEngine>();
  private readonly slices = new Map<string, Slice>();
  /** What each moon had built when the world was opened, for moons not visited since. */
  private savedMoons: Record<string, MoonParts> = {};

  /** The engine of the body that is open. */
  private get engine(): WizardEngine {
    return (this.bodyId && this.moonEngines.get(this.bodyId)) || this.o.engine;
  }

  /** A replaced Given picture being compared: the inputs it started from and the ones Confirm keeps. */
  private givenRun: {
    label: string;
    stages: StageId[];
    fn: (d: WorldInputs) => void;
  } | null = null;
  /** Pairs of inputs a Given replacement stepped between: Undo and Redo make the locked stage again. */
  /** Locked stages of the planet to make again when it is opened (an Undo or Redo done on a moon). */
  private readonly pendingRemake = new Set<StageId>();
  private readonly replacePairs: { a: WorldInputs; b: WorldInputs; stages: StageId[] }[] = [];

  constructor(private readonly o: SessionOptions) {
    const inputs = parseInputs({});
    this.history = new History(inputs);
    this.state = {
      phase: "loading",
      error: null,
      missing: false,
      name: "",
      inputs,
      home: inputs,
      body: null,
      canUndo: false,
      canRedo: false,
      undoLabel: null,
      stages: [],
      ran: EMPTY_RAN,
      built: false,
      frame: null,
      busy: null,
      refining: null,
      fullPending: false,
      liveSeaM: null,
      compare: null,
      compareEnded: null,
      save: { state: "saved", message: "Saved" },
      notice: "",
      missingImports: [],
      markers: SHAPES,
    };
  }

  // ---- Store plumbing ---------------------------------------------------------------------------

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = (): SessionState => this.state;

  private set(patch: Partial<SessionState>): void {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  private queue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => undefined);
    return next;
  }

  dispose(): void {
    if (this.saveTimer) void this.flushSave();
    this.disposed = true;
    if (this.catchUpTimer) clearTimeout(this.catchUpTimer);
    this.cancelRefine();
    this.o.engine.dispose();
    for (const e of this.moonEngines.values()) e.dispose();
    this.moonEngines.clear();
    this.listeners.clear();
  }

  // ---- Loading --------------------------------------------------------------------------------------

  async load(): Promise<void> {
    try {
      const { world } = await this.o.api.world(this.o.worldId);
      await this.adopt(world);
    } catch (e) {
      this.set({
        phase: "failed",
        error: failureText(e),
        missing: (e as { status?: number } | null)?.status === 404,
      });
    }
  }

  /** Takes a server record as the world: inputs, name, revision; builds it again if it was built. */
  private async adopt(world: WorldResponse["world"]): Promise<void> {
    const raw = world.inputs as { wizard?: { built?: boolean } };
    const parts = savedParts(world.inputs);
    this.opened = parts;
    this.reopened = parts !== null;
    let inputs = parseInputs(world.inputs);
    inputs = updateInputs(inputs, (d) => {
      d.name = world.name;
    });
    this.revision = world.revision;
    this.history = new History(inputs);
    this.cancelRefine();
    // Another version of the world: every moon's surface starts again from what was saved.
    this.bodyId = null;
    for (const e of this.moonEngines.values()) e.dispose();
    this.moonEngines.clear();
    this.slices.clear();
    this.savedMoons = savedMoonParts(world.inputs);
    // Imported pictures come first: the first build must find them.
    const missing = await this.restoreImports(inputs, parts?.ran);
    const snap = await this.engine.setInputs(inputs);
    const built = raw.wizard?.built === true;
    this.dataVersion = snap.version;
    this.set({
      phase: "ready",
      error: null,
      missing: false,
      name: world.name,
      inputs,
      home: inputs,
      body: null,
      canUndo: false,
      canRedo: false,
      undoLabel: null,
      stages: snap.stages,
      ran: snap.ran,
      built,
      frame: null,
      compare: null,
      missingImports: missing,
      markers: savedMarkers(world.inputs),
      save: { state: "saved", message: "Saved" },
    });
    if (built) {
      // Each stage is built as it was when the world was saved: the ones whose inputs have
      // changed since stay out of date, showing their old results, until the person re-runs them.
      await this.buildCoarse(
        parts ? { scope: "restore", ...parts } : { scope: "all" },
        "Opening the world",
      );
    }
  }

  // ---- Imported pictures ---------------------------------------------------------------------------------

  /** Fetches every imported picture the inputs refer to and gives it to the engine. Returns the ones that failed. */
  private async restoreImports(inputs: WorldInputs, ran?: RanRecord): Promise<string[]> {
    const missing: string[] = [];
    // The pictures that stages that are out of date were built from count too.
    const refs = new Map<string, ImportRef>();
    for (const r of importRefs(inputs)) refs.set(r.assetId, r);
    for (const v of ran?.versions ?? []) {
      for (const r of importRefs(applyPatch(inputs, v)))
        if (!refs.has(r.assetId)) refs.set(r.assetId, r);
    }
    for (const ref of refs.values()) {
      let picture: ImportPicture | null = null;
      try {
        picture = (await this.o.loadImport?.(ref)) ?? null;
      } catch {
        picture = null;
      }
      if (picture) await this.o.engine.registerImport(ref.assetId, picture);
      else missing.push(ref.assetId);
    }
    return missing;
  }

  /** Hands the engine a picture just chosen, before the inputs that refer to it are set. */
  async registerImport(assetId: string, picture: ImportPicture): Promise<void> {
    await this.o.engine.registerImport(assetId, picture);
    if (this.state.missingImports.includes(assetId)) {
      this.set({ missingImports: this.state.missingImports.filter((a) => a !== assetId) });
    }
  }

  // ---- Running ---------------------------------------------------------------------------------------

  private cancelRefine(): void {
    this.refineJob?.cancel();
    this.refineJob = null;
    if (this.state.refining) this.set({ refining: null });
  }

  /** Cancels what the person is waiting for (a coarse run) or, failing that, the background build. */
  cancel(): void {
    if (this.busyJob) this.busyJob.cancel();
    else {
      this.cancelRefine();
      // Stopped by the person: no full size is coming, so the coarse world is what there is.
      if (this.state.fullPending) this.set({ fullPending: false });
    }
  }

  private async buildCoarse(
    req:
      | { scope: "stage" | "from" | "all" | "stages"; stage?: StageId; stages?: StageId[] }
      | { scope: "restore"; have: StageId[]; ran: RanRecord },
    label: string,
  ): Promise<boolean> {
    this.cancelRefine();
    this.set({ busy: { label, fraction: 0 }, notice: `${label}…` });
    const onProgress = (p: { stage: StageId; overall: number }) =>
      this.set({
        busy: { label: stageName(this.state.stages, p.stage, label), fraction: p.overall },
      });
    const job =
      req.scope === "restore"
        ? this.engine.restore({ have: req.have, ran: req.ran, n: PREVIEW_N }, onProgress)
        : this.engine.run({ ...req, n: PREVIEW_N }, onProgress);
    this.busyJob = job;
    try {
      const { snapshot } = await job.done;
      this.busyJob = null;
      const frame = await this.engine.frame(PREVIEW_N);
      this.dataVersion = snapshot.version;
      this.opened = null;
      const wasBuilt = this.state.built;
      this.set({
        busy: null,
        stages: snapshot.stages,
        ran: snapshot.ran,
        frame,
        built: true,
        notice: "Built.",
      });
      // What each stage last ran with is saved too, so a run is saved even when it is not the first.
      if (!wasBuilt || req.scope !== "restore") this.scheduleSave();
      this.startRefine();
      return true;
    } catch (e) {
      this.busyJob = null;
      if (isCancelled(e)) {
        const snap = await this.engine.snapshot();
        this.set({ busy: null, notice: "Stopped.", stages: snap.stages, ran: snap.ran });
        return false;
      }
      this.set({ busy: null, notice: `Could not build: ${failureText(e)}` });
      return false;
    }
  }

  /** Builds the full resolution of every stage that is up to date, in the background. */
  private startRefine(): void {
    // While a comparison is open (or a replaced Given picture is being decided) the engine holds
    // results that may be thrown away: no full-size build is started from them.
    if (this.state.compare !== null || this.givenRun !== null) return;
    // Never two full-size builds at once: a new one takes the place of one still running.
    if (this.refineJob) this.cancelRefine();
    if (this.o.refine === false || this.disposed) {
      if (this.state.fullPending) this.set({ fullPending: false });
      return;
    }
    const stages = this.state.stages
      .filter((s) => s.built && s.hasOutputs && s.status !== "stale")
      .map((s) => s.id);
    if (stages.length === 0) {
      if (this.state.fullPending) this.set({ fullPending: false });
      return;
    }
    this.set({
      refining: { fraction: 0 },
      fullPending: true,
      notice: "Building the full resolution in the background.",
    });
    const onProgress = (p: { overall: number }) => this.set({ refining: { fraction: p.overall } });
    // A reopened world with stages out of date: they are built at full size as they were saved,
    // or the full picture could never be whole.
    const asSaved = this.reopened && this.state.ran.versions.length > 0;
    this.reopened = false;
    const job = asSaved
      ? this.engine.restore(
          { have: stagesWithResults(this.state.stages), ran: this.state.ran, n: FULL_N },
          onProgress,
        )
      : this.engine.run({ scope: "stages", stages, n: FULL_N }, onProgress);
    this.refineJob = job;
    // The body this build is for: a switch to another body while it ends must not take its result.
    const body = this.bodyId;
    const engine = this.engine;
    void job.done.then(
      async () => {
        if (this.refineJob !== job) return;
        this.refineJob = null;
        const full = await engine.frame(FULL_N);
        if (this.bodyId !== body) return;
        const coarse = this.state.frame;
        // Only a full world that has every layer the coarse one has can take its place. The ranges
        // of species are left out: each size picks its own set of species, so they differ.
        const whole = coarse
          ? Object.keys(coarse.rasters).every((k) => isRangeLayer(k) || k in full.rasters)
          : false;
        if (whole && this.state.compare === null) {
          this.set({
            refining: null,
            fullPending: false,
            frame: full,
            notice: "Full resolution ready.",
          });
        } else this.set({ refining: null, fullPending: false });
      },
      (e: unknown) => {
        // A build that was replaced or cancelled says nothing about the one that took its place.
        if (this.refineJob !== job || this.bodyId !== body) return;
        this.refineJob = null;
        this.set({
          refining: null,
          fullPending: false,
          ...(isCancelled(e) ? {} : { notice: `Full resolution failed: ${failureText(e)}` }),
        });
      },
    );
  }

  /** The linear first run: builds everything at once, with nothing to compare. */
  runAll(): Promise<boolean> {
    return this.queue(() => this.buildCoarse({ scope: "all" }, "Building the world"));
  }

  /**
   * "Run everything": the first build goes straight in; when stages already have results the new
   * ones are compared with them first, in one comparison for all the stages made again.
   */
  runEverything(): Promise<boolean> {
    const have = this.state.stages.some((s) => s.built && s.hasOutputs && !s.locked);
    if (!have) return this.runAll();
    return this.queue(() => this.previewBatch("all", undefined, "Running everything"));
  }

  /** Re-runs every stale stage, in order, with one comparison of what changed when any had results. */
  rerunDownstream(): Promise<boolean> {
    const first = this.state.stages.find((s) => s.built && s.status === "stale");
    if (!first) return Promise.resolve(true);
    // The stale stage and what follows it.
    const follows = new Set<StageId>([first.id]);
    for (const r of this.state.stages) if (r.deps.some((d) => follows.has(d))) follows.add(r.id);
    const have = this.state.stages.some(
      (s) => follows.has(s.id) && s.built && s.hasOutputs && !s.locked,
    );
    if (!have) {
      return this.queue(() =>
        this.buildCoarse({ scope: "from", stage: first.id }, "Re-running what follows"),
      );
    }
    return this.queue(() => this.previewBatch("from", first.id, "Re-running what follows"));
  }

  /** Runs several stages so that the person sees what changed before keeping it. */
  private async previewBatch(
    scope: "from" | "all" | "stages",
    stage: StageId | undefined,
    label: string,
    stages?: StageId[],
  ): Promise<boolean> {
    this.cancelRefine();
    this.set({ busy: { label, fraction: 0 }, notice: `${label}…` });
    const job = this.engine.previewBatch(
      { scope, ...(stage ? { stage } : {}), ...(stages ? { stages } : {}), n: PREVIEW_N },
      (p) =>
        this.set({
          busy: { label: stageName(this.state.stages, p.stage, label), fraction: p.overall },
        }),
    );
    this.busyJob = job;
    const seen = this.state.frame;
    try {
      const res = await job.done;
      this.busyJob = null;
      if (res.summaries.length === 0) {
        // Nothing was made again: there is nothing to compare.
        const snap = await this.engine.keepBatch();
        const frame = await this.engine.frame(PREVIEW_N);
        this.dataVersion = snap.version;
        this.set({
          busy: null,
          stages: snap.stages,
          ran: snap.ran,
          frame,
          notice: "Nothing needed running.",
        });
        this.scheduleSave();
        this.startRefine();
        return true;
      }
      const titleOf = (id: StageId) => this.state.stages.find((r) => r.id === id)?.title ?? id;
      const inputs = this.state.inputs;
      const grid = makeGrid(res.after.n);
      const rasterOf = (l: string) => res.after.rasters[l];
      const sea = inputs.planet.seaLevelM;
      const parts: BatchPart[] = res.summaries.map((summary) => {
        const w = describePreview(summary);
        const civ =
          summary.stage === "civilisations" && settlementsSkipped(inputs) === null
            ? civCompareLines(res.before.features, res.after.features)
            : null;
        const title = titleOf(summary.stage);
        const line = stageLine({
          stage: summary.stage,
          title,
          summary,
          erosion: summary.stage === "erosion" ? erosionSummary(grid, rasterOf, sea) : null,
          landShare: landShareOf(grid, rasterOf("height.v0"), sea),
          noLife: summary.stage === "civilisations" && settlementsSkipped(inputs) !== null,
        });
        return {
          stage: summary.stage,
          title,
          changed: line.changed,
          line: civ && line.changed ? `${title}: ${civ[0]}` : line.line,
          details: civ && line.changed ? civ.slice(1) : w.nothing ? [] : w.lines,
        };
      });
      const share = (s: PreviewSummary) =>
        Math.max(
          0,
          ...s.layers.map((l) => (Number.isFinite(l.changedFraction) ? l.changedFraction : 1)),
        );
      const main = res.summaries.reduce((a, b) => (share(b) > share(a) ? b : a));
      const changed = parts.filter((p) => p.changed);
      const sketch = res.summaries.some((x) => x.stage === "civilisations" || x.stage === "life");
      this.set({
        busy: null,
        compare: {
          stage: main.stage,
          summary: main,
          words: {
            lines: (changed.length > 0 ? changed : parts).map((p) => p.line),
            nothing: changed.length === 0,
          },
          before: sketch ? fullOr(seen, res.before) : res.before,
          after: res.after,
          ...(sketch ? { sketch } : {}),
          batch: { parts },
        },
        notice:
          changed.length === 0
            ? "Nothing changed."
            : "Compare before and after, then confirm or cancel.",
      });
      return true;
    } catch (e) {
      this.busyJob = null;
      const snap = await this.engine.snapshot();
      this.set({
        busy: null,
        stages: snap.stages,
        ran: snap.ran,
        notice: isCancelled(e) ? "Stopped." : `Could not run: ${failureText(e)}`,
      });
      return false;
    }
  }

  /** "Run" on one stage: the first run goes straight in; a re-run shows before and after. */
  runStage(stage: StageId): Promise<boolean> {
    const row = this.state.stages.find((s) => s.id === stage);
    if (!row || !row.built || row.locked) return Promise.resolve(false);
    if (!row.hasOutputs) {
      return this.queue(() => this.buildCoarse({ scope: "stage", stage }, `Building ${row.title}`));
    }
    return this.queue(() => this.previewStage(stage, row.title));
  }

  /**
   * Makes a stage again at once, with no comparison to confirm: for a quick stage whose settings
   * the person is drawing by hand (the plates), so the map follows the brush.
   */
  remake(stage: StageId): Promise<boolean> {
    const row = this.state.stages.find((s) => s.id === stage);
    if (!row || !row.built || row.locked) return Promise.resolve(false);
    return this.queue(() => this.buildCoarse({ scope: "stage", stage }, `Making ${row.title}`));
  }

  private async previewStage(stage: StageId, title: string): Promise<boolean> {
    this.cancelRefine();
    this.set({
      busy: { label: `Previewing ${title}`, fraction: 0 },
      notice: `Previewing ${title}…`,
    });
    const job = this.engine.preview(stage, PREVIEW_N, (p) =>
      this.set({ busy: { label: `Previewing ${title}`, fraction: p.overall } }),
    );
    this.busyJob = job;
    const seen = this.state.frame;
    try {
      const pv = await job.done;
      this.busyJob = null;
      const words = this.wordsFor(stage, pv.summary, pv.before, pv.after);
      const sketch = stage === "civilisations" || stage === "life";
      this.set({
        busy: null,
        compare: {
          stage,
          summary: pv.summary,
          words,
          before: sketch ? fullOr(seen, pv.before) : pv.before,
          after: pv.after,
          ...(sketch ? { sketch } : {}),
        },
        notice: words.nothing
          ? "Nothing changed."
          : "Compare before and after, then confirm or cancel.",
      });
      return true;
    } catch (e) {
      this.busyJob = null;
      this.set({
        busy: null,
        notice: isCancelled(e) ? "Stopped." : `Could not preview: ${failureText(e)}`,
      });
      return false;
    }
  }

  /** What a single stage's before/after says: erosion in metres, civilisations in terms of life. */
  private wordsFor(
    stage: StageId,
    summary: PreviewSummary,
    before: Frame,
    after: Frame,
  ): PreviewWords {
    const inputs = this.state.inputs;
    if (stage === "erosion") {
      const e = erosionSummary(makeGrid(after.n), (l) => after.rasters[l], inputs.planet.seaLevelM);
      if (e) return { lines: [erosionSentence(e)], nothing: false };
    }
    if (stage === "civilisations" && settlementsSkipped(inputs) !== null) {
      return { lines: ["No life, so no settlements."], nothing: false };
    }
    if (stage === "civilisations") {
      const lines = civCompareLines(before.features, after.features);
      if (lines) return { lines, nothing: false };
    }
    return describePreview(summary);
  }

  /**
   * Runs the stages above the picked one that are out of date, and then the picked one, as one
   * comparison with one Confirm or Cancel. With nothing above it out of date, it is the plain Run.
   */
  runChain(stage: StageId): Promise<boolean> {
    const chain = staleChain(this.state.stages, stage);
    if (chain.length === 0) return this.runStage(stage);
    const list = [...chain.map((r) => r.id), stage];
    const have = this.state.stages.some((s) => list.includes(s.id) && s.hasOutputs);
    if (!have) {
      return this.queue(() =>
        this.buildCoarse({ scope: "stages", stages: list }, "Running what it reads"),
      );
    }
    return this.queue(() => this.previewBatch("stages", undefined, "Running what it reads", list));
  }

  /**
   * Replaces a picture whose stage is locked (Given). The stage stays locked and Given: it is
   * opened in the engine only, made again once, and shown before and after. Confirm puts the lock
   * back and records one undo step; Cancel puts the engine back and records nothing. Nothing that
   * comes later is run: it just goes out of date.
   */
  replaceGiven(label: string, stages: StageId[], fn: (d: WorldInputs) => void): Promise<boolean> {
    // A picture is the planet's: on a moon nothing is replaced (the buttons are hidden there too).
    if (this.bodyId) {
      this.set({ notice: "A picture is replaced on the planet, not on a moon." });
      return Promise.resolve(false);
    }
    return this.queue(async () => {
      const base = this.state.inputs;
      const next = updateInputs(base, fn);
      const open = openStages(next, stages);
      this.cancelRefine();
      // A catch-up waiting to start the full-size build must not build the picture being compared.
      if (this.catchUpTimer) clearTimeout(this.catchUpTimer);
      this.catchUpTimer = null;
      await this.engine.setInputs(open);
      this.givenRun = { label, stages, fn };
      const ok =
        stages.length === 1
          ? await this.previewStage(stages[0]!, this.titleOf(stages[0]!))
          : await this.previewBatch("stages", undefined, label, stages);
      const c = this.state.compare;
      if (!ok || !c) {
        this.givenRun = null;
        await this.engine.setInputs(base);
        return false;
      }
      this.set({
        compare: {
          ...c,
          given: { stages },
          words: {
            ...c.words,
            lines: [
              "Your picture replaces the Given one. The stage stays locked, and nothing after it is run.",
              ...c.words.lines,
            ],
          },
        },
      });
      return true;
    });
  }

  private titleOf(id: StageId): string {
    return this.state.stages.find((r) => r.id === id)?.title ?? id;
  }

  /**
   * Makes locked stages again under `inputs` (as the replacement and Undo and Redo need): the
   * engine is given the inputs with those stages open, makes them at both sizes, then is given
   * `inputs` back. The stages after them are not run.
   */
  private async remakeLocked(
    engine: WizardEngine,
    inputs: WorldInputs,
    stages: StageId[],
  ): Promise<void> {
    this.cancelRefine();
    await engine.setInputs(openStages(inputs, stages));
    for (const n of [PREVIEW_N, FULL_N]) await engine.run({ scope: "stages", stages, n }).done;
    const snap = await engine.setInputs(inputs);
    const frame = await engine.frame(PREVIEW_N);
    this.dataVersion = snap.version;
    this.set({ stages: snap.stages, ran: snap.ran, frame });
    this.startRefine();
  }

  confirmCompare(): Promise<void> {
    const c = this.state.compare;
    if (!c) return Promise.resolve();
    const given = c.given && this.givenRun ? this.givenRun : null;
    if (given) {
      this.givenRun = null;
      return this.queue(async () => {
        const snap = c.batch
          ? await this.engine.keepBatch()
          : await this.engine.commit(c.stage, c.summary.n);
        this.dataVersion = snap.version;
        this.set({ compare: null, compareEnded: "kept", stages: snap.stages, ran: snap.ran });
        // The full size is made while the stage is still open, then the lock goes back.
        await this.engine.run({ scope: "stages", stages: given.stages, n: FULL_N }).done;
        const base = this.state.inputs;
        this.leave();
        const next = this.history.apply(given.label, given.fn);
        this.set({
          inputs: next,
          canUndo: this.history.canUndo,
          canRedo: this.history.canRedo,
          undoLabel: this.history.undoLabels.at(-1) ?? null,
        });
        await this.push(next);
        this.scheduleSave();
        this.replacePairs.push({ a: base, b: this.state.inputs, stages: given.stages });
        const frame = await this.engine.frame(PREVIEW_N);
        this.set({ frame, notice: "Kept the new picture. Undo puts the old one back." });
        this.startRefine();
      });
    }
    return this.queue(async () => {
      const snap = c.batch
        ? await this.engine.keepBatch()
        : await this.engine.commit(c.stage, c.summary.n);
      const frame = await this.engine.frame(PREVIEW_N);
      this.dataVersion = snap.version;
      this.set({
        compare: null,
        compareEnded: "kept",
        stages: snap.stages,
        ran: snap.ran,
        frame,
        notice: "Kept the new version.",
      });
      this.scheduleSave();
      this.startRefine();
    });
  }

  cancelCompare(): Promise<void> {
    const c = this.state.compare;
    if (!c) return Promise.resolve();
    this.set({ compare: null, compareEnded: "cancelled", notice: "Kept the old version." });
    const given = c.given;
    this.givenRun = null;
    return this.queue(async () => {
      const snap = c.batch
        ? await this.engine.revertBatch()
        : await this.engine.discard(c.stage, c.summary.n);
      this.set({ stages: snap.stages, ran: snap.ran });
      // A replaced Given picture: the stage is locked again with the picture it had.
      if (given) {
        const back = await this.engine.setInputs(this.state.inputs);
        this.set({ stages: back.stages, ran: back.ran });
      }
      this.startRefine();
    });
  }

  // ---- Changing the inputs ---------------------------------------------------------------------------------

  /** Applies new inputs to the engine and refreshes what the page shows from it. */
  private async push(home: WorldInputs): Promise<Snapshot> {
    // On a moon the engine works on the moon's view of the planet's inputs.
    let next = home;
    if (this.bodyId) {
      const view = moonViewOf(home, this.bodyId);
      if (!view) {
        // The moon is gone (or too small now): back to the planet, which is what is saved.
        this.set({ home, notice: "That moon no longer has a surface, so this is the planet." });
        await this.enter(null);
        return this.engine.snapshot();
      }
      next = view;
    }
    const wasRefining = this.refineJob !== null;
    this.cancelRefine();
    const snap = await this.engine.setInputs(next);
    let frame = this.state.frame;
    let pending = this.state.fullPending;
    // Edits and locks are applied by the pipeline at once, so the data may have changed. The coarse
    // world is drawn now; the full one is built again once the changes have stopped coming.
    if (snap.version !== this.dataVersion && this.state.built) {
      frame = await this.engine.frame(PREVIEW_N);
      pending = this.o.refine !== false;
      this.scheduleCatchUp();
    } else if (wasRefining && this.state.built) {
      // An edit that changes no data (the sky, say) still stopped the full-size build: start it again.
      this.scheduleCatchUp();
    }
    this.dataVersion = snap.version;
    this.set({
      inputs: next,
      home,
      name: home.name,
      stages: snap.stages,
      ran: snap.ran,
      frame,
      fullPending: pending,
      compare: null,
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      undoLabel: this.history.undoLabels.at(-1) ?? null,
    });
    return snap;
  }

  /** Notes what each stage's status is under the inputs the world is about to leave. */
  private leave(): void {
    this.seen.set(this.state.inputs, new Map(this.state.stages.map((r) => [r.id, r.status])));
  }

  /** One undoable change to the inputs. Never runs anything: dependants just become stale. */
  edit(label: string, fn: (draft: WorldInputs) => void, coalesceKey?: string): Promise<void> {
    this.leave();
    const body = this.bodyId;
    let next: WorldInputs;
    if (body) {
      // A change on a moon's surface: made on its working view, and carried into the planet's
      // record (the one thing saved and undone) by editMoonWorld, which touches nothing else.
      const name = moonSurfaceOf(this.state.home, body);
      const prefix = name.ok ? name.surface.label : "Moon";
      next = this.history.apply(
        `${prefix}: ${label}`,
        (d) => editMoonWorld(d, body, fn),
        coalesceKey ? `${body}:${coalesceKey}` : undefined,
      );
    } else {
      next = this.history.apply(
        label,
        (d) => {
          fn(d);
          // A moon taken away takes its surface with it.
          pruneMoonWorlds(d);
        },
        coalesceKey,
      );
    }
    this.set({
      inputs: body ? (moonViewOf(next, body) ?? next) : next,
      home: next,
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      undoLabel: this.history.undoLabels.at(-1) ?? null,
    });
    return this.queue(async () => {
      // A brush stroke makes many steps in a row: when a newer one is already waiting,
      // this one is skipped, since the newer one carries everything.
      if (coalesceKey?.startsWith("stroke:") && this.state.home !== next) return;
      await this.push(next);
      this.scheduleSave();
    });
  }

  private catchUpTimer: ReturnType<typeof setTimeout> | null = null;
  private scheduleCatchUp(): void {
    if (this.catchUpTimer) clearTimeout(this.catchUpTimer);
    this.catchUpTimer = setTimeout(() => {
      this.catchUpTimer = null;
      void this.catchUp();
    }, 300);
  }

  /**
   * Locks discs of one stage: each captures the stage's values inside it, from the finest
   * resolution that is built (a lock taken from the coarse world would pin coarse values), and
   * the lot is one undoable step.
   */
  async lockAreas(
    stage: StageId,
    discs: readonly { id: string; centre: [number, number, number]; radius: number }[],
    label: string,
  ): Promise<void> {
    if (discs.length === 0) return;
    const frame = await this.queue(async () => {
      const coarse = this.state.frame;
      if (!coarse) return null;
      const layers = Object.keys(coarse.rasters).filter((l) => stageOfLayer(l) === stage);
      try {
        const full = await this.engine.frame(FULL_N);
        if (layers.length > 0 && layers.every((l) => l in full.rasters)) return full;
      } catch {
        // No full-size world: the coarse one is what there is.
      }
      return coarse;
    });
    if (!frame) return;
    const grid = makeGrid(frame.n);
    const rasters: Frame["rasters"] = {};
    for (const [id, r] of Object.entries(frame.rasters))
      if (stageOfLayer(id) === stage) rasters[id] = r;
    const layers = Object.keys(rasters);
    const locks = discs.map((d) =>
      lockRegion(grid, { rasters, features: [] }, stage, layers, d.centre, d.radius, d.id),
    );
    await this.edit(label, (d) => void d.locks.push(...locks));
  }

  /**
   * After a brush stroke: builds the full resolution again in the background. (The edits were
   * already applied to the full-size results by the pipeline, so this is quick.)
   */
  catchUp(): Promise<void> {
    if (this.catchUpTimer) clearTimeout(this.catchUpTimer);
    this.catchUpTimer = null;
    return this.queue(async () => {
      if (this.state.built && this.state.busy === null && this.state.compare === null)
        this.startRefine();
    });
  }

  rename(name: string): Promise<void> {
    const t = name.trim().slice(0, 120);
    if (!t || t === this.state.name || this.bodyId) return Promise.resolve();
    return this.edit(
      "Rename",
      (d) => {
        d.name = t;
      },
      "name",
    );
  }

  setLiveSea(metres: number | null): void {
    this.set({ liveSeaM: metres });
  }

  /** Lets go of the sea-level handle: the coast is already where it was dragged, now the inputs follow. */
  commitSea(metres: number): Promise<void> {
    this.set({ liveSeaM: null });
    if (this.bodyId || metres === this.state.inputs.planet.seaLevelM) return Promise.resolve();
    return this.edit(
      "Sea level",
      (d) => {
        d.planet.seaLevelM = metres;
      },
      "sea",
    );
  }

  toggleLock(stage: StageId): Promise<void> {
    const locked = isStageLocked(this.state.inputs.locks, stage);
    return this.edit(locked ? "Unlock a stage" : "Lock a stage", (d) => {
      d.locks = locked
        ? d.locks.filter((l) => !(l.kind === "stage" && l.stage === stage))
        : [...d.locks, lockStage(stage)];
    });
  }

  /** A new seed: every stage that is not locked is made again. */
  rerollSeed(seed = Math.floor(Math.random() * 1_000_000)): Promise<void> {
    return this.edit("New seed", (d) => {
      d.seed = seed;
    }).then(() => {
      if (this.state.built) return void this.runAll();
    });
  }

  undo(): Promise<void> {
    return this.step(() => this.history.undo(), "Undone", this.history.undoLabels.at(-1) ?? "");
  }
  redo(): Promise<void> {
    return this.step(() => this.history.redo(), "Redone", this.history.redoLabels.at(-1) ?? "");
  }

  private step(move: () => WorldInputs | null, notice: string, label: string): Promise<void> {
    const from = this.state.inputs;
    const fromHome = this.state.home;
    const next = move();
    if (!next) return Promise.resolve();
    // (`from` is still the inputs the stages were last read against.)
    this.seen.set(from, new Map(this.state.stages.map((r) => [r.id, r.status])));
    const view = this.bodyId ? moonViewOf(next, this.bodyId) : next;
    this.set({ inputs: view ?? next, home: next });
    return this.queue(async () => {
      // What each stage's status was is noted under the inputs the engine reads: the moon's view.
      const then = this.seen.get(view ?? next);
      const snap = await this.push(next);
      const changed = changedBody(fromHome, next);
      const where =
        changed === this.bodyId
          ? ""
          : changed
            ? ` That step was on ${moonSurfaceOf(next, changed).ok ? "a moon" : "a moon that is gone"}, not on this one.`
            : " That step was on the planet, not on this moon.";
      this.set({ notice: `${notice.replace(/\.$/, "")}${label ? `: ${label}` : ""}.${where}` });
      this.scheduleSave();
      // A run that was replaced since comes back from the pipeline's memory of it, so going back
      // returns the map as it was and not just the numbers.
      const restore = snap.stages
        .filter((s) => s.built && s.hasOutputs && s.status === "stale")
        .filter((s) => {
          const was = then?.get(s.id);
          return was === "generated" || was === "edited";
        })
        .map((s) => s.id);
      if (restore.length > 0)
        await this.buildCoarse({ scope: "stages", stages: restore }, "Restoring");
      // Going back over (or forward over) a replaced Given picture: its locked stage is made again.
      // (The pairs are of the planet's inputs. On a moon the planet is made again when it is opened.)
      const pair = this.replacePairs.find(
        (p) => (p.a === fromHome && p.b === next) || (p.b === fromHome && p.a === next),
      );
      if (pair) {
        if (this.bodyId) for (const st of pair.stages) this.pendingRemake.add(st);
        else if (this.state.built) await this.remakeLocked(this.o.engine, next, pair.stages);
      }
    });
  }

  /**
   * The best world there is for pictures and maps: the full resolution once it is built (this
   * waits for the background build), else the coarse one. Null before anything is built.
   */
  async fullFrame(): Promise<Frame | null> {
    const job = this.refineJob;
    if (job) await job.done.catch(() => undefined);
    const coarse = this.state.frame;
    if (!coarse) return null;
    const full = await this.engine.frame(FULL_N);
    return Object.keys(coarse.rasters).every((k) => isRangeLayer(k) || k in full.rasters)
      ? full
      : coarse;
  }

  // ---- A moon's surface -----------------------------------------------------------------------------------------

  /** The saved record of what each moon with a surface had built. */
  private moonPartsToSave(): Record<string, MoonParts> {
    const out: Record<string, MoonParts> = {};
    for (const id of Object.keys(this.state.home.moonWorlds ?? {})) {
      const parts = this.partsOfMoon(id);
      if (parts) out[id] = parts;
    }
    return out;
  }

  private partsOfMoon(id: string): MoonParts | null {
    if (id === this.bodyId) {
      if (!this.state.built) return null;
      const p = this.opened ?? { have: stagesWithResults(this.state.stages), ran: this.state.ran };
      return { built: true, have: p.have, ...(p.ran.versions.length > 0 ? { ran: p.ran } : {}) };
    }
    const sl = this.slices.get(id);
    if (sl) {
      if (!sl.built) return null;
      const p = sl.opened ?? { have: stagesWithResults(sl.stages), ran: sl.ran };
      return { built: true, have: p.have, ...(p.ran.versions.length > 0 ? { ran: p.ran } : {}) };
    }
    return this.savedMoons[id] ?? null;
  }

  private takeSlice(): Slice {
    const s = this.state;
    return {
      stages: s.stages,
      ran: s.ran,
      built: s.built,
      frame: s.frame,
      dataVersion: this.dataVersion,
      opened: this.opened,
      reopened: this.reopened,
    };
  }

  private moonEngineFor(id: string): WizardEngine | null {
    let e = this.moonEngines.get(id);
    if (!e && this.o.moonEngine) {
      e = this.o.moonEngine();
      this.moonEngines.set(id, e);
    }
    return e ?? null;
  }

  /**
   * Opens a moon's surface (id) or goes back to the planet (null). Both are the same world: the
   * undo history and the save are shared, and each body keeps what it had built.
   */
  setBody(id: string | null): Promise<boolean> {
    if (id === this.bodyId) return Promise.resolve(true);
    return this.queue(() => this.enter(id));
  }

  /**
   * Makes the moon a world to work on, without opening it: it is kept from "Generate moons" and
   * given the surface it starts with. False for a moon with no surface (too small, or gone).
   */
  makeMoonWorld(id: string): Promise<boolean> {
    const status = moonSurfaceOf(this.state.home, id);
    if (!status.ok) return Promise.resolve(false);
    const label = status.surface.label;
    const fresh = !this.state.home.moonWorlds?.[id];
    const go = fresh
      ? this.edit(`Open ${label} as a world`, (d) => {
          const m = d.system?.moons.find((x) => x.id === id);
          if (m) m.locked = true;
          (d.moonWorlds ??= {})[id] ??= defaultMoonWorld();
        })
      : Promise.resolve();
    return go.then(() => true);
  }

  /** Makes the moon a world to work on and opens it. */
  async openMoonWorld(id: string): Promise<boolean> {
    return (await this.makeMoonWorld(id)) && this.setBody(id);
  }

  private async enter(id: string | null): Promise<boolean> {
    if (id === this.bodyId) return true;
    const home = this.state.home;
    const view = id ? moonViewOf(home, id) : home;
    if (!view || (id && !this.moonEngineFor(id))) {
      this.set({ notice: "That moon has no surface to open." });
      return false;
    }
    // Leave what is on the screen as it is: a comparison not yet confirmed is put away.
    const c = this.state.compare;
    if (c) {
      if (c.batch) await this.engine.revertBatch();
      else await this.engine.discard(c.stage, c.summary.n);
      // A replaced Given picture that was being compared: the planet's engine has its stage open.
      if (this.givenRun) {
        this.givenRun = null;
        await this.engine.setInputs(home);
      }
    }
    this.cancelRefine();
    this.slices.set(this.bodyId ?? "", this.takeSlice());
    this.bodyId = id;
    const snap = await this.engine.setInputs(view);
    const sl = this.slices.get(id ?? "");
    let frame: Frame | null = null;
    let built = false;
    if (sl) {
      built = sl.built;
      this.opened = sl.opened;
      this.reopened = sl.reopened;
      if (built) {
        frame =
          sl.frame && sl.dataVersion === snap.version
            ? sl.frame
            : await this.engine.frame(PREVIEW_N);
      }
    } else {
      const saved = id ? this.savedMoons[id] : undefined;
      this.opened = saved ? { have: saved.have, ran: saved.ran ?? EMPTY_RAN } : null;
      this.reopened = this.opened !== null;
    }
    this.dataVersion = snap.version;
    this.set({
      body: id,
      inputs: view,
      home,
      stages: snap.stages,
      ran: snap.ran,
      built,
      frame,
      compare: null,
      compareEnded: null,
      busy: null,
      refining: null,
      fullPending: false,
      liveSeaM: null,
      notice: id ? `Opened ${view.name}.` : "Back on the planet.",
    });
    if (!sl) {
      // A moon's first opening in this visit: as it was saved, or built now (it is quick).
      const saved = this.opened;
      if (saved) await this.buildCoarse({ scope: "restore", ...saved }, "Opening the moon");
      else if (id) await this.buildCoarse({ scope: "all" }, "Building the moon");
    } else if (built && frame && frame.n !== FULL_N) this.startRefine();
    // Undo or Redo of a replaced picture done on a moon: the planet's locked stage is made again now.
    if (!id && this.pendingRemake.size > 0) {
      const stages = [...this.pendingRemake];
      this.pendingRemake.clear();
      if (this.state.built) await this.remakeLocked(this.o.engine, this.state.inputs, stages);
    }
    return true;
  }

  // ---- Markers ----------------------------------------------------------------------------------------------------

  /**
   * Chooses what the places are drawn with ("shapes" or a marker set's name). It is saved with the
   * world and remembered for the next new world. Nothing is run and no stage goes out of date: the
   * inputs are not touched, and it is not a step of undo.
   */
  setMarkers(set: string): void {
    const next = set.trim() || SHAPES;
    if (next === this.state.markers) return;
    rememberMarkers(next);
    this.set({ markers: next });
    this.scheduleSave();
  }

  // ---- Saving ----------------------------------------------------------------------------------------------------

  private scheduleSave(): void {
    this.dirty = true;
    this.set({ save: { state: "saving", message: "Saving…" } });
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flushSave(), this.o.saveDelay ?? 700);
  }

  async flushSave(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (this.saving || !this.dirty) return;
    this.saving = true;
    this.dirty = false;
    try {
      const s = this.state;
      const planet = this.bodyId ? this.slices.get("") : undefined;
      const record = recordOf(
        s.home,
        planet ? planet.built : s.built,
        planet
          ? (planet.opened ?? { have: stagesWithResults(planet.stages), ran: planet.ran })
          : (this.opened ?? { have: stagesWithResults(s.stages), ran: s.ran }),
        s.markers,
        this.moonPartsToSave(),
      );
      // The server refuses a world over its limit; say so here, in words, before trying.
      // The server measures the whole record with its envelope: keep a margin under its limit.
      const bytes = new TextEncoder().encode(JSON.stringify(record)).length;
      if (bytes > WORLD_MAX_BYTES - SIZE_MARGIN) {
        this.saving = false;
        this.dirty = true;
        this.set({
          save: {
            state: "failed",
            message: `Not saved: this world is too big to keep (${(bytes / 1048576).toFixed(1)} MB of ${WORLD_MAX_BYTES / 1048576} MB). Take some work off a moon's surface, or remove a moon.`,
          },
        });
        return;
      }
      const res = await this.o.api.saveWorld(this.o.worldId, {
        name: s.name,
        inputs: record,
        revision: this.revision,
      });
      this.revision = res.world.revision;
      this.saving = false;
      if (this.dirty) return void this.flushSave();
      this.set({ save: { state: "saved", message: "Saved" } });
    } catch (e) {
      this.saving = false;
      this.dirty = true;
      if (codeOf(e) === "stale_revision") {
        this.set({
          save: { state: "stale", message: "Another device changed this world." },
        });
      } else {
        this.set({ save: { state: "failed", message: `Not saved: ${failureText(e)}` } });
      }
    }
  }

  retrySave(): void {
    this.scheduleSave();
  }

  /** After another device saved first: take its version, or keep mine on top of it. */
  async resolveStale(keep: "theirs" | "mine"): Promise<void> {
    try {
      const { world } = await this.o.api.world(this.o.worldId);
      if (keep === "theirs") {
        this.dirty = false;
        await this.queue(() => this.adopt(world));
      } else {
        this.revision = world.revision;
        this.scheduleSave();
      }
    } catch (e) {
      this.set({ save: { state: "failed", message: `Not saved: ${failureText(e)}` } });
    }
  }
}

/** The full-size world the person was looking at, when there is one; else the coarse one. */
function fullOr(seen: Frame | null, coarse: Frame): Frame {
  return seen && seen.n === FULL_N ? seen : coarse;
}

function stageName(rows: StageRow[], id: StageId, fallback: string): string {
  const t = rows.find((r) => r.id === id)?.title;
  return t ? `${fallback.replace(/…$/, "")}: ${t}` : fallback;
}
