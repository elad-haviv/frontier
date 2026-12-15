import {
  ArrowLeft,
  Bell,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Pencil,
  RotateCw,
  MessageSquare,
  Mic,
  Phone,
  Plus,
  Square,
  Trash2,
  X,
  RefreshCw,
} from "lucide-react";
import {
  Fragment,
  type FormEvent,
  type RefObject,
  type KeyboardEvent,
  type TextareaHTMLAttributes,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link, useLocation } from "../nav.tsx";
import {
  api,
  ApiFailure,
  type CharacterProfile,
  type CharacterTalk,
  entryUrl,
  imageUrl,
  type CharacterReplyLine,
  type TalkLine,
  type TalkSummary,
  type Trait,
} from "../api.ts";
import { useRefresh } from "../components/Shell.tsx";
import { useCanWrite } from "../components/projectContext.ts";
import { ActionButton } from "../components/ui/ActionButton.tsx";
import { IconButton } from "../components/ui/IconButton.tsx";
import { useToast } from "../components/ui/Toast.tsx";
import { downloadTalk, momentText } from "../talkExport.ts";
import { CallButton, callClock, roughCost, VoiceBar } from "../voice/VoiceBar.tsx";
import { VoiceChoice } from "../voice/VoiceChoice.tsx";
import { useVoiceCall } from "../voice/useVoiceCall.ts";
import { type Offer, useNotificationOffer } from "../notifications.ts";
import { Loading } from "../components/ui/Loading.tsx";

const KINDS: [Trait["kind"], string][] = [
  ["voice", "How they speak"],
  ["knows", "What they know"],
  ["believes", "What they believe"],
  ["unknown", "Not known"],
];
const titleOf = (path: string) => path.split("/").pop()!.replace(/\.md$/i, "");
const failed = (err: unknown, fallback: string) =>
  err instanceof ApiFailure ? err.message : fallback;
const day = (at: string) =>
  new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

/** A trait while it is edited; `key` keeps its row as traits move between kinds. */
type EditedTrait = Trait & { key: number };
let nextKey = 1;
const keyed = (traits: Trait[]): EditedTrait[] =>
  traits.map(({ kind, text, sources, quotes }) => ({
    kind,
    text,
    sources,
    quotes,
    key: nextKey++,
  }));

/** A text box that is as tall as its words. */
function GrowingText(
  p: TextareaHTMLAttributes<HTMLTextAreaElement> & {
    focusNow?: boolean;
    box?: RefObject<HTMLTextAreaElement | null>;
  },
) {
  const { focusNow, box, ...rest } = p;
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = box ?? own;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [p.value, ref]);
  useEffect(() => {
    if (focusNow) ref.current?.focus();
  }, [focusNow, ref]);
  return <textarea ref={ref} rows={1} {...rest} />;
}

function Sources({ paths }: { paths: string[] }) {
  return (
    <>
      From{" "}
      {paths.map((s, j) => (
        <span key={s}>
          {j > 0 && ", "}
          <Link to={entryUrl(s)}>{titleOf(s)}</Link>
        </span>
      ))}
    </>
  );
}

