/**
 * Question me (stage 80, docs/designs/stage-80-question-me.md): the AI questions an author about
 * their own lore, a rung harder each time, to find where they lost track of it. The entry's line is
 * shown only after the answer; the author's tap is the record, never the AI's reading; there is no
 * score. What is here is what the browser and the server say to each other, and the settings.
 */
import { z } from "zod";

/** The climb: harder never means more obscure, it means further from the page. */
export const RUNGS = ["page", "why", "scene", "two", "call"] as const;
export const Rung = z.enum(RUNGS);
export type Rung = z.infer<typeof Rung>;

/** What each rung is called, in small print above a question. */
export const RUNG_NAMES: Record<Rung, string> = {
  page: "From the page",
  why: "Why",
  scene: "In a scene",
  two: "Two entries",
  call: "Your call",
};

/** One sentence under the rung's name. */
export const RUNG_SAYS: Record<Rung, string> = {
  page: "Something an entry states outright.",
  why: "Leaving the page: the reason behind it.",
  scene: "Put the rule to use.",
  two: "They pull against each other.",
  call: "No page can answer this one.",
};

/**
 * What a question rests on: one line of an entry, two lines that pull against each other, nothing
 * an entry says (the author's call), something the entries leave open, or a ruling asked back.
 */
export const QUESTION_KINDS = ["one", "two", "call", "mystery", "back"] as const;
export const QuestionKind = z.enum(QUESTION_KINDS);
export type QuestionKind = z.infer<typeof QuestionKind>;

export const SURENESS = ["guessing", "fairly", "certain"] as const;
export const Sureness = z.enum(SURENESS);
export type Sureness = z.infer<typeof Sureness>;
export const SURENESS_NAMES: Record<Sureness, string> = {
  guessing: "Guessing",
  fairly: "Fairly sure",
  certain: "Certain",
};

/**
 * What the author says is true once the entry's line is beside the answer. Which taps a question
 * takes depends on its kind (`TAPS_FOR`); "open" and "bad" are the two quiet ones on every kind.
 */
export const TAPS = [
  // One entry's line.
  "had",
  "forgot",
  "notMine",
  "mineRight",
  // Two lines that pull against each other.
  "first",
  "second",
  "both",
  // The author's call, and a ruling asked back.
  "ruled",
  "stands",
  "changed",
  // Something left open.
  "shut",
  "openToo",
  "unnoticed",
  // Any kind.
  "later",
  "open",
  "bad",
] as const;
export const Tap = z.enum(TAPS);
export type Tap = z.infer<typeof Tap>;

export const TAPS_FOR: Record<QuestionKind, readonly Tap[]> = {
  one: ["had", "forgot", "notMine", "mineRight"],
  two: ["first", "second", "both", "later"],
  call: ["ruled", "later"],
  mystery: ["shut", "openToo", "unnoticed"],
  back: ["stands", "changed"],
};

/** The taps that keep the author's own words as a ruling. */
export const RULING_TAPS: readonly Tap[] = ["first", "second", "both", "ruled", "changed"];

/** A mark on one line of an entry, private to the person who was asked. */
export const MARKS = ["mine", "foggy", "notMine", "rewrite", "decide"] as const;
export const Mark = z.enum(MARKS);
export type Mark = z.infer<typeof Mark>;

/** A line of an entry, found there word for word when it was shown. */
export const QuestionSource = z.object({
  path: z.string(),
  title: z.string(),
  /** The heading the line is under; empty when it is under none. */
  heading: z.string(),
  quote: z.string(),
});
export type QuestionSource = z.infer<typeof QuestionSource>;

/**
 * Where an entry came from, as dated facts and never as a verdict: an AI session log that lists
 * the file, a version saved through an AI app, the person's own last version, or the import that
 * hides everything before it.
 */
