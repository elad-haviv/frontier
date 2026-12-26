import { Plus, Trash2 } from "lucide-react";
import {
  STANDING_MEANS,
  STANDING_NAMES,
  WORK_KINDS,
  WORK_STANDINGS,
  type WorkKind,
  type WorkOffer,
  type WorkStanding,
  type WorkSummary,
} from "@frontier/schema";
import { type FormEvent, useState } from "react";
import { api, ApiFailure, studioUrl } from "../api.ts";
import { useDialogs } from "../components/Dialogs.tsx";
import { ActionButton } from "../components/ui/ActionButton.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { IconButton } from "../components/ui/IconButton.tsx";
import { Loading } from "../components/ui/Loading.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { Link, useNavigate } from "../nav.tsx";
import { failureOf, useAsync } from "../useAsync.ts";
import "./Studio.css";

export const KIND_NAMES: Record<WorkKind, string> = {
  story: "Story",
  book: "Book",
  script: "Script",
  other: "Other",
};

const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** What a work is toward canon, as a small label. */
export function StandingChip({ standing }: { standing: WorkStanding }) {
  return (
    <span className={`st-chip st-standing st-${standing}`} title={STANDING_MEANS[standing]}>
      {STANDING_NAMES[standing]}
    </span>
  );
}

/**
 * Studio (stage 81): the shelf of works made from the lore. Works are kept beside the library,
 * never in it.
 */
export function StudioPage() {
  const list = useAsync(() => api.works(), "studio-works");
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<WorkKind>("story");
  const [standing, setStanding] = useState<WorkStanding>("outside");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const said = (err: unknown, otherwise: string) =>
    setProblem(err instanceof ApiFailure ? err.message : otherwise);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (title.trim() === "" || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const { work } = await api.newWork({ title, kind, standing });
      navigate(studioUrl(work.id, work.parts[0]!.id));
    } catch (err) {
      said(err, "The work could not be made.");
      setBusy(false);
    }
  }

  async function bringIn(offer: WorkOffer, each: boolean) {
    setBusy(true);
    setProblem(null);
    try {
      const { works } = await api.bringInWork({ folder: offer.folder, each, standing: "outside" });
      if (works.length === 1) navigate(studioUrl(works[0]!.id));
      else list.retry();
    } catch (err) {
      said(err, "The writing could not be brought in.");
    } finally {
      setBusy(false);
    }
  }

  if (list.state === "loading") return <Loading label="Opening Studio" className="pad" />;
  if (list.state === "failed") {
    return (
      <article className="entry wide st-shelf">
        <h1>Studio</h1>
        <Problem reason={list.error.message} onRetry={list.retry} />
      </article>
    );
  }
  const { works, offers } = list.value;
  const empty = works.length === 0;

  return (
    <article className="entry wide st-shelf">
      <header className="st-shelf-head">
        <h1>Studio</h1>
        {!adding && (
          <button type="button" className="primary" onClick={() => setAdding(true)}>
            <Icon icon={Plus} size="sm" /> New work
          </button>
        )}
      </header>
      <p className="muted lede">
        Stories, books and scripts made from the lore. They are kept beside the library, never in
        it: not in search, the Graph, Ask or what readers see.
      </p>

      {(adding || (empty && offers.length === 0)) && (
        <form className="st-new" onSubmit={(e) => void create(e)}>
          <label>
            <span>Title</span>
            <input
              value={title}
              autoFocus={adding}
              maxLength={200}
              placeholder="A story, a book, a script…"
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            <span>Kind</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as WorkKind)}>
              {WORK_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_NAMES[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Standing</span>
            <select value={standing} onChange={(e) => setStanding(e.target.value as WorkStanding)}>
              {WORK_STANDINGS.map((k) => (
                <option key={k} value={k}>
                  {STANDING_NAMES[k]}
                </option>
              ))}
            </select>
          </label>
          <p className="muted st-means">{STANDING_MEANS[standing]}</p>
          <div className="st-row">
            <ActionButton type="submit" className="primary" disabled={busy || title.trim() === ""}>
              Start writing
            </ActionButton>
            {adding && (
              <button type="button" className="quiet" onClick={() => setAdding(false)}>
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
      {problem && <Problem reason={problem} />}

      {offers.length > 0 && (
        <section className="st-offers" aria-label="Writing found in the appendices">
          <h2>Found in the appendices</h2>
          <p className="muted">
            Bringing writing in copies it here, where it can be changed. The files stay where they
            are.
          </p>
          <ul>
            {offers.map((o) => (
              <li key={o.folder}>
                <b>{o.title}</b>
                <span className="muted">
                  {count(o.parts, "file")} · about {count(Math.round(o.words / 100) * 100, "word")}
                </span>
                <span className="st-row">
                  <ActionButton
                    type="button"
                    disabled={busy}
                    onClick={() => void bringIn(o, false)}
                  >
                    Bring in as one work
                  </ActionButton>
                  {o.parts > 1 && (
                    <ActionButton
                      type="button"
                      className="quiet"
                      disabled={busy}
                      onClick={() => void bringIn(o, true)}
                    >
                      A work for each file
                    </ActionButton>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!empty && (
        <ul className="st-works">
          {works.map((w) => (
            <Row key={w.id} work={w} onDeleted={list.retry} />
          ))}
        </ul>
      )}
      {failureOf(list) && <Problem reason={failureOf(list)!.message} onRetry={list.retry} />}
    </article>
  );
}

function Row({ work: w, onDeleted }: { work: WorkSummary; onDeleted: () => void }) {
  const dialogs = useDialogs();
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    const ok = await dialogs.confirm({
      title: `Delete ${w.title}?`,
      body: `Its ${count(w.parts, "part")} and its ledger are removed from Studio.${w.from ? " The files it was brought in from stay in the library." : " This cannot be undone."}`,
      action: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteWork(w.id);
      onDeleted();
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "The work could not be deleted.");
    }
  }

  return (
    <li>
      <Link to={studioUrl(w.id)} className="st-work-title">
        {w.title}
      </Link>
      <StandingChip standing={w.standing} />
      <span className="muted st-work-facts">
        {KIND_NAMES[w.kind]} · {count(w.parts, "part")} · {count(w.words, "word")}
        {w.open > 0 && <b className="st-open"> · {w.open} open in the ledger</b>}
      </span>
      <IconButton
        label={`Delete ${w.title}`}
        icon={Trash2}
        size="sm"
        onClick={() => void remove()}
      />
      {error && <Problem reason={error} />}
    </li>
  );
}
