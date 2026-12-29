import {
  createContext,
  lazy,
  Suspense,
  type CSSProperties,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { LEAVE, useLeave } from "../motion.ts";
import { useLocation, useNavigate } from "../nav.tsx";
import { Group, Panel, Separator } from "react-resizable-panels";
import { X } from "lucide-react";
import type { StatusSnapshot } from "@frontier/schema";
import { api, editUrl } from "../api.ts";
import { updates } from "../offline/updates.ts";
import { connection, useConnection } from "../sync/connection.ts";
import { queue } from "../sync/queue.ts";
import { useAsync } from "../useAsync.ts";
import { useLogoutAction } from "./useLogoutAction.ts";
import { useToast } from "./ui/Toast.tsx";
import { overlayOpen } from "./overlay.ts";
import { Switcher } from "./Switcher.tsx";
import { KeySheet } from "./KeySheet.tsx";
import { NewEntry } from "./NewEntry.tsx";
import { IconButton } from "./ui/IconButton.tsx";
import { isFree, useKeyListener, useShortcut } from "../keys.ts";
import { useRandom } from "../keepGoing/useRandom.ts";
import { currentEntryPath } from "./shell/entryPath.ts";
import { LeftBar } from "./shell/LeftBar.tsx";
import { LibraryPane } from "./shell/LibraryPane.tsx";
import { PlayerBar, PlayerProvider } from "./media/Player.tsx";
import { useLibraryFloating } from "./shell/libraryState.ts";
import { Rail } from "./shell/Rail.tsx";
import { PhoneBar } from "./shell/PhoneBar.tsx";
import { NoteEditing, type NoteRequest } from "./notes/noteEditing.ts";
import { useDrawerSwipe } from "./shell/useDrawerSwipe.ts";
import { BottomSheet, RightBar } from "./shell/RightBar.tsx";
import {
  kindOf,
  LEFT_WIDTH,
  readLeftWidth,
  readPrefs,
  type ScreenKind,
  ShellStore,
  ShellStoreProvider,
  writeLeftWidth,
  writePrefs,
  TabTitle,
} from "./shell/panels.tsx";
import { useFocusTrap } from "./shell/useFocusTrap.ts";
import { ConfirmBanner } from "../email/ConfirmBanner.tsx";
import { UpdateBar } from "./UpdateBar.tsx";
import { DeviceNotices } from "./InstallCard.tsx";
import "./Shell.css";

/** The full editor of a private note; it carries CodeMirror, so it loads when first opened. */
const NoteEditor = lazy(() =>
  import("./notes/NoteEditor.tsx").then((m) => ({ default: m.NoteEditor })),
);

const Refresh = createContext<() => void>(() => undefined);
const Status = createContext<StatusSnapshot | null>(null);
const Logout = createContext<() => void>(() => undefined);

/** Logs out as the app menu does, warning first about changes not sent yet. */
export const useLogout = () => useContext(Logout);

/**
 * The words for keeping changes. In a library of Frontier's own a change is saved as a version;
 * where the library is shared through GitHub it is published there.
 */
export function useWords() {
  const own = useContext(Status)?.library === "own";
  return {
    own,
    waiting: own ? "Unsaved" : "Unpublished",
    title: own ? "Your unsaved changes" : "Your unpublished changes",
    act: own ? "Save a version" : "Publish",
    acting: own ? "Saving…" : "Publishing…",
    review: own ? "Review and save" : "Review and publish",
  };
}

/** The latest status the server sent, or null before the first. */
export const useStatus = () => useContext(Status);

/** Call after a draft or publish changed something, so the tree and the counts are read again. */
export const useRefresh = () => useContext(Refresh);

export { currentEntryPath };

/** Scrolls the page area back to its top, as a new page would open. */
export function scrollPageToTop(): void {
  document.querySelector(".content")?.scrollTo({ top: 0 });
}

/** Below this width the side bars become a drawer and a bottom sheet. */
const PHONE = "(max-width: 47.99rem)";

/** Whether the shell is a phone's: a drawer and a bottom sheet in place of the side bars. */
/** The event a page sends to fold the side bar for a while (true), or give it back (null). */
export const FOLD_EVENT = "frontier:fold-sidebar";
/** The event a page sends to open the keyboard shortcuts. */
export const KEYS_EVENT = "frontier:keys";
/** Folds the side bar for a while, or gives it back as the person keeps it. */
export const foldSidebar = (fold: boolean | null) =>
  window.dispatchEvent(new CustomEvent(FOLD_EVENT, { detail: fold }));
/** The event a page sends to hide the side bars and the library for a while (stage 50). */
export const FOCUS_EVENT = "frontier:focus";
/** Hides the side bar, its rail and the library pane while a map is in focus, or gives them back. */
export const focusPage = (on: boolean) =>
  window.dispatchEvent(new CustomEvent(FOCUS_EVENT, { detail: on }));
/** Opens the keyboard shortcuts. */
export const openKeySheet = () => window.dispatchEvent(new Event(KEYS_EVENT));

export function usePhone(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(PHONE);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => window.matchMedia(PHONE).matches,
  );
}

