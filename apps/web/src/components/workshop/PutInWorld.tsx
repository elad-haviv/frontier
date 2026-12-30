import type { BoardView, CardView, EntryResponse } from "@frontier/schema";
import { addUnder } from "@frontier/vault";
import { useId, useState } from "react";
import { api, ApiFailure, newDraftId } from "../../api.ts";
import { useAsync } from "../../useAsync.ts";
import { DialogFrame } from "../Dialogs.tsx";
import { EntryCombobox } from "../EntryCombobox.tsx";
import { NewEntry } from "../NewEntry.tsx";
import { ActionButton } from "../ui/ActionButton.tsx";
import { Problem } from "../ui/Problem.tsx";

const END = "\u0000end";
const NEW = "\u0000new";
const nameOf = (path: string) => (path.split("/").pop() ?? path).replace(/\.md$/i, "");

/**
 * Puts a card in an entry (stage 90): the entry, the heading it goes under and the words, saved as
 * an unpublished change like any other. The card then waits with the change.
 */
export function PutInWorld({
  board,
  card,
  onDone,
  onTalk,
  onClose,
}: {
  board: BoardView;
  card: CardView;
  onDone: (board: BoardView, title: string) => void;
  onTalk: () => void;
  onClose: () => void;
}) {
  const [path, setPath] = useState<string | null>(board.entries.find((e) => !e.gone)?.path ?? null);
  /** A new entry asked for: its path and the type its folder gives it. */
  const [fresh, setFresh] = useState<{ path: string; type?: string } | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [under, setUnder] = useState(END);
  const [heading, setHeading] = useState("");
  const [text, setText] = useState(card.text);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const label = useId();
  const tree = useAsync(() => api.tree(), "put-in-world");
  const entry = useAsync<EntryResponse | null>(
    () => (path && !fresh ? api.entry(path) : Promise.resolve(null)),
    `put:${fresh ? "" : (path ?? "")}`,
  );
  const now = entry.state === "ready" && entry.value?.path === path ? entry.value : null;
  const closed = !fresh && now !== null && (now.readOnly || now.draft?.kind === "delete");
  const ready =
    text.trim() !== "" &&
    (fresh !== null || (now !== null && !closed && (under !== NEW || heading.trim() !== "")));

  const put = async () => {
    if (busy || !ready) return;
    setBusy(true);
    setProblem(null);
    try {
      const to = fresh?.path ?? path!;
      if (fresh) {
        const type = fresh.type ? `---\ntype: ${JSON.stringify(fresh.type)}\n---\n\n` : "";
        await api.saveDraft({
          id: newDraftId(),
          path: to,
          kind: "create",
          text: `${type}${text.trim()}\n`,
          revision: 0,
          baseBlob: "",
        });
      } else {
        // Read again, so a change made meanwhile is built on and not written over.
        const e = await api.entry(to);
        const piece = under === NEW ? `## ${heading.trim()}\n\n${text.trim()}` : text.trim();
        const next = addUnder(e.text, piece, under === END || under === NEW ? undefined : under);
        if (next === null) {
          setProblem("The entry no longer has that heading. Choose another.");
          setBusy(false);
          entry.retry();
          return;
        }
        await api.saveDraft({
          id: e.draft?.id ?? newDraftId(),
          path: to,
          kind: e.draft?.kind === "create" ? "create" : "edit",
          text: next,
          revision: e.draft?.revision ?? 0,
          baseBlob: e.blob,
        });
      }
      onDone((await api.cardInEntry(board.id, card.id, to)).board, nameOf(to));
    } catch (err) {
      setProblem(err instanceof ApiFailure ? err.message : "That did not work. Try again.");
      setBusy(false);
    }
  };

  if (naming !== null) {
    return (
      <NewEntry
        tree={tree}
        folder=""
        name={naming}
        action="Use this name"
        onRetry={tree.retry}
        onMake={(made, type) => {
          setFresh({ path: made, ...(type ? { type } : {}) });
          setNaming(null);
        }}
        onClose={() => setNaming(null)}
      />
    );
  }

  return (
    <DialogFrame
      title="Put in the world"
      className="ws-dialog"
      onCancel={onClose}
      onSubmit={() => void put()}
    >
      <div className="dialog-field">
        <span id={label}>Where</span>
        {fresh ? (
          <p className="ws-row ws-fresh">
            <b>{nameOf(fresh.path)}</b> a new entry
            <button type="button" className="ws-button is-quiet" onClick={() => setFresh(null)}>
              Choose another
            </button>
          </p>
        ) : (
          <EntryCombobox
            labelledBy={label}
            value={path}
            onChange={(p) => {
              setPath(p);
              setUnder(END);
            }}
            onCreate={setNaming}
          />
        )}
      </div>
      {!fresh && (
        <p className="ws-row">
          <button type="button" className="ws-button is-quiet" onClick={() => setNaming("")}>
            A new entry instead
          </button>
        </p>
      )}
      {!fresh && now && !closed && (
        <label className="dialog-field">
          <span>Under</span>
          <select value={under} onChange={(e) => setUnder(e.target.value)}>
            <option value={END}>The end of the entry</option>
            {[...new Set(now.headings.map((h) => h.text))].map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
            <option value={NEW}>A new heading…</option>
          </select>
        </label>
      )}
      {!fresh && under === NEW && (
        <label className="dialog-field">
          <span>New heading</span>
          <input
            dir="auto"
            value={heading}
            maxLength={200}
            onChange={(e) => setHeading(e.target.value.replace(/^#+\s*/, ""))}
          />
        </label>
      )}
      <label className="dialog-field">
        <span>Text to add</span>
        <textarea rows={5} dir="auto" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {closed && <Problem reason="This entry cannot be changed. Choose another." />}
      {entry.state === "failed" && <Problem reason={entry.error.message} onRetry={entry.retry} />}
      {problem && <Problem reason={problem} />}
      <p className="ws-row">
        <ActionButton type="submit" className="ws-button is-primary" disabled={busy || !ready}>
          Add as an unpublished change
        </ActionButton>
        <button type="button" className="ws-button" onClick={onTalk}>
          Let the chat write it
        </button>
        <button type="button" className="ws-button is-quiet" onClick={onClose}>
          Cancel
        </button>
      </p>
      <p className="ws-hint">You still publish it yourself, as with any change.</p>
    </DialogFrame>
  );
}
