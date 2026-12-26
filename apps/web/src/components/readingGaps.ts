/**
 * The space the reading page puts between two blocks, so that live preview can show the same: the
 * numbers follow the margins of `.prose` in styles.css, in ems of the text's own size.
 */
import { isRow } from "./tableEdit.ts";

export type Block =
  "paragraph" | "h1" | "h2" | "h3" | "h4" | "item" | "quote" | "rule" | "code" | "table" | "image";

/** Margins above and below each block. A heading's are 1.9 and 0.55 of its own size. */
const MARGINS: Record<Block, readonly [above: number, below: number]> = {
  paragraph: [0, 1.05],
  h1: [1.9 * 1.6, 0.55 * 1.6],
  h2: [1.9 * 1.32, 0.55 * 1.32],
  h3: [1.9 * 1.12, 0.55 * 1.12],
  h4: [1.9 * 0.82, 0.55 * 0.82],
  item: [0, 1.05],
  quote: [1.3, 1.3],
  rule: [2.2, 2.2],
  code: [0.79, 0.79],
  table: [1.4, 1.4],
  image: [1.5, 1.5],
};
/** Inside a quote, above its first line and below its last. */
const QUOTE_ABOVE = 0.1;
const QUOTE_BELOW = 1.15;
const BETWEEN_ITEMS = 0.25;

/** What a line that is not blank belongs to. Code is known from the syntax, not from the line. */
export function blockOf(text: string): Block {
  const heading = /^(#{1,6})[ \t]/.exec(text);
  if (heading) return `h${Math.min(heading[1]!.length, 4)}` as Block;
  if (/^\s*>/.test(text)) return "quote";
  if (/^\s*([-*_])[ \t]*(?:\1[ \t]*){2,}$/.test(text)) return "rule";
  if (/^\s*(?:[-*+]|\d+[.)])(?:[ \t]|$)/.test(text)) return "item";
  if (/^\s*(?:```|~~~)/.test(text)) return "code";
  if (isRow(text)) return "table";
  if (/^\s*!\[\[[^\]]+\.(?:png|jpe?g|gif|webp|svg|avif)(?:\|[^\]]*)?\]\]\s*$/i.test(text))
    return "image";
  return "paragraph";
}

/** The space across a blank line. Margins that meet collapse into the larger, as on the page. */
export function gapAcross(above: Block | null, below: Block | null): number {
  if (above === "quote" && below === "quote") return MARGINS.paragraph[1];
  // Before the first block and after the last there is no page to match: a paragraph's gap.
  const over = above ? MARGINS[above][1] : MARGINS.paragraph[1];
  const under = below ? MARGINS[below][0] : 0;
  return (
    Math.max(over, under) +
    (above === "quote" ? QUOTE_BELOW : 0) +
    (below === "quote" ? QUOTE_ABOVE : 0)
  );
}

/** The space above a line written straight under another, with no blank line between them. */
export function gapUnder(
  above: { block: Block; depth: number },
  below: { block: Block; depth: number },
): number {
  if (above.block === "item" || (above.block === "paragraph" && above.depth > 0)) {
    if (below.block === "item") {
      if (below.depth > above.depth) return 0;
      return below.depth < above.depth ? MARGINS.item[1] : BETWEEN_ITEMS;
    }
  }
  if (above.block === below.block && !/^h\d$/.test(above.block)) return 0;
  // A plain line goes on with the paragraph, item, quote or table above it.
  if (below.block === "paragraph" && /^(?:item|quote|table|image)$/.test(above.block)) return 0;
  return gapAcross(above.block, below.block);
}
