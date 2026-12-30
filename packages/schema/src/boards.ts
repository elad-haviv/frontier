/**
 * Stage 90: Workshop. Brainstorm boards that a chat fills through the connector: cards in groups on
 * a canvas, with a log of the chats. Boards are kept beside the library, never in it: nothing on one
 * is lore until it is put in an entry. See docs/designs/stage-90-workshop-boards.md.
 */
import { z } from "zod";
import { VaultPath } from "./state.js";

const ShortId = z.string().regex(/^[a-z0-9]{12}$/);
export const BoardId = ShortId;

export const CARD_KINDS = ["idea", "question", "decision", "picture"] as const;
export type CardKind = (typeof CARD_KINDS)[number];
export const CARD_KIND_NAMES: Record<CardKind, string> = {
  idea: "Idea",
  question: "Question",
  decision: "Decision",
  picture: "Picture",
};

/** What the person decided about a card. Whether it reached an entry is worked out (`CardView`). */
export const CARD_STATES = ["board", "chosen", "aside"] as const;
export type CardState = (typeof CARD_STATES)[number];
/** The same, with where a card put in an entry has got to. */
export type CardStanding = CardState | "waiting" | "world";
export const CARD_STANDING_NAMES: Record<CardStanding, string> = {
  board: "On the board",
  chosen: "Chosen",
  waiting: "Waiting to publish",
  world: "In the world",
  aside: "Set aside",
};

export const BOARD_TITLE_MAX = 160;
export const BOARD_QUESTION_MAX = 1000;
export const CARD_TEXT_MAX = 4000;
export const BOARD_CARDS_MAX = 600;
export const BOARD_GROUPS_MAX = 40;
export const BOARD_ENTRIES_MAX = 40;
export const BOARD_SESSIONS_MAX = 300;
export const BOARD_SPAN = 20_000;

/** A group's width and a loose card's, on the canvas. */
export const GROUP_WIDTH = 264;
export const CARD_WIDTH = 244;

const Place = z.number().min(0).max(BOARD_SPAN);

export const BoardCard = z.object({
  id: ShortId,
  kind: z.enum(CARD_KINDS),
  text: z.string(),
  /** A picture in the library, for a picture card. */
  picture: z.string().nullable().default(null),
  /** Whose idea it is: the person's own words, or the app's suggestion. */
  by: z.enum(["person", "app"]),
  /** The app the card came through, such as Claude; null for one made in Frontier. */
  app: z.string().nullable(),
  /** Whose hand or chat it came from. */
  person: z.string(),
  /** The chat it came from. */
  session: ShortId.nullable(),
  /** Its group; without one it lies loose at x, y. */
  group: ShortId.nullable(),
  x: z.number().default(0),
  y: z.number().default(0),
  state: z.enum(CARD_STATES),
  /** Why it was set aside. */
  reason: z.string().default(""),
  /** The entry it was put in, the version the entry had then ("" for a new one), and by whom. */
  entry: z
    .object({
      path: z.string(),
      base: z.string(),
      person: z.string(),
      /** True once the change was published. */
      landed: z.boolean(),
    })
    .nullable()
    .default(null),
  at: z.string(),
  editedAt: z.string(),
});
export type BoardCard = z.infer<typeof BoardCard>;

export const BoardGroup = z.object({
  id: ShortId,
  name: z.string(),
  x: z.number(),
  y: z.number(),
});
export type BoardGroup = z.infer<typeof BoardGroup>;

/** One chat about the board: a summary and where it stopped, never the conversation. */
export const BoardSession = z.object({
  id: ShortId,
  app: z.string(),
  person: z.string(),
  summary: z.string().default(""),
  stopped: z.string().default(""),
  /** An address of the chat, when the person gave it. */
  link: z.string().default(""),
  at: z.string(),
  lastAt: z.string(),
  ended: z.boolean().default(false),
});
export type BoardSession = z.infer<typeof BoardSession>;

export const Board = z.object({
  id: BoardId,
  title: z.string(),
  question: z.string(),
  /** The entries the board is about, "on the table". */
  entries: z.array(z.string()),
  groups: z.array(BoardGroup),
  /** In order: a group shows its cards as they come here. */
  cards: z.array(BoardCard),
  /** The latest first. */
  sessions: z.array(BoardSession),
  at: z.string(),
  editedAt: z.string(),
});
export type Board = z.infer<typeof Board>;

