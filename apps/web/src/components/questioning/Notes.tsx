import { ArrowLeft } from "lucide-react";
import type { NoteItem, QuestionSessionView, SaidToday } from "@frontier/schema";
import { type Dispatch, type ReactNode, type SetStateAction, useState } from "react";
import { api, ApiFailure, entryUrl, type QuestionAnswer, questionUrl } from "../../api.ts";
import { Link, useNavigate } from "../../nav.tsx";
import { projectWork } from "../../projectWork.ts";
import { useDialogs } from "../Dialogs.tsx";
import { ActionButton } from "../ui/ActionButton.tsx";
import { IconLink } from "../ui/IconButton.tsx";
import { Problem } from "../ui/Problem.tsx";
import { countLine, day, factLine, leadOf, MARK_NAMES, shownLine, whereOf } from "./words.ts";

type SetSession = Dispatch<SetStateAction<QuestionSessionView | null>>;
type Run = (work: () => Promise<QuestionAnswer>) => Promise<boolean>;

/**
 * The notes at the end of a session (stage 80). No score: one sentence on where the footing gave,
 * what was said today in the author's own words, and what to decide, rewrite, review and reread,
 * each with what the author said beside what the entry says. Whatever goes into an entry from here
 * is the author's words, as their unsaved change.
 */
export function QuestionNotes({
  session,
  onChange,
}: {
  session: QuestionSessionView;
  onChange: SetSession;
}) {
  const n = session.notes!;
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ reason: string; href?: string | undefined } | null>(
    null,
  );

  const run: Run = async (work) => {
    if (busy) return false;
    setBusy(true);
    setProblem(null);
    try {
      onChange((await work()).session);
      return true;
    } catch (err) {
      setProblem(
        err instanceof ApiFailure
          ? { reason: err.message, href: err.href }
          : { reason: "That did not go through. Try again." },
      );
      return false;
    } finally {
      setBusy(false);
    }
  };

  async function nextDoor() {
    if (!n.door || busy) return;
    setBusy(true);
    const work = projectWork();
    try {
      const paths = n.door.others.map((o) => o.path).slice(0, 14);
      const made = await work.api.makeQuestions(
        { kind: "entries", paths },
        paths.length > 2 ? 8 : 5,
      );
      if (work.open()) navigate(questionUrl(made.session.id));
    } catch (err) {
      setBusy(false);
      setProblem({
        reason: err instanceof ApiFailure ? err.message : "The session could not be started.",
      });
    }
  }

  const stack = (title: string, items: NoteItem[], says: string) =>
    items.length > 0 && (
      <section>
        <h2>{title}</h2>
        <p className="qm-why">{says}</p>
        {items.map((item) => (
          <Item
            key={`${item.question}-${item.mark}`}
            session={session}
            item={item}
            busy={busy}
            run={run}
          />
        ))}
      </section>
    );
  const nothing =
    n.said.length +
      n.decide.length +
      n.rewrite.length +
      n.review.length +
      n.reread.length +
      n.open.length ===
    0;

  return (
    <article className="entry wide qm qm-notes">
      <header className="qm-head">
        <IconLink label="Question me" icon={ArrowLeft} to={questionUrl()} />
        <div className="qm-title">
          <h1>Notes: {session.title}</h1>
          <small>{day(session.at)}</small>
        </div>
      </header>
      {session.settings.climb && <p className="qm-lead">{leadOf(n)}</p>}
      <p className="qm-count">{countLine(n)}</p>
      {problem && <Problem reason={problem.reason} href={problem.href} />}

      {n.said.length > 0 && (
        <section>
          <h2>Said today</h2>
          {n.said.map((said) => (
            <SaidLine
              key={`${said.kind}-${said.id}`}
              session={session}
              said={said}
              busy={busy}
              run={run}
            />
          ))}
        </section>
      )}

      {n.door && (
        <div className="qm-door">
          <p>
            <strong>One door.</strong> {n.door.from.length} of the lines below are in entries listed
            by the same AI session{n.door.at ? ` of ${day(n.door.at)}` : ""}, “{n.door.title}”.
            {n.door.others.length > 0 &&
              ` It also lists ${n.door.others.map((o) => `${o.title} (${o.how})`).join(", ")}.`}
          </p>
          <div className="qm-acts">
            {n.door.others.length > 0 && (
              <ActionButton className="quiet" disabled={busy} onClick={() => void nextDoor()}>
                Question me on those next
              </ActionButton>
            )}
            <Link className="qm-go" to={entryUrl(n.door.log)}>
              Open the session log
            </Link>
          </div>
        </div>
      )}

      {stack("Decide", n.decide, "Left undecided. Your ruling, in your words, settles it.")}
      {stack("Rewrite", n.rewrite, "You said how it is. The entry can take your words.")}
      {stack(
        "Review",
        n.review,
        "Lines you did not know as yours. Read each where it stands, then keep it, rewrite it or cut it.",
      )}
      {stack(
        "Reread",
        n.reread,
        "Yours, but faded. Each is asked again, in other words, another day.",
      )}

      {n.open.length > 0 && (
        <section>
          <h2>Open on purpose</h2>
          {n.open.map((o) => (
            <p key={o.asked} className="qm-why">
              <span className="qm-mark is-open">Open</span> {o.asked}
              {(o.source ?? o.home) && (
                <>
                  {" "}
                  ·{" "}
                  <Link to={entryUrl((o.source ?? o.home)!.path)}>
                    {(o.source ?? o.home)!.title}
                  </Link>
                </>
              )}
            </p>
          ))}
        </section>
      )}

      <p className="qm-rest">
        {nothing ? "Nothing to do came of this one. " : ""}
        These notes rest on {n.answered} {n.answered === 1 ? "answer" : "answers"}. They speak of
        the lines asked, not of your world. Nothing in the library changes until you publish it.
      </p>
      <p>
        <Link to={questionUrl()}>Question me again</Link>
      </p>
    </article>
  );
}

