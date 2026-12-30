/**
 * Stage 80: what an entry's author keeps open on purpose is written in the entry
 * (`open-on-purpose` in its properties), so that every AI given the entry leaves it shut.
 */
import { languageName, openOnPurpose, readTranslations, splitFrontmatter } from "@frontier/vault";

/** The line that tells a model what an entry keeps open; empty when it keeps nothing open. */
export function openNote(noteText: string): string {
  const open = openOnPurpose(noteText);
  if (open.length === 0) return "";
  return [
    "(The author keeps these open on purpose. Do not answer them, guess at them, fill them in or ask",
    `the author to settle them: ${open.map((o) => `"${o}"`).join("; ")})`,
  ].join("\n");
}

/** The line that tells a model the entry's names in other languages (stage 89); empty when it has none. */
export function namesNote(noteText: string): string {
  const names = readTranslations(noteText).items.map(
    (t) => `${t.name} in ${languageName(t.in)}${t.means ? ` (${t.means})` : ""}`,
  );
  return names.length ? `(Its names in other languages: ${names.join("; ")})` : "";
}

/** What a model is told beside an entry's text: its names in other languages, and what stays open. */
export const besideNote = (noteText: string): string =>
  [namesNote(noteText), openNote(noteText)].filter(Boolean).join("\n");

/** An entry's text as a model is given it: without properties, with what `besideNote` says. */
export function bodyForAi(noteText: string, max = Infinity): string {
  const body = splitFrontmatter(noteText).body.trim().slice(0, max);
  const note = besideNote(noteText);
  return note ? `${body}\n\n${note}` : body;
}
