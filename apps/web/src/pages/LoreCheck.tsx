import { ArrowLeft, Check, Circle, Copy, RotateCw, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import {
  api,
  ApiFailure,
  askUrl,
  checkUrl,
  entryUrl,
  type LoreCheck,
  type LoreCheckAnswer,
  type LoreCheckFinding,
  type LoreCheckProgress,
} from "../api.ts";
import { useCopyText } from "../components/CopyText.tsx";
import { useDialogs } from "../components/Dialogs.tsx";
import {
  drawn,
  KIND_WORDS,
  readable,
  sentenceAround,
  type Tab,
  tabOf,
} from "../components/loreCheck/model.ts";
import { startRun, stopRun, useRun } from "../components/loreCheck/runs.ts";
import { useCanWrite } from "../components/projectContext.ts";
import { useRefresh, usePhone } from "../components/Shell.tsx";
import { ActionButton } from "../components/ui/ActionButton.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { IconButton, IconLink } from "../components/ui/IconButton.tsx";
import { Loading } from "../components/ui/Loading.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { useToast } from "../components/ui/Toast.tsx";
import { Link, useNavigate } from "../nav.tsx";
import "../components/loreCheck/LoreCheck.css";

/** One check of a text (stage 77): at work, or the text with what was found marked in it. */
export function LoreCheckPage() {
  const { id } = useParams() as { id: string };
  return <OneCheck key={id} id={id} />;
}

function OneCheck({ id }: { id: string }) {
  const run = useRun(id);
  const working = run?.state === "working";
  const [answer, setAnswer] = useState<LoreCheckAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Read when opened, and again each time the work on it ends.
  useEffect(() => {
    if (working) return;
    let live = true;
    api.loreCheck(id).then(
      (a) => {
        if (!live) return;
        setAnswer(a);
        setError(null);
      },
      (err: unknown) =>
        live &&
        setError(err instanceof ApiFailure ? err.message : "The check could not be opened."),
    );
    return () => {
      live = false;
    };
  }, [id, working, attempt]);

  if (run?.state === "working") {
    return <Working progress={run.progress} onStop={() => stopRun(id)} />;
  }
  if (!answer) {
    return error ? (
      <article className="entry wide">
        <Problem reason={error} onRetry={() => setAttempt((n) => n + 1)} />
        <p>
          <Link to={checkUrl()}>Check a text</Link>
        </p>
      </article>
    ) : (
      <Loading kind="doc" label="Opening the check" className="ui-loading-page" />
    );
  }
  return (
    <Results
      answer={answer}
      onChange={setAnswer}
      failed={run?.state === "failed" ? run : null}
      onRun={(again) => void startRun(id, again)}
    />
  );
}

function Working({ progress, onStop }: { progress: LoreCheckProgress | null; onStop: () => void }) {
  const p = progress;
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onStop();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onStop]);
  return (
    <article className="entry wide check-wait">
      <h1>Checking…</h1>
      <div
        className="check-bar"
        role="progressbar"
        aria-label="Passages checked"
        aria-valuemin={0}
        aria-valuemax={p?.passages ?? 1}
        aria-valuenow={p?.done ?? 0}
      >
        <span style={{ width: `${p ? Math.max(3, (p.done / p.passages) * 100) : 3}%` }} />
      </div>
      <ul aria-live="polite">
        {p && p.statements > 0 && (
          <li>
            <Icon icon={Check} size="sm" /> Found {p.statements}{" "}
            {p.statements === 1 ? "statement" : "statements"} so far
          </li>
        )}
        {p && p.entries > 0 && (
          <li>
            <Icon icon={Check} size="sm" /> Read {p.entries} {p.entries === 1 ? "entry" : "entries"}
          </li>
        )}
        <li>
          <Icon icon={Circle} size="sm" />{" "}
          {p ? `${p.done} of ${p.passages} passages done` : "Reading the text"}
        </li>
      </ul>
      <p className="muted">
        You can look at other pages meanwhile. Keep Frontier open: if it closes, the check stops and
        can go on later from the list under Check a text.
      </p>
      <button type="button" className="quiet" onClick={onStop}>
        Stop
      </button>
    </article>
  );
}

const TABS: [Tab, string][] = [
  ["clashes", "Contradictions"],
  ["new", "New"],
  ["agrees", "Agrees"],
];

