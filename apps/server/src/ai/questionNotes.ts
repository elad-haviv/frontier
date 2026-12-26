/**
 * Question me (stage 80): what a session shows, what a tap records, and the notes at the end. No
 * model has a say here: the entry's side of a question is held back until the answer is in, the
 * record is made from the author's taps alone, and the notes speak of the lines asked, never of
 * the world, and never as a score.
 */
import {
  type AskedQuestion,
  type Mark,
  type NoteItem,
  type OriginFact,
  type QuestionSessionView,
  type QuestionSource,
  RULING_TAPS,
  type Rung,
  RUNGS,
  type SaidToday,
  type SessionNotes,
  type Tap,
  TAPS_FOR,
} from "@frontier/schema";
import { isInAppendix, splitFrontmatter } from "@frontier/vault";
import { ApiError } from "../errors.js";
import type { VaultIndex } from "../index/build.js";
import { plainForQuotes } from "./lore.js";
import { askedOf, nextQuestion } from "./questioning.js";
import {
  type Kept,
  type KeptMark,
  type KeptRuling,
  type QuestionSession,
  shortId,
  type StoredQuestion,
} from "./questions.js";

/** Whether every question the session will put has its answer. */
export function allAnswered(s: QuestionSession): boolean {
  const asked = askedOf(s);
  return asked.length > 0 && asked.every((q) => q.answer !== null) && nextQuestion(s) === null;
}

/** Whether the entry's side of a question may be shown: never before its answer. */
export function revealed(s: QuestionSession, q: StoredQuestion): boolean {
  if (q.answer === null) return false;
  return s.settings.reveal === "each" || s.state === "done" || allAnswered(s);
}

/** A question as the browser may see it now. */
export function shownQuestion(s: QuestionSession, q: StoredQuestion): AskedQuestion {
  const open = revealed(s, q);
  return {
    id: q.id,
    rung: q.rung,
    kind: q.kind,
    text: q.text,
    answer: q.answer ? { text: q.answer.text, how: q.answer.how, sure: q.answer.sure } : null,
    revealed: open,
    sources: open ? q.sources : [],
    about: open ? q.about : "",
    back: open && q.back ? { ruling: q.back.ruling, at: q.back.at } : null,
    reading: open ? q.reading : null,
    tap: q.tap,
    ruling: q.ruling,
    addedKept: q.addedNote !== null,
    // Where a line came from is shown only once the author has said what is true.
    origins:
      open && q.tap !== null
        ? [...new Set(q.sources.map((x) => x.path))].map((path) => ({
            path,
            facts: s.origins[path] ?? [{ kind: "unknown" as const }],
          }))
        : [],
  };
}

const line = (index: VaultIndex, path: string, quote: string): boolean => {
  const note = index.note(path);
  return (
    note !== undefined &&
    plainForQuotes(splitFrontmatter(note.text).body).includes(plainForQuotes(quote))
  );
};

/** The marks that still stand: a mark lapses when its line is no longer in the entry word for word. */
export const liveMarks = (kept: Kept, index: VaultIndex): KeptMark[] =>
  kept.marks.filter((m) => line(index, m.path, m.quote));

const same = (a: { path: string; quote: string }, b: { path: string; quote: string }) =>
  a.path === b.path && plainForQuotes(a.quote) === plainForQuotes(b.quote);

/** The words that are the author's ruling: what they wrote as one, or else their answer. */
const rulingWords = (q: StoredQuestion, ruling: string): string =>
  ruling.trim() || (q.answer?.how === "typed" ? q.answer.text.trim() : "");

/**
 * What is kept once the author taps. Whatever this question recorded before is taken back first,
 * so a tap can be changed. Returns the question as it now is, and what is kept.
 */