export const OriginFact = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("log"),
    how: z.enum(["new", "updated"]),
    at: z.string().nullable(),
    /** What the session was called, and the log itself. */
    title: z.string(),
    path: z.string(),
  }),
  z.object({ kind: z.literal("via"), app: z.string(), at: z.string(), times: z.number() }),
  z.object({ kind: z.literal("yours"), at: z.string() }),
  z.object({ kind: z.literal("import"), at: z.string() }),
  z.object({ kind: z.literal("unknown") }),
]);
export type OriginFact = z.infer<typeof OriginFact>;

/** What the AI made of an answer. It may be wrong, and says so wherever it is shown. */
export const AnswerReading = z.object({
  text: z.string(),
  /** The tap it would expect, for a question on one line only; the author's tap is the record. */
  suggests: Tap.nullable(),
  /** Something the answer states that no entry given says, in the author's own words; or empty. */
  added: z.string(),
  /** "If so…": a line of another entry put beside the answer, with a question. */
  push: z.object({ text: z.string(), source: QuestionSource }).nullable(),
});
export type AnswerReading = z.infer<typeof AnswerReading>;

/** A question as the browser sees it. `sources` and `about` are empty until it may be revealed. */
export const AskedQuestion = z.object({
  id: z.string(),
  rung: Rung,
  kind: QuestionKind,
  text: z.string(),
  answer: z
    .object({
      text: z.string(),
      how: z.enum(["typed", "dontKnow", "neverDecided"]),
      sure: Sureness.nullable(),
    })
    .nullable(),
  /** Whether the entry's side is shown yet: never before the answer. */
  revealed: z.boolean(),
  sources: z.array(QuestionSource),
  /** One sentence on what pulls, or what bears on it. */
  about: z.string(),
  /** For a ruling asked back: the ruling, in the author's words, and when it was said. */
  back: z.object({ ruling: z.string(), at: z.string() }).nullable(),
  /** Null until read; `text` empty when there was no reading this time. */
  reading: AnswerReading.nullable(),
  tap: Tap.nullable(),
  /** The author's ruling, in their own words. */
  ruling: z.string(),
  /** Whether what the answer added is kept as a private note on the entry. */
  addedKept: z.boolean(),
  /** After the tap only: where each source's entry came from. */
  origins: z.array(z.object({ path: z.string(), facts: z.array(OriginFact) })),
});
export type AskedQuestion = z.infer<typeof AskedQuestion>;

export const SUBJECT_KINDS = ["working", "folder", "entry", "riskiest", "entries"] as const;
export const QuestionSubject = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("working") }),
  z.object({ kind: z.literal("folder"), folder: z.string() }),
  z.object({ kind: z.literal("entry"), path: z.string() }),
  z.object({ kind: z.literal("riskiest") }),
  /** Named entries: "Question me on those next". */
  z.object({ kind: z.literal("entries"), paths: z.array(z.string()).min(1).max(14) }),
]);
export type QuestionSubject = z.infer<typeof QuestionSubject>;

export const QUESTION_COUNTS = [5, 8, 12] as const;

/** The three choices of the design that are also settings; the defaults are what was approved. */
export const QuestioningSettings = z.object({
  /** When the entry's line is shown: after each answer, or all at the end. */
  reveal: z.enum(["each", "end"]).default("each"),
  /** Whether the AI reads each answer as it comes, or all of them in one call at the end. */
  reading: z.enum(["each", "end"]).default("each"),
  /** Whether the rung's name is shown above each question, and where the footing gave in the notes. */
  climb: z.boolean().default(true),
});
export type QuestioningSettings = z.infer<typeof QuestioningSettings>;

/** One thing to do in the notes at the end. */
export const NoteItem = z.object({
  /** The question it comes from. */
  question: z.string(),
  asked: z.string(),
  rung: Rung,
  mark: Mark,
  /** The author's own words: the answer, or the ruling. */
  said: z.string(),
  sure: Sureness.nullable(),
  source: QuestionSource.nullable(),
  /** The other line, when two pull against each other. */
  other: QuestionSource.nullable(),
  facts: z.array(OriginFact),
  /** How many entries link to the source's entry: they may lean on the line. */
  linked: z.array(z.object({ path: z.string(), title: z.string() })),
  reading: z.string(),
  /** What was done about it from the notes, so the card shows it: kept, drafted, decided. */
  done: z.enum(["kept", "drafted", "cut", "decided"]).nullable(),
});
export type NoteItem = z.infer<typeof NoteItem>;

