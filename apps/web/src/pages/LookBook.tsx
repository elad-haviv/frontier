import { Check, ExternalLink, Plus, Sparkles, X } from "lucide-react";
import {
  LOOK_SOURCE_NAMES,
  type LookGap,
  type LookLine,
  type LookSheet,
  type LookSource,
  type LookSummary,
  type LookView,
  type PictureShape,
  type PictureTry,
  PROMPT_PART_NAMES,
  type PromptPart,
} from "@frontier/schema";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  ApiFailure,
  entryUrl,
  imageUrl,
  lookUrl,
  pictureUrl,
  type SaveLookInput,
  studioUrl,
} from "../api.ts";
import { useCopyText } from "../components/CopyText.tsx";
import { DialogFrame, useDialogs } from "../components/Dialogs.tsx";
import { EntryPicker } from "../components/EntryPicker.tsx";
import { assemble, plainLine, subjectOf } from "../components/looks/prompt.ts";
import { PASSAGE_KEY, StudioTabs } from "../components/looks/StudioTabs.tsx";
import { ActionButton } from "../components/ui/ActionButton.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { IconButton } from "../components/ui/IconButton.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { ago } from "../keepGoing/homeModel.ts";
import { Link, useLocation, useNavigate } from "../nav.tsx";
import { useAsync } from "../useAsync.ts";
import "./Studio.css";
import "./Looks.css";

const said = (err: unknown, otherwise: string) =>
  err instanceof ApiFailure ? err.message : otherwise;
const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("");

function SourceChip({ source }: { source: LookSource }) {
  return <span className={`lk-source lk-${source}`}>{LOOK_SOURCE_NAMES[source]}</span>;
}

/** The wall: every look sheet as a card. */
export function LookBookPage() {
  const list = useAsync(() => api.looks(), "studio-looks");
  const [picking, setPicking] = useState(false);
  const navigate = useNavigate();
  const head = (
    <header className="st-shelf-head">
      <div>
        <h1 className="st-title">Studio</h1>
        <p className="muted lede">
          One look sheet per entry, shared by every work and every picture you make.
        </p>
      </div>
      <button type="button" className="st-button is-primary" onClick={() => setPicking(true)}>
        <Icon icon={Plus} size="sm" /> New look sheet
      </button>
    </header>
  );
  const dialog = picking && (
    <DialogFrame
      title="Whose look?"
      className="st-dialog"
      onCancel={() => setPicking(false)}
      onSubmit={() => undefined}
    >
      <p className="st-hint">
        Pick the entry: a character, a creature, a place or a thing. Its sheet starts from what the
        entry says.
      </p>
      <EntryPicker onPick={(path) => navigate(lookUrl(path))} />
      <p className="dialog-actions">
        <button type="button" onClick={() => setPicking(false)}>
          Cancel
        </button>
      </p>
    </DialogFrame>
  );
  if (list.state === "loading") {
    return (
      <article className="entry wide st-shelf" aria-busy="true">
        {head}
        <StudioTabs at="looks" />
        <ul className="st-grid" aria-label="Opening the look book">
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
        {head}
        <StudioTabs at="looks" />
        <Problem reason={list.error.message} onRetry={list.retry} />
      </article>
    );
  }
  const { looks } = list.value;
  return (
    <article className="entry wide st-shelf">
      {head}
      <StudioTabs at="looks" />
      {looks.length === 0 ? (
        <section className="st-way lk-first">
          <h2>No look sheets yet</h2>
          <p>
            A look sheet says how something looks, once: lines quoted from its entry, the choices
            you add, and what never to show. Every picture prompt then starts from it, so the same
            character looks the same in every picture.
          </p>
          <button type="button" className="st-button is-primary" onClick={() => setPicking(true)}>
            <Icon icon={Plus} size="sm" /> New look sheet
          </button>
        </section>
      ) : (
        <ul className="st-grid" aria-label="Look sheets">
          {looks.map((l) => (
            <LookCard key={l.path} look={l} />
          ))}
        </ul>
      )}
      {dialog}
    </article>
  );
}

