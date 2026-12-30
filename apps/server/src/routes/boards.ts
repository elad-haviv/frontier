/**
 * Stage 90: Workshop's boards, filled by chats through the connector and by hand. They are for the
 * project's writers, as Studio is. Nothing here changes an entry: a card is only told which entry it
 * was put in, and where that change has got to is worked out from the person's drafts and history.
 */
import type { FastifyRequest } from "fastify";
import {
  type Board,
  BoardChange,
  type BoardCard,
  BoardId,
  type BoardSummary,
  type BoardView,
  CardChanges,
  type CardStanding,
  EndSession,
  GroupChange,
  NewBoard,
  NewCards,
  NewGroup,
  NewTasks,
  roleAtLeast,
  SessionChange,
  TaskChanges,
  taskIsOpen,
  VaultPath,
} from "@frontier/schema";
import { stem } from "@frontier/vault";
import { z } from "zod";
import type { Services } from "../app.js";
import { LoginLimiter } from "../auth/limit.js";
import { ApiError } from "../errors.js";
import { displayName } from "../members/names.js";
import type { RouteApp } from "../projects/facade.js";
import { currentVia } from "../projects/view.js";
import type { Hand } from "../workshop/store.js";

const Id = z.string().regex(/^[a-z0-9]{12}$/);
const BoardParam = z.object({ id: BoardId });
const CardParam = BoardParam.extend({ card: Id });
const GroupParam = BoardParam.extend({ group: Id });
const TaskParam = BoardParam.extend({ task: Id });
const SessionParam = BoardParam.extend({ session: Id });
const PutInEntry = z.object({ path: VaultPath });

/** Changes to boards per minute by one person; dragging saves once, when let go. */
const WRITES_PER_MINUTE = 240;
const BOARDS_MAX = 500;
const BY_HAND = "Only the person can do that, on the board in Frontier.";

