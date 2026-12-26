import { ArrowLeft, Check } from "lucide-react";
import {
  type AskedQuestion,
  type QuestionSessionView,
  type QuestionSource,
  RUNG_NAMES,
  RUNG_SAYS,
  RULING_TAPS,
  type Sureness,
  SURENESS,
  SURENESS_NAMES,
  type Tap,
  TAPS_FOR,
} from "@frontier/schema";
import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { api, ApiFailure, entryUrl, type QuestionAnswer, questionUrl } from "../api.ts";
import { DictateButton } from "../components/DictateButton.tsx";
import { QuestionNotes } from "../components/questioning/Notes.tsx";
import {
  forgetPrepare,
  startPrepare,
  stopPrepare,
  usePrepare,
} from "../components/questioning/runs.ts";
import {
  day,
  factLine,
  shownLine,
  tapName,
  thenLine,
  whereOf,
} from "../components/questioning/words.ts";
import { ActionButton } from "../components/ui/ActionButton.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { IconLink } from "../components/ui/IconButton.tsx";
import { Loading } from "../components/ui/Loading.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { useDictation } from "../hooks/useDictation.ts";
import { Link } from "../nav.tsx";
import "../components/loreCheck/LoreCheck.css";
import "../components/questioning/Questioning.css";

/** What is asked over the taps, for each kind of question. */
const ASKS: Record<AskedQuestion["kind"], string> = {
  one: "What is true?",
  two: "What is true?",
  call: "Is this your ruling?",
  mystery: "Is it open on purpose?",
  back: "Does your ruling stand?",
};

type SetSession = Dispatch<SetStateAction<QuestionSessionView | null>>;

/** One session of Question me (stage 80): being prepared, asking, or its notes at the end. */
export function QuestioningPage() {
  const { id } = useParams() as { id: string };
  return <One key={id} id={id} />;
}

function One({ id }: { id: string }) {
  const run = usePrepare(id);
  const [session, setSession] = useState<QuestionSessionView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    api.questionSession(id).then(
      (a) => {
        if (!live) return;
        setSession(a.session);
        setError(null);
        // A session not prepared yet is prepared as it is opened.
        if (a.session.state === "new") void startPrepare(id);
      },
      (err: unknown) =>
        live &&
        setError(err instanceof ApiFailure ? err.message : "The session could not be opened."),
    );
    return () => {
      live = false;
    };
  }, [id, attempt]);

  // What the preparation came to is taken in once.
  useEffect(() => {
    if (run?.state !== "ready") return;
    setSession(run.session);
    forgetPrepare(id);
  }, [run, id]);

  if (!session) {
    return error ? (
      <article className="entry wide">
        <Problem reason={error} onRetry={() => setAttempt((n) => n + 1)} />
        <p>
          <Link to={questionUrl()}>Question me</Link>
        </p>
      </article>
    ) : (
      <Loading kind="doc" label="Opening the session" className="ui-loading-page" />
    );
  }
  if (session.state === "new") {
    return (
      <Preparing
        session={session}
        run={run}
        onAgain={() => {
          forgetPrepare(id);
          void startPrepare(id);
        }}
      />
    );
  }
  if (session.state === "done") return <QuestionNotes session={session} onChange={setSession} />;
  return <Asking session={session} onChange={setSession} />;
}

function Preparing({
  session,
  run,
  onAgain,
}: {
  session: QuestionSessionView;
  run: ReturnType<typeof usePrepare>;
  onAgain: () => void;
}) {
  const working = run === null || run.state === "working" || run.state === "ready";
  const p = run?.state === "working" ? run.progress : null;
  const at = p ? ["reading", "origins", "writing"].indexOf(p.step) + 1 : 0;
  useEffect(() => {
    if (!working) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) stopPrepare(session.id);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [working, session.id]);

  if (!working) {
    return (
      <article className="entry wide qm-wait">
        <h1>{session.title}</h1>
        {run.state === "failed" ? (
          <Problem reason={run.message} href={run.href} onRetry={onAgain} retryLabel="Try again" />
        ) : (
          <>
            <p className="muted">Stopped. Nothing was asked.</p>
            <ActionButton className="primary" onClick={onAgain}>
              Prepare it again
            </ActionButton>
          </>
        )}
        <p>
          <Link to={questionUrl()}>Pick another subject</Link>
        </p>
      </article>
    );
  }
  const steps = [
    p ? `Reading ${p.entries} ${p.entries === 1 ? "entry" : "entries"}` : "Reading the entries",
    "Looking at where each one came from",
    "Finding where they pull against each other, and writing the questions",
  ];
  return (
    <article className="entry wide check-wait qm-wait">
      <h1>Preparing…</h1>
      <div
        className="check-bar"
        role="progressbar"
        aria-label="Preparing the questions"
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={at}
      >
        <span style={{ width: `${Math.max(4, at * 30)}%` }} />
      </div>
      <ul aria-live="polite">
        {steps.map((text, i) => (
          <li key={text} className={i + 1 > Math.max(at, 1) ? "muted" : undefined}>
            {i + 1 < at ? <Icon icon={Check} size="sm" /> : <span aria-hidden="true">·</span>}{" "}
            {text}
          </li>
        ))}
      </ul>
      <p className="muted">
        This takes a minute or two. Keep Frontier open: your AI key works from this device.
      </p>
      <button type="button" className="quiet" onClick={() => stopPrepare(session.id)}>
        Stop
      </button>
    </article>
  );
}

