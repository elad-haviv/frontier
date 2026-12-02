/** Small pieces the stages of the space level share: the change type, the entry box, "Coming later" and a plain list. */
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useState,
} from "react";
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

/** A small compass for a map drawn from above: an arrow with "N" above it, pointing up. `x` and `y` are its middle. */
export function Compass({ x, y }: { x: number; y: number }) {
  return (
    <g className="sp-compass" aria-hidden="true" data-testid="compass">
      <text x={x} y={y - 2.6} textAnchor="middle" className="sp-label sp-label-compass">
        N
      </text>
      <path
        d={`M${x} ${y - 1.6}V${y + 5}M${x - 1.2} ${y - 0.2}L${x} ${y - 1.8}L${x + 1.2} ${y - 0.2}`}
      />
    </g>
  );
}

/**
 * Keyboard use of a picture: one item of the map is tabbable at a time (the last one focused, or
 * the first), the arrow keys move the focus to the nearest item in that direction. Items carry
 * `data-nav="id"`. Spread `props` on the map's `<svg>` and give each item `tabIndex={tab(id, first)}`.
 */
export function useMapNav() {
  const [active, setActive] = useState("");
  const tab = (id: string, first: boolean): 0 | -1 => ((active ? active === id : first) ? 0 : -1);
  const props = {
    tabIndex: -1,
    onFocus: (e: React.FocusEvent<SVGElement>) => {
      const n = (e.target as Element).closest("[data-nav]");
      if (n) setActive(n.getAttribute("data-nav") ?? "");
    },
    onKeyDown: (e: KeyboardEvent<SVGElement>) => {
      if (e.key === "Escape") {
        // Back to the map itself: the next Tab leaves it, the arrow keys no longer move between items.
        e.currentTarget.focus();
        return;
      }
      if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
      const dir: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      };
      const d = dir[e.key];
      const cur = (e.target as Element).closest("[data-nav]");
      if (!d || !cur) return;
      const c = cur.getBoundingClientRect();
      const cx = c.left + c.width / 2;
      const cy = c.top + c.height / 2;
      let best: { el: Element; score: number } | null = null;
      for (const el of Array.from(e.currentTarget.querySelectorAll("[data-nav]"))) {
        if (el === cur) continue;
        const r = el.getBoundingClientRect();
        const dx = r.left + r.width / 2 - cx;
        const dy = r.top + r.height / 2 - cy;
        const along = dx * d[0] + dy * d[1];
        if (along <= 0) continue;
        const score = along + 2 * Math.abs(dx * d[1] - dy * d[0]);
        if (!best || score < best.score) best = { el, score };
      }
      if (best) {
        e.preventDefault();
        (best.el as SVGElement).focus();
      }
    },
  };
  return { tab, props };
}

/** The ring drawn round the focused item of a map (an outline is not drawn on SVG parts). */
export function FocusRing({ x, y, r }: { x: number; y: number; r: number }) {
  return <circle cx={x} cy={y} r={r} className="sp-focusring" aria-hidden="true" />;
}

/**
 * Label size in CSS pixels, not picture units: a map shown small (a phone) would otherwise print
 * its words at 5 px. Returns a style that sets `--sp-fs`, the font size of every label in the map's units.
 */
export function useLabelSize(
  ref: RefObject<SVGSVGElement | null>,
  vbWidth: number,
  vbHeight: number,
  px = 13,
): { style: CSSProperties | undefined; fs: number } {
  const [fs, setFs] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const scale = Math.min(
        el.clientWidth / vbWidth,
        Number.isFinite(vbHeight) ? el.clientHeight / vbHeight : Infinity,
      );
      if (scale > 0) setFs(Math.round((Math.max(12, Math.min(16, px)) / scale) * 100) / 100);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, vbWidth, vbHeight, px]);
  return { style: fs ? ({ "--sp-fs": `${fs}px` } as CSSProperties) : undefined, fs };
}

/** On a phone the card of a picked thing is below the map: a link back up to it. */
export function BackToMap() {
  return (
    <button
      type="button"
      className="ww-link sp-back-map"
      onClick={() =>
        document.querySelector(".ws-center")?.scrollIntoView({ block: "start", behavior: "smooth" })
      }
    >
      &uarr; Back to the map
    </button>
  );
}

/** After a press on a map, bring the card of the picked thing into view (on a phone, where it is below the map). */
export function revealCard(): void {
  if (!window.matchMedia("(max-width: 48rem)").matches) return;
  window.setTimeout(
    () => document.querySelector(".ws-inspector .sp-card")?.scrollIntoView({ block: "start" }),
    60,
  );
}

/** Under a scrolling list: how many rows are out of sight. Nothing when all five visible rows are all there is. */
export function MoreRows({ count }: { count: number }) {
  if (count <= 5) return null;
  return (
    <p className="sp-more" data-testid="more-rows">
      {count - 5} more, scroll the list
    </p>
  );
}
