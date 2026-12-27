/**
 * The ink dries (stage 84): what was just published is handed from the page that published it to
 * the entry's page, which shows it once. Kept in memory only, so a reload shows nothing.
 */
import { isStub } from "@frontier/schema";
import { bodyWords } from "@frontier/vault";
import { projectKey } from "../projectStorage.ts";

export interface FreshInk {
  path: string;
  /** The version before; null for a new entry. */
  before: string | null;
  text: string;
  /** The line the cursor was on, to come back to. */
  line: string;
  at: number;
}

/** A handover not taken by then was for a page that never opened. */
const WAIT_MS = 10_000;
let waiting: FreshInk | null = null;

export function leaveInk(ink: Omit<FreshInk, "at">): void {
  waiting = { ...ink, at: Date.now() };
}

/** What was just published at this path, once. */
export function takeInk(path: string): FreshInk | null {
  if (!waiting || waiting.path !== path) return null;
  const ink = waiting;
  waiting = null;
  return Date.now() - ink.at < WAIT_MS ? ink : null;
}

/** The letters and digits of a text as it reads, without its Markdown. */
export const letters = (text: string): string =>
  text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/!\[\[[^\]\n]*\]\]|!\[[^\]\n]*\]\([^)\n]*\)/g, "")
    .replace(/\[\[(?:[^[\]\n]*?\\?\|)?([^[\]\n|]+?)\]\]/g, "$1")
    .replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * Which of the passages on the page are new since the version before, by their place, and the one
 * to come back to. More than three are too many to colour: then it is only that one. A new entry
 * is all new, and is read from its top.
 */
export function freshPassages(
  passages: readonly string[],
  ink: Pick<FreshInk, "before" | "line">,
): { marked: number[]; land: number | null } {
  const before = letters(ink.before ?? "");
  const fresh = passages.flatMap((words, i) => {
    const own = letters(words);
    return own.length > 2 && !before.includes(own) ? [i] : [];
  });
  if (fresh.length === 0) return { marked: [], land: null };
  if (ink.before === null) return { marked: fresh.length > 3 ? [] : fresh, land: null };
  const line = letters(ink.line);
  const at = line.length > 2 ? fresh.find((i) => letters(passages[i]!).includes(line)) : undefined;
  const land = at ?? fresh.at(-1)!;
  return { marked: fresh.length > 3 ? [land] : fresh, land };
}

const GROWN = "frontier.grown";

/** Whether this publish took the entry past the length of a stub, for the first time here. */
export function stoppedBeingStub(ink: FreshInk): boolean {
  if (ink.before === null) return false;
  if (!isStub(bodyWords(ink.before)) || isStub(bodyWords(ink.text))) return false;
  try {
    const key = projectKey(GROWN);
    const seen = JSON.parse(localStorage.getItem(key) ?? "[]") as string[];
    if (seen.includes(ink.path)) return false;
    localStorage.setItem(key, JSON.stringify([...seen, ink.path].slice(-300)));
  } catch {
    // Private mode: it may be said again.
  }
  return true;
}