export function afterTap(
  kept: Kept,
  s: QuestionSession,
  q: StoredQuestion,
  tap: Tap,
  ruling: string,
  now = new Date(),
): { kept: Kept; question: StoredQuestion } {
  const quiet = tap === "open" || tap === "bad";
  if (!quiet && !TAPS_FOR[q.kind].includes(tap)) {
    throw new ApiError("invalid", "That is not one of this question's answers.");
  }
  if (q.answer === null && q.kind !== "mystery") {
    throw new ApiError("invalid", "Answer the question first.");
  }
  const at = now.toISOString();
  const words = rulingWords(q, ruling);
  if (RULING_TAPS.includes(tap) && tap !== "first" && tap !== "second" && words === "") {
    throw new ApiError("invalid", "Say how it is, in your own words.");
  }

  // Take back what this question recorded before.
  const asked = plainForQuotes(q.text);
  let marks = kept.marks.filter((m) => !(m.session === s.id && plainForQuotes(m.asked) === asked));
  let rulings = kept.rulings.filter((r) => r.id !== q.rulingId);
  let open = kept.open.filter((o) => plainForQuotes(o.asked) !== asked);
  let bad = kept.bad.filter((o) => plainForQuotes(o.asked) !== asked);

  const mark = (x: QuestionSource, m: Mark) => {
    marks = [
      ...marks.filter((old) => !same(old, x)),
      {
        path: x.path,
        quote: x.quote,
        heading: x.heading,
        mark: m,
        at,
        asked: q.text,
        session: s.id,
      },
    ];
  };
  let rulingId: string | null = null;
  const rule = (lines: KeptRuling["lines"]) => {
    if (words === "") return;
    rulingId = shortId(8);
    rulings = [
      ...rulings,
      {
        id: rulingId,
        at,
        asked: q.text,
        said: words,
        lines,
        written: false,
        session: s.id,
        askedBack: null,
      },
    ];
  };
  const [a, b] = q.sources;
  const first = q.sources[0] ?? null;
  const place = {
    asked: q.text,
    path: first?.path ?? (q.home || null),
    quote: first?.quote ?? "",
    at,
  };
  switch (tap) {
    case "had":
      if (a) mark(a, "mine");
      break;
    case "forgot":
      if (a) mark(a, "foggy");
      break;
    case "notMine":
      if (a) mark(a, "notMine");
      break;
    case "mineRight":
      if (a) mark(a, "rewrite");
      break;
    case "first":
    case "second": {
      const [keep, over] = tap === "first" ? [a, b] : [b, a];
      if (keep) mark(keep, "mine");
      if (over) mark(over, "rewrite");
      rule([
        ...(keep ? [{ ...keep, side: "kept" as const }] : []),
        ...(over ? [{ ...over, side: "overruled" as const }] : []),
      ]);
      break;
    }
    case "both":
      for (const x of q.sources) mark(x, "mine");
      rule(q.sources.map((x) => ({ ...x, side: "kept" as const })));
      break;
    case "ruled":
      rule(q.sources.map((x) => ({ ...x, side: "bears" as const })));
      break;
    case "later":
    case "unnoticed":
      for (const x of q.sources) mark(x, "decide");
      break;
    case "stands":
    case "changed":
      rulings = rulings.map((r) =>
        r.id === q.back?.id
          ? { ...r, askedBack: at, ...(tap === "changed" ? { said: words, written: false } : {}) }
          : r,
      );
      break;
    case "shut":
    case "openToo":
    case "open":
      open = [...open, place];
      break;
    case "bad":
      bad = [...bad, place];
      break;
  }
  return {
    kept: { ...kept, marks, rulings, open, bad },
    question: {
      ...q,
      // Something left open is answered by its tap.
      answer: q.answer ?? { text: "", how: "typed", sure: null, at },
      tap,
      ruling: ruling.trim(),
      rulingId,
      done: null,
    },
  };
}

/** A question's answer was soft: not known, never decided, a guess, forgotten or not the author's. */
const soft = (q: StoredQuestion): boolean =>
  q.answer !== null &&
  (q.answer.how !== "typed" ||
    q.answer.sure === "guessing" ||
    (["forgot", "notMine", "later", "unnoticed"] as Tap[]).includes(q.tap ?? "had"));

/**
 * The notes at the end, made from the taps alone: where the footing gave, what was said today, and
 * what to decide, rewrite, review and reread, a few of each, in that order.
 */
