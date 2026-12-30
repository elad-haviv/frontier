import type { BoardSummary } from "@frontier/schema";
import { MessagesSquare, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, boardUrl } from "../api.ts";
import { BoardDialog } from "../components/workshop/BoardDialog.tsx";
import { TalkDialog } from "../components/workshop/TalkDialog.tsx";
import { ActionButton } from "../components/ui/ActionButton.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { ago } from "../keepGoing/homeModel.ts";
import { Link, useNavigate } from "../nav.tsx";
import { useConnection } from "../sync/connection.ts";
import { failureOf, useAsync } from "../useAsync.ts";
import "./Workshop.css";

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
  const [talking, setTalking] = useState(false);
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
      <button type="button" className="ws-button is-primary" onClick={() => setTalking(true)}>
        <Icon icon={MessagesSquare} size="sm" /> Start in chat
      </button>
    </>
  );
  const dialogs = (
    <>
      {talking && <TalkDialog board={null} onClose={() => setTalking(false)} />}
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
