/**
 * Stage 81: finding the entries a work names. Prose has no [[links]]: a chapter writes "Tas'va" or
 * an alias, and the margin finds the entry by its name.
 */
import { isInAppendix } from "@frontier/vault";

export interface Named {
  path: string;
  title: string;
  aliases: readonly string[];
}

export interface FoundName {
  path: string;
  /** The name as the text writes it, at its first place. */
  name: string;
  at: number;
  count: number;
}

/** Names shorter than this are too likely to be ordinary words. */
const SHORTEST = 3;

/** Curly quotes and apostrophes as straight ones, so "Tas’va" and "Tas'va" are one name. */
export const plainQuotes = (text: string): string =>
  text.replace(/[\u2018\u2019\u02BC]/g, "'").replace(/[\u201C\u201D]/g, '"');

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The entries whose name or alias the text holds as whole words, in the order they first come.
 * A name two entries share is left out: the text does not say which is meant. Appendix files are
 * never found; they are not lore to write against.
 */
export function namesIn(text: string, notes: readonly Named[]): FoundName[] {
  const owners = new Map<string, string | null>();
  for (const n of notes) {
    if (isInAppendix(n.path)) continue;
    for (const raw of [n.title, ...n.aliases]) {
      const name = plainQuotes(raw).trim().toLowerCase();
      if (name.length < SHORTEST) continue;
      const held = owners.get(name);
      owners.set(name, held === undefined || held === n.path ? n.path : null);
    }
  }
  const names = [...owners.entries()].filter((e): e is [string, string] => e[1] !== null);
  if (names.length === 0) return [];
  // Longer names first, so "Spirescale Moth" wins over "Moth".
  names.sort((a, b) => b[0].length - a[0].length);
  const plain = plainQuotes(text);
  const found = new Map<string, FoundName>();
  // In pieces, so one pattern never grows past what the engine takes.
  for (let i = 0; i < names.length; i += 400) {
    const piece = names.slice(i, i + 400);
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])(${piece.map(([n]) => escaped(n)).join("|")})(?![\\p{L}\\p{N}])`,
      "giu",
    );
    for (const m of plain.matchAll(pattern)) {
      const path = owners.get(m[1]!.toLowerCase());
      if (!path) continue;
      const had = found.get(path);
      if (had) {
        had.count += 1;
        if (m.index < had.at) Object.assign(had, { at: m.index, name: m[1]! });
      } else found.set(path, { path, name: m[1]!, at: m.index, count: 1 });
    }
  }
  return [...found.values()].sort((a, b) => a.at - b.at);
}

/** How many words a text has, as the outline counts them. */
export function wordsIn(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** The first paragraph of prose of an entry's body: no heading, table, embed or rule. */
export function openingOf(body: string, most = 420): string {
  const first = body
    .replace(/```[\s\S]*?```/g, "")
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .find(
      (b) =>
        b !== "" &&
        !/^#{1,6}\s/.test(b) &&
        !b.startsWith("|") &&
        !b.startsWith("![") &&
        !/^([-*_]\s*){3,}$/.test(b),
    );
  if (!first) return "";
  const plain = first
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
    .replace(/\[\[([^\]]*)\]\]/g, (_m, t: string) => (t.split("#")[0] ?? "").split("/").pop()!)
    .replace(/(\*\*|__|~~|==|`)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= most) return plain;
  const head = plain.slice(0, most);
  const stop = head.lastIndexOf(". ");
  return stop > most * 0.4 ? head.slice(0, stop + 1) : `${head.slice(0, head.lastIndexOf(" "))}…`;
}
