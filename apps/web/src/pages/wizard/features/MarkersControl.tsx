/**
 * "Markers: Skyrim ▾": what the places of this world are drawn with, on every map of it. The
 * choices are the wizard's own shapes and the marker sets of the library. Moving through the list
 * with the arrow keys shows each choice on the map at once; Enter (or a click) keeps it, and
 * Escape puts back what was there. On a phone the list is a sheet at the foot of the screen.
 *
 * The choice is saved with the world by the session (`setMarkers`). It is how the maps look, not
 * an input of the world, so nothing is run and no stage goes out of date.
 */
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import {
  type KeyboardEvent as ReactKey,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { imageUrl } from "../../../api.ts";
import { Icon } from "../../../components/ui/Icon.tsx";
import { useShortcut } from "../../../keys.ts";
import { Link } from "../../../nav.tsx";
import { useProjectWork } from "../../../projectWork.ts";
import {
  type LibrarySet,
  type MarkerChoice,
  PLACE_WORDS,
  SHAPES,
  markerChoices,
  markersInUse,
} from "../../../wizard/markers/sets.ts";
import type { WizardSession } from "../session.ts";
import { type MarkerDraw, type PlacesSeen, iconSize } from "./markerIcons.ts";

export interface MarkersUi {
  /** What the maps draw with now (the choice being tried, while the list is open); null draws shapes. */
  draw: MarkerDraw | null;
  /** The words on the button: "Shapes", "Skyrim", or "Skyrim (missing)". */
  label: string;
  /** The world's saved choice, and the one being tried. */
  saved: string;
  shown: string;
  choices: readonly MarkerChoice[];
  /** The library has no marker set at all. */
  empty: boolean;
  open: boolean;
  /** Opens the list; the focus goes back to `from` when it closes. */
  openFrom: (from: HTMLElement | null) => void;
  /** Shows a choice on the map without keeping it. */
  tryOut: (id: string) => void;
  /** Keeps a choice (the one being tried when none is named) and closes. */
  keep: (id?: string) => void;
  /** Puts back the saved choice and closes. */
  restore: () => void;
}

/** The marker sets of the library, read once for the page. Null while they are on their way. */
function useLibrarySets(): LibrarySet[] | null {
  const work = useProjectWork();
  const [sets, setSets] = useState<LibrarySet[] | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.resolve(work.api.markerSets())
      .then((r) => live && setSets(r.sets))
      // Without the list (offline, say) the maps draw shapes, as with an empty library.
      .catch(() => live && setSets([]));
    return () => {
      live = false;
    };
  }, [work]);
  return sets;
}

export function useMarkers(session: WizardSession, saved: string, phone: boolean): MarkersUi {
  const library = useLibrarySets();
  const [open, setOpen] = useState(false);
  const [trying, setTrying] = useState<string | null>(null);
  const back = useRef<HTMLElement | null>(null);
  const shown = trying ?? saved;
  const size = iconSize(phone);
  return useMemo(() => {
    const sets = library ?? [];
    const inUse = markersInUse(shown, sets);
    const close = () => {
      setOpen(false);
      setTrying(null);
      // After the list is gone, so the focus does not land on something being taken away.
      const to = back.current;
      requestAnimationFrame(() => to?.isConnected && to.focus());
    };
    return {
      draw: inUse.ready ? { icons: inUse.ready.icons, size } : null,
      // Until the library has answered, a saved set is not called missing.
      label: library === null && shown !== SHAPES ? shown : inUse.label,
      saved,
      shown,
      choices: markerChoices(sets),
      empty: library !== null && sets.length === 0,
      open,
      openFrom: (from) => {
        back.current = from;
        setTrying(null);
        setOpen(true);
      },
      tryOut: (id) => setTrying(id === saved ? null : id),
      keep: (id) => {
        session.setMarkers(id ?? shown);
        close();
      },
      restore: close,
    };
  }, [library, shown, saved, open, size, session]);
}

