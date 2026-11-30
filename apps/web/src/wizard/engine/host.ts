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
  type Raster,
  type StageId,
  type StageOutputs,
  type WorldInputs,
  defaultInputs,
  stageOfLayer,
} from "../core/index.ts";
import { registerWizardStages } from "../stages/index.ts";
import {
  type Envelope,
  type Frame,
  type ImportPicture,
  type PreviewResult,
  type Progress,
  type Reply,
  type Request,
  type RunReport,
  type RunRequest,
  type RunResult,
  type Snapshot,
  type StageRow,
  buffersOf,
} from "./protocol.ts";
import { explainStale } from "./reasons.ts";

export type Send = (message: Reply, transfer?: Transferable[]) => void;

export interface HostOptions {
  /**
   * Copy every raster that is sent. True in a worker (the copies are transferred away, so the
   * pipeline's cache must not be what travels); false on the main thread, where the drawing code
   * only reads them and a copy would be a waste.
   */
  copy: boolean;
}

/** Lets other messages (a cancel, a drawing frame) through before the next stage starts. */
const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface Note {
  /** What the stage's slice of the inputs was when it last ran. */
  slice: unknown;
  seed: number;
  /** A counter, to tell which of two stages ran more recently. */
  at: number;
}

export class EngineHost {
  private readonly pipeline: Pipeline;
  private readonly imports = new Map<string, ImportPicture>();
  private readonly notes = new Map<StageId, Note>();
  private clock = 0;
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

  private noteRan(stage: StageId): void {
    this.notes.set(stage, {
      slice: this.pipeline.def(stage).inputsOf(this.pipeline.inputs),
      seed: this.pipeline.inputs.seed,
      at: ++this.clock,
    });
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
        reason = explainStale({
          before: note.slice,
          after: p.def(s.id).inputsOf(inputs),
          seedBefore: note.seed,
          seedAfter: inputs.seed,
          upstream,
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
      };
    });
    return { stages, version: this.versionAt(PREVIEW_N), resolutions: p.resolutions() };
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
    return { n, version: this.versionAt(n), rasters, features };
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
