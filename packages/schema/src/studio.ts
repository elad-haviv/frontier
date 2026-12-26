/**
 * Stage 81: Studio. Works made from the lore (stories, books, scripts) are kept beside the library,
 * never in it: not in the vault, its history, the Graph, backlinks, search, Ask the lore or what
 * readers see. See docs/designs/stage-81-studio.md.
 */
import { z } from "zod";

export const WorkId = z.string().regex(/^[a-z0-9]{12}$/);
export const PartId = z.string().regex(/^[a-z0-9]{12}$/);

/** What a work is toward canon: it happened, it is a document inside the world, or neither. */
export const WORK_STANDINGS = ["canon", "in-world", "outside"] as const;
export type WorkStanding = (typeof WORK_STANDINGS)[number];
export const STANDING_NAMES: Record<WorkStanding, string> = {
  canon: "Canon",
  "in-world": "In-world document",
  outside: "Outside canon",
};
export const STANDING_MEANS: Record<WorkStanding, string> = {
  canon: "It happened. A clash with the lore is a mistake in one of them.",
  "in-world": "It exists in the world and has an author there. Its claims are that author's.",
  outside: "A what-if, a promo or an experiment. Nothing from it can be proposed to the lore.",
};

export const WORK_KINDS = ["story", "book", "script", "other"] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

export const PART_STATUSES = ["sketch", "draft", "final"] as const;
export type PartStatus = (typeof PART_STATUSES)[number];

export const WORK_TITLE_MAX = 200;
export const PART_TEXT_MAX = 400_000;
export const WORK_PARTS_MAX = 500;
export const LEDGER_ROWS_MAX = 2000;
export const AVOID_MAX = 100;

/** An entry a part names, and the version of it the part was written against. */
export const WorkPin = z.object({
  path: z.string(),
  /** The entry's last version when it was first found in the part, or when "Still fine" was said. */
  commit: z.string(),
  at: z.string(),
});
export type WorkPin = z.infer<typeof WorkPin>;

/** A chapter or a scene, without its text. */
export const WorkPart = z.object({
  id: PartId,
  title: z.string(),
  status: z.enum(PART_STATUSES),
  words: z.number(),
  editedAt: z.string(),
  pins: z.array(WorkPin).default([]),
});
export type WorkPart = z.infer<typeof WorkPart>;

/** What a ledger row is about. */
export const LEDGER_KINDS = ["lore", "work", "new", "note"] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];
export const LEDGER_KIND_NAMES: Record<LedgerKind, string> = {
  lore: "Contradicts the lore",
  work: "Contradicts this work",
  new: "New here",
  note: "A note",
};

/** What the author ruled. Only he answers a row. */
export const LEDGER_ANSWERS = ["change", "propose", "keep", "author"] as const;
export type LedgerAnswer = (typeof LEDGER_ANSWERS)[number];
export const LEDGER_ANSWER_NAMES: Record<LedgerAnswer, string> = {
  change: "Change the work",
  propose: "Propose to the lore",
  keep: "Keep here only",
  author: "This author's account",
};

export const LedgerRow = z.object({
  id: z.string().regex(/^[a-z0-9]{12}$/),
  /** The part it is pinned to, or null for a row about the whole work. */
  part: PartId.nullable(),
  kind: z.enum(LEDGER_KINDS),
  /** The work's own words, as the part writes them; empty for a row not pinned to a sentence. */
  anchor: z.string(),
  /** About where in the part the words are. */
  at: z.number(),
  comment: z.string(),
  /** The entry's words it rests on, found there word for word. */
  source: z.object({ path: z.string(), title: z.string(), quote: z.string() }).nullable(),
  answer: z.enum(LEDGER_ANSWERS).nullable(),
  /** Where the row came from: a continuity read, the author, or a notes file brought in. */
  from: z.enum(["read", "mine", "notes"]),
  made: z.string(),
});
export type LedgerRow = z.infer<typeof LedgerRow>;

export const Work = z.object({
  id: WorkId,
  title: z.string(),
  kind: z.enum(WORK_KINDS),
  standing: z.enum(WORK_STANDINGS),
  /** For an in-world document: who wrote it there. */
  teller: z.string().default(""),
  parts: z.array(WorkPart),
  ledger: z.array(LedgerRow).default([]),
  /** Things to keep out of this work, in the author's words. */
  avoid: z.array(z.string()).default([]),
  /** The library folder it was brought in from, or null. */
  from: z.string().nullable().default(null),
  at: z.string(),
  editedAt: z.string(),
});
export type Work = z.infer<typeof Work>;

