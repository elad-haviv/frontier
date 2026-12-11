import { Plus } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "../nav.tsx";
import type { TreeLine, TreeLook, TreesFile } from "@frontier/schema";
import { api, treeUrl } from "../api.ts";
import { DialogFrame } from "../components/Dialogs.tsx";
import { EntryCombobox } from "../components/EntryCombobox.tsx";
import { useCanWrite } from "../components/projectContext.ts";
import { usePhone } from "../components/Shell.tsx";
import { useAsync } from "../useAsync.ts";
import { FindRelations } from "../components/trees/FindRelations.tsx";
import "../components/trees/ProposedRelation.css";
import { usePageTitle } from "../components/shell/panels.tsx";
import { TreeShape } from "../components/trees/TreeDrawing.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { Progress } from "../components/ui/Progress.tsx";
import { useScope, useShortcut } from "../keys.ts";
import { factsReachable, kindsOf, type RelationsResponse, tiesOfFacts } from "@frontier/schema";
import { boardKeys, BoardShape } from "../components/trees/Board.tsx";
import { useToast } from "../components/ui/Toast.tsx";
import { ApiFailure } from "../api.ts";
import { newTreeId, treeGraph, useRelations, useTrees, writtenGraph } from "../trees/data.ts";
import { biggestFamily, layoutTree, title } from "../trees/model.ts";
import "./TreePage.css";

const LOOKS: {
  look: TreeLook;
  title: string;
  sub: string;
  kind: string;
  dir: "down" | "right";
  glyph: string;
}[] = [
  {
    look: "family",
    title: "Family tree",
    sub: "Parents and partners, by generation",
    kind: "parent",
    dir: "down",
    glyph:
      "M4 2h14v8H4z M26 2h14v8H26z M18 6h8 M22 6v12 M12 18h20 M12 18v6 M32 18v6 M5 24h14v8H5z M25 24h14v8H25z",
  },
  {
    look: "descent",
    title: "Descent",
    sub: "What descends from what, left to right",
    kind: "descends from",
    dir: "right",
    glyph: "M1 13h12v8H1z M13 17h5 M18 6v22 M18 6h6 M18 28h6 M24 2h12v8H24z M24 24h12v8H24z",
  },
  {
    look: "hierarchy",
    title: "Hierarchy",
    sub: "Who serves or reports to whom",
    kind: "serves",
    dir: "down",
    glyph:
      "M15 1h14v8H15z M22 9v6 M8 15h28 M8 15v7 M22 15v7 M36 15v7 M2 22h12v8H2z M16 22h12v8H16z M30 22h12v8H30z",
  },
  {
    look: "board",
    title: "Board",
    sub: "Place cards by hand, tie them with any word",
    kind: "tie",
    dir: "down",
    glyph: "M2 3h14v8H2z M28 2h14v8H28z M14 24h14v8H14z M16 7L28 6 M9 11L19 24 M35 10L23 24",
  },
];

/** The look the New tree dialog no longer offers, for trees made with it. */
const OLD_LOOK = { look: "other" as const, title: "Tree" };

