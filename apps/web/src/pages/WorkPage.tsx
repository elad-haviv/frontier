import type { EditorView } from "@codemirror/view";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  List,
  PanelRight,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  LEDGER_ANSWER_NAMES,
  LEDGER_ANSWERS,
  LEDGER_KIND_NAMES,
  type LedgerAnswer,
  type LedgerRow,
  type MarginEntry,
  PART_STATUSES,
  type PartStatus,
  STANDING_MEANS,
  STANDING_NAMES,
  type Work,
  WORK_STANDINGS,
  type WorkPart,
  type WorkStanding,
} from "@frontier/schema";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { api, ApiFailure, entryUrl, historyUrl, studioUrl } from "../api.ts";
import { CodeEditor } from "../components/CodeEditor.tsx";
import { useDialogs } from "../components/Dialogs.tsx";
import { ActionButton } from "../components/ui/ActionButton.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { IconButton } from "../components/ui/IconButton.tsx";
import { Loading } from "../components/ui/Loading.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { Link, Navigate, useNavigate } from "../nav.tsx";
import { StandingChip } from "./Studio.tsx";
import "./Studio.css";

const STATUS_NAMES: Record<PartStatus, string> = {
  sketch: "Sketch",
  draft: "Draft",
  final: "Final",
};
const day = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const said = (err: unknown, otherwise: string) =>
  err instanceof ApiFailure ? err.message : otherwise;
/** A quote from an entry without its link marks: `[[a/b|c]]` reads "c", `[[a/b]]` reads "b". */
const plain = (quote: string) =>
  quote.replace(/\[\[([^\]]*)\]\]/g, (_, inside: string) =>
    (inside.split("|").pop() ?? "").split("/").pop()!.replace(/\.md$/, ""),
  );
const nameOf = (p: WorkPart, i: number) => p.title || `Part ${i + 1}`;

type Tab = "lore" | "ledger";
type Saving = "saved" | "saving" | "failed";

/**
 * A work in Studio (stage 81): its parts in an outline, the page in the middle, and a margin with
 * the lore the part names and the work's ledger.
 */
