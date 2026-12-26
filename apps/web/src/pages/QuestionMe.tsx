import { Trash2, X } from "lucide-react";
import {
  QUESTION_COUNTS,
  type QuestionSessionSummary,
  type QuestionSubject,
} from "@frontier/schema";
import { stem } from "@frontier/vault";
import { type FormEvent, useId, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, ApiFailure, questionUrl } from "../api.ts";
import { useDialogs } from "../components/Dialogs.tsx";
import { EntryPicker } from "../components/EntryPicker.tsx";
import { AskTabs } from "../components/loreCheck/AskTabs.tsx";
import { day } from "../components/questioning/words.ts";
import { eachFolder } from "../components/tree/model.ts";
import { ActionButton } from "../components/ui/ActionButton.tsx";
import { Combobox, type ComboboxOption } from "../components/ui/Combobox.tsx";
import { IconButton } from "../components/ui/IconButton.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { Progress } from "../components/ui/Progress.tsx";
import { Link, useNavigate } from "../nav.tsx";
import { projectWork } from "../projectWork.ts";
import { failureOf, useAsync } from "../useAsync.ts";
import "../components/questioning/Questioning.css";

type About = "working" | "folder" | "entry" | "riskiest";
const ABOUT: { value: About; label: string }[] = [
  { value: "working", label: "What I’m working on" },
  { value: "folder", label: "A folder" },
  { value: "entry", label: "One entry" },
  { value: "riskiest", label: "Where it’s riskiest" },
];

/**
 * Question me (stage 80): the third tab of Ask. Pick what to be asked about and how long, and the
 * sessions held before. The session itself is `Questioning.tsx`.
 */