/** A work on the shelf. */
export const WorkSummary = z.object({
  id: WorkId,
  title: z.string(),
  kind: z.enum(WORK_KINDS),
  standing: z.enum(WORK_STANDINGS),
  parts: z.number(),
  words: z.number(),
  open: z.number(),
  from: z.string().nullable(),
  editedAt: z.string(),
  /** The part last worked on, where a card's click goes on (stage 83). */
  last: z.object({ part: PartId, title: z.string() }).nullable(),
  /** How many parts are in each state. */
  statuses: z.object({ sketch: z.number(), draft: z.number(), final: z.number() }),
  /** The work's first words. */
  excerpt: z.string(),
  /** Parts that name an entry published again since they were written. */
  changed: z.number(),
});
export type WorkSummary = z.infer<typeof WorkSummary>;

export const NewWork = z.object({
  title: z.string().trim().min(1).max(WORK_TITLE_MAX),
  kind: z.enum(WORK_KINDS).default("story"),
  standing: z.enum(WORK_STANDINGS).default("outside"),
});
export type NewWork = z.input<typeof NewWork>;

export const WorkChange = z.object({
  title: z.string().trim().min(1).max(WORK_TITLE_MAX).optional(),
  kind: z.enum(WORK_KINDS).optional(),
  standing: z.enum(WORK_STANDINGS).optional(),
  teller: z.string().trim().max(200).optional(),
  avoid: z.array(z.string().trim().min(1).max(300)).max(AVOID_MAX).optional(),
});
export type WorkChange = z.infer<typeof WorkChange>;

export const NewPart = z.object({
  title: z.string().trim().max(WORK_TITLE_MAX).default(""),
  /** The part it goes after, or null to go last. */
  after: PartId.nullable().default(null),
});
export type NewPart = z.input<typeof NewPart>;

export const PartChange = z.object({
  title: z.string().trim().max(WORK_TITLE_MAX).optional(),
  status: z.enum(PART_STATUSES).optional(),
  text: z.string().max(PART_TEXT_MAX).optional(),
  /** Moves it before this part, or to the end for null. */
  before: PartId.nullable().optional(),
});
export type PartChange = z.infer<typeof PartChange>;

export const NewLedgerRow = z.object({
  part: PartId.nullable().default(null),
  kind: z.enum(LEDGER_KINDS).default("note"),
  anchor: z.string().max(2000).default(""),
  at: z.number().default(0),
  comment: z.string().trim().max(2000).default(""),
});
export type NewLedgerRow = z.input<typeof NewLedgerRow>;

export const LedgerChange = z.object({
  answer: z.enum(LEDGER_ANSWERS).nullable().optional(),
  comment: z.string().trim().max(2000).optional(),
});
export type LedgerChange = z.infer<typeof LedgerChange>;

/** A library folder that looks like a work, offered on the empty shelf. */
/** What a file found in a folder looks like: a piece of the work, something beside it, or notes. */
export const OFFER_ROLES = ["chapter", "other", "notes"] as const;
export type OfferRole = (typeof OFFER_ROLES)[number];

export const WorkOffer = z.object({
  folder: z.string(),
  title: z.string(),
  /** The files that look like the work itself, and their words. */
  parts: z.number(),
  words: z.number(),
  /** Every file, in reading order (stage 83), for the review before bringing in. */
  files: z.array(
    z.object({
      path: z.string(),
      title: z.string(),
      words: z.number(),
      role: z.enum(OFFER_ROLES),
    }),
  ),
  /** The flags found in the notes files, which can become ledger rows. */
  flags: z.number(),
  /** The guess: a work for each file (loose pieces), or one work of them all. */
  each: z.boolean(),
  kind: z.enum(WORK_KINDS),
});
export type WorkOffer = z.infer<typeof WorkOffer>;

/** An entry a part names, as the margin shows it. */
export const MarginEntry = z.object({
  path: z.string(),
  title: z.string(),
  type: z.string().nullable(),
  /** The name as the part writes it. */
  name: z.string(),
  /** The entry's opening, as it is now. */
  quote: z.string(),
  /** When the pinned version was saved. */
  at: z.string(),
  /** Whether the entry has a newer version than the one pinned. */
  changed: z.boolean(),
  changedAt: z.string().nullable(),
});
export type MarginEntry = z.infer<typeof MarginEntry>;

/** A work an entry appears in. */
export const AppearsIn = z.object({
  work: WorkId,
  title: z.string(),
  kind: z.enum(WORK_KINDS),
  standing: z.enum(WORK_STANDINGS),
  parts: z.array(z.object({ id: PartId, title: z.string() })),
});
export type AppearsIn = z.infer<typeof AppearsIn>;

export interface WorkResponse {
  work: Work;
}
export interface PartResponse {
  work: Work;
  part: WorkPart;
  text: string;
}
