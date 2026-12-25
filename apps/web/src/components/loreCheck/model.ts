/** How a checked text is drawn: its paragraphs, cut where findings are marked. */
import { placeOf } from "@frontier/vault";
import type { LoreCheckFinding } from "../../api.ts";

export type Tab = "clashes" | "new" | "agrees";

export const tabOf = (f: LoreCheckFinding): Tab =>
  f.kind === "new" ? "new" : f.kind === "agrees" ? "agrees" : "clashes";

export const KIND_WORDS: Record<LoreCheckFinding["kind"], string> = {
  contradiction: "Contradicts the lore",
  rule: "Breaks a world rule",
  maybe: "Might contradict",
  new: "New to the lore",
  agrees: "Agrees",
};

/** The words of a finding as they stand in the text now. */
export const wordsNow = (f: LoreCheckFinding): string =>
  f.state === "fixed" ? f.suggestion : f.anchor;

export interface Piece {
  text: string;
  finding?: LoreCheckFinding;
}
export interface Paragraph {
  /** 1 to 6 for a heading, else 0. */
  heading: number;
  pieces: Piece[];
}

/** Markdown as it reads: links as their words, no emphasis marks, embeds left out. */
export const readable = (text: string): string =>
  text
    .replace(/!\[\[[^\]]*\]\]/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, "$1")
    .replace(/\[\[([^\]]*)\]\]/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<\/?u>/gi, "")
    .replace(/(\*\*|__|~~|`)/g, "")
    .replace(/(^|[^\p{L}\p{N}])[*_](?=\S)|(\S)[*_](?![\p{L}\p{N}])/gu, "$1$2");

const RANK = { contradiction: 0, rule: 0, maybe: 1, new: 2, agrees: 3 } as const;

/**
 * The text in paragraphs with each finding's words as a piece of their own. Where two findings
 * overlap the graver one is marked; the other is still in the list.
 */
export function drawn(text: string, findings: readonly LoreCheckFinding[]): Paragraph[] {
  const marks: { from: number; to: number; finding: LoreCheckFinding }[] = [];
  const ranked = [...findings].sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.at - b.at);
  for (const finding of ranked) {
    const at = placeOf(text, wordsNow(finding), finding.at);
    if (at && !marks.some((m) => m.from < at.to && at.from < m.to)) marks.push({ ...at, finding });
  }
  marks.sort((a, b) => a.from - b.from);

  const out: Paragraph[] = [];
  let start = 0;
  // A blank line ends a paragraph, unless a mark runs over it; a heading is one by itself.
  const ends = [...text.matchAll(/\n[ \t]*(?:\n[ \t]*)+|(?<=^#{1,6} .*)\n|\n(?=#{1,6} )/gm)].filter(
    (m) => !marks.some((x) => x.from < m.index && m.index < x.to),
  );
  for (const [from, to] of [
    ...ends.map((m) => {
      const pair: [number, number] = [start, m.index];
      start = m.index + m[0].length;
      return pair;
    }),
    [start, text.length] as [number, number],
  ]) {
    const pieces: Piece[] = [];
    let at = from;
    const hash = /^(#{1,6}) /.exec(text.slice(from, to));
    if (hash) at += hash[0].length;
    for (const m of marks) {
      if (m.from < at || m.to > to) continue;
      if (m.from > at) pieces.push({ text: text.slice(at, m.from) });
      pieces.push({ text: text.slice(m.from, m.to), finding: m.finding });
      at = m.to;
    }
    if (at < to) pieces.push({ text: text.slice(at, to) });
    const shown = pieces.map((p) => ({ ...p, text: readable(p.text) })).filter((p) => p.text);
    if (shown.some((p) => p.text.trim() !== "")) {
      out.push({ heading: hash ? hash[1]!.length : 0, pieces: shown });
    }
  }
  return out;
}

/** The sentence around a finding, for starting an entry about something new. */
export function sentenceAround(text: string, f: LoreCheckFinding): string {
  const at = placeOf(text, wordsNow(f), f.at);
  if (!at) return readable(wordsNow(f));
  const before = text.slice(0, at.from);
  const from =
    Math.max(
      before.lastIndexOf("\n"),
      ...[...before.matchAll(/[.!?]["”’]?\s/g)].map((m) => m.index + m[0].length - 1),
      -1,
    ) + 1;
  // From the last of the words, which may be the full stop itself.
  const last = Math.max(at.from, at.to - 1);
  const end = /[.!?]["”’]?(?=\s|$)|\n/.exec(text.slice(last));
  const to = end ? last + end.index + end[0].length : text.length;
  return readable(text.slice(from, to)).trim();
}