function Results({
  answer,
  onChange,
  failed,
  onRun,
}: {
  answer: LoreCheckAnswer;
  onChange: (a: LoreCheckAnswer) => void;
  failed: { message: string; href?: string } | null;
  onRun: (again: boolean) => void;
}) {
  const { check, mayFix } = answer;
  const phone = usePhone();
  const toast = useToast();
  const dialogs = useDialogs();
  const refresh = useRefresh();
  const { copy, box } = useCopyText(check.title);
  const findings = useMemo(() => [...check.findings].sort((a, b) => a.at - b.at), [check.findings]);
  const paragraphs = useMemo(() => drawn(check.text, check.findings), [check]);
  const clashes = findings.filter((f) => tabOf(f) === "clashes");
  const left = clashes.filter((f) => f.state === "open");
  const [tab, setTab] = useState<Tab>("clashes");
  const [current, setCurrent] = useState<string | null>(left[0]?.id ?? null);
  /** Whether the phone's sheet with the current finding is up. */
  const [sheet, setSheet] = useState(false);
  /** Whether the text is shown though nothing in it contradicts the lore. */
  const [through, setThrough] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Whether a finding was opened yet: until then Next opens the first. */
  const [seen, setSeen] = useState(false);
  const root = useRef<HTMLElement>(null);
  const moved = useRef(false);
  const sheetBox = useRef<HTMLElement>(null);

  // The sheet takes the focus as it opens or changes, so Escape and Tab start from it.
  useEffect(() => {
    if (sheet) sheetBox.current?.focus({ preventScroll: true });
  }, [sheet, current]);

  // Brings the current finding into view in the text and in the list, after a person's step.
  useEffect(() => {
    if (!moved.current || !current) return;
    moved.current = false;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = smooth ? "smooth" : "auto";
    root.current
      ?.querySelector(`mark[data-finding="${current}"]`)
      ?.scrollIntoView({ block: phone ? "start" : "nearest", behavior });
    if (!phone) {
      root.current
        ?.querySelector(`.check-card[data-finding="${current}"]`)
        ?.scrollIntoView({ block: "nearest", behavior });
    }
  }, [current, sheet, phone]);

  function show(f: LoreCheckFinding) {
    moved.current = true;
    setSeen(true);
    setCurrent(f.id);
    setTab(tabOf(f));
    setSheet(true);
  }
  /** The next contradiction to look at after the current one, going round to the first. */
  function following(open: readonly LoreCheckFinding[]): LoreCheckFinding | undefined {
    const at = findings.find((f) => f.id === current)?.at ?? -1;
    return (
      open.find((f) => f.at > at && f.id !== current) ??
      open.find((f) => f.id !== current) ??
      open[0]
    );
  }
  function closeSheet() {
    setSheet(false);
    root.current?.querySelector<HTMLElement>(`mark[data-finding="${current}"]`)?.focus();
  }

  async function decide(f: LoreCheckFinding, state: LoreCheckFinding["state"]) {
    if (busy) return;
    setBusy(true);
    try {
      const next = await api.decideLoreCheck(check.id, f.id, state);
      onChange(next);
      // The entry now has an unsaved change, or has lost one.
      if (check.path !== null && (state === "fixed" || f.state === "fixed")) refresh();
      if (state === "open") {
        show(f);
      } else {
        const open = left.filter((x) => x.id !== f.id);
        const to = following(open);
        if (to) show(to);
        else setSheet(false);
      }
    } catch (err) {
      toast({ message: err instanceof ApiFailure ? err.message : "That could not be kept." });
    } finally {
      setBusy(false);
    }
  }

  async function again() {
    const decided = check.findings.some((f) => f.state === "fixed");
    const ok =
      check.findings.length === 0 ||
      (await dialogs.confirm({
        title: "Check this text again?",
        body: `The findings are replaced by new ones. What you marked as intended stays quiet${
          decided ? ", and wording you put in stays" : ""
        }.`,
        action: "Check again",
      }));
    if (ok) onRun(true);
  }

  const status =
    check.rest > 0
      ? "Not finished"
      : left.length > 0
        ? `${left.length} to look at`
        : clashes.length > 0
          ? "All looked at"
          : "Nothing contradicts the lore";
  const news = findings.filter((f) => f.kind === "new").length;
  const agrees = findings.filter((f) => f.kind === "agrees").length;
  const clean = check.rest === 0 && clashes.length === 0 && !through;
  const shownFinding = findings.find((f) => f.id === current);
  const card = (f: LoreCheckFinding) => (
    <Card
      key={f.id}
      finding={f}
      check={check}
      current={f.id === current}
      gone={f.source !== null && answer.gone.includes(f.source.path)}
      mayFix={mayFix}
      busy={busy}
      onShow={() => show(f)}
      onDecide={(state) => void decide(f, state)}
    />
  );
  const read = <ReadList check={check} />;

  return (
    <article className="check-page" ref={root}>
      <header className="check-head">
        <IconLink label="Back to Check a text" icon={ArrowLeft} to={checkUrl()} />
        <div className="check-title">
          <h1>{check.title}</h1>
          <p className="muted" role="status">
            {status}
          </p>
        </div>
        {phone ? (
          <>
            <IconButton label="Copy text" icon={Copy} onClick={() => void copy(check.text)} />
            <IconButton label="Check again" icon={RotateCw} onClick={() => void again()} />
          </>
        ) : (
          <>
            <button
              type="button"
              className="quiet check-with-icon"
              onClick={() => void copy(check.text)}
            >
              <Icon icon={Copy} size="sm" /> Copy text
            </button>
            <ActionButton className="quiet check-with-icon" onClick={() => void again()}>
              <Icon icon={RotateCw} size="sm" /> Check again
            </ActionButton>
          </>
        )}
      </header>
      {box}
      {check.rest > 0 && (
        <div className="check-partway">
          {failed ? (
            <Problem
              reason={failed.message}
              href={failed.href}
              onRetry={() => onRun(false)}
              retryLabel="Continue"
            />
          ) : (
            <p>
              {check.passages - check.rest} of {check.passages} passages are checked.{" "}
              <ActionButton className="primary" onClick={() => onRun(false)}>
                Continue
              </ActionButton>
            </p>
          )}
        </div>
      )}
      {check.rest === 0 && failed && (
        <div className="check-partway">
          <Problem reason={failed.message} href={failed.href} />
        </div>
      )}

      {clean ? (
        <div className="check-clean">
          <div className="check-note">
            <h2>
              {check.statements === 0
                ? "There was nothing to compare"
                : "Nothing here contradicts the lore"}
            </h2>
            <p>
              {check.statements === 0
                ? "No statement about your world was found in this text."
                : `${check.statements} ${check.statements === 1 ? "statement" : "statements"} checked against ${check.given.length} ${check.given.length === 1 ? "entry" : "entries"}. ${agrees} ${agrees === 1 ? "agrees" : "agree"}, and ${news} ${news === 1 ? "is" : "are"} new to the lore.`}
            </p>
            {findings.length > 0 && (
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  setThrough(true);
                  setTab(news > 0 ? "new" : "agrees");
                  setCurrent(null);
                }}
              >
                {news > 0
                  ? `See the ${news === 1 ? "new fact" : `${news} new facts`}`
                  : "See what agrees"}
              </button>
            )}
          </div>
          {read}
        </div>
      ) : (
        <div className="check-body">
          <div className="check-text" dir="auto">
            {paragraphs.map((p, n) => {
              const pieces = p.pieces.map((x, i) =>
                x.finding ? (
                  <Mark
                    key={i}
                    finding={x.finding}
                    text={x.text}
                    current={x.finding.id === current && (!phone || sheet)}
                    onShow={() => show(x.finding!)}
                  />
                ) : (
                  x.text
                ),
              );
              return p.heading ? (
                <h2 key={n} dir="auto">
                  {pieces}
                </h2>
              ) : (
                <p key={n} dir="auto">
                  {pieces}
                </p>
              );
            })}
            {phone && read}
          </div>
          {!phone && (
            <aside className="check-list" aria-label="Findings">
              <div className="check-tabs" role="group" aria-label="Which findings">
                {TABS.map(([t, label]) => (
                  <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
                    {label} {findings.filter((f) => tabOf(f) === t).length}
                  </button>
                ))}
              </div>
              {findings.filter((f) => tabOf(f) === tab).map(card)}
              {!findings.some((f) => tabOf(f) === tab) && (
                <p className="muted">
                  {tab === "clashes"
                    ? "Nothing found that contradicts the lore."
                    : tab === "new"
                      ? "Nothing here is new to the lore."
                      : "No statement was found that an entry also makes."}
                </p>
              )}
              {read}
            </aside>
          )}
          {phone && sheet && shownFinding && (
            <aside
              className="check-sheet"
              ref={sheetBox}
              tabIndex={-1}
              aria-label="Finding"
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                e.preventDefault();
                closeSheet();
              }}
            >
              <IconButton
                label="Close"
                icon={X}
                size="sm"
                className="check-close"
                onClick={closeSheet}
              />
              {card(shownFinding)}
            </aside>
          )}
          {phone && !sheet && (
            <div className="check-next">
              <span>{left.length > 0 ? `${left.length} to look at` : status}</span>
              {left.length > 0 && (
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    const to = seen ? following(left) : left[0];
                    if (to) show(to);
                  }}
                >
                  Next
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function Mark({
  finding: f,
  text,
  current,
  onShow,
}: {
  finding: LoreCheckFinding;
  text: string;
  current: boolean;
  onShow: () => void;
}) {
  const look = f.state === "open" ? f.kind : f.state;
  return (
    <mark
      role="button"
      tabIndex={0}
      data-finding={f.id}
      className={`check-mark is-${look}${current ? " is-current" : ""}`}
      aria-label={`${text}. ${f.state === "fixed" ? "Wording replaced" : f.state === "intended" ? "Marked as intended" : KIND_WORDS[f.kind]}`}
      onClick={onShow}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        onShow();
      }}
    >
      {text}
    </mark>
  );
}

