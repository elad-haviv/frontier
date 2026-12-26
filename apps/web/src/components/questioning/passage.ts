/**
 * Opening an entry at a passage (stage 80): the line a question was about is found among the
 * page's words as the server found it in the entry (case, quote marks and spacing folded away),
 * scrolled to, and shaded for as long as the page stays open.
 */

import { shownLine } from "./words.ts";

const NAME = "qm-passage";

/** The passage a link asked the entry to be opened at, from the link's state. */
export function passageOf(state: unknown): string | null {
  const passage = (state as { passage?: unknown } | null)?.passage;
  return typeof passage === "string" && passage.trim() !== "" ? passage : null;
}

/** The text as compared, and for each of its characters where it is in the text as written. */
function fold(text: string): { plain: string; at: number[] } {
  let plain = "";
  const at: number[] = [];
  let space = true;
  for (let i = 0; i < text.length; i++) {
    let ch = text[i]!;
    if (/\s/.test(ch)) {
      if (!space) {
        plain += " ";
        at.push(i);
      }
      space = true;
      continue;
    }
    ch = ch === "“" || ch === "”" ? '"' : ch === "‘" || ch === "’" ? "'" : ch;
    plain += ch.toLowerCase();
    at.push(i);
    space = false;
  }
  return { plain, at };
}

/** A range over the line in the page's rendered text, or null when it is not found. */
export function passageIn(root: HTMLElement, quote: string): Range | null {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  const page = fold(nodes.map((n) => n.data).join(""));
  const want = fold(shownLine(quote)).plain.trim();
  if (want.length < 3) return null;
  const found = page.plain.indexOf(want);
  if (found === -1) return null;
  const from = page.at[found]!;
  const to = page.at[found + want.length - 1]! + 1;
  const range = document.createRange();
  let pos = 0;
  let started = false;
  for (const node of nodes) {
    const end = pos + node.data.length;
    if (!started && from < end) {
      range.setStart(node, from - pos);
      started = true;
    }
    if (started && to <= end) {
      range.setEnd(node, to - pos);
      return range;
    }
    pos = end;
  }
  return null;
}

/** Scrolls the page to the line and shades it. Answers whether it was found. */
export function showPassage(root: HTMLElement, quote: string): boolean {
  const range = passageIn(root, quote);
  if (!range) return false;
  range.startContainer.parentElement?.scrollIntoView({ block: "center" });
  // Shading needs the browser's own highlights; without them the page still scrolls there.
  if (typeof Highlight !== "undefined" && "highlights" in CSS) {
    CSS.highlights.set(NAME, new Highlight(range));
  }
  return true;
}

export function clearPassage(): void {
  if ("highlights" in CSS) CSS.highlights.delete(NAME);
}