/** The Trees page (stage 30): a card for each saved tree, and the New tree dialog. */
export function TreesPage() {
  const trees = useTrees();
  const relations = useRelations();
  const phone = usePhone();
  const navigate = useNavigate();
  // A reader opens the trees and the relations; making and changing them is for writers.
  const canWrite = useCanWrite();
  const [making, setMaking] = useState<{ start?: string } | null>(null);
  const [finding, setFinding] = useState(false);
  // AI is set up when this person has chosen a model for proposing fields (stage 31f: per device keys).
  const aiOn = useAsync(() => api.settings(), "trees-ai");
  const proposing = aiOn.state === "ready" && aiOn.value.ai.models.extraction !== null;
  usePageTitle("Trees");
  useScope("trees");
  useShortcut("trees.new", () => {
    if (!canWrite) return false;
    setMaking({});
  });

  if (trees.state === "failed")
    return <Problem reason={trees.error ?? "The trees could not be read."} />;
  if (trees.state === "loading") return <Progress label="Loading the trees" />;
  const list = trees.value?.trees ?? [];
  const response = relations.response;
  // Stage 63: the relations entries still write are only read, to start a tree from them.
  const g = response ? writtenGraph(response) : null;
  const family = g ? biggestFamily(g) : null;

  async function quick() {
    if (!family || !g || !response) return;
    const id = newTreeId();
    const name = `House ${title(g, family.start).split(" ").slice(-1)[0]}`;
    const line: TreeLine = {
      id,
      name,
      kind: "parent",
      look: "family",
      start: family.start,
      dir: "down",
    };
    const ties = tiesOfFacts(factsReachable(response.written, response.kinds, line));
    await trees.client.change((f) => ({
      ...f,
      trees: [...f.trees, { ...line, ties, copied: ties.length }],
    }));
    navigate(treeUrl(id));
  }

  return (
    <article className="tr-list-page">
      <header className="tr-list-head">
        <h1>Trees</h1>
        {list.length > 0 && (
          <span className="tr-muted">{list.length === 1 ? "1 tree" : `${list.length} trees`}</span>
        )}
        <span className="tr-spacer" />
        {canWrite && list.length > 0 && !phone && (
          <button type="button" className="primary" onClick={() => setMaking({})}>
            <Icon icon={Plus} size="sm" /> New tree <kbd>N</kbd>
          </button>
        )}
      </header>
      {relations.state === "failed" && (
        <Problem reason={relations.error ?? "The relations could not be read."} />
      )}
      {canWrite && response && <ClearWritten response={response} />}
      {!canWrite ? null : proposing ? (
        (relations.response?.unread ?? 0) > 0 && (
          <div className="tr-findcard">
            <p>
              <b>
                {relations.response!.unread}{" "}
                {relations.response!.unread === 1 ? "entry has" : "entries have"} never been read
                for relations.
              </b>{" "}
              Frontier&rsquo;s AI can read them and propose the relations they state, each with its
              sentence, for you to accept or reject.
            </p>
            <button type="button" className="primary" onClick={() => setFinding(true)}>
              Find relations…
            </button>
          </div>
        )
      ) : (
        <p className="tr-muted tr-ai-note">
          <Link to="/settings/you/ai-models/extraction">Choose a model for proposing fields</Link>{" "}
          to have relations proposed from your entries.
        </p>
      )}
      {finding && (
        <FindRelations unread={relations.response?.unread ?? 0} onClose={() => setFinding(false)} />
      )}
      {list.length === 0 ? (
        <div className="tr-empty">
          <svg width="120" height="80" viewBox="0 0 120 80" aria-hidden="true">
            <g fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="44" y="4" width="32" height="16" rx="4" />
              <rect x="8" y="58" width="32" height="16" rx="4" />
              <rect x="44" y="58" width="32" height="16" rx="4" />
              <rect x="80" y="58" width="32" height="16" rx="4" strokeDasharray="4 3" />
              <path d="M60 20 C60 40 24 38 24 58 M60 20 V58 M60 20 C60 40 96 38 96 58" />
            </g>
          </svg>
          <h2>No trees yet</h2>
          <p>
            A tree is a canvas for how entries relate: a family, the descent of a kind of creature,
            a pantheon, a chain of command, or a board of anything tied to anything. Its ties are
            kept in the tree, so the entries stay as you wrote them.
          </p>
          {canWrite ? (
            <>
              <button type="button" className="primary" onClick={() => setMaking({})}>
                New tree
              </button>
              {family && g && (
                <button type="button" onClick={() => void quick()}>
                  Make a tree from {title(g, family.start)} · {family.size} people related in their
                  entries
                </button>
              )}
            </>
          ) : (
            <p className="tr-muted">A writer or an owner of the project can make one.</p>
          )}
        </div>
      ) : (
        <ul className="tr-grid">
          {list.map((t) => (
            <li key={t.id}>
              <TreeCard tree={t} response={response} />
            </li>
          ))}
          {canWrite && !phone && (
            <li>
              <button type="button" className="tr-new-tile" onClick={() => setMaking({})}>
                + New tree
              </button>
            </li>
          )}
        </ul>
      )}
      {canWrite && phone && list.length > 0 && (
        <button
          type="button"
          className="tr-fab"
          aria-label="New tree"
          onClick={() => setMaking({})}
        >
          <Icon icon={Plus} />
        </button>
      )}
      {making && canWrite && (
        <NewTree
          onCancel={() => setMaking(null)}
          onMake={async (line) => {
            await trees.client.change((f: TreesFile) => ({ ...f, trees: [...f.trees, line] }));
            setMaking(null);
            navigate(treeUrl(line.id));
          }}
          response={response}
        />
      )}
    </article>
  );
}

