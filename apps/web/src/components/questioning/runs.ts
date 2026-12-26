/**
 * The sessions this tab is preparing (stage 80). As with a check of a text, the work belongs to the
 * app and not to a page, so it goes on while the person looks at something else in Frontier. It
 * ends when the app is closed: the AI key is this device's, and leaves the server with the
 * connection. A session that was not prepared can be prepared again.
 */
import type { QuestionSessionView } from "@frontier/schema";
import { useSyncExternalStore } from "react";
import { ApiFailure, type QuestionProgress } from "../../api.ts";
import { projectWork } from "../../projectWork.ts";

export type Prepare =
  | { state: "working"; progress: QuestionProgress | null }
  | { state: "ready"; session: QuestionSessionView }
  | { state: "stopped" }
  | { state: "failed"; message: string; href?: string };

const runs = new Map<string, Prepare>();
const stops = new Map<string, AbortController>();
const listeners = new Set<() => void>();

function set(id: string, run: Prepare | null): void {
  if (run) runs.set(id, run);
  else runs.delete(id);
  for (const l of listeners) l();
}

export async function startPrepare(id: string): Promise<void> {
  if (stops.has(id)) return;
  const stop = new AbortController();
  stops.set(id, stop);
  set(id, { state: "working", progress: null });
  try {
    const { session } = await projectWork().api.prepareQuestions(
      id,
      (progress) => !stop.signal.aborted && set(id, { state: "working", progress }),
      stop.signal,
    );
    set(id, { state: "ready", session });
  } catch (err) {
    if (stop.signal.aborted) set(id, { state: "stopped" });
    else {
      set(id, {
        state: "failed",
        message: err instanceof ApiFailure ? err.message : "Preparing stopped unexpectedly.",
        ...(err instanceof ApiFailure && err.href ? { href: err.href } : {}),
      });
    }
  } finally {
    stops.delete(id);
  }
}

export const stopPrepare = (id: string): void => stops.get(id)?.abort();
/** Forgets how a preparation ended, once the page has taken it in. */
export const forgetPrepare = (id: string): void => {
  if (!stops.has(id)) set(id, null);
};

export function usePrepare(id: string): Prepare | null {
  return useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    () => runs.get(id) ?? null,
  );
}