function Card({
  finding: f,
  check,
  current,
  gone,
  mayFix,
  busy,
  onShow,
  onDecide,
}: {
  finding: LoreCheckFinding;
  check: LoreCheck;
  current: boolean;
  gone: boolean;
  mayFix: boolean;
  busy: boolean;
  onShow: () => void;
  onDecide: (state: LoreCheckFinding["state"]) => void;
}) {
  const navigate = useNavigate();
  const canWrite = useCanWrite();
  const clash = tabOf(f) === "clashes";
  const open = f.source && !gone && (
    <Link className="check-open" to={entryUrl(f.source.path)}>
      Open entry
    </Link>
  );
  return (
    <section
      className={`check-card${current ? " is-current" : ""}${f.state === "open" ? "" : " is-decided"}`}
      data-finding={f.id}
      onClick={(e) => {
        // The marks in the text are the keyboard's way to a finding; this is a wider target.
        if (!(e.target as HTMLElement).closest("a, button")) onShow();
      }}
    >
      <span className={`check-kind is-${f.kind}`}>{KIND_WORDS[f.kind]}</span>
      <h3 dir="auto">{f.comment || KIND_WORDS[f.kind]}</h3>
      <blockquote dir="auto">
        <small>Your text</small>
        {readable(f.anchor)}
      </blockquote>
      {f.source && (
        <blockquote dir="auto">
          <small>
            {f.source.title}
            {gone && " (not in the library any more)"}
          </small>
          {readable(f.source.quote)}
        </blockquote>
      )}
      {clash && f.state === "open" && f.suggestion && (
        <p className="check-fix" dir="auto">
          <small>Suggested wording</small>
          {readable(f.suggestion)}
        </p>
      )}
      <div className="check-acts">
        {f.state !== "open" ? (
          <>
            <strong>{f.state === "fixed" ? "Wording replaced" : "Marked as intended"}</strong>
            <ActionButton className="quiet" disabled={busy} onClick={() => onDecide("open")}>
              Undo
            </ActionButton>
          </>
        ) : clash ? (
          <>
            {f.suggestion && mayFix && (
              <ActionButton className="primary" disabled={busy} onClick={() => onDecide("fixed")}>
                Use this
              </ActionButton>
            )}
            <ActionButton className="quiet" disabled={busy} onClick={() => onDecide("intended")}>
              It’s intended
            </ActionButton>
            {open}
          </>
        ) : f.kind === "new" ? (
          canWrite && (
            <button
              type="button"
              className="quiet"
              onClick={() => {
                const said = sentenceAround(check.text, f);
                navigate(askUrl(), { state: { question: f.name ? `${f.name}: ${said}` : said } });
              }}
            >
              Draft an entry
            </button>
          )
        ) : (
          open
        )}
      </div>
    </section>
  );
}

/** What the check read, since what it did not read could still disagree. */
function ReadList({ check }: { check: LoreCheck }) {
  const [all, setAll] = useState(false);
  if (check.given.length === 0) return null;
  const shown = all ? check.given : check.given.slice(0, 6);
  const more = check.given.length - shown.length;
  return (
    <p className="check-read">
      Read:{" "}
      {shown.map((g, i) => (
        <span key={g.path}>
          {i > 0 && ", "}
          <Link to={entryUrl(g.path)}>{g.title}</Link>
        </span>
      ))}
      {more > 0 && (
        <>
          {" "}
          and{" "}
          <button type="button" className="link" onClick={() => setAll(true)}>
            {more} more
          </button>
        </>
      )}
      . Entries it did not read could still disagree.
    </p>
  );
}
