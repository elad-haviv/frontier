import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { resetAccess } from "./access.ts";
import { api } from "./api.ts";
import { keysOwner } from "./aiKeys.ts";
import { clearMe, loadMe } from "./me.ts";
import { resumeProposals } from "./proposeAfterPublish.ts";
import { useAsync } from "./useAsync.ts";
import { noteOpened } from "./map/mapsList.ts";
import { AiKeyPromptHost } from "./components/AiKeyPrompt.tsx";
import { KeysRemovedNotice } from "./components/KeysRemovedNotice.tsx";
import { LoginDialog } from "./components/LoginDialog.tsx";
import { OutsideShell } from "./components/OutsideShell.tsx";
import { ProjectScope } from "./components/ProjectScope.tsx";
import { WriterOnly } from "./components/WriterOnly.tsx";
import { AllProjects } from "./pages/projects/AllProjects.tsx";
import { Navigate as ProjectNavigate, useLocation as useProjectLocation } from "./nav.tsx";
import { movedInto, projectRoot } from "./project.ts";
import { fileUnfiled } from "./projectStorage.ts";
import {
  clearProjects,
  hasLegacyFlags,
  homeProject,
  knownProjects,
  loadProjects,
  useProjects,
} from "./projects.ts";
import { startDeviceCopy } from "./offline/copy.ts";
import { noteSignedIn, openApp } from "./offline/start.ts";
import { updates } from "./offline/updates.ts";
import { connection } from "./sync/connection.ts";
import { queue } from "./sync/queue.ts";
import { EntryPage } from "./pages/Entry.tsx";
import { UnpublishedPage } from "./pages/Unpublished.tsx";
import { Home } from "./pages/Home.tsx";
import { ChroniclesPage } from "./pages/Chronicles.tsx";
import { TreesPage } from "./pages/Trees.tsx";
import { MapsPage } from "./pages/Maps.tsx";
import { Login } from "./pages/Login.tsx";
import { JoinPage } from "./pages/Join.tsx";
import { ConnectPage } from "./pages/Connect.tsx";
import { ConfirmPage } from "./email/ConfirmPage.tsx";
import { ForgotPage } from "./email/ForgotPage.tsx";
import { ResetPage } from "./email/ResetPage.tsx";
const SettingsPage = lazy(() =>
  import("./pages/settings/SettingsPage.tsx").then((m) => ({ default: m.SettingsPage })),
);
import { StatusPage } from "./pages/Status.tsx";
import { Progress } from "./components/ui/Progress.tsx";
import { Loading } from "./components/ui/Loading.tsx";

// The map, chronicle and graph pages carry their renderers and geometry; they load when first opened,
// so the first page of the app comes up sooner.
const MapPage = lazy(() => import("./pages/MapPage.tsx").then((m) => ({ default: m.MapPage })));
const StarMapPage = lazy(() =>
  import("./pages/StarMapPage.tsx").then((m) => ({ default: m.StarMapPage })),
);
const SystemMapPage = lazy(() =>
  import("./pages/SystemMapPage.tsx").then((m) => ({ default: m.SystemMapPage })),
);
const StackPage = lazy(() =>
  import("./pages/StackPage.tsx").then((m) => ({ default: m.StackPage })),
);
const TreePage = lazy(() => import("./pages/TreePage.tsx").then((m) => ({ default: m.TreePage })));
const ChroniclePage = lazy(() =>
  import("./pages/ChroniclePage.tsx").then((m) => ({ default: m.ChroniclePage })),
);
const GraphPage = lazy(() => import("./pages/Graph.tsx").then((m) => ({ default: m.GraphPage })));
const TypeTablePage = lazy(() =>
  import("./pages/TypeTable.tsx").then((m) => ({ default: m.TypeTablePage })),
);
// Pages that need the server, and are opened now and then: they load when first opened too, so
// the first load leaves room for what the app keeps on the device (stage 15b).
const AskPage = lazy(() => import("./pages/Ask.tsx").then((m) => ({ default: m.AskPage })));
const StudioPage = lazy(() =>
  import("./pages/Studio.tsx").then((m) => ({ default: m.StudioPage })),
);
const WorkshopPage = lazy(() =>
  import("./pages/Workshop.tsx").then((m) => ({ default: m.WorkshopPage })),
);
const BoardPage = lazy(() =>
  import("./pages/BoardPage.tsx").then((m) => ({ default: m.BoardPage })),
);
const LookBookPage = lazy(() =>
  import("./pages/LookBook.tsx").then((m) => ({ default: m.LookBookPage })),
);
const LookSheetPage = lazy(() =>
  import("./pages/LookBook.tsx").then((m) => ({ default: m.LookSheetPage })),
);
const WorkPage = lazy(() => import("./pages/WorkPage.tsx").then((m) => ({ default: m.WorkPage })));
const CheckTextPage = lazy(() =>
  import("./pages/CheckText.tsx").then((m) => ({ default: m.CheckTextPage })),
);
const LoreCheckPage = lazy(() =>
  import("./pages/LoreCheck.tsx").then((m) => ({ default: m.LoreCheckPage })),
);
const QuestionMePage = lazy(() =>
  import("./pages/QuestionMe.tsx").then((m) => ({ default: m.QuestionMePage })),
);
const QuestioningPage = lazy(() =>
  import("./pages/Questioning.tsx").then((m) => ({ default: m.QuestioningPage })),
);
const ConversationPage = lazy(() =>
  import("./pages/Conversation.tsx").then((m) => ({ default: m.ConversationPage })),
);
const TalkPage = lazy(() => import("./pages/Talk.tsx").then((m) => ({ default: m.TalkPage })));
const ExportPage = lazy(() =>
  import("./pages/Export.tsx").then((m) => ({ default: m.ExportPage })),
);
const MediaPage = lazy(() => import("./pages/Media.tsx").then((m) => ({ default: m.MediaPage })));
const HistoryPage = lazy(() =>
  import("./pages/History.tsx").then((m) => ({ default: m.HistoryPage })),
);
const LibraryHistoryPage = lazy(() =>
  import("./pages/History.tsx").then((m) => ({ default: m.LibraryHistoryPage })),
);
const ImportPage = lazy(() =>
  import("./pages/Import.tsx").then((m) => ({ default: m.ImportPage })),
);
const InboxPage = lazy(() => import("./pages/Inbox.tsx").then((m) => ({ default: m.InboxPage })));
// The pages that edit text carry the editor (CodeMirror, its language, the toolbar and its
// commands); they load when first opened too. The service worker keeps them for offline use.
const EditPage = lazy(() => import("./pages/Edit.tsx").then((m) => ({ default: m.EditPage })));
const ConflictPage = lazy(() =>
  import("./pages/Conflict.tsx").then((m) => ({ default: m.ConflictPage })),
);
const VersionsPage = lazy(() =>
  import("./pages/Versions.tsx").then((m) => ({ default: m.VersionsPage })),
);

