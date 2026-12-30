/**
 * Stage 90: Workshop's boards, each a file in `/data/state/boards/<id>.json`, backed up with the
 * rest of the state. They are not lore: not in the library, its history, the index, search, the
 * Graph, Ask the lore or any export, and a reader never sees them.
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  Board,
  BOARD_CARDS_MAX,
  BOARD_GROUPS_MAX,
  BOARD_SESSIONS_MAX,
  BOARD_SPAN,
  BOARD_TASKS_MAX,
  type BoardCard,
  type BoardChange,
  type BoardGroup,
  type BoardSession,
  type BoardTask,
  CARD_WIDTH,
  type CardChange,
  GROUP_WIDTH,
  type GroupChange,
  type NewBoard,
  NewCard,
  NewTask,
  type SessionChange,
  type TaskChange,
  type TaskState,
} from "@frontier/schema";
import { ApiError } from "../errors.js";
import { movedPath } from "../publish/publish.js";
import type { StateFiles } from "../state/files.js";
import { newId } from "../studio/store.js";

const ID = /^[a-z0-9]{12}$/;
const NOT_THERE = "That board is not there any more.";
const CARD_NOT_THERE = "That card is not on the board any more.";
const TASK_NOT_THERE = "That task is not on the board any more.";
const GROUP_NOT_THERE = "That group is not on the board any more.";
const GAP = 24;
const COLUMNS = 4;
/** A chat quiet for this long is over: the next card from the app starts a new session. */
const SAME_CHAT_MS = 3 * 60 * 60 * 1000;

/** Who makes a change: the person, and the app when it comes through a chat. */
export interface Hand {
  person: string;
  app: string | null;
}

/** About how tall a card draws. The page measures; the server only needs to leave room. */
const cardHeight = (c: Pick<BoardCard, "text" | "picture">): number =>
  56 + 21 * Math.max(1, Math.ceil(c.text.length / 30)) + (c.picture ? 100 : 0);
const groupHeight = (b: Pick<Board, "cards">, id: string): number =>
  60 + b.cards.filter((c) => c.group === id).reduce((sum, c) => sum + cardHeight(c) + 8, 0);

type Box = { x: number; y: number; w: number; h: number };

/** The first free place of that size, looking down column by column of the first row's width. */
function freePlace(b: Pick<Board, "cards" | "groups">, w: number, h: number) {
  const taken: Box[] = [
    ...b.groups.map((g) => ({ x: g.x, y: g.y, w: GROUP_WIDTH, h: groupHeight(b, g.id) })),
    ...b.cards
      .filter((c) => c.group === null)
      .map((c) => ({ x: c.x, y: c.y, w: CARD_WIDTH, h: cardHeight(c) })),
  ];
  let best = { x: GAP, y: BOARD_SPAN };
  for (let i = 0; i < COLUMNS; i++) {
    const x = GAP + i * (GROUP_WIDTH + GAP);
    // Below everything that stands in this column.
    const y = taken
      .filter((t) => t.x < x + w + GAP && x < t.x + t.w + GAP)
      .reduce((low, t) => Math.max(low, t.y + t.h + GAP), GAP);
    if (y < best.y) best = { x, y };
  }
  return { x: best.x, y: Math.min(best.y, BOARD_SPAN - h) };
}

/** Moves what lies under a group that grew further down, so its new cards cover nothing. */
function makeRoom(b: Pick<Board, "cards" | "groups">, group: string): void {
  type Thing = { x: number; y: number };
  const things: { it: Thing; w: number; h: number }[] = [
    ...b.groups.map((g) => ({ it: g, w: GROUP_WIDTH, h: groupHeight(b, g.id) })),
    ...b.cards
      .filter((c) => c.group === null)
      .map((c) => ({ it: c, w: CARD_WIDTH, h: cardHeight(c) })),
  ].sort((p, q) => p.it.y - q.it.y);
  const first = things.findIndex((o) => o.it === b.groups.find((g) => g.id === group));
  const settled = things.slice(first, first + 1);
  for (const o of things.slice(first + 1)) {
    for (const s of settled) {
      const beside = o.it.x >= s.it.x + s.w || s.it.x >= o.it.x + o.w;
      if (!beside && o.it.y < s.it.y + s.h) {
        o.it.y = Math.min(s.it.y + s.h + GAP, BOARD_SPAN);
      }
    }
    settled.push(o);
  }
}

