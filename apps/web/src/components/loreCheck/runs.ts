/**
 * The checks this tab is running (stage 77). They belong to the app and not to a page, so a check
 * goes on while the person looks at something else in Frontier. It ends when the app is closed:
 * the AI key is this device's, and leaves the server with the connection. What was found by then
 * is kept, and the check can go on from there.
 */
import { useSyncExternalStore } from "react";
import { ApiFailure, type LoreCheckProgress } from "../../api.ts";
import { projectWork } from "../../projectWork.ts";

export type Run =
  | { state: "working"; progress: LoreCheckProgress | null }
  | { state: "failed"; message: string; href?: string };

const runs = new Map<string, Run>();
const stops = new Map<string, AbortController>();
const listeners = new Set<() => void>();

function set(id: string, run: Run | null): void {
  if (run) runs.set(id, run);
  else runs.delete(id);
  for (const l of listeners) l();
}

export async function startRun(id: string, again = false): Promise<void> {
  if (stops.has(id)) return;
  const stop = new AbortController();
  stops.set(id, stop);
  set(id, { state: "working", progress: null });
  try {
    await projectWork().api.runLoreCheck(
      id,
      again,
      (progress) => !stop.signal.aborted && set(id, { state: "working", progress }),
      stop.signal,
    );
    set(id, null);
  } catch (err) {
    if (stop.signal.aborted) set(id, null);
    else {
      set(id, {
        state: "failed",
        message: err instanceof ApiFailure ? err.message : "The check stopped unexpectedly.",
        ...(err instanceof ApiFailure && err.href ? { href: err.href } : {}),
      });
    }
  } finally {
    stops.delete(id);
  }
}

export const stopRun = (id: string): void => stops.get(id)?.abort();

export function useRun(id: string): Run | null {
  return useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    () => runs.get(id) ?? null,
  );
}
