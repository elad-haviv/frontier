/**
 * The page's side of the engine: a small typed API over the messages of protocol.ts. It starts the
 * Web Worker (worker.ts) the way the Find areas tool does, and where Workers are not available
 * (tests, an old browser, a worker that fails to load) it runs the very same `EngineHost` on the
 * main thread, so callers never need to know which one they have.
 *
 * A run or preview returns a `Job`: `done` settles with the result, and `cancel()` stops it at the
 * next stage boundary, after which `done` rejects with `EngineCancelled`.
 */
import type { StageId, WorldInputs } from "../core/index.ts";
import { EngineHost } from "./host.ts";
import type {
  BatchPreviewResult,
  Envelope,
  Frame,
  ImportPicture,
  PreviewResult,
  Progress,
  Reply,
  Request,
  RestoreRequest,
  RunRequest,
  RunResult,
  Snapshot,
} from "./protocol.ts";

export class EngineCancelled extends Error {
  constructor() {
    super("cancelled");
    this.name = "EngineCancelled";
  }
}

export const isCancelled = (e: unknown): boolean => e instanceof EngineCancelled;

export interface Job<T> {
  done: Promise<T>;
  /** Stops it at the next stage boundary. */
  cancel(): void;
}

export interface WizardEngine {
  /** Where the work happens. */
  readonly mode: "worker" | "inline";
  /** Gives the engine the world's inputs. Dependants of what changed become stale; nothing runs. */
  setInputs(inputs: WorldInputs): Promise<Snapshot>;
  snapshot(): Promise<Snapshot>;
  /** Builds a stage, a stage and what follows, or everything, at a grid size. */
  run(request: RunRequest, onProgress?: (p: Progress) => void): Job<RunResult>;
  /** Builds the stages that had results when the world was saved, each as it was then. */
  restore(request: RestoreRequest, onProgress?: (p: Progress) => void): Job<RunResult>;
  /**
   * Runs a stage and what follows (or everything) and keeps the results only once `keepBatch` is
   * called; `revertBatch` puts the world back as it was.
   */
  previewBatch(
    request: { scope: "from" | "all" | "stages"; stage?: StageId; stages?: StageId[]; n: number },
    onProgress?: (p: Progress) => void,
  ): Job<BatchPreviewResult>;
  keepBatch(): Promise<Snapshot>;
  revertBatch(): Promise<Snapshot>;
  /** Re-runs a stage that has results without committing: follow with `commit` or `discard`. */
  preview(stage: StageId, n: number, onProgress?: (p: Progress) => void): Job<PreviewResult>;
  /** The world's rasters and features at a grid size, as copies the caller keeps. */
  frame(n: number): Promise<Frame>;
  commit(stage: StageId, n: number): Promise<Snapshot>;
  discard(stage: StageId, n: number): Promise<Snapshot>;
  /** Makes a picture available to an `ImportRef` with this `assetId`. */
  registerImport(assetId: string, picture: ImportPicture): Promise<void>;
  dispose(): void;
}

export interface EngineOptions {
  /** "auto" (default) uses a Worker when there is one. */
  mode?: "auto" | "worker" | "inline";
  /** "moon": an engine that builds a moon's surface, with the moon's own set of stages. */
  body?: "moon";
}

interface Transport {
  post(message: Envelope, transfer?: Transferable[]): void;
  close(): void;
}

interface Waiting {
  resolve: (value: never) => void;
  reject: (error: Error) => void;
  onProgress?: ((p: Progress) => void) | undefined;
}

