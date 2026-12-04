/**
 * The engine itself: owns one `Pipeline` and answers the requests of protocol.ts. It does not know
 * whether it lives in a Web Worker (worker.ts) or on the main thread (client.ts's fallback); it
 * is given a function to send replies with and is fed requests with `receive`.
 *
 * Requests run one at a time, in the order they arrive, so a `setInputs` sent after a run waits for
 * it. `cancel` is the exception: it only sets a flag on the run it names. A stage's own code is one
 * synchronous stretch (a second or so at full size), so a cancel takes effect when the stage that
 * is running finishes, which is why runs go stage by stage with a pause between them in which
 * messages can arrive.
 */
import {
  CancelledError,
  type Feature,
  PREVIEW_N,
  Pipeline,
  diffOutputs,
  makeGrid,
  type Raster,
  type StageId,
  type StageOutputs,
  type WorldInputs,
  defaultInputs,
  stageOfLayer,
} from "../core/index.ts";
import { registerWizardStages } from "../stages/index.ts";
import { moonStageDefs } from "../stages/moon.ts";
import {
  type Envelope,
  type BatchPreviewResult,
  type Frame,
  type ImportPicture,
  type PreviewResult,
  type Progress,
  type Reply,
  type Request,
  type RunReport,
  type RunRequest,
  type RestoreRequest,
  type RunResult,
  type Snapshot,
  type StageRow,
  buffersOf,
} from "./protocol.ts";
import { explainStale } from "./reasons.ts";
import {
  type Patch,
  type Projection,
  type RanRecord,
  applyPatch,
  diffPatch,
  projectOf,
  trimPatch,
} from "./ran.ts";

export type Send = (message: Reply, transfer?: Transferable[]) => void;

export interface HostOptions {
  /**
   * Copy every raster that is sent. True in a worker (the copies are transferred away, so the
   * pipeline's cache must not be what travels); false on the main thread, where the drawing code
   * only reads them and a copy would be a waste.
   */
  copy: boolean;
  /** "moon": this engine builds a moon's surface, with the moon's own set of stages. */
  body?: "moon";
}

/** Lets other messages (a cancel, a drawing frame) through before the next stage starts. */
const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface Note {
  /** What the stage's slice of the inputs was when it last ran. */
  slice: unknown;
  seed: number;
  /** A counter, to tell which of two stages ran more recently. */
  at: number;
  /** What the stage read of the inputs when it ran. */
  own: Projection;
  /** The same for each stage it was built from, as those stages' results were when it ran. */
  chain: Partial<Record<StageId, Projection>>;
}

export class EngineHost {
  private readonly pipeline: Pipeline;
  private readonly imports = new Map<string, ImportPicture>();
  private readonly notes = new Map<StageId, Note>();
  private clock = 0;
  /** Takes back the batch run that is waiting to be kept or reverted. */
  private batchUndo: (() => void) | null = null;
  private readonly aborts = new Map<number, { aborted: boolean }>();
  private queue: Promise<void> = Promise.resolve();
  /** Identity of each output set, so a frame's version changes exactly when its data does. */
  private readonly ids = new WeakMap<StageOutputs, number>();
  private nextId = 1;

  constructor(
    private readonly options: HostOptions,
    inputs?: WorldInputs,
  ) {
    registerWizardStages();
    this.pipeline = this.make(inputs);
  }

  private make(inputs: WorldInputs | undefined): Pipeline {
    // The pipeline needs inputs to exist; the first `setInputs` replaces these.
    const start = inputs ?? defaultInputs(1, "Untitled world");
    return new Pipeline(start, {
      ...(this.options.body === "moon" ? { stages: moonStageDefs() } : {}),
      resolution: PREVIEW_N,
      resolveImport: (ref) => this.imports.get(ref.assetId),
    });
  }

  /** Takes one message from the page; answers through `send`. */
  receive(message: Envelope, send: Send): void {
    if (message.type === "cancel") {
      const flag = this.aborts.get(message.target);
      if (flag) flag.aborted = true;
      send({ id: message.id, kind: "reply", ok: true, value: null });
      return;
    }
    // The flag exists from the moment the request arrives, so a cancel that comes while it is still
    // waiting its turn is not lost.
    const flag = { aborted: false };
    this.aborts.set(message.id, flag);
    this.queue = this.queue.then(() => this.answer(message, flag, send));
  }

