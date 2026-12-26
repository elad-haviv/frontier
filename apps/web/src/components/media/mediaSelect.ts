/** What the Media library's selection says and counts (stage 79). */
import type { MediaItem } from "../../api.ts";

export const filesInWords = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

/** One tag or playlist in the selection's panel, and how many of the selected files have it. */
export interface PanelLine {
  id: string;
  name: string;
  has: number;
}
export const tickOf = (has: number, of: number): "true" | "false" | "mixed" =>
  has === 0 || of === 0 ? "false" : has === of ? "true" : "mixed";

/** A file already waiting to be renamed or deleted is left alone by a delete of many. */
export const canDelete = (item: MediaItem) => !item.pending;

/** The question asked before deleting many files; `hidden` of them are out of sight. */
export function deleteQuestion(
  chosen: MediaItem[],
  hidden: ReadonlySet<string>,
): { title: string; body: string; action: string } {
  const items = chosen.filter(canDelete);
  const n = items.length;
  const parts: string[] = [];
  const names = items.slice(0, 3).map((i) => i.name);
  const more = n - names.length;
  const list =
    more > 0
      ? `${names.join(", ")} and ${more} more`
      : names.length > 1
        ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
        : (names[0] ?? "");
  const unseen = items.filter((i) => hidden.has(i.path)).length;
  parts.push(
    `${list}.${unseen ? ` ${unseen} of them ${unseen === 1 ? "is" : "are"} not shown on the page right now.` : ""}`,
  );
  const used = items.filter((i) => i.usedBy.length > 0);
  if (used.length) {
    const entries = [...new Set(used.flatMap((i) => i.usedBy.map((e) => e.title)))];
    const left = entries.length - 5;
    parts.push(
      `${used.length === 1 ? "One is" : `${used.length} are`} shown in ${entries.slice(0, 5).join(", ")}${left > 0 ? ` and ${left} more` : ""}. Those places will show a missing file.`,
    );
  }
  const now = items.filter((i) => i.unpublished).length;
  const later = n - now;
  const goes = (k: number) =>
    k === n ? (k === 1 ? "It goes" : "They go") : `${k} ${k === 1 ? "goes" : "go"}`;
  const were = (k: number) =>
    k === n ? (k === 1 ? "It was" : "They were") : `${k} ${k === 1 ? "was" : "were"}`;
  parts.push(
    [
      later
        ? `${goes(later)} when you publish, and ${later === 1 ? "stays" : "stay"} in the history.`
        : "",
      now
        ? `${were(now)} never published, so ${now === 1 ? "it is" : "they are"} gone at once.`
        : "",
    ]
      .filter(Boolean)
      .join(" "),
  );
  const skipped = chosen.length - n;
  if (skipped) {
    parts.push(
      `${filesInWords(skipped)} already ${skipped === 1 ? "waits" : "wait"} to be renamed or deleted, and ${skipped === 1 ? "is" : "are"} left as ${skipped === 1 ? "it is" : "they are"}.`,
    );
  }
  return {
    title: `Delete ${filesInWords(n)}?`,
    body: parts.join("\n\n"),
    action: `Delete ${filesInWords(n)}`,
  };
}
