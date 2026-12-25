/**
 * A text in passages (stage 77), so that a long one can be read a piece at a time with the same
 * care throughout. Each passage is an exact slice of the text: whole paragraphs, up to about
 * `size` characters; only a paragraph longer than that is cut, after a sentence where it can be.
 */
export const PASSAGE_CHARS = 2400;

export function passagesOf(text: string, size = PASSAGE_CHARS): string[] {
  const pieces: string[] = [];
  // Each paragraph with the blank lines after it, so the pieces put together are the text.
  for (const paragraph of text.match(/[\s\S]+?(?:\r?\n[ \t]*(?:\r?\n[ \t]*)+|$)/g) ?? []) {
    let rest = paragraph;
    while (rest.trimEnd().length > size) {
      const part = rest.slice(0, size);
      const ends = [...part.matchAll(/[.!?…]["”’)]*\s+/g)];
      const last = ends.at(-1);
      const space = part.lastIndexOf(" ");
      const cut = last ? last.index + last[0].length : space > 0 ? space + 1 : size;
      pieces.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    pieces.push(rest);
  }
  const out: string[] = [];
  let open = "";
  for (const piece of pieces) {
    if (open.trim() !== "" && (open + piece).trimEnd().length > size) {
      out.push(open);
      open = "";
    }
    open += piece;
  }
  out.push(open);
  return out.map((p) => p.trim()).filter((p) => p !== "");
}