const draftKey = (session: string, question: string) => `frontier:qm:${session}:${question}`;

/** Whether the keys 1 to 4 would be typed into something instead of choosing. */
const typing = (): boolean => {
  const el = document.activeElement;
  return el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;
};

function Asking({ session, onChange }: { session: QuestionSessionView; onChange: SetSession }) {
  const asked = session.asked;
  /** The question just tapped stays on the screen until Next is pressed. */
  const [stay, setStay] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ reason: string; href?: string | undefined } | null>(
    null,
  );
  /** The answers no reading came for. */
  const [unread, setUnread] = useState<string[]>([]);
  const requested = useRef(new Set<string>());

  const last = asked.at(-1)!;
  const open = last.answer === null ? last : null;
  const untapped = asked.find((x) => x.revealed && x.tap === null) ?? null;
  const q = asked.find((x) => x.id === stay) ?? open ?? untapped ?? last;
  const index = asked.indexOf(q);

  async function run(work: () => Promise<QuestionAnswer>): Promise<QuestionSessionView | null> {
    if (busy) return null;
    setBusy(true);
    setProblem(null);
    try {
      const { session: next } = await work();
      onChange(next);
      return next;
    } catch (err) {
      setProblem(
        err instanceof ApiFailure
          ? { reason: err.message, href: err.href }
          : { reason: "That did not go through. Try again." },
      );
      return null;
    } finally {
      setBusy(false);
    }
  }

  // The AI reads each answer as it comes. It never holds the page up: the line and the taps are
  // there without it.
  useEffect(() => {
    if (session.settings.reading !== "each") return;
    for (const x of asked) {
      const wanted =
        x.revealed &&
        x.reading === null &&
        x.answer?.how === "typed" &&
        (x.kind === "one" || x.kind === "two" || x.kind === "call");
      if (!wanted || requested.current.has(x.id)) continue;
      requested.current.add(x.id);
      api.readAnswer(session.id, x.id).then(
        ({ session: read }) => {
          const reading = read.asked.find((r) => r.id === x.id)?.reading ?? null;
          if (reading === null) setUnread((u) => [...u, x.id]);
          else {
            onChange(
              (now) =>
                now && {
                  ...now,
                  asked: now.asked.map((r) => (r.id === x.id ? { ...r, reading } : r)),
                },
            );
          }
        },
        () => setUnread((u) => [...u, x.id]),
      );
    }
  }, [asked, session.id, session.settings.reading, onChange]);

  const tap = async (t: Tap, ruling = "") => {
    const next = await run(() => api.tapQuestion(session.id, q.id, t, ruling));
    if (next?.state === "asking") setStay(q.id);
  };
  const next = async () => {
    // With the entries shown at the end, the next one to say what is true of comes first.
    if (
      session.settings.reveal === "end" &&
      asked.some((x) => x.id !== q.id && x.revealed && x.tap === null)
    ) {
      setStay(null);
      return;
    }
    if (await run(() => api.nextQuestion(session.id))) setStay(null);
  };

  const final =
    asked.length >= session.count && asked.every((x) => x.id === q.id || x.tap !== null);
  const position = `${index + 1} of ${session.count}${
    q.kind === "back"
      ? " · A ruling of yours"
      : session.settings.climb
        ? ` · ${RUNG_NAMES[q.rung]}`
        : ""
  }`;
  const dashes = (phone: boolean) => (
    <div className={`qm-climb${phone ? " is-phone" : ""}`} aria-hidden="true">
      {Array.from({ length: session.count }, (_, i) => (
        <i key={i} className={i < index ? "is-done" : i === index ? "is-now" : undefined} />
      ))}
    </div>
  );

  return (
    <article className="entry wide qm has-foot">
      <header className="qm-head">
        <IconLink label="Question me" icon={ArrowLeft} to={questionUrl()} />
        <div className="qm-title">
          <h1>{session.title}</h1>
          <small>{position}</small>
        </div>
        {dashes(false)}
        <button
          type="button"
          className="qm-link"
          disabled={busy}
          onClick={() => void run(() => api.finishQuestions(session.id))}
        >
          Enough for today
        </button>
      </header>
      {dashes(true)}
      {q.answer === null ? (
        <Ask
          key={q.id}
          session={session}
          q={q}
          busy={busy}
          onAnswer={(body) =>
            void run(() => api.answerQuestion(session.id, { question: q.id, ...body }))
          }
          onTap={(t) => void tap(t)}
        />
      ) : (
        <Reveal
          key={q.id}
          session={session}
          q={q}
          busy={busy}
          unread={unread.includes(q.id)}
          final={final}
          onTap={(t, ruling) => void tap(t, ruling)}
          onNext={() => void next()}
          onKeep={(keep) => void run(() => api.keepAdded(session.id, q.id, keep))}
        />
      )}
      {problem && <Problem reason={problem.reason} href={problem.href} />}
    </article>
  );
}

