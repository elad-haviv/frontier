/**
 * Stage 75: what the spark keeps on the device, and the editor address that carries a spark's
 * question. Kept apart from the card so it can be tested without a browser.
 */
import type { SparkKind, SparkKindSwitch } from "@frontier/schema";
import { projectKey } from "../projectStorage.ts";

/** The spark shown this visit (session storage), and the last one (local, for offline). */
export const SPARK_NOW = "frontier.spark.now";
/** Sparks "Not this one again" left out, for good. */
export const SPARK_SKIPPED = "frontier.spark.skipped";
/** The last sparks shown, so the next few are new ones. */
export const SPARK_SEEN = "frontier.spark.seen";
/** How many shown sparks are remembered. */
export const SEEN_KEPT = 30;

export function readList(base: string): string[] {
  try {
    const raw = localStorage.getItem(projectKey(base));
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Keeps the newest `max` ids, each once. */
export function keepNewest(list: readonly string[], max: number): string[] {
  const out: string[] = [];
  for (let i = list.length - 1; i >= 0 && out.length < max; i--) {
    if (!out.includes(list[i]!)) out.unshift(list[i]!);
  }
  return out;
}

export function writeList(base: string, list: readonly string[], max: number): void {
  try {
    localStorage.setItem(projectKey(base), JSON.stringify(keepNewest(list, max)));
  } catch {
    // Private mode: nothing is remembered.
  }
}

export function rememberSeen(id: string): void {
  writeList(SPARK_SEEN, [...readList(SPARK_SEEN), id], SEEN_KEPT);
}

/** Which switch in Settings a kind of spark falls under; null for the first spark. */
export function sparkSwitchOf(kind: SparkKind): SparkKindSwitch | null {
  switch (kind) {
    case "whatIf":
    case "corner":
    case "voice":
      return kind;
    case "name":
    case "next":
      return "loose";
    case "day":
    case "event":
      return "onThisDay";
    case "first":
      return null;
  }
}

/** The editor's address part that shows a spark's question above the text, with entries to see. */
export function editorSparkQuery(question: string, see: readonly string[]): string {
  const q = new URLSearchParams({ spark: question });
  if (see.length > 0) q.set("see", see.join("\n"));
  return q.toString();
}

/** The spark's question and the entries to see, from the editor's address. */
export function sparkFromQuery(search: string): { question: string; see: string[] } | null {
  const q = new URLSearchParams(search);
  const question = q.get("spark")?.trim();
  if (!question) return null;
  const see = (q.get("see") ?? "").split("\n").filter((p) => p.trim() !== "");
  return { question, see };
}