export function WorkPage() {
  const { work: workId = "", part: partId } = useParams();
  const navigate = useNavigate();
  const dialogs = useDialogs();
  const [work, setWork] = useState<Work | null>(null);
  const [part, setPart] = useState<{ id: string; text: string } | null>(null);
  const [lore, setLore] = useState<MarginEntry[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("lore");
  const [margin, setMargin] = useState(false);
  const [outline, setOutline] = useState(false);
  const [saving, setSaving] = useState<Saving>("saved");
  const [reading, setReading] = useState<{ done: number; passages: number } | null>(null);
  const view = useRef<EditorView | null>(null);
  const pending = useRef<{ part: string; text: string; timer: number } | null>(null);
  const stop = useRef<AbortController | null>(null);

  /** Sends what was typed and not saved yet. */
  const flush = useCallback(async () => {
    const p = pending.current;
    if (!p) return;
    window.clearTimeout(p.timer);
    pending.current = null;
    try {
      const r = await api.changeWorkPart(workId, p.part, { text: p.text });
      setWork(r.work);
      setLore((had) => (pending.current ? had : r.lore));
      setSaving(pending.current ? "saving" : "saved");
    } catch {
      // Kept to try again with the next change, so nothing typed is lost.
      pending.current ??= { ...p, timer: 0 };
      setSaving("failed");
    }
  }, [workId]);

  useEffect(() => {
    let live = true;
    setFailed(null);
    if (!partId) {
      api.work(workId).then(
        (r) => live && setWork(r.work),
        (err: unknown) => live && setFailed(said(err, "The work could not be opened.")),
      );
      return () => {
        live = false;
      };
    }
    setPart(null);
    void flush().then(() =>
      api.workPart(workId, partId).then(
        (r) => {
          if (!live) return;
          setWork(r.work);
          setPart({ id: r.part.id, text: r.text });
          setLore(r.lore);
          setSaving("saved");
        },
        (err: unknown) => live && setFailed(said(err, "The part could not be opened.")),
      ),
    );
    return () => {
      live = false;
    };
  }, [workId, partId, flush]);

  // What was typed is sent when the page is left.
  useEffect(
    () => () => {
      void flush();
      stop.current?.abort();
    },
    [flush],
  );

  const act = async (what: () => Promise<{ work: Work }>, otherwise: string) => {
    setProblem(null);
    try {
      setWork((await what()).work);
    } catch (err) {
      setProblem(said(err, otherwise));
    }
  };

  if (failed) {
    return (
      <article className="entry wide">
        <h1>Studio</h1>
        <Problem reason={failed} />
        <Link to={studioUrl()}>Back to Studio</Link>
      </article>
    );
  }
  if (!work) return <Loading label="Opening the work" className="pad" />;
  if (!partId || !work.parts.some((p) => p.id === partId)) {
    return <Navigate to={studioUrl(work.id, work.parts[0]!.id)} replace />;
  }
  const at = work.parts.findIndex((p) => p.id === partId);
  const current = work.parts[at]!;
  const rows = work.ledger.filter((r) => r.part === partId || r.part === null);
  const open = rows.filter((r) => r.answer === null).length;
  const changed = lore.filter((l) => l.changed).length;

  const typed = (text: string) => {
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = { part: partId, text, timer: window.setTimeout(() => void flush(), 900) };
    setSaving("saving");
  };

  async function addPart() {
    setProblem(null);
    try {
      const r = await api.addWorkPart(work!.id, { after: partId! });
      setWork(r.work);
      navigate(studioUrl(work!.id, r.part.id));
    } catch (err) {
      setProblem(said(err, "The part could not be added."));
    }
  }

  async function removePart() {
    const ok = await dialogs.confirm({
      title: `Delete ${nameOf(current, at)}?`,
      body: "Its text and the ledger rows pinned to it are removed. This cannot be undone.",
      action: "Delete",
      danger: true,
    });
    if (!ok) return;
    pending.current = null;
    await act(() => api.deleteWorkPart(work!.id, partId!), "The part could not be deleted.");
  }

  const move = (by: -1 | 1) => {
    const others = work.parts.filter((p) => p.id !== partId);
    const before = others[at + (by === 1 ? 1 : -1)]?.id ?? null;
    if (by === -1 && at === 0) return;
    if (by === 1 && at === work.parts.length - 1) return;
    void act(() => api.changeWorkPart(work.id, partId, { before }), "The part could not be moved.");
  };

  async function read() {
    await flush();
    setProblem(null);
    setTab("ledger");
    setMargin(true);
    stop.current = new AbortController();
    setReading({ done: 0, passages: 0 });
    try {
      const r = await api.readWorkPart(work!.id, partId!, setReading, stop.current.signal);
      setWork(r.work);
    } catch (err) {
      if (!stop.current.signal.aborted) setProblem(said(err, "The part could not be read."));
    } finally {
      setReading(null);
    }
  }

  /** Shows a ledger row's words in the page. */
  const find = (row: LedgerRow) => {
    const v = view.current;
    if (!v || !row.anchor) return;
    const text = v.state.doc.toString();
    let from = text.indexOf(row.anchor, Math.max(0, row.at - 200));
    if (from === -1) from = text.indexOf(row.anchor);
    if (from === -1) return;
    v.dispatch({
      selection: { anchor: from, head: from + row.anchor.length },
      scrollIntoView: true,
    });
    v.focus();
    setMargin(false);
  };

  return (
    <div
      className={`st-work${margin ? " st-margin-open" : ""}${outline ? " st-outline-open" : ""}`}
    >
      <header className="st-head">
        <IconButton
          label="Outline"
          icon={List}
          className="st-only-small"
          onClick={() => setOutline((o) => !o)}
        />
        <p className="st-crumb">
          <Link to={studioUrl()} className="st-room">
            Studio
          </Link>
          <span className="st-path"> › {work.title} › </span>
          <b>{nameOf(current, at)}</b>
        </p>
        <span className={`st-saving st-${saving}`} aria-live="polite">
          {saving === "saving" ? "Saving…" : saving === "failed" ? "Not saved" : "Saved"}
        </span>
        <span className="st-only-large">
          <StandingChip standing={work.standing} />
        </span>
        <ActionButton
          type="button"
          className="st-spark"
          aria-label="Read for continuity"
          disabled={reading !== null}
          onClick={() => void read()}
        >
          <Icon icon={Sparkles} size="sm" />
          <span className="st-only-large">Read for continuity</span>
        </ActionButton>
        <IconButton
          label="Margin"
          icon={PanelRight}
          className="st-only-sheet"
          onClick={() => setMargin((m) => !m)}
        />
      </header>

      <div className="st-body">
        <nav className="st-outline" aria-label={`Parts of ${work.title}`}>
          <p className="st-outline-title">
            <Link to={studioUrl()} aria-label="Back to Studio">
              <Icon icon={ChevronLeft} size="sm" />
            </Link>
            <span>{work.title}</span>
          </p>
          <ol>
            {work.parts.map((p, i) => (
              <li key={p.id}>
                <Link
                  to={studioUrl(work.id, p.id)}
                  className={p.id === partId ? "on" : ""}
                  aria-current={p.id === partId ? "page" : undefined}
                  onClick={() => setOutline(false)}
                >
                  <i className={`st-dot st-dot-${p.status}`} title={STATUS_NAMES[p.status]} />
                  <span>{nameOf(p, i)}</span>
                  {work.ledger.some((r) => r.part === p.id && r.answer === null) && (
                    <small>
                      {work.ledger.filter((r) => r.part === p.id && r.answer === null).length}
                    </small>
                  )}
                </Link>
              </li>
            ))}
          </ol>
          <div className="st-outline-tools">
            <button type="button" className="quiet" onClick={() => void addPart()}>
              <Icon icon={Plus} size="sm" /> Add a part
            </button>
            <IconButton
              label="Move this part up"
              icon={ArrowUp}
              size="sm"
              disabled={at === 0}
              onClick={() => move(-1)}
            />
            <IconButton
              label="Move this part down"
              icon={ArrowDown}
              size="sm"
              disabled={at === work.parts.length - 1}
              onClick={() => move(1)}
            />
            <IconButton
              label="Delete this part"
              icon={Trash2}
              size="sm"
              disabled={work.parts.length === 1}
              disabledReason="A work keeps at least one part."
              onClick={() => void removePart()}
            />
          </div>
          <p className="muted st-legend">
            ● final · ◐ draft · ○ sketch
            {work.from && (
              <>
                <br />
                Brought in from {work.from.split("/")[0]}
              </>
            )}
          </p>
        </nav>

        <section className="st-page" aria-label="The page">
          <div className="st-paper">
            <PartHead
              key={current.id}
              part={current}
              onChange={(change) =>
                void act(
                  () => api.changeWorkPart(work.id, partId, change),
                  "The part could not be changed.",
                )
              }
            />
            {problem && <Problem reason={problem} />}
            {part?.id === partId ? (
              <CodeEditor
                key={part.id}
                initial={part.text}
                preview
                viewRef={view}
                onChange={typed}
              />
            ) : (
              <Loading label="Opening the part" />
            )}
          </div>
        </section>

        <aside className="st-margin" aria-label="Margin">
          <div className="st-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "lore"}
              onClick={() => setTab("lore")}
            >
              Lore {changed > 0 && <b>{changed}</b>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "ledger"}
              onClick={() => setTab("ledger")}
            >
              Ledger {open > 0 && <b>{open}</b>}
            </button>
            <IconButton
              label="Close the margin"
              icon={X}
              className="st-only-sheet"
              onClick={() => setMargin(false)}
            />
          </div>
          <div className="st-margin-scroll">
            {tab === "lore" ? (
              <LoreTab
                lore={lore}
                onFine={async (path) => {
                  try {
                    const r = await api.workPartFine(work.id, partId, path);
                    setWork(r.work);
                    setLore(r.lore);
                  } catch (err) {
                    setProblem(said(err, "That could not be kept."));
                  }
                }}
              />
            ) : (
              <LedgerTab
                work={work}
                rows={rows}
                part={partId}
                reading={reading}
                onStop={() => stop.current?.abort()}
                onRead={() => void read()}
                onFind={find}
                onWork={setWork}
                onProblem={setProblem}
              />
            )}
          </div>
        </aside>
        <button type="button" className="st-fab" onClick={() => setMargin(true)}>
          <Icon icon={PanelRight} size="sm" /> Margin{" "}
          {open + changed > 0 && <b>{open + changed}</b>}
        </button>
      </div>
    </div>
  );
}

/** The part's title and state, above its text. */
function PartHead({
  part,
  onChange,
}: {
  part: WorkPart;
  onChange: (change: { title?: string; status?: PartStatus }) => void;
}) {
  const [title, setTitle] = useState(part.title);
  return (
    <div className="st-part-head">
      <input
        className="st-part-title"
        value={title}
        maxLength={200}
        placeholder="Untitled"
        aria-label="Title of this part"
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => title.trim() !== part.title && onChange({ title })}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <p className="muted st-part-facts">
        <select
          value={part.status}
          aria-label="State of this part"
          onChange={(e) => onChange({ status: e.target.value as PartStatus })}
        >
          {PART_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_NAMES[s]}
            </option>
          ))}
        </select>
        <span>
          {part.words.toLocaleString("en")} {part.words === 1 ? "word" : "words"}
        </span>
      </p>
    </div>
  );
}

