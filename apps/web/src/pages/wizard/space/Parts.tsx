/** Small pieces the stages of the space level share: the change type, the entry box, "Coming later" and a plain list. */
import { type ReactNode, useState } from "react";
import { entryUrl } from "../../../api.ts";
import { useDeviceKeys } from "../../../aiKeys.ts";
import { ActionButton } from "../../../components/ui/ActionButton.tsx";
import { Link } from "../../../nav.tsx";
import { useProjectWork } from "../../../projectWork.ts";
import type { WorldInputs } from "../../../wizard/index.ts";
import { cleanTitle } from "../../../wizard/export/entries.ts";
import type { SpaceInputs } from "../../../wizard/space/index.ts";
import { makeEntry, useEntryStatus } from "../features/entryLink.ts";
import { noteFilesMade } from "../features/store.ts";

/** One undoable change to the space record (see `editSpace`). `key` merges a run of changes into one undo step. */
export type SpaceChange = (
  label: string,
  fn: (space: SpaceInputs, draft: WorldInputs) => void,
  key?: string,
) => void;

/** A box that says what is not built yet, so a gap is never mistaken for a missing feature. */
export function ComingLater({ children, id }: { children: ReactNode; id: string }) {
  return (
    <p className="ws-hint ws-later sp-later" data-testid={`later-${id}`}>
      <b>Coming later:</b> {children}
    </p>
  );
}

/** The path an item's entry would have in the project library. */
export function spaceEntryPath(name: string): string | null {
  const title = cleanTitle(name);
  return title ? `Space/${title}.md` : null;
}

function entryText(
  title: string,
  kind: string,
  worldName: string,
  facts: readonly string[],
  note: string,
  paragraphs?: readonly string[],
): string {
  const t = cleanTitle(title);
  const lines = [
    "---",
    "type: place",
    `tags: [${kind}]`,
    "---",
    `# ${t}`,
    "",
    `A ${kind} in ${worldName}.`,
    "",
  ];
  if (paragraphs?.length) lines.push(...paragraphs.flatMap((p) => [p.trim(), ""]));
  lines.push("## From the world", "", ...facts.map((f) => `- ${f}`), "");
  if (note.trim()) lines.push("## Notes", "", note.trim(), "");
  return lines.join("\n");
}

/**
 * The encyclopedia entry of a named thing, as for every place of the surface: no entry, a skeleton
 * made from what the wizard worked out, or a draft the AI writes (only when a key is set) that the
 * author accepts or discards. The link is kept in the world, as one undoable step.
 */
