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
import type { SaveWorldRequest, WorldResponse } from "@frontier/schema";
import {
  FULL_N,
  History,
  PREVIEW_N,
  type ImportRef,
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
  type Snapshot,
  type StageRow,
  type WizardEngine,
  describePreview,
  isCancelled,
} from "../../wizard/engine/index.ts";

export interface WorldsApi {
  world(id: string): Promise<WorldResponse>;
  saveWorld(id: string, body: SaveWorldRequest): Promise<WorldResponse>;
}

export type SaveState = "saved" | "saving" | "failed" | "stale";

export interface Compare {
  stage: StageId;
  summary: PreviewSummary;
  words: PreviewWords;
  before: Frame;
  after: Frame;
}

export interface SessionState {
  phase: "loading" | "ready" | "failed";
  error: string | null;
  name: string;
  inputs: WorldInputs;
  canUndo: boolean;
  canRedo: boolean;
  stages: StageRow[];
  /** The world has been built at least once, so reopening it builds it again. */
  built: boolean;
  /** What the map draws: the coarse world, then the full one. Null before anything is built. */
  frame: Frame | null;
  /** Work the person waits for (a coarse run or preview). */
  busy: { label: string; fraction: number } | null;
  /** The full resolution being built in the background. */
  refining: { fraction: number } | null;
  /** The sea level being dragged, before it is let go. */
  liveSeaM: number | null;
  compare: Compare | null;
  save: { state: SaveState; message: string };
  /** A sentence for a polite live region. */
  notice: string;
  /** The asset ids of imported pictures the world refers to but that could not be found or read. */
  missingImports: string[];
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

/** The record the server keeps: the inputs, plus what the page remembers beside them. */
export function recordOf(inputs: WorldInputs, built: boolean): Record<string, unknown> {
  return { ...(JSON.parse(serialiseInputs(inputs)) as Record<string, unknown>), wizard: { built } };
}

const failureText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const codeOf = (e: unknown): string => (e as { code?: string } | null)?.code ?? "";

export interface SessionOptions {
  worldId: string;
  api: WorldsApi;
  engine: WizardEngine;
  /** Build the full resolution in the background after a run. Default true. */
  refine?: boolean;
  /** Milliseconds to wait after a change before saving. Default 700. */
  saveDelay?: number;
  /** Fetches and decodes an imported picture again when a world is opened; null when it is gone. */
  loadImport?: (ref: ImportRef) => Promise<ImportPicture | null>;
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
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private saving = false;
  private dirty = false;
  /** Serialises everything that changes the world, so a slider drag cannot overtake itself. */
  private chain: Promise<unknown> = Promise.resolve();
  /** What each stage's status was when the world left a set of inputs, to restore it on a return. */
  private readonly seen = new WeakMap<WorldInputs, Map<StageId, StageStatus>>();

