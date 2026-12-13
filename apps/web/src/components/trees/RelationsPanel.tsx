import { X } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "../../nav.tsx";
import { findKind, type TreesFile, type TreeTie } from "@frontier/schema";
import { readRelations } from "@frontier/vault";
import { ApiFailure, entryUrl, treeUrl } from "../../api.ts";
import {
  addTie,
  removeTie,
  treesWith,
  useRelations,
  useTargetTree,
  useTrees,
} from "../../trees/data.ts";
import {
  isClear,
  ProposedRelation,
  type RelProposal,
  TreeTarget,
  useAcceptClear,
  useMarkInProse,
} from "./ProposedRelation.tsx";
import { useDialogs } from "../Dialogs.tsx";
import { EntryCombobox } from "../EntryCombobox.tsx";
import { useCanWrite } from "../projectContext.ts";
import { IconButton } from "../ui/IconButton.tsx";
import { useToast } from "../ui/Toast.tsx";
import "../../pages/TreePage.css";
import { Loading } from "../ui/Loading.tsx";

const titleOf = (p: string) => p.split("/").pop()!.replace(/\.md$/i, "");

/**
 * The entry's In trees tab (stage 30, reshaped in stage 63): each tree the entry is in, with its
 * ties there and a way to take one out, + Add to a tree, and what the AI proposed from the text.
 * Ties are kept in the trees; nothing here changes the entry.
 */