export class BoardStore {
  private readonly dir: string;
  /** Every change goes through here, one after another, so a chat and the page cannot undo each other. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    stateDir: string,
    private readonly files: StateFiles,
    private readonly onChange: () => void = () => undefined,
  ) {
    this.dir = join(stateDir, "boards");
  }

  private file(id: string): string {
    if (!ID.test(id)) throw new ApiError("not_found", NOT_THERE);
    return join(this.dir, `${id}.json`);
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async get(id: string): Promise<Board> {
    const found = await this.files.readJson(this.file(id), Board);
    if (!found) throw new ApiError("not_found", NOT_THERE);
    return found;
  }

  /** Every board, the one changed last first. */
  async all(): Promise<Board[]> {
    let names: string[] = [];
    try {
      names = await readdir(this.dir);
    } catch {
      return [];
    }
    const ids = names.map((n) => n.replace(/\.json$/, "")).filter((id) => ID.test(id));
    const boards = await Promise.all(ids.map((id) => this.files.readJson(this.file(id), Board)));
    return boards
      .filter((b): b is Board => b !== null)
      .sort((a, b) => b.editedAt.localeCompare(a.editedAt));
  }

  private change<T>(
    id: string,
    work: (b: Board) => T,
    now: Date,
  ): Promise<{ board: Board; value: T }> {
    return this.inTurn(async () => {
      const board = await this.get(id);
      const value = work(board);
      board.editedAt = now.toISOString();
      const next = Board.parse(board);
      await this.files.writeJson(this.file(id), next);
      this.onChange();
      return { board: next, value };
    });
  }

  create(input: Required<Pick<NewBoard, "title">> & NewBoard, now = new Date()): Promise<Board> {
    return this.inTurn(async () => {
      const at = now.toISOString();
      const board: Board = {
        id: newId(),
        title: input.title,
        question: input.question ?? "",
        entries: [...new Set(input.entries ?? [])],
        groups: [],
        cards: [],
        tasks: [],
        sessions: [],
        at,
        editedAt: at,
      };
      for (const name of input.groups ?? []) this.groupNamed(board, name);
      const made = Board.parse(board);
      await this.files.writeJson(this.file(made.id), made);
      this.onChange();
      return made;
    });
  }

  async update(id: string, change: BoardChange, now = new Date()): Promise<Board> {
    const { board } = await this.change(
      id,
      (b) => {
        if (change.title !== undefined) b.title = change.title;
        if (change.question !== undefined) b.question = change.question;
        if (change.entries !== undefined) b.entries = [...new Set(change.entries)];
      },
      now,
    );
    return board;
  }

  remove(id: string): Promise<void> {
    return this.inTurn(async () => {
      await this.get(id);
      await this.files.remove(this.file(id));
      this.onChange();
    });
  }

  /** A group by its id or its name; a name no group has makes one. */
  private groupNamed(b: Board, asked: string): BoardGroup {
    const name = asked.trim();
    const had =
      b.groups.find((g) => g.id === name) ??
      b.groups.find((g) => g.name.toLowerCase() === name.toLowerCase());
    if (had) return had;
    if (b.groups.length >= BOARD_GROUPS_MAX) {
      throw new ApiError("invalid", `A board has at most ${BOARD_GROUPS_MAX} groups.`);
    }
    const made = { id: newId(), name, ...freePlace(b, GROUP_WIDTH, 200) };
    b.groups.push(made);
    return made;
  }

  private card(b: Board, id: string): BoardCard {
    const found = b.cards.find((c) => c.id === id);
    if (!found) throw new ApiError("not_found", CARD_NOT_THERE);
    return found;
  }