function TreeCard({ tree, response }: { tree: TreeLine; response: RelationsResponse | null }) {
  const g = useMemo(() => (response ? treeGraph(response, tree) : null), [response, tree]);
  const board = tree.look === "board";
  const L = useMemo(
    () => (g && !board ? layoutTree(g, { ...tree, gens: undefined, folded: [] }) : null),
    [g, tree, board],
  );
  const look = (LOOKS.find((l) => l.look === tree.look) ?? OLD_LOOK).title;
  const size = board ? boardKeys(tree).length : (L?.nodes.size ?? 0);
  const ties = tree.ties?.length ?? 0;
  return (
    <Link to={treeUrl(tree.id)} className="tr-card-link">
      <span className="tr-pic">
        {L ? <TreeShape layout={L} /> : board && <BoardShape tree={tree} />}
      </span>
      <span className="tr-card-text">
        <span className="tr-card-title">{tree.name}</span>
        <span className="tr-muted">
          <span className="tr-badge">{look}</span>
          {`${size} ${size === 1 ? "entry" : "entries"} · ${ties} ${ties === 1 ? "tie" : "ties"}`}
        </span>
        <span className="tr-muted">
          from {g ? title(g, tree.start) : tree.start.split("/").pop()?.replace(/\.md$/, "")}
        </span>
      </span>
    </Link>
  );
}

const HIDE_CLEAR = "frontier.trees.keepWritten";

/**
 * Stage 63: entries that still have a `relations:` list, which nothing reads any more. Offers to
 * take the lists out, as unpublished changes to review; "Keep them" hides the offer on this device.
 */
function ClearWritten({ response }: { response: RelationsResponse }) {
  const toast = useToast();
  const paths = useMemo(
    () => [...new Set(response.written.flatMap((f) => f.sources.map((x) => x.path)))],
    [response],
  );
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDE_CLEAR) === String(paths.length);
    } catch {
      return false;
    }
  });
  const [busy, setBusy] = useState(false);
  if (paths.length === 0 || hidden) return null;
  const n = paths.length;
  return (
    <div className="tr-findcard tr-clear-written" role="note">
      <p>
        <b>
          {n} {n === 1 ? "entry still has" : "entries still have"} a relations list in{" "}
          {n === 1 ? "its" : "their"} text.
        </b>{" "}
        Trees keep their own ties now and no longer read these lists; each tree copied what it drew.
        You can take the lists out of the entries. You review the changes before they are published.
      </p>
      <button
        type="button"
        className="tr-chip-btn"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await api.clearRelations(paths);
            toast({
              message: `Took the relations lists out of ${r.cleared} ${r.cleared === 1 ? "entry" : "entries"}${r.skipped.length ? `; ${r.skipped.length} could not be changed` : ""}. Review them under your unpublished changes.`,
            });
            setHidden(true);
          } catch (err) {
            toast({
              message: err instanceof ApiFailure ? err.message : "They could not be changed.",
            });
          } finally {
            setBusy(false);
          }
        }}
      >
        Remove them from the entries…
      </button>
      <button
        type="button"
        className="quiet"
        onClick={() => {
          try {
            localStorage.setItem(HIDE_CLEAR, String(n));
          } catch {
            /* for this visit only */
          }
          setHidden(true);
        }}
      >
        Keep them
      </button>
    </div>
  );
}

