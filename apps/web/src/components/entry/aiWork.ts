/**
 * Stage 85: what the AI is doing, in words. `worked` keeps what the server told; `lineOf` makes
 * the line shown now from it. A line that names an entry or counts something comes from an event;
 * when the model keeps its thinking to itself, the lines say what it was asked to do, no more.
 */
import type { AiWorkEvent } from "@frontier/schema";

export interface Work {
  kind: "missing" | "draft";
  /** The entry looked at, or the one being drafted. */
  subject: string;
  started: number;
  stage: "read" | "think" | "write" | "last";
  /** When the last thing was told. */
  at: number;
  /** The entries given to the AI, by title, out of `of`; null until the server has said. */
  entries: string[] | null;
  of: number;
  /** When they were given. */
  readAt: number;
  /** The entries its newest thought names, and all it has named so far. */
  about: string[];
  seen: string[];
  found: { name: string; exists: boolean }[];
  questions: number;
  paragraph: number;
}

export const STEPS = {
  missing: ["Reading", "Thinking", "Finding entries", "Asking questions"],
  draft: ["Reading", "Thinking", "Writing", "Checking"],
} as const;

export const began = (kind: Work["kind"], subject: string, now: number): Work => ({
  kind,
  subject,
  started: now,
  stage: "read",
  at: now,
  entries: null,
  of: 0,
  readAt: now,
  about: [],
  seen: [],
  found: [],
  questions: 0,
  paragraph: 0,
});

/** The work after one more event. */
export function worked(w: Work, e: AiWorkEvent, now: number): Work {
  switch (e.type) {
    case "read":
      // Sent, or sent again after a failure: what came before does not count.
      return {
        ...began(w.kind, w.subject, w.started),
        at: now,
        readAt: now,
        entries: e.entries,
        of: e.of,
      };
    case "thinking":
      return {
        ...w,
        stage: w.stage === "read" ? "think" : w.stage,
        at: now,
        about: e.about,
        seen: [...new Set([...w.seen, ...e.about])],
      };
    case "found":
      return {
        ...w,
        stage: w.stage === "last" ? "last" : "write",
        at: now,
        found: [...w.found, { name: e.name, exists: e.exists }],
      };
    case "question":
      return { ...w, stage: "last", at: now, questions: e.count };
    case "writing":
      return { ...w, stage: "write", at: now, paragraph: e.paragraph };
    case "checking":
      return { ...w, stage: "last", at: now };
    default:
      // Something a newer server tells.
      return w;
  }
}

/** A line: plain words, and names set apart. */
export interface Line {
  /** Which of the four steps it belongs to, from 0. */
  step: number;
  parts: (string | { name: string })[];
  /** The entries it is about. */
  about: string[];
}

/** How long "Reading …" stays, also when the thinking begins at once: it has the count. */
const READING = 3000;
/** How long a thought about an entry is news. */
const FRESH = 7000;
/** How long each line stays when nothing new is told. */
const TURN = 4000;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function reading(w: Work): Line["parts"] {
  const subject = { name: w.subject };
  if (w.kind === "draft") {
    if (!w.entries) return ["Looking for entries that go with ", subject];
    if (w.entries.length === 0) return ["No entries go with ", subject, " yet"];
    return [`Reading ${plural(w.entries.length, "entry", "entries")} that may go with `, subject];
  }
  if (!w.entries) return ["Looking up what ", subject, " is linked with"];
  const linked = w.entries.length - 1;
  const all = w.of - 1;
  if (linked === 0) return ["Reading ", subject, ", which is linked with nothing yet"];
  return [
    "Reading ",
    subject,
    linked < all
      ? ` and ${linked} of its ${all} linked entries`
      : ` and ${plural(linked, "linked entry", "linked entries")}`,
  ];
}

function pondering(w: Work): string[] {
  const n = w.entries?.length ?? 0;
  const over = n > 1 ? `Pondering all ${n} entries` : "Pondering";
  return w.kind === "draft"
    ? [over, "Looking for what belongs in it", "Connecting the dots", "Looking for the right tone"]
    : [
        over,
        "Looking for names that have no entry",
        "Connecting the dots",
        "Looking for what is left open",
      ];
}

/** The line for now. */
export function lineOf(w: Work, now: number): Line {
  const line = (step: number, parts: Line["parts"], about: string[] = []) => ({
    step,
    parts,
    about,
  });
  const since = now - w.at;
  const early = w.stage === "read" || w.stage === "think";
  if (early && (w.entries === null || now - w.readAt < READING)) return line(0, reading(w));
  if (early) {
    const [a, b, ...rest] = w.about;
    if (a !== undefined && since < FRESH) {
      if (b === undefined) return line(1, ["Thinking about ", { name: a }], w.about);
      const more = rest.length ? ` and ${rest.length} more` : "";
      return line(
        1,
        ["Connecting ", { name: a }, more ? ", " : " and ", { name: b }, more],
        w.about,
      );
    }
    const lines = pondering(w);
    // After a thought gone stale, or the reading line, the turning starts at the first.
    const from = w.stage === "read" ? READING : a !== undefined ? FRESH : 0;
    return line(1, [lines[Math.floor((since - from) / TURN) % lines.length]!]);
  }
  if (w.kind === "draft") {
    if (w.stage === "write")
      return line(2, ["Writing ", { name: w.subject }, `, paragraph ${w.paragraph}`]);
    return line(3, ["Checking it against the entries it read"]);
  }
  if (w.stage === "write") {
    const last = w.found.at(-1)!;
    if (since < FRESH)
      return line(2, [
        { name: last.name },
        last.exists ? " exists already, left out" : " has no entry yet",
      ]);
    return line(2, ["Looking for more"]);
  }
  if (w.questions === 0) return line(3, ["Asking what the entry leaves open"]);
  return line(3, [`${plural(w.questions, "question", "questions")} so far, 2 at most`]);
}

export const wordsOf = (line: Line): string =>
  line.parts.map((p) => (typeof p === "string" ? p : p.name)).join("");

/** A line stays at least this long, so it can be read. */
export const HOLD = 2500;

/** The line to show: the one shown until it has had its time, then what is so now. */
export function paced(
  shown: { line: Line; at: number },
  wanted: Line,
  now: number,
): { line: Line; at: number } {
  if (wordsOf(shown.line) === wordsOf(wanted)) return shown;
  // What is read is told at once: it takes the place of the words that waited for it.
  if (wanted.step > 0 && now - shown.at < HOLD) return shown;
  return { line: wanted, at: now };
}
