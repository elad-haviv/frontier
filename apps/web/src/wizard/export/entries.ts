/**
 * The encyclopedia entry a named feature can become: a title, a kind tag, and a few facts from the
 * world, with optional prose (written by the AI, and accepted by the author first). Pure: it makes
 * the path and the text; the screen puts them into the save queue as an unsaved change.
 */
import { type FeatureRow, kindWords } from "../features/model.ts";

/** The folder entries made from places go to. */
export const ENTRY_FOLDER = "Places";

/** A title a file can be named by: no slashes, brackets or marks that break a link; one line. */
export const cleanTitle = (title: string): string =>
  title
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

/** The path of the entry for a name, or null when the name leaves nothing to call a file. */
export function entryPathFor(name: string): string | null {
  const title = cleanTitle(name);
  return title ? `${ENTRY_FOLDER}/${title}.md` : null;
}

export interface EntryInput {
  /** The feature's name: it is the entry's title. */
  title: string;
  row: Pick<FeatureRow, "kind" | "note">;
  /** The facts from the world, one per line. */
  facts: readonly string[];
  worldName: string;
  /** Prose to put before the facts (an accepted AI draft); left out for a skeleton. */
  paragraphs?: readonly string[];
}

/** The text of the entry: a kind tag in the front matter, the prose if any, the facts, the note. */
export function entryText(input: EntryInput): string {
  const title = cleanTitle(input.title);
  const kind = kindWords(input.row.kind).singular.toLowerCase();
  const lines = [
    "---",
    "type: place",
    `tags: [${input.row.kind}]`,
    "---",
    `# ${title}`,
    "",
    `A ${kind} in ${input.worldName}.`,
    "",
  ];
  if (input.paragraphs?.length) lines.push(...input.paragraphs.flatMap((p) => [p.trim(), ""]));
  lines.push("## From the world", "", ...input.facts.map((f) => `- ${f}`), "");
  if (input.row.note.trim()) lines.push("## Notes", "", input.row.note.trim(), "");
  return lines.join("\n");
}
