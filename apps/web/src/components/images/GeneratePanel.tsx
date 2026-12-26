import type { ArtStyle, ArtStylesResponse, PictureShape, PictureTry } from "@frontier/schema";
import { Link } from "../../nav.tsx";
import { type MutableRefObject, useEffect, useId, useRef, useState } from "react";
import { subjectOf } from "../looks/prompt.ts";
import { api, ApiFailure, pictureUrl } from "../../api.ts";
import { useNeedsConnection } from "../../sync/connection.ts";
import { failureOf, useAsync } from "../../useAsync.ts";
import { Problem } from "../ui/Problem.tsx";
import { ArtStyleEditor } from "./ArtStyleEditor.tsx";
import { StyleSample } from "./StyleSample.tsx";
import "./GeneratePanel.css";
import "./ArtStyles.css";
import { Loading } from "../ui/Loading.tsx";

/** What the panel starts from: the entry, and the two texts a prompt can start as. */
export interface PictureSubject {
  path: string;
  title: string;
  selection: string;
  opening: string;
}

const SHAPES: { shape: PictureShape; label: string; ratio: [number, number] }[] = [
  { shape: "square", label: "Square", ratio: [1, 1] },
  { shape: "wide", label: "Wide", ratio: [3, 2] },
  { shape: "tall", label: "Tall", ratio: [2, 3] },
];
/** The strip's last choice: the description goes to the model as it is. */
const NO_STYLE = { id: "none", name: "No style", sample: null };
const ratioOf = (s: PictureShape) => SHAPES.find((x) => x.shape === s)!.ratio;

const price = (usd: number) => (usd < 1 ? `${Math.round(usd * 100)}¢` : `$${usd.toFixed(2)}`);

/** The panel's part of the dialog's Insert: what it would insert, and how. */
export interface GenerateSubmit {
  ready: boolean;
  insert: () => void;
}

/**
 * The image dialog's Generate tab (stage 29): a prompt started from the selection or the entry's
 * opening, an art style picked from the person's library (stage 34; its words changeable for one
 * picture, and kept as a new style when asked), a shape, and one picture per press. Every picture made for the entry stays a try, on the server, for seven days; the one
 * chosen is inserted as an unpublished image named as the field says.
 */