export function boardRoutes(app: RouteApp, s: Services): void {
  const limit = new LoginLimiter(
    WRITES_PER_MINUTE,
    60_000,
    undefined,
    undefined,
    "Too many changes in Workshop just now. Wait a minute and try again.",
  );

  /** The writer asking, and the app when a chat asks for them; a reader is refused. */
  const reading = (request: FastifyRequest): Hand => {
    if (!request.person || !request.project) throw new ApiError("unauthenticated", "Log in first.");
    if (!roleAtLeast(request.project.role, "writer")) {
      throw new ApiError("role_too_low", "Workshop is for the project's writers.");
    }
    return { person: request.person.id, app: currentVia() };
  };
  const writing = (request: FastifyRequest): Hand => {
    const hand = reading(request);
    limit.attempt(hand.person);
    return hand;
  };
  /** What an app never does for the person: delete, or move what they arranged. */
  const byHand = (request: FastifyRequest): Hand => {
    const hand = writing(request);
    if (hand.app !== null) throw new ApiError("role_too_low", BY_HAND);
    return hand;
  };

  const lastCommit = async (path: string): Promise<string> => {
    if (!s.index.note(path)) return "";
    const last = await (
      s.index.commit ? s.git.lastChangeAt(path, s.index.commit) : s.git.lastChange(path)
    ).catch(() => null);
    return last?.commit ?? "";
  };

  /**
   * Where a card stands. One put in an entry waits while the person who put it there has an
   * unpublished change to that entry, is in the world once the entry has a newer version, and is
   * only chosen again when the change was thrown away.
   */
  const standingOf = async (c: BoardCard): Promise<CardStanding> => {
    if (c.state !== "chosen" || !c.entry) return c.state;
    if (c.entry.landed) return "world";
    const { path, person, base } = c.entry;
    if (s.drafts.as(person, () => s.drafts.byPath(path))) return "waiting";
    return (await lastCommit(path)) !== base ? "world" : "chosen";
  };

  const standings = async (b: Board): Promise<Map<string, CardStanding>> => {
    const out = new Map<string, CardStanding>();
    for (const c of b.cards) out.set(c.id, await standingOf(c));
    // Remembered, so a later change to the same entry does not make the card wait again.
    const landed = b.cards.filter((c) => out.get(c.id) === "world" && !c.entry!.landed);
    if (landed.length > 0)
      await s.boards.landed(
        b.id,
        landed.map((c) => c.id),
      );
    return out;
  };

  const titleOf = (path: string) => s.index.note(path)?.title ?? stem(path);

  const view = async (b: Board, hand: Hand): Promise<BoardView> => {
    const at = await standings(b);
    return {
      ...b,
      entries: b.entries.map((path) => ({
        path,
        title: titleOf(path),
        gone: !s.index.note(path) && !s.drafts.byPath(path),
      })),
      cards: b.cards.map((c) => {
        const standing = at.get(c.id)!;
        const shown = c.entry && (standing === "waiting" || standing === "world");
        return {
          ...c,
          standing,
          entry: shown ? { path: c.entry!.path, title: titleOf(c.entry!.path) } : null,
          who: c.person === hand.person ? null : displayName(s.server.people.getSync(c.person)),
        };
      }),
    };
  };

  const summary = async (b: Board): Promise<BoardSummary> => {
    const at = [...(await standings(b)).values()];
    const count = (st: CardStanding) => at.filter((x) => x === st).length;
    const inGroup = new Map<string, number>();
    const mini = b.cards
      .filter((c) => c.state !== "aside")
      .map((c) => {
        const g = b.groups.find((o) => o.id === c.group);
        if (!g) return { x: c.x, y: c.y, kind: c.kind };
        const n = inGroup.get(g.id) ?? 0;
        inGroup.set(g.id, n + 1);
        return { x: g.x, y: g.y + 45 + n * 110, kind: c.kind };
      });
    return {
      id: b.id,
      title: b.title,
      question: b.question,
      groups: b.groups.length,
      cards: b.cards.length,
      chosen: count("chosen"),
      waiting: count("waiting"),
      world: count("world"),
      sessions: b.sessions.length,
      stopped: b.sessions.find((x) => x.stopped)?.stopped ?? "",
      openTasks: b.tasks
        .filter(taskIsOpen)
        .sort((x, y) => Number(y.state === "now") - Number(x.state === "now")),
      lastAt: b.editedAt,
      mini: mini.slice(0, 24),
    };
  };

  app.get("/api/boards", async (request) => {
    reading(request);
    const boards: BoardSummary[] = [];
    for (const b of await s.boards.all()) boards.push(await summary(b));
    return { boards };
  });

  app.post("/api/boards", async (request) => {
    const hand = writing(request);
    const body = NewBoard.parse(request.body);
    if ((await s.boards.all()).length >= BOARDS_MAX) {
      throw new ApiError("invalid", `A project has at most ${BOARDS_MAX} boards.`);
    }
    return { board: await view(await s.boards.create(body), hand) };
  });

  app.get("/api/boards/:id", async (request) => {
    const hand = reading(request);
    const { id } = BoardParam.parse(request.params);
    return { board: await view(await s.boards.get(id), hand) };
  });

  app.patch("/api/boards/:id", async (request) => {
    const hand = writing(request);
    const { id } = BoardParam.parse(request.params);
    return { board: await view(await s.boards.update(id, BoardChange.parse(request.body)), hand) };
  });

  app.delete("/api/boards/:id", async (request) => {
    byHand(request);
    await s.boards.remove(BoardParam.parse(request.params).id);
    return { ok: true };
  });

  app.post("/api/boards/:id/cards", async (request) => {
    const hand = writing(request);
    const { id } = BoardParam.parse(request.params);
    const { cards } = NewCards.parse(request.body);
    const { board, added } = await s.boards.addCards(id, cards, hand);
    return { board: await view(board, hand), added };
  });

  app.patch("/api/boards/:id/cards", async (request) => {
    const hand = writing(request);
    const { id } = BoardParam.parse(request.params);
    const { changes } = CardChanges.parse(request.body);
    if (
      hand.app !== null &&
      changes.some((c) => c.x !== undefined || c.y !== undefined || c.before !== undefined)
    ) {
      throw new ApiError("role_too_low", BY_HAND);
    }
    const now = await s.boards.get(id);
    for (const ch of changes) {
      const card = now.cards.find((c) => c.id === ch.id);
      if (!card || ch.state === undefined || ch.state === "chosen") continue;
      const at = await standingOf(card);
      if (at === "waiting" || at === "world") {
        throw new ApiError(
          "invalid",
          at === "world"
            ? "That card is in the world already. Change the entry instead."
            : "That card waits in an unpublished change. Discard the change first.",
        );
      }
    }
    return { board: await view(await s.boards.changeCards(id, changes, hand), hand) };
  });

  app.delete("/api/boards/:id/cards/:card", async (request) => {
    const hand = byHand(request);
    const { id, card } = CardParam.parse(request.params);
    return { board: await view(await s.boards.removeCard(id, card), hand) };
  });

  app.post("/api/boards/:id/cards/:card/entry", async (request) => {
    const hand = writing(request);
    const { id, card } = CardParam.parse(request.params);
    const { path } = PutInEntry.parse(request.body);
    if (!s.drafts.byPath(path)) {
      throw new ApiError("invalid", "There is no unpublished change to that entry.");
    }
    const entry = { path, base: await lastCommit(path), person: hand.person };
    return { board: await view(await s.boards.putInEntry(id, card, entry), hand) };
  });

  // Tasks (stage 91): what is left to go over, kept for every chat about the board.
  app.post("/api/boards/:id/tasks", async (request) => {
    const hand = writing(request);
    const { id } = BoardParam.parse(request.params);
    const { tasks } = NewTasks.parse(request.body);
    const { board, added } = await s.boards.addTasks(id, tasks, hand);
    return { board: await view(board, hand), added };
  });

  app.patch("/api/boards/:id/tasks", async (request) => {
    const hand = writing(request);
    const { id } = BoardParam.parse(request.params);
    const { changes } = TaskChanges.parse(request.body);
    if (hand.app !== null && changes.some((c) => c.before !== undefined)) {
      throw new ApiError("role_too_low", BY_HAND);
    }
    return { board: await view(await s.boards.changeTasks(id, changes, hand), hand) };
  });

  app.delete("/api/boards/:id/tasks/:task", async (request) => {
    const hand = byHand(request);
    const { id, task } = TaskParam.parse(request.params);
    return { board: await view(await s.boards.removeTask(id, task), hand) };
  });

  app.post("/api/boards/:id/groups", async (request) => {
    const hand = writing(request);
    const { id } = BoardParam.parse(request.params);
    const { name } = NewGroup.parse(request.body);
    return { board: await view(await s.boards.addGroup(id, name), hand) };
  });

  app.patch("/api/boards/:id/groups/:group", async (request) => {
    const hand = byHand(request);
    const { id, group } = GroupParam.parse(request.params);
    const change = GroupChange.parse(request.body);
    return { board: await view(await s.boards.changeGroup(id, group, change), hand) };
  });

  app.delete("/api/boards/:id/groups/:group", async (request) => {
    const hand = byHand(request);
    const { id, group } = GroupParam.parse(request.params);
    return { board: await view(await s.boards.removeGroup(id, group), hand) };
  });

  app.post("/api/boards/:id/sessions", async (request) => {
    const hand = writing(request);
    const { id } = BoardParam.parse(request.params);
    const said = EndSession.parse(request.body);
    return { board: await view(await s.boards.endSession(id, said, hand), hand) };
  });

  app.patch("/api/boards/:id/sessions/:session", async (request) => {
    const hand = writing(request);
    const { id, session } = SessionParam.parse(request.params);
    const change = SessionChange.parse(request.body);
    return { board: await view(await s.boards.changeSession(id, session, change), hand) };
  });
}