export function QuestionMePage() {
  const list = useAsync(() => api.questions(), "lore-questions");
  const tree = useAsync(() => api.tree(), "question-folders");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const from = params.get("entry");
  const [about, setAbout] = useState<About>(from ? "entry" : "working");
  const [folder, setFolder] = useState("");
  const [entry, setEntry] = useState<string | null>(from);
  const [count, setCount] = useState<number>(8);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<{ reason: string; href?: string | undefined } | null>(
    null,
  );
  const folderLabel = useId();

  const folders = useMemo<ComboboxOption[]>(
    () => [
      { value: "", label: "The whole library" },
      ...(tree.state === "ready"
        ? eachFolder(tree.value).map((f) => ({ value: f.path, label: f.path }))
        : []),
    ],
    [tree],
  );
  const ready = list.state === "ready" && list.value.ready;
  const pins = list.state === "ready" ? list.value.pins : null;
  const subject: QuestionSubject | null =
    about === "working"
      ? pins === 0
        ? null
        : { kind: "working" }
      : about === "folder"
        ? { kind: "folder", folder }
        : about === "entry"
          ? entry
            ? { kind: "entry", path: entry }
            : null
          : { kind: "riskiest" };
  const locked = !ready || starting || subject === null;

  async function start(e?: FormEvent) {
    e?.preventDefault();
    if (locked || !subject) return;
    setStarting(true);
    setProblem(null);
    const work = projectWork();
    try {
      const { session } = await work.api.makeQuestions(subject, count);
      if (work.open()) navigate(questionUrl(session.id));
    } catch (err) {
      setStarting(false);
      setProblem(
        err instanceof ApiFailure
          ? { reason: err.message, href: err.href }
          : { reason: "The session could not be started." },
      );
    }
  }

  const coverage = list.state === "ready" ? list.value.coverage : null;
  return (
    <article className="entry wide ask">
      <header className="entry-head">
        <h1>Ask the lore</h1>
        <AskTabs />
        <p className="muted lede">
          Questions you about your own entries, a rung harder each time, to find where you have lost
          track of them. Your entries are what is examined, not you: there is no score, and nothing
          in the library changes.
        </p>
      </header>

      {list.state === "ready" && !list.value.ready && (
        <div className="check-note">
          <h2>Questioning needs an AI model</h2>
          <p>Choose a model for lore conversations once, and it works here too.</p>
          <Link className="check-go" to="/settings/ai/models/conversation">
            Open Settings
          </Link>
        </div>
      )}

      <form onSubmit={(e) => void start(e)}>
        <span className="qm-label" id="qm-about">
          About
        </span>
        <div className="qm-pick" role="group" aria-labelledby="qm-about">
          {ABOUT.map((a) => (
            <button
              key={a.value}
              type="button"
              aria-pressed={about === a.value}
              onClick={() => {
                setAbout(a.value);
                setProblem(null);
              }}
            >
              {a.label}
            </button>
          ))}
        </div>
        {about === "working" && (
          <p className="qm-about">
            {pins === 0
              ? "Nothing is pinned as what you are working on. Pin entries on Home, or pick another subject."
              : `Your pinned entries${pins ? ` (${pins})` : ""} and the entries around them.`}
          </p>
        )}
        {about === "folder" && (
          <div className="qm-choose">
            <span id={folderLabel} className="sr-only">
              The folder to be asked about
            </span>
            <Combobox
              labelledBy={folderLabel}
              options={folders}
              value={folder}
              onChange={setFolder}
              findLabel="Find a folder"
            />
            <p className="qm-about">Up to 14 of its entries are read, the most leaned-on first.</p>
          </div>
        )}
        {about === "entry" &&
          (entry ? (
            <p className="qm-chosen">
              <span>
                <strong>{stem(entry)}</strong> and the entries around it
              </span>
              <IconButton
                label="Choose another entry"
                icon={X}
                size="sm"
                onClick={() => setEntry(null)}
              />
            </p>
          ) : (
            <div className="qm-choose">
              <EntryPicker onPick={(path) => setEntry(path)} />
            </div>
          ))}
        {about === "riskiest" && (
          <p className="qm-about">
            The entries an AI session made or changed and you have not saved since, the ones most
            leaned on first. A few of the others are asked about too.
          </p>
        )}

        <span className="qm-label" id="qm-length">
          Length
        </span>
        <div className="qm-pick" role="group" aria-labelledby="qm-length">
          {QUESTION_COUNTS.map((n) => (
            <button key={n} type="button" aria-pressed={count === n} onClick={() => setCount(n)}>
              {n} questions
            </button>
          ))}
        </div>
        <div className="qm-start">
          <ActionButton type="submit" className="primary" disabled={locked}>
            {starting ? "Starting…" : "Start"}
          </ActionButton>
          <span className="muted">Frontier reads the entries first. It takes a minute or two.</span>
        </div>
      </form>
      {problem && <Problem reason={problem.reason} href={problem.href} />}

      {list.state === "ready" && list.value.sessions.length > 0 && (
        <section>
          <h2>Sessions</h2>
          <ul className="check-history">
            {list.value.sessions.map((s) => (
              <Past key={s.id} session={s} onDeleted={list.retry} />
            ))}
          </ul>
        </section>
      )}
      {coverage && coverage.lines > 0 && (
        <p className="qm-kept">
          {coverage.lines} {coverage.lines === 1 ? "line" : "lines"} asked so far, in{" "}
          {coverage.entries} of about {coverage.of} entries.
        </p>
      )}
      {list.reloading && <Progress />}
      {failureOf(list) && <Problem reason={failureOf(list)!.message} onRetry={list.retry} />}
    </article>
  );
}

function Past({
  session: s,
  onDeleted,
}: {
  session: QuestionSessionSummary;
  onDeleted: () => void;
}) {
  const dialogs = useDialogs();
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    const ok = await dialogs.confirm({
      title: "Delete this session?",
      body: "Its questions and notes are removed. Your marks, your rulings and the library stay.",
      action: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteQuestions(s.id);
      onDeleted();
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "The session could not be deleted.");
    }
  }

  return (
    <li>
      <Link to={questionUrl(s.id)}>{s.title}</Link>
      <span className="muted">
        {s.state === "done"
          ? `${s.answered} answered · Notes`
          : `${s.answered} of ${s.count} answered · Continue`}
      </span>
      <span className="muted">{day(s.at)}</span>
      <IconButton
        label={`Delete the session on ${s.title}`}
        icon={Trash2}
        size="sm"
        onClick={() => void remove()}
      />
      {error && <span className="field-error">{error}</span>}
    </li>
  );
}