  constructor(private readonly o: SessionOptions) {
    const inputs = parseInputs({});
    this.history = new History(inputs);
    this.state = {
      phase: "loading",
      error: null,
      name: "",
      inputs,
      canUndo: false,
      canRedo: false,
      stages: [],
      built: false,
      frame: null,
      busy: null,
      refining: null,
      liveSeaM: null,
      compare: null,
      save: { state: "saved", message: "Saved" },
      notice: "",
      missingImports: [],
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
    this.listeners.clear();
  }

  // ---- Loading --------------------------------------------------------------------------------------

  async load(): Promise<void> {
    try {
      const { world } = await this.o.api.world(this.o.worldId);
      await this.adopt(world);
    } catch (e) {
      this.set({ phase: "failed", error: failureText(e) });
    }
  }

  /** Takes a server record as the world: inputs, name, revision; builds it again if it was built. */
  private async adopt(world: WorldResponse["world"]): Promise<void> {
    const raw = world.inputs as { wizard?: { built?: boolean } };
    let inputs = parseInputs(world.inputs);
    inputs = updateInputs(inputs, (d) => {
      d.name = world.name;
    });
    this.revision = world.revision;
    this.history = new History(inputs);
    this.cancelRefine();
    // Imported pictures come first: the first build must find them.
    const missing = await this.restoreImports(inputs);
    const snap = await this.o.engine.setInputs(inputs);
    const built = raw.wizard?.built === true;
    this.dataVersion = snap.version;
    this.set({
      phase: "ready",
      error: null,
      name: world.name,
      inputs,
      canUndo: false,
      canRedo: false,
      stages: snap.stages,
      built,
      frame: null,
      compare: null,
      missingImports: missing,
      save: { state: "saved", message: "Saved" },
    });
    if (built) await this.buildCoarse({ scope: "all" }, "Opening the world");
  }

  // ---- Imported pictures ---------------------------------------------------------------------------------

  /** Fetches every imported picture the inputs refer to and gives it to the engine. Returns the ones that failed. */
  private async restoreImports(inputs: WorldInputs): Promise<string[]> {
    const missing: string[] = [];
    for (const ref of importRefs(inputs)) {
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
    else this.cancelRefine();
  }

  private async buildCoarse(
    req: { scope: "stage" | "from" | "all" | "stages"; stage?: StageId; stages?: StageId[] },
    label: string,
  ): Promise<boolean> {
    this.cancelRefine();
    this.set({ busy: { label, fraction: 0 }, notice: `${label}…` });
    const job = this.o.engine.run({ ...req, n: PREVIEW_N }, (p) =>
      this.set({
        busy: { label: stageName(this.state.stages, p.stage, label), fraction: p.overall },
      }),
    );
    this.busyJob = job;
    try {
      const { snapshot } = await job.done;
      this.busyJob = null;
      const frame = await this.o.engine.frame(PREVIEW_N);
      this.dataVersion = snapshot.version;
      const wasBuilt = this.state.built;
      this.set({ busy: null, stages: snapshot.stages, frame, built: true, notice: "Built." });
      if (!wasBuilt) this.scheduleSave();
      this.startRefine();
      return true;
    } catch (e) {
      this.busyJob = null;
      if (isCancelled(e)) {
        this.set({
          busy: null,
          notice: "Stopped.",
          stages: (await this.o.engine.snapshot()).stages,
        });
        return false;
      }
      this.set({ busy: null, notice: `Could not build: ${failureText(e)}` });
      return false;
    }
  }

  /** Builds the full resolution of every stage that is up to date, in the background. */
  private startRefine(): void {
    if (this.o.refine === false || this.disposed) return;
    const stages = this.state.stages
      .filter((s) => s.built && s.hasOutputs && s.status !== "stale")
      .map((s) => s.id);
    if (stages.length === 0) return;
    this.set({
      refining: { fraction: 0 },
      notice: "Building the full resolution in the background.",
    });
    const job = this.o.engine.run({ scope: "stages", stages, n: FULL_N }, (p) =>
      this.set({ refining: { fraction: p.overall } }),
    );
    this.refineJob = job;
    void job.done.then(
      async () => {
        if (this.refineJob !== job) return;
        this.refineJob = null;
        const full = await this.o.engine.frame(FULL_N);
        const coarse = this.state.frame;
        // Only a full world that has every layer the coarse one has can take its place.
        const whole = coarse ? Object.keys(coarse.rasters).every((k) => k in full.rasters) : false;
        if (whole && this.state.compare === null) {
          this.set({ refining: null, frame: full, notice: "Full resolution ready." });
        } else this.set({ refining: null });
      },
      (e: unknown) => {
        if (this.refineJob === job) this.refineJob = null;
        this.set({
          refining: null,
          ...(isCancelled(e) ? {} : { notice: `Full resolution failed: ${failureText(e)}` }),
        });
      },
    );
  }

  /** The linear first run, and "Run everything". */
  runAll(): Promise<boolean> {
    return this.queue(() => this.buildCoarse({ scope: "all" }, "Building the world"));
  }

  /** Re-runs every stale stage, in order. */
  rerunDownstream(): Promise<boolean> {
    const first = this.state.stages.find((s) => s.built && s.status === "stale");
    if (!first) return Promise.resolve(true);
    return this.queue(() =>
      this.buildCoarse({ scope: "from", stage: first.id }, "Re-running what follows"),
    );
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

  private async previewStage(stage: StageId, title: string): Promise<boolean> {
    this.cancelRefine();
    this.set({
      busy: { label: `Previewing ${title}`, fraction: 0 },
      notice: `Previewing ${title}…`,
    });
    const job = this.o.engine.preview(stage, PREVIEW_N, (p) =>
      this.set({ busy: { label: `Previewing ${title}`, fraction: p.overall } }),
    );
    this.busyJob = job;
    try {
      const pv = await job.done;
      this.busyJob = null;
      const words = describePreview(pv.summary);
      this.set({
        busy: null,
        compare: { stage, summary: pv.summary, words, before: pv.before, after: pv.after },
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

  confirmCompare(): Promise<void> {
    const c = this.state.compare;
    if (!c) return Promise.resolve();
    return this.queue(async () => {
      const snap = await this.o.engine.commit(c.stage, c.summary.n);
      const frame = await this.o.engine.frame(PREVIEW_N);
      this.dataVersion = snap.version;
      this.set({ compare: null, stages: snap.stages, frame, notice: "Kept the new version." });
      this.startRefine();
    });
  }

  cancelCompare(): Promise<void> {
    const c = this.state.compare;
    if (!c) return Promise.resolve();
    this.set({ compare: null, notice: "Kept the old version." });
    return this.queue(async () => {
      const snap = await this.o.engine.discard(c.stage, c.summary.n);
      this.set({ stages: snap.stages });
    });
  }

  // ---- Changing the inputs ---------------------------------------------------------------------------------

  /** Applies new inputs to the engine and refreshes what the page shows from it. */
  private async push(next: WorldInputs): Promise<Snapshot> {
    this.cancelRefine();
    const snap = await this.o.engine.setInputs(next);
    let frame = this.state.frame;
    // Edits and locks are applied by the pipeline at once, so the data may have changed. The coarse
    // world is drawn now; the full one is built again once the changes have stopped coming.
    if (snap.version !== this.dataVersion && this.state.built) {
      frame = await this.o.engine.frame(PREVIEW_N);
      this.scheduleCatchUp();
    }
    this.dataVersion = snap.version;
    this.set({
      inputs: next,
      name: next.name,
      stages: snap.stages,
      frame,
      compare: null,
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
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
    const next = this.history.apply(label, fn, coalesceKey);
    this.set({ inputs: next, canUndo: this.history.canUndo, canRedo: this.history.canRedo });
    return this.queue(async () => {
      // A brush stroke makes many steps in a row: when a newer one is already waiting,
      // this one is skipped, since the newer one carries everything.
      if (coalesceKey?.startsWith("stroke:") && this.state.inputs !== next) return;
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
        const full = await this.o.engine.frame(FULL_N);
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
      if (this.state.built && this.state.busy === null) this.startRefine();
    });
  }

  rename(name: string): Promise<void> {
    const t = name.trim().slice(0, 120);
    if (!t || t === this.state.name) return Promise.resolve();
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
    if (metres === this.state.inputs.planet.seaLevelM) return Promise.resolve();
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
    return this.step(() => this.history.undo(), "Undone.");
  }
  redo(): Promise<void> {
    return this.step(() => this.history.redo(), "Redone.");
  }

  private step(move: () => WorldInputs | null, notice: string): Promise<void> {
    const from = this.state.inputs;
    const next = move();
    if (!next) return Promise.resolve();
    // (`from` is still the inputs the stages were last read against.)
    this.seen.set(from, new Map(this.state.stages.map((r) => [r.id, r.status])));
    this.set({ inputs: next });
    return this.queue(async () => {
      const then = this.seen.get(next);
      const snap = await this.push(next);
      this.set({ notice });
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
    const full = await this.o.engine.frame(FULL_N);
    return Object.keys(coarse.rasters).every((k) => k in full.rasters) ? full : coarse;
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
      const res = await this.o.api.saveWorld(this.o.worldId, {
        name: s.name,
        inputs: recordOf(s.inputs, s.built),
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

function stageName(rows: StageRow[], id: StageId, fallback: string): string {
  const t = rows.find((r) => r.id === id)?.title;
  return t ? `${fallback.replace(/…$/, "")}: ${t}` : fallback;
}
