import { type BoardView, type CardView, taskIsOpen } from "@frontier/schema";
import { ExternalLink } from "lucide-react";
import { useRef, useState } from "react";
import { api } from "../../api.ts";
import { Link } from "../../nav.tsx";
import { useAsync } from "../../useAsync.ts";
import { DialogFrame } from "../Dialogs.tsx";
import { Icon } from "../ui/Icon.tsx";
import { useToast } from "../ui/Toast.tsx";
import { chatGptLink, claudeLink, firstMessage, TASKS_WAY, WAYS, type Way } from "./talk.ts";

/**
 * "Continue in chat" (stage 90): a way to go on, the first message it makes, which can be changed,
 * and a new chat opened with it. Without a board it starts one.
 */
export function TalkDialog({
  board,
  cards = [],
  way: startWay = "pick-up",
  onClose,
}: {
  board: Pick<BoardView, "title" | "tasks"> | null;
  cards?: readonly Pick<CardView, "text">[];
  way?: Way;
  onClose: () => void;
}) {
  const [way, setWay] = useState<Way>(startWay);
  const [message, setMessage] = useState(() => firstMessage(board, startWay, cards));
  const apps = useAsync(() => api.aiApps(), "talk-ai-apps");
  const toast = useToast();
  const main = useRef<HTMLAnchorElement>(null);
  const none = apps.state === "ready" && apps.value.connections.length === 0;

  const ways = board?.tasks.some(taskIsOpen) ? [...WAYS, TASKS_WAY] : WAYS;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      toast({ message: "Copied. Paste it in a new chat." });
      onClose();
    } catch {
      toast({ message: "The browser did not let Frontier copy. Select the text and copy it." });
    }
  };

  return (
    <DialogFrame
      title={board || startWay === "tasks" ? "Continue in chat" : "Start in chat"}
      className="ws-dialog ws-talk"
      onCancel={onClose}
      onSubmit={() => main.current?.click()}
      initialFocus={main}
    >
      {board && way !== "write" && way !== "task" && (
        <div className="ws-ways" role="group" aria-label="How to go on">
          {ways.map((w) => (
            <button
              key={w.id}
              type="button"
              aria-pressed={way === w.id}
              onClick={() => {
                setWay(w.id);
                setMessage(firstMessage(board, w.id, cards));
              }}
            >
              <b>{w.name}</b>
              {w.means}
            </button>
          ))}
        </div>
      )}
      <label className="dialog-field">
        <span>Your first message</span>
        <textarea
          rows={5}
          dir="auto"
          value={message}
          maxLength={3000}
          onChange={(e) => setMessage(e.target.value)}
        />
      </label>
      {none && (
        <p className="ws-needs">
          No chat is connected to Frontier yet, so it could not open the board.{" "}
          <Link to="/settings/ai/apps">Connect Claude or ChatGPT</Link>
        </p>
      )}
      <p className="ws-row">
        <a
          ref={main}
          className="ws-button is-primary"
          href={claudeLink(message)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onClose}
        >
          <Icon icon={ExternalLink} size="sm" /> Open in Claude
        </a>
        <a
          className="ws-button"
          href={chatGptLink(message)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onClose}
        >
          Open in ChatGPT
        </a>
        <button type="button" className="ws-button is-quiet" onClick={() => void copy()}>
          Copy
        </button>
        <button type="button" className="ws-button is-quiet" onClick={onClose}>
          Cancel
        </button>
      </p>
      <p className="ws-hint">
        A new chat opens with this message filled in. Claude waits for you to send it; ChatGPT may
        send it at once.
      </p>
    </DialogFrame>
  );
}
