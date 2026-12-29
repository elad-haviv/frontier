import type { PrivateNote } from "@frontier/schema";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  CornerDownRight,
  CornerUpLeft,
  GripVertical,
  Lock,
  Maximize2,
  Pencil,
  Sparkles,
  Trash2,
} from "lucide-react";
import { type KeyboardEvent, useMemo, useRef, useState } from "react";
import { api, ApiFailure, imageUrl } from "../../api.ts";
import { Markdown } from "../../render/Markdown.tsx";
import { useNeedsConnection } from "../../sync/connection.ts";
import { usePhone } from "../Shell.tsx";
import { ActionButton } from "../ui/ActionButton.tsx";
import { Icon } from "../ui/Icon.tsx";
import { IconButton } from "../ui/IconButton.tsx";
import { Menu, MenuItem, MenuSeparator } from "../ui/Menu.tsx";
import { useToast } from "../ui/Toast.tsx";
import { firstLine, readFolded, writeFolded } from "./folded.ts";
import {
  canDropBefore,
  canFollowUp,
  findNode,
  type NoteNode,
  noteTree,
  type Step,
  stepMove,
} from "./model.ts";
import { type NoteText, useNoteEditing } from "./noteEditing.ts";
import "./NotesPanel.css";

const failed = (err: unknown, fallback: string) =>
  err instanceof ApiFailure ? err.message : fallback;

/** What is being written: a note that exists, or a new one (on the entry, or under a note). */
type Writing = { id: string } | { parent: string | null };

const when = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * Stage 43: the person's own private notes on an entry, in the entry's side bar. Nobody else reads
 * them. Each note has a title (optional) and a text in Markdown, a Copy button, and follow-ups up
 * to three levels deep; it can be collapsed (alone, or
 * all at once; the device remembers), moved (dragged by its handle, or with Alt and the arrow
 * keys) and deleted with Undo. A switch on each says whether search and the AI help may read it.
 */
