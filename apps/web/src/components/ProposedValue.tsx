import {
  type ProposalOperation,
  type PropValue,
  splitModelId,
  type TypeProp,
  TYPES,
} from "@frontier/schema";
import { useEffect, useId, useRef, useState } from "react";
import { api, ApiFailure, entryUrl } from "../api.ts";
import { hasDeviceKey } from "../aiKeys.ts";
import { Link } from "../nav.tsx";
import { connection } from "../sync/connection.ts";
import { useLibraryFile } from "../sync/libraryFile.ts";
import { EntryCombobox } from "./EntryCombobox.tsx";
import { useRole } from "./projectContext.ts";
import { useRefresh } from "./Shell.tsx";
import { Marked } from "./trees/ProposedRelation.tsx";
import { useToast } from "./ui/Toast.tsx";
import "./trees/ProposedRelation.css";
import "./ProposedValue.css";

const unlink = (s: string) =>
  s.replace(
    /\[\[([^\]|#]*)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g,
    (_m, t: string, shown?: string) => shown ?? t,
  );
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Marks these sentences in the text under `root` with the browser's highlight called `name`, and
 * returns what takes the marks away. As stage 33's `useMarkInProse`, for the editor's text.
 */
function markQuotes(
  root: Element | null,
  quotes: string[],
  name: string,
): (() => void) | undefined {
  const registry = typeof CSS !== "undefined" ? CSS.highlights : undefined;
  if (!registry || typeof Highlight === "undefined" || !root || quotes.length === 0) return;
  const nodes: { node: Text; start: number }[] = [];
  let all = "";
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    nodes.push({ node, start: all.length });
    all += node.data;
  }
  const at = (offset: number) => {
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (nodes[i]!.start <= offset)
        return { node: nodes[i]!.node, offset: offset - nodes[i]!.start };
    }
    return null;
  };
  const ranges: Range[] = [];
  for (const q of quotes) {
    const pattern = escapeRe(unlink(q).trim()).replace(/\s+/g, "\\s+");
    if (!pattern) continue;
    const m = new RegExp(pattern).exec(all);
    if (!m) continue;
    const a = at(m.index);
    const b = at(m.index + m[0].length);
    if (!a || !b) continue;
    const range = document.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, Math.min(b.offset, b.node.length));
    ranges.push(range);
  }
  if (ranges.length === 0) return;
  registry.set(name, new Highlight(...ranges));
  return () => void registry.delete(name);
}

/**
 * A value for one of a type's properties that the AI read in an entry's text (stage 38), as the
 * editor's Properties panel (inline, in the empty field) and the inbox both show it: the value in
 * proposal blue with a ?, how a link matched, a choice the list lacks, the sentence with the words
 * marked, and Accept, Edit and Reject.
 */
export interface PropProposal {
  proposal: string;
  op: string;
  /** The entry whose text it was read in. */
  path: string;
  /** The entry's type, for adding a choice to it. */
  typeName: string | null;
  key: string;
  kind: TypeProp["kind"];
  value: PropValue;
  quote: string;
  words: string;
  stated: boolean;
  linkPath: string | null;
  match: "title" | "alias" | "none" | null;
  maybe: string | null;
  notChoice: string | null;
  alsoRelation: boolean;
  applies?: boolean;
  /** The property as the type has it now: its choices, and the type a link points at. */
  prop?: TypeProp | undefined;
}

type PropOperation = Extract<ProposalOperation, { op: "set_prop" }>;

/** A proposal's operation in the shape every view of it shares. */
export function propProposal(
  proposal: string,
  path: string,
  typeName: string | null,
  o: PropOperation,
  applies: boolean,
  prop?: TypeProp,
): PropProposal {
  return {
    proposal,
    op: o.id,
    path,
    typeName,
    key: o.key,
    kind: o.kind,
    value: o.value,
    quote: o.quote,
    words: o.words,
    stated: o.stated,
    linkPath: o.linkPath ?? null,
    match: o.match ?? null,
    maybe: o.maybe ?? null,
    notChoice: o.notChoice ?? null,
    alsoRelation: o.alsoRelation === true,
    applies,
    prop,
  };
}