export function createEngine(options: EngineOptions = {}): WizardEngine {
  const waiting = new Map<number, Waiting>();
  let next = 1;
  let mode: "worker" | "inline" = "inline";
  let transport: Transport | null = null;
  let inputs: WorldInputs | null = null;
  let disposed = false;

  const onReply = (reply: Reply) => {
    const call = waiting.get(reply.id);
    if (!call) return;
    if (reply.kind === "progress") {
      call.onProgress?.(reply.progress);
      return;
    }
    waiting.delete(reply.id);
    if (reply.ok) call.resolve(reply.value as never);
    else call.reject(reply.cancelled ? new EngineCancelled() : new Error(reply.error));
  };

  function inline(): Transport {
    mode = "inline";
    const host = new EngineHost({ copy: false, ...(options.body ? { body: options.body } : {}) });
    return {
      // A turn later, as a worker would answer, so callers see the same ordering.
      post: (m) => queueMicrotask(() => host.receive(m, onReply)),
      close: () => undefined,
    };
  }

  function worker(): Transport {
    const w = new Worker(new URL("./worker.ts", import.meta.url), {
      // The name says which pipeline the worker builds ("moon", see worker.ts).
      name: options.body ?? "",
      type: "module",
    });
    mode = "worker";
    w.onmessage = (e: MessageEvent<Reply>) => onReply(e.data);
    // A worker that cannot load or crashes: what was asked of it fails, and the next request runs
    // on the main thread with the world's inputs given to it again.
    w.onerror = (e) => {
      e.preventDefault?.();
      w.terminate();
      transport = null;
      const failed = new Error("The world engine stopped. Trying again on this page.");
      for (const call of waiting.values()) call.reject(failed);
      waiting.clear();
      options = { ...options, mode: "inline" };
    };
    return { post: (m, t) => w.postMessage(m, t ?? []), close: () => w.terminate() };
  }

  function open(): Transport {
    if (transport) return transport;
    const wanted = options.mode ?? "auto";
    if (wanted !== "inline" && typeof Worker !== "undefined") {
      try {
        transport = worker();
        return transport;
      } catch {
        // Fall through to the main thread.
      }
    }
    transport = inline();
    // Whatever world the engine held before it moved is told to the new one.
    if (inputs) transport.post({ type: "setInputs", inputs, id: next++ });
    return transport;
  }

  function send<T>(request: Request, onProgress?: (p: Progress) => void): Job<T> {
    if (disposed) {
      return { done: Promise.reject(new Error("The engine was closed.")), cancel: () => undefined };
    }
    const id = next++;
    const done = new Promise<T>((resolve, reject) => {
      waiting.set(id, { resolve: resolve as (v: never) => void, reject, onProgress });
      open().post({ ...request, id } as Envelope);
    });
    return {
      done,
      cancel: () => {
        if (waiting.has(id)) transport?.post({ type: "cancel", target: id, id: next++ });
      },
    };
  }

  const call = <T>(request: Request): Promise<T> => send<T>(request).done;

  return {
    get mode() {
      open();
      return mode;
    },
    setInputs: (next) => {
      inputs = next;
      return call<Snapshot>({ type: "setInputs", inputs: next });
    },
    snapshot: () => call<Snapshot>({ type: "snapshot" }),
    run: (request, onProgress) => send<RunResult>({ type: "run", ...request }, onProgress),
    restore: (request, onProgress) => send<RunResult>({ type: "restore", ...request }, onProgress),
    previewBatch: (request, onProgress) =>
      send<BatchPreviewResult>({ type: "previewBatch", ...request }, onProgress),
    keepBatch: () => call<Snapshot>({ type: "keepBatch" }),
    revertBatch: () => call<Snapshot>({ type: "revertBatch" }),
    preview: (stage, n, onProgress) =>
      send<PreviewResult>({ type: "preview", stage, n }, onProgress),
    frame: (n) => call<Frame>({ type: "frame", n }),
    commit: (stage, n) => call<Snapshot>({ type: "commit", stage, n }),
    discard: (stage, n) => call<Snapshot>({ type: "discard", stage, n }),
    registerImport: (assetId, picture) => call<void>({ type: "registerImport", assetId, picture }),
    dispose: () => {
      disposed = true;
      transport?.close();
      transport = null;
      for (const c of waiting.values()) c.reject(new Error("The engine was closed."));
      waiting.clear();
    },
  };
}