/** `/join/<code>`: the page an invite link opens, for someone logged in or not. */
function JoinRoute() {
  const { code = "" } = useParams();
  return <JoinPage key={code} code={code} />;
}

/** `/confirm/<code>` and `/reset/<code>`: the pages the links in emails open (stage 32), logged in or not. */
function ConfirmRoute({ loggedIn }: { loggedIn: boolean }) {
  const { code = "" } = useParams();
  return <ConfirmPage key={code} code={code} loggedIn={loggedIn} />;
}
function ResetRoute({ loggedIn }: { loggedIn: boolean }) {
  const { code = "" } = useParams();
  return <ResetPage key={code} code={code} loggedIn={loggedIn} />;
}

/** A different map gets a fresh page: its own view, drawing surface and history. */
function OneMap() {
  const { id = "" } = useParams();
  // Kept on this device, for the list of maps' "Recently opened".
  useEffect(() => noteOpened(id), [id]);
  // A star map and a system model have their own pages; any other map, and one that could not be read, the map page.
  const kind = useAsync(() => api.map(id).then((m) => m.map.space.kind), `map-kind:${id}`);
  if (kind.state === "loading") return <Progress />;
  const space = kind.state === "ready" ? kind.value : null;
  return (
    <Suspense fallback={<Progress />}>
      {space === "stars" ? (
        <StarMapPage key={id} />
      ) : space === "system" ? (
        <SystemMapPage key={id} />
      ) : (
        <MapPage key={id} />
      )}
    </Suspense>
  );
}