const titleOf = (path: string) => path.split("/").pop()!.replace(/\.md$/i, "");

/** Clear: said directly, a link matched to an entry, a valid choice. Accept all takes only these. */
export const isClearProp = (p: PropProposal): boolean =>
  p.stated &&
  p.notChoice === null &&
  (p.kind !== "link" || p.linkPath !== null) &&
  p.applies !== false;

/** The value in words, as the field would show it. */
export function shownValue(value: PropValue, kind: TypeProp["kind"]): string {
  if (kind === "checkbox") return value === true ? "Yes" : "No";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

/**
 * What the editor writes in the entry's text for a proposal: the server writes the same. `edit`
 * is the author's correction; for a link, an entry's path or a name.
 */
export function valueToWrite(p: PropProposal, edit?: PropValue): unknown {
  const raw = edit ?? p.value;
  switch (p.kind) {
    case "number":
      return typeof raw === "number" ? raw : Number(String(raw));
    case "checkbox":
      return raw === true || raw === "true" || raw === "yes";
    case "list":
      return (Array.isArray(raw) ? raw : String(raw).split(","))
        .map((x) => String(x).trim())
        .filter(Boolean);
    case "link": {
      const v = String(raw).trim();
      if (edit === undefined && p.linkPath) return `[[${titleOf(p.linkPath)}]]`;
      if (v.endsWith(".md")) return `[[${titleOf(v)}]]`;
      return v.startsWith("[[") ? v : `[[${v}]]`;
    }
    default:
      return String(raw).trim();
  }
}

/**
 * Whether proposing can run on this device: a model for proposing fields, and a key for its
 * provider here. `model` is the model's name, for the cost line.
 */
export function useProposer(): { model: string | null; ready: boolean } {
  const [model, setModel] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.settings().then(
      (s) => live && setModel(s.ai.models.extraction ?? null),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  if (!model) return { model: null, ready: false };
  const { provider, model: name } = splitModelId(model);
  return { model: name, ready: hasDeviceKey(provider as Parameters<typeof hasDeviceKey>[0]) };
}

/** Marks the sentence in the text under `root` while the value is pointed at or focused. */
function useMark(root: string | undefined, quote: string) {
  const undo = useRef<(() => void) | undefined>(undefined);
  const on = () => {
    if (!root) return;
    undo.current?.();
    undo.current = markQuotes(document.querySelector(root), [quote], "prop-proposed");
  };
  const off = () => {
    undo.current?.();
    undo.current = undefined;
  };
  useEffect(() => off, []);
  return { on, off };
}

/** The value's field when the author edits it before accepting, by the property's kind. */
function EditValue({
  p,
  label,
  value,
  onChange,
}: {
  p: PropProposal;
  label: string;
  value: { text: string; path: string | null };
  onChange: (next: { text: string; path: string | null }) => void;
}) {
  const id = useId();
  if (p.kind === "link") {
    return (
      <div className="rp-field">
        <span id={id}>{label}</span>
        <EntryCombobox
          labelledBy={id}
          value={value.path}
          allowNone
          {...(p.prop?.to ? { preferType: p.prop.to } : {})}
          onChange={(path, t) =>
            onChange(path ? { path, text: t } : { path: null, text: String(p.value) })
          }
        />
        {!value.path && <small>Kept as the name “{value.text}”, with no entry yet.</small>}
      </div>
    );
  }
  if (p.kind === "choice") {
    const options = p.prop?.options ?? [];
    return (
      <label>
        {label}
        <select value={value.text} onChange={(e) => onChange({ text: e.target.value, path: null })}>
          <option value="">Choose…</option>
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </label>
    );
  }
  if (p.kind === "checkbox") {
    return (
      <label>
        {label}
        <select value={value.text} onChange={(e) => onChange({ text: e.target.value, path: null })}>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </label>
    );
  }
  return (
    <label>
      {label}
      <input
        type={p.kind === "date" ? "date" : "text"}
        inputMode={p.kind === "number" ? "decimal" : undefined}
        value={value.text}
        onChange={(e) => onChange({ text: e.target.value, path: null })}
      />
    </label>
  );
}

/** "Add 'Marshal' to the choices", for an owner: the type gains the word, then it is accepted. */
function AddChoice({
  p,
  disabled,
  onAdded,
}: {
  p: PropProposal;
  disabled: boolean;
  onAdded: (word: string) => Promise<void>;
}) {
  const types = useLibraryFile(TYPES);
  const word = p.notChoice!;
  return (
    <button
      type="button"
      className="quiet rp-mini"
      disabled={disabled || !types.value || !p.typeName}
      onClick={() =>
        void (async () => {
          await types.client.change((f) => ({
            ...f,
            types: f.types.map((t) =>
              t.name === p.typeName
                ? {
                    ...t,
                    props: t.props.map((x) =>
                      x.key.toLowerCase() === p.key.toLowerCase()
                        ? { ...x, options: [...(x.options ?? []), word] }
                        : x,
                    ),
                  }
                : t,
            ),
          }));
          // The server checks a choice against the type as it is: the new word goes there first.
          await types.client.flush();
          await onAdded(word);
        })()
      }
    >
      Add “{word}” to the choices
    </button>
  );
}

/**
 * One proposed value, decided where it is shown. In the Properties panel (`inline`) `onAccept`
 * writes the value in the editor's text; the proposal is then only marked decided. In the inbox
 * Accept writes the entry's draft on the server, with Undo.
 */
export function ProposedValue({
  p,
  label,
  inline = false,
  current = false,
  canDecide = true,
  markIn,
  onAccept,
  onDecided,
}: {
  p: PropProposal;
  /** What the property is called. */
  label: string;
  inline?: boolean;
  current?: boolean;
  canDecide?: boolean;
  /** Where the entry's text is, to mark the words in while the value is pointed at. */
  markIn?: string;
  /** In the editor: writes the accepted value in the text. */
  onAccept?: (value: unknown) => void;
  onDecided?: () => void;
}) {
  const toast = useToast();
  const refresh = useRefresh();
  const { isOwner } = useRole();
  const [why, setWhy] = useState(!inline);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = {
    text:
      p.kind === "checkbox"
        ? p.value === true
          ? "yes"
          : "no"
        : p.kind === "link"
          ? String(p.value)
          : shownValue(p.value, p.kind),
    path: p.linkPath,
  };
  const [edit, setEdit] = useState(start);
  const mark = useMark(markIn, p.quote);
  const changed = edit.text !== start.text || edit.path !== start.path;
  const shown = p.kind === "link" ? (edit.path ? titleOf(edit.path) : edit.text) : edit.text;

  /** The correction sent with Accept, or undefined for the value as proposed. */
  const correction = (word?: string): PropValue | undefined => {
    if (word !== undefined) return word;
    if (!changed) return p.notChoice !== null ? String(p.value) : undefined;
    if (p.kind === "link") return edit.path ?? edit.text;
    if (p.kind === "checkbox") return edit.text === "yes";
    return edit.text;
  };

  async function accept(word?: string) {
    setBusy(true);
    setError(null);
    const value = correction(word);
    try {
      if (onAccept) {
        onAccept(valueToWrite(p, value));
        // Written in the text like any field; the decision follows when the server can be reached.
        await api.acceptProps(p.proposal, [{ op: p.op }], true).catch(() => undefined);
      } else {
        await api.acceptProps(p.proposal, [
          { op: p.op, ...(value !== undefined ? { value } : {}) },
        ]);
        refresh();
        toast({
          message: `Saved on ${titleOf(p.path)}'s entry: ${label} ${word ?? shown}.`,
          action: {
            label: "Undo",
            run: () =>
              void api.undoRelations().then((r) => {
                refresh();
                onDecided?.();
                if (!r.undone)
                  toast({ message: "It could not be undone: the entry changed since." });
              }),
          },
        });
      }
      onDecided?.();
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "It could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(decision: "reject" | "dismiss") {
    setBusy(true);
    try {
      await api.decideOperation(p.proposal, p.op, { decision });
      refresh();
      if (decision === "reject")
        toast({ message: "Rejected. It is not proposed again while its sentence stays the same." });
      onDecided?.();
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "It could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  const noChoice = p.notChoice !== null && p.value === "" && !changed;
  const valueButton = (
    <button
      type="button"
      className="pv-value"
      aria-expanded={inline ? why : undefined}
      aria-label={`Proposed ${label}: ${p.notChoice ?? shown}. Why?`}
      title="Proposed from the text. Why?"
      onMouseEnter={mark.on}
      onMouseLeave={mark.off}
      onFocus={mark.on}
      onBlur={mark.off}
      onClick={() => inline && setWhy(!why)}
      onKeyDown={(e) => {
        if (e.key === "Escape" && why && inline) {
          e.stopPropagation();
          setWhy(false);
        }
      }}
    >
      <span className="pv-text">{p.notChoice ?? shown}</span>
      <span className="pv-q" aria-hidden="true">
        ?
      </span>
    </button>
  );
  const match =
    p.kind === "link" ? (
      edit.path ? (
        <span className="rp-match">
          → entry{p.match === "alias" && edit.path === p.linkPath ? `, as “${p.value}”` : ""}
        </span>
      ) : (
        <>
          <span className="rp-match is-none">no entry yet</span>
          {p.maybe && canDecide && (
            <button
              type="button"
              className="quiet rp-mini"
              onClick={() => setEdit({ path: p.maybe, text: titleOf(p.maybe!) })}
            >
              Is this {titleOf(p.maybe)}?
            </button>
          )}
        </>
      )
    ) : null;

  return (
    <div
      className={`pv${inline ? " is-inline" : ""}${current ? " is-current" : ""}${isClearProp(p) ? "" : " is-unclear"}`}
      data-op={p.op}
      data-key={p.key}
    >
      <p className="pv-line">
        {!inline && (
          <>
            <span className="tag rp-tag pv-tag">Property</span>
            <strong>{label}:</strong>
          </>
        )}
        {valueButton}
        {match}
        {p.kind === "link" && edit.path && !inline && (
          <Link to={entryUrl(edit.path)} className="pv-open">
            {titleOf(edit.path)}
          </Link>
        )}
      </p>
      {p.notChoice !== null && (
        <p className="rp-flag is-warn pv-choice">
          Not a choice.{" "}
          {p.value !== "" ? (
            <>
              Nearest: <strong>{String(p.value)}</strong>.
            </>
          ) : (
            "The list has no choices yet."
          )}
          {isOwner && canDecide && p.applies !== false && (
            <>
              {" "}
              <AddChoice p={p} disabled={busy} onAdded={(word) => accept(word)} />
            </>
          )}
        </p>
      )}
      {why && (
        <>
          <blockquote className="operation-quote rp-quote">
            <Marked quote={p.quote} words={p.words} />
          </blockquote>
          {!p.stated && (
            <p className="rp-flag">
              Not said directly: the sentence only lets it be worked out. Check it before you
              accept.
            </p>
          )}
        </>
      )}
      {!why && !p.stated && <p className="rp-flag">Not said directly.</p>}
      {p.alsoRelation && <p className="rp-flag pv-also">Also proposed as a relation.</p>}
      {p.applies === false && (
        <p className="blocked">
          No longer applies: the sentence has changed, or the entry has a value now.
        </p>
      )}
      {editing && (
        <div className="rp-edit">
          <EditValue p={p} label={label} value={edit} onChange={setEdit} />
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {canDecide && (
        <p className="change-actions pv-actions">
          {p.applies === false ? (
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() => void decide("dismiss")}
            >
              Dismiss
            </button>
          ) : (
            <>
              <button
                type="button"
                className="primary"
                data-act="accept"
                disabled={busy || noChoice || (p.kind === "choice" && edit.text === "")}
                onClick={() => void accept()}
              >
                {editing && changed
                  ? "Accept as edited"
                  : p.notChoice !== null && !changed && p.value !== ""
                    ? `Accept ${String(p.value)}`
                    : "Accept"}
              </button>
              <button
                type="button"
                className="quiet"
                data-act="edit"
                disabled={busy}
                onClick={() => {
                  setEditing(!editing);
                  if (editing) setEdit(start);
                }}
              >
                {editing ? "Cancel" : "Edit"}
              </button>
              <button
                type="button"
                className="plain danger"
                data-act="reject"
                disabled={busy}
                onClick={() => void decide("reject")}
              >
                Reject
              </button>
            </>
          )}
        </p>
      )}
    </div>
  );
}

/** Accepts every clear value of one entry's proposal in one change, with Undo (the inbox). */
export async function acceptClearProps(items: PropProposal[]): Promise<number> {
  const clear = items.filter(isClearProp);
  if (clear.length === 0) return 0;
  await api.acceptProps(
    clear[0]!.proposal,
    clear.map((c) => ({ op: c.op })),
  );
  return clear.length;
}

/**
 * The head of the Properties panel's "As a person" (stage 38): "Accept the 3 clear ones" with
 * Undo, or, with nothing proposed, "Propose from the text" with the model's name, and what it found.
 */
export function ProposalsHead({
  path,
  list,
  empty,
  canDecide,
  writeMany,
  unwrite,
  onChanged,
}: {
  path: string;
  /** The proposals shown in empty fields. */
  list: PropProposal[];
  /** The labels of the empty fields the AI could fill. */
  empty: string[];
  canDecide: boolean;
  /** Writes several values in the editor's text in one change. */
  writeMany: (items: { key: string; value: unknown }[]) => boolean;
  /** Takes those keys out of the text again, for Undo. */
  unwrite: (keys: string[]) => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const proposer = useProposer();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const clear = list.filter(isClearProp);
  if (!canDecide) return null;

  async function acceptClear() {
    const items = clear.map((c) => ({ key: c.key, value: valueToWrite(c) }));
    if (!writeMany(items)) return;
    const sent = await api
      .acceptProps(
        clear[0]!.proposal,
        clear.map((c) => ({ op: c.op })),
        true,
      )
      .then(
        () => true,
        () => false,
      );
    onChanged();
    toast({
      message: `Accepted ${clear.length} values. The unclear ones still wait.`,
      action: {
        label: "Undo",
        run: () => {
          unwrite(items.map((i) => i.key));
          if (sent) void api.undoRelations().then(onChanged, onChanged);
        },
      },
    });
  }

  async function propose() {
    if (connection.state !== "online") {
      setSaid("Proposing needs a connection.");
      return;
    }
    setBusy(true);
    setSaid(null);
    try {
      const r = await api.proposeFields(path);
      if (!r.props) {
        const names =
          empty.length > 1 ? `${empty.slice(0, -1).join(", ")} or ${empty.at(-1)}` : empty[0];
        setSaid(`Nothing in the text for ${names}.`);
      }
      onChanged();
    } catch (err) {
      setSaid(err instanceof ApiFailure ? err.message : "The text could not be read.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pv-head">
      {clear.length > 1 && (
        <button
          type="button"
          className="quiet pv-clear"
          title="Leaves out what is not said directly, has no entry, or is not a choice"
          onClick={() => void acceptClear()}
        >
          Accept the {clear.length} clear ones
        </button>
      )}
      {list.length === 0 && empty.length > 0 && proposer.ready && (
        <p className="pv-propose">
          <button type="button" className="quiet" disabled={busy} onClick={() => void propose()}>
            {busy ? "Reading the text…" : "Propose from the text"}
          </button>
          <span className="muted"> with {proposer.model}</span>
        </p>
      )}
      {said && (
        <p className="muted pv-said" role="status">
          {said}
        </p>
      )}
    </div>
  );
}
