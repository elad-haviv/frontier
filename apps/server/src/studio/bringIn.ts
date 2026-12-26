/**
 * Stage 81: bringing writing that sits in the library's appendices into Studio. The files are
 * copied, never moved: the appendix folder is append-only.
 */
import { stem } from "@frontier/vault";

export interface BroughtPart {
  title: string;
  text: string;
  /** A scratch file of notes, whose flags become ledger rows. */
  notes: boolean;
}

/** Folder names that hold a work's chapters or scenes; their files come first, in order. */
const BODY = /^(chapters?|scenes?|parts?|text|manuscript)$/i;

/**
 * The files of a folder as a work's parts: chapters first, in the order of their names, then the
 * files beside them (an outline, a bible, notes). A part's title is its heading, or its file name.
 */
export function partsOfFolder(
  files: readonly { path: string; text: string }[],
  folder: string,
): BroughtPart[] {
  const inBody = (path: string) => {
    const rest = path.slice(folder.length + 1).split("/");
    return rest.length > 1 && BODY.test(rest[0]!);
  };
  const sorted = [...files].sort(
    (a, b) =>
      Number(inBody(b.path)) - Number(inBody(a.path)) ||
      a.path.localeCompare(b.path, "en", { numeric: true }),
  );
  return sorted.map((f) => {
    const heading = /^#\s+(.+?)\s*$/m.exec(f.text.slice(0, 400));
    const name = stem(f.path);
    return {
      title:
        heading && inBody(f.path) ? heading[1]! : name.replace(/^_+/, "").replace(/[-_]+/g, " "),
      // The heading is the part's title now; the page shows it once.
      text: heading && inBody(f.path) ? f.text.replace(heading[0], "").replace(/^\s+/, "") : f.text,
      notes: /notes/i.test(name),
    };
  });
}

/** The flags a notes file holds, such as "[H4: the Elom entry says otherwise]", each once. */
export function flagsIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\[([A-Z]{1,3}\d{1,3})\b[:\s]*([^\]\n]{0,300})\]/g)) {
    const said = m[2]!.trim();
    out.add(said ? `${m[1]}: ${said}` : m[1]!);
  }
  return [...out];
}
