import type { EditorView } from "@codemirror/view";
import { NOTE_TEXT_MAX } from "@frontier/schema";
import { ArrowLeft, Lock } from "lucide-react";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, ApiFailure } from "../../api.ts";
import { isFree, useScope, useShortcut } from "../../keys.ts";
import { type BlockStyle, lineStyle } from "../editCommands.ts";
import { CodeEditor } from "../CodeEditor.tsx";
import { useDialogs } from "../Dialogs.tsx";
import { EditToolbar } from "../EditToolbar.tsx";
import { LinkToEntry } from "../LinkToEntry.tsx";
import { useFocusTrap } from "../shell/useFocusTrap.ts";
import { ActionButton } from "../ui/ActionButton.tsx";
import { IconButton } from "../ui/IconButton.tsx";
import { useToast } from "../ui/Toast.tsx";
import {
  draftKey,
  type NoteRequest,
  type NoteText,
  readDraft,
  sameText,
  writeDraft,
} from "./noteEditing.ts";
import "./NoteEditor.css";

const EMPTY: NoteText = { title: "", text: "", ai: true };
const KEEP_MS = 400;

/** On a phone the editor fits what the keyboard leaves of the screen, so its toolbar stays seen. */
function useVisibleHeight(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  useLayoutEffect(() => {
    const el = ref.current;
    const seen = window.visualViewport;
    if (!enabled || !el || !seen) return;
    const fit = () => {
      el.style.top = `${seen.offsetTop}px`;
      el.style.height = `${seen.height}px`;
    };
    fit();
    seen.addEventListener("resize", fit);
    seen.addEventListener("scroll", fit);
    return () => {
      seen.removeEventListener("resize", fit);
      seen.removeEventListener("scroll", fit);
      el.style.removeProperty("top");
      el.style.removeProperty("height");
    };
  }, [ref, enabled]);
}

/**
 * Stage 86: a private note in a full editor, with the entry editor's text and toolbar. On a phone
 * it fills the screen; on a desktop it takes the page's place, beside the notes. Save keeps the
 * note; going back asks first when something changed. Text not saved yet is kept on the device.
 */
