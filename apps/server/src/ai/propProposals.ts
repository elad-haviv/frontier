/**
 * Values for a type's properties that the AI read in an entry's text (stage 38), checked before
 * the author sees them. A value is kept only when its sentence is in the entry and the words that
 * state it are in the sentence, and when it fits the property's kind: a choice must be one of the
 * choices (else it is offered as "not a choice" with the nearest one), a number must be written in
 * the words, a checkbox needs words that say yes or no, a date must be written as a date. A link
 * is matched to an entry as a relation's who is: by title, then by another name, entries of the
 * property's type first; with no match, the closest entry is offered, else the name is kept.
 */
import type { TypeProp } from "@frontier/schema";
import { collapse } from "../proposals/store.js";
import { matchName, type NamedEntry, plainName } from "./relationProposals.js";

/** One property as the model answers it. */
export interface ReadProp {
  key: string;
  value: string;
  quote: string;
  words: string;
  stated: boolean;
}

export interface TypedEntry extends NamedEntry {
  /** The entry's type, its own or its folder's. */
  type: string | null;
}

export interface PropOp {
  op: "set_prop";
  key: string;
  kind: TypeProp["kind"];
  value: string | number | boolean | string[];
  quote: string;
  words: string;
  stated: boolean;
  linkPath?: string | null;
  match?: "title" | "alias" | "none";
  maybe?: string | null;
  notChoice?: string;
  alsoRelation?: boolean;
}

/** The kinds the prose can fill; maps, chronicles and trees are rarely named in it. */
export const READABLE_KINDS: TypeProp["kind"][] = [
  "text",
  "number",
  "date",
  "checkbox",
  "list",
  "choice",
  "link",
];

const lower = (s: string) => collapse(s).toLowerCase();

/** "Marshals" and "marshal" are the same choice; letter case aside. */
const choiceWord = (s: string): string => {
  const w = lower(s);
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && /(s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
};

export const sameChoice = (a: string, b: string): boolean => choiceWord(a) === choiceWord(b);

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length]!;
}

/**
 * The choice nearest to a word the list lacks: one that holds it or is held by it ("Marshal" and
 * "Field Marshal"), else the one fewest letters away. Null when there are no choices.
 */
export function nearestChoice(word: string, options: string[]): string | null {
  if (options.length === 0) return null;
  const w = choiceWord(word);
  const holds = options.find((o) => choiceWord(o).includes(w) || w.includes(choiceWord(o)));
  if (holds) return holds;
  let best = options[0]!;
  let score = Infinity;
  for (const o of options) {
    const d = distance(w, choiceWord(o)) / Math.max(w.length, o.length);
    if (d < score) [best, score] = [o, d];
  }
  return best;
}

const SMALL: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};
const SCALE: Record<string, number> = { thousand: 1e3, million: 1e6 };

/** Every number written in a text, as digits ("1,200", "3.5") or in words ("thirty-two"). */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/-?\d[\d,]*(?:\.\d+)?/g)) {
    const n = Number(m[0].replace(/,/g, ""));
    if (Number.isFinite(n)) out.push(n);
  }
  let total = 0;
  let current = 0;
  let run = false;
  const end = () => {
    if (run) out.push(total + current);
    total = 0;
    current = 0;
    run = false;
  };
  for (const tok of text.toLowerCase().split(/[^a-z]+/)) {
    if (tok in SMALL) {
      current += SMALL[tok]!;
      run = true;
    } else if (tok === "hundred") {
      current = (run ? current || 1 : 1) * 100;
      run = true;
    } else if (tok in SCALE) {
      total += (run ? current || 1 : 1) * SCALE[tok]!;
      current = 0;
      run = true;
    } else if (tok === "and" && run) {
      continue;
    } else if (tok !== "") end();
  }
  end();
  return out;
}

