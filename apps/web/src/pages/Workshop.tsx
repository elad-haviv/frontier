import type { BoardSummary, BoardTask } from "@frontier/schema";
import { MessagesSquare, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, ApiFailure, boardUrl } from "../api.ts";
import { BoardDialog } from "../components/workshop/BoardDialog.tsx";
import { TalkDialog } from "../components/workshop/TalkDialog.tsx";
import { TaskBox } from "../components/workshop/TasksPane.tsx";
import { useToast } from "../components/ui/Toast.tsx";
import { ActionButton } from "../components/ui/ActionButton.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { ago } from "../keepGoing/homeModel.ts";
import { Link, useNavigate } from "../nav.tsx";
import { useConnection } from "../sync/connection.ts";
import { failureOf, useAsync } from "../useAsync.ts";
import "./Workshop.css";

const TASKS_AT_FIRST = 6;
const count = (n: number, one: string) => `${n.toLocaleString("en")} ${n === 1 ? one : `${one}s`}`;

/**
 * Workshop (stage 90): the shelf of brainstorm boards. They are filled by talking in Claude or
 * ChatGPT through the connector, and are kept beside the library: nothing on one is lore.
 */
export function WorkshopPage() {
  const list = useAsync(() => api.boards(), "workshop-boards");
  const changes = useConnection().snapshot?.boards;
  const seen = useRef(changes);
  const navigate = useNavigate();
  const [talking, setTalking] = useState<"start" | "tasks" | null>(null);
  const [allTasks, setAllTasks] = useState(false);
  const toast = useToast();
  const [adding, setAdding] = useState(false);

  // A chat may start a board, or add to one, while the shelf is open.
  useEffect(() => {
    if (seen.current !== undefined && changes !== seen.current) list.retry();
    seen.current = changes;
  }, [changes]);

  const buttons = (
    <>
      <ActionButton className="ws-button" onClick={() => setAdding(true)}>
        <Icon icon={Plus} size="sm" /> New board
      </ActionButton>
      <button type="button" className="ws-button is-primary" onClick={() => setTalking("start")}>
        <Icon icon={MessagesSquare} size="sm" /> Start in chat
      </button>
    </>
  );
  const dialogs = (
    <>
      {talking && (
        <TalkDialog
          board={null}
          way={talking === "tasks" ? "tasks" : "pick-up"}
          onClose={() => setTalking(null)}
        />
      )}
      {adding && (
        <BoardDialog
          onClose={() => setAdding(false)}
          onSave={async (body) => navigate(boardUrl((await api.newBoard(body)).board.id))}
        />
      )}
    </>
  );

  if (list.state === "loading") {
    return (
      <article className="entry wide ws-shelf" aria-busy="true">
        <h1 className="ws-title">Workshop</h1>
        <ul className="ws-grid" aria-label="Opening Workshop">
          {[0, 1, 2].map((i) => (
            <li key={i} className="ws-board-card ws-ghost" />
          ))}
        </ul>
      </article>
    );
  }
  if (list.state === "failed") {
    return (
      <article className="entry wide ws-shelf">
        <h1 className="ws-title">Workshop</h1>
        <Problem reason={list.error.message} onRetry={list.retry} />
      </article>
    );
  }
  const { boards } = list.value;
  const tasks = boards
    .flatMap((b) => b.openTasks.map((task) => ({ board: b, task })))
    .sort((x, y) => Number(y.task.state === "now") - Number(x.task.state === "now"));
  const tick = async (board: string, t: BoardTask) => {
    const mark = async (state: BoardTask["state"]) => {
      try {
        await api.changeTasks(board, [{ id: t.id, state }]);
        list.retry();
        return true;
      } catch (err) {
        toast({ message: err instanceof ApiFailure ? err.message : "That did not work." });
        return false;
      }
    };
    if (await mark("done")) {
      toast({ message: "Done.", action: { label: "Undo", run: () => void mark(t.state) } });
    }
  };
  if (boards.length === 0) {
    return (
      <article className="entry wide ws-shelf ws-first">
        <h1 className="ws-title">Think out loud. Keep it here.</h1>
        <p className="muted lede">
          Talk about your world in Claude or ChatGPT, and the ideas land on a board you can come
          back to.
        </p>
        <ol className="ws-steps">
          <li>
            <b>Talk</b>
            Start a chat and say what you want to work out. It reads your lore first.
          </li>
          <li>
            <b>Look</b>
            Each idea, question and decision becomes a card, with who said it.
          </li>
          <li>
            <b>Choose</b>
            Put what you want in the world. The rest stays on the board.
          </li>
        </ol>
        <p className="ws-row">{buttons}</p>
        <p className="ws-hint">
          No chat connected yet? <Link to="/settings/ai/apps">Connect Claude or ChatGPT</Link>
        </p>
        {dialogs}
      </article>
    );
  }
  return (
    <article className="entry wide ws-shelf">
      <header className="ws-shelf-head">
        <div>
          <h1 className="ws-title">Workshop</h1>
          <p className="muted lede">
            Boards you fill by talking. Nothing here is lore until you put it in the world.
          </p>
        </div>
        <p className="ws-row">{buttons}</p>
      </header>
      {failureOf(list) && <Problem reason={failureOf(list)!.message} onRetry={list.retry} />}
      {tasks.length > 0 && (
        <section className="ws-open-tasks" aria-label="Open tasks">
          <header>
            <h2>Open tasks</h2>
            <button
              type="button"
              className="ws-button is-quiet"
              onClick={() => setTalking("tasks")}
            >
              <Icon icon={MessagesSquare} size="sm" /> Go one by one
            </button>
          </header>
          <ul>
            {(allTasks ? tasks : tasks.slice(0, TASKS_AT_FIRST)).map(({ board: b, task: t }) => (
              <li key={t.id} className={`ws-task is-${t.state}`}>
                <TaskBox task={t} onTick={() => void tick(b.id, t)} />
                <Link to={`${boardUrl(b.id)}?show=tasks`}>
                  <p dir="auto">{t.text}</p>
                  <small>
                    <bdi>{b.title}</bdi>
                    {t.state === "now" && " · working on now"}
                    {t.state === "talked" && " · talked about"}
                  </small>
                </Link>
              </li>
            ))}
          </ul>
          {tasks.length > TASKS_AT_FIRST && !allTasks && (
            <button type="button" className="ws-button is-quiet" onClick={() => setAllTasks(true)}>
              Show all {tasks.length}
            </button>
          )}
        </section>
      )}
      <ul className="ws-grid">
        {boards.map((b) => (
          <BoardCard key={b.id} board={b} />
        ))}
      </ul>
      {dialogs}
    </article>
  );
}

