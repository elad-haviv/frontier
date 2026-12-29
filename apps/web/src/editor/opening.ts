/**
 * What an entry was when the editor opened it, so leaving can take back only what was changed
 * since. It is kept for the browser tab too: a phone may reload the app in the middle of an edit,
 * and that reload is still the same visit to the editor.
 */
import { projectKey } from "../projectStorage.ts";

const NAME = "frontier.editing";
/** A reload later than this is a new visit. */
const SAME_VISIT_MS = 12 * 60 * 60 * 1000;

export interface Opening {
  /** The text the editor opened with. */
  text: string;
  /** Whether that text was a draft already, or a change not sent yet, and not the library's. */
  hadDraft: boolean;
}

interface Kept extends Opening {
  path: string;
  /** The text as last typed: a reload that opens another text is not the same visit. */
  last: string;
  at: number;
}

/** Keeps the opening with the text as it is now. */
export function keepOpening(path: string, opening: Opening, last: string, now = Date.now()): void {
  try {
    const kept: Kept = { ...opening, path, last, at: now };
    sessionStorage.setItem(projectKey(NAME), JSON.stringify(kept));
  } catch {
    // Private mode or no room: a reload then counts as opening the editor afresh.
    forgetOpening();
  }
}

/** The visit is over. */
export function forgetOpening(): void {
  try {
    sessionStorage.removeItem(projectKey(NAME));
  } catch {
    /* nothing was kept */
  }
}

/** The address this page was loaded at, which a reload of the editor is loaded at again. */
function loadedHere(): boolean {
  const nav = performance.getEntriesByType("navigation")[0];
  try {
    return !!nav && new URL(nav.name).pathname === window.location.pathname;
  } catch {
    return false;
  }
}

/** The opening of the visit a reload cut off, when `text` is where that visit was left. */
export function resumeOpening(
  path: string,
  text: string,
  now = Date.now(),
  reloaded = loadedHere(),
): Opening | null {
  if (!reloaded) return null;
  try {
    const kept = JSON.parse(
      sessionStorage.getItem(projectKey(NAME)) ?? "null",
    ) as Partial<Kept> | null;
    if (!kept || kept.path !== path || kept.last !== text) return null;
    if (typeof kept.text !== "string" || typeof kept.hadDraft !== "boolean") return null;
    if (typeof kept.at !== "number" || now - kept.at > SAME_VISIT_MS) return null;
    return { text: kept.text, hadDraft: kept.hadDraft };
  } catch {
    return null;
  }
}