function LookCard({ look: l }: { look: LookSummary }) {
  return (
    <li className="st-card lk-card">
      <div className="lk-thumb">
        {l.picture ? (
          <img src={imageUrl(l.picture, 640)} alt="" loading="lazy" />
        ) : (
          <span aria-hidden="true">{l.title.slice(0, 1)}</span>
        )}
      </div>
      <div className="st-card-body">
        <h2>
          <Link to={lookUrl(l.path)}>{l.title}</Link>
        </h2>
        <p className="st-card-facts">
          {count(l.lines, "line")}
          {l.lines > 0 && ` · ${l.fromLore} from the lore`}
        </p>
        {(l.stale > 0 || l.open > 0 || !l.exists) && (
          <p className="st-flags">
            {!l.exists && <span>Its entry is gone from the library</span>}
            {l.stale > 0 && <span>{count(l.stale, "line")} no longer in the entry</span>}
            {l.open > 0 && <span>{count(l.open, "open question")}</span>}
          </p>
        )}
      </div>
      <p className="st-card-foot">
        <span>
          Version {l.version} · {ago(Date.now() - Date.parse(l.updatedAt))}
        </span>
      </p>
    </li>
  );
}

/** One entry's look sheet, and the prompt built from it. */
export function LookSheetPage() {
  const query = new URLSearchParams(useLocation().search);
  const path = query.get("entry") ?? "";
  const tab = query.get("tab") === "prompt" ? "prompt" : "sheet";
  const got = useAsync(() => api.lookSheet(path), `look:${path}`);
  if (got.state === "loading") {
    return (
      <article className="entry wide st-shelf lk-page" aria-busy="true">
        <p className="muted">Opening the look sheet…</p>
      </article>
    );
  }
  if (got.state === "failed") {
    return (
      <article className="entry wide st-shelf lk-page">
        <p className="lk-crumb">
          <Link to={lookUrl()}>Look book</Link>
        </p>
        <Problem reason={got.error.message} onRetry={got.retry} />
      </article>
    );
  }
  return <Sheet key={path} view={got.value} tab={tab} />;
}

const EMPTY = (path: string): SaveLookInput => ({
  path,
  lines: [],
  never: [],
  variants: [],
  refs: [],
  gaps: [],
});