  /** The chat an app is in now with this person: the one going on, or a new one. */
  private session(b: Board, hand: Hand, now: Date, evenEnded = false): BoardSession | null {
    if (hand.app === null) return null;
    const at = now.toISOString();
    const last = b.sessions.find((s) => s.person === hand.person && s.app === hand.app);
    if (
      last &&
      (evenEnded || !last.ended) &&
      now.getTime() - Date.parse(last.lastAt) < SAME_CHAT_MS
    ) {
      last.lastAt = at;
      return last;
    }
    const made: BoardSession = {
      id: newId(),
      app: hand.app,
      person: hand.person,
      summary: "",
      stopped: "",
      link: "",
      at,
      lastAt: at,
      ended: false,
    };
    b.sessions.unshift(made);
    b.sessions.length = Math.min(b.sessions.length, BOARD_SESSIONS_MAX);
    return made;
  }

  /** Changing things goes on with the chat there is; only new ones and a summary start one. */
  private goOn(b: Board, hand: Hand, now: Date): void {
    const chat = b.sessions.find((o) => o.person === hand.person && o.app === hand.app);
    if (chat && now.getTime() - Date.parse(chat.lastAt) < SAME_CHAT_MS) {
      chat.lastAt = now.toISOString();
    }
  }

  async addCards(id: string, cards: NewCard[], hand: Hand, now = new Date()) {
    const { board, value } = await this.change(
      id,
      (b) => {
        if (b.cards.length + cards.length > BOARD_CARDS_MAX) {
          throw new ApiError("invalid", `A board has at most ${BOARD_CARDS_MAX} cards.`);
        }
        const session = this.session(b, hand, now)?.id ?? null;
        const at = now.toISOString();
        const made = cards.map((given) => {
          const c = NewCard.parse(given);
          const group = c.group ? this.groupNamed(b, c.group).id : null;
          const shape = { text: c.text, picture: c.picture };
          const place =
            group !== null
              ? { x: 0, y: 0 }
              : c.x !== undefined && c.y !== undefined
                ? { x: c.x, y: c.y }
                : freePlace(b, CARD_WIDTH, cardHeight(shape));
          const made: BoardCard = {
            id: newId(),
            kind: c.kind,
            ...shape,
            by: c.by ?? (hand.app === null ? "person" : "app"),
            app: hand.app,
            person: hand.person,
            session,
            group,
            ...place,
            state: c.state,
            reason: c.state === "aside" ? c.reason : "",
            entry: null,
            at,
            editedAt: at,
          };
          b.cards.push(made);
          return made;
        });
        for (const g of new Set(made.map((c) => c.group))) if (g) makeRoom(b, g);
        return made.map((c) => c.id);
      },
      now,
    );
    return { board, added: value };
  }

  async changeCards(
    id: string,
    changes: CardChange[],
    hand: Hand,
    now = new Date(),
  ): Promise<Board> {
    const { board } = await this.change(
      id,
      (b) => {
        const grown = new Set<string>();
        for (const ch of changes) {
          const c = this.card(b, ch.id);
          if (ch.kind !== undefined) c.kind = ch.kind;
          if (ch.text !== undefined) c.text = ch.text;
          if (ch.picture !== undefined) c.picture = ch.picture;
          if (c.text === "" && c.picture === null) {
            throw new ApiError("invalid", "A card needs words or a picture.");
          }
          if (ch.state !== undefined) c.state = ch.state;
          if (ch.reason !== undefined) c.reason = ch.reason;
          if (c.state !== "aside") c.reason = "";
          const from = c.group;
          if (ch.group !== undefined) {
            c.group = ch.group === null ? null : this.groupNamed(b, ch.group).id;
          }
          if (ch.x !== undefined) c.x = ch.x;
          if (ch.y !== undefined) c.y = ch.y;
          if (c.group === null && from !== null && ch.x === undefined) {
            // Taken out of its group without a place: it must not land on what is there.
            const rest = { groups: b.groups, cards: b.cards.filter((o) => o !== c) };
            Object.assign(c, freePlace(rest, CARD_WIDTH, cardHeight(c)));
          }
          if (c.group !== null && c.group !== from) grown.add(c.group);
          if (ch.before !== undefined || c.group !== from) {
            b.cards = b.cards.filter((o) => o !== c);
            const at = ch.before ? b.cards.findIndex((o) => o.id === ch.before) : -1;
            b.cards.splice(at === -1 ? b.cards.length : at, 0, c);
          }
          c.editedAt = now.toISOString();
        }
        for (const g of grown) makeRoom(b, g);
        this.goOn(b, hand, now);
      },
      now,
    );
    return board;
  }

