/**
 * Workshop through the connector (stage 90): brainstorm boards a chat opens, fills while it goes on
 * and closes with a summary. Boards are saved at once and are not lore. What an app may not do
 * (delete a card or a board, move what the person arranged) the routes refuse.
 */
import {
  type BoardSummary,
  type BoardView,
  CARD_KINDS,
  CARD_STANDING_NAMES,
  CARD_STATES,
  CARD_TEXT_MAX,
  type CardChange,
  type CardView,
} from "@frontier/schema";
import { z } from "zod/v4";
import { boardArg, cardArg, findBoard } from "./boardArgs.js";
import type { Tool } from "./tools.js";
import { asEntryPath, writable } from "./writeTools.js";

const projectArg = z
  .string()
  .optional()
  .describe("The project (world): its name or address. Leave out when there is only one.");
const cardOut = (c: CardView) => ({
  id: c.id,
  kind: c.kind,
  text: c.text,
  said_by: c.by === "person" ? (c.who ?? "the person") : `${c.app ?? "an app"} suggested it`,
  state: CARD_STANDING_NAMES[c.standing],
  entry: c.entry?.path,
  picture: c.picture ?? undefined,
  why_set_aside: c.reason || undefined,
  date: c.at.slice(0, 10),
});

const boardOut = (b: BoardView) => {
  const live = b.cards.filter((c) => c.standing !== "aside");
  return {
    id: b.id,
    title: b.title,
    question: b.question || undefined,
    entries: b.entries.map((e) => e.path),
    groups: b.groups.map((g) => ({
      name: g.name,
      cards: live.filter((c) => c.group === g.id).map(cardOut),
    })),
    loose: live.filter((c) => c.group === null).map(cardOut),
    set_aside: b.cards.filter((c) => c.standing === "aside").map(cardOut),
    sessions: b.sessions.slice(0, 5).map((x) => ({
      date: x.at.slice(0, 10),
      app: x.app,
      summary: x.summary || undefined,
      stopped_at: x.stopped || undefined,
    })),
    earlier_sessions: Math.max(0, b.sessions.length - 5) || undefined,
    how_to_work:
      "Start from where the last session stopped, unless asked otherwise. Read the entries on the table. Save cards while you talk, a few at a time, not at the end. Do not bring back what is set aside. Mark a card chosen, or change an entry, only when the person says so. End with end_session.",
  };
};

const GroupArg = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .describe("The group's name. A name the board does not have makes a new group.");

