import {
  type BoardTask,
  type BoardView,
  TASK_STATE_NAMES,
  TASK_TEXT_MAX,
  type TaskChange,
  taskIsOpen,
  type TaskState,
} from "@frontier/schema";
import { Check, MessagesSquare, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useDialogs } from "../Dialogs.tsx";
import { ActionButton } from "../ui/ActionButton.tsx";
import { Icon } from "../ui/Icon.tsx";
import { IconButton } from "../ui/IconButton.tsx";
import { Menu, MenuItem, MenuSeparator } from "../ui/Menu.tsx";

const OPEN: readonly TaskState[] = ["now", "todo", "talked"];

/** A task's box: ticked when done, and pressed again it is to do. */
export function TaskBox({ task: t, onTick }: { task: BoardTask; onTick: () => void }) {
  const done = t.state === "done";
  return (
    <ActionButton
      role="checkbox"
      aria-checked={done}
      aria-label={`Done: ${t.text}`}
      className="ws-tick"
      onClick={onTick}
    >
      <span>{done && <Icon icon={Check} size="sm" />}</span>
    </ActionButton>
  );
}

/**
 * A board's tasks (stage 91): what is worked on now, what is to do, what was talked about and left
 * open, and what is finished. A chat fills and marks them; so can the person, here.
 */
export function TasksPane({
  board,
  onAdd,
  onChange,
  onDelete,
  onTalk,
  onWalk,
  onClose,
}: {
  board: BoardView;
  /** Resolves false when it was not saved, and the words stay in the field. */
  onAdd: (text: string) => Promise<boolean>;
  onChange: (change: TaskChange) => void;
  onDelete: (task: BoardTask) => void;
  onTalk: (task: BoardTask) => void;
  onWalk: () => void;
  onClose?: () => void;
}) {
  const dialogs = useDialogs();
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const finished = board.tasks.filter((t) => !taskIsOpen(t));

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const text = words.trim();
    if (!text || busy) return;
    setBusy(true);
    if (await onAdd(text)) setWords("");
    setBusy(false);
  };

  const ask = async (t: BoardTask, what: "text" | "note") => {
    const said = await dialogs.prompt({
      title: what === "text" ? "Change the task" : "Where it stands",
      label: what === "text" ? "Task" : "Note",
      initial: t[what],
      action: "Save",
    });
    if (said === null || said === t[what] || (what === "text" && said === "")) return;
    onChange({ id: t.id, [what]: said });
  };

  const row = (t: BoardTask, i: number, all: BoardTask[]) => {
    const to = (state: TaskState) => () => onChange({ id: t.id, state });
    return (
      <li key={t.id} className={`ws-task is-${t.state}`}>
        <TaskBox task={t} onTick={to(t.state === "done" ? "todo" : "done")} />
        <div>
          <p dir="auto">{t.text}</p>
          {t.note && (
            <small dir="auto" className="ws-task-note">
              {t.note}
            </small>
          )}
          {t.state === "dropped" && <small>{TASK_STATE_NAMES.dropped}</small>}
        </div>
        <Menu label={`Actions for ${t.text}`}>
          {t.state !== "now" && <MenuItem onSelect={to("now")}>Work on it now</MenuItem>}
          {taskIsOpen(t) && (
            <MenuItem onSelect={() => onTalk(t)} icon={MessagesSquare}>
              Talk about it in a chat
            </MenuItem>
          )}
          {t.state !== "todo" && <MenuItem onSelect={to("todo")}>Back to To do</MenuItem>}
          {(t.state === "now" || t.state === "todo") && (
            <MenuItem onSelect={to("talked")}>Talked about, leave open</MenuItem>
          )}
          {i > 0 && (
            <MenuItem onSelect={() => onChange({ id: t.id, before: all[i - 1]!.id })}>
              Move up
            </MenuItem>
          )}
          {i < all.length - 1 && (
            <MenuItem onSelect={() => onChange({ id: all[i + 1]!.id, before: t.id })}>
              Move down
            </MenuItem>
          )}
          <MenuSeparator />
          <MenuItem onSelect={() => void ask(t, "text")}>Change the words…</MenuItem>
          <MenuItem onSelect={() => void ask(t, "note")}>
            {t.note ? "Change the note…" : "Add a note…"}
          </MenuItem>
          {t.state !== "dropped" && <MenuItem onSelect={to("dropped")}>Drop it</MenuItem>}
          <MenuItem danger onSelect={() => onDelete(t)}>
            Delete
          </MenuItem>
        </Menu>
      </li>
    );
  };

  return (
    <section className="ws-tasks" aria-label="Tasks">
      <header>
        <h2>Tasks</h2>
        {board.tasks.some(taskIsOpen) && (
          <button type="button" className="ws-button is-quiet" onClick={onWalk}>
            <Icon icon={MessagesSquare} size="sm" /> Go one by one
          </button>
        )}
        {onClose && (
          <IconButton label="Hide the tasks" icon={X} shortcut="board.tasks" onClick={onClose} />
        )}
      </header>
      {board.tasks.length === 0 && (
        <p className="ws-hint">
          Say in a chat what you still want to go over, and it is kept here. Any chat you open later
          can go on from it.
        </p>
      )}
      <form onSubmit={(e) => void add(e)}>
        <input
          type="text"
          dir="auto"
          aria-label="Add a task"
          placeholder="Add a task"
          maxLength={TASK_TEXT_MAX}
          value={words}
          onChange={(e) => setWords(e.target.value)}
        />
        {words.trim() !== "" && (
          <ActionButton type="submit" className="ws-button is-primary" disabled={busy}>
            Add
          </ActionButton>
        )}
      </form>
      {OPEN.map((state) => {
        const tasks = board.tasks.filter((t) => t.state === state);
        return (
          tasks.length > 0 && (
            <div key={state}>
              <h3 id={`ws-tasks-${state}`}>{TASK_STATE_NAMES[state]}</h3>
              <ul aria-labelledby={`ws-tasks-${state}`}>{tasks.map(row)}</ul>
            </div>
          )
        );
      })}
      {finished.length > 0 && (
        <details open={finished.length <= 5}>
          <summary>Done ({finished.length})</summary>
          <ul>{finished.map(row)}</ul>
        </details>
      )}
    </section>
  );
}
