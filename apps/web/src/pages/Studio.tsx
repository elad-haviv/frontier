import {
  BookOpen,
  Check,
  Clapperboard,
  Download,
  Feather,
  type LucideIcon,
  NotebookPen,
  Plus,
} from "lucide-react";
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
import { useMemo, useRef, useState } from "react";
import { api, ApiFailure, studioUrl } from "../api.ts";
import { DialogFrame, useDialogs } from "../components/Dialogs.tsx";
import { StudioTabs } from "../components/looks/StudioTabs.tsx";
import { ActionButton } from "../components/ui/ActionButton.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Menu, MenuHeading, MenuItem, MenuLink, MenuSeparator } from "../components/ui/Menu.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { ago } from "../keepGoing/homeModel.ts";
import { Link, useNavigate } from "../nav.tsx";
import { failureOf, useAsync } from "../useAsync.ts";
import { unsentParts } from "../sync/unsentParts.ts";
import "./Studio.css";

export const KIND_NAMES: Record<WorkKind, string> = {
  story: "Story",
  book: "Book",
  script: "Script",
  other: "Other",
};
const KIND_MEANS: Record<WorkKind, string> = {
  story: "One piece, short or long.",
  book: "Chapters in order.",
  script: "Scenes for a video.",
  other: "Notes, a poem, a letter.",
};
const KIND_ICONS: Record<WorkKind, LucideIcon> = {
  story: Feather,
  book: BookOpen,
  script: Clapperboard,
  other: NotebookPen,
};

/** What a work's parts are called: a book has chapters, a script scenes. */
export function unitOf(kind: WorkKind, n: number): string {
  const one = kind === "book" ? "chapter" : kind === "script" ? "scene" : "part";
  return n === 1 ? one : `${one}s`;
}
const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const round = (words: number) =>
  (words < 1000 ? words : Math.round(words / 100) * 100).toLocaleString("en");
const said = (err: unknown, otherwise: string) =>
  err instanceof ApiFailure ? err.message : otherwise;

/** What a work is toward canon, as a small label. */
export function StandingChip({ standing }: { standing: WorkStanding }) {
  return (
    <span className={`st-chip st-standing st-${standing}`} title={STANDING_MEANS[standing]}>
      {STANDING_NAMES[standing]}
    </span>
  );
}

/** How far along a work is: final, draft and sketch as three lengths of one bar. */
export function ProgressBar({ statuses }: { statuses: WorkSummary["statuses"] }) {
  const all = statuses.final + statuses.draft + statuses.sketch || 1;
  const words = `${statuses.final} final, ${statuses.draft} draft, ${statuses.sketch} sketch`;
  return (
    <div className="st-progress" role="img" aria-label={words} title={words}>
      <i className="is-final" style={{ width: `${(statuses.final / all) * 100}%` }} />
      <i className="is-draft" style={{ width: `${(statuses.draft / all) * 100}%` }} />
    </div>
  );
}

/**
 * Studio (stages 81 and 83): the shelf of works made from the lore, each a card. Works are kept
 * beside the library, never in it.
 */