  async removeCard(id: string, card: string, now = new Date()): Promise<Board> {
    const { board } = await this.change(
      id,
      (b) => {
        const c = this.card(b, card);
        b.cards = b.cards.filter((o) => o !== c);
      },
      now,
    );
    return board;
  }

  /** Sets where a task stands. One is worked on at a time: the one before it was talked about. */
  private stand(b: Board, t: BoardTask, state: TaskState, at: string): void {
    if (state === "now") {
      for (const o of b.tasks) {
        if (o === t || o.state !== "now") continue;
        o.state = "talked";
        o.editedAt = at;
      }
    }
    t.state = state;
  }

  async addTasks(id: string, tasks: NewTask[], hand: Hand, now = new Date()) {
    const { board, value } = await this.change(
      id,
      (b) => {
        if (b.tasks.length + tasks.length > BOARD_TASKS_MAX) {
          throw new ApiError("invalid", `A board has at most ${BOARD_TASKS_MAX} tasks.`);
        }
        this.session(b, hand, now);
        const at = now.toISOString();
        return tasks.map((given) => {
          const { state, ...words } = NewTask.parse(given);
          const t: BoardTask = {
            id: newId(),
            ...words,
            state: "todo",
            app: hand.app,
            person: hand.person,
            at,
            editedAt: at,
          };
          b.tasks.push(t);
          this.stand(b, t, state, at);
          return t.id;
        });
      },
      now,
    );
    return { board, added: value };
  }

  async changeTasks(
    id: string,
    changes: TaskChange[],
    hand: Hand,
    now = new Date(),
  ): Promise<Board> {
    const { board } = await this.change(
      id,
      (b) => {
        const at = now.toISOString();
        for (const ch of changes) {
          const t = b.tasks.find((o) => o.id === ch.id);
          if (!t) throw new ApiError("not_found", TASK_NOT_THERE);
          if (ch.text !== undefined) t.text = ch.text;
          if (ch.note !== undefined) t.note = ch.note;
          if (ch.state !== undefined) this.stand(b, t, ch.state, at);
          if (ch.before !== undefined) {
            b.tasks = b.tasks.filter((o) => o !== t);
            const i = ch.before ? b.tasks.findIndex((o) => o.id === ch.before) : -1;
            b.tasks.splice(i === -1 ? b.tasks.length : i, 0, t);
          }
          t.editedAt = at;
        }
        this.goOn(b, hand, now);
      },
      now,
    );
    return board;
  }

  async removeTask(id: string, task: string, now = new Date()): Promise<Board> {
    const { board } = await this.change(
      id,
      (b) => {
        if (!b.tasks.some((t) => t.id === task)) throw new ApiError("not_found", TASK_NOT_THERE);
        b.tasks = b.tasks.filter((t) => t.id !== task);
      },
      now,
    );
    return board;
  }

  /** Says that a card was put in an entry, which chooses it. */
  async putInEntry(
    id: string,
    card: string,
    entry: { path: string; base: string; person: string },
    now = new Date(),
  ): Promise<Board> {
    const { board } = await this.change(
      id,
      (b) => {
        const c = this.card(b, card);
        c.entry = { ...entry, landed: false };
        c.state = "chosen";
        c.reason = "";
      },
      now,
    );
    return board;
  }