export function NoteEditor({
  request,
  phone,
  leaving,
  onClose,
}: {
  request: NoteRequest;
  phone: boolean;
  /** Asked before another note takes this one's place: whether this one may go. */
  leaving: { current: (() => Promise<boolean>) | null };
  onClose: () => void;
}) {
  const { note, parent, path } = request;
  const key = draftKey(request);
  const dialogs = useDialogs();
  const toast = useToast();
  /** The note as it is kept, or an empty one. */
  const [saved] = useState<NoteText>(() =>
    note
      ? { title: note.title, text: note.text, ai: note.ai }
      : { ...EMPTY, ai: request.start?.ai ?? request.ai },
  );
  const [draft] = useState(() => (request.start ? null : readDraft(key)));
  const [restored, setRestored] = useState(draft !== null && !sameText(draft, saved));
  const [now, setNow] = useState<NoteText>(() => request.start ?? draft ?? saved);
  const latest = useRef(now);
  latest.current = now;
  /** Rises to draw the text anew, when it goes back to the kept note. */
  const [fresh, setFresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [table, setTable] = useState(false);
  const [style, setStyle] = useState<BlockStyle>("paragraph");
  const root = useRef<HTMLElement>(null);
  const view = useRef<EditorView | null>(null);
  /** Saved or discarded: nothing is kept on the device any more. */
  const over = useRef(false);

  const keep = useCallback(() => {
    if (over.current) return;
    writeDraft(key, sameText(latest.current, saved) ? null : latest.current);
  }, [key, saved]);
  useEffect(() => {
    const timer = window.setTimeout(keep, KEEP_MS);
    return () => window.clearTimeout(timer);
  }, [now, keep]);
  useEffect(() => {
    // Closing the app, or moving to another page, keeps the last words too.
    window.addEventListener("pagehide", keep);
    return () => {
      window.removeEventListener("pagehide", keep);
      keep();
    };
  }, [keep]);

  function finish() {
    over.current = true;
    writeDraft(key, null);
  }

  async function save(): Promise<boolean> {
    if (busy) return false;
    const { title, text, ai } = latest.current;
    if (text.length > NOTE_TEXT_MAX) {
      const by = (text.length - NOTE_TEXT_MAX).toLocaleString();
      setError(`The note is too long by ${by} characters.`);
      return false;
    }
    const empty = !title.trim() && !text.trim();
    if (note ? sameText(latest.current, saved) : empty) {
      finish();
      return true;
    }
    setBusy(true);
    setError(null);
    try {
      if (note) await api.changeNote(note.id, { title, text, ai });
      else await api.addNote({ path, parent, title, text, ai });
      finish();
      request.onSaved();
      toast({ message: "Note saved." });
      return true;
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "The note could not be kept.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Whether the note may be left: at once when nothing changed, else as the person answers. */
  async function mayLeave(): Promise<boolean> {
    const { title, text } = latest.current;
    if (sameText(latest.current, saved) || (!note && !title.trim() && !text.trim())) {
      finish();
      return true;
    }
    const answer = await dialogs.choose({
      title: "Keep your changes?",
      body: "You changed this note and have not saved it.",
      actions: [
        { id: "save", label: "Save the note" },
        { id: "discard", label: "Discard these changes", danger: true },
      ],
      cancel: "Keep writing",
    });
    if (answer === "save") return save();
    if (answer !== "discard") return false;
    finish();
    return true;
  }
  const mayLeaveNow = useRef(mayLeave);
  mayLeaveNow.current = mayLeave;
  useEffect(() => {
    const ask = () => mayLeaveNow.current();
    leaving.current = ask;
    return () => {
      if (leaving.current === ask) leaving.current = null;
    };
  }, [leaving]);

  const back = () => void mayLeave().then((ok) => ok && onClose());
  const saveAndClose = () => void save().then((ok) => ok && onClose());

  useVisibleHeight(root, phone);
  useFocusTrap(root, phone, back, "none");
  useEffect(() => view.current?.focus(), [fresh]);

  // Over the entry's own editor these keys are the note's: none may publish the entry under it.
  useScope("editor");
  useScope("table");
  useShortcut("editor.save", saveAndClose);
  useShortcut("editor.publish", saveAndClose);
  useShortcut("editor.done", saveAndClose);
  useShortcut("editor.help", () => undefined);
  useShortcut("editor.consult", () => undefined);
  useShortcut("editor.generateImage", () => undefined);

  const onCursor = useCallback((inside: boolean) => {
    setTable(inside);
    if (view.current) setStyle(lineStyle(view.current.state));
  }, []);
  const name = (path.split("/").pop() ?? path).replace(/\.md$/i, "");

  return (
    <section
      ref={root}
      className={`note-editor${phone ? " is-phone" : ""}`}
      {...(phone ? { role: "dialog", "aria-modal": true } : { role: "region" })}
      aria-label={`Private note on ${name}`}
      onKeyDown={(e) => {
        if (!isFree(e.nativeEvent) || linking) return;
        if (e.key === "Escape") {
          e.preventDefault();
          back();
        } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          saveAndClose();
        }
      }}
    >
      <header className="note-editor-bar">
        <IconButton label="Back to the notes" icon={ArrowLeft} onClick={back} />
        <span className="note-editor-name">
          <Lock size={14} aria-hidden="true" />
          <span>Note on {name}</span>
        </span>
        <ActionButton type="button" className="primary" disabled={busy} onClick={saveAndClose}>
          Save
        </ActionButton>
      </header>
      {error && (
        <p className="banner" role="alert">
          {error}
        </p>
      )}
      <div className="note-editor-page">
        {restored && (
          <p className="note-editor-restored" role="status">
            Your unsaved text was brought back.{" "}
            <button
              type="button"
              className="plain"
              onClick={() => {
                setNow(saved);
                setRestored(false);
                setFresh((n) => n + 1);
              }}
            >
              {note ? "Use the saved note" : "Start afresh"}
            </button>
          </p>
        )}
        <input
          className="note-editor-title"
          dir="auto"
          aria-label="Title"
          placeholder="Title (optional)"
          value={now.title}
          maxLength={200}
          onChange={(e) => setNow((n) => ({ ...n, title: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.ctrlKey || e.metaKey) return;
            e.preventDefault();
            view.current?.focus();
          }}
        />
        <label className="note-ai">
          <input
            type="checkbox"
            checked={now.ai}
            onChange={(e) => setNow((n) => ({ ...n, ai: e.target.checked }))}
          />{" "}
          Use in search and AI help
        </label>
        <CodeEditor
          key={fresh}
          initial={now.text}
          onChange={(text) => setNow((n) => ({ ...n, text }))}
          viewRef={view}
          preview
          bidi
          path={path}
          onTable={onCursor}
        />
      </div>
      <EditToolbar
        view={view}
        inTable={table}
        style={style}
        floor={false}
        onLink={() => setLinking(true)}
      />
      {linking && view.current && (
        <LinkToEntry view={view.current} onClose={() => setLinking(false)} />
      )}
    </section>
  );
}