function RungLine({ session, q }: { session: QuestionSessionView; q: AskedQuestion }) {
  if (q.kind === "back") {
    return (
      <p className="qm-rung">
        <b>A ruling of yours.</b> You were asked this before. How is it?
      </p>
    );
  }
  if (!session.settings.climb) return null;
  return (
    <p className="qm-rung">
      <b>{RUNG_NAMES[q.rung]}.</b> {RUNG_SAYS[q.rung]}
    </p>
  );
}

function Ask({
  session,
  q,
  busy,
  onAnswer,
  onTap,
}: {
  session: QuestionSessionView;
  q: AskedQuestion;
  busy: boolean;
  onAnswer: (body: {
    text: string;
    how: "typed" | "dontKnow" | "neverDecided";
    sure: Sureness | null;
  }) => void;
  onTap: (tap: Tap) => void;
}) {
  const key = draftKey(session.id, q.id);
  // A half-typed answer is kept on this device until it is sent.
  const [text, setText] = useState(() => window.localStorage.getItem(key) ?? "");
  const box = useRef<HTMLTextAreaElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const voice = useDictation(setText);
  const typed = text.trim() !== "";

  useEffect(() => {
    if (text === "") window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, text);
  }, [key, text]);
  useEffect(() => box.current?.focus(), []);

  const send = (sure: Sureness) => {
    if (!typed || busy) return;
    if (voice.listening) voice.stop();
    window.localStorage.removeItem(key);
    onAnswer({ text, how: "typed", sure });
  };
  const without = (how: "dontKnow" | "neverDecided") => {
    if (busy) return;
    window.localStorage.removeItem(key);
    onAnswer({ text: "", how, sure: null });
  };

  // 1, 2 and 3 say how sure and send, once the answer is written and the box is left.
  useEffect(() => {
    if (q.kind === "mystery") return;
    const press = (e: KeyboardEvent) => {
      const n = ["1", "2", "3"].indexOf(e.key);
      if (n === -1 || typing() || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      send(SURENESS[n]!);
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  });

  if (q.kind === "mystery") {
    return (
      <>
        <RungLine session={session} q={q} />
        <h2 className="qm-text">{q.text}</h2>
        <p className="qm-asks">Your entries leave this open. Is that on purpose?</p>
        <div className="qm-choices">
          {TAPS_FOR.mystery.map((t) => (
            <button
              key={t}
              type="button"
              className="qm-tap"
              disabled={busy}
              onClick={() => onTap(t)}
            >
              {tapName(t, q)}
            </button>
          ))}
        </div>
        <div className="qm-more">
          <button type="button" className="qm-link" disabled={busy} onClick={() => onTap("bad")}>
            Bad question
          </button>
        </div>
      </>
    );
  }
  return (
    <>
      <RungLine session={session} q={q} />
      <h2 className="qm-text" id="qm-question">
        {q.text}
      </h2>
      <textarea
        ref={box}
        className="qm-box"
        rows={4}
        value={text}
        aria-labelledby="qm-question"
        placeholder="A sentence or two, in your own words"
        maxLength={2000}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            first.current?.focus();
          } else if (e.key === "Escape") {
            if (voice.listening) voice.stop();
            else e.currentTarget.blur();
          }
        }}
      />
      <div className="qm-foot">
        <div className="qm-send">
          <div className="qm-alt">
            {voice.supported && (
              <DictateButton
                small
                listening={voice.listening}
                disabled={busy}
                onToggle={() => (voice.listening ? voice.stop() : voice.start(text))}
              />
            )}
            <button
              type="button"
              className="qm-link"
              disabled={busy}
              onClick={() => without("dontKnow")}
            >
              I don’t know
            </button>
            <button
              type="button"
              className="qm-link"
              disabled={busy}
              onClick={() => without("neverDecided")}
            >
              I never decided this
            </button>
          </div>
          <div className="qm-sure">
            <span className="qm-how" id="qm-how">
              How sure?
            </span>
            <div className="qm-trio" role="group" aria-labelledby="qm-how">
              {SURENESS.map((sure, i) => (
                <button
                  key={sure}
                  ref={i === 0 ? first : undefined}
                  type="button"
                  disabled={!typed || busy}
                  onClick={() => send(sure)}
                >
                  {SURENESS_NAMES[sure]}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      <p className="qm-hint">
        Choosing how sure you are sends your answer. You see what your entries say only after.
      </p>
    </>
  );
}

function Line({ x, label }: { x: QuestionSource; label?: string }) {
  return (
    <blockquote className="qm-quote" tabIndex={-1}>
      <small>
        {label ? `${label} ` : ""}
        <Link to={entryUrl(x.path)} state={{ passage: x.quote }}>
          {whereOf(x)}
        </Link>
      </small>
      <p>“{shownLine(x.quote)}”</p>
    </blockquote>
  );
}

function Said({ q }: { q: AskedQuestion }) {
  const a = q.answer!;
  if (q.kind === "mystery" && a.text === "") return null;
  return (
    <blockquote className="qm-quote is-you" tabIndex={-1}>
      <small>You said{a.sure ? ` · ${SURENESS_NAMES[a.sure].toLowerCase()}` : ""}</small>
      {a.how === "typed" ? (
        <p>{a.text}</p>
      ) : (
        <p className="is-none">
          {a.how === "dontKnow" ? "I don’t know." : "I never decided this."}
        </p>
      )}
    </blockquote>
  );
}

function Reveal({
  session,
  q,
  busy,
  unread,
  final,
  onTap,
  onNext,
  onKeep,
}: {
  session: QuestionSessionView;
  q: AskedQuestion;
  busy: boolean;
  unread: boolean;
  final: boolean;
  onTap: (tap: Tap, ruling: string) => void;
  onNext: () => void;
  onKeep: (keep: boolean) => void;
}) {
  const [ruling, setRuling] = useState(q.ruling);
  /** The taps come back when the author wants to change what they said is true. */
  const [changing, setChanging] = useState(false);
  const choose = (t: Tap) => {
    setChanging(false);
    onTap(t, ruling);
  };
  const top = useRef<HTMLDivElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const [a, b] = q.sources;
  const taps = TAPS_FOR[q.kind];
  const rules = q.kind === "two" || q.kind === "call" || q.kind === "back";
  const wantsReading =
    session.settings.reading === "each" &&
    q.answer?.how === "typed" &&
    (q.kind === "one" || q.kind === "two" || q.kind === "call");

  // Focus goes to what was just shown: the two sides at the reveal, Next after the tap.
  useEffect(() => {
    if (q.tap === null) top.current?.querySelector<HTMLElement>(".qm-quote")?.focus();
  }, [q.id, q.tap]);
  useEffect(() => {
    if (q.tap !== null && !changing) nextButton.current?.focus();
  }, [q.tap, changing]);

  // 1 to 4 choose what is true, once nothing is being typed.
  useEffect(() => {
    if (q.tap !== null) return;
    const press = (e: KeyboardEvent) => {
      const t = taps[Number(e.key) - 1];
      if (!t || typing() || busy || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      choose(t);
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  });

  const reading = q.reading;
  return (
    <>
      <RungLine session={session} q={q} />
      <h2 className="qm-text is-small">{q.text}</h2>
      <div ref={top}>
        {q.kind === "two" ? (
          <>
            <div className="qm-cmp is-one">
              <Said q={q} />
            </div>
            <p className="qm-silent">
              {a && b && a.path === b.path
                ? "Two lines of this entry pull against each other."
                : "Two of your entries pull against each other here."}
            </p>
            <div className="qm-cmp">
              {a && <Line x={a} />}
              {b && <Line x={b} />}
            </div>
          </>
        ) : (
          <div
            className={`qm-cmp${q.kind === "mystery" && q.answer?.text === "" ? " is-one" : ""}`}
          >
            <Said q={q} />
            {q.kind === "back" && q.back ? (
              <blockquote className="qm-quote" tabIndex={-1}>
                <small>You ruled, {day(q.back.at)}</small>
                <p>{q.back.ruling}</p>
              </blockquote>
            ) : q.kind === "call" ? (
              <div>
                <p className="qm-silent">No entry says.{a ? " One line bears on it:" : ""}</p>
                {a && <Line x={a} />}
              </div>
            ) : (
              a && <Line x={a} />
            )}
          </div>
        )}
      </div>
      {q.about && q.kind !== "one" && <p className="qm-reading">{q.about}</p>}

      {wantsReading && (
        <p className="qm-reading" aria-live="polite">
          {reading && reading.text ? (
            <>
              <b>AI reading, may be wrong:</b> {reading.text}
            </>
          ) : reading || unread ? (
            "No reading this time. Your tap is the record."
          ) : (
            "Reading your answer…"
          )}
        </p>
      )}
      {reading?.push && (
        <div className="qm-reading">
          <p>{reading.push.text}</p>
          <Line x={reading.push.source} />
        </div>
      )}
      {reading?.added && (
        <p className="qm-keep">
          <span>You added: “{reading.added}” No entry says this yet.</span>
          {session.canChange &&
            (q.addedKept ? (
              <>
                <span>Kept as a private note.</span>
                <button
                  type="button"
                  className="qm-link"
                  disabled={busy}
                  onClick={() => onKeep(false)}
                >
                  Undo
                </button>
              </>
            ) : (
              <button type="button" className="quiet" disabled={busy} onClick={() => onKeep(true)}>
                Keep as a private note
              </button>
            ))}
        </p>
      )}

      {rules && (q.tap === null || changing) && (
        <label className="field qm-ruling">
          <span>
            {q.kind === "back"
              ? "If it has changed, how is it now?"
              : "How is it? Say it in your words"}
          </span>
          <textarea
            className="qm-box"
            rows={2}
            value={ruling}
            maxLength={2000}
            placeholder={
              q.answer?.how === "typed" && q.kind !== "back"
                ? "Left empty, your answer above is kept as your ruling"
                : ""
            }
            onChange={(e) => setRuling(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
          />
        </label>
      )}

      {q.tap !== null && (
        <div className="qm-then">
          <strong>{tapName(q.tap, q)}.</strong> {thenLine(q.tap)}
          {q.ruling && RULING_TAPS.includes(q.tap) && (
            <span className="qm-origin">Your ruling: “{q.ruling}”</span>
          )}
          {q.origins.map((o) => (
            <span key={o.path} className="qm-origin">
              {q.origins.length > 1
                ? `${q.sources.find((x) => x.path === o.path)?.title ?? ""}: `
                : ""}
              {o.facts.map((f) => factLine(f)).join(" ")}
            </span>
          ))}
        </div>
      )}

      <div className="qm-foot">
        {q.tap === null || changing ? (
          <>
            <p className="qm-asks">{ASKS[q.kind]}</p>
            <div className="qm-taps">
              {taps.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`qm-tap${q.tap === null && reading?.suggests === t ? " is-suggested" : ""}`}
                  aria-pressed={q.tap === t}
                  disabled={busy}
                  onClick={() => choose(t)}
                >
                  {tapName(t, q)}
                </button>
              ))}
            </div>
            <div className="qm-more">
              {(["open", "bad"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className="qm-link"
                  aria-pressed={q.tap === t}
                  disabled={busy}
                  onClick={() => choose(t)}
                >
                  {tapName(t, q)}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="qm-next">
            <ActionButton ref={nextButton} className="primary" disabled={busy} onClick={onNext}>
              {final ? "See the notes" : "Next question"}
            </ActionButton>
            <button
              type="button"
              className="qm-link"
              disabled={busy}
              onClick={() => setChanging(true)}
            >
              Change what I said is true
            </button>
          </div>
        )}
      </div>
    </>
  );
}