function SaidLine({
  session,
  said,
  busy,
  run,
}: {
  session: QuestionSessionView;
  said: SaidToday;
  busy: boolean;
  run: Run;
}) {
  return (
    <div className="qm-said">
      <p>{said.said}</p>
      <small>
        {said.kind === "ruling" ? "Your ruling" : "You added, kept as a private note"} ·{" "}
        {said.asked}
      </small>
      {said.kind === "ruling" && said.source && session.canChange && !said.written && (
        <button
          type="button"
          className="qm-link"
          disabled={busy}
          onClick={() => void run(() => api.writeRuling(session.id, said.id))}
        >
          Write the ruling in {said.source.title}
        </button>
      )}
      {said.written && said.source && (
        <small>
          Written into <Link to={entryUrl(said.source.path)}>{said.source.title}</Link> as an
          unsaved change.
        </small>
      )}
      <button
        type="button"
        className="qm-link"
        disabled={busy}
        aria-label={`Undo: ${said.said}`}
        onClick={() => void run(() => api.undoSaid(session.id, said.id))}
      >
        Undo
      </button>
    </div>
  );
}

/** What stands where the author typed nothing. */
const UNSAID: Record<NoteItem["mark"], string> = {
  mine: "Nothing typed.",
  foggy: "I don’t know.",
  notMine: "Nothing typed.",
  rewrite: "Nothing typed.",
  decide: "Not decided yet.",
};

const DONE: Record<NonNullable<NoteItem["done"]>, string> = {
  kept: "Kept. It is marked as yours.",
  drafted: "Your words are in the entry as an unsaved change.",
  cut: "The line is cut, as an unsaved change.",
  decided: "Decided. Your ruling is under Said today.",
};