const NOT_READY = "Not ready yet";

/** The list of choices with its two lines of words: shared by the desktop menu and the phone's sheet. */
function MarkersList({ m, sheet }: { m: MarkersUi; sheet: boolean }) {
  const list = useRef<HTMLDivElement>(null);
  // The focus starts on the choice in use, so the arrow keys move from there.
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  }, []);
  const onKey = (e: ReactKey<HTMLDivElement>) => {
    const items = [...(list.current?.querySelectorAll<HTMLElement>("[data-choice]") ?? [])].filter(
      (el) => el.getAttribute("aria-disabled") !== "true",
    );
    const at = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === "ArrowDown") next = (at + 1) % items.length;
    else if (e.key === "ArrowUp") next = (at - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      // The choice the keys moved to is already on the map: keep it.
      return m.keep();
    } else if (e.key === "Tab") return m.restore();
    else return;
    e.preventDefault();
    const el = items[next];
    if (!el) return;
    el.focus();
    m.tryOut(el.dataset["choice"]!);
  };
  // A saved set that is gone is still listed, so the author sees what the world asks for.
  const gone =
    m.saved !== SHAPES && !m.choices.some((c) => c.id === m.saved)
      ? [{ id: m.saved, label: `${m.saved} (missing)`, disabled: true, samples: [] }]
      : [];
  return (
    <>
      <div
        ref={list}
        className="ww-markers-list"
        role="listbox"
        aria-label="Markers"
        onKeyDown={onKey}
      >
        {[...m.choices, ...gone].map((c) => {
          const on = c.id === m.shown;
          return (
            <div
              key={c.id}
              role="option"
              data-choice={c.id}
              tabIndex={on ? 0 : -1}
              aria-selected={on}
              aria-disabled={c.disabled || undefined}
              className={`ww-markers-choice${on ? " is-on" : ""}`}
              onClick={() => {
                if (c.disabled) return;
                // On a phone a tap shows the choice on the map above the sheet; Done keeps it.
                if (sheet) m.tryOut(c.id);
                else m.keep(c.id);
              }}
            >
              <span className="ww-markers-tick" aria-hidden="true">
                {on && <Icon icon={Check} size="sm" />}
              </span>
              <span className="ww-markers-name">
                {c.label}
                {c.disabled && c.id !== m.saved && <small>{NOT_READY}</small>}
              </span>
              {/* The pictures only decorate: the set's name says what it is. */}
              <span className="ww-markers-samples" aria-hidden="true">
                {c.samples.map((s) => (
                  <img key={s.path} src={imageUrl(s.path)} alt="" loading="lazy" />
                ))}
              </span>
            </div>
          );
        })}
      </div>
      {m.empty && (
        <p className="ww-markers-note">
          No marker sets in your library yet. <Link to="/">Open Library</Link>
        </p>
      )}
      <p className="ww-markers-note">Used on every map of this world and in Make maps…</p>
    </>
  );
}

const WHY_OFF = "Turn Places on to choose their markers.";

/**
 * The button in a map's toolbar, with its list. `off` greys it (the places are not shown). On a
 * phone the list is the sheet (`MarkersSheet`), so only the button is drawn here.
 */