export function GeneratePanel({
  subject,
  active,
  onPick,
  submit,
  onChange,
}: {
  subject: PictureSubject;
  /** Whether its tab is the one shown; the panel stays mounted behind the library's. */
  active: boolean;
  onPick: (paths: string[], names: string[]) => void;
  /** Set to what Insert does; the dialog's form calls it. */
  submit: MutableRefObject<GenerateSubmit | null>;
  /** Told when what Insert would do changes, so the dialog's button follows. */
  onChange: (ready: boolean) => void;
}) {
  const status = useAsync(() => api.pictures(subject.path), `pictures:${subject.path}`);
  /** Stage 81b: the entry's look sheet, when it has one; a reader has none. */
  const look = useAsync(
    () => api.lookSheet(subject.path).catch(() => null),
    `look-for-picture:${subject.path}`,
  );
  const sheet = look.state === "ready" ? (look.value?.sheet ?? null) : null;
  /** Stage 43: the prompt is kept as one of the person's private notes on the entry. */
  const [keepNote, setKeepNote] = useState(true);
  const offline = useNeedsConnection();
  const [from, setFrom] = useState<"selection" | "opening">(
    subject.selection ? "selection" : "opening",
  );
  const [prompt, setPrompt] = useState(subject.selection || subject.opening);
  /** The style picked on the strip: an id, "none", or null while it is still the usual one. */
  const [picked, setPicked] = useState<string | null>(null);
  /** The words written for this picture in place of the picked style's, or null. */
  const [style, setStyle] = useState<string | null>(null);
  const [ownWords, setOwnWords] = useState(false);
  /** The library once this dialog added a style to it; before that, the one that came. */
  const [library, setLibrary] = useState<ArtStylesResponse | null>(null);
  const [savingStyle, setSavingStyle] = useState(false);
  const [shape, setShape] = useState<PictureShape>("square");
  const [tries, setTries] = useState<PictureTry[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [name, setName] = useState(subject.title);
  const [busy, setBusy] = useState<"making" | "inserting" | null>(null);
  const [problem, setProblem] = useState<{ message: string; href?: string } | null>(null);
  const ids = { prompt: useId(), style: useId(), name: useId() };
  const strip = useRef<HTMLDivElement>(null);
  const promptBox = useRef<HTMLTextAreaElement>(null);

  const ready = status.state === "ready" ? status.value : null;
  const list = tries ?? ready?.tries ?? [];
  const current = list.find((t) => t.id === chosen) ?? null;
  const styles: ArtStyle[] = library?.styles ?? ready?.styles ?? [];
  const usualId = library?.usual ?? ready?.usualStyle ?? "";
  const pickedId = picked ?? usualId;
  const pickedStyle = pickedId === "none" ? null : (styles.find((x) => x.id === pickedId) ?? null);
  const baseText = pickedStyle ? pickedStyle.text : pickedId === "none" ? "" : (ready?.style ?? "");
  const styleText = style ?? baseText;
  const changed = style !== null && style.trim() !== baseText;
  /** What the try says made it: the style's name, with a word when its words were changed. */
  const styleName = pickedStyle
    ? `${pickedStyle.name}${changed ? ", changed" : ""}`
    : styleText.trim()
      ? "Own words"
      : undefined;

  // The prompt takes the focus once the panel can be used, so typing starts there.
  const usable = !!ready && !ready.off;
  useEffect(() => {
    if (usable && active) promptBox.current?.focus();
  }, [usable, active]);

  // The latest try is the one shown when the dialog opens.
  useEffect(() => {
    if (ready && tries === null) {
      setTries(ready.tries);
      setChosen(ready.tries[0]?.id ?? null);
    }
  }, [ready, tries]);

  async function make() {
    if (busy || offline || !ready || ready.off) return;
    if (!prompt.trim()) {
      setProblem({ message: "Describe the picture first." });
      return;
    }
    setBusy("making");
    setProblem(null);
    try {
      const { try: made } = await api.makePicture({
        entry: subject.path,
        prompt,
        style: styleText,
        ...(styleName ? { styleName } : {}),
        shape,
      });
      setTries((t) => [made, ...(t ?? [])]);
      setChosen(made.id);
    } catch (err) {
      setProblem(
        err instanceof ApiFailure
          ? { message: err.message, ...(err.href ? { href: err.href } : {}) }
          : { message: "No picture came back." },
      );
    } finally {
      setBusy(null);
    }
  }

  async function insert() {
    if (!current || busy) return;
    setBusy("inserting");
    setProblem(null);
    try {
      const got = await api.insertPicture(current.id, name.trim(), keepNote);
      onPick([got.path], [got.embed.replace(/^!\[\[|\]\]$/g, "")]);
    } catch (err) {
      setProblem({
        message: err instanceof ApiFailure ? err.message : "Could not add the picture.",
      });
      setBusy(null);
    }
  }

  const canInsert = !!current && busy === null && !offline;
  submit.current = { ready: canInsert, insert: () => void insert() };
  useEffect(() => onChange(canInsert), [canInsert, onChange]);

  function choose(id: string) {
    const t = list.find((x) => x.id === id);
    setChosen(id);
    // A try made from another prompt brings its prompt back, so Again makes one like it.
    if (t) setPrompt(t.prompt);
  }

  function pick(id: string) {
    setPicked(id);
    setStyle(null);
  }

  function onStylesKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const at = (e.target as HTMLElement).closest<HTMLElement>("[role=radio]");
    if (!step || !at) return;
    e.preventDefault();
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")];
    const next = all[(all.indexOf(at) + step + all.length) % all.length];
    if (!next) return;
    next.focus();
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
    pick(next.dataset.style!);
  }

  function onStripKey(e: React.KeyboardEvent) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const at = list.findIndex((t) => t.id === chosen);
    const next =
      list[Math.max(0, Math.min(list.length - 1, at + (e.key === "ArrowRight" ? 1 : -1)))];
    if (!next) return;
    choose(next.id);
    strip.current?.querySelector<HTMLElement>(`[data-try="${next.id}"]`)?.focus();
  }

  if (status.state === "loading") return <Loading label="Loading" className="generate-panel" />;
  if (failureOf(status)) {
    return <Problem reason={failureOf(status)!.message} onRetry={status.retry} />;
  }
  if (ready?.off) {
    return (
      <div className="generate-off">
        <h3>{"Pictures can't be made yet"}</h3>
        <p>{ready.off.message}</p>
        {ready.off.href && (
          <Link className="button primary" to={ready.off.href}>
            Open the settings
          </Link>
        )}
      </div>
    );
  }

  const shownShape = current?.shape ?? shape;
  const [rw, rh] = ratioOf(shownShape);

  return (
    <div className="generate-panel">
      <div className="generate-form">
        <div className="generate-field">
          <label htmlFor={ids.prompt}>Describe the picture</label>
          <textarea
            id={ids.prompt}
            ref={promptBox}
            value={prompt}
            rows={6}
            maxLength={4000}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void make();
              }
            }}
          />
          <p className="generate-from">
            {from === "selection" ? "From the selection" : "From the title and first paragraph"}
            {subject.selection && subject.opening && (
              <>
                {" · "}
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    const next = from === "selection" ? "opening" : "selection";
                    setFrom(next);
                    setPrompt(next === "selection" ? subject.selection : subject.opening);
                  }}
                >
                  {from === "selection" ? "Use the opening instead" : "Use the selection"}
                </button>
              </>
            )}
            {sheet && sheet.lines.length > 0 && (
              <>
                {" · "}
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    const subjectText = subjectOf(subject.title, sheet, null);
                    const avoid = sheet.never.length ? ` Avoid: ${sheet.never.join(", ")}.` : "";
                    setPrompt(
                      from === "selection" && subject.selection
                        ? `${subjectText} ${subject.selection}${avoid}`
                        : `${subjectText}${avoid}`,
                    );
                  }}
                >
                  Use the look sheet (version {sheet.version})
                </button>
              </>
            )}
          </p>
        </div>
        <div className="generate-field">
          <div className="generate-style-head">
            <span className="generate-label" id={`${ids.style}-title`}>
              Style
            </span>
            <Link to="/settings/ai/art-styles">Edit styles</Link>
          </div>
          <div
            className="generate-styles"
            role="radiogroup"
            aria-labelledby={`${ids.style}-title`}
            onKeyDown={onStylesKey}
          >
            {[...styles.map((x) => ({ id: x.id, name: x.name, sample: x.sample })), NO_STYLE].map(
              (x) => (
                <button
                  key={x.id}
                  type="button"
                  role="radio"
                  aria-checked={x.id === pickedId}
                  tabIndex={x.id === pickedId ? 0 : -1}
                  data-style={x.id}
                  onClick={() => pick(x.id)}
                >
                  <StyleSample sample={x.sample} none={x.id === "none" ? "—" : "No sample"} />
                  <b>
                    {x.name}
                    {x.id === usualId && " · usual"}
                  </b>
                </button>
              ),
            )}
          </div>
          {ownWords ? (
            <div className="generate-style-own">
              <label htmlFor={ids.style}>For this picture only{changed && " · changed"}</label>
              <textarea
                id={ids.style}
                value={styleText}
                rows={3}
                maxLength={2000}
                onChange={(e) => setStyle(e.target.value)}
              />
              <div>
                <button
                  type="button"
                  className="plain"
                  disabled={!styleText.trim()}
                  onClick={() => setSavingStyle(true)}
                >
                  Save as a new style
                </button>
                {pickedStyle && changed && (
                  <button type="button" className="plain" onClick={() => setStyle(null)}>
                    Back to {pickedStyle.name}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <p className="generate-style-now">
              {styleText.trim() || "Only your description is sent."}{" "}
              <button type="button" className="plain" onClick={() => setOwnWords(true)}>
                Change for this picture
              </button>
            </p>
          )}
        </div>
        <div className="generate-field">
          <span className="generate-label" id={`${ids.prompt}-shape`}>
            Shape
          </span>
          <div className="generate-shapes" role="group" aria-labelledby={`${ids.prompt}-shape`}>
            {SHAPES.map((s) => (
              <button
                key={s.shape}
                type="button"
                aria-pressed={shape === s.shape}
                onClick={() => setShape(s.shape)}
              >
                <i style={{ aspectRatio: `${s.ratio[0]} / ${s.ratio[1]}` }} aria-hidden="true" />
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div className="generate-go">
          <button
            type="button"
            className="primary"
            disabled={busy !== null || !!offline}
            onClick={() => void make()}
          >
            {list.length ? "Again" : "Generate"}
          </button>
          <span className="generate-cost">
            {offline
              ? "Making a picture needs a connection."
              : ready?.perPictureUsd != null
                ? `About ${price(ready.perPictureUsd)} a picture, paid to your provider`
                : "Paid to your own AI provider"}
          </span>
        </div>
      </div>

      <div className="generate-result">
        <div
          className="generate-stage"
          style={{ aspectRatio: `${rw} / ${rh}` }}
          aria-busy={busy === "making"}
        >
          {current ? (
            <img src={pictureUrl(current.id, 1024)} alt={current.prompt} />
          ) : (
            <p className="muted">Your picture appears here.</p>
          )}
          {busy === "making" && (
            <div className="generate-busy" role="status">
              Making the picture…
              <span className="generate-bar" aria-hidden="true">
                <i />
              </span>
            </div>
          )}
        </div>
        {problem && (
          <p className="generate-problem" role="alert">
            {problem.message}
            {problem.href && (
              <>
                {" "}
                <Link to={problem.href}>Open the settings</Link>
              </>
            )}
          </p>
        )}
        {current?.styleName && <p className="generate-made muted">Style: {current.styleName}</p>}
        {current && (
          <div className="generate-name">
            <label htmlFor={ids.name}>Save as</label>
            <input
              id={ids.name}
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
            />
            <span className="muted">.{current.ext}</span>
          </div>
        )}
        {current && (
          <label className="generate-keep">
            <input
              type="checkbox"
              checked={keepNote}
              onChange={(e) => setKeepNote(e.target.checked)}
            />{" "}
            Keep the prompt in my notes on this entry
          </label>
        )}
        {list.length > 0 && (
          <>
            <p className="generate-tries-head muted">
              <span>Tries for this entry ({list.length})</span>
              <span>Kept for 7 days</span>
            </p>
            <div
              className="generate-tries"
              role="listbox"
              aria-label="Tries"
              ref={strip}
              onKeyDown={onStripKey}
            >
              {list.map((t, i) => (
                <button
                  key={t.id}
                  type="button"
                  role="option"
                  data-try={t.id}
                  aria-selected={t.id === chosen}
                  aria-label={`Try ${list.length - i}`}
                  tabIndex={t.id === chosen || (!chosen && i === 0) ? 0 : -1}
                  onClick={() => choose(t.id)}
                >
                  <img src={pictureUrl(t.id, 160)} alt="" />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      {savingStyle && (
        <ArtStyleEditor
          style={null}
          start={{ text: styleText.trim() }}
          library={{ styles, usual: usualId }}
          onChanged={(next, event) => {
            setLibrary(next);
            setSavingStyle(false);
            // The picture is now made in the style just kept.
            if (event.kind === "added") {
              pick(event.style.id);
              setOwnWords(false);
            }
          }}
          onClose={() => setSavingStyle(false)}
        />
      )}
    </div>
  );
}