/** What the year of the moment keeps from the character, said as the author types it. */
function Withheld({ path, name, year }: { path: string; name: string; year: string }) {
  const [found, setFound] = useState<{
    year: string;
    read: number;
    withheld: { path: string; title: string }[];
  } | null>(null);
  const y = year.trim();
  const bad = y !== "" && !Number.isFinite(Number(y));
  useEffect(() => {
    if (bad) return;
    let live = true;
    const timer = setTimeout(() => {
      api.characterMoment(path, y).then(
        (r) => live && setFound({ year: y, ...r }),
        () => live && setFound(null),
      );
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [path, y, bad]);

  if (bad)
    return <p className="talk-withheld">The year is a number of the main chronicle, or empty.</p>;
  if (!found || found.year !== y) return <p className="talk-withheld muted">&nbsp;</p>;
  if (y === "") {
    return (
      <p className="talk-withheld" role="status">
        No year given: {name} may draw on all {found.read} entries read for the profile.
      </p>
    );
  }
  if (found.withheld.length === 0) {
    return (
      <p className="talk-withheld" role="status">
        None of the {found.read} entries read for the profile begins after {y} in the main
        chronicle.
      </p>
    );
  }
  return (
    <p className="talk-withheld" role="status">
      {found.withheld.length} of {found.read} entries begin after {y} and are kept from {name}:{" "}
      {found.withheld.map((w, i) => (
        <span key={w.path}>
          {i > 0 && ", "}
          <Link to={entryUrl(w.path)}>{w.title}</Link>
        </span>
      ))}
      .
    </p>
  );
}

/** The profile being made: proposed by the AI, edited and approved by the author. */
function ProfileEditor(p: {
  path: string;
  name: string;
  start: CharacterProfile | null;
  /** The traits to open with when there is no profile yet: a first draft, or none. */
  drafted: Trait[];
  onApproved: (profile: CharacterProfile) => void;
  onCancel: (() => void) | null;
}) {
  const refresh = useRefresh();
  const [traits, setTraits] = useState<EditedTrait[]>(() => keyed(p.start?.traits ?? p.drafted));
  const [words, setWords] = useState(p.start?.moment.words ?? "");
  const [year, setYear] = useState(p.start?.moment.year?.toString() ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<number | null>(null);

  async function propose() {
    setBusy("propose");
    setError(null);
    try {
      setTraits(keyed((await api.proposeProfile(p.path)).traits));
    } catch (err) {
      setError(failed(err, "No profile could be drafted."));
    } finally {
      setBusy(null);
    }
  }

  async function approve(e: FormEvent) {
    e.preventDefault();
    const y = year.trim() === "" ? null : Number(year);
    if (y !== null && !Number.isFinite(y)) {
      setError("The year is a number of the main chronicle, or empty.");
      return;
    }
    setBusy("approve");
    setError(null);
    try {
      const { profile } = await api.approveProfile(
        p.path,
        traits.map(({ kind, text, sources, quotes }) => ({ kind, text, sources, quotes })),
        { words, year: y },
      );
      refresh();
      p.onApproved(profile);
    } catch (err) {
      setError(failed(err, "The profile could not be saved."));
    } finally {
      setBusy(null);
    }
  }

  const set = (key: number, change: Partial<Trait>) =>
    setTraits(traits.map((t) => (t.key === key ? { ...t, ...change } : t)));
  const remove = (key: number) => setTraits(traits.filter((t) => t.key !== key));
  const add = (kind: Trait["kind"]) => {
    const key = nextKey++;
    setTraits([...traits, { kind, text: "", sources: [], quotes: [], key }]);
    setAdded(key);
  };
  const keys = (e: KeyboardEvent<HTMLTextAreaElement>, t: EditedTrait) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.blur();
    } else if (e.key === "Backspace" && t.text === "") {
      e.preventDefault();
      remove(t.key);
    }
  };
  const written = traits.filter((t) => t.text.trim() !== "").length;

  return (
    <form className="profile-form" onSubmit={approve}>
      <div className="talk-cols">
        <div>
          {KINDS.map(([kind, label]) => {
            const mine = traits.filter((t) => t.kind === kind);
            return (
              <section key={kind} className={`trait-group trait-group-${kind}`} aria-label={label}>
                <div className="trait-group-head">
                  <h2>{label}</h2>
                  <span className="muted">{mine.length}</span>
                </div>
                {kind === "unknown" && (
                  <p className="muted trait-group-note">
                    Asked about these, {p.name} improvises, and the line is marked as improvised.
                  </p>
                )}
                <ul className="traits">
                  {mine.map((t) => (
                    <li key={t.key} className={`trait trait-${t.kind}`}>
                      <GrowingText
                        aria-label="Trait"
                        className="trait-text"
                        placeholder="Write the trait…"
                        value={t.text}
                        focusNow={added === t.key}
                        onChange={(e) => set(t.key, { text: e.target.value })}
                        onKeyDown={(e) => keys(e, t)}
                      />
                      <div className="trait-tools">
                        <select
                          aria-label="Kind of trait"
                          value={t.kind}
                          onChange={(e) => set(t.key, { kind: e.target.value as Trait["kind"] })}
                        >
                          {KINDS.map(([k, l]) => (
                            <option key={k} value={k}>
                              {k === t.kind ? "Move…" : l}
                            </option>
                          ))}
                        </select>
                        <IconButton
                          label="Remove trait"
                          icon={X}
                          size="sm"
                          onClick={() => remove(t.key)}
                        />
                      </div>
                      <p className="muted sources">
                        {t.sources.length > 0 ? (
                          <>
                            <Sources paths={t.sources} />
                            {t.quotes[0] && <> · “{t.quotes[0].text}”</>}
                          </>
                        ) : t.kind === "unknown" ? (
                          "The entries don't say"
                        ) : (
                          "Added by you"
                        )}
                      </p>
                    </li>
                  ))}
                </ul>
                <button type="button" className="plain trait-add" onClick={() => add(kind)}>
                  <Plus size={14} aria-hidden="true" /> Add
                  <span className="sr-only"> to {label}</span>
                </button>
              </section>
            );
          })}
        </div>
        <aside className="talk-panel" aria-label="The moment">
          <h2>The moment</h2>
          <label className="field">
            <span>Speaks from</span>
            <input
              type="text"
              value={words}
              placeholder="For example: the year before the Exodus"
              onChange={(e) => setWords(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Year in the main chronicle (optional)</span>
            <input
              type="text"
              inputMode="decimal"
              value={year}
              onChange={(e) => setYear(e.target.value)}
            />
          </label>
          <Withheld path={p.path} name={p.name} year={year} />
          <ActionButton
            type="button"
            className="quiet"
            disabled={busy !== null}
            onClick={() => void propose()}
          >
            {busy === "propose" ? "Reading the entries…" : "Draft again from the entries"}
          </ActionButton>
        </aside>
      </div>
      <div className="talk-foot">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="talk-foot-row">
          <ActionButton type="submit" className="primary" disabled={busy !== null}>
            Approve and start talking
          </ActionButton>
          {p.onCancel && (
            <button type="button" className="quiet" onClick={p.onCancel}>
              Cancel
            </button>
          )}
          <p className="muted">
            {written} {written === 1 ? "trait" : "traits"} · saved in the library with your next
            version
          </p>
        </div>
      </div>
    </form>
  );
}

/** The saved conversations with a character: open one, export it, delete it. */
function TalkList(p: {
  name: string;
  talks: TalkSummary[];
  open: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onBack: () => void;
  onDeleted: (id: string) => void;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(id: string) {
    setError(null);
    try {
      downloadTalk(p.name, (await api.talk(id)).talk);
    } catch (err) {
      setError(failed(err, "The conversation could not be exported."));
    }
  }
  async function remove(id: string) {
    setError(null);
    try {
      await api.deleteTalk(id);
      setAsking(null);
      p.onDeleted(id);
    } catch (err) {
      setError(failed(err, "The conversation could not be deleted."));
    }
  }

  return (
    <section className="talk-list" aria-label={`Conversations with ${p.name}`}>
      <button type="button" className="talk-pill talk-back" onClick={p.onBack}>
        <ArrowLeft size={15} aria-hidden="true" /> Back to the conversation
      </button>
      <div className="talk-list-head">
        <h2>Conversations with {p.name}</h2>
        <button type="button" className="talk-pill is-main" onClick={p.onNew}>
          <Plus size={15} aria-hidden="true" /> New conversation
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {p.talks.length === 0 && <p className="muted">No conversations are saved yet.</p>}
      <ul>
        {p.talks.map((t) => (
          <li key={t.id}>
            <div className="talk-list-what">
              <button
                type="button"
                className="plain talk-list-title"
                onClick={() => p.onOpen(t.id)}
              >
                {t.title || "Nothing said yet"}
              </button>
              {t.id === p.open && <span className="talk-list-now">Open now</span>}
              <p className="muted">
                {day(t.updatedAt)} · speaking from {momentText(t.moment)} · {t.lines}{" "}
                {t.lines === 1 ? "line" : "lines"}
                {t.kept > 0 && ` · ${t.kept} added to the entry`}
              </p>
            </div>
            {asking === t.id ? (
              <span className="talk-list-ask">
                <ActionButton
                  type="button"
                  className="quiet danger"
                  onClick={() => void remove(t.id)}
                >
                  Delete
                </ActionButton>{" "}
                <button type="button" className="quiet" onClick={() => setAsking(null)}>
                  Keep
                </button>
              </span>
            ) : (
              <span className="talk-list-tools">
                <IconButton
                  label="Export this conversation"
                  icon={Download}
                  size="sm"
                  onClick={() => void save(t.id)}
                />
                <IconButton
                  label="Delete this conversation"
                  icon={Trash2}
                  size="sm"
                  onClick={() => setAsking(t.id)}
                />
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The character's face: the first picture in their entry, or their initial. */
function Avatar(p: { name: string; src: string | null; size?: "sm" | "lg"; live?: boolean }) {
  return (
    <span
      className={`talk-avatar${p.size ? ` is-${p.size}` : ""}${p.live ? " is-live" : ""}`}
      aria-hidden="true"
    >
      {p.src ? <img src={p.src} alt="" /> : (p.name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

const clock = (at: string | undefined) =>
  at ? new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : null;
const dayOf = (at: string) => new Date(at).toDateString();
const dayName = (at: string) => {
  const d = new Date(at);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return day(at);
};
/** Seconds as the waiting clock shows them: 0:07, 1:24. */
const ticks = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** A turn of the conversation: what the author said, or the character's lines one after another. */
type Turn =
  | { who: "author"; at: number; line: Extract<TalkLine, { who: "author" }> }
  | {
      who: "character";
      at: number;
      lines: { i: number; line: Extract<TalkLine, { who: "character" }> }[];
    };
function turnsOf(lines: TalkLine[]): Turn[] {
  const turns: Turn[] = [];
  lines.forEach((line, i) => {
    const last = turns.at(-1);
    if (line.who === "author") turns.push({ who: "author", at: i, line });
    else if (last?.who === "character") last.lines.push({ i, line });
    else turns.push({ who: "character", at: i, lines: [{ i, line }] });
  });
  return turns;
}

/** Whether the conversation ends with something said aloud (stage 66). */
const spokenLast = (lines: TalkLine[]) => lines.at(-1)?.voice === true;

/** An answer on its way, or one that did not come. */
interface Pending {
  text: string;
  /** The conversation it goes into; null starts a new one. */
  talk: string | null;
  started: number;
  run: string | null;
  /** The character's lines as far as they are written. */
  written: string[];
  state: "working" | "stopping" | "stopped" | "failed";
  error?: string;
  /** Stage 68: said in place of the author's line `from` (an edit), or asked again there. */
  redo?: { from: number; again?: boolean };
}

/**
 * Stage 68: the conversation with another of the answers to the author's line `at` shown in place
 * of the one shown now. The one shown goes back among the others where it was.
 */
export function showVersion(lines: TalkLine[], at: number, to: number): TalkLine[] {
  const asker = lines[at];
  if (asker?.who !== "author" || !asker.others?.length) return lines;
  let endAt = at + 1;
  while (lines[endAt]?.who === "character") endAt++;
  const shown = lines.slice(at + 1, endAt) as CharacterReplyLine[];
  const all = [...asker.others];
  const here = Math.min(asker.shown ?? all.length, all.length);
  all.splice(here, 0, shown);
  const next = Math.max(0, Math.min(to, all.length - 1));
  const others = all.filter((_, k) => k !== next);
  return [
    ...lines.slice(0, at),
    { ...asker, others, shown: next },
    ...all[next]!,
    ...lines.slice(endAt),
  ];
}

/**
 * Stage 68: the conversation without the character's reply that starts at `from`. When the author's
 * line before it has other answers, the nearest one is shown in its place.
 */
export function withoutReply(lines: TalkLine[], from: number): TalkLine[] {
  let endAt = from;
  while (lines[endAt]?.who === "character") endAt++;
  const asker = lines[from - 1];
  if (asker?.who === "author" && asker.others?.length) {
    const others = [...asker.others];
    const next = Math.min(asker.shown ?? others.length, others.length - 1);
    const [instead] = others.splice(next, 1);
    return [
      ...lines.slice(0, from - 1),
      { ...asker, others, shown: next },
      ...instead!,
      ...lines.slice(endAt),
    ];
  }
  return [...lines.slice(0, from), ...lines.slice(endAt)];
}

/** How long a finger rests on a message before its menu opens (stage 68). */
const HOLD_MS = 450;

/** The character's answer being waited for: dots, then the words as they come, and a clock. */
function Waiting(p: {
  name: string;
  avatar: string | null;
  pending: Pending;
  offer?: ReturnType<typeof useNotificationOffer>;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  const waited = now - p.pending.started;
  const slow = waited >= 20_000;
  const writing = p.pending.written.length > 0;
  const label =
    p.pending.state === "stopping"
      ? "Stopping"
      : writing
        ? "Writing"
        : slow
          ? "Still thinking"
          : "Thinking";
  return (
    <li className="talk-turn talk-them is-waiting">
      <Avatar name={p.name} src={p.avatar} size="sm" live />
      <div>
        <p className="talk-who">{p.name}</p>
        <span className="sr-only" role="status">
          {p.name} is answering
        </span>
        {writing ? (
          <div className="talk-card" aria-hidden="true">
            {p.pending.written.map((t, i) => (
              <p key={i} className="talk-said">
                {t}
                {i === p.pending.written.length - 1 && <span className="talk-caret" />}
              </p>
            ))}
          </div>
        ) : (
          <div className="talk-typing" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
        )}
        <p className="talk-wait" aria-hidden="true">
          <span className="talk-wait-what">{label}</span> ·{" "}
          <span className="talk-wait-clock">{ticks(waited)}</span>
          {slow && !writing && <span className="talk-wait-slow"> · Taking longer than usual</span>}
        </p>
        {p.offer && <NotifyOffer name={p.name} {...p.offer} />}
      </div>
    </li>
  );
}

/**
 * Stage 69: the offer of a notification when the character answers, under the dots, the first
 * time on a device. In a Safari tab on an iPhone it says how to add Frontier to the Home Screen.
 */
function NotifyOffer(p: { name: string; offer: Offer; accept: () => void; dismiss: () => void }) {
  const { offer } = p;
  if (offer.kind === "none") return null;
  if (offer.kind === "on") {
    return (
      <p className="talk-notify-on" role="status">
        <Bell size={14} aria-hidden="true" /> On. You'll get a notification here when {p.name}{" "}
        answers.
      </p>
    );
  }
  return (
    <div className="talk-notify" role="group" aria-label="Notifications">
      <Bell size={18} aria-hidden="true" className="talk-notify-icon" />
      <div>
        {offer.kind === "home-screen" ? (
          <>
            <p>
              <strong>Want a notification when {p.name} answers?</strong>
            </p>
            <p className="talk-notify-small">
              On iPhone and iPad, notifications only work in Frontier from your Home Screen.
            </p>
            <ol>
              <li>
                Tap Share in Safari, then <strong>Add to Home Screen</strong>.
              </li>
              <li>Open Frontier from the new icon and sign in.</li>
              <li>Your next message will offer notifications.</li>
            </ol>
          </>
        ) : (
          <p>
            <strong>Get a notification when {p.name} answers?</strong>
            <br />
            Then you can leave this page and come back when the reply is ready.
          </p>
        )}
        {offer.kind === "failed" && (
          <p className="talk-notify-error" role="alert">
            {offer.message}
          </p>
        )}
        <div className="talk-notify-acts">
          {(offer.kind === "ask" || offer.kind === "working" || offer.kind === "failed") && (
            <button
              type="button"
              className="primary"
              onClick={p.accept}
              disabled={offer.kind === "working"}
            >
              {offer.kind === "working" ? "Turning on…" : "Turn on"}
            </button>
          )}
          <button type="button" onClick={p.dismiss}>
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}

/** Talking with a character, in their voice, from their moment. */
export function TalkPage() {
  const { pathname, search } = useLocation();
  const path = decodeURIComponent(pathname.replace(/^\/talk\//, ""));
  // Stage 69: a notification opens the conversation it is about.
  const asked = new URLSearchParams(search).get("talk");
  // Stage 75: the note the character left on Home, shown until the conversation starts.
  const said = new URLSearchParams(search).get("said");
  const name = titleOf(path);
  const refresh = useRefresh();
  // A reader talks with a character that has a profile, and keeps their own conversations; making
  // the profile and adding what was said to the entry change the project, and are writers'
  // (stage 31, roles).
  const canWrite = useCanWrite();
  const [profile, setProfile] = useState<CharacterProfile | null | undefined>(undefined);
  /** Set while the profile is edited: the traits to open with when there is no profile yet. */
  const [editing, setEditing] = useState<Trait[] | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [talks, setTalks] = useState<TalkSummary[]>([]);
  /** The open conversation; null until the first thing is said in a new one. */
  const [talk, setTalk] = useState<CharacterTalk | null>(null);
  // Stage 70: free to improvise beyond the entries, kept per conversation; a new one starts in canon.
  const [freshFree, setFreshFree] = useState(false);
  const free = talk ? (talk.free ?? false) : freshFree;
  const [listing, setListing] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [message, setMessage] = useState("");
  /** The answer on its way, or the one that did not come. */
  const [pending, setPending] = useState<Pending | null>(null);
  const busy = pending?.state === "working" || pending?.state === "stopping";
  /** The line whose tools are shown on a phone, where nothing hovers. */
  const [tapped, setTapped] = useState<number | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  // Things to say next, from the Proposing fields model, for the conversation as it stands.
  const [ideas, setIdeas] = useState<{ at: string; n: number; list: string[] } | null>(null);
  // Asking for other suggestions: each press is a new round, avoiding what was shown.
  const [round, setRound] = useState<{ at: string; n: number; avoid: string[] }>({
    at: "",
    n: 0,
    avoid: [],
  });
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  /** Stage 68: the author's line being edited in place, and its words so far. */
  const [rewriting, setRewriting] = useState<{ at: number; text: string } | null>(null);
  /** Stage 68: the menu a long press opened on a phone, for the turn starting at `at`. */
  const [menu, setMenu] = useState<{ at: number; x: number; y: number; up: boolean } | null>(null);
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLLIElement>(null);
  const reading = useRef<AbortController | null>(null);
  // Stage 66: talking out loud. Each exchange is saved into the open conversation as it ends.
  const call = useVoiceCall({
    path,
    talk,
    free,
    onSaved: (t) => {
      setTalk(t);
      void api.talks(path).then(
        (r) => setTalks(r.talks),
        () => undefined,
      );
    },
  });
  const calling = call.state.phase !== "off";
  const liveWords = call.state.exchanges.map((x) => x.said.length + x.answer.length).join();
  // Stage 69: a notification when the character answers, offered while waiting.
  const notify = useNotificationOffer();
  // While an answer is written, the server is told whether the author is looking, so it sends a
  // notification only to an author who went away.
  const watching = pending?.state === "working" ? pending.run : null;
  useEffect(() => {
    if (!watching) return;
    const seen = () => void api.seenSaying(watching, document.visibilityState === "hidden");
    const gone = () => void api.seenSaying(watching, true);
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("pagehide", gone);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("pagehide", gone);
    };
  }, [watching]);

  useEffect(() => {
    let live = true;
    setProfile(undefined);
    setTalk(null);
    setTalks([]);
    setEditing(null);
    setListing(false);
    setPending(null);
    setAvatar(null);
    // The character's face: the first picture in their entry.
    api.entry(path).then(
      (e) => {
        const pic = e.links?.find((l) => l.kind === "image" && l.target);
        if (live && pic?.target) setAvatar(imageUrl(pic.target, 320));
      },
      () => undefined,
    );
    void (async () => {
      const found = await api.characterProfile(path).then(
        (r) => r.profile,
        () => null,
      );
      // The page opens on the conversation last spoken in, or the one a notification is about.
      const saved = found
        ? await api.talks(path).then(
            (r) => r.talks,
            () => [],
          )
        : [];
      const open = saved.find((t) => t.id === asked) ?? saved[0];
      const latest = open
        ? await api.talk(open.id).then(
            (r) => r.talk,
            () => null,
          )
        : null;
      if (!live) return;
      setTalks(saved);
      setTalk(latest);
      setProfile(found);
    })();
    return () => {
      live = false;
    };
  }, [path, asked]);

  const lines = talk?.lines ?? [];
  const writtenSoFar = pending?.written.join("").length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [lines.length, pending?.state, writtenSoFar, liveWords, call.state.remembering]);
  const ideasAt = `${path}|${talk?.id ?? ""}|${lines.length}`;
  const wantIdeas = Boolean(profile) && editing === null && !pending && !listing && !calling;
  useEffect(() => {
    if (!wantIdeas) return;
    let live = true;
    const again = round.at === ideasAt;
    api.characterIdeas(path, talk?.id ?? null, again ? round.avoid : []).then(
      (r) => live && setIdeas({ at: ideasAt, n: round.n, list: r.ideas }),
      // A failed refresh keeps what was shown.
      () =>
        live &&
        setIdeas((i) =>
          again && i ? { ...i, n: round.n } : { at: ideasAt, n: round.n, list: [] },
        ),
    );
    return () => {
      live = false;
    };
    // The talk's id and length are in ideasAt.
  }, [ideasAt, wantIdeas, round]);
  // Stage 68: Escape closes a long-press menu.
  useEffect(() => {
    if (!menu) return;
    const esc = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [menu]);
  // Leaving the page stops reading the answer; the server still saves it.
  useEffect(() => () => reading.current?.abort(), []);

  const relist = () =>
    api.talks(path).then(
      (r) => setTalks(r.talks),
      () => undefined,
    );

  async function draft() {
    setDrafting(true);
    setError(null);
    try {
      setEditing((await api.proposeProfile(path)).traits);
    } catch (err) {
      setError(failed(err, "No profile could be drafted."));
    } finally {
      setDrafting(false);
    }
  }

  async function say(text: string, into: string | null, redo?: Pending["redo"]) {
    const started = Date.now();
    const run = new AbortController();
    reading.current = run;
    setError(null);
    setRewriting(null);
    setMenu(null);
    const before = redo ? talk?.lines : undefined;
    setPending({
      text,
      talk: into,
      started,
      run: null,
      written: [],
      state: "working",
      ...(redo ? { redo } : {}),
    });
    const update = (change: Partial<Pending>) =>
      setPending((p) => (p && p.started === started ? { ...p, ...change } : p));
    let id: string | null = null;
    try {
      const said = await api
        .sayStreamed(
          path,
          text,
          into,
          (e) => {
            if (e.type === "run") {
              id = e.run;
              update({ run: e.run });
              // Stage 69: the page was hidden before the answer began (sent, then switched away).
              if (document.visibilityState === "hidden") void api.seenSaying(e.run, true);
            } else update({ written: e.lines });
          },
          run.signal,
          redo,
          free,
        )
        .catch((err: unknown) => {
          // Stage 69: the stream was cut (the phone was locked), but the server goes on and
          // saves the answer: it is read by its run once the page can reach the server.
          if (id && err instanceof ApiFailure && err.code === "offline" && !run.signal.aborted) {
            return answerOf(id, run.signal);
          }
          throw err;
        });
      if (run.signal.aborted) return;
      setTalk(said.talk);
      setPending(null);
      void relist();
      if (before && said.talk) {
        offerUndo(
          said.talk.id,
          before,
          redo?.again
            ? `${name} answered again.`
            : `Your message was changed and ${name} answered again.`,
        );
      }
    } catch (err) {
      if (run.signal.aborted) return;
      const stopped = err instanceof ApiFailure && err.code === "ai_stopped";
      update({
        state: stopped ? "stopped" : "failed",
        written: [],
        error: failed(err, `${name} did not answer.`),
      });
    } finally {
      if (reading.current === run) reading.current = null;
    }
  }

  /**
   * Stage 69: the answer of a run whose stream was cut. Asked again every few seconds while the
   * page is shown, until the answer is saved, the run ends otherwise, or ten minutes pass.
   */
  async function answerOf(id: string, signal: AbortSignal) {
    const until = Date.now() + 10 * 60_000;
    for (;;) {
      if (signal.aborted) throw new ApiFailure(0, "stopped", "Stopped.");
      if (document.visibilityState === "visible") {
        const now = await api.sayingRun(id).catch((err: unknown) => {
          if (err instanceof ApiFailure && err.code === "offline") return null;
          throw err;
        });
        if (now?.event === "done") return now.data;
        if (now?.event === "error") {
          throw new ApiFailure(
            200,
            now.data.code ?? "unknown",
            now.data.message ?? `${name} did not answer.`,
          );
        }
      }
      if (Date.now() > until) {
        throw new ApiFailure(0, "offline", "The connection was lost before the answer came.");
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  function send(e?: FormEvent) {
    e?.preventDefault();
    const text = message.trim();
    if (!text || busy) return;
    setMessage("");
    setTapped(null);
    void say(text, talk?.id ?? null);
    box.current?.focus();
  }

  function stop() {
    const run = pending?.run;
    if (!run || pending.state !== "working") return;
    setPending({ ...pending, state: "stopping" });
    api.stopSaying(run).catch(() => {
      // The stop could not reach the server: stop waiting for the answer at least.
      reading.current?.abort();
      setPending((p) => (p ? { ...p, state: "stopped", written: [] } : p));
    });
  }

  function editAgain() {
    if (!pending) return;
    setMessage(pending.text);
    setPending(null);
    box.current?.focus();
  }

  /** Saves the conversation's lines as left, and offers to put back what was there. */
  async function relines(next: TalkLine[], said: string) {
    if (!talk) return;
    const before = talk.lines;
    setMenu(null);
    setTalk({ ...talk, lines: next });
    try {
      const saved = await api.saveTalkLines(talk.id, next);
      setTalk(saved.talk);
      if (said) offerUndo(talk.id, before, said);
    } catch (err) {
      setTalk({ ...talk, lines: before });
      setError(failed(err, "The conversation could not be changed."));
    }
  }

  function offerUndo(id: string, before: TalkLine[], said: string) {
    toast({
      message: said,
      action: {
        label: "Undo",
        run: () =>
          void api.saveTalkLines(id, before).then(
            (r) => setTalk((t) => (t?.id === id ? r.talk : t)),
            (err: unknown) => setError(failed(err, "That could not be undone.")),
          ),
      },
    });
  }

  function copy(text: string) {
    setMenu(null);
    void navigator.clipboard?.writeText(text).then(
      () => toast({ message: "Copied." }),
      () => undefined,
    );
  }

  /** Asks the character again for its answer to the author's line `at`, keeping the one before. */
  function askAgain(at: number) {
    const asker = lines[at];
    if (!talk || asker?.who !== "author" || busy) return;
    void say(asker.text, talk.id, { from: at, again: true });
  }

  function saveRewrite() {
    if (!rewriting || !talk) return;
    const text = rewriting.text.trim();
    if (!text) return;
    void say(text, talk.id, { from: rewriting.at });
  }

  /** On a phone, a finger resting on a message opens its menu. */
  const holdable = (at: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType !== "touch" || busy || calling || rewriting) return;
      if ((e.target as HTMLElement).closest("a, button, textarea")) return;
      const el = e.currentTarget;
      const x = e.clientX;
      const y = e.clientY;
      hold.current = {
        x,
        y,
        timer: window.setTimeout(() => {
          hold.current = null;
          const box = el.getBoundingClientRect();
          const up = box.bottom > window.innerHeight * 0.6;
          setTapped(null);
          setMenu({
            at,
            x: Math.min(x, window.innerWidth - 220),
            y: up ? box.top : box.bottom,
            up,
          });
          navigator.vibrate?.(10);
        }, HOLD_MS),
      };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const h = hold.current;
      if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 10) {
        clearTimeout(h.timer);
        hold.current = null;
      }
    },
    onPointerUp: () => {
      if (hold.current) clearTimeout(hold.current.timer);
      hold.current = null;
    },
    onPointerCancel: () => {
      if (hold.current) clearTimeout(hold.current.timer);
      hold.current = null;
    },
    onContextMenu: (e: React.MouseEvent) => {
      // A long press on a phone opens the browser's menu too: ours is the one wanted.
      if (window.matchMedia?.("(pointer: coarse)").matches) e.preventDefault();
    },
  });

  async function keep(i: number) {
    const line = lines[i];
    if (!talk || !line || line.who !== "character") return;
    try {
      const kept = await api.keepLine(path, line.text, talk.id, i);
      refresh();
      setTalk(
        kept.talk ?? {
          ...talk,
          lines: talk.lines.map((l, j) =>
            j === i && l.who === "character" ? { ...l, kept: true } : l,
          ),
        },
      );
      void relist();
    } catch (err) {
      setError(failed(err, "The line could not be added."));
    }
  }

  async function open(id: string) {
    if (calling) call.end();
    setError(null);
    try {
      setTalk((await api.talk(id)).talk);
      reading.current?.abort();
      setPending(null);
      setListing(false);
    } catch (err) {
      setError(failed(err, "The conversation could not be opened."));
      void relist();
    }
  }

  /** Leaves the open conversation for a new one; an answer on its way is still saved. */
  const newTalk = () => {
    if (calling) call.end();
    reading.current?.abort();
    setPending(null);
    setTalk(null);
    setFreshFree(false);
    setListing(false);
  };

  /** Stage 70: flips free to improvise for the open conversation, and remembers it. */
  const setFree = (on: boolean) => {
    if (!talk) {
      setFreshFree(on);
      return;
    }
    const id = talk.id;
    setTalk({ ...talk, free: on });
    api.saveTalkFree(id, on).catch((e: unknown) => {
      setTalk((t) => (t?.id === id ? { ...t, free: !on } : t));
      setError(failed(e, "That could not be changed."));
    });
  };

  const ask = (text: string) => {
    setSheet(false);
    setListing(false);
    setMessage(text);
    box.current?.focus();
  };

  if (profile === undefined)
    return <Loading kind="doc" label="Opening the conversation" className="ui-loading-page" />;
  const talking = profile !== null && editing === null;
  const unknown = profile?.traits.filter((t) => t.kind === "unknown") ?? [];
  const suggested = ideas?.at === ideasAt ? ideas.list : [];
  // Stage 68: what can be done to what was said, while nothing else is under way.
  const tools = Boolean(talk) && !busy && !calling && rewriting === null;
  const dimmed = (at: number) => (rewriting && at > rewriting.at ? " is-dimmed" : "");
  /** The author's line a reply answers, when it is the last answer and can be asked again. */
  const againAt = (turn: Extract<Turn, { who: "character" }>): number | null => {
    const endAt = turn.lines.at(-1)!.i;
    return endAt === lines.length - 1 && lines[turn.at - 1]?.who === "author" ? turn.at - 1 : null;
  };
  const refreshing = ideas?.at === ideasAt && round.at === ideasAt && ideas.n !== round.n;
  // Stage 72: the ideas for this point of the talk are on their way (first time or another round).
  const thinking = wantIdeas && (ideas?.at !== ideasAt || refreshing);

  return (
    <article className={`entry wide talk${talking ? " is-talking" : ""}`}>
      <header className={talking ? "talk-head" : "entry-head"}>
        {talking && <Avatar name={name} src={avatar} size="lg" />}
        <div className="talk-head-who">
          <p className="muted talk-crumb">
            <Link to={entryUrl(path)}>{name}</Link>
          </p>
          <h1>Talk with {name}</h1>
          {talking && (
            <p className="muted lede talk-moment">Speaking from {momentText(profile.moment)}</p>
          )}
        </div>
        {talking && (
          <div className="talk-head-actions">
            {!listing && (
              <button type="button" className="talk-pill is-main talk-desk" onClick={newTalk}>
                <Plus size={15} aria-hidden="true" /> New conversation
              </button>
            )}
            <button
              type="button"
              className="talk-pill"
              aria-label={`Conversations (${talks.length})`}
              aria-pressed={listing}
              onClick={() => setListing(!listing)}
            >
              <span className="talk-desk">Conversations</span>
              <MessageSquare className="talk-phone-icon" size={16} aria-hidden="true" />
              <span className="talk-count">{talks.length}</span>
            </button>
            <button type="button" className="talk-pill talk-phone" onClick={() => setSheet(true)}>
              Profile
            </button>
          </div>
        )}
      </header>

      {profile === null && !canWrite && (
        <section className="talk-empty">
          <h2>{name} has no profile yet</h2>
          <p className="muted">
            There is no one to talk with until a writer or an owner of the project drafts and
            approves a profile.
          </p>
        </section>
      )}

      {profile === null && editing === null && canWrite && (
        <section className="talk-empty">
          <h2>{name} needs a profile before speaking</h2>
          <p>
            The profile is what the character speaks from. Frontier drafts it from the entries; you
            correct it and approve it.
          </p>
          <dl>
            <div>
              <dt>How they speak</dt>
              <dd>Voice, habits of speech</dd>
            </div>
            <div>
              <dt>What they know</dt>
              <dd>Facts the entries give them</dd>
            </div>
            <div>
              <dt>What they believe</dt>
              <dd>Convictions, right or wrong</dd>
            </div>
            <div>
              <dt>Not known</dt>
              <dd>What the entries leave open</dd>
            </div>
          </dl>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <p className="change-actions">
            <ActionButton
              type="button"
              className="primary"
              disabled={drafting}
              onClick={() => void draft()}
            >
              {drafting ? "Reading the entries…" : "Draft a profile from the entries"}
            </ActionButton>
          </p>
          <p className="muted">
            Reads {name}'s entry and up to eleven entries around it. Nothing is saved until you
            approve.{" "}
            <button
              type="button"
              className="plain"
              disabled={drafting}
              onClick={() => setEditing([])}
            >
              Write it yourself instead
            </button>
          </p>
        </section>
      )}

      {editing !== null && canWrite && (
        <ProfileEditor
          path={path}
          name={name}
          start={profile}
          drafted={editing}
          onApproved={(p) => {
            setProfile(p);
            setEditing(null);
          }}
          onCancel={profile ? () => setEditing(null) : null}
        />
      )}

      {talking && (
        <div className="talk-cols">
          <div className="talk-convo">
            {listing ? (
              <TalkList
                name={name}
                talks={talks}
                open={talk?.id ?? null}
                onOpen={(id) => void open(id)}
                onBack={() => setListing(false)}
                onNew={newTalk}
                onDeleted={(id) => {
                  if (talk?.id === id) setTalk(null);
                  void relist();
                }}
              />
            ) : (
              <>
                {lines.length === 0 && !pending && !calling && (
                  <div className="talk-hello">
                    <Avatar name={name} src={avatar} size="lg" />
                    <h2>{name} is listening</h2>
                    {said && (
                      <blockquote className="talk-said">
                        <q>{said}</q>
                        <span className="muted"> {name}, in a note on Home. Answer it below.</span>
                      </blockquote>
                    )}
                    <p className="muted">
                      {name} answers from the profile and the entries, in their own voice.{" "}
                      {free ? (
                        <>
                          Free to improvise, {name} may invent what the entries don't say. Invented
                          lines are marked <span className="talk-chip is-invented">Invented</span>.
                        </>
                      ) : (
                        <>
                          A line the entries don't back is marked{" "}
                          <span className="talk-chip is-improvised">Improvised</span>.
                        </>
                      )}
                    </p>
                  </div>
                )}
                {free && (lines.length > 0 || pending) && (
                  <p className="talk-free-note">
                    Free to improvise: {name} may invent beyond the entries. Invented lines are
                    marked.
                  </p>
                )}
                <ol className="talk-lines" aria-live="polite" aria-relevant="additions">
                  {turnsOf(
                    pending?.redo
                      ? lines.slice(0, pending.redo.from + (pending.redo.again ? 1 : 0))
                      : lines,
                  ).map((turn, k, all) => {
                    const at = turn.who === "author" ? turn.line.at : turn.lines[0]!.line.at;
                    const before = all[k - 1];
                    const beforeAt =
                      before?.who === "author" ? before.line.at : before?.lines[0]!.line.at;
                    const newDay = at && (!beforeAt || dayOf(beforeAt) !== dayOf(at));
                    // Stage 66: a voice call begins where spoken lines follow typed ones.
                    const spoken = (t: Turn | undefined) =>
                      t
                        ? (t.who === "author" ? t.line.voice : t.lines[0]!.line.voice) === true
                        : false;
                    const callBegins = spoken(turn) && !spoken(before);
                    const mark = spoken(turn) ? (
                      <Mic size={11} className="voice-mark" aria-label="Said aloud" />
                    ) : null;
                    return (
                      <Fragment key={turn.at}>
                        {newDay && (
                          <li className="talk-day" aria-hidden="true">
                            {dayName(at)}
                          </li>
                        )}
                        {callBegins && (
                          <li className="talk-call-divider">
                            <Phone size={12} aria-hidden="true" /> Voice call
                            {clock(at) ? ` · ${clock(at)}` : ""}
                          </li>
                        )}
                        {turn.who === "author" && rewriting?.at === turn.at ? (
                          <li className="talk-turn talk-me talk-rewrite">
                            <GrowingText
                              aria-label="Edit what you said"
                              value={rewriting.text}
                              autoFocus
                              onChange={(e) => setRewriting({ ...rewriting, text: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") setRewriting(null);
                                if (
                                  e.key === "Enter" &&
                                  !e.shiftKey &&
                                  !e.nativeEvent.isComposing
                                ) {
                                  e.preventDefault();
                                  saveRewrite();
                                }
                              }}
                            />
                            <span className="talk-stamp">
                              {turn.at < lines.length - 1
                                ? `${name} answers again from here. What came after this is replaced.`
                                : `${name} answers again.`}
                            </span>
                            <span className="talk-rewrite-actions">
                              <button
                                type="button"
                                className="talk-pill"
                                onClick={() => setRewriting(null)}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                className="talk-pill is-main"
                                disabled={!rewriting.text.trim()}
                                onClick={saveRewrite}
                              >
                                Save and ask again
                              </button>
                            </span>
                          </li>
                        ) : turn.who === "author" ? (
                          <li
                            className={`talk-turn talk-me${dimmed(turn.at)}${menu?.at === turn.at ? " is-held" : ""}`}
                            {...holdable(turn.at)}
                          >
                            {tools && (
                              <span className="talk-hover-tools">
                                <IconButton
                                  label="Copy"
                                  icon={Copy}
                                  size="sm"
                                  onClick={() => copy(turn.line.text)}
                                />
                                <IconButton
                                  label="Edit"
                                  icon={Pencil}
                                  size="sm"
                                  onClick={() =>
                                    setRewriting({ at: turn.at, text: turn.line.text })
                                  }
                                />
                              </span>
                            )}
                            <p className="talk-author">{turn.line.text}</p>
                            {(clock(at) || turn.line.edited) && (
                              <span className="talk-stamp">
                                {mark}
                                {clock(at)}
                                {turn.line.edited && (
                                  <>
                                    {clock(at) ? " · " : ""}
                                    <em>edited</em>
                                  </>
                                )}
                              </span>
                            )}
                          </li>
                        ) : (
                          <li
                            className={`talk-turn talk-them${dimmed(turn.at)}${menu?.at === turn.at ? " is-held" : ""}`}
                            {...holdable(turn.at)}
                          >
                            <Avatar name={name} src={avatar} size="sm" />
                            <div>
                              <p className="talk-who">
                                {name}
                                {clock(at) && (
                                  <span className="talk-stamp">
                                    {mark}
                                    {clock(at)}
                                  </span>
                                )}
                              </p>
                              <div className="talk-card">
                                {turn.lines.map(({ i, line: l }) => (
                                  <div
                                    key={i}
                                    className={
                                      "talk-character" +
                                      (l.improvised
                                        ? l.free
                                          ? " is-invented"
                                          : " is-improvised"
                                        : "") +
                                      (tapped === i ? " is-tapped" : "")
                                    }
                                    onClick={(e) => {
                                      if ((e.target as HTMLElement).closest("a, button")) return;
                                      setTapped(tapped === i ? null : i);
                                    }}
                                  >
                                    <p className="talk-said">
                                      {l.text}{" "}
                                      {l.unchecked ? (
                                        <span
                                          className="talk-chip is-unchecked"
                                          title="No text model could check this against the entries."
                                        >
                                          Not checked
                                        </span>
                                      ) : l.improvised && l.free ? (
                                        <span
                                          className="talk-chip is-invented"
                                          title="Invented while free to improvise: the entries don't say this."
                                        >
                                          Invented
                                          <span className="sr-only">
                                            : the entries don't say this.
                                          </span>
                                        </span>
                                      ) : l.improvised ? (
                                        <span
                                          className="talk-chip is-improvised"
                                          title="Nothing in the entries says this."
                                        >
                                          Improvised
                                          <span className="sr-only">
                                            : nothing in the entries says this.
                                          </span>
                                        </span>
                                      ) : (
                                        l.sources.map((src) => (
                                          <Link
                                            key={src}
                                            className="talk-chip sources"
                                            to={entryUrl(src)}
                                            title={`From ${titleOf(src)}`}
                                          >
                                            <span className="sr-only">From </span>
                                            {titleOf(src)}
                                          </Link>
                                        ))
                                      )}
                                      {l.cut && (
                                        <span
                                          className="talk-chip is-cut"
                                          title="You spoke over this, and it stopped."
                                        >
                                          cut off
                                        </span>
                                      )}
                                      {l.kept && (
                                        <span className="talk-chip is-kept">
                                          ✓ Added to {name}'s entry
                                        </span>
                                      )}
                                    </p>
                                    {!l.kept && canWrite && (
                                      <span className="talk-line-tools">
                                        <ActionButton
                                          type="button"
                                          className="talk-mini"
                                          onClick={() => void keep(i)}
                                        >
                                          <Plus size={12} aria-hidden="true" /> Add to {name}'s
                                          entry
                                        </ActionButton>
                                      </span>
                                    )}
                                  </div>
                                ))}
                                {(() => {
                                  const asker = lines[turn.at - 1];
                                  if (asker?.who !== "author" || !asker.others?.length) return null;
                                  const count = asker.others.length + 1;
                                  const here = Math.min(asker.shown ?? count - 1, count - 1);
                                  return (
                                    <p className="talk-versions">
                                      <IconButton
                                        label="The answer before"
                                        icon={ChevronLeft}
                                        size="sm"
                                        disabled={!tools || here === 0}
                                        onClick={() =>
                                          void relines(
                                            showVersion(lines, turn.at - 1, here - 1),
                                            "",
                                          )
                                        }
                                      />
                                      <span>
                                        {here + 1} / {count}
                                      </span>
                                      <IconButton
                                        label="The answer after"
                                        icon={ChevronRight}
                                        size="sm"
                                        disabled={!tools || here === count - 1}
                                        onClick={() =>
                                          void relines(
                                            showVersion(lines, turn.at - 1, here + 1),
                                            "",
                                          )
                                        }
                                      />
                                    </p>
                                  );
                                })()}
                              </div>
                            </div>
                            {tools && (
                              <span className="talk-hover-tools is-side">
                                <IconButton
                                  label="Copy"
                                  icon={Copy}
                                  size="sm"
                                  onClick={() =>
                                    copy(turn.lines.map((l) => l.line.text).join("\n"))
                                  }
                                />
                                {againAt(turn) !== null && (
                                  <IconButton
                                    label="Try again"
                                    icon={RotateCw}
                                    size="sm"
                                    onClick={() => askAgain(againAt(turn)!)}
                                  />
                                )}
                                <IconButton
                                  label="Delete"
                                  icon={Trash2}
                                  size="sm"
                                  className="is-danger"
                                  onClick={() =>
                                    void relines(
                                      withoutReply(lines, turn.at),
                                      `${name}'s reply was deleted.`,
                                    )
                                  }
                                />
                              </span>
                            )}
                          </li>
                        )}
                      </Fragment>
                    );
                  })}
                  {calling && !spokenLast(lines) && call.state.phase !== "failed" && (
                    <li className="talk-call-divider">
                      <Phone size={12} aria-hidden="true" /> Voice call
                    </li>
                  )}
                  {call.state.exchanges.map((x, k, all) => {
                    const isLive = x.state === "live" && k === all.length - 1;
                    return (
                      <Fragment key={x.key}>
                        {x.said !== "" && (
                          <li className="talk-turn talk-me">
                            <p
                              className={`talk-author${isLive && call.state.who === "you" ? " is-hearing" : ""}`}
                            >
                              {x.said}
                            </p>
                            <span className="talk-stamp">
                              <Mic size={11} className="voice-mark" aria-hidden="true" />
                              {isLive && call.state.who === "you" ? "Hearing you…" : clock(x.at)}
                            </span>
                          </li>
                        )}
                        {x.answer !== "" ? (
                          <li className="talk-turn talk-them">
                            <Avatar name={name} src={avatar} size="sm" />
                            <div>
                              <p className="talk-who">
                                {name}
                                <span className="talk-stamp">
                                  <Mic size={11} className="voice-mark" aria-hidden="true" />
                                  {clock(x.at)}
                                </span>
                              </p>
                              <div className="talk-card">
                                <p className="talk-said">
                                  {x.answer}
                                  {isLive && <span className="talk-caret" />}
                                </p>
                                {x.state === "checking" && (
                                  <p className="talk-wait">Checking against the entries…</p>
                                )}
                                {x.state === "unsaved" && (
                                  <p className="talk-wait">
                                    Not saved: the server could not be reached.
                                  </p>
                                )}
                              </div>
                            </div>
                          </li>
                        ) : (
                          isLive &&
                          call.state.remembering && (
                            <li className="talk-turn talk-them">
                              <Avatar name={name} src={avatar} size="sm" />
                              <div>
                                <p className="talk-who">{name}</p>
                                <p className="talk-remembering">
                                  <BookOpen size={14} aria-hidden="true" /> {name} is remembering…{" "}
                                  <span className="muted">
                                    looking up “{call.state.remembering}”
                                  </span>
                                </p>
                              </div>
                            </li>
                          )
                        )}
                      </Fragment>
                    );
                  })}
                  {!calling && call.state.ended && spokenLast(lines) && (
                    <li className="talk-call-divider">
                      <Phone size={12} aria-hidden="true" /> Voice call ended ·{" "}
                      {call.state.ended.seconds < 60
                        ? callClock(call.state.ended.seconds)
                        : `${Math.round(call.state.ended.seconds / 60)} min`}{" "}
                      · {roughCost(call.state.ended.usd)}
                    </li>
                  )}
                  {pending && !pending.redo?.again && (
                    <li className="talk-turn talk-me">
                      <p className={`talk-author${busy ? "" : " is-unanswered"}`}>{pending.text}</p>
                      <span className="talk-stamp">
                        {pending.state === "stopped"
                          ? "Stopped · not answered"
                          : pending.state === "failed"
                            ? "Not answered"
                            : clock(new Date(pending.started).toISOString())}
                      </span>
                    </li>
                  )}
                  {pending && busy && (
                    <Waiting name={name} avatar={avatar} pending={pending} offer={notify} />
                  )}
                  {pending && !busy && (
                    <li className="talk-turn talk-them talk-failed" role="alert">
                      <Avatar name={name} src={avatar} size="sm" />
                      <div className="talk-failed-box">
                        <p>
                          <strong>
                            {pending.state === "stopped"
                              ? `You stopped ${name}'s answer.`
                              : `${name} didn't answer.`}
                          </strong>
                        </p>
                        {pending.state === "failed" && <p>{pending.error}</p>}
                        <p className="talk-failed-actions">
                          <ActionButton
                            type="button"
                            className="talk-pill is-main"
                            onClick={() => void say(pending.text, pending.talk, pending.redo)}
                          >
                            Try again
                          </ActionButton>
                          <button type="button" className="talk-pill" onClick={editAgain}>
                            Edit what you said
                          </button>
                        </p>
                      </div>
                    </li>
                  )}
                  <li ref={end} aria-hidden="true" />
                </ol>
                {calling ? (
                  <div className="talk-composer">
                    <VoiceBar name={name} avatar={avatar} call={call} />
                  </div>
                ) : (
                  <form className="talk-composer" onSubmit={send}>
                    {!pending &&
                      message === "" &&
                      (suggested.length > 0 || lines.length === 0 || thinking) && (
                        <p className="talk-starters">
                          <span className="talk-starters-label">
                            {lines.length === 0 ? "Try asking" : "You could say"}
                          </span>
                          {thinking ? (
                            <span className="talk-ideas-wait" role="status">
                              <span className="sr-only">Finding things to say</span>
                              {[11, 15, 8].map((w) => (
                                <span
                                  key={w}
                                  className="ui-sk talk-idea-sk"
                                  style={{ width: `${w}rem` }}
                                  aria-hidden="true"
                                />
                              ))}
                            </span>
                          ) : suggested.length > 0 ? (
                            suggested.map((i) => (
                              <button key={i} type="button" onClick={() => ask(i)}>
                                {i}
                              </button>
                            ))
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => ask("What do you want most, right now?")}
                              >
                                What do you want most, right now?
                              </button>
                              {unknown.slice(0, 2).map((t) => (
                                <button
                                  key={t.text}
                                  type="button"
                                  onClick={() => ask(`Tell me about this: ${t.text}`)}
                                >
                                  Ask: {t.text}
                                </button>
                              ))}
                            </>
                          )}
                          {suggested.length > 0 && (
                            <button
                              type="button"
                              className={`talk-starters-more${refreshing ? " is-busy" : ""}`}
                              disabled={refreshing}
                              aria-label="Suggest other things to say"
                              title="Suggest other things to say"
                              onClick={() =>
                                setRound((r) => ({
                                  at: ideasAt,
                                  n: r.n + 1,
                                  avoid: [...(r.at === ideasAt ? r.avoid : []), ...suggested].slice(
                                    -12,
                                  ),
                                }))
                              }
                            >
                              <RefreshCw size={14} aria-hidden="true" />
                            </button>
                          )}
                        </p>
                      )}
                    <div className="talk-composer-row">
                      <GrowingText
                        aria-label={`Say something to ${name}`}
                        placeholder={`Say something to ${name}…`}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape" && busy) {
                            e.preventDefault();
                            stop();
                          } else if (
                            e.key === "Enter" &&
                            !e.shiftKey &&
                            !e.nativeEvent.isComposing
                          ) {
                            e.preventDefault();
                            send();
                          }
                        }}
                        box={box}
                      />
                      <CallButton
                        name={name}
                        onCall={() => void call.start()}
                        {...(busy
                          ? { disabled: `Wait for ${name} to answer, then talk out loud` }
                          : {})}
                      />
                      {busy ? (
                        <button
                          type="button"
                          className="talk-send is-stop"
                          disabled={!pending?.run || pending.state === "stopping"}
                          onClick={stop}
                        >
                          <Square size={10} fill="currentColor" aria-hidden="true" /> Stop
                        </button>
                      ) : (
                        <ActionButton
                          type="submit"
                          className={`talk-send${message.trim() ? "" : " is-idle"}`}
                          aria-disabled={!message.trim() || undefined}
                        >
                          Say it
                        </ActionButton>
                      )}
                    </div>
                    {error && (
                      <p className="error" role="alert">
                        {error}
                      </p>
                    )}
                    <p className="muted talk-hint">
                      <label className={`talk-mode${free ? " is-free" : ""}`}>
                        <input
                          type="checkbox"
                          role="switch"
                          checked={free}
                          onChange={(e) => setFree(e.target.checked)}
                        />
                        <span className="talk-switch" aria-hidden="true" />
                        {free ? "Free to improvise" : "Stay in canon"}
                      </label>
                      <span className="talk-keys">
                        <kbd>Enter</kbd> to say it · <kbd>Shift</kbd>+<kbd>Enter</kbd> for a new
                        line
                        {busy && (
                          <>
                            {" "}
                            · <kbd>Esc</kbd> to stop
                          </>
                        )}
                      </span>
                      <span>Saved as you talk</span>
                    </p>
                  </form>
                )}
              </>
            )}
          </div>
          <aside
            className={`talk-panel talk-profile${sheet ? " is-open" : ""}`}
            aria-label="Profile"
          >
            <div className="talk-panel-head">
              <h2>Profile</h2>
              <span>
                {canWrite && (
                  <button
                    type="button"
                    className="talk-pill"
                    onClick={() => {
                      setSheet(false);
                      setEditing([]);
                    }}
                  >
                    Edit
                  </button>
                )}
                <span className="talk-phone">
                  <IconButton
                    label="Close the profile"
                    icon={X}
                    size="sm"
                    onClick={() => setSheet(false)}
                  />
                </span>
              </span>
            </div>
            <p className="talk-moment-card">
              Speaks from
              <strong>{momentText(profile.moment)}</strong>
            </p>
            <VoiceChoice
              path={path}
              name={name}
              profile={profile}
              canWrite={canWrite}
              onChosen={(p) => {
                setProfile(p);
                refresh();
              }}
            />
            {KINDS.map(([kind, label]) => {
              const mine = profile.traits.filter((t) => t.kind === kind);
              if (mine.length === 0 && (kind === "believes" || kind === "unknown")) return null;
              return (
                <section key={kind}>
                  <h3>
                    {label} <span className="talk-count">{mine.length}</span>
                  </h3>
                  {mine.length === 0 && (
                    <p className="muted talk-none">
                      Nothing yet.{canWrite && " Edit to add what the entries give them."}
                    </p>
                  )}
                  <ul>
                    {mine.map((t, i) => (
                      <li key={i}>
                        <span>{t.text}</span>
                        {kind === "unknown" && (
                          <button
                            type="button"
                            className="plain"
                            onClick={() => ask(`Tell me about this: ${t.text}`)}
                          >
                            Ask
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </aside>
          {sheet && (
            <div className="talk-sheet-back" aria-hidden="true" onClick={() => setSheet(false)} />
          )}
        </div>
      )}
      {menu &&
        (() => {
          const turn = turnsOf(lines).find((t) => t.at === menu.at);
          if (!turn) return null;
          const text =
            turn.who === "author" ? turn.line.text : turn.lines.map((l) => l.line.text).join("\n");
          const again = turn.who === "character" ? againAt(turn) : null;
          return (
            <>
              <div className="talk-menu-back" aria-hidden="true" onClick={() => setMenu(null)} />
              <div
                className={`talk-menu${menu.up ? " is-up" : ""}`}
                role="menu"
                style={{ left: Math.max(12, menu.x - 40), top: menu.y }}
              >
                <button type="button" role="menuitem" onClick={() => copy(text)}>
                  <Copy size={17} aria-hidden="true" /> Copy
                </button>
                {turn.who === "author" ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenu(null);
                      setRewriting({ at: turn.at, text });
                    }}
                  >
                    <Pencil size={17} aria-hidden="true" /> Edit
                  </button>
                ) : (
                  <>
                    {again !== null && (
                      <button type="button" role="menuitem" onClick={() => askAgain(again)}>
                        <RotateCw size={17} aria-hidden="true" /> Try again
                      </button>
                    )}
                    <hr />
                    <button
                      type="button"
                      role="menuitem"
                      className="is-danger"
                      onClick={() =>
                        void relines(withoutReply(lines, turn.at), `${name}'s reply was deleted.`)
                      }
                    >
                      <Trash2 size={17} aria-hidden="true" /> Delete reply
                    </button>
                  </>
                )}
              </div>
            </>
          );
        })()}
    </article>
  );
}
