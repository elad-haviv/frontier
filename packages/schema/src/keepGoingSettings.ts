/**
 * The stage 25 settings: which needs-love rules are on. Kept apart from `keepGoing.ts` because the
 * settings file's schema (`state.ts`) reads them and `keepGoing.ts` reads `state.ts`.
 */
import { z } from "zod";

export const NEEDS_LOVE_RULES = [
  "stub",
  "emptyHeadings",
  "noType",
  "noPicture",
  "openComments",
  "todoMarks",
] as const;
export const NeedsLoveRule = z.enum(NEEDS_LOVE_RULES);
export type NeedsLoveRule = z.infer<typeof NeedsLoveRule>;

/** What each rule is called in Settings. */
export const NEEDS_LOVE_LABELS: Record<NeedsLoveRule, string> = {
  stub: "Stubs that many entries link to",
  emptyHeadings: "Headings with nothing under them",
  noType: "Entries with no type",
  noPicture: "Longer entries with no picture",
  openComments: "Entries with open comments",
  todoMarks: "Entries marked TODO, TBD or ??",
};

/** Which rules are on. Every one is on until the author switches it off. */
export const NeedsLoveRules = z.object({
  stub: z.boolean().default(true),
  emptyHeadings: z.boolean().default(true),
  noType: z.boolean().default(true),
  noPicture: z.boolean().default(true),
  openComments: z.boolean().default(true),
  todoMarks: z.boolean().default(true),
});
export type NeedsLoveRules = z.infer<typeof NeedsLoveRules>;

// ---- Stage 75: the spark on Home ---------------------------------------------------------

/** The kinds of spark a person can switch off, one by one. */
export const SPARK_KINDS = ["whatIf", "corner", "voice", "loose", "onThisDay"] as const;
export const SparkKindSwitch = z.enum(SPARK_KINDS);
export type SparkKindSwitch = z.infer<typeof SparkKindSwitch>;

/** What each kind is called in Settings. */
export const SPARK_KIND_LABELS: Record<SparkKindSwitch, string> = {
  whatIf: "What if: two entries that have no tie, and a question that links them",
  corner: "Unexplored corner: a part of a map with nothing named in it",
  voice: "A word from a character, written by AI in their voice",
  loose: "Loose threads: names with no page, and the last event of a chronicle",
  onThisDay: "On this day",
};

/** Which kinds are on: all of them until the person switches one off. */
export const SparkKinds = z.object({
  whatIf: z.boolean().default(true),
  corner: z.boolean().default(true),
  voice: z.boolean().default(true),
  loose: z.boolean().default(true),
  onThisDay: z.boolean().default(true),
});
export type SparkKinds = z.infer<typeof SparkKinds>;

/**
 * The spark's settings (docs/designs/stage-75-spark-on-home.md). The four choices Elad approved
 * are the defaults; the other way of each is a switch away.
 */
export const SparkSettings = z.object({
  /** Whether Home opens on a spark at all. */
  on: z.boolean().default(true),
  kinds: SparkKinds.default({}),
  /** What "Start writing" on a What if does: the entry with the question above it, a new entry, or a private note. */
  startWriting: z.enum(["box", "newEntry", "note"]).default("box"),
  /** How What if questions are written: from fixed patterns, or by AI. */
  questions: z.enum(["patterns", "ai"]).default("patterns"),
  /** When a character's note is written: once a day as Home opens, or only when asked. */
  voice: z.enum(["daily", "click"]).default("daily"),
  /** What "On this day" shows: your own writing from this date, or an event from a chronicle. */
  onThisDay: z.enum(["mine", "chronicle"]).default("mine"),
});
export type SparkSettings = z.infer<typeof SparkSettings>;

/** The part of `/data/state/settings.json` that belongs to stage 25 (and the spark, stage 75). */
export const KeepGoingSettings = z.object({
  needsLove: NeedsLoveRules.default({}),
  spark: SparkSettings.default({}),
});
export type KeepGoingSettings = z.infer<typeof KeepGoingSettings>;

/** `PUT /api/settings/keep-going`: the rules to change; the others stay as they are. */
export const KeepGoingSettingsRequest = z.object({
  needsLove: NeedsLoveRules.partial().optional(),
  spark: SparkSettings.omit({ kinds: true })
    .partial()
    .extend({ kinds: SparkKinds.partial().optional() })
    .optional(),
});
export type KeepGoingSettingsRequest = z.infer<typeof KeepGoingSettingsRequest>;