function Item({
  session,
  item,
  busy,
  run,
}: {
  session: QuestionSessionView;
  item: NoteItem;
  busy: boolean;
  run: Run;
}) {
  const dialogs = useDialogs();
  /** The box that is open: for the author's own wording of the line, or their ruling. */
  const [box, setBox] = useState<"rewrite" | "decide" | null>(null);
  const [words, setWords] = useState(item.said);
  const x = item.source;
  const act = (action: "keep" | "rewrite" | "cut" | "decide", w = "") =>
    run(() => api.actOnLine(session.id, item.question, action, w));
  const open = x && (
    <Link className="qm-go" to={entryUrl(x.path)} state={{ passage: x.quote }}>
      Open at the passage
    </Link>
  );

  async function cut() {
    const ok = await dialogs.confirm({
      title: "Cut this line?",
      body: "It is taken out of the entry as an unsaved change. Nothing is published until you publish it.",
      action: "Cut the line",
      danger: true,
    });
    if (ok) await act("cut");
  }

  let actions: ReactNode;
  if (item.done) {
    actions = (
      <p className="qm-done">
        {DONE[item.done]}{" "}
        {x && item.done !== "kept" && item.done !== "decided" && (
          <Link to={entryUrl(x.path)}>Open {x.title}</Link>
        )}
      </p>
    );
  } else if (box) {
    actions = (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void act(box, words).then((ok) => ok && setBox(null));
        }}
      >
        <label className="field">
          <span>
            {box === "decide" ? "Your ruling, in your words" : "How it should read, in your words"}
          </span>
          <textarea
            className="qm-box"
            rows={3}
            value={words}
            maxLength={2000}
            autoFocus
            onChange={(e) => setWords(e.target.value)}
          />
        </label>
        <div className="qm-acts">
          <ActionButton type="submit" className="primary" disabled={busy || words.trim() === ""}>
            {box === "decide" ? "Keep my ruling" : "Put my words in the entry"}
          </ActionButton>
          <button type="button" className="quiet" onClick={() => setBox(null)}>
            Cancel
          </button>
        </div>
      </form>
    );
  } else if (item.mark === "decide") {
    actions = (
      <div className="qm-acts">
        <button type="button" className="quiet" disabled={busy} onClick={() => setBox("decide")}>
          Decide now
        </button>
        {open}
      </div>
    );
  } else if (item.mark === "rewrite") {
    actions = (
      <div className="qm-acts">
        {session.canChange && (
          <button type="button" className="quiet" disabled={busy} onClick={() => setBox("rewrite")}>
            Draft from my words
          </button>
        )}
        {open}
      </div>
    );
  } else if (item.mark === "notMine") {
    actions = (
      <div className="qm-acts">
        {open}
        <button type="button" className="quiet" disabled={busy} onClick={() => void act("keep")}>
          Keep it, it’s mine now
        </button>
        {session.canChange && (
          <>
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() => setBox("rewrite")}
            >
              Rewrite
            </button>
            <button type="button" className="quiet" disabled={busy} onClick={() => void cut()}>
              Cut
            </button>
          </>
        )}
      </div>
    );
  } else {
    actions = <div className="qm-acts">{open}</div>;
  }

  return (
    <div className="qm-item">
      <h3>
        <span className={`qm-mark is-${item.mark}`}>{MARK_NAMES[item.mark]}</span>
        {item.asked}
      </h3>
      <div className={`qm-cmp${item.said || x ? "" : " is-one"}`}>
        <blockquote className="qm-quote is-you">
          <small>You said</small>
          {item.said ? <p>{item.said}</p> : <p className="is-none">{UNSAID[item.mark]}</p>}
        </blockquote>
        {x && (
          <blockquote className="qm-quote">
            <small>{whereOf(x)} says</small>
            <p>“{shownLine(x.quote)}”</p>
          </blockquote>
        )}
      </div>
      {item.other && (
        <p className="qm-why">
          {item.mark === "decide" ? "Against it" : "You kept"}: {whereOf(item.other)}, “
          {shownLine(item.other.quote)}”
        </p>
      )}
      {(item.mark === "notMine" || item.mark === "rewrite") && item.facts.length > 0 && (
        <p className="qm-why">{item.facts.map((f) => factLine(f)).join(" ")}</p>
      )}
      {item.reading && session.settings.reading === "end" && (
        <p className="qm-why">
          <b>AI reading, may be wrong:</b> {item.reading}
        </p>
      )}
      {item.linked.length > 0 && !item.done && (
        <p className="qm-why">
          {item.linked.length === 1 ? "One entry links" : `${item.linked.length} entries link`} here
          and may lean on the old line:{" "}
          {item.linked.map((l, i) => (
            <span key={l.path}>
              {i > 0 ? ", " : ""}
              <Link to={entryUrl(l.path)}>{l.title}</Link>
            </span>
          ))}
          .
        </p>
      )}
      {actions}
    </div>
  );
}
