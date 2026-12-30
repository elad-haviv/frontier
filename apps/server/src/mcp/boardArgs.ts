/** Finding a Workshop board and its cards by what an app calls them (stage 90). */
import type { BoardSummary, BoardView } from "@frontier/schema";
import { z } from "zod/v4";
import { ToolError, type ToolContext, type ToolProject } from "./tools.js";

export const boardArg = z.string().min(1).max(200).describe("The board: its id or its title.");
export const cardArg = z
  .string()
  .min(1)
  .max(20)
  .describe("A card's id, from open_board or add_cards.");

export const taskArg = z
  .string()
  .min(1)
  .max(20)
  .describe("A task's id, from list_tasks, open_board or add_tasks.");

/** The card an entry change came from, for create_entry and edit_entry. */
export const FromCard = z
  .object({ board: boardArg, card: cardArg })
  .optional()
  .describe(
    "The Workshop card this change came from, when the person asked to put a card in the world: the card then follows the change.",
  );

const norm = (s: string) => s.trim().toLowerCase();

export async function findBoard(
  ctx: ToolContext,
  p: ToolProject,
  asked: unknown,
): Promise<BoardView> {
  const want = String(asked);
  const { boards } = (await ctx.call(p, "GET", "/boards")) as { boards: BoardSummary[] };
  let hit = boards.find((b) => b.id === want);
  if (!hit) {
    const named = boards.filter((b) => norm(b.title) === norm(want));
    if (named.length > 1) {
      throw new ToolError(
        `More than one board is called "${want}". Use an id: ${named.map((b) => b.id).join(", ")}.`,
      );
    }
    hit = named[0];
  }
  if (!hit) {
    throw new ToolError(
      `There is no board "${want}". The boards are: ${boards.map((b) => `"${b.title}"`).join(", ") || "none yet"}.`,
    );
  }
  return ((await ctx.call(p, "GET", `/boards/${hit.id}`)) as { board: BoardView }).board;
}

/** Tells a card which entry it was put in, once the change to the entry is saved as a draft. */
export async function followCard(
  ctx: ToolContext,
  p: ToolProject,
  from: unknown,
  path: string,
): Promise<string> {
  if (!from) return "";
  const { board, card } = from as { board: string; card: string };
  try {
    const b = await findBoard(ctx, p, board);
    await ctx.call(p, "POST", `/boards/${b.id}/cards/${card}/entry`, { body: { path } });
    return " The card on the board now waits with it.";
  } catch (err) {
    if (err instanceof ToolError) return ` The card was not marked: ${err.message}`;
    throw err;
  }
}