  private async answer(message: Envelope, flag: { aborted: boolean }, send: Send): Promise<void> {
    try {
      const value = await this.handle(message, flag, (progress) =>
        send({ id: message.id, kind: "progress", progress }),
      );
      send(
        { id: message.id, kind: "reply", ok: true, value },
        this.options.copy ? buffersOf(value) : [],
      );
    } catch (e) {
      const cancelled = e instanceof CancelledError;
      send({
        id: message.id,
        kind: "reply",
        ok: false,
        cancelled,
        error: cancelled ? "cancelled" : e instanceof Error ? e.message : String(e),
      });
    } finally {
      this.aborts.delete(message.id);
    }
  }

  private async handle(
    m: Request,
    flag: { aborted: boolean },
    onProgress: (p: Progress) => void,
  ): Promise<unknown> {
    switch (m.type) {
      case "setInputs":
        // A change of inputs abandons a run that was waiting to be kept.
        this.revertBatch();
        this.pipeline.setInputs(m.inputs);
        return this.snapshot();
      case "snapshot":
        return this.snapshot();
      case "run":
        return this.run(m, flag, onProgress);
      case "frame":
        return this.frame(m.n);
      case "preview":
        return this.preview(m.stage, m.n, flag, onProgress);
      case "previewBatch":
        return this.previewBatch(m, flag, onProgress);
      case "keepBatch":
        this.batchUndo = null;
        return this.snapshot();
      case "revertBatch":
        this.revertBatch();
        return this.snapshot();
      case "restore":
        return this.restore(m, flag, onProgress);
      case "commit":
        this.pipeline.commit(m.stage, m.n);
        this.noteRan(m.stage);
        return this.snapshot();
      case "discard":
        this.pipeline.discard(m.stage, m.n);
        return this.snapshot();
      case "registerImport":
        this.imports.set(m.assetId, m.picture);
        return null;
      case "cancel":
        return null;
    }
  }

  // ---- Reading ------------------------------------------------------------------------------------

  /**
   * The stages a stage is built from, directly or not, in run order. The stages it only uses when
   * they have results (`optionalDeps`) count when they are in `optionalIn`.
   */
  private ancestors(stage: StageId, optionalIn?: ReadonlySet<StageId>): StageId[] {
    const seen = new Set<StageId>();
    const visit = (id: StageId) => {
      const def = this.pipeline.def(id);
      const reads = [...def.deps, ...(def.optionalDeps ?? []).filter((d) => optionalIn?.has(d))];
      for (const d of reads) {
        if (!seen.has(d)) {
          seen.add(d);
          visit(d);
        }
      }
    };
    visit(stage);
    return this.pipeline
      .stages(PREVIEW_N)
      .map((s) => s.id)
      .filter((id) => seen.has(id));
  }

  /** Notes what a stage that just ran was built from, and from what its upstream was built. */
  private noteRan(stage: StageId): void {
    const p = this.pipeline;
    const inputs = p.inputs;
    // Stages that were built along the way (a missing dependency) were not noted when they ran.
    for (const id of this.ancestors(stage, this.built())) {
      if (!this.notes.has(id) && p.outputs(id, PREVIEW_N)) this.noteOne(id, inputs);
    }
    this.noteOne(stage, inputs);
  }

  /** The stages that have results at the coarse size. */
  private built(): Set<StageId> {
    const p = this.pipeline;
    return new Set(
      p
        .stages(PREVIEW_N)
        .filter((s) => p.outputs(s.id, PREVIEW_N))
        .map((s) => s.id),
    );
  }

  private noteOne(stage: StageId, inputs: WorldInputs): void {
    const chain: Partial<Record<StageId, Projection>> = {};
    for (const id of this.ancestors(stage, this.built())) {
      const n = this.notes.get(id);
      if (n) chain[id] = n.own;
    }
    this.notes.set(stage, {
      slice: this.pipeline.def(stage).inputsOf(inputs),
      seed: inputs.seed,
      at: ++this.clock,
      own: projectOf(inputs, stage),
      chain,
    });
  }