export const BOARD_TOOLS: Tool[] = [
  {
    name: "list_boards",
    title: "Workshop boards",
    description:
      "The brainstorm boards in Workshop, the one changed last first: what each is about, where it stopped, and how many cards are chosen but not in the world yet.",
    input: z.object({ project: projectArg }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const { boards } = (await ctx.call(p, "GET", "/boards")) as { boards: BoardSummary[] };
      return {
        boards: boards.map((b) => ({
          id: b.id,
          title: b.title,
          question: b.question || undefined,
          cards: b.cards,
          chosen_not_in_the_world: b.chosen,
          waiting_to_publish: b.waiting,
          sessions: b.sessions,
          stopped_at: b.stopped || undefined,
          last_changed: b.lastAt.slice(0, 10),
        })),
      };
    },
  },
  {
    name: "open_board",
    title: "Open a board",
    description:
      "A whole Workshop board: its question, the entries on the table, every card with who said it and its state, what was set aside and why, and where the last chats stopped. Call it when the person wants to brainstorm on a board or go on with one.",
    input: z.object({ project: projectArg, board: boardArg }),
    readOnly: true,
    run: async (args, ctx) =>
      boardOut(await findBoard(ctx, writable(ctx, args.project), args.board)),
  },
  {
    name: "create_board",
    title: "Start a board",
    description:
      "Starts a Workshop board for a brainstorm: a short title, the question it tries to answer, the entries it is about, and perhaps a few groups. See list_boards first: going on with a board on the same subject is better than a second one.",
    input: z.object({
      project: projectArg,
      title: z.string().trim().min(1).max(160),
      question: z
        .string()
        .trim()
        .max(1000)
        .optional()
        .describe("What the person wants to work out."),
      entries: z
        .array(z.string().min(1).max(400))
        .max(40)
        .optional()
        .describe('Paths of the entries on the table, such as "Places/Merrow.md".'),
      groups: z.array(GroupArg).max(12).optional(),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const { board } = (await ctx.call(p, "POST", "/boards", {
        body: {
          title: args.title,
          question: args.question ?? "",
          entries: ((args.entries as string[] | undefined) ?? []).map(asEntryPath),
          groups: args.groups ?? [],
        },
      })) as { board: BoardView };
      return `Started the board "${board.title}" (${board.id}) in "${p.name}". It is in Workshop in Frontier. Add cards with add_cards as the talk goes on.`;
    },
  },
  {
    name: "add_cards",
    title: "Add cards to a board",
    description:
      'Puts what came up in the talk on a Workshop board, as cards of one thought each. Call it during the talk, every few messages, so nothing is lost if the chat ends. The person\'s idea is said_by "person" and keeps their own words and language; yours is said_by "you". Cards are saved at once and are not lore.',
    input: z.object({
      project: projectArg,
      board: boardArg,
      cards: z
        .array(
          z.object({
            text: z.string().trim().min(1).max(CARD_TEXT_MAX).describe("One thought, short."),
            kind: z
              .enum(CARD_KINDS)
              .default("idea")
              .describe("decision: something the person settled. picture: needs `picture`."),
            said_by: z.enum(["person", "you"]),
            group: GroupArg.optional(),
            picture: z
              .string()
              .max(400)
              .optional()
              .describe("The path of a picture in the library (see list_images, add_image)."),
            state: z
              .enum(CARD_STATES)
              .default("board")
              .describe("chosen only when the person said they want it; aside when they said no."),
            reason: z.string().max(500).optional().describe("Why it was set aside."),
          }),
        )
        .min(1)
        .max(60),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const b = await findBoard(ctx, p, args.board);
      const cards = args.cards as {
        text: string;
        kind: string;
        said_by: "person" | "you";
        group?: string;
        picture?: string;
        state: string;
        reason?: string;
      }[];
      const { added } = (await ctx.call(p, "POST", `/boards/${b.id}/cards`, {
        body: {
          cards: cards.map((c) => ({
            text: c.text,
            kind: c.kind,
            by: c.said_by === "person" ? "person" : "app",
            group: c.group ?? null,
            picture: c.picture ?? null,
            state: c.state,
            reason: c.reason ?? "",
          })),
        },
      })) as { added: string[] };
      return {
        saved: `${added.length} ${added.length === 1 ? "card" : "cards"} on "${b.title}".`,
        cards: added.map((id, i) => ({ id, text: cards[i]!.text.slice(0, 60) })),
      };
    },
  },
  {
    name: "edit_cards",
    title: "Change cards",
    description:
      "Changes cards on a Workshop board: choose one or set it aside (with the person's reason) when they say so, bring it back (state board), correct its words, or put it in another group when asked. Never rewrite the person's own words unless they ask. Cards are deleted only by the person, in Frontier.",
    input: z.object({
      project: projectArg,
      board: boardArg,
      changes: z
        .array(
          z.object({
            card: cardArg,
            text: z.string().trim().min(1).max(CARD_TEXT_MAX).optional(),
            kind: z.enum(CARD_KINDS).optional(),
            state: z.enum(CARD_STATES).optional(),
            reason: z.string().max(500).optional().describe("Why it was set aside."),
            group: GroupArg.optional(),
          }),
        )
        .min(1)
        .max(60),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const b = await findBoard(ctx, p, args.board);
      const changes = (args.changes as (Omit<CardChange, "id"> & { card: string })[]).map(
        ({ card, ...change }) => ({ id: card, ...change }),
      );
      await ctx.call(p, "PATCH", `/boards/${b.id}/cards`, { body: { changes } });
      return `Changed ${changes.length} ${changes.length === 1 ? "card" : "cards"} on "${b.title}".`;
    },
  },
  {
    name: "edit_board",
    title: "Change a board",
    description:
      "Changes a Workshop board's title or question, or puts more entries on the table. Only what you give changes.",
    input: z.object({
      project: projectArg,
      board: boardArg,
      title: z.string().trim().min(1).max(160).optional(),
      question: z.string().trim().max(1000).optional(),
      add_entries: z.array(z.string().min(1).max(400)).max(40).optional(),
      remove_entries: z.array(z.string().min(1).max(400)).max(40).optional(),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const b = await findBoard(ctx, p, args.board);
      const add = ((args.add_entries as string[] | undefined) ?? []).map(asEntryPath);
      const gone = new Set(((args.remove_entries as string[] | undefined) ?? []).map(asEntryPath));
      await ctx.call(p, "PATCH", `/boards/${b.id}`, {
        body: {
          title: args.title,
          question: args.question,
          ...(add.length + gone.size > 0
            ? { entries: [...b.entries.map((e) => e.path), ...add].filter((e) => !gone.has(e)) }
            : {}),
        },
      });
      return `Changed the board "${(args.title as string | undefined) ?? b.title}".`;
    },
  },
  {
    name: "end_session",
    title: "Close the session on a board",
    description:
      "Writes what this chat came to on the board's log: a summary of two or three sentences and the open point to start from next time. Call it when the person is done, or when the talk moves elsewhere. Calling it again in the same chat replaces the summary.",
    input: z.object({
      project: projectArg,
      board: boardArg,
      summary: z.string().trim().min(1).max(4000),
      stopped_at: z.string().trim().max(1000).optional().describe("The next open point."),
      date: z.iso
        .date()
        .optional()
        .describe(
          "Only when recording an old chat, such as one from a log: its day (YYYY-MM-DD). Add that chat's cards first, then call this, one old chat at a time.",
        ),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const b = await findBoard(ctx, p, args.board);
      const r = (await ctx.call(p, "POST", `/boards/${b.id}/sessions`, {
        body: {
          summary: args.summary,
          stopped: args.stopped_at ?? "",
          ...(args.date ? { date: args.date } : {}),
        },
      })) as { board: BoardView };
      const waiting = r.board.cards.filter((c) => c.standing === "waiting").length;
      const chosen = r.board.cards.filter((c) => c.standing === "chosen").length;
      return {
        saved: `The session is on "${b.title}".`,
        chosen_not_in_the_world: chosen,
        waiting_to_publish: waiting,
      };
    },
  },
];