/** A number the model gave, as digits or in words; null when it is not one number. */
export function numberOf(value: string): number | null {
  const raw = value.trim().replace(/,/g, "");
  if (raw !== "" && Number.isFinite(Number(raw))) return Number(raw);
  const found = numbersIn(value);
  return found.length === 1 ? found[0]! : null;
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const pad = (n: number, width: number) => String(n).padStart(width, "0");

/** Every date a text writes as a day, a month and a year, as year-month-day. */
export function datesIn(text: string): string[] {
  const out = [...text.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].map((m) => m[0]);
  const month = `(${MONTHS.join("|")}|${MONTHS.map((m) => m.slice(0, 3)).join("|")})\\.?`;
  const day = "(\\d{1,2})(?:st|nd|rd|th)?";
  const year = "(\\d{1,4})";
  const write = (y: string, m: string, d: string) => {
    const mi = MONTHS.findIndex((x) => x.startsWith(m.toLowerCase().slice(0, 3)));
    const dn = Number(d);
    if (mi >= 0 && dn >= 1 && dn <= 31)
      out.push(`${pad(Number(y), 4)}-${pad(mi + 1, 2)}-${pad(dn, 2)}`);
  };
  for (const m of text.matchAll(new RegExp(`\\b${day}(?: of)? ${month},? ${year}\\b`, "gi")))
    write(m[3]!, m[2]!, m[1]!);
  for (const m of text.matchAll(new RegExp(`\\b${month} ${day},? ${year}\\b`, "gi")))
    write(m[3]!, m[1]!, m[2]!);
  return out;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const NEGATION = /\b(not|never|no|none|nor|without|neither)\b|n't\b/i;

/** Yes or no from the model's answer; null for anything else. */
function yesNo(value: string): boolean | null {
  const v = value.trim().toLowerCase();
  if (["yes", "true", "y"].includes(v)) return true;
  if (["no", "false", "n"].includes(v)) return false;
  return null;
}

/**
 * With no entry by that name, one that shares its first name ("Ilsa Varn" for "Ilsa Thorne"),
 * the first in the order given; null when none does.
 */
export function sameFirstName(name: string, entries: NamedEntry[]): string | null {
  const first = lower(name).split(" ")[0];
  if (!first) return null;
  return entries.find((e) => lower(e.title).split(" ")[0] === first)?.path ?? null;
}

export interface PropCheckInput {
  path: string;
  body: string;
  read: ReadProp[];
  /** The properties that were asked about. */
  asked: TypeProp[];
  entries: TypedEntry[];
  /** The names the same reading proposed relations to, for "Also proposed as a relation". */
  relationNames?: string[];
}

/** The values worth showing, at most one per property. */
export function checkProps(input: PropCheckInput): PropOp[] {
  const { path, body } = input;
  const flat = lower(body);
  const related = new Set((input.relationNames ?? []).map((n) => lower(plainName(n))));
  const out: PropOp[] = [];
  const done = new Set<string>();
  for (const r of input.read) {
    const prop = input.asked.find((p) => p.key.toLowerCase() === r.key.trim().toLowerCase());
    if (!prop || !READABLE_KINDS.includes(prop.kind)) continue;
    if (done.has(prop.key.toLowerCase())) continue;
    const quote = r.quote.trim();
    const words = r.words.trim();
    const raw = String(r.value ?? "").trim();
    if (!quote || !words || !raw) continue;
    if (!flat.includes(lower(quote)) || !lower(quote).includes(lower(words))) continue;
    const inWords = (s: string) => lower(words).includes(lower(s));
    // "Marshals" is in "the rank of Marshal".
    const inChoiceWords = (s: string) => inWords(s) || lower(words).includes(choiceWord(s));
    const base = { op: "set_prop" as const, key: prop.key, kind: prop.kind, quote, words };
    let op: PropOp | null = null;
    switch (prop.kind) {
      case "text":
        if (inWords(raw)) op = { ...base, value: raw, stated: r.stated };
        break;
      case "list": {
        const items = raw
          .split(/\s*(?:,|;|\band\b)\s*/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (items.length > 0 && items.every(inWords))
          op = { ...base, value: items, stated: r.stated };
        break;
      }
      case "number": {
        const n = numberOf(raw);
        if (n !== null && numbersIn(words).includes(n))
          op = { ...base, value: n, stated: r.stated };
        break;
      }
      case "checkbox": {
        const yes = yesNo(raw);
        // Only when the words say it one way or the other: "no" needs a no in them.
        if (yes !== null && yes !== NEGATION.test(words))
          op = { ...base, value: yes, stated: r.stated };
        break;
      }
      case "date": {
        const m = ISO.exec(raw);
        if (!m || Number(m[2]) < 1 || Number(m[2]) > 12 || Number(m[3]) < 1 || Number(m[3]) > 31)
          break;
        if (datesIn(words).includes(raw)) op = { ...base, value: raw, stated: r.stated };
        break;
      }
      case "choice": {
        const options = prop.options ?? [];
        const named = options.find((o) => sameChoice(o, raw));
        if (named) {
          if (inChoiceWords(raw) || inChoiceWords(named))
            op = { ...base, value: named, stated: r.stated };
        } else if (inChoiceWords(raw)) {
          // Never written as it is: the nearest choice is offered, and an owner may add the word.
          op = {
            ...base,
            value: nearestChoice(raw, options) ?? "",
            notChoice: raw,
            stated: r.stated,
          };
        }
        break;
      }
      case "link": {
        const name = plainName(raw);
        if (!name || !inWords(name)) break;
        const others = input.entries.filter((e) => e.path !== path);
        const wanted = prop.to?.toLowerCase();
        // Entries of the type the property points at come first.
        const ordered = wanted
          ? [
              ...others.filter((e) => e.type?.toLowerCase() === wanted),
              ...others.filter((e) => e.type?.toLowerCase() !== wanted),
            ]
          : others;
        const m = matchName(raw, ordered, `${quote} ${body}`);
        op = {
          ...base,
          value: name,
          stated: r.stated,
          linkPath: m.path,
          match: m.match,
          maybe: m.path ? null : (m.maybe ?? sameFirstName(name, ordered)),
          ...(related.has(lower(name)) ? { alsoRelation: true } : {}),
        };
        break;
      }
      default:
        break;
    }
    if (!op) continue;
    done.add(prop.key.toLowerCase());
    out.push(op);
  }
  return out;
}

/**
 * The properties of a type an entry is asked about: those it has no value for, its own or the
 * type's, of a kind the prose can fill, and none that only Frontier reads.
 */
export function askable(
  props: TypeProp[],
  has: (key: string) => boolean,
  system: (key: string) => boolean,
): TypeProp[] {
  return props.filter(
    (p) =>
      READABLE_KINDS.includes(p.kind) && p.value === undefined && !system(p.key) && !has(p.key),
  );
}
