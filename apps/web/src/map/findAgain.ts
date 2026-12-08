/**
 * Find again (stage 47): what a made path was found with, waiting for Find paths to take it. The
 * Edit feature tab asks for it, and the tool (open already, or opening) takes it once. Kept apart
 * from the tool, which loads only when it is first opened.
 */
import type { PathFound } from "@frontier/schema";

let wanted: Pick<PathFound, "how" | "again"> | null = null;
const listeners = new Set<() => void>();

export function findAgain(found: PathFound): void {
  wanted = { how: found.how, again: found.again };
  for (const l of [...listeners]) l();
}

/** Takes what is waiting, once. */
export function takeAgain(): Pick<PathFound, "how" | "again"> | null {
  const w = wanted;
  wanted = null;
  return w;
}

export function onAgain(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