export const SaidToday = z.object({
  /** A ruling's id, or a question's id for an addition. */
  id: z.string(),
  kind: z.enum(["ruling", "added"]),
  asked: z.string(),
  said: z.string(),
  /** Where it could be written in, or where the note is kept. */
  source: QuestionSource.nullable(),
  written: z.boolean(),
});
export type SaidToday = z.infer<typeof SaidToday>;

export const SessionNotes = z.object({
  answered: z.number(),
  /** The highest rung that held, and the rung where the footing gave; null when it never did. */
  firm: Rung.nullable(),
  gave: Rung.nullable(),
  counts: z.object({
    had: z.number(),
    forgot: z.number(),
    notMine: z.number(),
    rewrite: z.number(),
    decide: z.number(),
    rulings: z.number(),
    open: z.number(),
  }),
  said: z.array(SaidToday),
  /** Two soft spots from the same AI session: the session, and what else it made. */
  door: z
    .object({
      title: z.string(),
      at: z.string().nullable(),
      log: z.string(),
      from: z.array(z.string()),
      others: z.array(z.object({ path: z.string(), title: z.string(), how: z.string() })),
    })
    .nullable(),
  decide: z.array(NoteItem),
  rewrite: z.array(NoteItem),
  review: z.array(NoteItem),
  reread: z.array(NoteItem),
  open: z.array(
    z.object({
      asked: z.string(),
      source: QuestionSource.nullable(),
      /** The entry that keeps it open, when the question rested on no line. */
      home: z.object({ path: z.string(), title: z.string() }).nullable().default(null),
    }),
  ),
});
export type SessionNotes = z.infer<typeof SessionNotes>;

/** A session as the browser sees it. */
export const QuestionSessionView = z.object({
  id: z.string(),
  at: z.string(),
  title: z.string(),
  subject: QuestionSubject,
  /** How many questions it will ask, and how many entries were read for it. */
  count: z.number(),
  entries: z.number(),
  state: z.enum(["new", "asking", "done"]),
  settings: QuestioningSettings,
  /** The questions asked so far, in order; the last one may be waiting for its answer or tap. */
  asked: z.array(AskedQuestion),
  /** Set once it is done. */
  notes: SessionNotes.nullable(),
  /** Whether the person may change the entries (a reader may not). */
  canChange: z.boolean(),
});
export type QuestionSessionView = z.infer<typeof QuestionSessionView>;

export const QuestionSessionSummary = z.object({
  id: z.string(),
  at: z.string(),
  title: z.string(),
  count: z.number(),
  answered: z.number(),
  state: z.enum(["new", "asking", "done"]),
});
export type QuestionSessionSummary = z.infer<typeof QuestionSessionSummary>;

/** `GET /api/lore/questions`: the tab. */
export const QuestionsResponse = z.object({
  sessions: z.array(QuestionSessionSummary),
  /** Whether a model is chosen and this device has a key for it. */
  ready: z.boolean(),
  settings: QuestioningSettings,
  /** How much has been examined: lines asked, in how many of about how many entries. */
  coverage: z.object({ lines: z.number(), entries: z.number(), of: z.number() }),
  /** How many entries the person has pinned as what they are working on. */
  pins: z.number(),
});
export type QuestionsResponse = z.infer<typeof QuestionsResponse>;

/** `GET /api/lore/questions/marks?path=`: the quiet line on the entry page, for the person alone. */
export const EntryMarksResponse = z.object({
  marks: z.array(z.object({ mark: Mark, quote: z.string(), at: z.string() })),
  /** What the entry keeps open on purpose. */
  open: z.array(z.string()),
  /** When it was last asked about; null when never. */
  asked: z.string().nullable(),
});
export type EntryMarksResponse = z.infer<typeof EntryMarksResponse>;