function Sheet({ view, tab }: { view: LookView; tab: "sheet" | "prompt" }) {
  const navigate = useNavigate();
  const dialogs = useDialogs();
  const [sheet, setSheet] = useState<SaveLookInput>(() => view.sheet ?? EMPTY(view.path));
  const [version, setVersion] = useState(view.sheet?.version ?? 0);
  const [stale, setStale] = useState(view.stale);
  const [saving, setSaving] = useState<"saved" | "saving" | "failed">("saved");
  const [problem, setProblem] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [variant, setVariant] = useState<string | null>(null);
  const [adding, setAdding] = useState("");
  const turn = useRef<Promise<unknown>>(Promise.resolve());

  /** Saves the sheet as it now is; saves follow each other so a slow one cannot win. */
  function save(next: SaveLookInput) {
    setSheet(next);
    setSaving("saving");
    turn.current = turn.current.then(async () => {
      try {
        const { sheet: kept } = await api.saveLook(next);
        setVersion(kept.version);
        // The server may have re-marked a line that is not in the entry word for word.
        setSheet((now) => (now === next ? pick(kept) : now));
        setStale((had) => had.filter((id) => kept.lines.some((l) => l.id === id)));
        setSaving("saved");
        setProblem(null);
      } catch (err) {
        setSaving("failed");
        setProblem(said(err, "The look sheet could not be saved."));
      }
    });
  }
  const change = (c: Partial<SaveLookInput>) => save({ ...sheet, ...c });
  const setLine = (id: string, c: Partial<LookLine>) =>
    change({ lines: sheet.lines.map((l) => (l.id === id ? { ...l, ...c } : l)) });
  const dropLine = (id: string) => change({ lines: sheet.lines.filter((l) => l.id !== id) });

  function addLine(text: string, gap?: LookGap) {
    const t = text.trim();
    if (t === "") return;
    change({
      lines: [...sheet.lines, { id: newId(), text: t, source: "choice", variant }],
      ...(gap ? { gaps: sheet.gaps.filter((g) => g !== gap) } : {}),
    });
    setAdding("");
  }

  async function draft() {
    if (drafting) return;
    setDrafting(true);
    setProblem(null);
    try {
      const d = await api.draftLook(view.path);
      const have = new Set(sheet.lines.map((l) => l.text.trim().toLowerCase()));
      const asked = new Set(sheet.gaps.map((g) => g.text.trim().toLowerCase()));
      const lines = d.lines.filter((l) => !have.has(l.text.trim().toLowerCase()));
      const gaps = d.gaps.filter((g) => !asked.has(g.text.trim().toLowerCase()));
      if (lines.length + gaps.length === 0) {
        setProblem("The entry gave nothing new for the sheet.");
      } else {
        save({ ...sheet, lines: [...sheet.lines, ...lines], gaps: [...sheet.gaps, ...gaps] });
      }
    } catch (err) {
      setProblem(said(err, "The sheet could not be drafted."));
    } finally {
      setDrafting(false);
    }
  }

  async function remove() {
    const yes = await dialogs.confirm({
      title: `Delete the look sheet of ${view.title}?`,
      body: "Its lines, choices and references go. The entry and its pictures stay.",
      action: "Delete",
      danger: true,
    });
    if (!yes) return;
    try {
      await api.deleteLook(view.path);
      navigate(lookUrl());
    } catch (err) {
      setProblem(said(err, "The look sheet could not be deleted."));
    }
  }

  const shown = sheet.lines.filter((l) => l.variant === null || l.variant === variant);
  const empty = version === 0 && sheet.lines.length === 0;
  const open = sheet.gaps.filter((g) => !g.left);

  return (
    <article className="entry wide st-shelf lk-page">
      <header className="lk-head">
        <p className="lk-crumb">
          <Link to={studioUrl()}>Studio</Link> / <Link to={lookUrl()}>Look book</Link>
        </p>
        <div className="lk-switch" role="group" aria-label="View">
          <Link to={lookUrl(view.path)} aria-current={tab === "sheet" ? "page" : undefined}>
            Sheet
          </Link>
          <Link
            to={lookUrl(view.path, "prompt")}
            aria-current={tab === "prompt" ? "page" : undefined}
          >
            Prompt
          </Link>
        </div>
      </header>
      <h1 className="st-title">{view.title}</h1>
      <p className="muted lk-facts">
        {version > 0 ? `Look sheet, version ${version}` : "No look sheet yet"} · shared by every
        work
        <span className={`lk-saving is-${saving}`} role="status">
          {saving === "saving" ? "Saving…" : saving === "failed" ? "Not saved" : ""}
        </span>
      </p>
      {!view.exists && (
        <p className="st-needs">Its entry is gone from the library. The sheet is kept as it was.</p>
      )}
      {problem && <Problem reason={problem} />}

      {tab === "prompt" ? (
        <PromptBuilder title={view.title} path={view.path} sheet={sheet} version={version} />
      ) : (
        <div className="lk-cols">
          <aside className="lk-side">
            <References
              images={view.images}
              refs={sheet.refs}
              onChange={(refs) => change({ refs })}
            />
            <Tags
              name="Variants"
              hint="Such as Wild, Armoured, As a child. A line can belong to one."
              tags={sheet.variants}
              picked={variant}
              onPick={setVariant}
              onChange={(variants) => {
                if (variant && !variants.includes(variant)) setVariant(null);
                change({
                  variants,
                  lines: sheet.lines.map((l) =>
                    l.variant && !variants.includes(l.variant) ? { ...l, variant: null } : l,
                  ),
                });
              }}
            />
            <Tags
              name="Never show"
              hint="Goes into every prompt as what to avoid."
              tags={sheet.never}
              onChange={(never) => change({ never })}
            />
          </aside>

          <section className="lk-main" aria-label="How it looks">
            {empty ? (
              <div className="st-way lk-first">
                <h2>Start the sheet</h2>
                <p>
                  Read the entry for what can be seen, quoted word for word, and for what it never
                  says. Nothing is added to the lore, and you can change every line.
                </p>
                <div className="st-row">
                  <ActionButton
                    type="button"
                    className="st-button is-primary"
                    disabled={drafting || !view.exists}
                    onClick={() => void draft()}
                  >
                    <Icon icon={Sparkles} size="sm" />
                    {drafting ? "Reading the entry…" : "Draft from the entry"}
                  </ActionButton>
                </div>
                <p className="st-hint">Or write the first line yourself, below.</p>
              </div>
            ) : (
              <ul className="lk-lines">
                {shown.map((l) => (
                  <li key={l.id} className={stale.includes(l.id) ? "is-stale" : undefined}>
                    <LineText line={l} onChange={(text) => setLine(l.id, { text })} />
                    <span className="lk-line-tools">
                      {l.variant && <span className="st-chip">{l.variant}</span>}
                      <SourceChip source={l.source} />
                      {l.source === "improvised" && (
                        <IconButton
                          label="Accept as my choice"
                          icon={Check}
                          size="sm"
                          onClick={() => setLine(l.id, { source: "choice" })}
                        />
                      )}
                      <IconButton
                        label="Remove this line"
                        icon={X}
                        size="sm"
                        onClick={() => dropLine(l.id)}
                      />
                    </span>
                    {stale.includes(l.id) && (
                      <p className="lk-stale">
                        The entry no longer says this word for word.{" "}
                        <button
                          type="button"
                          className="quiet"
                          onClick={() => setLine(l.id, { source: "choice" })}
                        >
                          Keep it as my choice
                        </button>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <form
              className="lk-add"
              onSubmit={(e) => {
                e.preventDefault();
                addLine(adding);
              }}
            >
              <input
                value={adding}
                maxLength={600}
                aria-label="Add a line"
                placeholder={
                  variant
                    ? `Add a line for ${variant}…`
                    : "Add a line, such as “a scar on the left hand”…"
                }
                onChange={(e) => setAdding(e.target.value)}
              />
              <button type="submit" className="st-button" disabled={adding.trim() === ""}>
                Add as my choice
              </button>
            </form>

            {sheet.gaps.length > 0 && (
              <section className="lk-gaps">
                <h2>The lore never says</h2>
                <ul>
                  {sheet.gaps.map((g) => (
                    <li key={g.text} className={g.left ? "is-left" : undefined}>
                      <span>{g.text}</span>
                      {g.left ? (
                        <span className="st-chip">Left open</span>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="quiet"
                            onClick={() =>
                              void dialogs
                                .prompt({
                                  title: g.text,
                                  label: "How does it look?",
                                  action: "Add as my choice",
                                })
                                .then((answer) => answer && addLine(answer, g))
                            }
                          >
                            Decide
                          </button>
                          <button
                            type="button"
                            className="quiet"
                            onClick={() =>
                              change({
                                gaps: sheet.gaps.map((x) => (x === g ? { ...x, left: true } : x)),
                              })
                            }
                          >
                            Leave open
                          </button>
                        </>
                      )}
                      <IconButton
                        label={`Drop “${g.text}”`}
                        icon={X}
                        size="sm"
                        onClick={() => change({ gaps: sheet.gaps.filter((x) => x !== g) })}
                      />
                    </li>
                  ))}
                </ul>
                {open.length > 0 && (
                  <p className="st-hint">
                    To settle one in the lore itself, write it in the entry. A sheet never changes
                    an entry.
                  </p>
                )}
              </section>
            )}

            <p className="st-row lk-actions">
              <Link className="st-button is-primary" to={lookUrl(view.path, "prompt")}>
                Make a prompt from this
              </Link>
              {view.exists && (
                <Link className="st-button" to={entryUrl(view.path)}>
                  <Icon icon={ExternalLink} size="sm" /> Open the entry
                </Link>
              )}
              {!empty && view.exists && (
                <ActionButton
                  type="button"
                  className="st-button"
                  disabled={drafting}
                  onClick={() => void draft()}
                >
                  <Icon icon={Sparkles} size="sm" />
                  {drafting ? "Reading the entry…" : "Read the entry again"}
                </ActionButton>
              )}
              {version > 0 && (
                <button type="button" className="quiet lk-delete" onClick={() => void remove()}>
                  Delete the sheet
                </button>
              )}
            </p>
          </section>
        </div>
      )}
    </article>
  );
}

const pick = (s: LookSheet): SaveLookInput => ({
  path: s.path,
  lines: s.lines,
  never: s.never,
  variants: s.variants,
  refs: s.refs,
  gaps: s.gaps,
});

/** A line of the sheet: its own words can be changed, a quote from the lore cannot. */
function LineText({ line, onChange }: { line: LookLine; onChange: (text: string) => void }) {
  const [text, setText] = useState(line.text);
  useEffect(() => setText(line.text), [line.text]);
  if (line.source === "lore") return <q className="lk-quote">{plainLine(line.text)}</q>;
  return (
    <input
      className="lk-line-text"
      value={text}
      maxLength={600}
      aria-label="Line"
      onChange={(e) => setText(e.target.value)}
      onBlur={() =>
        text.trim() === "" ? setText(line.text) : text !== line.text && onChange(text)
      }
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}

/** The entry's own pictures: tick the ones every new picture should match. */
function References({
  images,
  refs,
  onChange,
}: {
  images: string[];
  refs: string[];
  onChange: (refs: string[]) => void;
}) {
  const all = [...new Set([...refs, ...images])];
  return (
    <section className="lk-block">
      <h2>Approved references</h2>
      {all.length === 0 ? (
        <p className="st-hint">
          The entry shows no pictures yet. Once it does, tick the ones every new picture should
          match.
        </p>
      ) : (
        <ul className="lk-refs">
          {all.map((p) => {
            const on = refs.includes(p);
            const name = p.split("/").pop()!;
            return (
              <li key={p}>
                <label className={on ? "is-on" : undefined}>
                  <img src={imageUrl(p, 320)} alt={name} loading="lazy" />
                  <input
                    type="checkbox"
                    checked={on}
                    aria-label={`Approve ${name} as a reference`}
                    onChange={(e) =>
                      onChange(e.target.checked ? [...refs, p] : refs.filter((r) => r !== p))
                    }
                  />
                  <span>{on ? "Approved" : "Approve"}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** A list of short tags with one field to add to it; with `onPick`, one of them can be chosen. */
function Tags({
  name,
  hint,
  tags,
  picked,
  onPick,
  onChange,
}: {
  name: string;
  hint: string;
  tags: string[];
  picked?: string | null;
  onPick?: (tag: string | null) => void;
  onChange: (tags: string[]) => void;
}) {
  const [text, setText] = useState("");
  return (
    <section className="lk-block">
      <h2>{name}</h2>
      <ul className="lk-tags">
        {onPick && tags.length > 0 && (
          <li>
            <button type="button" aria-pressed={picked === null} onClick={() => onPick(null)}>
              All
            </button>
          </li>
        )}
        {tags.map((t) => (
          <li key={t}>
            {onPick ? (
              <button type="button" aria-pressed={picked === t} onClick={() => onPick(t)}>
                {t}
              </button>
            ) : (
              <span>{t}</span>
            )}
            <IconButton
              label={`Remove ${t}`}
              icon={X}
              size="sm"
              onClick={() => onChange(tags.filter((x) => x !== t))}
            />
          </li>
        ))}
      </ul>
      <form
        className="lk-tag-add"
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          if (t !== "" && !tags.includes(t)) onChange([...tags, t]);
          setText("");
        }}
      >
        <input
          value={text}
          maxLength={80}
          aria-label={`Add to ${name}`}
          placeholder="Add…"
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="quiet" disabled={text.trim() === ""}>
          Add
        </button>
      </form>
      <p className="st-hint">{hint}</p>
    </section>
  );
}

const SCENE_PARTS = ["action", "setting", "camera", "light"] as const;
const PART_HINTS: Record<(typeof SCENE_PARTS)[number], string> = {
  action: "What happens in the one moment drawn",
  setting: "Where and when",
  camera: "Framing and angle, such as “wide shot from below”",
  light: "Such as “dusk, lit from the lanterns”",
};
const SHAPES: Record<PictureShape, string> = { square: "Square", wide: "Wide", tall: "Tall" };

/** A picture prompt in named parts, each showing where it came from. */
function PromptBuilder({
  title,
  path,
  sheet,
  version,
}: {
  title: string;
  path: string;
  sheet: SaveLookInput;
  version: number;
}) {
  const status = useAsync(() => api.pictures(path), `pictures:${path}`);
  const [variant, setVariant] = useState<string | null>(null);
  const [passage, setPassage] = useState(() => sessionStorage.getItem(PASSAGE_KEY) ?? "");
  const [scene, setScene] = useState({ action: "", setting: "", camera: "", light: "" });
  /** The scene parts a model filled in and the author has not touched since. */
  const [guessed, setGuessed] = useState<string[]>([]);
  const [styleId, setStyleId] = useState<string | null>(null);
  const [shape, setShape] = useState<PictureShape>("wide");
  const [busy, setBusy] = useState<"scene" | "picture" | "keeping" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState<PictureTry | null>(null);
  const [kept, setKept] = useState<string | null>(null);
  const copier = useCopyText("the prompt");

  const styles = status.state === "ready" ? status.value.styles : [];
  const usual = status.state === "ready" ? status.value.usualStyle : "";
  const style = styles.find((s) => s.id === (styleId ?? usual)) ?? null;
  const off = status.state === "ready" ? status.value.off : null;

  const parts: Record<PromptPart, string> = useMemo(
    () => ({
      subject: subjectOf(title, sheet, variant),
      ...scene,
      style: styleId === "none" ? "" : (style?.text ?? ""),
      avoid: sheet.never.join(", "),
    }),
    [title, sheet, variant, scene, style, styleId],
  );
  const whole = assemble(parts);
  const waiting = sheet.lines.filter((l) => l.source === "improvised").length;

  async function fill() {
    if (passage.trim() === "" || busy) return;
    setBusy("scene");
    setProblem(null);
    try {
      const got = await api.sceneParts({ passage, paths: [path] });
      setScene(got);
      setGuessed(SCENE_PARTS.filter((p) => got[p].trim() !== ""));
    } catch (err) {
      setProblem(said(err, "The passage could not be read."));
    } finally {
      setBusy(null);
    }
  }

  async function picture() {
    if (busy) return;
    setBusy("picture");
    setProblem(null);
    setKept(null);
    try {
      const { try: t } = await api.makePicture({
        entry: path,
        prompt: assemble(parts, ["style"]),
        style: parts.style,
        ...(style && styleId !== "none" ? { styleName: style.name } : {}),
        shape,
      });
      setMade(t);
    } catch (err) {
      setProblem(said(err, "The picture could not be made."));
    } finally {
      setBusy(null);
    }
  }

  async function keep() {
    if (!made || busy) return;
    setBusy("keeping");
    try {
      const { path: at } = await api.insertPicture(made.id, title, true);
      setKept(at);
    } catch (err) {
      setProblem(said(err, "The picture could not be kept."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="lk-cols lk-prompt">
      <section className="lk-main" aria-label="The parts of the prompt">
        <div className="lk-part">
          <h2>
            {PROMPT_PART_NAMES.subject}
            <span className="lk-from">
              {version > 0 ? `Look sheet, version ${version}` : "The entry's name only"}
            </span>
          </h2>
          <p className="lk-fixed">{parts.subject}</p>
          {sheet.variants.length > 0 && (
            <label className="lk-inline">
              Variant
              <select value={variant ?? ""} onChange={(e) => setVariant(e.target.value || null)}>
                <option value="">None</option>
                {sheet.variants.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          )}
          {waiting > 0 && (
            <p className="st-hint">
              {count(waiting, "improvised line")} on the sheet {waiting === 1 ? "is" : "are"} left
              out until you accept {waiting === 1 ? "it" : "them"}.
            </p>
          )}
          <p className="st-hint">
            Word for word from the sheet. <Link to={lookUrl(path)}>Change it on the sheet</Link>, so
            every picture changes with it.
          </p>
        </div>

        <details className="lk-passage" open={passage !== ""}>
          <summary>Start from a passage</summary>
          <textarea
            value={passage}
            rows={4}
            maxLength={6000}
            aria-label="Passage"
            placeholder="Paste a paragraph of a story or a script…"
            onChange={(e) => setPassage(e.target.value)}
          />
          <ActionButton
            type="button"
            className="st-button"
            disabled={busy !== null || passage.trim() === ""}
            onClick={() => void fill()}
          >
            <Icon icon={Sparkles} size="sm" />
            {busy === "scene" ? "Reading the passage…" : "Fill the parts from it"}
          </ActionButton>
        </details>

        {SCENE_PARTS.map((p) => (
          <label key={p} className="lk-part">
            <h2>
              {PROMPT_PART_NAMES[p]}
              <span className={`lk-from${guessed.includes(p) ? " lk-improvised" : ""}`}>
                {guessed.includes(p)
                  ? "Improvised from the passage"
                  : scene[p].trim()
                    ? "Yours"
                    : "Empty"}
              </span>
            </h2>
            <input
              value={scene[p]}
              maxLength={400}
              placeholder={PART_HINTS[p]}
              onChange={(e) => {
                setScene({ ...scene, [p]: e.target.value });
                setGuessed(guessed.filter((g) => g !== p));
              }}
            />
          </label>
        ))}

        <label className="lk-part">
          <h2>
            {PROMPT_PART_NAMES.style}
            <span className="lk-from">Your art styles</span>
          </h2>
          <select value={styleId ?? usual ?? ""} onChange={(e) => setStyleId(e.target.value)}>
            <option value="none">No style</option>
            {styles.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>

        <div className="lk-part">
          <h2>
            {PROMPT_PART_NAMES.avoid}
            <span className="lk-from">The sheet's “Never show”</span>
          </h2>
          <p className="lk-fixed">{parts.avoid || "Nothing listed."}</p>
        </div>
      </section>

      <aside className="lk-side lk-out">
        <section className="lk-block">
          <h2>The prompt</h2>
          <p className="lk-whole">{whole}</p>
          <div className="st-row">
            <button type="button" className="st-button" onClick={() => void copier.copy(whole)}>
              Copy the prompt
            </button>
          </div>
          {copier.box}
          <p className="st-hint">
            Copy it into any picture tool, or make the picture here with your own key.
          </p>
        </section>
        <section className="lk-block">
          <h2>Make a picture</h2>
          {off ? (
            <p className="st-hint">
              {off.message} {off.href && <Link to={off.href}>Set it up</Link>}
            </p>
          ) : (
            <>
              <label className="lk-inline">
                Shape
                <select value={shape} onChange={(e) => setShape(e.target.value as PictureShape)}>
                  {(Object.keys(SHAPES) as PictureShape[]).map((s) => (
                    <option key={s} value={s}>
                      {SHAPES[s]}
                    </option>
                  ))}
                </select>
              </label>
              <ActionButton
                type="button"
                className="st-button is-primary"
                disabled={busy !== null || status.state !== "ready"}
                onClick={() => void picture()}
              >
                {busy === "picture" ? "Making the picture…" : "Make a picture"}
              </ActionButton>
              {status.state === "ready" && status.value.perPictureUsd !== null && (
                <p className="st-hint">
                  About ${status.value.perPictureUsd.toFixed(2)} a picture, on your key.
                </p>
              )}
            </>
          )}
          {problem && <Problem reason={problem} />}
          {made && (
            <figure className="lk-made">
              <img src={pictureUrl(made.id, 640)} alt={`A picture of ${title}`} />
              <figcaption>
                {kept ? (
                  <>
                    Kept as an unpublished image, with its prompt as a private note on the entry.
                    Publish it, then approve it on the sheet as a reference.
                  </>
                ) : (
                  <button
                    type="button"
                    className="st-button"
                    disabled={busy !== null}
                    onClick={() => void keep()}
                  >
                    {busy === "keeping" ? "Keeping…" : "Keep it in the library"}
                  </button>
                )}
              </figcaption>
            </figure>
          )}
        </section>
      </aside>
    </div>
  );
}