export function StudioPage() {
  const list = useAsync(() => api.works(), "studio-works");
  const [adding, setAdding] = useState(false);
  const [bringing, setBringing] = useState<WorkOffer | "pick" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [brought, setBrought] = useState<{ id: string; title: string; more: number } | null>(null);

  if (list.state === "loading") {
    return (
      <article className="entry wide st-shelf" aria-busy="true">
        <h1 className="st-title">Studio</h1>
        <ul className="st-grid" aria-label="Opening Studio">
          {[0, 1, 2].map((i) => (
            <li key={i} className="st-card st-ghost" />
          ))}
        </ul>
      </article>
    );
  }
  if (list.state === "failed") {
    return (
      <article className="entry wide st-shelf">
        <h1 className="st-title">Studio</h1>
        <Problem reason={list.error.message} onRetry={list.retry} />
      </article>
    );
  }
  const { works, offers } = list.value;
  const rulings = works.reduce((sum, w) => sum + w.open, 0);
  const changed = works.reduce((sum, w) => sum + w.changed, 0);
  const dialogs = (
    <>
      {adding && <NewWork onClose={() => setAdding(false)} />}
      {bringing === "pick" && (
        <PickFolder offers={offers} onPick={setBringing} onClose={() => setBringing(null)} />
      )}
      {bringing && bringing !== "pick" && (
        <BringIn
          offer={bringing}
          onClose={() => setBringing(null)}
          onDone={(made) => {
            setBringing(null);
            setBrought(made);
            list.retry();
          }}
        />
      )}
    </>
  );
  const open = (offer?: WorkOffer) =>
    setBringing(offer ?? (offers.length === 1 ? offers[0]! : "pick"));

  if (works.length === 0) {
    return (
      <article className="entry wide st-shelf">
        <h1 className="st-title">Studio</h1>
        <p className="muted lede">
          Write stories, books and scripts from your lore. They stay out of the library, search and
          what readers see.
        </p>
        <StudioTabs at="works" />
        <p className="st-nothing">Nothing on the shelf yet.</p>
        <div className="st-ways">
          <section className="st-way">
            <h2>Start something new</h2>
            <p>A story, a book, a script. A blank page with your lore in the margin.</p>
            <button type="button" className="st-button is-primary" onClick={() => setAdding(true)}>
              <Icon icon={Plus} size="sm" /> New work
            </button>
          </section>
          {offers.length > 0 && (
            <section className="st-way">
              <h2>Bring in writing you already have</h2>
              <p>Found in your library's appendices. Your files stay where they are.</p>
              <ul>
                {offers.map((o) => (
                  <li key={o.folder}>
                    <span>
                      <b>{o.title}</b>: {whatIsIn(o)}
                    </span>
                    <button
                      type="button"
                      className="st-button"
                      aria-label={`Review and bring in ${o.title}`}
                      onClick={() => open(o)}
                    >
                      Review and bring in
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        {dialogs}
      </article>
    );
  }

  return (
    <article className="entry wide st-shelf">
      <header className="st-shelf-head">
        <div>
          <h1 className="st-title">Studio</h1>
          <p className="muted lede">Write stories, books and scripts from your lore.</p>
        </div>
        <div className="st-row">
          {offers.length > 0 && (
            <button type="button" className="st-button" onClick={() => open()}>
              <Icon icon={Download} size="sm" /> Bring in
            </button>
          )}
          <button type="button" className="st-button is-primary" onClick={() => setAdding(true)}>
            <Icon icon={Plus} size="sm" /> New work
          </button>
        </div>
      </header>
      <StudioTabs at="works" />
      {rulings + changed > 0 && (
        <p className="st-needs">
          Waiting for you: {rulings > 0 && count(rulings, "ruling")}
          {rulings > 0 && changed > 0 && " and "}
          {changed > 0 && `lore that changed under ${count(changed, "part")}`}.
        </p>
      )}
      {brought && (
        <p className="st-needs is-done" role="status">
          Brought in {brought.title}
          {brought.more > 0 && ` and ${count(brought.more, "more work")}`}.{" "}
          <Link to={studioUrl(brought.id)}>Open</Link>
        </p>
      )}
      {problem && <Problem reason={problem} />}
      <ul className="st-grid">
        {works.map((w) => (
          <Card key={w.id} work={w} onChanged={list.retry} onProblem={setProblem} />
        ))}
      </ul>
      {failureOf(list) && <Problem reason={failureOf(list)!.message} onRetry={list.retry} />}
      {dialogs}
    </article>
  );
}

/** What a found folder holds, in honest numbers: the pieces, and the files beside them. */
function whatIsIn(o: WorkOffer): string {
  const other = o.files.length - o.parts;
  const pieces = o.each ? count(o.parts, "piece") : count(o.parts, unitOf(o.kind, 1));
  return other > 0 ? `${pieces} and ${count(other, "other file")}` : pieces;
}

function Card({
  work: w,
  onChanged,
  onProblem,
}: {
  work: WorkSummary;
  onChanged: () => void;
  onProblem: (reason: string | null) => void;
}) {
  const dialogs = useDialogs();
  const goOn = studioUrl(w.id, w.last?.part);

  const change = async (what: Parameters<typeof api.changeWork>[1], otherwise: string) => {
    onProblem(null);
    try {
      await api.changeWork(w.id, what);
      onChanged();
    } catch (err) {
      onProblem(said(err, otherwise));
    }
  };

  async function rename() {
    const title = await dialogs.prompt({
      title: "Rename this work",
      label: "Title",
      initial: w.title,
      action: "Rename",
    });
    if (title && title !== w.title) await change({ title }, "The work could not be renamed.");
  }

  async function remove() {
    const ok = await dialogs.confirm({
      title: `Delete ${w.title}?`,
      body: `Its ${count(w.parts, unitOf(w.kind, 1))} and its ledger are removed from Studio.${w.from ? " The files it was brought in from stay in the library." : " This cannot be undone."}`,
      action: "Delete",
      danger: true,
    });
    if (!ok) return;
    onProblem(null);
    try {
      await api.deleteWork(w.id);
      unsentParts.forget(w.id);
      onChanged();
    } catch (err) {
      onProblem(said(err, "The work could not be deleted."));
    }
  }

  return (
    <li
      className={`st-card st-kind-${w.kind}`}
      onKeyDown={(e) => {
        if (e.key === "F2") void rename();
      }}
    >
      <div className="st-cover">
        <span className="st-cover-kind">{KIND_NAMES[w.kind]}</span>
        <h2>
          <Link to={goOn}>{w.title}</Link>
        </h2>
      </div>
      <Menu label={`More for ${w.title}`} className="st-card-more">
        <MenuLink to={studioUrl(w.id)}>Open from the start</MenuLink>
        <MenuItem onSelect={() => void rename()} keys="F2">
          Rename
        </MenuItem>
        <MenuSeparator />
        <MenuHeading>Kind</MenuHeading>
        {WORK_KINDS.map((k) => (
          <MenuItem
            key={k}
            checked={w.kind === k}
            onSelect={() => void change({ kind: k }, "The kind could not be changed.")}
          >
            {KIND_NAMES[k]}
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuHeading>Standing</MenuHeading>
        {WORK_STANDINGS.map((k) => (
          <MenuItem
            key={k}
            checked={w.standing === k}
            onSelect={() => void change({ standing: k }, "The standing could not be changed.")}
          >
            {STANDING_NAMES[k]}
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuItem danger onSelect={() => void remove()}>
          Delete…
        </MenuItem>
      </Menu>
      <div className="st-card-body">
        {w.excerpt && <p className="st-excerpt">{w.excerpt}</p>}
        <p className="st-card-facts">
          {w.parts} {unitOf(w.kind, w.parts)} · {count(w.words, "word")}
        </p>
        <ProgressBar statuses={w.statuses} />
        {(w.open > 0 || w.changed > 0) && (
          <p className="st-flags">
            {w.open > 0 && <Link to={`${goOn}?tab=ledger`}>{w.open} to rule on</Link>}
            {w.changed > 0 && (
              <Link to={`${goOn}?tab=lore`}>
                Lore changed under {count(w.changed, unitOf(w.kind, 1))}
              </Link>
            )}
          </p>
        )}
      </div>
      <p className="st-card-foot">
        <span>
          {STANDING_NAMES[w.standing]} · Edited {ago(Date.parse(w.editedAt))}
        </span>
        {w.last && w.parts > 1 && <b>Continue: {w.last.title || "untitled"}</b>}
      </p>
    </li>
  );
}

/** Starting a work: what it is, and its title. Standing is not asked; it starts outside canon. */
function NewWork({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [kind, setKind] = useState<WorkKind>("story");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);

  async function create() {
    if (title.trim() === "" || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const { work } = await api.newWork({ title, kind, standing: "outside" });
      navigate(studioUrl(work.id, work.parts[0]!.id));
    } catch (err) {
      setProblem(said(err, "The work could not be made."));
      setBusy(false);
    }
  }

  return (
    <DialogFrame
      title="What are you writing?"
      className="st-dialog"
      initialFocus={field}
      onCancel={onClose}
      onSubmit={() => void create()}
    >
      <div className="st-tiles" role="group" aria-label="Kind">
        {WORK_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            className={`st-tile st-kind-${k}`}
            aria-pressed={kind === k}
            onClick={() => {
              setKind(k);
              field.current?.focus();
            }}
          >
            <i className="st-tile-icon">
              <Icon icon={KIND_ICONS[k]} size="lg" />
            </i>
            {kind === k && <Icon icon={Check} size="sm" className="st-tile-check" />}
            <b>{k === "other" ? "Something else" : KIND_NAMES[k]}</b>
            <span>{KIND_MEANS[k]}</span>
          </button>
        ))}
      </div>
      <label className="dialog-field">
        <span>Title</span>
        <input
          ref={field}
          value={title}
          maxLength={200}
          placeholder="You can change it later"
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <p className="st-hint">
        Starts <b>outside canon</b>: nothing in it can be proposed to the lore until you say so. You
        can change this any time.
      </p>
      {problem && <Problem reason={problem} />}
      <p className="dialog-actions">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <ActionButton type="submit" className="primary" disabled={busy || title.trim() === ""}>
          Start writing
        </ActionButton>
      </p>
    </DialogFrame>
  );
}

/** Which found folder to bring in, when there is more than one. */
function PickFolder({
  offers,
  onPick,
  onClose,
}: {
  offers: WorkOffer[];
  onPick: (offer: WorkOffer) => void;
  onClose: () => void;
}) {
  return (
    <DialogFrame
      title="Bring in writing you already have"
      body="Found in your library's appendices. Your files stay where they are."
      className="st-dialog"
      onCancel={onClose}
      onSubmit={onClose}
    >
      <ul className="st-folders">
        {offers.map((o) => (
          <li key={o.folder}>
            <span>
              <b>{o.title}</b>
              <small>{whatIsIn(o)}</small>
            </span>
            <button
              type="button"
              className="st-button"
              aria-label={`Review ${o.title}`}
              onClick={() => onPick(o)}
            >
              Review
            </button>
          </li>
        ))}
      </ul>
      <p className="dialog-actions">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
      </p>
    </DialogFrame>
  );
}

/**
 * The review before writing is brought in (stage 83): which files, as one work or a work each,
 * and whether the notes' flags go to the ledger. The button says what will happen.
 */
function BringIn({
  offer,
  onClose,
  onDone,
}: {
  offer: WorkOffer;
  onClose: () => void;
  onDone: (made: { id: string; title: string; more: number }) => void;
}) {
  const [title, setTitle] = useState(offer.title);
  const [chosen, setChosen] = useState(
    () => new Set(offer.files.filter((f) => f.role === "chapter").map((f) => f.path)),
  );
  const [each, setEach] = useState(offer.each);
  const [flags, setFlags] = useState(offer.flags > 0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const pieces = offer.files.filter((f) => f.role === "chapter");
  const beside = offer.files.filter((f) => f.role !== "chapter");
  const picked = offer.files.filter((f) => chosen.has(f.path));
  const words = picked.reduce((sum, f) => sum + f.words, 0);
  const n = picked.length;
  const kind: WorkKind = n > 3 ? "book" : offer.kind;
  const unit = unitOf(kind, n);
  const toggle = (path: string, on: boolean) =>
    setChosen((had) => {
      const next = new Set(had);
      if (on) next.add(path);
      else next.delete(path);
      return next;
    });
  const will = useMemo(
    () =>
      n === 0
        ? "Choose at least one file"
        : `Bring in ${each && n > 1 ? count(n, "work") : `${n} ${unit}`}, about ${round(words)} words`,
    [n, each, unit, words],
  );

  async function bring() {
    if (n === 0 || busy) return;
    setBusy(true);
    setProblem(null);
    const apart = each && n > 1;
    try {
      const { works } = await api.bringInWork({
        folder: offer.folder,
        each: apart,
        standing: "outside",
        include: picked.map((f) => f.path),
        flags: flags && !apart,
        ...(apart ? {} : { title: title.trim() || offer.title, kind }),
      });
      onDone({ id: works[0]!.id, title: works[0]!.title, more: works.length - 1 });
    } catch (err) {
      setProblem(said(err, "The writing could not be brought in."));
      setBusy(false);
    }
  }

  const list = (name: string, files: WorkOffer["files"]) =>
    files.length > 0 && (
      <fieldset className="st-files">
        <legend>
          {name} ({files.length})
        </legend>
        <ul>
          {files.map((f) => (
            <li key={f.path}>
              <label>
                <input
                  type="checkbox"
                  checked={chosen.has(f.path)}
                  onChange={(e) => toggle(f.path, e.target.checked)}
                />
                <span>{f.title}</span>
              </label>
              <small>{count(f.words, "word")}</small>
            </li>
          ))}
        </ul>
      </fieldset>
    );

  return (
    <DialogFrame
      title={`Bring in “${offer.title}”`}
      className="st-dialog st-bring"
      onCancel={onClose}
      onSubmit={() => void bring()}
    >
      <div className="st-bring-scroll">
        {!(each && n > 1) && (
          <label className="dialog-field">
            <span>Title</span>
            <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </label>
        )}
        {list(offer.each ? "Pieces" : "Chapters", pieces)}
        {list("Other files", beside)}
        {offer.flags > 0 && !(each && n > 1) && (
          <label className="st-check">
            <input type="checkbox" checked={flags} onChange={(e) => setFlags(e.target.checked)} />
            Turn the {count(offer.flags, "flag")} in the notes into ledger rows
          </label>
        )}
        {n > 1 && (
          <div className="st-radios" role="radiogroup" aria-label="How to bring them in">
            <label>
              <input type="radio" name="st-each" checked={!each} onChange={() => setEach(false)} />
              One work with {n} {unit}
            </label>
            <label>
              <input type="radio" name="st-each" checked={each} onChange={() => setEach(true)} />
              {n} separate works
            </label>
          </div>
        )}
        {problem && <Problem reason={problem} />}
      </div>
      <div className="st-bring-foot">
        <small>Your files stay where they are. This makes a copy you can edit.</small>
        <p className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <ActionButton type="submit" className="primary" disabled={busy || n === 0}>
            <span aria-live="polite">{will}</span>
          </ActionButton>
        </p>
      </div>
    </DialogFrame>
  );
}
