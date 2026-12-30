import {
  type BoardView,
  CARD_KIND_NAMES,
  CARD_STANDING_NAMES,
  type CardView,
} from "@frontier/schema";
import { Archive, BookOpen, Check, MessagesSquare, Pencil, Trash2, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { entryUrl, imageUrl } from "../../api.ts";
import { Link } from "../../nav.tsx";
import { ActionButton } from "../ui/ActionButton.tsx";
import { Icon } from "../ui/Icon.tsx";
import { IconButton } from "../ui/IconButton.tsx";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });

/** One card opened: what it says, where it came from and what can be done with it. */
export function CardPanel({
  board,
  card: c,
  phone,
  onClose,
  onChoose,
  onAside,
  onWorld,
  onTalk,
  onEdit,
  onDelete,
  onGroup,
}: {
  board: BoardView;
  card: CardView;
  phone: boolean;
  onClose: () => void;
  onChoose: () => void;
  onAside: () => void;
  onWorld: () => void;
  onTalk: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onGroup: (group: string | null) => void;
}) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), [c.id]);
  const session = board.sessions.find((s) => s.id === c.session);
  const placed = c.standing === "waiting" || c.standing === "world";
  const chosen = c.standing === "chosen";
  const said =
    c.by === "app"
      ? `${c.app ?? "A chat"} suggested it`
      : `${c.who ?? "You"}${c.app ? `, in ${c.app}` : ""}`;
  return (
    <>
      {phone && <div className="ws-shade" onClick={onClose} />}
      <aside
        ref={box}
        tabIndex={-1}
        className="ws-panel"
        aria-label="Card"
        {...(phone ? { role: "dialog", "aria-modal": true } : {})}
      >
        <header>
          <h2>{CARD_KIND_NAMES[c.kind]}</h2>
          <IconButton label="Change the card" icon={Pencil} onClick={onEdit} />
          <IconButton label="Delete the card" icon={Trash2} onClick={onDelete} />
          <IconButton label="Close" icon={X} onClick={onClose} />
        </header>
        <div className={`ws-big ws-${c.kind}`}>
          {c.picture && <img className="ws-picture" src={imageUrl(c.picture, 640)} alt="" />}
          {c.text && (
            <p className="ws-text" dir="auto">
              {c.text}
            </p>
          )}
        </div>
        <dl>
          <dt>Said by</dt>
          <dd>
            {said}, {day(c.at)}
            {session?.link && (
              <>
                {" · "}
                <a href={session.link} target="_blank" rel="noopener noreferrer">
                  the chat
                </a>
              </>
            )}
          </dd>
          {c.standing !== "board" && (
            <>
              <dt>State</dt>
              <dd>
                {CARD_STANDING_NAMES[c.standing]}
                {c.entry && (
                  <>
                    {" · "}
                    <Link to={entryUrl(c.entry.path)}>{c.entry.title}</Link>
                  </>
                )}
              </dd>
            </>
          )}
          {c.reason && (
            <>
              <dt>Why</dt>
              <dd dir="auto">{c.reason}</dd>
            </>
          )}
          {board.groups.length > 0 && (
            <>
              <dt>
                <label htmlFor="ws-card-group">Group</label>
              </dt>
              <dd>
                <select
                  id="ws-card-group"
                  value={c.group ?? ""}
                  onChange={(e) => onGroup(e.target.value || null)}
                >
                  <option value="">Loose</option>
                  {board.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </dd>
            </>
          )}
        </dl>
        {!placed && (
          <>
            <p className="ws-row">
              <ActionButton
                className={`ws-button${chosen ? "" : " is-primary"}`}
                onClick={onChoose}
              >
                <Icon icon={Check} size="sm" /> {chosen ? "Not chosen after all" : "Choose"}
              </ActionButton>
              <ActionButton className="ws-button" onClick={onAside}>
                <Icon icon={Archive} size="sm" />{" "}
                {c.standing === "aside" ? "Bring back" : "Set aside"}
              </ActionButton>
            </p>
            <ActionButton
              className={`ws-button${chosen ? " is-primary" : ""}`}
              onClick={onWorld}
              disabled={c.text === ""}
            >
              <Icon icon={BookOpen} size="sm" /> Put in the world…
            </ActionButton>
          </>
        )}
        {c.standing === "waiting" && c.entry && (
          <p className="ws-hint">
            It is an unpublished change to {c.entry.title}. Publish it there, or discard it and the
            card goes back to Chosen.
          </p>
        )}
        <button type="button" className="ws-button" onClick={onTalk}>
          <Icon icon={MessagesSquare} size="sm" /> Talk about this card
        </button>
      </aside>
    </>
  );
}