export function EntryBox({
  name,
  kind,
  facts,
  note,
  worldName,
  path,
  onLink,
}: {
  name: string;
  /** "star", "plane", "constellation": a word for the kind of thing. */
  kind: string;
  facts: readonly string[];
  note: string;
  worldName: string;
  path: string | undefined;
  onLink: (path: string | null) => void;
}) {
  const work = useProjectWork();
  const hasKey = Object.keys(useDeviceKeys().keys).length > 0;
  const [again, setAgain] = useState(0);
  const status = useEntryStatus(work, path ?? null, again);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");
  const [draft, setDraft] = useState<string[] | null>(null);
  const wanted = spaceEntryPath(name);

  async function create(paragraphs?: string[]) {
    if (!wanted || busy) return;
    setBusy(true);
    setProblem("");
    try {
      const result = await makeEntry(
        work,
        wanted,
        entryText(name, kind, worldName, facts, note, paragraphs),
      );
      if (result === "made") noteFilesMade(1);
      onLink(wanted);
      setAgain((n) => n + 1);
      setDraft(null);
      setMessage(
        result === "made"
          ? `Made the entry ${wanted}. It is waiting in your unsaved changes.`
          : `An entry at ${wanted} was already there, so this is linked to it and nothing was written.`,
      );
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The entry could not be made.");
    } finally {
      setBusy(false);
    }
  }

  async function ask() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setProblem("");
    setMessage("");
    try {
      const { draft: d } = await work.api.draftPlaceEntry({
        world: worldName,
        name,
        kind,
        facts: facts.slice(0, 30),
        neighbours: [],
        note,
      });
      setDraft(d.paragraphs);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The draft could not be made.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="wf-entry sp-entry" data-testid="space-entry">
      <legend>Encyclopedia entry</legend>
      {path ? (
        <div className="wf-linked">
          {status === "missing" ? (
            <p role="status">
              The entry <b>{path}</b> was deleted.
            </p>
          ) : (
            <p>
              Linked to <b>{path}</b>
              {status === "checking" ? " …" : ""}
            </p>
          )}
          <div className="wf-actions">
            {status !== "missing" && (
              <Link className="wf-open" to={entryUrl(path)}>
                Open entry
              </Link>
            )}
            {status === "missing" && (
              <ActionButton
                className="ww-ghost"
                disabled={busy || !wanted}
                onClick={() => void create()}
              >
                Make it again
              </ActionButton>
            )}
            <button type="button" className="ww-ghost" onClick={() => onLink(null)}>
              Unlink
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="ww-seg" role="group" aria-label="Entry choice">
            <button type="button" aria-pressed={!draft}>
              No entry
            </button>
            <ActionButton
              disabled={!wanted || busy}
              title={wanted ? "A skeleton entry with what the wizard worked out" : "Name it first"}
              onClick={() => void create()}
            >
              Make an entry
            </ActionButton>
            <ActionButton
              aria-pressed={!!draft}
              disabled={!wanted || busy || !hasKey}
              title={
                !hasKey
                  ? "Needs an AI key set up on this device (Settings)"
                  : "The AI writes a short entry from the facts; you accept or discard it"
              }
              onClick={() => void ask()}
            >
              Draft with AI
            </ActionButton>
          </div>
          {!wanted && <p className="ww-hint">Give it a name to be able to make an entry of it.</p>}
        </>
      )}
      {draft && (
        <div className="wf-draft" role="group" aria-label="AI draft">
          <p className="ww-hint">
            The AI wrote this. Change it if you like, then accept or discard.
          </p>
          <textarea
            aria-label="AI draft"
            rows={7}
            value={draft.join("\n\n")}
            onChange={(e) => setDraft(e.target.value.split(/\n{2,}/))}
          />
          <div className="wf-actions">
            <ActionButton
              className="ww-ghost"
              disabled={busy}
              onClick={() => void create(draft.filter((p) => p.trim()))}
            >
              Accept
            </ActionButton>
            <button type="button" className="ww-ghost" onClick={() => setDraft(null)}>
              Discard
            </button>
          </div>
        </div>
      )}
      {message && (
        <p className="ww-hint" role="status">
          {message}
        </p>
      )}
      {problem && (
        <p className="ww-hint sp-problem" role="alert">
          {problem}
        </p>
      )}
    </fieldset>
  );
}

/** A text box that commits on blur or Enter, so typing a name is one undo step. */
export function TextField({
  label,
  value,
  onCommit,
  placeholder,
  multiline,
  maxLength = 80,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  maxLength?: number;
}) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  const commit = () => {
    const t = multiline ? text : text.trim();
    if (t !== value) onCommit(t);
  };
  return (
    <label className="sp-text">
      <span>{label}</span>
      {multiline ? (
        <textarea
          rows={4}
          value={text}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
        />
      ) : (
        <input
          type="text"
          value={text}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
          }}
        />
      )}
    </label>
  );
}

/** The point of an SVG pointer event in the SVG's own units. */
export function svgPoint(
  svg: SVGSVGElement,
  e: { clientX: number; clientY: number },
): [number, number] {
  const m = svg.getScreenCTM();
  if (!m) return [0, 0];
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
  return [p.x, p.y];
}