  /** What each stage last ran with, as differences from the current inputs: the part to save. */
  private ranRecord(): RanRecord {
    const p = this.pipeline;
    const now = p.inputs;
    const versions: Patch[] = [];
    const index = new Map<string, number>();
    const intern = (patch: Patch): number => {
      const key = JSON.stringify(patch);
      let at = index.get(key);
      if (at === undefined) {
        at = versions.length;
        versions.push(patch);
        index.set(key, at);
      }
      return at;
    };
    const patchFor = (id: StageId, old: Projection): number | undefined => {
      const cut = trimPatch(diffPatch(projectOf(now, id), old), now, p.def(id).inputsOf);
      return cut ? intern(cut) : undefined;
    };
    const stages: RanRecord["stages"] = {};
    for (const row of p.stages(PREVIEW_N)) {
      const note = this.notes.get(row.id);
      if (!note || !p.outputs(row.id, PREVIEW_N)) continue;
      const own = patchFor(row.id, note.own);
      const chain: Partial<Record<StageId, number>> = {};
      for (const [id, old] of Object.entries(note.chain) as [StageId, Projection][]) {
        const at = patchFor(id, old);
        if (at !== undefined) chain[id] = at;
      }
      const entry: { own?: number; chain?: Partial<Record<StageId, number>> } = {};
      if (own !== undefined) entry.own = own;
      if (Object.keys(chain).length > 0) entry.chain = chain;
      if (entry.own !== undefined || entry.chain) stages[row.id] = entry;
    }
    return { versions, stages };
  }

  /**
   * Builds the stages that had results when the world was saved, each as it was then (from what
   * it last ran with), and leaves them with the current inputs set, so the ones whose inputs have
   * changed since read as out of date and keep showing their old results.
   */
  private async restore(
    req: RestoreRequest,
    flag: { aborted: boolean },
    onProgress: (p: Progress) => void,
  ): Promise<RunResult> {
    const p = this.pipeline;
    const current = p.inputs;
    this.batchUndo = null;
    // Only the size being built is forgotten: a full-size build must not undo the coarse world.
    p.clear(req.n);
    if (req.n === PREVIEW_N) this.notes.clear();
    const have = p
      .stages(req.n)
      .filter((s) => s.built && req.have.includes(s.id))
      .map((s) => s.id);
    const haveSet = new Set(have);
    const versionOf = (at: number | undefined): WorldInputs =>
      at === undefined ? current : applyPatch(current, req.ran.versions[at]);
    const plans = new Map<
      StageId,
      { own: WorldInputs; chain: Partial<Record<StageId, WorldInputs>>; order: StageId[] }
    >();
    for (const id of have) {
      const rec = req.ran.stages[id];
      const order = this.ancestors(id, haveSet).filter((a) => p.def(a).built);
      const chain: Partial<Record<StageId, WorldInputs>> = {};
      for (const a of order) chain[a] = versionOf(rec?.chain?.[a]);
      plans.set(id, { own: versionOf(rec?.own), chain, order });
    }
    const report: RunReport = { ran: [], skipped: [] };
    // Later stages first: building one rebuilds what it reads, so the earlier stages are built
    // last and end as they were.
    for (let k = have.length - 1; k >= 0; k--) {
      const id = have[k]!;
      const plan = plans.get(id)!;
      for (const a of [...plan.order, id]) {
        if (flag.aborted) throw new CancelledError();
        p.setInputs(a === id ? plan.own : plan.chain[a]!);
        await p.run(a, { n: req.n, signal: flag });
      }
      report.ran.push({ stage: id, action: "generated" });
      onProgress({ stage: id, fraction: 1, overall: (have.length - k) / have.length });
      await breathe();
    }
    p.setInputs(current);
    if (req.n !== PREVIEW_N) return { report, snapshot: this.snapshot() };
    // The stages that were saved as out of date are older than the ones that were not.
    have.forEach((id, k) => {
      const plan = plans.get(id)!;
      const rec = req.ran.stages[id];
      const chain: Partial<Record<StageId, Projection>> = {};
      for (const a of plan.order) chain[a] = projectOf(plan.chain[a]!, a);
      this.notes.set(id, {
        slice: p.def(id).inputsOf(plan.own),
        seed: plan.own.seed,
        at: (rec ? 1 : 1000) + k,
        own: projectOf(plan.own, id),
        chain,
      });
    });
    this.clock = 2000;
    return { report, snapshot: this.snapshot() };
  }

