/**
 * What the find field matches (stage 45): an entry whose name, an alias or path holds the typed
 * words, letters of any case. The field's list and the dimming on the graph use the same rule, so
 * the entries listed are the ones left lit.
 */
import type { GraphModel, Shown } from "./model.ts";

export function matchesSearch(
  node: { title: string; aliases?: string[] | undefined; path: string },
  text: string,
): boolean {
  const q = text.trim().toLowerCase();
  if (q === "") return true;
  return [node.title, ...(node.aliases ?? []), node.path].some((s) => s.toLowerCase().includes(q));
}

/** The shown entries that match, or null when nothing is typed (nothing is dimmed). */
export function searchSet(model: GraphModel, shown: Shown, text: string): Set<number> | null {
  if (text.trim() === "") return null;
  return new Set(shown.nodes.filter((i) => matchesSearch(model.nodes[i]!, text)));
}
