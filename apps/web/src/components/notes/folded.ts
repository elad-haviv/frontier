/** Which notes the person collapsed, by id, kept on the device. */
const KEY = "frontier.notes.folded";
/** The oldest are forgotten past this many, so notes long gone do not pile up. */
const MOST = 1000;

export function readFolded(): Set<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return new Set(Array.isArray(ids) ? ids.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function writeFolded(folded: ReadonlySet<string>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...folded].slice(-MOST)));
  } catch {
    /* the choice lasts while the notes are open */
  }
}

/** The first line of a note's text, without the Markdown marks it starts with. */
export const firstLine = (text: string): string =>
  (text.trim().split("\n")[0] ?? "").replace(/^(?:[#>*+-]+\s+|\d+[.)]\s+|\[[ x]\]\s+)+/i, "");