/** Renaming happens on the entry's own page now; an old address opens the entry. */
function RenameRedirect() {
  const { pathname } = useProjectLocation();
  return <ProjectNavigate to={pathname.replace(/^\/rename\//, "/e/")} replace />;
}

/**
 * An address from before projects (`/e/...`, `/maps`, `/`): it opens the same page in the project
 * the person used last, or their first, keeping the rest of the path, the query and the hash. The
 * start page, `/`, opens the project last used; with none remembered it opens the one project
 * there is, or All projects when there are several or none.
 */
function OldAddress() {
  const { list } = useProjects();
  const location = useLocation();
  if (!list) {
    return (
      <p className="center muted" role="status">
        Frontier cannot read your projects without a connection yet. It will open when you are
        connected.
      </p>
    );
  }
  const home = homeProject(list);
  if (location.pathname === "/") {
    const last = list.projects.find((p) => p.slug === list.last);
    const target = last ?? (list.projects.length === 1 ? list.projects[0] : null);
    return target ? (
      <Navigate to={projectRoot(target.slug) + location.search + location.hash} replace />
    ) : (
      <Navigate to="/projects" replace />
    );
  }
  if (!home) return <Navigate to="/projects" replace />;
  return <Navigate to={movedInto(home.slug, location)} replace />;
}

/** Everything inside a project, at `/p/<slug>/...`. The addresses are as they were before projects. */
function ProjectPages() {
  return (
    <Suspense fallback={<Progress />}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/e/*" element={<EntryPage />} />
        <Route
          path="/edit/*"
          element={
            <WriterOnly what="edit entries">
              <EditPage />
            </WriterOnly>
          }
        />
        <Route path="/rename/*" element={<RenameRedirect />} />
        <Route
          path="/unpublished"
          element={
            <WriterOnly what="keep unsaved changes and save versions">
              <UnpublishedPage />
            </WriterOnly>
          }
        />
        <Route
          path="/inbox"
          element={
            <WriterOnly what="work through the inbox">
              <InboxPage />
            </WriterOnly>
          }
        />
        <Route
          path="/import"
          element={
            <WriterOnly what="import notes and pictures">
              <ImportPage />
            </WriterOnly>
          }
        />
        <Route path="/history/*" element={<HistoryPage />} />
        <Route path="/versions" element={<LibraryHistoryPage />} />
        <Route path="/maps" element={<MapsPage />} />
        <Route path="/map/:id" element={<OneMap />} />
        <Route
          path="/stack/:id"
          element={
            <Suspense fallback={<Progress />}>
              <StackPage />
            </Suspense>
          }
        />
        <Route path="/ask" element={<AskPage />} />
        <Route path="/ask/check" element={<CheckTextPage />} />
        <Route path="/ask/check/:id" element={<LoreCheckPage />} />
        <Route path="/ask/question" element={<QuestionMePage />} />
        <Route path="/ask/question/:id" element={<QuestioningPage />} />
        <Route path="/ask/:id" element={<ConversationPage />} />
        <Route path="/talk/*" element={<TalkPage />} />
        <Route path="/export" element={<ExportPage />} />
        <Route path="/workshop" element={<WorkshopPage />} />
        <Route path="/workshop/:board" element={<BoardPage />} />
        <Route path="/studio" element={<StudioPage />} />
        <Route path="/studio/looks" element={<LookBookPage />} />
        <Route path="/studio/looks/sheet" element={<LookSheetPage />} />
        <Route path="/studio/:work" element={<WorkPage />} />
        <Route path="/studio/:work/:part" element={<WorkPage />} />
        <Route path="/media" element={<MediaPage />} />
        {/* The Gallery became the Media library (stage 73); its old address still goes there. */}
        <Route path="/gallery" element={<ProjectNavigate to="/media" replace />} />
        <Route path="/chronicles" element={<ChroniclesPage />} />
        <Route path="/trees" element={<TreesPage />} />
        <Route
          path="/tree/:id"
          element={
            <Suspense fallback={<Progress />}>
              <TreePage />
            </Suspense>
          }
        />
        <Route
          path="/chronicle/:id"
          element={
            <Suspense fallback={<Progress />}>
              <ChroniclePage />
            </Suspense>
          }
        />
        <Route
          path="/graph"
          element={
            <Suspense fallback={<Progress />}>
              <GraphPage />
            </Suspense>
          }
        />
        <Route
          path="/type/:name"
          element={
            <Suspense fallback={<Progress />}>
              <TypeTablePage />
            </Suspense>
          }
        />
        <Route path="/settings/*" element={<SettingsPage />} />
        <Route
          path="/conflict/:id"
          element={
            <WriterOnly what="settle clashing changes">
              <ConflictPage />
            </WriterOnly>
          }
        />
        <Route
          path="/versions/:id"
          element={
            <WriterOnly what="compare and merge two texts">
              <VersionsPage />
            </WriterOnly>
          }
        />
        <Route path="/status" element={<StatusPage />} />
        <Route path="/login" element={<ProjectNavigate to="/" replace />} />
        <Route
          path="*"
          element={<p className="center muted">There is no page at this address.</p>}
        />
      </Routes>
    </Suspense>
  );
}

export function App() {
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [ready, setReady] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  // Stage 69: a notification tapped while Frontier is open: the worker asks this window to show
  // its page (a conversation whose character answered).
  useEffect(() => {
    const sw = "serviceWorker" in navigator ? navigator.serviceWorker : null;
    if (!sw) return;
    const open = (e: MessageEvent) => {
      const said = e.data as { type?: string; url?: unknown } | null;
      if (said?.type !== "OPEN" || typeof said.url !== "string") return;
      if (said.url.startsWith("/") && !said.url.startsWith("//")) navigate(said.url);
    };
    sw.addEventListener("message", open);
    return () => sw.removeEventListener("message", open);
  }, [navigate]);

  // Signed in, signed in with the server out of reach, or the login page (`offline/start.ts`).
  const check = useCallback(() => {
    void openApp({ session: api.session, store: queue, connection }).then((signedIn) => {
      // Before any page reads: their reads are kept on this device from the first one.
      if (signedIn) startDeviceCopy();
      setLoggedIn(signedIn);
    });
  }, []);
  useEffect(check, [check]);

  // Once in: the connection service listens to the server, and the save queue starts sending,
  // after taking in what the browser buffer of an earlier build still holds. The service worker
  // is registered only now, so a browser that is logged out never gets one back.
  useEffect(() => {
    // Who is logged in, for the left bar; forgotten when the login page is what shows.
    if (loggedIn === false) {
      clearMe();
      clearProjects();
      resetAccess();
    }
    if (!loggedIn) return;
    // The person's projects, read before any page: the person who owns what an earlier build kept
    // on this device unfiled gives it to the project that was the library before projects (and to
    // no other), and the address decides which project opens.
    let live = true;
    const opened = async (list: ReturnType<typeof knownProjects>) => {
      const person = keysOwner();
      if (person && list) {
        const legacy = await queue.legacyFor();
        if (legacy) fileUnfiled(person, legacy);
      }
      if (live) setReady(true);
    };
    void (async () => {
      // Who is signed in is known before anything is filed or read for them.
      if (!keysOwner()) await loadMe();
      if (!live) return;
      // With a list kept from the last visit the app does not wait for the server to open (a list
      // from before the legacy flag existed is not enough: that decides whose the old data is).
      const kept = knownProjects();
      const usable = hasLegacyFlags(kept) ? kept : null;
      if (usable) await opened(usable);
      void loadProjects().then(async (list) => {
        if (!usable) await opened(list ?? knownProjects());
        // Changes left in the queue of a project the person has since left go on to it.
        void queue.start();
      });
    })();
    // The person is read again whenever the connection comes back, since the first read may have
    // failed while it was down.
    const resume = () => void loadMe().then(() => resumeProposals());
    resume();
    let last = connection.state;
    const unsubscribe = connection.subscribe(() => {
      if (connection.state === "online" && last !== "online") {
        resume();
        void loadProjects();
      }
      last = connection.state;
    });
    connection.start();
    void queue.start();
    void updates.register();
    return () => {
      live = false;
      unsubscribe();
      connection.stop();
    };
  }, [loggedIn]);

  // A session was started here (the login page, or joining a project): the app opens as logged in.
  const enter = () => {
    void noteSignedIn(queue);
    // Reads are kept on this device, and answered from it when the server cannot be reached.
    startDeviceCopy();
    setLoggedIn(true);
  };

  if (loggedIn === null)
    return <Loading kind="screen" label="Opening Frontier" caption="Opening Frontier…" />;

  if (!loggedIn) {
    return (
      <Routes>
        <Route path="/login" element={<Login onLoggedIn={enter} />} />
        <Route path="/join/:code" element={<JoinRoute />} />
        <Route path="/confirm/:code" element={<ConfirmRoute loggedIn={false} />} />
        <Route path="/reset/:code" element={<ResetRoute loggedIn={false} />} />
        <Route path="/forgot-password" element={<ForgotPage />} />
        <Route
          path="*"
          element={
            <Navigate
              to="/login"
              replace
              state={{ from: location.pathname + location.search + location.hash }}
            />
          }
        />
      </Routes>
    );
  }

  if (!ready) return <Loading kind="screen" label="Opening Frontier" caption="Opening Frontier…" />;

  return (
    <>
      <Routes>
        <Route path="/join/:code" element={<JoinRoute />} />
        <Route path="/confirm/:code" element={<ConfirmRoute loggedIn />} />
        <Route path="/reset/:code" element={<ResetRoute loggedIn />} />
        <Route path="/forgot-password" element={<ForgotPage />} />
        {/* An AI app asks to connect (stage 62): the consent page, outside any project. */}
        <Route path="/connect" element={<ConnectPage />} />
        <Route
          path="/projects"
          element={
            <OutsideShell>
              <AllProjects />
            </OutsideShell>
          }
        />
        {/* The library's old sections moved into the project (stage 31b). */}
        <Route path="/settings/library/*" element={<OldAddress />} />
        <Route
          path="/settings/*"
          element={
            <OutsideShell>
              <Suspense fallback={<Progress />}>
                <SettingsPage />
              </Suspense>
            </OutsideShell>
          }
        />
        <Route
          path="/p/:slug/*"
          element={
            <ProjectScope>
              <ProjectPages />
            </ProjectScope>
          }
        />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="*" element={<OldAddress />} />
      </Routes>
      <LoginDialog />
      <AiKeyPromptHost />
      <KeysRemovedNotice />
    </>
  );
}