export function RelationsPanel({
  path,
  text,
  onChanged,
}: {
  path: string;
  /** The entry's text as shown: an old `relations:` list in it is pointed out, not read. */
  text: string;
  editable?: boolean;
  onChanged: () => void;
}) {
  // A reader sees the trees and the ties, and none of the controls that change them.
  const canWrite = useCanWrite();
  const relations = useRelations();
  const trees = useTrees();
  const navigate = useNavigate();
  const toast = useToast();
  const dialogs = useDialogs();
  const ids = useId();
  const oldList = useMemo(() => readRelations(text), [text]);
  const [target, setTarget, treeList] = useTargetTree();
  const [word, setWord] = useState("parent");
  const [who, setWho] = useState<{ path: string; title: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Stage 33: what the AI proposed from this entry's text, and from others that name it.
  const response = relations.response;
  const proposed = useMemo(() => response?.proposed ?? [], [response]);
  const asRel = (p: (typeof proposed)[number]): RelProposal => ({ ...p, applies: true });
  const mine = proposed.filter((p) => p.path === path).map(asRel);
  const naming = proposed.filter((p) => p.path !== path && p.whoPath === path).map(asRel);
  const acceptClear = useAcceptClear();
  const list = useRef<HTMLDivElement>(null);
  useMarkInProse(mine.map((p) => p.quote));

  if (relations.state === "loading" || trees.state === "loading" || !response)
    return <Loading label="Loading the trees" />;
  const kinds = response.kinds;
  const words = kinds.flatMap((kd) => (kd.reverse ? [kd.name, kd.reverse] : [kd.name]));
  const people = new Map(response.people.map((p) => [p.key, p]));
  const name = (key: string) =>
    people.get(key)?.title ?? (key.startsWith("?") ? key.slice(1) : titleOf(key));
  const change = (fn: (f: TreesFile) => TreesFile) => trees.client.change(fn);
  const mineIn = treesWith(treeList, path);

  /** A tie as this entry would say it: "child of Corin", "partner of Garrow", "rival of Odo". */
  const said = (x: TreeTie) => {
    const k = findKind(kinds, x.kind)?.kind;
    const other = x.a === path ? x.b : x.a;
    if (x.with === path) return { text: `parent of`, other: x.b };
    if (!k?.reverse) return { text: `${x.kind}`, other };
    if (k.family) return { text: x.a === path ? "parent of" : "child of", other };
    return { text: x.a === path ? `${k.reverse}` : k.name, other };
  };

  async function add() {
    if (!who || !target || busy) return;
    setBusy(true);
    setError(null);
    try {
      let what = word;
      if (word === "+new") {
        const made = await newKind();
        if (!made) return;
        what = made;
      }
      await addTie(change, response!, target, what, path, who.path);
      toast({
        message: `Added to ${treeList.find((t) => t.id === target)?.name}: ${what} ${who.title}. This entry was not changed.`,
      });
      setWho(null);
      onChanged();
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "It could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  /** Makes a kind of relation where it is typed: its word, and its other way round if it has one. */
  async function newKind(): Promise<string | null> {
    const made = (
      await dialogs.prompt({
        title: "A new kind of relation",
        label: "Word, as said of this entry",
        placeholder: "apprentice of",
        action: "Next",
      })
    )?.trim();
    if (!made) return null;
    if (findKind(kinds, made)) return made;
    const reverse = (
      await dialogs.prompt({
        title: `The other way round from “${made}”`,
        body: "What would be said of the other one, such as “master of” for “apprentice of”. Leave it empty if it reads the same both ways, as “rival” does.",
        label: "Other way round",
        action: "Make the kind",
      })
    )?.trim();
    if (reverse === undefined) return null;
    await trees.client.change((f: TreesFile) => ({
      ...f,
      kinds: [...(f.kinds ?? []), { name: made, ...(reverse ? { reverse } : {}) }],
    }));
    await relations.reload();
    return made;
  }

  return (
    <div className="tr-rel-panel">
      {mineIn.length === 0 ? (
        <p className="tr-muted">Not in any tree yet.</p>
      ) : (
        mineIn.map(({ tree, ties }) => (
          <section key={tree.id} className="tr-sec tr-in-tree">
            <h3>
              <span>{tree.name}</span>
              <Link to={treeUrl(tree.id)} className="tr-add-link">
                Open {tree.look === "board" ? "board" : "tree"}
              </Link>
            </h3>
            {ties.length === 0 ? (
              <p className="tr-muted">
                {tree.start === path ? "Where the tree starts." : "On the board, with no tie yet."}
              </p>
            ) : (
              <ul className="tr-written">
                {ties.map((x) => {
                  const s = said(x);
                  return (
                    <li key={x.id}>
                      <span className="tr-written-word">{s.text}</span>
                      <span>
                        <button
                          type="button"
                          className="plain"
                          onClick={() => {
                            const to = people.get(s.other)?.path;
                            if (to) navigate(entryUrl(to));
                          }}
                        >
                          {name(s.other)}
                        </button>
                        {x.how && <span className="tr-muted"> · {x.how}</span>}
                        {x.when && <span className="tr-muted"> · {x.when}</span>}
                      </span>
                      {canWrite && (
                        <IconButton
                          label={`Take “${s.text} ${name(s.other)}” out of ${tree.name}`}
                          icon={X}
                          size="sm"
                          onClick={() => {
                            void removeTie(change, tree.id, x.id);
                            onChanged();
                          }}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ))
      )}
      {canWrite && treeList.length > 0 && (
        <section className="tr-sec">
          <h3>Add to a tree</h3>
          <div className="tr-add-row">
            <label className="sr-only" htmlFor={`${ids}-t`}>
              Tree
            </label>
            <select
              id={`${ids}-t`}
              value={target ?? ""}
              onChange={(e) => setTarget(e.target.value)}
            >
              {treeList.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <label className="sr-only" htmlFor={`${ids}-w`}>
              Relation
            </label>
            <select id={`${ids}-w`} value={word} onChange={(e) => setWord(e.target.value)}>
              {words.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
              <option value="+new">+ A new kind…</option>
            </select>
            <span id={`${ids}-who`} className="sr-only">
              Who
            </span>
            <EntryCombobox
              labelledBy={`${ids}-who`}
              value={who?.path ?? null}
              onChange={(p, t) => setWho(p ? { path: p, title: t } : null)}
            />
            <button
              type="button"
              className="primary"
              disabled={!who || busy}
              onClick={() => void add()}
            >
              Add
            </button>
          </div>
          {error && (
            <p className="tr-error" role="alert">
              {error}
            </p>
          )}
          <p className="tr-muted">
            Reads as: {who ? who.title : "the entry you pick"} is {titleOf(path)}&rsquo;s{" "}
            {word === "+new" ? "…" : word}. The tie is kept in the tree; this entry is not changed.
          </p>
        </section>
      )}
      {canWrite && treeList.length === 0 && (
        <p className="tr-muted">
          <Link to="/trees">Make a tree</Link> to show how this entry relates to others.
        </p>
      )}
      {(mine.length > 0 || naming.length > 0) && (
        <div ref={list} className="tr-proposals">
          {canWrite && <TreeTarget />}
          {mine.length > 0 && (
            <section className="tr-sec">
              <h3>
                <span>Proposed from the text · {mine.length}</span>
                {canWrite && mine.filter(isClear).length > 1 && (
                  <button
                    type="button"
                    className="tr-add-link"
                    onClick={async () => {
                      await acceptClear(mine);
                      onChanged();
                    }}
                  >
                    Accept the {mine.filter(isClear).length} clear ones
                  </button>
                )}
              </h3>
              <ul className="tr-plist">
                {mine.map((p) => (
                  <li key={p.op}>
                    <ProposedRelation p={p} tag={false} compact onDecided={() => onChanged()} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {naming.length > 0 && (
            <section className="tr-sec">
              <h3>Proposed in other entries · {naming.length}</h3>
              <ul className="tr-plist">
                {naming.map((p) => (
                  <li key={p.op}>
                    <ProposedRelation
                      p={p}
                      tag={false}
                      compact
                      heading={
                        <p className="tr-muted">
                          From <Link to={entryUrl(p.path)}>{titleOf(p.path)}</Link>&rsquo;s text
                        </p>
                      }
                      onDecided={() => onChanged()}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      {oldList.items.length > 0 && (
        <p className="tr-muted tr-old-list">
          This entry&rsquo;s text still has a relations list ({oldList.items.length}{" "}
          {oldList.items.length === 1 ? "item" : "items"}). Trees no longer read it; the Trees page
          offers to take such lists out.
        </p>
      )}
    </div>
  );
}
