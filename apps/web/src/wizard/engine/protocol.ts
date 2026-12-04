/**
 * The messages between the page and the engine that owns a `Pipeline`. The same messages are used
 * whether the engine runs in a Web Worker or, as a fallback, on the main thread (see client.ts),
 * so there is one behaviour to test.
 *
 * Every request carries a number `id`; the engine answers it with one `reply` (and, for runs,
 * any number of `progress` messages before it). Requests are handled one at a time, in order,
 * except `cancel`, which acts at once on a run that is under way.
 *
 * Rasters travel as copies that are transferred, not cloned, so nothing is shared with the
 * pipeline's own cache and a frame can be kept and drawn from for as long as it is wanted.
 */
import type {
  Feature,
  LayerDiff,
  Progress,
  Raster,
  StageId,
  StageStatus,
  WorldInputs,
} from "../core/index.ts";
import type { RanRecord } from "./ran.ts";

export type { Progress };
export type { RanRecord };

/** One row of the pipeline panel. */
export interface StageRow {
  id: StageId;
  number: number;
  title: string;
  deps: readonly StageId[];
  /** False for the stages that come later: listed, not runnable. */
  built: boolean;
  status: StageStatus;
  /** The stage has a stage lock in the inputs (it may still be empty). */
  locked: boolean;
  /** The stage has results (at the coarse resolution, which is always built first). */
  hasOutputs: boolean;
  /** Why a stale stage is stale, in a few words. Null when it is not stale or the cause is unclear. */
  reason: string | null;
  /** The stage may be left out (tectonic plates). */
  optional?: boolean;
  /** An optional stage that is switched off: runs of everything pass it by. */
  off?: boolean;
  /** Why the stage does not apply to this body (a moon has no rain): listed dashed, never built. */
  unavailable?: string;
}

/** What the engine knows about the world: the panel's rows and a signature of the data behind them. */
export interface Snapshot {
  stages: StageRow[];
  /** Changes whenever any raster or feature at the coarse resolution is replaced. */
  version: string;
  /** The grid sizes that hold any results, smallest first. */
  resolutions: number[];
  /** What each stage that is out of date last ran with: the part of the world to save. */
  ran: RanRecord;
}

/** Everything a view needs to draw the world at one grid size. */
export interface Frame {
  n: number;
  /** Signature of the data in it; equal versions hold equal data. */
  version: string;
  /** Layer id to raster, for every stage that has results (stale ones too: they are the best there is). */
  rasters: Record<string, Raster>;
  features: Feature[];
  /** Set when the world is a moon's surface (airless): the drawing paints it as bare rock. */
  body?: "moon";
}

/** "stages" runs exactly the stages listed in `stages`, in the order given. */
export type RunScope = "stage" | "from" | "all" | "stages";

export interface RunRequest {
  scope: RunScope;
  /** The stage for scope "stage" and "from". */
  stage?: StageId;
  /** The stages for scope "stages". */
  stages?: StageId[];
  /** Grid size to build at (PREVIEW_N or FULL_N). */
  n: number;
  /** Regenerate even if nothing the stage depends on changed. */
  force?: boolean;
}

/** Builds the stages in `have` as they were when the world was saved (see ran.ts). */
export interface RestoreRequest {
  /** The stages that had results. */
  have: StageId[];
  ran: RanRecord;
  /** Grid size to build at. */
  n: number;
}

export interface RunReport {
  ran: { stage: StageId; action: "generated" | "reused" | "skipped-locked" }[];
  skipped: { stage: StageId; reason: "not-built" | "locked" | "blocked" }[];
}

export interface RunResult {
  report: RunReport;
  snapshot: Snapshot;
}

/** The comparison of a stage's re-run with what it holds now. */
export interface PreviewSummary {
  stage: StageId;
  n: number;
  layers: LayerDiff[];
  featuresKept: number;
  featuresAdded: number;
  featuresRemoved: number;
}

/** What a run of several stages would change, per stage that was made again. */
export interface BatchPreviewResult {
  report: RunReport;
  /** One per stage that was generated again, in run order. */
  summaries: PreviewSummary[];
  before: Frame;
  after: Frame;
  snapshot: Snapshot;
}

export interface PreviewResult {
  summary: PreviewSummary;
  /** The world as it is now, at the preview's grid size. */
  before: Frame;
  /** The same world with the stage's layers and features replaced by the re-run's. */
  after: Frame;
  snapshot: Snapshot;
}

/** A picture to import (a height map or land mask), one channel 0..1, row 0 at the north. */
export interface ImportPicture {
  width: number;
  height: number;
  pixels: Float32Array;
}

export type Request =
  | { type: "setInputs"; inputs: WorldInputs }
  | { type: "snapshot" }
  | ({ type: "restore" } & RestoreRequest)
  | ({ type: "run" } & RunRequest)
  | { type: "frame"; n: number }
  | { type: "preview"; stage: StageId; n: number }
  /** Runs several stages so they can be taken back: follow with `keepBatch` or `revertBatch`. */
  | {
      type: "previewBatch";
      scope: "from" | "all" | "stages";
      stage?: StageId;
      stages?: StageId[];
      n: number;
    }
  | { type: "keepBatch" }
  | { type: "revertBatch" }
  | { type: "commit"; stage: StageId; n: number }
  | { type: "discard"; stage: StageId; n: number }
  /** Hands the engine a picture that an `ImportRef` with this `assetId` refers to. */
  | { type: "registerImport"; assetId: string; picture: ImportPicture }
  /** Stops the run or preview that was sent with the id `target`, at its next stage boundary. */
  | { type: "cancel"; target: number };

/** A request on its way: the client numbers it. */
export type Envelope = Request & { id: number };

export type Reply =
  | { id: number; kind: "reply"; ok: true; value: unknown }
  | { id: number; kind: "reply"; ok: false; error: string; cancelled: boolean }
  | { id: number; kind: "progress"; progress: Progress };

/** Every typed-array buffer inside a reply's value, so the sender can transfer them. */
export function buffersOf(value: unknown): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  const visit = (v: unknown) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return;
    if (ArrayBuffer.isView(v)) {
      if (v.buffer instanceof ArrayBuffer) out.add(v.buffer);
      return;
    }
    for (const x of Object.values(v)) visit(x);
  };
  visit(value);
  return [...out];
}
