import type { BoardView, NewBoard } from "@frontier/schema";
import { X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { ApiFailure } from "../../api.ts";
import { DialogFrame } from "../Dialogs.tsx";
import { EntryCombobox } from "../EntryCombobox.tsx";
import { ActionButton } from "../ui/ActionButton.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Problem } from "../ui/Problem.tsx";

/** A board's title, its question and the entries on the table: a new board, or one being changed. */
export function BoardDialog({
  board,
  onSave,
  onClose,
}: {
  board?: BoardView;
  onSave: (body: NewBoard) => Promise<void>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(board?.title ?? "");
  const [question, setQuestion] = useState(board?.question ?? "");
  const [entries, setEntries] = useState<{ path: string; title: string }[]>(board?.entries ?? []);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const label = useId();

  const save = async () => {
    if (busy) return;
    if (!title.trim()) {
      setProblem("Give the board a name.");
      field.current?.focus();
      return;
    }
    setBusy(true);
    try {
      await onSave({
        title: title.trim(),
        question: question.trim(),
        entries: entries.map((e) => e.path),
      });
    } catch (err) {
      setProblem(err instanceof ApiFailure ? err.message : "That did not work. Try again.");
      setBusy(false);
    }
  };

  return (
    <DialogFrame
      title={board ? "About this board" : "New board"}
      className="ws-dialog"
      onCancel={onClose}
      onSubmit={() => void save()}
      initialFocus={field}
    >
      <label className="dialog-field">
        <span>Name</span>
        <input
          ref={field}
          dir="auto"
          value={title}
          maxLength={160}
          autoComplete="off"
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="dialog-field">
        <span>What do you want to work out? (optional)</span>
        <textarea
          rows={2}
          dir="auto"
          value={question}
          maxLength={1000}
          onChange={(e) => setQuestion(e.target.value)}
        />
      </label>
      <div className="dialog-field">
        <span id={label}>Entries on the table (the chat reads these first)</span>
        {entries.length > 0 && (
          <ul className="ws-chosen-entries">
            {entries.map((e) => (
              <li key={e.path}>
                {e.title}
                <button
                  type="button"
                  aria-label={`Take ${e.title} off the table`}
                  onClick={() => setEntries(entries.filter((o) => o !== e))}
                >
                  <Icon icon={X} size="sm" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <EntryCombobox
          labelledBy={label}
          value={null}
          onChange={(path, name) => {
            if (path && !entries.some((e) => e.path === path)) {
              setEntries([...entries, { path, title: name }]);
            }
          }}
        />
      </div>
      {problem && <Problem reason={problem} />}
      <p className="dialog-actions">
        <button type="button" className="quiet" onClick={onClose}>
          Cancel
        </button>
        <ActionButton type="submit" className="primary" disabled={busy}>
          {board ? "Save" : "Make the board"}
        </ActionButton>
      </p>
    </DialogFrame>
  );
}