const PAGE_NAMES: [RegExp, string][] = [
  [/^\/$/, "Home"],
  [/^\/maps/, "Maps"],
  [/^\/map\//, "Map"],
  [/^\/chronicles/, "Chronicles"],
  [/^\/chronicle\//, "Chronicle"],
  [/^\/(media|gallery)/, "Media"],
  [/^\/ask\/check\/./, "Check"],
  [/^\/ask\/check/, "Ask the lore"],
  [/^\/ask\/question/, "Question me"],
  [/^\/ask\/./, "Conversation"],
  [/^\/ask/, "Ask the lore"],
  [/^\/talk\//, "Talk"],
  [/^\/inbox/, "Inbox"],
  [/^\/import/, "Import"],
  [/^\/export/, "Export"],
  [/^\/versions\/./, "Two texts to compare"],
  [/^\/versions/, "History of the library"],
  [/^\/history\//, "History"],
  [/^\/studio/, "Studio"],
  [/^\/settings/, "Settings"],
  [/^\/status/, "Status"],
  [/^\/type\//, "Table"],
  [/^\/conflict\//, "Conflict"],
];

/** The page's usual name, for the phone's top line. */
function pageName(pathname: string, entry: string, waitingTitle: string): string {
  if (entry) return (entry.split("/").pop() ?? entry).replace(/\.md$/i, "");
  if (pathname.startsWith("/unpublished")) return waitingTitle;
  return PAGE_NAMES.find(([re]) => re.test(pathname))?.[1] ?? "Frontier";
}

/** The key in a history entry's state that marks the entry standing for the library panel. */
const LIBRARY_MARK = "frontierLibrary";

/** The phone's drawer: the left side bar over a dimmed page, holding the focus while open. */
function Drawer({
  onClose,
  onEscape,
  pulled,
  children,
}: {
  onClose: () => void;
  /** What Escape does: close the library panel back to the menu, or the drawer itself. */
  onEscape: () => void;
  /** A finger is pulling the drawer out: it follows the finger instead of sliding in. */
  pulled: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  useLeave(box, LEAVE.left);
  useLeave(shade, LEAVE.fade);
  // Opened by a finger, it never plays its slide-in, even after the finger lets go.
  const [byFinger] = useState(pulled);
  useFocusTrap(box, true, onEscape);
  const kind = `${byFinger ? " by-finger" : ""}${pulled ? " is-pulled" : ""}`;
  return (
    <>
      <div ref={shade} className={`scrim${kind}`} aria-hidden="true" onClick={onClose} />
      <div
        ref={box}
        className={`drawer${kind}`}
        role="dialog"
        aria-modal="true"
        aria-label="Side bar"
      >
        {children}
      </div>
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const phone = usePhone();
  const kind: ScreenKind = kindOf(pathname);
  const store = useMemo(() => new ShellStore(), []);
  useSyncExternalStore(store.subscribe, store.snapshot);
  const [drawer, setDrawer] = useState(false);
  /** The phone's library panel, over the drawer's menu. */
  const [library, setLibrary] = useState(false);
  /**
   * Whether the history entry we stand on is the library panel's, so the browser's Back closes the
   * panel and not the page. The entry is pushed when the panel opens (the same address, marked in
   * its state) and popped when it closes.
   */
  const libraryEntry = useRef(false);
  /** Our own history.back() has been asked for and its popstate has not arrived yet. */
  const backing = useRef(false);
  /** The panel was opened while that was so: it takes a new entry when the popstate lands. */
  const reopen = useRef(false);
  /** When the browser's own Back or swipe last closed the panel, so we do not close it twice. */
  const lastPop = useRef(0);
  const [rail, setRail] = useState(() => readPrefs(kind).rail);
  /** A page in focus (stage 50): no side bar, rail or library pane, until it says otherwise. */
  const [focused, setFocused] = useState(false);
  const [version, setVersion] = useState(0);
  const [switching, setSwitching] = useState(false);
  const [sheet, setSheet] = useState(false);
  /** The folder the new-entry dialog starts in, while it is open. */
  const [making, setMaking] = useState<string | null>(null);
  /** The private note open in the full editor (stage 86); `n` makes each opening a new one. */
  const [noteOpen, setNoteOpen] = useState<(NoteRequest & { n: number }) | null>(null);
  const noteLeaving = useRef<(() => Promise<boolean>) | null>(null);
  const openNote = useCallback((request: NoteRequest) => {
    const go = () => setNoteOpen((o) => ({ ...request, n: (o?.n ?? 0) + 1 }));
    // Another note is being written: it goes first, once its changes are kept or let go of.
    if (noteLeaving.current) void noteLeaving.current().then((ok) => ok && go());
    else go();
  }, []);
  const menuButton = useRef<HTMLButtonElement>(null);
  const rightSize = useRef<number | null>(null);
  const leftSize = useRef<number | null>(null);
  const toast = useToast();
  const refresh = useCallback(() => {
    setVersion((v) => v + 1);
    // The status stream tells of most changes; this reads the counts at once all the same.
    void connection.refreshStatus();
  }, []);
  const tree = useAsync(() => api.tree(), `tree-${version}`);
  // The status comes from the server's stream, through the connection service.
  const { snapshot: status } = useConnection();
  const current = currentEntryPath(pathname);

  const phoneNow = useRef(phone);
  phoneNow.current = phone;
  const pushLibraryEntry = useCallback(() => {
    // The same page and the router's own state, plus a mark. The router reads only its own keys,
    // so it sees nothing move; the mark lets Back, Forward and a reload find the panel again.
    window.history.pushState({ ...window.history.state, [LIBRARY_MARK]: true }, "");
    libraryEntry.current = true;
  }, []);
  const openLibrary = useCallback(() => {
    lastPop.current = 0;
    if (backing.current) reopen.current = true;
    else if (!libraryEntry.current) pushLibraryEntry();
    setLibrary(true);
  }, [pushLibraryEntry]);
  /** Back to the menu: ‹ Menu, Escape and a swipe all end here, and take the entry away. */
  const closeLibrary = useCallback(() => {
    setLibrary(false);
    reopen.current = false;
    if (!libraryEntry.current) return;
    libraryEntry.current = false;
    // The browser's own swipe back has just taken the entry away: do not go back a second time.
    if (Date.now() - lastPop.current < 300) return;
    backing.current = true;
    window.history.back();
  }, []);
  /** Closes the drawer and the library with it, so it opens on the menu next time. */
  const closeDrawer = useCallback(() => {
    setDrawer(false);
    closeLibrary();
  }, [closeLibrary]);
  // The browser's Back and Forward: Back from the panel's entry closes the panel; arriving on one
  // (Forward, or Back from a page opened over it) opens it again.
  useEffect(() => {
    const popped = () => {
      if (backing.current) {
        backing.current = false;
        if (reopen.current) {
          reopen.current = false;
          pushLibraryEntry();
        }
        return;
      }
      const marked = window.history.state?.[LIBRARY_MARK] === true;
      if (libraryEntry.current && !marked) {
        libraryEntry.current = false;
        lastPop.current = Date.now();
        setLibrary(false);
      } else if (!libraryEntry.current && marked && phoneNow.current) {
        libraryEntry.current = true;
        setDrawer(true);
        setLibrary(true);
      }
    };
    window.addEventListener("popstate", popped);
    return () => window.removeEventListener("popstate", popped);
  }, [pushLibraryEntry]);

  // Each kind of screen keeps its own side bars: the rail on a map, the panel last open, its width.
  useLayoutEffect(() => store.enter(kind, phone), [store, kind, phone]);
  useEffect(() => setRail(readPrefs(kind).rail), [kind]);
  // A page can ask for the side bar folded for a while, as a map does while it is edited, and
  // then for it back as the person keeps it; and can open the keys sheet (stage 49).
  useEffect(() => {
    const fold = (e: Event) => {
      const want = (e as CustomEvent<boolean | null>).detail;
      setRail(want === null ? readPrefs(kind).rail : want);
    };
    const keys = () => setSheet(true);
    const focus = (e: Event) => setFocused((e as CustomEvent<boolean>).detail);
    window.addEventListener(FOCUS_EVENT, focus);
    window.addEventListener(FOLD_EVENT, fold);
    window.addEventListener(KEYS_EVENT, keys);
    return () => {
      window.removeEventListener(FOCUS_EVENT, focus);
      window.removeEventListener(FOLD_EVENT, fold);
      window.removeEventListener(KEYS_EVENT, keys);
    };
  }, [kind]);

  // What the save queue has to say about a file whose page is not open here, such as two texts
  // to compare, is said in a toast.
  useEffect(
    () =>
      queue.onNotice((notice) => {
        if (notice.watched && !notice.always) return;
        toast({
          message: notice.message,
          ...(notice.href
            ? { action: { label: notice.label ?? "Open", run: () => navigate(notice.href!) } }
            : {}),
        });
      }),
    [toast, navigate],
  );

  const fold = useCallback(
    (next: boolean) => {
      setRail(next);
      writePrefs(kind, { rail: next });
    },
    [kind],
  );

  // The library pane on a desktop. Docked, its open or closed is the device's, kept per kind of
  // screen (maps start without it). It floats over the page when the main panel has no room for it
  // beside a page of a fair width; a floating pane is closed on every visit, as entries are picked
  // and on Escape, so those closings are not kept: the choice made while docked stays.
  const [mainEl, setMainEl] = useState<HTMLDivElement | null>(null);
  const { floating, measured } = useLibraryFloating(mainEl);
  const floatingNow = useRef(floating);
  floatingNow.current = floating;
  const kindNow = useRef(kind);
  kindNow.current = kind;
  const [libraryOpen, setLibraryOpen] = useState(() => !floating && readPrefs(kind).library);
  const libraryOpenNow = useRef(libraryOpen);
  libraryOpenNow.current = libraryOpen;
  const pane = useRef<HTMLElement>(null);
  // The author's opening (a click or a key) asks once for the focus to go into the pane:
  // `focusAsk` rises with each ask and `focusTaken` catches up when the pane has given it. Nothing else asks,
  // so a tree that reloads or an empty library that fills never takes the focus from the page.
  const [focusAsk, setFocusAsk] = useState(0);
  const [focusTaken, setFocusTaken] = useState(0);
  const focusAskNow = useRef(0);
  focusAskNow.current = focusAsk;
  const spendFocusAsk = useCallback(() => setFocusTaken(focusAskNow.current), []);
  const showLibrary = useCallback((focus: boolean) => {
    if (focus) setFocusAsk((n) => n + 1);
    setLibraryOpen(true);
    if (!floatingNow.current) writePrefs(kindNow.current, { library: true });
  }, []);
  /** Closes the pane; the focus goes back to the Library place, unless it was elsewhere. */
  const hideLibrary = useCallback(
    (refocus: "always" | "inside") => {
      const inside = pane.current?.contains(document.activeElement) ?? false;
      spendFocusAsk();
      setLibraryOpen(false);
      if (!floatingNow.current) writePrefs(kindNow.current, { library: false });
      if (refocus === "always" || inside) {
        requestAnimationFrame(() => {
          // Only where the focus has nowhere better to be: the pane it was in is gone, or it is in
          // the side bar. Something the reader moved on to a moment ago keeps it.
          const at = document.activeElement;
          const adrift =
            !at ||
            at === document.body ||
            !document.contains(at) ||
            at.closest(".library-pane, .side") !== null;
          if (adrift) document.querySelector<HTMLElement>("[data-library-toggle]")?.focus();
        });
      }
    },
    [spendFocusAsk],
  );
  const toggleLibrary = useCallback(
    () => (libraryOpenNow.current ? hideLibrary("always") : showLibrary(true)),
    [hideLibrary, showLibrary],
  );
  // A new kind of screen, the first measure of the room, or a change between docked and floating
  // takes the state kept for the new case: a pane left open comes back docked as the device had
  // it, and is not thrown over the page (dimming it) as a side bar is dragged or the right bar
  // opens. The focus ask of the old case is dropped with it.
  const seen = useRef({ floating, kind, measured });
  useEffect(() => {
    const before = seen.current;
    if (before.kind === kind && before.measured === measured && before.floating === floating) {
      return;
    }
    seen.current = { floating, kind, measured };
    setLibraryOpen(!floating && readPrefs(kind).library);
    spendFocusAsk();
  }, [floating, kind, measured, spendFocusAsk]);
  // A floating pane closes when a page is picked, and on Escape from within it or the side bar.
  useEffect(() => {
    if (phone || !floatingNow.current || !libraryOpenNow.current) return;
    hideLibrary("inside");
  }, [pathname]);
  useEffect(() => {
    if (phone || !floating || !libraryOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !isFree(e) || overlayOpen()) return;
      const target = e.target as Element | null;
      // A rename keeps its own Escape; a page's own fields and menus are not ours to close.
      if (target?.closest?.("[data-own-escape], [role=menu]")) return;
      if (target === document.body || target?.closest?.(".library-pane, .side")) {
        e.preventDefault();
        hideLibrary("always");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [phone, floating, libraryOpen, hideLibrary]);

  // One listener for every shortcut of the app. Ctrl+K (Cmd+K) opens the switcher from anywhere,
  // even from a field; "?" opens the list of shortcuts; Ctrl+\ folds the side bar.
  useKeyListener();
  useShortcut("app.switcher", () => setSwitching(true));
  useShortcut("app.keys", () => setSheet(true));
  useShortcut("app.sidebar", () => {
    if (!phone) return fold(!rail);
    if (drawer) closeDrawer();
    else setDrawer(true);
  });
  // Keep going (stage 25): "g h" and "g r".
  const roll = useRandom();
  useShortcut("app.home", () => {
    if (overlayOpen()) return false;
    void navigate("/");
  });
  useShortcut("app.projects", () => {
    if (overlayOpen()) return false;
    void navigate("/projects");
  });
  useShortcut("app.trees", () => {
    if (overlayOpen()) return false;
    void navigate("/trees");
  });
  useShortcut(
    "app.library",
    () => {
      if (overlayOpen()) return false;
      toggleLibrary();
    },
    !phone,
  );
  useShortcut("app.random", () => {
    if (overlayOpen()) return false;
    void roll();
  });

  // A new page opens at its top, and on a phone the drawer closes. An entry marked as the
  // library's (a reload, or Back from a page opened over it) opens the panel instead; any other
  // entry is not the panel's, whatever it replaced or was pushed over.
  useEffect(() => {
    if (window.history.state?.[LIBRARY_MARK] === true && phoneNow.current) {
      libraryEntry.current = true;
      setDrawer(true);
      setLibrary(true);
    } else {
      libraryEntry.current = false;
      setDrawer(false);
      setLibrary(false);
    }
    scrollPageToTop();
    // What was not saved of a note stays on the device, and is there when it is opened again.
    setNoteOpen(null);
  }, [pathname]);
  useEffect(() => {
    if (!phone && drawer) closeDrawer();
  }, [phone, drawer, closeDrawer]);
  // On a phone the drawer follows a finger: swipe right to pull it out, left to put it away.
  const pulling = useDrawerSwipe({
    enabled: phone,
    open: drawer,
    onOpen: () => setDrawer(true),
    onClose: closeDrawer,
  });
  // A page asked to see a folder in the tree: the library pane opens, or on a phone the drawer
  // does; the tree then opens the folder (Tree).
  const reveal = store.reveal?.n;
  useEffect(() => {
    if (reveal === undefined) return;
    if (phone) {
      setDrawer(true);
      openLibrary();
    } else showLibrary(false);
    // Only a new ask opens the bar.
  }, [reveal]);

  const logout = useLogoutAction();

  // Another tab logged out: this one goes to the login page as well.
  useEffect(() => queue.onCleared(() => window.location.reload()), []);

  // Moving within the app is a moment to look for a new version (at most once a minute).
  useEffect(() => updates.update(), [pathname]);

  // New entries are made in the folder of the entry in view, unless the author picks another.
  const folderInView = current.includes("/") ? current.slice(0, current.lastIndexOf("/")) : "";
  const own = status?.library === "own";
  // What opens a dialog closes the drawer first, so the focus goes to the dialog.
  const actions = {
    onSearch: () => setSwitching(true),
    onNewEntry: () => {
      closeDrawer();
      setMaking(folderInView);
    },
    onNewEntryIn: (folder: string) => {
      closeDrawer();
      setMaking(folder);
    },
    onRandom: () => {
      closeDrawer();
      void roll();
    },
    onKeys: () => {
      closeDrawer();
      setSheet(true);
    },
    onLogout: logout,
  };
  const hidden = !phone && focused;
  // In focus mode the panels float over the page instead of taking room from it.
  const rightOpen = !phone && !hidden && store.open !== null;
  const rightFloats = !phone && hidden && store.open !== null;
  const leftOpen = !phone && !rail && !hidden;
  const libraryShown = !phone && libraryOpen && !hidden;
  const width = readPrefs(kind).width;

  const usualName = pageName(
    pathname,
    current,
    own ? "Your unsaved changes" : "Your unpublished changes",
  );

  const noteEditor = noteOpen && (
    <Suspense fallback={null}>
      <NoteEditor
        key={noteOpen.n}
        request={noteOpen}
        phone={phone}
        leaving={noteLeaving}
        onClose={() => setNoteOpen(null)}
      />
    </Suspense>
  );

  return (
    <PlayerProvider>
      <ShellStoreProvider value={store}>
        <NoteEditing.Provider value={openNote}>
          <Refresh.Provider value={refresh}>
            <Status.Provider value={status}>
              <Logout.Provider value={actions.onLogout}>
                <TabTitle usual={usualName} />
                <div className={`shell ${phone ? "is-phone" : "is-desktop"}`}>
                  {phone ? (
                    <div className="phone-top" inert={drawer}>
                      <PhoneBar
                        title={usualName}
                        open={drawer}
                        onMenu={() => setDrawer(true)}
                        onSearch={actions.onSearch}
                        menuRef={menuButton}
                      />
                    </div>
                  ) : null}
                  {!phone && rail && !hidden ? (
                    <aside className="side is-rail" aria-label="Side bar">
                      <Rail
                        onExpand={() => fold(false)}
                        libraryOpen={libraryShown}
                        onLibraryToggle={toggleLibrary}
                        {...actions}
                      />
                    </aside>
                  ) : null}
                  <Group
                    className="shell-group"
                    orientation="horizontal"
                    id="shell"
                    inert={drawer}
                    onLayoutChanged={(_, meta) => {
                      if (!meta.isUserInteraction) return;
                      if (rightSize.current)
                        writePrefs(kind, { width: Math.round(rightSize.current) });
                      if (leftSize.current) writeLeftWidth(leftSize.current);
                    }}
                  >
                    {leftOpen && (
                      <>
                        {/* The left side bar's width is the device's, the same on every screen. */}
                        <Panel
                          id="left"
                          className="shell-left"
                          defaultSize={`${readLeftWidth()}px`}
                          minSize={LEFT_WIDTH.min}
                          maxSize={LEFT_WIDTH.max}
                          groupResizeBehavior="preserve-pixel-size"
                          onResize={(size) => {
                            leftSize.current = size.inPixels;
                          }}
                        >
                          <aside className="side" aria-label="Side bar">
                            <LeftBar
                              tree={tree}
                              current={current}
                              onRetryTree={refresh}
                              onCollapse={() => fold(true)}
                              libraryOpen={libraryShown}
                              onLibraryToggle={toggleLibrary}
                              {...actions}
                            />
                          </aside>
                        </Panel>
                        <Separator
                          className="splitter left-splitter"
                          id="left-splitter"
                          aria-label="Side bar width"
                        />
                      </>
                    )}
                    <Panel
                      id="main"
                      minSize="30%"
                      className={`shell-main${rightFloats ? " has-floating-right" : ""}`}
                      elementRef={setMainEl}
                    >
                      {libraryShown && (
                        <>
                          {floating && (
                            <div
                              className="library-scrim"
                              aria-hidden="true"
                              onClick={() => hideLibrary("always")}
                            />
                          )}
                          <LibraryPane
                            tree={tree}
                            current={current}
                            floating={floating}
                            focus={focusAsk !== focusTaken}
                            onFocusTaken={spendFocusAsk}
                            paneRef={pane}
                            onClose={() => hideLibrary("always")}
                            onRetry={refresh}
                            onNewEntryIn={actions.onNewEntryIn}
                          />
                        </>
                      )}
                      <div
                        className="shell-page"
                        {...(rightFloats
                          ? { style: { "--floating-right": `${width}px` } as CSSProperties }
                          : {})}
                      >
                        <UpdateBar />
                        <ConfirmBanner />
                        <DeviceNotices />
                        <main className="content" inert={!phone && noteOpen !== null}>
                          {children}
                        </main>
                        {!phone && noteEditor}
                        <PlayerBar />
                      </div>
                      {rightFloats && (
                        <div
                          className="shell-right is-floating"
                          style={{ width: `min(${width}px, 60%)` }}
                        >
                          <RightBar />
                        </div>
                      )}
                    </Panel>
                    {rightOpen && (
                      <>
                        <Separator
                          className="splitter right-splitter"
                          id="right-splitter"
                          aria-label="Panels width"
                        />
                        <Panel
                          key={kind}
                          id="right"
                          className="shell-right"
                          defaultSize={`${width}px`}
                          minSize={240}
                          maxSize="60%"
                          groupResizeBehavior="preserve-pixel-size"
                          onResize={(size) => {
                            rightSize.current = size.inPixels;
                          }}
                        >
                          <RightBar />
                        </Panel>
                      </>
                    )}
                  </Group>
                  {phone && drawer && (
                    <Drawer
                      onClose={closeDrawer}
                      onEscape={library ? closeLibrary : closeDrawer}
                      pulled={pulling}
                    >
                      <LeftBar
                        tree={tree}
                        current={current}
                        onRetryTree={refresh}
                        drawer
                        library={library}
                        onLibrary={(open) => (open ? openLibrary() : closeLibrary())}
                        onClose={closeDrawer}
                        top={
                          <IconButton
                            label="Close the side bar"
                            icon={X}
                            className="drawer-close"
                            onClick={closeDrawer}
                          />
                        }
                        {...actions}
                      />
                    </Drawer>
                  )}
                  {phone && <BottomSheet />}
                  {phone && noteEditor}
                  {switching && <Switcher onClose={() => setSwitching(false)} />}
                  {sheet && <KeySheet onClose={() => setSheet(false)} />}
                  {making !== null && (
                    <NewEntry
                      tree={tree}
                      folder={making}
                      onRetry={refresh}
                      onMake={(path, type) => {
                        setMaking(null);
                        navigate(
                          `${editUrl(path)}?new=1${type ? `&type=${encodeURIComponent(type)}` : ""}`,
                        );
                      }}
                      onClose={() => setMaking(null)}
                    />
                  )}
                </div>
              </Logout.Provider>
            </Status.Provider>
          </Refresh.Provider>
        </NoteEditing.Provider>
      </ShellStoreProvider>
    </PlayerProvider>
  );
}
