/**
 * Finding a finding's passage in the text. The AI copies words from the entry as they read, so
 * links, emphasis, case, quote marks and runs of spaces are folded away on both sides, as the
 * server did when it checked the passage was there (`plainForQuotes`), and the place found is
 * mapped back to the text as it is written.
 */

/** The text as compared, and for each of its characters where it is in the text as written. */
function fold(text: string): { plain: string; at: number[] } {
  let plain = "";
  const at: number[] = [];
  let space = true;
  for (let i = 0; i < text.length;) {
    if (text.startsWith("[[", i)) {
      const end = text.indexOf("]]", i);
      const bar = end === -1 ? -1 : text.indexOf("|", i);
      // [[target|words]] reads as its words; [[target]] as its target.
      i = bar !== -1 && bar < end ? bar + 1 : i + 2;
      continue;
    }
    if (text.startsWith("]]", i)) {
      i += 2;
      continue;
    }
    const tag = /^<\/?u>/i.exec(text.slice(i, i + 4));
    if (tag) {
      i += tag[0].length;
      continue;
    }
    let ch = text[i]!;
    if ("*_`~".includes(ch)) {
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      if (!space) {
        plain += " ";
        at.push(i);
      }
      space = true;
      i++;
      continue;
    }
    ch = ch === "“" || ch === "”" ? '"' : ch === "‘" || ch === "’" ? "'" : ch;
    plain += ch.toLowerCase();
    at.push(i);
    space = false;
    i++;
  }
  return { plain, at };
}

/** Where the words are in the text, or null when they are not there (any more). */
export function findAnchor(
  text: string,
  anchor: string,
  /** Where it was last found, to pick the nearest place when the words occur more than once. */
  near = 0,
): { from: number; to: number } | null {
  const want = fold(anchor).plain.trim();
  if (want === "") return null;
  const { plain, at } = fold(text);
  let best = -1;
  for (let i = plain.indexOf(want); i !== -1; i = plain.indexOf(want, i + 1)) {
    if (best === -1 || Math.abs(at[i]! - near) < Math.abs(at[best]! - near)) best = i;
  }
  if (best === -1) return null;
  return { from: at[best]!, to: at[best + want.length - 1]! + 1 };
}

/**
 * The place widened so that it can be replaced or marked without breaking the Markdown: a link it
 * touches is taken whole, and so is a pair of emphasis marks it holds only one side of.
 */
export function wholePlace(
  text: string,
  at: { from: number; to: number },
): { from: number; to: number } {
  let { from, to } = at;
  for (const m of text.matchAll(/!?\[\[[^\]\n]*\]\]/g)) {
    const end = m.index + m[0].length;
    if (m.index >= to) break;
    if (end <= from) continue;
    from = Math.min(from, m.index);
    to = Math.max(to, end);
  }
  for (const mark of ["**", "__", "~~", "*", "_", "`"]) {
    const odd = () => (text.slice(from, to).split(mark).length - 1) % 2 === 1;
    if (odd() && text.slice(from - mark.length, from) === mark) from -= mark.length;
    if (odd() && text.startsWith(mark, to)) to += mark.length;
  }
  return { from, to };
}

/** Where words written exactly so are in the text, the place nearest `near`; null when gone. */
export function placeOf(
  text: string,
  words: string,
  near = 0,
): { from: number; to: number } | null {
  if (words === "") return null;
  let best = -1;
  for (let i = text.indexOf(words); i !== -1; i = text.indexOf(words, i + 1)) {
    if (best === -1 || Math.abs(i - near) < Math.abs(best - near)) best = i;
  }
  return best === -1 ? null : { from: best, to: best + words.length };
}
