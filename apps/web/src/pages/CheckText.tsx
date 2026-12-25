import { FileUp, Trash2, X } from "lucide-react";
import { passagesOf, splitFrontmatter, stem } from "@frontier/vault";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, ApiFailure, checkEntryUrl, checkUrl, type LoreCheckSummary } from "../api.ts";
import { useDialogs } from "../components/Dialogs.tsx";
import { EntryPicker } from "../components/EntryPicker.tsx";
import { AskTabs } from "../components/loreCheck/AskTabs.tsx";
import { startRun, useRun } from "../components/loreCheck/runs.ts";
import { ActionButton } from "../components/ui/ActionButton.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { IconButton } from "../components/ui/IconButton.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { Progress } from "../components/ui/Progress.tsx";
import { Link, useNavigate } from "../nav.tsx";
import { projectWork } from "../projectWork.ts";
import { failureOf, useAsync } from "../useAsync.ts";

/** The longest text the server checks at once (`CHECK_LIMITS.textChars`). */
const MOST = 90_000;

/** Check a text (stage 77): a box for a text, a file or an entry, and the checks made before. */
export function CheckTextPage() {
  const list = useAsync(() => api.loreChecks(), "lore-checks");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const path = params.get("entry");
  const [text, setText] = useState("");
  /** The name of the file the text came from. */
  const [title, setTitle] = useState("");
  const [entry, setEntry] = useState<{ path: string; text: string } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<{ reason: string; href?: string | undefined } | null>(
    null,
  );
  const file = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (path === null) return;
    let live = true;
    api.entry(path).then(
      (e) => live && setEntry({ path, text: splitFrontmatter(e.text).body.trim() }),
      (err: unknown) =>
        live &&
        setProblem({
          reason: err instanceof ApiFailure ? err.message : "The entry could not be opened.",
        }),
    );
    return () => {
      live = false;
    };
  }, [path]);
  useEffect(() => {
    if (choosing) picker.current?.querySelector("input")?.focus();
  }, [choosing]);

  const chosen = path !== null && entry?.path === path ? entry : null;
  const shown = path === null ? text : (chosen?.text ?? "");
  const ready = list.state === "ready" && list.value.ready;
  const passages = shown.trim() === "" ? 0 : passagesOf(shown).length;
  const tooLong = shown.length > MOST;
  const locked = !ready || starting || passages === 0 || tooLong;

  async function open(picked: File | undefined) {
    if (!picked) return;
    setProblem(null);
    // Four bytes at most for a character: past that it cannot be short enough.
    if (picked.size > MOST * 4) {
      setProblem({ reason: "This file is too long to check at once. Try a chapter of it." });
      return;
    }
    try {
      setText(await picked.text());
      setTitle(picked.name.replace(/\.[^.]+$/, ""));
      if (path !== null) navigate(checkUrl(), { replace: true });
    } catch {
      setProblem({ reason: "The file could not be read." });
    }
  }

  async function check(e?: FormEvent) {
    e?.preventDefault();
    if (locked) return;
    setStarting(true);
    setProblem(null);
    const work = projectWork();
    try {
      const { check } = await work.api.makeLoreCheck(
        path !== null ? { path } : { text, ...(title ? { title: title.slice(0, 120) } : {}) },
      );
      if (!work.open()) return;
      void startRun(check.id);
      navigate(checkUrl(check.id));
    } catch (err) {
      setStarting(false);
      setProblem(
        err instanceof ApiFailure
          ? { reason: err.message, href: err.href }
          : { reason: "The check could not be started." },
      );
    }
  }

  return (
    <article className="entry wide ask">
      <header className="entry-head">
        <h1>Ask the lore</h1>
        <AskTabs />
        <p className="muted lede">
          Finds where a text disagrees with your published entries, and shows the line it disagrees
          with. Nothing in the library changes.
        </p>
      </header>

      {list.state === "ready" && !list.value.ready && (
        <div className="check-note">
          <h2>Checking needs an AI model</h2>
          <p>Choose a model for lore conversations once, and it works here too.</p>
          <Link className="check-go" to="/settings/ai/models/conversation">
            Open Settings
          </Link>
        </div>
      )}

      <form className="ask-box" onSubmit={(e) => void check(e)}>
        {path !== null && (
          <p className="check-entry">
            <span>
              Checking the entry <strong>{stem(path)}</strong> against the others
            </span>
            <IconButton
              label="Check another text instead"
              icon={X}
              size="sm"
              onClick={() => {
                setProblem(null);
                navigate(checkUrl(), { replace: true });
              }}
            />
          </p>
        )}
        <label className="field">
          <span>{path === null ? "Your text" : "The entry's text"}</span>
          <textarea
            className="check-box"
            rows={9}
            value={shown}
            readOnly={path !== null}
            placeholder={path === null ? "Paste a chapter, a scene, session notes…" : "Opening…"}
            onChange={(e) => {
              setText(e.target.value);
              if (e.target.value === "") setTitle("");
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
              e.preventDefault();
              void check();
            }}
          />
        </label>
        <div className="check-start">
          <input
            ref={file}
            type="file"
            hidden
            accept=".txt,.md,.markdown,text/plain,text/markdown"
            aria-label="A text file to check"
            onChange={(e) => {
              void open(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="quiet check-with-icon"
            onClick={() => file.current?.click()}
          >
            <Icon icon={FileUp} size="sm" /> Open a file
          </button>
          <button
            type="button"
            className="quiet"
            aria-expanded={choosing}
            onClick={() => setChoosing((c) => !c)}
          >
            Choose an entry
          </button>
          <span className="muted check-size" aria-live="polite">
            {tooLong
              ? "Too long to check at once. Check it a chapter at a time."
              : passages > 0
                ? `${passages} ${passages === 1 ? "passage" : "passages"} to check`
                : ""}
          </span>
          <ActionButton type="submit" className="primary check-submit" disabled={locked}>
            {starting ? "Starting…" : "Check"}
          </ActionButton>
        </div>
        {choosing && (
          <div ref={picker}>
            <EntryPicker
              onPick={(picked) => {
                setChoosing(false);
                setProblem(null);
                navigate(checkEntryUrl(picked), { replace: true });
              }}
            />
          </div>
        )}
      </form>
      {problem && <Problem reason={problem.reason} href={problem.href} />}

      {list.state === "ready" && list.value.checks.length > 0 && (
        <section>
          <h2>Checks</h2>
          <ul className="check-history">
            {list.value.checks.map((c) => (
              <Past key={c.id} check={c} onDeleted={list.retry} />
            ))}
          </ul>
        </section>
      )}
      {list.reloading && <Progress />}
      {failureOf(list) && <Problem reason={failureOf(list)!.message} onRetry={list.retry} />}
    </article>
  );
}

function Past({ check: c, onDeleted }: { check: LoreCheckSummary; onDeleted: () => void }) {
  const run = useRun(c.id);
  const dialogs = useDialogs();
  const working = run?.state === "working";
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    const ok = await dialogs.confirm({
      title: "Delete this check?",
      body: `The findings${c.path ? "" : " and the text kept with them"} are removed. The library is not touched.`,
      action: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteLoreCheck(c.id);
      onDeleted();
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "The check could not be deleted.");
    }
  }

  return (
    <li>
      <Link to={checkUrl(c.id)}>{c.title}</Link>
      <span className="muted">
        {working
          ? "Checking…"
          : c.left > 0
            ? "Not finished"
            : c.open > 0
              ? `${c.open} to look at`
              : c.clashes > 0
                ? "All looked at"
                : "Nothing contradicts"}
        {" · "}
        {new Date(c.at).toLocaleDateString()}
      </span>
      {!working && (
        <IconButton
          label={`Delete the check of ${c.title}`}
          icon={Trash2}
          size="sm"
          onClick={() => void remove()}
        />
      )}
      {error && <Problem reason={error} />}
    </li>
  );
}