  /** The panel's rows. Status is read at the coarse size, which is always built first. */
  snapshot(): Snapshot {
    const p = this.pipeline;
    const inputs = p.inputs;
    const rows = p.stages(PREVIEW_N);
    const stages: StageRow[] = rows.map((s) => {
      const detail = p.statusDetail(s.id, PREVIEW_N);
      const note = this.notes.get(s.id);
      let reason: string | null = null;
      if (s.status === "stale" && note) {
        const upstream = s.deps
          .filter((d) => {
            const dn = this.notes.get(d);
            return p.status(d, PREVIEW_N) === "stale" || (dn !== undefined && dn.at > note.at);
          })
          .map((d) => rows.find((r) => r.id === d)?.title ?? d);
        // A stage that reads something painted by hand is stale with no setting changed.
        const edited = s.deps
          .filter((d) => p.status(d, PREVIEW_N) === "edited")
          .map((d) => rows.find((r) => r.id === d)?.title ?? d);
        reason = explainStale({
          before: note.slice,
          after: p.def(s.id).inputsOf(inputs),
          seedBefore: note.seed,
          seedAfter: inputs.seed,
          upstream,
          edited,
        });
      }
      return {
        id: s.id,
        number: s.number,
        title: s.title,
        deps: s.deps,
        built: s.built,
        status: s.status,
        locked: detail.locked,
        hasOutputs: detail.hasOutputs,
        reason,
        optional: p.def(s.id).skipWhen !== undefined,
        off: p.isOff(s.id),
        ...(p.def(s.id).unavailable ? { unavailable: p.def(s.id).unavailable! } : {}),
      };
    });
    return {
      stages,
      version: this.versionAt(PREVIEW_N),
      resolutions: p.resolutions(),
      ran: this.ranRecord(),
    };
  }

  private idOf(o: StageOutputs): number {
    let id = this.ids.get(o);
    if (id === undefined) {
      id = this.nextId++;
      this.ids.set(o, id);
    }
    return id;
  }

  private versionAt(n: number): string {
    const parts: string[] = [];
    for (const s of this.pipeline.stages(n)) {
      const o = this.pipeline.outputs(s.id, n);
      parts.push(o ? String(this.idOf(o)) : "-");
    }
    return `${n}:${parts.join(".")}`;
  }

  private sent(r: Raster): Raster {
    return this.options.copy ? r.slice() : r;
  }

  /** The committed world at a grid size. */
  frame(n: number): Frame {
    const rasters: Record<string, Raster> = {};
    const features: Feature[] = [];
    for (const s of this.pipeline.stages(n)) {
      const o = this.pipeline.outputs(s.id, n);
      if (!o) continue;
      for (const [id, r] of Object.entries(o.rasters)) rasters[id] = this.sent(r);
      features.push(...o.features);
    }
    return {
      n,
      version: this.versionAt(n),
      rasters,
      features,
      ...(this.options.body === "moon" ? { body: "moon" as const } : {}),
    };
  }

  // ---- Running --------------------------------------------------------------------------------------

  private async run(
    req: RunRequest,
    flag: { aborted: boolean },
    onProgress: (p: Progress) => void,
  ): Promise<RunResult> {
    const p = this.pipeline;
    let list: StageId[];
    if (req.scope === "all") list = p.stages(req.n).map((s) => s.id);
    else if (req.scope === "stages") list = [...(req.stages ?? [])];
    else if (!req.stage) throw new Error(`a run of scope "${req.scope}" needs a stage`);
    else list = req.scope === "stage" ? [req.stage] : [req.stage, ...p.dependents(req.stage)];
    // An optional stage that is switched off is passed by, unless it is the one asked for.
    if (req.scope === "all" || req.scope === "from")
      list = list.filter((id) => id === req.stage || !p.isOff(id));

    const report: RunReport = { ran: [], skipped: [] };
    // Stages that come later are reported, not counted: the bar should reach the end.
    for (const id of list)
      if (!p.def(id).built) report.skipped.push({ stage: id, reason: "not-built" });
    list = list.filter((id) => p.def(id).built);
    const total = list.length;
    for (let k = 0; k < total; k++) {
      const id = list[k]!;
      if (flag.aborted) throw new CancelledError();
      const r = await p.run(id, {
        n: req.n,
        force: req.force ?? false,
        signal: flag,
        onProgress: (pr) => onProgress({ ...pr, overall: (k + pr.fraction) / total }),
      });
      if (r.action === "skipped-locked") report.skipped.push({ stage: id, reason: "locked" });
      else report.ran.push({ stage: id, action: r.action });
      // Only coarse results drive the panel's notes: they are what its statuses are read from.
      if (req.n === PREVIEW_N && r.action !== "skipped-locked") this.noteRan(id);
      onProgress({ stage: id, fraction: 1, overall: (k + 1) / total });
      await breathe();
    }
    if (flag.aborted) throw new CancelledError();
    return { report, snapshot: this.snapshot() };
  }

