/**
 * Stage 80: what an entry's author keeps open on purpose is written in the entry
 * (`open-on-purpose` in its properties), so that every AI given the entry leaves it shut.
 */
import { openOnPurpose, splitFrontmatter } from "@frontier/vault";

/** The line that tells a model what an entry keeps open; empty when it keeps nothing open. */
export function openNote(noteText: string): string {
  const open = openOnPurpose(noteText);
  if (open.length === 0) return "";
  return [
    "(The author keeps these open on purpose. Do not answer them, guess at them, fill them in or ask",
    `the author to settle them: ${open.map((o) => `"${o}"`).join("; ")})`,
  ].join("\n");
}

/** An entry's text as a model is given it: without properties, saying what it keeps open on purpose. */
export function bodyForAi(noteText: string, max = Infinity): string {
  const body = splitFrontmatter(noteText).body.trim().slice(0, max);
  const note = openNote(noteText);
  return note ? `${body}\n\n${note}` : body;
}