function NewTree({
  response,
  onCancel,
  onMake,
}: {
  response: RelationsResponse | null;
  onCancel: () => void;
  onMake: (line: TreeLine) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [look, setLook] = useState<TreeLook>("family");
  const [other, setOther] = useState("");
  const [start, setStart] = useState<{ path: string; title: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const nameBox = useRef<HTMLInputElement>(null);
  const [fromWritten, setFromWritten] = useState(true);
  const choice = LOOKS.find((l) => l.look === look)!;
  const kinds = response?.kinds ?? kindsOf(undefined);
  const otherKinds = kinds.filter((k) => k.reverse && !k.family);
  const kind = look === "hierarchy" ? other || choice.kind : choice.kind;
  const ready = name.trim() !== "" && start !== null && !busy;
  // Stage 63: relations entries still write round the start can be copied in, once.
  const line: TreeLine | null = start
    ? { id: "", name: name.trim(), kind, look, start: start.path, dir: choice.dir }
    : null;
  const written = useMemo(
    () =>
      line && response
        ? look === "board"
          ? response.written.filter((f) => f.a === line.start || f.b === line.start)
          : factsReachable(response.written, kinds, line)
        : [],
    [response, start?.path, kind, look],
  );

  async function make() {
    if (!ready || !line) return;
    setBusy(true);
    const ties = fromWritten ? tiesOfFacts(written) : [];
    await onMake({
      ...line,
      id: newTreeId(),
      ties,
      ...(ties.length ? { copied: ties.length } : {}),
      ...(look === "board" ? { cards: [line.start] } : {}),
    });
  }

  return (
    <DialogFrame
      title="New tree"
      onCancel={onCancel}
      onSubmit={() => void make()}
      initialFocus={nameBox}
      className="tr-new"
    >
      <label className="dialog-field">
        Name
        <input
          ref={nameBox}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="House Vane, The wyrm lines…"
        />
      </label>
      <fieldset className="tr-looks">
        <legend>What it shows</legend>
        {LOOKS.map((l) => (
          <button
            key={l.look}
            type="button"
            className="tr-look"
            aria-pressed={look === l.look}
            onClick={() => setLook(l.look)}
          >
            <svg viewBox="0 0 44 34" aria-hidden="true">
              <path d={l.glyph} />
            </svg>
            <span>
              <b>{l.title}</b>
              <span>{l.sub}</span>
            </span>
          </button>
        ))}
      </fieldset>
      {look === "hierarchy" && otherKinds.length > 1 && (
        <label className="dialog-field">
          Built from
          <select value={kind} onChange={(e) => setOther(e.target.value)}>
            {otherKinds.map((k) => (
              <option key={k.name} value={k.name}>
                {k.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="dialog-field">
        <span id="tr-start-label">Start from</span>
        <EntryCombobox
          labelledBy="tr-start-label"
          value={start?.path ?? null}
          onChange={(path, t) => setStart(path ? { path, title: t } : null)}
        />
        <span className="tr-muted">
          {look === "family"
            ? "A founder, or the oldest ancestor you know."
            : look === "descent"
              ? "The oldest form."
              : look === "board"
                ? "The first card on the board."
                : "Who is at the top."}{" "}
          You can start from someone else later.
        </span>
      </div>
      {written.length > 0 && (
        <label className="tr-check">
          <input
            type="checkbox"
            checked={fromWritten}
            onChange={(e) => setFromWritten(e.target.checked)}
          />
          <span>
            Start from the relations already written in entries{" "}
            <span className="tr-muted">
              ({written.length} found round {start?.title}; copied into this tree, the entries are
              not changed)
            </span>
          </span>
        </label>
      )}
      <p className="tr-muted">The ties you add are kept in this tree.</p>
      <p className="dialog-actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="primary" disabled={!ready}>
          Make the tree
        </button>
      </p>
    </DialogFrame>
  );
}