/** The entries this part names, quoted, each as it stood when the part was written. */
function LoreTab({
  lore,
  onFine,
}: {
  lore: MarginEntry[];
  onFine: (path: string) => Promise<void>;
}) {
  if (lore.length === 0) {
    return (
      <p className="muted st-empty">
        Entries this part names will show here, quoted. Write a name as the lore has it; no links
        are needed.
      </p>
    );
  }
  return (
    <>
      <p className="muted st-note">Named in this part. Read only.</p>
      {lore.map((l) => (
        <div key={l.path} className="st-card st-lore-card">
          <h3>
            <Link to={entryUrl(l.path)}>{l.title}</Link>
            <span className="st-chip st-canon">Canon</span>
            {l.changed && <span className="st-chip st-changed">Changed since you wrote this</span>}
          </h3>
          <p className="muted st-card-facts">
            {l.type ? `${l.type[0]!.toUpperCase()}${l.type.slice(1)} · ` : ""}
            {l.changed && l.changedAt
              ? `you wrote against ${day(l.at)} · published again ${day(l.changedAt)}`
              : `as it stood ${day(l.at)}`}
          </p>
          {l.quote && <blockquote>{l.quote}</blockquote>}
          {l.changed && (
            <p className="st-row">
              <Link to={historyUrl(l.path)} className="button">
                Show what changed
              </Link>
              <button type="button" onClick={() => void onFine(l.path)}>
                Still fine
              </button>
            </p>
          )}
        </div>
      ))}
    </>
  );
}

