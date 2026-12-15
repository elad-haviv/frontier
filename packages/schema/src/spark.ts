/**
 * Stage 75: the spark at the top of Home, one prompt drawn from the person's own world each time
 * Frontier opens. See docs/designs/stage-75-spark-on-home.md.
 */
import { z } from "zod";

const Ref = z.object({ path: z.string(), title: z.string() });
export type SparkRef = z.infer<typeof Ref>;

const Common = {
  /** Stays the same for the same prompt, so "Not this one again" can leave it out for good. */
  id: z.string().min(1).max(600),
  /** The prompt as it is shown. */
  question: z.string(),
};

export const Spark = z.discriminatedUnion("kind", [
  /** Two entries with no link and no tie, and a question that links them. */
  z.object({
    ...Common,
    kind: z.literal("whatIf"),
    a: Ref.extend({ type: z.string().nullable() }),
    b: Ref.extend({ type: z.string().nullable() }),
    /** The thinner of the two: where "Start writing" goes. */
    write: z.string(),
    /** The question was written by AI. */
    ai: z.boolean(),
  }),
  /** A part of a flat map with nothing in it, between named places. */
  z.object({
    ...Common,
    kind: z.literal("corner"),
    map: z.string(),
    mapTitle: z.string(),
    /** The empty part, in map units: left, top, right, bottom. */
    box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    /** The map's size, for drawing the box when there is no picture. */
    size: z.tuple([z.number(), z.number()]),
    /** The map's picture under the box, with where it lies, to crop for the card. */
    picture: z
      .object({
        path: z.string(),
        extent: z.tuple([z.number(), z.number(), z.number(), z.number()]),
      })
      .nullable(),
  }),
  /** A short note in a character's voice; `line` is null until it is asked for. */
  z.object({
    ...Common,
    kind: z.literal("voice"),
    path: z.string(),
    title: z.string(),
    line: z.string().nullable(),
    /** One line about who they are, from their entry. */
    about: z.string(),
    /** Their face: the first picture in their entry, or null for their initial. */
    picture: z.string().nullable().default(null),
  }),
  /** A name linked from entries that has no page. */
  z.object({
    ...Common,
    kind: z.literal("name"),
    name: z.string(),
    folder: z.string().nullable(),
    mentions: z.number().int().min(1),
    examples: z.array(Ref),
  }),
  /** The last event of a chronicle, with nothing after it. */
  z.object({
    ...Common,
    kind: z.literal("next"),
    chronicle: z.string(),
    chronicleTitle: z.string(),
    span: z.string(),
    spanName: z.string(),
    entry: Ref.nullable(),
    picture: z.string().nullable(),
  }),
  /** Something the person wrote on this date, a month, six months or a year ago. */
  z.object({
    ...Common,
    kind: z.literal("day"),
    path: z.string(),
    title: z.string(),
    words: z.number().int().min(0),
    firstLine: z.string(),
    picture: z.string().nullable(),
  }),
  /** "On this day" set to the chronicle: one of its events, with a picture when its entry has one. */
  z.object({
    ...Common,
    kind: z.literal("event"),
    chronicle: z.string(),
    chronicleTitle: z.string(),
    span: z.string(),
    spanName: z.string(),
    entry: Ref.nullable(),
    firstLine: z.string(),
    picture: z.string().nullable(),
  }),
  /** A world with too few entries for the others: a question to start from. */
  z.object({ ...Common, kind: z.literal("first") }),
]);
export type Spark = z.infer<typeof Spark>;
export type SparkKind = Spark["kind"];

/** `POST /api/keep-going/spark`: one spark, not one of `not`, and not of the kind `after` when another kind has one. */
export const SparkRequest = z.object({
  tz: z.number().int().min(-840).max(840).default(0),
  not: z.array(z.string().max(600)).max(400).default([]),
  after: z.string().max(20).optional(),
});
export type SparkRequest = z.infer<typeof SparkRequest>;

/** `POST /api/keep-going/spark/voice`: writes the character's note that a spark waits on. */
export const SparkVoiceRequest = z.object({
  path: z.string().min(1).max(400),
  tz: z.number().int().min(-840).max(840).default(0),
});
export type SparkVoiceRequest = z.infer<typeof SparkVoiceRequest>;

export const SparkResponse = z.object({
  spark: Spark.nullable(),
  /** What "Start writing" on a What if does, from the person's settings. */
  startWriting: z.enum(["box", "newEntry", "note"]).optional(),
});
export type SparkResponse = z.infer<typeof SparkResponse>;
