import type { BoardView, CardView } from "@frontier/schema";

/** The ways to go on with a board in a chat (stage 90), each with what the first message asks. */
export const WAYS = [
  {
    id: "pick-up",
    name: "Pick up where we stopped",
    means: "Goes back to the last open point.",
    asks: "Start from where we stopped.",
  },
  {
    id: "ask-me",
    name: "Ask me questions",
    means: "You talk, it asks and writes your answers down.",
    asks: "Ask me one question at a time and put my answers on the board.",
  },
  {
    id: "what-if",
    name: "What if…",
    means: "Pushes one card to its end.",
    asks: "Take a card and ask what if, three steps further each time.",
  },
  {
    id: "against",
    name: "Argue against it",
    means: "Looks for holes and clashes with the lore.",
    asks: "Argue against what we chose, using the lore.",
  },
] as const;
/** Offered as well when the board has open tasks (stage 91). */
export const TASKS_WAY = {
  id: "tasks",
  name: "Go through the tasks",
  means: "One by one, marking each on the board.",
  asks: "Go through my open tasks one by one, and mark each as we go.",
} as const;
/** "write" puts cards in an entry; "task" is about one task, given in place of the cards. */
export type Way = (typeof WAYS)[number]["id"] | typeof TASKS_WAY.id | "write" | "task";

const opening = (text: string): string => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 60 ? `“${line.slice(0, 57).trimEnd()}…”` : `“${line}”`;
};

/**
 * The first message of a chat about a board. It names the board and the start of the cards chosen,
 * and nothing more: the chat reads the rest through the connector.
 */
export function firstMessage(
  board: Pick<BoardView, "title"> | null,
  way: Way,
  cards: readonly Pick<CardView, "text">[] = [],
): string {
  if (!board && way === "tasks") {
    return `List my open tasks on the Workshop boards in Frontier. ${TASKS_WAY.asks}`;
  }
  if (!board) {
    return "I want to brainstorm about my world in Frontier. Ask me what about, start a board for it in Workshop, and save what comes up as cards while we talk.";
  }
  const words = cards.filter((c) => c.text).map((c) => opening(c.text));
  const open = `Open the board “${board.title}” in Frontier.`;
  if (way === "write") {
    return `${open} Help me put this in the world: ${words.join(", ")}. Say which entry it belongs in and show me the wording first.`;
  }
  if (way === "task") return `${open} Work on this task with me: ${words[0] ?? ""}.`;
  if (way === "tasks") return `${open} ${TASKS_WAY.asks}`;
  const asks = WAYS.find((w) => w.id === way)!.asks;
  const stay =
    words.length === 0
      ? ""
      : ` Stay with ${words.length === 1 ? "this card" : "these cards"}: ${words.slice(0, 12).join(", ")}.`;
  return `${open} ${asks}${stay}`;
}

export const claudeLink = (message: string): string =>
  `https://claude.ai/new?q=${encodeURIComponent(message)}`;
export const chatGptLink = (message: string): string =>
  `https://chatgpt.com/?q=${encodeURIComponent(message)}`;