export function NotesPanel(p: {
  path: string;
  notes: PrivateNote[];
  /** True while the notes shown are the device's copy (no connection). */
  fromDevice: boolean;
  /** The server answered with the entry's notes after a change. */
  onNotes: (notes: PrivateNote[]) => void;
  /** Read the notes again. */
  onChanged: () => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const offline = useNeedsConnection();
  const readOnly = !!offline || p.fromDevice;
  const tree = useMemo(() => noteTree(p.notes), [p.notes]);
  const [writing, setWriting] = useState<Writing | null>(null);
  const [folded, setFolded] = useState(readFolded);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);

  function fold(change: (next: Set<string>) => void) {
    const next = new Set(folded);
    change(next);
    setFolded(next);
    writeFolded(next);
  }
  /** Collapses every note, or opens them all when none is open. */
  const allFolded = p.notes.every((n) => folded.has(n.id));
  const foldAll = () =>
    fold((next) => p.notes.forEach((n) => (allFolded ? next.delete(n.id) : next.add(n.id))));

  /** Runs a change; the notes are read again after it unless it answered them. */
  async function run(work: () => Promise<PrivateNote[] | void>, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      const notes = await work();
      if (notes) p.onNotes(notes);
      else p.onChanged();
      return true;
    } catch (err) {
      setError(failed(err, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const phone = usePhone();
  const openFull = useNoteEditing();
  /** Opens a note in the full editor, with what was already typed here, if anything. */
  function full(w: Writing, start?: NoteText) {
    const note = "id" in w ? p.notes.find((n) => n.id === w.id) : undefined;
    if (!openFull || ("id" in w && !note)) return;
    const parent = "parent" in w ? w.parent : null;
    const above = p.notes.find((n) => n.id === parent);
    setWriting(null);
    openFull({
      path: p.path,
      note: note ?? null,
      parent,
      ...(start ? { start } : {}),
      ai: above?.ai ?? true,
      onSaved: () => {
        if (parent) fold((next) => next.delete(parent));
        p.onChanged();
      },
    });
  }
  /** Writes a note: in the full editor on a phone, where the small box is cramped; else here. */
  const write = (w: Writing) => (phone && openFull ? full(w) : setWriting(w));

  const focusNote = (id: string) =>
    requestAnimationFrame(() =>
      list.current?.querySelector<HTMLElement>(`[data-note="${id}"]`)?.focus(),
    );

  async function save(w: Writing, title: string, text: string, ai: boolean) {
    if ("id" in w) {
      const ok = await run(
        () => api.changeNote(w.id, { title, text, ai }).then(() => undefined),
        "The note could not be kept.",
      );
      if (ok) {
        setWriting(null);
        focusNote(w.id);
      }
      return;
    }
    if (!title.trim() && !text.trim()) return setWriting(null);
    const ok = await run(
      () => api.addNote({ path: p.path, parent: w.parent, title, text, ai }).then(() => undefined),
      "The note could not be kept.",
    );
    if (ok) {
      setWriting(null);
      const { parent } = w;
      if (parent) fold((next) => next.delete(parent));
    }
  }

  async function setAi(note: PrivateNote, ai: boolean) {
    await run(
      () => api.changeNote(note.id, { ai }).then(() => undefined),
      "The note could not be changed.",
    );
  }

  async function move(id: string, to: { parent: string | null; before: string | null } | null) {
    if (!to || readOnly) return;
    if (
      await run(() => api.moveNote(id, to).then((r) => r.notes), "The note could not be moved.")
    ) {
      const { parent } = to;
      if (parent) fold((next) => next.delete(parent));
      focusNote(id);
    }
  }

  async function remove(node: NoteNode) {
    const id = node.note.id;
    const ok = await run(
      () => api.removeNote(id).then(() => undefined),
      "The note could not be deleted.",
    );
    if (!ok) return;
    const n = node.kids.length;
    toast({
      message: n ? `Note deleted, with its follow-ups.` : "Note deleted.",
      action: {
        label: "Undo",
        run: () =>
          void run(
            () => api.restoreNote(id).then((r) => r.notes),
            "The note could not be brought back.",
          ),
      },
    });
  }

  async function copy(note: PrivateNote) {
    const text = [note.title.trim(), note.text.trim()].filter(Boolean).join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      toast({ message: "Copied." });
    } catch {
      toast({ message: "The note could not be copied." });
    }
  }

  function onNoteKey(e: KeyboardEvent<HTMLElement>, node: NoteNode) {
    if (e.target !== e.currentTarget || readOnly) return;
    const step: Step | undefined = e.altKey
      ? ({ ArrowUp: "up", ArrowDown: "down", ArrowRight: "in", ArrowLeft: "out" } as const)[
          e.key as "ArrowUp"
        ]
      : undefined;
    if (step) {
      e.preventDefault();
      void move(node.note.id, stepMove(tree, node.note.id, step));
    } else if (e.key === "Enter") {
      e.preventDefault();
      write({ id: node.note.id });
    }
  }

  function drop(target: NoteNode) {
    const id = dragging;
    setDragging(null);
    setOver(null);
    if (!id || !canDropBefore(tree, id, target.note.id)) return;
    const at = findNode(tree, target.note.id)!;
    void move(id, { parent: at.parent?.note.id ?? null, before: target.note.id });
  }

  function item(node: NoteNode) {
    const n = node.note;
    const kids = node.kids.length;
    const isFolded = folded.has(n.id);
    const editingThis = writing && "id" in writing && writing.id === n.id;
    const addingHere = writing && "parent" in writing && writing.parent === n.id;
    const label = n.title.trim() || firstLine(n.text).slice(0, 60) || "Note";
    return (
      <li key={n.id}>
        {editingThis ? (
          <NoteForm
            note={n}
            ai={n.ai}
            busy={busy}
            onFull={(start) => full({ id: n.id }, start)}
            onSave={(t, x, ai) => void save({ id: n.id }, t, x, ai)}
            onCancel={() => {
              setWriting(null);
              focusNote(n.id);
            }}
          />
        ) : (
          <article
            className={`note-card${over === n.id ? " is-over" : ""}${dragging === n.id ? " is-dragging" : ""}`}
            data-note={n.id}
            tabIndex={0}
            aria-label={label}
            onKeyDown={(e) => onNoteKey(e, node)}
            onDragOver={(e) => {
              if (!dragging || !canDropBefore(tree, dragging, n.id)) return;
              e.preventDefault();
              e.stopPropagation();
              setOver(n.id);
            }}
            onDragLeave={() => setOver((o) => (o === n.id ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              drop(node);
            }}
          >
            <header className="note-head">
              {!readOnly && (
                <span
                  className="note-grip"
                  draggable
                  title="Drag to move"
                  aria-hidden="true"
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", n.id);
                    setDragging(n.id);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                >
                  <GripVertical size={14} />
                </span>
              )}
              <h3 className="note-title">
                <button
                  type="button"
                  className="plain note-fold"
                  aria-expanded={!isFolded}
                  aria-label={isFolded ? `Expand ${label}` : `Collapse ${label}`}
                  onClick={() =>
                    fold((next) => (isFolded ? next.delete(n.id) : void next.add(n.id)))
                  }
                >
                  <Icon icon={isFolded ? ChevronRight : ChevronDown} size="sm" />
                  <span dir="auto">{n.title.trim() || (isFolded ? label : "")}</span>
                </button>
              </h3>
              {!readOnly && openFull && (
                <IconButton
                  className="note-full"
                  label={`Open ${label} in the full editor`}
                  icon={Maximize2}
                  onClick={() => full({ id: n.id })}
                />
              )}
              {!readOnly && (
                <Menu label={`More for ${label}`}>
                  <MenuItem icon={Pencil} onSelect={() => write({ id: n.id })}>
                    Edit
                  </MenuItem>
                  <MenuItem icon={Sparkles} onSelect={() => void setAi(n, !n.ai)}>
                    {n.ai ? "Leave out of search and AI help" : "Use in search and AI help"}
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem
                    icon={ArrowUp}
                    keys="Alt+↑"
                    disabled={!stepMove(tree, n.id, "up")}
                    onSelect={() => void move(n.id, stepMove(tree, n.id, "up"))}
                  >
                    Move up
                  </MenuItem>
                  <MenuItem
                    icon={ArrowDown}
                    keys="Alt+↓"
                    disabled={!stepMove(tree, n.id, "down")}
                    onSelect={() => void move(n.id, stepMove(tree, n.id, "down"))}
                  >
                    Move down
                  </MenuItem>
                  {stepMove(tree, n.id, "in") && (
                    <MenuItem
                      icon={CornerDownRight}
                      keys="Alt+→"
                      onSelect={() => void move(n.id, stepMove(tree, n.id, "in"))}
                    >
                      Make a follow-up of the note above
                    </MenuItem>
                  )}
                  {stepMove(tree, n.id, "out") && (
                    <MenuItem
                      icon={CornerUpLeft}
                      keys="Alt+←"
                      onSelect={() => void move(n.id, stepMove(tree, n.id, "out"))}
                    >
                      Lift out a level
                    </MenuItem>
                  )}
                  <MenuSeparator />
                  <MenuItem icon={Trash2} danger onSelect={() => void remove(node)}>
                    {kids ? "Delete, with its follow-ups" : "Delete"}
                  </MenuItem>
                </Menu>
              )}
            </header>
            {isFolded ? (
              kids > 0 && (
                <p className="muted note-folded-count">
                  {kids === 1 ? "1 follow-up" : `${kids} follow-ups`}
                </p>
              )
            ) : (
              <>
                {n.text.trim() && (
                  <div className="note-text">
                    <Markdown text={n.text} links={[]} bidi />
                  </div>
                )}
                {n.picture && (
                  <p className="note-picture">
                    <img src={imageUrl(n.picture, 320)} alt="" loading="lazy" />
                    <span className="muted">{n.picture.split("/").pop()}</span>
                  </p>
                )}
                <footer className="note-foot">
                  <span className="muted">
                    {when(n.editedAt ?? n.at)}
                    {n.editedAt ? " (edited)" : ""}
                  </span>
                  {!n.ai && (
                    <span className="chip chip-quiet" title="Search and the AI help do not read it">
                      not in search or AI
                    </span>
                  )}
                  <button type="button" className="plain" onClick={() => void copy(n)}>
                    <Copy size={13} aria-hidden="true" /> Copy
                  </button>
                  {!readOnly && canFollowUp(node) && (
                    <button type="button" className="plain" onClick={() => write({ parent: n.id })}>
                      Add a follow-up
                    </button>
                  )}
                </footer>
              </>
            )}
          </article>
        )}
        {(kids > 0 && !isFolded) || addingHere ? (
          <ul className="note-kids" aria-label={`Follow-ups to ${label}`}>
            {!isFolded && node.kids.map(item)}
            {addingHere && (
              <li>
                <NoteForm
                  ai={n.ai}
                  busy={busy}
                  onFull={(start) => full({ parent: n.id }, start)}
                  onSave={(t, x, ai) => void save({ parent: n.id }, t, x, ai)}
                  onCancel={() => setWriting(null)}
                />
              </li>
            )}
          </ul>
        ) : null}
      </li>
    );
  }

  const addingTop = writing && "parent" in writing && writing.parent === null;
  return (
    <aside className="writing-panel notes-panel" aria-label="Private notes">
      <header>
        <h2>Private notes</h2>
        <button type="button" className="quiet" onClick={p.onClose}>
          Close
        </button>
      </header>
      <p className="notes-who">
        <Lock size={14} aria-hidden="true" />
        Only you see these. Not other writers, readers, exports or publish.
      </p>
      {readOnly && p.notes.length > 0 && (
        <p className="muted notes-offline">Notes need a connection to change.</p>
      )}
      {((!readOnly && !addingTop) || p.notes.length > 0) && (
        <p className="notes-add">
          {!readOnly && !addingTop && (
            <ActionButton type="button" className="quiet" onClick={() => write({ parent: null })}>
              Add a note
            </ActionButton>
          )}
          {p.notes.length > 0 && (
            <button type="button" className="plain notes-fold-all" onClick={foldAll}>
              <Icon icon={allFolded ? ChevronsUpDown : ChevronsDownUp} size="sm" />
              {allFolded ? "Expand all" : "Collapse all"}
            </button>
          )}
        </p>
      )}
      {addingTop && (
        <NoteForm
          ai
          busy={busy}
          onFull={(start) => full({ parent: null }, start)}
          onSave={(t, x, ai) => void save({ parent: null }, t, x, ai)}
          onCancel={() => setWriting(null)}
        />
      )}
      {p.notes.length === 0 && !addingTop && (
        <p className="muted notes-empty">
          Things only you see about this entry: picture prompts, plans, secrets the readers mustn't
          know yet.
        </p>
      )}
      <ul className="note-list" ref={list}>
        {tree.map(item)}
      </ul>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </aside>
  );
}

/** Writing a note: its title, its text, and whether search and the AI help read it. */
function NoteForm(p: {
  note?: PrivateNote;
  ai: boolean;
  busy: boolean;
  /** Goes on in the full editor, with what is typed. */
  onFull: (start: NoteText) => void;
  onSave: (title: string, text: string, ai: boolean) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(p.note?.title ?? "");
  const [text, setText] = useState(p.note?.text ?? "");
  const [ai, setAi] = useState(p.ai);
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      p.onCancel();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      p.onSave(title, text, ai);
    }
  };
  return (
    <form
      className="note-form"
      onSubmit={(e) => {
        e.preventDefault();
        p.onSave(title, text, ai);
      }}
    >
      <input
        aria-label="Title"
        dir="auto"
        placeholder="Title (optional)"
        value={title}
        maxLength={200}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={keys}
      />
      <textarea
        aria-label="Note"
        dir="auto"
        placeholder="Write the note (Markdown)"
        value={text}
        rows={5}
        maxLength={20000}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        onKeyDown={keys}
      />
      <label className="note-ai">
        <input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} /> Use in
        search and AI help
      </label>
      <p className="change-actions">
        <ActionButton type="submit" className="primary" disabled={p.busy}>
          Save
        </ActionButton>
        <button type="button" className="plain" onClick={p.onCancel}>
          Cancel
        </button>
        <button type="button" className="plain" onClick={() => p.onFull({ title, text, ai })}>
          Full editor
        </button>
        <span className="muted comment-hint">Ctrl+Enter saves</span>
      </p>
    </form>
  );
}