function BoardCard({ board: b }: { board: BoardSummary }) {
  const note =
    b.chosen > 0
      ? `${b.chosen} chosen, not in the world yet`
      : b.waiting > 0
        ? `${b.waiting} waiting to publish`
        : null;
  return (
    <li className="ws-board-card">
      <Mini cards={b.mini} />
      <div className="ws-board-words">
        <h2 dir="auto">
          <Link to={boardUrl(b.id)}>{b.title}</Link>
        </h2>
        <small>
          {b.sessions > 0 ? count(b.sessions, "session") : count(b.cards, "card")} · last{" "}
          {ago(Date.parse(b.lastAt))}
        </small>
        {(b.stopped || b.question) && (
          <p dir="auto">{b.stopped ? `Stopped at: ${b.stopped}` : b.question}</p>
        )}
        {note && <small className="ws-note">{note}</small>}
      </div>
    </li>
  );
}

/** A small picture of the board: its cards as specks of their colours, about where they lie. */
function Mini({ cards }: { cards: BoardSummary["mini"] }) {
  const wide = Math.max(900, ...cards.map((c) => c.x + 250));
  const tall = Math.max(380, ...cards.map((c) => c.y + 90));
  return (
    <div className="ws-mini" aria-hidden="true">
      {cards.map((c, i) => (
        <i
          key={i}
          className={`ws-${c.kind}`}
          style={{ left: `${4 + (c.x / wide) * 92}%`, top: `${8 + (c.y / tall) * 84}%` }}
        />
      ))}
    </div>
  );
}
