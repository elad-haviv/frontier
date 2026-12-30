import {
  type BoardView,
  CARD_KIND_NAMES,
  CARD_KINDS,
  CARD_STANDING_NAMES,
  type CardKind,
  type CardStanding,
  type CardView,
} from "@frontier/schema";

/** Which cards of a board are shown (stage 91). No kind chosen shows every kind. */
export interface CardFilter {
  kinds: readonly CardKind[];
  standing: CardStanding | null;
}
export const ALL_CARDS: CardFilter = { kinds: [], standing: null };
export const isFiltered = (f: CardFilter): boolean => f.kinds.length > 0 || f.standing !== null;
export const passes = (c: Pick<CardView, "kind" | "standing">, f: CardFilter): boolean =>
  (f.kinds.length === 0 || f.kinds.includes(c.kind)) &&
  (f.standing === null || c.standing === f.standing);

export const STANDINGS: readonly CardStanding[] = ["board", "chosen", "waiting", "world", "aside"];

export const ORDERS = {
  board: "As on the board",
  kind: "By kind",
  state: "By state",
  new: "Newest",
};
export type Order = keyof typeof ORDERS;

export interface Section {
  key: string;
  /** Empty for a list with no parts. */
  name: string;
  /** The board's group it is, when the list goes as the board does. */
  group: BoardView["groups"][number] | null;
  cards: CardView[];
}

/** The list's parts. Within a part the cards stay in the board's order, unless newest go first. */
export function sections(
  board: Pick<BoardView, "groups">,
  cards: readonly CardView[],
  order: Order,
  /** Leaves out the board's groups with nothing to show. */
  tight = false,
): Section[] {
  const part = (key: string, name: string, belongs: (c: CardView) => boolean): Section => ({
    key,
    name,
    group: null,
    cards: cards.filter(belongs),
  });
  const full = (s: Section) => s.cards.length > 0;
  if (order === "kind") {
    return CARD_KINDS.map((k) => part(k, CARD_KIND_NAMES[k], (c) => c.kind === k)).filter(full);
  }
  if (order === "state") {
    return STANDINGS.map((s) => part(s, CARD_STANDING_NAMES[s], (c) => c.standing === s)).filter(
      full,
    );
  }
  if (order === "new") {
    const newest = [...cards].sort((a, b) => b.at.localeCompare(a.at));
    return newest.length ? [{ key: "new", name: "", group: null, cards: newest }] : [];
  }
  const groups = board.groups.map((g) => ({
    ...part(g.id, g.name, (c) => c.group === g.id),
    group: g,
  }));
  const loose = part("loose", board.groups.length > 0 ? "Loose" : "", (c) => c.group === null);
  return [...(tight ? groups.filter(full) : groups), ...[loose].filter(full)];
}