  /** The changes these cards wait in were published. Not a change of the board's own. */
  landed(id: string, cards: readonly string[]): Promise<void> {
    return this.inTurn(async () => {
      const b = await this.get(id);
      for (const c of b.cards) if (c.entry && cards.includes(c.id)) c.entry.landed = true;
      await this.files.writeJson(this.file(id), b);
    });
  }

  async addGroup(id: string, name: string, now = new Date()): Promise<Board> {
    return (await this.change(id, (b) => void this.groupNamed(b, name), now)).board;
  }

  async changeGroup(
    id: string,
    group: string,
    change: GroupChange,
    now = new Date(),
  ): Promise<Board> {
    const { board } = await this.change(
      id,
      (b) => {
        const g = b.groups.find((o) => o.id === group);
        if (!g) throw new ApiError("not_found", GROUP_NOT_THERE);
        if (change.name !== undefined) g.name = change.name;
        if (change.x !== undefined) g.x = change.x;
        if (change.y !== undefined) g.y = change.y;
      },
      now,
    );
    return board;
  }

  /** Takes a group away. Its cards stay on the board, loose where the group was. */
  async removeGroup(id: string, group: string, now = new Date()): Promise<Board> {
    const { board } = await this.change(
      id,
      (b) => {
        const g = b.groups.find((o) => o.id === group);
        if (!g) throw new ApiError("not_found", GROUP_NOT_THERE);
        let y = g.y;
        for (const c of b.cards) {
          if (c.group !== group) continue;
          c.group = null;
          c.x = g.x;
          c.y = Math.min(y, BOARD_SPAN);
          y += cardHeight(c) + 8;
        }
        b.groups = b.groups.filter((o) => o !== g);
      },
      now,
    );
    return board;
  }

  /**
   * What a chat came to and where it stopped. Said again in the same chat, it replaces the first.
   * With a date it records an old chat: the session and its cards are filed under that day.
   */
  async endSession(
    id: string,
    said: { summary: string; stopped: string; date?: string | undefined },
    hand: Hand,
    now = new Date(),
  ): Promise<Board> {
    const { board } = await this.change(
      id,
      (b) => {
        const s = this.session(b, { ...hand, app: hand.app ?? "Frontier" }, now, true)!;
        s.summary = said.summary;
        s.stopped = said.stopped;
        s.ended = true;
        if (said.date) {
          const day = `${said.date}T12:00:00.000Z`;
          s.at = s.lastAt = day;
          for (const c of b.cards) if (c.session === s.id) c.at = day;
          b.sessions.sort((x, y) => y.at.localeCompare(x.at));
        }
      },
      now,
    );
    return board;
  }

  async changeSession(
    id: string,
    session: string,
    change: SessionChange,
    now = new Date(),
  ): Promise<Board> {
    const { board } = await this.change(
      id,
      (b) => {
        const s = b.sessions.find((o) => o.id === session);
        if (!s) throw new ApiError("not_found", "That chat is not on the board any more.");
        if (change.link !== undefined) s.link = change.link;
        if (change.summary !== undefined) s.summary = change.summary;
        if (change.stopped !== undefined) s.stopped = change.stopped;
      },
      now,
    );
    return board;
  }

  /** A saved rename: the entries on the table, pictures and the entries cards went to follow. */
  async renamed(from: string, to: string): Promise<void> {
    const moved = (p: string) => movedPath(p, from, to);
    for (const { id } of await this.all()) {
      await this.inTurn(async () => {
        const b = await this.get(id);
        let touched = false;
        const follow = (p: string) => {
          const next = moved(p);
          if (next !== null) touched = true;
          return next ?? p;
        };
        b.entries = b.entries.map(follow);
        for (const c of b.cards) {
          if (c.picture) c.picture = follow(c.picture);
          if (c.entry) c.entry.path = follow(c.entry.path);
        }
        if (touched) await this.files.writeJson(this.file(id), b);
      });
    }
  }
}