  private revertBatch(): void {
    this.batchUndo?.();
    this.batchUndo = null;
  }

  /**
   * Runs a stage and what follows (or everything), keeping what it replaces so `revertBatch` can
   * put it back, and says per stage what changed. The new results are in the pipeline already, so
   * `keepBatch` only lets go of the way back.
   */
  private async previewBatch(
    req: { scope: "from" | "all" | "stages"; stage?: StageId; stages?: StageId[]; n: number },
    flag: { aborted: boolean },
    onProgress: (p: Progress) => void,
  ): Promise<BatchPreviewResult> {
    const p = this.pipeline;
    const n = req.n;
    this.revertBatch();
    const list = (
      req.scope === "all"
        ? p.stages(n).map((s) => s.id)
        : req.scope === "stages"
          ? [...(req.stages ?? [])]
          : req.stage
            ? [req.stage, ...p.dependents(req.stage)]
            : []
    ).filter((id) => req.scope === "stages" || id === req.stage || !p.isOff(id));
    const was = new Map(list.map((id) => [id, p.outputs(id, n)]));
    const before = this.frame(n);
    const restoreResults = p.checkpoint(n);
    const notes = new Map(this.notes);
    const clock = this.clock;
    const undo = () => {
      restoreResults();
      this.notes.clear();
      for (const [k, v] of notes) this.notes.set(k, v);
      this.clock = clock;
    };
    let ran: RunResult;
    try {
      ran = await this.run(
        {
          scope: req.scope,
          ...(req.stage ? { stage: req.stage } : {}),
          ...(req.stages ? { stages: req.stages } : {}),
          n,
        },
        flag,
        onProgress,
      );
    } catch (e) {
      undo();
      throw e;
    }
    this.batchUndo = undo;
    const grid = makeGrid(n);
    const summaries = ran.report.ran
      .filter((r) => r.action === "generated")
      .map(({ stage }) => {
        const now = p.outputs(stage, n)!;
        const old = was.get(stage) ?? null;
        const oldIds = new Set((old?.features ?? []).map((f) => f.id));
        const nowIds = new Set(now.features.map((f) => f.id));
        return {
          stage,
          n,
          layers: diffOutputs(grid, old, now),
          featuresKept: now.features.filter((f) => oldIds.has(f.id)).length,
          featuresAdded: now.features.filter((f) => !oldIds.has(f.id)).length,
          featuresRemoved: [...oldIds].filter((x) => !nowIds.has(x)).length,
        };
      });
    return {
      report: ran.report,
      summaries,
      before,
      after: this.frame(n),
      snapshot: this.snapshot(),
    };
  }

  private async preview(
    stage: StageId,
    n: number,
    flag: { aborted: boolean },
    onProgress: (p: Progress) => void,
  ): Promise<PreviewResult> {
    const p = this.pipeline;
    const pv = await p.preview(stage, { n, signal: flag, onProgress });
    const before = this.frame(n);
    const after = this.frame(n);
    // The re-run replaces the stage's own layers and features, and nothing else.
    for (const id of Object.keys(after.rasters)) {
      if (stageOfLayer(id) === stage) delete after.rasters[id];
    }
    for (const [id, r] of Object.entries(pv.after.rasters)) after.rasters[id] = this.sent(r);
    after.features = [...after.features.filter((f) => f.stage !== stage), ...pv.after.features];
    after.version = `${before.version}+${stage}`;
    return {
      summary: {
        stage,
        n,
        layers: pv.layers,
        featuresKept: pv.featuresKept,
        featuresAdded: pv.featuresAdded,
        featuresRemoved: pv.featuresRemoved,
      },
      before,
      after,
      snapshot: this.snapshot(),
    };
  }
}