export function notesOf(s: QuestionSession, kept: Kept, index: VaultIndex): SessionNotes {
  const answered = askedOf(s).filter((q) => q.answer !== null);
  const climbed = answered.filter((q) => q.kind !== "back");
  const at = (r: Rung) => RUNGS.indexOf(r);
  const gaveAt = Math.min(Infinity, ...climbed.filter(soft).map((q) => at(q.rung)));
  const held = climbed.map((q) => at(q.rung)).filter((r) => r < gaveAt);
  const firm = held.length ? RUNGS[Math.max(...held)]! : null;

  const linked = (path: string) => {
    const seen = new Set<string>();
    return index.backlinks(path).flatMap((b) => {
      // A log or a deleted copy in the appendix leans on nothing.
      if (seen.has(b.path) || seen.size >= 8 || isInAppendix(b.path)) return [];
      seen.add(b.path);
      return [{ path: b.path, title: b.title }];
    });
  };
  const homeOf = (q: StoredQuestion) => {
    const note = q.home ? index.note(q.home) : undefined;
    return note ? { path: note.path, title: note.title } : null;
  };
  const item = (
    q: StoredQuestion,
    mark: Mark,
    source: QuestionSource | null,
    other: QuestionSource | null = null,
  ): NoteItem => ({
    question: q.id,
    asked: q.text,
    rung: q.rung,
    mark,
    said: rulingWords(q, q.ruling),
    sure: q.answer?.sure ?? null,
    source,
    other,
    facts: source ? (s.origins[source.path] ?? [{ kind: "unknown" }]) : [],
    linked: source && mark === "rewrite" ? linked(source.path) : [],
    reading: q.reading?.text ?? "",
    done: q.done,
  });

  const decide: NoteItem[] = [];
  const rewrite: NoteItem[] = [];
  const review: NoteItem[] = [];
  const reread: NoteItem[] = [];
  const open: SessionNotes["open"] = [];
  const counts = { had: 0, forgot: 0, notMine: 0, rewrite: 0, decide: 0, rulings: 0, open: 0 };
  for (const q of answered) {
    const [a, b] = [q.sources[0] ?? null, q.sources[1] ?? null];
    switch (q.tap) {
      case "had":
      case "stands":
        counts.had++;
        break;
      case "forgot":
        counts.forgot++;
        reread.push(item(q, "foggy", a));
        break;
      case "notMine":
        counts.notMine++;
        review.push(item(q, "notMine", a));
        break;
      case "mineRight":
        counts.rewrite++;
        rewrite.push(item(q, "rewrite", a));
        break;
      case "first":
      case "second":
        counts.rewrite++;
        rewrite.push(q.tap === "first" ? item(q, "rewrite", b, a) : item(q, "rewrite", a, b));
        break;
      case "later":
      case "unnoticed":
        counts.decide++;
        decide.push(item(q, "decide", a, b));
        break;
      case "shut":
      case "openToo":
      case "open":
        counts.open++;
        open.push({ asked: q.text, source: a, home: a ? null : homeOf(q) });
        break;
      default:
        break;
    }
  }

  const said: SaidToday[] = [];
  for (const r of kept.rulings.filter((x) => x.session === s.id)) {
    const where = r.lines.find((l) => l.side === "kept") ?? r.lines[0] ?? null;
    said.push({
      id: r.id,
      kind: "ruling",
      asked: r.asked,
      said: r.said,
      source: where
        ? { path: where.path, title: where.title, heading: where.heading, quote: where.quote }
        : null,
      written: r.written,
    });
  }
  counts.rulings = said.length;
  for (const q of answered) {
    if (q.addedNote !== null && q.reading?.added) {
      said.push({
        id: q.id,
        kind: "added",
        asked: q.text,
        said: q.reading.added,
        source: q.sources[0] ?? null,
        written: false,
      });
    }
  }

  return {
    answered: answered.length,
    firm,
    gave: Number.isFinite(gaveAt) ? RUNGS[gaveAt]! : null,
    counts,
    said,
    door: doorOf(s, [...decide, ...rewrite, ...review, ...reread]),
    decide,
    rewrite,
    review,
    reread,
    open,
  };
}

/** Two soft spots that the same AI session log lists: the session, and what else it made. */
function doorOf(s: QuestionSession, items: NoteItem[]): SessionNotes["door"] {
  const soft = [...new Set(items.flatMap((i) => (i.source ? [i.source.path] : [])))];
  const byLog = new Map<string, { fact: Extract<OriginFact, { kind: "log" }>; from: string[] }>();
  for (const path of soft) {
    for (const f of s.origins[path] ?? []) {
      if (f.kind !== "log") continue;
      const found = byLog.get(f.path) ?? { fact: f, from: [] };
      found.from.push(path);
      byLog.set(f.path, found);
    }
  }
  const best = [...byLog.values()].sort((a, b) => b.from.length - a.from.length)[0];
  if (!best || best.from.length < 2) return null;
  return {
    title: best.fact.title,
    at: best.fact.at,
    log: best.fact.path,
    from: best.from,
    others: (s.logs[best.fact.path] ?? []).filter((x) => !best.from.includes(x.path)),
  };
}

/** The whole session as the browser sees it. */
export function viewOf(
  s: QuestionSession,
  kept: Kept,
  index: VaultIndex,
  canChange: boolean,
): QuestionSessionView {
  return {
    id: s.id,
    at: s.at,
    title: s.title,
    subject: s.subject,
    count: Math.min(s.count, Math.max(s.pool.length, 1)),
    entries: s.entries.length,
    state: s.state,
    settings: s.settings,
    asked: askedOf(s).map((q) => shownQuestion(s, q)),
    notes: s.state === "done" ? notesOf(s, kept, index) : null,
    canChange,
  };
}