export function MarkersControl({ m, off, phone }: { m: MarkersUi; off: boolean; phone: boolean }) {
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // K opens the list from anywhere on the map's screen.
  useShortcut("world.markers", () => {
    if (off || m.open) return false;
    m.openFrom(button.current);
  });
  useAway(box, m.open && !phone, m.restore);
  return (
    <div
      className="ww-menu ww-markers"
      ref={box}
      onKeyDown={(e) => {
        if (e.key === "Escape" && m.open && !phone) {
          e.stopPropagation();
          m.restore();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className="ww-menu-button"
        data-testid="markers-button"
        aria-haspopup="listbox"
        aria-expanded={m.open}
        aria-disabled={off || undefined}
        title={off ? WHY_OFF : undefined}
        onClick={() => {
          if (off) return;
          if (m.open) m.restore();
          else m.openFrom(button.current);
        }}
      >
        Markers: {m.label} <Icon icon={ChevronDown} size="sm" />
      </button>
      {m.open && !phone && (
        <div className="ww-menu-list is-down ww-markers-pop" data-testid="markers-menu">
          <MarkersList m={m} sheet={false} />
        </div>
      )}
    </div>
  );
}

/** The row in the phone's Overlays menu: it closes that menu and opens the sheet. */
export function MarkersRow({ m, off, close }: { m: MarkersUi; off: boolean; close: () => void }) {
  return (
    <button
      type="button"
      className="ww-markers-row"
      data-testid="markers-button"
      aria-haspopup="dialog"
      aria-disabled={off || undefined}
      title={off ? WHY_OFF : undefined}
      onClick={(e) => {
        if (off) return;
        // The focus goes back to the Overlays button: this row is gone once its menu closes.
        const menu = e.currentTarget.closest(".ww-menu")?.querySelector<HTMLElement>("button");
        close();
        m.openFrom(menu ?? null);
      }}
    >
      Markers: {m.label} <Icon icon={ChevronRight} size="sm" />
    </button>
  );
}

/** The phone's list: a sheet at the foot of the screen, over a dimmed page. */
export function MarkersSheet({ m }: { m: MarkersUi }) {
  if (!m.open) return null;
  return (
    <div
      className="ww-sheet-back"
      // A tap beside the sheet keeps the choice, as Done does: the tap on a row was the choosing.
      onClick={(e) => e.target === e.currentTarget && m.keep()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          m.restore();
        }
      }}
    >
      <div
        className="ww-sheet ww-markers-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Markers"
        data-testid="markers-menu"
      >
        <div className="ww-sheet-head">
          <h2>Markers</h2>
          <button type="button" className="ww-sheet-done" onClick={() => m.keep()}>
            Done
          </button>
        </div>
        <MarkersList m={m} sheet />
      </div>
    </div>
  );
}

/** Calls `away` on a press outside `box` while `on`. */
function useAway(box: RefObject<HTMLElement | null>, on: boolean, away: () => void): void {
  const ref = useRef(away);
  ref.current = away;
  useEffect(() => {
    if (!on) return;
    const down = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) ref.current();
    };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, [box, on]);
}

/**
 * The "Places" part of a map's key: the kinds drawn as icons in the view, the author's own places
 * when there are any, and one line about the dots.
 */
export function PlacesKey({ draw, seen }: { draw: MarkerDraw; seen: PlacesSeen }) {
  if (seen.kinds.length === 0 && !seen.dots) return null;
  // Any icon will do inside the two rings: they show the ring, not a kind.
  const sample = draw.icons[seen.kinds[0] ?? "town"];
  const ringed = (how: "given" | "inferred", words: string) => (
    <li>
      <span className={`ww-key-ring is-${how}`} aria-hidden="true">
        {sample && <img src={imageUrl(sample.path)} alt="" />}
      </span>
      {words}
    </li>
  );
  return (
    <div className="ww-places-key" data-testid="places-key">
      <b>Places</b>
      <ul>
        {seen.kinds.map((k) => (
          <li key={k}>
            <img src={imageUrl(draw.icons[k]!.path)} alt="" aria-hidden="true" />
            {PLACE_WORDS[k]}
          </li>
        ))}
        {seen.given && ringed("given", "Given")}
        {seen.inferred && ringed("inferred", "Inferred")}
      </ul>
      {/* Kept in sight at the foot of the key when the key scrolls. */}
      {seen.dots && (
        <p className="ww-places-dots">Dots are places that don&rsquo;t fit yet. Zoom in.</p>
      )}
    </div>
  );
}
