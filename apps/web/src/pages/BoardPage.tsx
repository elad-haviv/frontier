import {
  type BoardSession,
  type BoardView,
  type CardChange,
  type CardView,
  type TaskChange,
  taskIsOpen,
} from "@frontier/schema";
import { Link2, ListTodo, MessagesSquare, Plus, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { api, ApiFailure, boardUrl, entryUrl } from "../api.ts";
import { useDialogs } from "../components/Dialogs.tsx";
import { usePhone } from "../components/Shell.tsx";
import { ActionButton } from "../components/ui/ActionButton.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Loading } from "../components/ui/Loading.tsx";
import { Menu, MenuItem, MenuSeparator } from "../components/ui/Menu.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { useToast } from "../components/ui/Toast.tsx";
import { BoardDialog } from "../components/workshop/BoardDialog.tsx";
import { Canvas, CardButton, type Drop } from "../components/workshop/Canvas.tsx";
import { CardDialog, type CardWords } from "../components/workshop/CardDialog.tsx";
import { CardPanel } from "../components/workshop/CardPanel.tsx";
import { FilterRow } from "../components/workshop/FilterRow.tsx";
import { PutInWorld } from "../components/workshop/PutInWorld.tsx";
import {
  ALL_CARDS,
  type CardFilter,
  isFiltered,
  type Order,
  passes,
  sections,
} from "../components/workshop/sorting.ts";
import { TalkDialog } from "../components/workshop/TalkDialog.tsx";
import { TasksPane } from "../components/workshop/TasksPane.tsx";
import type { Way } from "../components/workshop/talk.ts";
import { useScope, useShortcut } from "../keys.ts";
import { Link, useNavigate } from "../nav.tsx";
import { useConnection } from "../sync/connection.ts";
import "./Workshop.css";

type View = "board" | "list" | "tasks" | "sessions";
/** Whether this device shows the tasks beside a board; until chosen, only when there are some. */
const TASKS_KEY = "frontier:workshop-tasks";
const tasksWanted = (): boolean | null => {
  try {
    const kept = localStorage.getItem(TASKS_KEY);
    return kept === null ? null : kept === "1";
  } catch {
    return null;
  }
};
const EMPTY: CardWords = { kind: "idea", text: "", picture: null };
const said = (err: unknown) =>
  err instanceof ApiFailure ? err.message : "That did not work. Try again.";
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric" });

/**
 * One board, kept up to date: it is read again when the server says a board changed, so cards come
 * in while a chat adds them. An answer older than the last one shown is dropped.
 */
function useBoard(id: string) {
  const [board, setBoard] = useState<BoardView | null>(null);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const asked = useRef(0);
  const shown = useRef(0);
  const changes = useConnection().snapshot?.boards;

  /** Runs a call that answers the board, and shows the answer unless a later one is shown. */
  const take = useCallback(async (call: () => Promise<{ board: BoardView }>) => {
    const turn = ++asked.current;
    const answer = await call();
    if (turn > shown.current) {
      shown.current = turn;
      setBoard(answer.board);
      setFailure(null);
    }
    return answer.board;
  }, []);
  const read = useCallback(() => {
    take(() => api.board(id)).catch((err: unknown) =>
      setFailure(err instanceof ApiFailure ? err : new ApiFailure(0, "unknown", String(err))),
    );
  }, [id, take]);

  useEffect(() => {
    setBoard(null);
    setFailure(null);
    shown.current = asked.current;
  }, [id]);
  useEffect(read, [read, changes]);

  /** Shows a change at once, before the server has answered. */
  const guess = useCallback((change: (b: BoardView) => BoardView) => {
    shown.current = ++asked.current;
    setBoard((b) => (b ? change(b) : b));
  }, []);
  return { board, failure, take, read, guess };
}

/** A board (stage 90): as a canvas or a list, with the log of the chats that filled it. */
export function BoardPage() {
  const { board: id = "" } = useParams();
  // A board of its own for each address, so nothing open on one stays open on the next.
  return <OneBoard key={id} id={id} />;
}

function OneBoard({ id }: { id: string }) {
  const { board, failure, take, read, guess } = useBoard(id);
  const phone = usePhone();
  const dialogs = useDialogs();
  const toast = useToast();
  const navigate = useNavigate();
  // The shelf's list of open tasks links here with the tasks open.
  const toTasks = useSearchParams()[0].get("show") === "tasks";
  const [wanted, setView] = useState<View>(toTasks ? "tasks" : "board");
  const view: View =
    phone && wanted === "board" ? "list" : !phone && wanted === "tasks" ? "board" : wanted;
  const [tasksShown, setTasksShown] = useState<boolean | null>(() => toTasks || tasksWanted());
  const [filter, setFilter] = useState<CardFilter>(ALL_CARDS);
  const [order, setOrder] = useState<Order>("board");
  const [openId, setOpen] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [asides, setAsides] = useState(true);
  const [session, setSession] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"card" | "edit" | "about" | "world" | null>(null);
  const [talk, setTalk] = useState<{ cards: readonly { text: string }[]; way: Way } | null>(null);
  const [left, setLeft] = useState<CardWords>(EMPTY);

  // Cards that came since the board was opened arrive with a small motion.
  const known = useRef<Set<string> | null>(null);
  const fresh = useMemo(() => {
    const ids = board?.cards.map((c) => c.id) ?? [];
    const came = new Set(known.current ? ids.filter((c) => !known.current!.has(c)) : []);
    return came;
  }, [board]);
  useEffect(() => {
    if (!board) return;
    known.current ??= new Set();
    for (const c of board.cards) known.current.add(c.id);
  }, [board]);

  const open = board?.cards.find((c) => c.id === openId) ?? null;
  const picked = board?.cards.filter((c) => selected.has(c.id)) ?? [];
  const close = () => {
    const was = openId;
    setOpen(null);
    if (was) {
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>(`[data-card="${was}"]`)?.focus({ preventScroll: true }),
      );
    }
  };

  /** Runs a change; when it fails the board is read again, so nothing shown is untrue. */
  const run = async (call: () => Promise<{ board: BoardView }>): Promise<boolean> => {
    try {
      await take(call);
      return true;
    } catch (err) {
      toast({ message: said(err) });
      read();
      return false;
    }
  };
  const change = (changes: CardChange[]) => run(() => api.changeCards(id, changes));

  /** Choose, or set aside, the open card or the selected ones; done to all already, it is undone. */
  const mark = async (state: "chosen" | "aside") => {
    const cards = (open ? [open] : picked).filter(
      (c) => c.standing !== "waiting" && c.standing !== "world",
    );
    if (cards.length === 0) return;
    const undo = cards.every((c) => c.state === state);
    const to = undo ? "board" : state;
    const before = cards.map((c) => ({ id: c.id, state: c.state, reason: c.reason }));
    if (!(await change(cards.map((c) => ({ id: c.id, state: to }))))) return;
    toast({
      message: undo
        ? "Back on the board."
        : state === "chosen"
          ? "Chosen."
          : "Set aside. The chat will not suggest it again.",
      action: { label: "Undo", run: () => void change(before) },
    });
  };

  // On a wide canvas what a filter leaves may lie out of sight: then the first of it is shown.
  useEffect(() => {
    if (!isFiltered(filter)) return;
    const canvas = document.querySelector(".ws-canvas");
    const found = [...(canvas?.querySelectorAll(".ws-card") ?? [])];
    if (!canvas || found.length === 0) return;
    const box = canvas.getBoundingClientRect();
    const seen = found.some((c) => {
      const r = c.getBoundingClientRect();
      return (
        r.left >= box.left && r.right <= box.right && r.top >= box.top && r.top < box.bottom - 40
      );
    });
    if (!seen) found[0]!.scrollIntoView({ block: "center", inline: "center" });
  }, [filter]);

  const tasksOn = tasksShown ?? (board?.tasks.length ?? 0) > 0;
  const toggleTasks = () => {
    // An open card stands in the tasks' place.
    const next = open !== null && view !== "sessions" ? true : !tasksOn;
    if (open) setOpen(null);
    setTasksShown(next);
    try {
      localStorage.setItem(TASKS_KEY, next ? "1" : "0");
    } catch {
      /* the choice lasts for this visit only */
    }
  };

  const idle = dialog === null && talk === null;
  useScope("board");
  useShortcut("board.new", () => setDialog("card"), idle);
  useShortcut("board.tasks", toggleTasks, idle && !phone);
  useShortcut(
    "board.choose",
    () => void mark("chosen"),
    idle && (open !== null || picked.length > 0),
  );
  useShortcut(
    "board.aside",
    () => void mark("aside"),
    idle && (open !== null || picked.length > 0),
  );
  useShortcut(
    "board.close",
    () => (open ? close() : setSelected(new Set())),
    idle && (open !== null || selected.size > 0),
  );

  if (!board) {
    return failure ? (
      <article className="entry ws-page">
        <h1 className="ws-title">Workshop</h1>
        <Problem reason={failure.message} {...(failure.status === 404 ? {} : { onRetry: read })} />
        <p>
          <Link to={boardUrl()}>All boards</Link>
        </p>
      </article>
    ) : (
      <Loading kind="list" label="Opening the board" rows={5} />
    );
  }

  const within = board.cards.filter(
    (c) =>
      (asides || c.standing !== "aside" || filter.standing === "aside") &&
      (session === null || c.session === session),
  );
  const cards = within.filter((c) => passes(c, filter));
  // What is hidden is not left selected, where a key would change it unseen.
  const sift = (f: CardFilter) => {
    setFilter(f);
    setSelected(new Set());
  };
  const chat = board.sessions.find((s) => s.id === session);
  const hasAsides = board.cards.some((c) => c.standing === "aside");

  const drop = (cardId: string, to: Drop) => {
    guess((b) => {
      const c = b.cards.find((o) => o.id === cardId);
      if (!c) return b;
      const rest = b.cards.filter((o) => o !== c);
      const next = to.group === null ? { ...c, ...to } : { ...c, group: to.group };
      const at = to.group !== null && to.before ? rest.findIndex((o) => o.id === to.before) : -1;
      rest.splice(at === -1 ? rest.length : at, 0, next);
      return { ...b, cards: rest };
    });
    void change([{ id: cardId, ...to }]);
  };

  const select = (cardId: string) => {
    const next = new Set(selected);
    if (!next.delete(cardId)) next.add(cardId);
    setSelected(next);
  };

  const newGroup = async () => {
    const name = await dialogs.prompt({ title: "New group", label: "Name", action: "Add" });
    if (name) await run(() => api.addGroup(id, name));
  };

  const groupMenu = (g: BoardView["groups"][number]) => (
    <Menu label={`Actions for ${g.name}`}>
      <MenuItem
        onSelect={async () => {
          const name = await dialogs.prompt({
            title: "Rename the group",
            label: "Name",
            initial: g.name,
            action: "Rename",
          });
          if (name && name !== g.name) await run(() => api.changeGroup(id, g.id, { name }));
        }}
      >
        Rename
      </MenuItem>
      <MenuItem danger onSelect={() => void run(() => api.deleteGroup(id, g.id))}>
        Take the group away, keep its cards
      </MenuItem>
    </Menu>
  );

  const button = (c: CardView) => (
    <CardButton
      key={c.id}
      card={c}
      open={openId === c.id}
      selected={selected.has(c.id)}
      fresh={fresh.has(c.id)}
      onOpen={() => setOpen(c.id)}
      onSelect={() => select(c.id)}
    />
  );

  const openTasks = board.tasks.filter(taskIsOpen).length;
  const changeTask = (ch: TaskChange) => void run(() => api.changeTasks(id, [ch]));
  const tasksPane = (
    <TasksPane
      board={board}
      onAdd={(text) => run(() => api.addTasks(id, [{ text }]))}
      onChange={changeTask}
      onDelete={async (t) => {
        const ok = await dialogs.confirm({
          title: "Delete this task?",
          body: `“${t.text}” is gone for good.`,
          action: "Delete",
          danger: true,
        });
        if (ok) await run(() => api.deleteTask(id, t.id));
      }}
      onTalk={(t) => setTalk({ cards: [t], way: "task" })}
      onWalk={() => setTalk({ cards: [], way: "tasks" })}
      {...(phone ? {} : { onClose: toggleTasks })}
    />
  );

  const tabs: [View, string][] = phone
    ? [
        ["list", "Cards"],
        ["tasks", openTasks > 0 ? `Tasks ${openTasks}` : "Tasks"],
        ["sessions", "Sessions"],
      ]
    : [
        ["board", "Board"],
        ["list", "List"],
        ["sessions", "Sessions"],
      ];
  const startTalk = () => setTalk({ cards: picked, way: "pick-up" });

  const tools = view !== "sessions" && view !== "tasks" && (
    <div className="ws-tools">
      <ActionButton className="ws-button" onClick={() => setDialog("card")}>
        <Icon icon={Plus} size="sm" /> Card
      </ActionButton>
    </div>
  );

  return (
    <div className="ws-page ws-one">
      <header className="ws-head">
        <Link to={boardUrl()} className="ws-back">
          Workshop
        </Link>
        <div className="ws-head-line">
          <h1 dir="auto">{board.title}</h1>
          <div className="ws-tabs" role="group" aria-label="View">
            {tabs.map(([v, name]) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
                {name}
              </button>
            ))}
          </div>
          <div className="ws-actions">
            {!phone && (
              <button
                type="button"
                className="ws-button ws-tasks-button"
                aria-pressed={tasksOn}
                onClick={toggleTasks}
              >
                <Icon icon={ListTodo} size="sm" /> Tasks
                {openTasks > 0 && <small>{openTasks}</small>}
              </button>
            )}
            {!phone && tools}
            {selected.size > 0 && (
              <button
                type="button"
                className="ws-button is-quiet"
                onClick={() => setSelected(new Set())}
              >
                Clear
              </button>
            )}
            <button type="button" className="ws-button is-primary ws-go" onClick={startTalk}>
              <Icon icon={MessagesSquare} size="sm" />
              {picked.length > 0
                ? `Talk about ${picked.length} ${picked.length === 1 ? "card" : "cards"}`
                : "Continue in chat"}
            </button>
            <Menu label="More about this board">
              <MenuItem onSelect={() => setDialog("about")}>Name, question and entries</MenuItem>
              <MenuItem onSelect={() => void newGroup()}>New group</MenuItem>
              {hasAsides && (
                <MenuItem onSelect={() => setAsides(!asides)}>
                  {asides ? "Hide set aside" : "Show set aside"}
                </MenuItem>
              )}
              <MenuSeparator />
              <MenuItem
                danger
                onSelect={async () => {
                  const ok = await dialogs.confirm({
                    title: `Delete “${board.title}”?`,
                    body: "The board, its cards and its sessions are gone for good. What you put in the world stays there.",
                    action: "Delete the board",
                    danger: true,
                  });
                  if (!ok) return;
                  try {
                    await api.deleteBoard(id);
                    navigate(boardUrl(), { replace: true });
                  } catch (err) {
                    toast({ message: said(err) });
                  }
                }}
              >
                Delete the board
              </MenuItem>
            </Menu>
          </div>
        </div>
        {board.question && (
          <p className="ws-question" dir="auto">
            {board.question}
          </p>
        )}
        {board.entries.length > 0 && (
          <ul className="ws-table" aria-label="Entries on the table">
            {board.entries.map((e) => (
              <li key={e.path}>
                {e.gone ? <s>{e.title}</s> : <Link to={entryUrl(e.path)}>{e.title}</Link>}
              </li>
            ))}
          </ul>
        )}
        {failure && <Problem reason={failure.message} onRetry={read} />}
        {chat && view !== "sessions" && (
          <p className="ws-filter">
            Only cards from {day(chat.at)}
            <button type="button" className="ws-button is-quiet" onClick={() => setSession(null)}>
              <Icon icon={X} size="sm" /> Show all
            </button>
          </p>
        )}
        {tools && board.cards.length > 0 && (
          <FilterRow
            cards={within}
            filter={filter}
            onFilter={sift}
            order={order}
            {...(view === "list" ? { onOrder: setOrder } : {})}
          />
        )}
        {tools && cards.length === 0 && board.cards.length > 0 && isFiltered(filter) && (
          <p className="ws-hint" role="status">
            No card on this board is like that.
          </p>
        )}
      </header>

      <div className="ws-room">
        {view === "board" &&
          (board.cards.length + board.groups.length === 0 ? (
            <Nothing onTalk={startTalk} />
          ) : (
            <Canvas
              board={
                isFiltered(filter)
                  ? {
                      ...board,
                      groups: board.groups.filter((g) => cards.some((c) => c.group === g.id)),
                    }
                  : board
              }
              cards={cards}
              open={openId}
              selected={selected}
              fresh={fresh}
              onOpen={setOpen}
              onSelect={select}
              onDrop={drop}
              onMoveGroup={(g, x, y) => {
                guess((b) => ({
                  ...b,
                  groups: b.groups.map((o) => (o.id === g ? { ...o, x, y } : o)),
                }));
                void run(() => api.changeGroup(id, g, { x, y }));
              }}
              groupMenu={groupMenu}
            />
          ))}
        {view === "list" && (
          <div className="ws-list">
            {board.cards.length === 0 && <Nothing onTalk={startTalk} />}
            {sections(board, cards, order, isFiltered(filter)).map((part) => (
              <section key={part.key} aria-label={part.name || "Cards"}>
                {part.name && (
                  <header>
                    <h2 dir="auto">{part.name}</h2>
                    {part.group && groupMenu(part.group)}
                  </header>
                )}
                {part.cards.map(button)}
              </section>
            ))}
          </div>
        )}
        {view === "sessions" && (
          <div className="ws-list">
            {board.sessions.length === 0 && (
              <p className="ws-hint">
                No chats yet. Each chat about this board leaves a summary here, and where it
                stopped.
              </p>
            )}
            {board.sessions.map((s, i) => (
              <Session
                key={s.id}
                session={s}
                latest={i === 0}
                cards={board.cards.filter((c) => c.session === s.id).length}
                onCards={() => {
                  setSession(s.id);
                  setView("list");
                }}
                onLink={async () => {
                  const link = await dialogs.prompt({
                    title: "A link to the chat",
                    body: "Copy the address of the chat from Claude or ChatGPT. Only people who can open that chat can follow it.",
                    label: "Address",
                    initial: s.link,
                    placeholder: "https://claude.ai/chat/…",
                    action: "Save",
                  });
                  if (link !== null) await run(() => api.changeSession(id, s.id, { link }));
                }}
              />
            ))}
          </div>
        )}
        {phone && view === "tasks" && tasksPane}
        {!phone && tasksOn && (!open || view === "sessions") && tasksPane}
        {phone && tools}
        {open && tools && (
          <CardPanel
            board={board}
            card={open}
            phone={phone}
            onClose={close}
            onChoose={() => void mark("chosen")}
            onAside={() => void mark("aside")}
            onWorld={() => setDialog("world")}
            onTalk={() => setTalk({ cards: [open], way: "pick-up" })}
            onEdit={() => setDialog("edit")}
            onGroup={(group) => void change([{ id: open.id, group }])}
            onDelete={async () => {
              const ok = await dialogs.confirm({
                title: "Delete this card?",
                body: "It is gone for good. Set it aside instead to keep it, and to keep the chat from suggesting it again.",
                action: "Delete",
                danger: true,
              });
              if (ok && (await run(() => api.deleteCard(id, open.id)))) setOpen(null);
            }}
          />
        )}
      </div>
      {phone && !open && (
        <button type="button" className="ws-button is-primary ws-float" onClick={startTalk}>
          <Icon icon={MessagesSquare} size="sm" /> Continue in chat
        </button>
      )}

      {dialog === "card" && (
        <CardDialog
          title="New card"
          action="Add the card"
          start={left}
          onSave={async (words) => {
            await take(() => api.addCards(id, [words]));
            if (!passes({ kind: words.kind, standing: "board" }, filter)) setFilter(ALL_CARDS);
            setLeft(EMPTY);
            setDialog(null);
          }}
          onClose={(words) => {
            setLeft(words);
            setDialog(null);
          }}
        />
      )}
      {dialog === "edit" && open && (
        <CardDialog
          title="Change the card"
          action="Save"
          start={{ kind: open.kind, text: open.text, picture: open.picture }}
          onSave={async (words) => {
            await take(() => api.changeCards(id, [{ id: open.id, ...words }]));
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "about" && (
        <BoardDialog
          board={board}
          onSave={async (body) => {
            await take(() => api.changeBoard(id, body));
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "world" && open && (
        <PutInWorld
          board={board}
          card={open}
          onDone={(next, title) => {
            void take(() => Promise.resolve({ board: next }));
            setDialog(null);
            toast({ message: `Added to ${title} as an unpublished change.` });
          }}
          onTalk={() => {
            setDialog(null);
            setTalk({ cards: [open], way: "write" });
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {talk && (
        <TalkDialog board={board} cards={talk.cards} way={talk.way} onClose={() => setTalk(null)} />
      )}
    </div>
  );
}

function Nothing({ onTalk }: { onTalk: () => void }) {
  return (
    <div className="ws-nothing">
      <p>Nothing on the board yet. Talk about it in a chat and the cards come in here.</p>
      <button type="button" className="ws-button is-primary" onClick={onTalk}>
        <Icon icon={MessagesSquare} size="sm" /> Continue in chat
      </button>
    </div>
  );
}

function Session({
  session: s,
  latest,
  cards,
  onCards,
  onLink,
}: {
  session: BoardSession;
  latest: boolean;
  cards: number;
  onCards: () => void;
  onLink: () => void;
}) {
  return (
    <article className="ws-session">
      <h2>{day(s.at)}</h2>
      <small>
        In {s.app}
        {latest && " · latest"}
      </small>
      <p dir="auto">{s.summary || "No summary was written for this chat."}</p>
      {s.stopped && (
        <p className="ws-stopped" dir="auto">
          <b>Where you stopped:</b> {s.stopped}
        </p>
      )}
      <p className="ws-row">
        {cards > 0 && (
          <button type="button" className="ws-button is-quiet" onClick={onCards}>
            Show its {cards === 1 ? "card" : `${cards} cards`}
          </button>
        )}
        {s.link && (
          <a className="ws-button is-quiet" href={s.link} target="_blank" rel="noopener noreferrer">
            Open the chat
          </a>
        )}
        <ActionButton className="ws-button is-quiet" onClick={onLink}>
          <Icon icon={Link2} size="sm" /> {s.link ? "Change the link" : "Add a link to the chat"}
        </ActionButton>
      </p>
    </article>
  );
}