/** A card as it is shown: where it stands, and the name of the person it came from. */
export interface CardView extends Omit<BoardCard, "entry"> {
  standing: CardStanding;
  entry: { path: string; title: string } | null;
  /** The person's name; null when it is the one asking. */
  who: string | null;
}
export interface BoardView extends Omit<Board, "cards" | "entries"> {
  cards: CardView[];
  entries: { path: string; title: string; gone: boolean }[];
}

export interface BoardSummary {
  id: string;
  title: string;
  question: string;
  groups: number;
  cards: number;
  /** Chosen and not in an entry yet. */
  chosen: number;
  waiting: number;
  world: number;
  sessions: number;
  stopped: string;
  /** The last chat, or the last change when there was none. */
  lastAt: string;
  /** A few cards where they lie, for the small picture on the shelf. */
  mini: { x: number; y: number; kind: CardKind }[];
}

const Title = z.string().trim().min(1).max(BOARD_TITLE_MAX);
const Question = z.string().trim().max(BOARD_QUESTION_MAX);
const Entries = z.array(VaultPath).max(BOARD_ENTRIES_MAX);
const GroupName = z.string().trim().min(1).max(BOARD_TITLE_MAX);
const Text = z.string().trim().max(CARD_TEXT_MAX);

export const NewBoard = z.object({
  title: Title,
  question: Question.default(""),
  entries: Entries.default([]),
  groups: z.array(GroupName).max(BOARD_GROUPS_MAX).default([]),
});
export type NewBoard = z.input<typeof NewBoard>;

export const BoardChange = z.object({
  title: Title.optional(),
  question: Question.optional(),
  entries: Entries.optional(),
});
export type BoardChange = z.infer<typeof BoardChange>;

export const NewCard = z
  .object({
    kind: z.enum(CARD_KINDS).default("idea"),
    text: Text.default(""),
    picture: VaultPath.nullable().default(null),
    /** Left out: the person's when made in Frontier, the app's when it comes from a chat. */
    by: z.enum(["person", "app"]).optional(),
    /** A group's id or name. A name no group has makes the group. */
    group: z.string().trim().max(BOARD_TITLE_MAX).nullable().default(null),
    x: Place.optional(),
    y: Place.optional(),
    state: z.enum(CARD_STATES).default("board"),
    reason: z.string().trim().max(500).default(""),
  })
  .refine((c) => c.text !== "" || c.picture !== null, "A card needs words or a picture.");
export type NewCard = z.input<typeof NewCard>;
export const NewCards = z.object({ cards: z.array(NewCard).min(1).max(60) });

export const CardChange = z.object({
  id: ShortId,
  kind: z.enum(CARD_KINDS).optional(),
  text: Text.optional(),
  picture: VaultPath.nullable().optional(),
  group: z.string().trim().min(1).max(BOARD_TITLE_MAX).nullable().optional(),
  x: Place.optional(),
  y: Place.optional(),
  /** Goes before this card; last in its group when null. */
  before: ShortId.nullable().optional(),
  state: z.enum(CARD_STATES).optional(),
  reason: z.string().trim().max(500).optional(),
});
export type CardChange = z.infer<typeof CardChange>;
export const CardChanges = z.object({ changes: z.array(CardChange).min(1).max(100) });

export const NewGroup = z.object({ name: GroupName });
export const GroupChange = z.object({
  name: GroupName.optional(),
  x: Place.optional(),
  y: Place.optional(),
});
export type GroupChange = z.infer<typeof GroupChange>;

export const EndSession = z.object({
  summary: z.string().trim().min(1).max(4000),
  stopped: z.string().trim().max(1000).default(""),
  /** The day of an old chat being recorded now. */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((d) => !Number.isNaN(Date.parse(d)), "That is not a day.")
    .optional(),
});
export const SessionChange = z.object({
  /** An https address, or nothing. */
  link: z
    .string()
    .trim()
    .max(1000)
    .refine(
      (l) => l === "" || /^https:\/\/\S+$/.test(l),
      "Paste an address that starts with https.",
    )
    .optional(),
  summary: z.string().trim().max(4000).optional(),
  stopped: z.string().trim().max(1000).optional(),
});
export type SessionChange = z.infer<typeof SessionChange>;