/** The work's ledger: what clashes with the lore or is new here, and what the author ruled. */
function LedgerTab({
  work,
  rows,
  part,
  reading,
  onStop,
  onRead,
  onFind,
  onWork,
  onProblem,
}: {
  work: Work;
  rows: LedgerRow[];
  part: string;
  reading: { done: number; passages: number } | null;
  onStop: () => void;
  onRead: () => void;
  onFind: (row: LedgerRow) => void;
  onWork: (work: Work) => void;
  onProblem: (reason: string | null) => void;
}) {
  const [note, setNote] = useState("");
  const [avoid, setAvoid] = useState("");
  const [noted, setNoted] = useState<string | null>(null);

  const run = async (what: () => Promise<{ work: Work }>, otherwise: string) => {
    onProblem(null);
    try {
      onWork((await what()).work);
    } catch (err) {
      onProblem(said(err, otherwise));
    }
  };

  async function answer(row: LedgerRow, a: LedgerAnswer) {
    onProblem(null);
    try {
      const r = await api.changeLedgerRow(work.id, row.id, { answer: row.answer === a ? null : a });
      onWork(r.work);
      setNoted(r.noted ? row.id : null);
    } catch (err) {
      onProblem(said(err, "The row could not be answered."));
    }
  }

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (note.trim() === "") return;
    void run(
      () => api.addLedgerRow(work.id, { part, comment: note }),
      "The note could not be kept.",
    );
    setNote("");
  };
  const addAvoid = (e: FormEvent) => {
    e.preventDefault();
    if (avoid.trim() === "") return;
    void run(
      () => api.changeWork(work.id, { avoid: [...work.avoid, avoid.trim()] }),
      "That could not be kept.",
    );
    setAvoid("");
  };
  const answers = LEDGER_ANSWERS.filter((a) => a !== "propose" || work.standing !== "outside");

  return (
    <>
      <label className="st-standing-pick">
        <b>Standing</b>
        <select
          value={work.standing}
          onChange={(e) =>
            void run(
              () => api.changeWork(work.id, { standing: e.target.value as WorkStanding }),
              "The standing could not be changed.",
            )
          }
        >
          {WORK_STANDINGS.map((k) => (
            <option key={k} value={k}>
              {STANDING_NAMES[k]}
            </option>
          ))}
        </select>
        <span className="muted">{STANDING_MEANS[work.standing]}</span>
      </label>
      <div className="st-avoid">
        <b>Avoid in this work</b>
        {work.avoid.length === 0 && <span className="muted"> Nothing yet.</span>}
        <ul>
          {work.avoid.map((a, i) => (
            <li key={`${i}${a}`}>
              {a}
              <IconButton
                label={`Remove "${a}"`}
                icon={X}
                size="sm"
                onClick={() =>
                  void run(
                    () => api.changeWork(work.id, { avoid: work.avoid.filter((_, j) => j !== i) }),
                    "That could not be removed.",
                  )
                }
              />
            </li>
          ))}
        </ul>
        <form onSubmit={addAvoid}>
          <input
            value={avoid}
            maxLength={300}
            placeholder="Something to keep out…"
            aria-label="Something to avoid in this work"
            onChange={(e) => setAvoid(e.target.value)}
          />
        </form>
      </div>

      {reading ? (
        <div className="st-card" role="status">
          <p>
            Reading this part against the lore…{" "}
            {reading.passages > 0 && `${reading.done} of ${reading.passages} passages`}
          </p>
          <progress max={Math.max(1, reading.passages)} value={reading.done} />
          <p className="muted st-card-facts">Keep Frontier open while it reads.</p>
          <button type="button" onClick={onStop}>
            Stop
          </button>
        </div>
      ) : (
        rows.length === 0 && (
          <p className="muted st-empty">
            Nothing in the ledger for this part. A continuity read lists what clashes with the lore
            and what is new here. It decides nothing.
          </p>
        )
      )}

      {rows.map((r) => (
        <div key={r.id} className={`st-card st-ledger-row${r.answer ? " st-answered" : ""}`}>
          <p className={`st-kind st-kind-${r.kind}`}>
            {r.answer ? `Answered: ${LEDGER_ANSWER_NAMES[r.answer]}` : LEDGER_KIND_NAMES[r.kind]}
            {r.from === "notes" && " · from your notes"}
          </p>
          {r.anchor && (
            <blockquote className="st-yours">
              <small>This part</small>
              <button type="button" className="st-anchor" onClick={() => onFind(r)}>
                {r.anchor}
              </button>
            </blockquote>
          )}
          {r.source && (
            <blockquote>
              <small>
                <Link to={entryUrl(r.source.path)}>{r.source.title}</Link>, as published
              </small>
              {plain(r.source.quote)}
            </blockquote>
          )}
          {r.comment && <p className="st-comment">{r.comment}</p>}
          <p className="st-row">
            {answers.map((a) => (
              <button
                key={a}
                type="button"
                aria-pressed={r.answer === a}
                onClick={() => void answer(r, a)}
              >
                {LEDGER_ANSWER_NAMES[a]}
              </button>
            ))}
            <IconButton
              label="Drop this row"
              icon={Trash2}
              size="sm"
              onClick={() =>
                void run(() => api.deleteLedgerRow(work.id, r.id), "The row could not be dropped.")
              }
            />
          </p>
          {noted === r.id && r.source && (
            <p className="muted st-card-facts">
              Left as your private note on{" "}
              <Link to={entryUrl(r.source.path)}>{r.source.title}</Link>. The entry itself is not
              changed.
            </p>
          )}
          {r.answer === "author" && (
            <p className="muted st-card-facts">
              Kept as this author's account. The next read stays quiet about it.
            </p>
          )}
        </div>
      ))}

      <form className="st-add-note" onSubmit={add}>
        <input
          value={note}
          maxLength={2000}
          placeholder="Add a note to the ledger…"
          aria-label="A note for the ledger"
          onChange={(e) => setNote(e.target.value)}
        />
        <button type="submit" disabled={note.trim() === ""}>
          Add
        </button>
      </form>
      {!reading && (
        <p className="st-read-again">
          <ActionButton type="button" className="quiet" onClick={onRead}>
            <Icon icon={Sparkles} size="sm" /> Read this part for continuity
          </ActionButton>
        </p>
      )}
    </>
  );
}
