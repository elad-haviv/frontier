/**
 * The World Wizard's screen for one world (`/world/:id`): the pipeline of stages on one side, the
 * map in the middle, and the selected stage's controls. See session.ts for what happens behind it
 * and docs/designs/stage-36-world-wizard-spec-v2.html (mock-up 4) for what it follows.
 */
import { ChevronDown, Dices, LayoutGrid, Redo2, Undo2 } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useDialogs } from "../../components/Dialogs.tsx";
import { Icon } from "../../components/ui/Icon.tsx";
import { Check } from "./Fields.tsx";
import { Problem } from "../../components/ui/Problem.tsx";
import { Progress } from "../../components/ui/Progress.tsx";
import { useScope, useShortcut } from "../../keys.ts";
import { Link } from "../../nav.tsx";
import { useProjectWork } from "../../projectWork.ts";
import {
  type StageId,
  type Vec3,
  type ViewId,
  latLonToVec,
  VIEW_IDS,
  makeGrid,
  airlessOf,
  platesSettingsSchema,
  worldOf,
} from "../../wizard/index.ts";
import { createEngine } from "../../wizard/engine/index.ts";
import { moonSurfaceOf, roundMoonsOf } from "../../wizard/moon/surface.ts";
import { MOON_CONTROLS, MOON_STAGE_ABOUT, MoonCard } from "./moon/MoonUi.tsx";
import { PlanetCard } from "./PlanetCard.tsx";
import { AuditHost, type GoRef } from "./audit/AuditHost.tsx";
import type { Where } from "../../wizard/audit/index.ts";
import { useAuditUi } from "./audit/auditStore.tsx";
import { LintBadge, MapCornerBadge } from "./audit/LintBadge.tsx";
import { BroughtCard } from "./audit/BroughtCard.tsx";
import { MapKey, WaitingBanner } from "./audit/WaitingBanner.tsx";
import { type CrossRow, PipelinePanel } from "./PipelinePanel.tsx";
import { Seg } from "./Seg.tsx";
import { CONTROLS, STAGE_ABOUT } from "./StageControls.tsx";
import {
  type LifeChoice,
  LayerSwitcher,
  Legend,
  LifePick,
  MonthBar,
  DayBar,
  ResourcePick,
  SeaButton,
  SeaHandle,
} from "./MapWidgets.tsx";
import { type CompareShow, MapView } from "./MapView.tsx";
import type { ResourceId } from "../../wizard/stages/resourceIds.ts";
import {
  LIFE_MAPS,
  SPECIES_KINDS,
  SPECIES_KIND_WORDS,
  type SpeciesKind,
  VEGETATION_LAYER,
  isSpeciesKind,
  rangeLayer,
  speciesOfLayer,
} from "../../wizard/stages/lifeIds.ts";
import {
  CivMapPick,
  TimeBar,
  resetCivUi,
  setCivUi,
  useCiv,
  useCivUi,
  useEventPick,
} from "./civ/index.tsx";
import { civUi as readCivUi } from "./civ/store.ts";
import { CIV_MAP_TITLES, PRESENT_STEP } from "../../wizard/render/civ.ts";
import {
  civSummary,
  isCivPlace,
  nearestStep,
  peopleText,
  timeStops,
} from "../../wizard/features/civ.ts";
import { featureDataOf, isSketch, useFeatureData } from "./features/useFeatures.ts";
import { type Overlays, type MapMode } from "./mapDraw.ts";
import { wizardExtensions } from "./extensions.ts";
import { useCounts } from "../../components/shell/LeftBar.tsx";
import { useWords } from "../../components/Shell.tsx";
import { fitMap, flyOnly, flyTo, useFeaturesUi } from "./features/store.ts";
import { TectonicsBar, TectonicsNoHistory } from "./tectonics/TimeBar.tsx";
import { PlateChip } from "./tectonics/PlateChip.tsx";
import {
  boundaryLengths,
  snapshotCount,
  stepWords,
  plateAt,
  platesOfFrame,
  plateOutline,
  tectonicsDraw,
  tectonicsLines,
} from "./tectonics/model.ts";
import { QuickStart, setTools, useMapPaint, useTools } from "./tools/index.tsx";
import {
  MakeMaps,
  MakeMapsDialog,
  makeMapsState,
  openMakeMaps,
  useFeaturePins,
} from "./features/index.tsx";
import { loadPicture } from "./tools/importPicture.ts";
import { type SessionState, WizardSession, hasManualWork } from "./session.ts";
import { useLayout } from "./useLayout.ts";
import { SystemScreen } from "./system/SystemScreen.tsx";
import { SpaceScreen } from "./space/SpaceScreen.tsx";
import { RegionScreen } from "./region/RegionScreen.tsx";
import {
  MarkersControl,
  MarkersRow,
  MarkersSheet,
  useMarkers,
} from "./features/MarkersControl.tsx";
import { NOTHING_SEEN, type PlacesSeen } from "./features/markerIcons.ts";
import { SiteScreen } from "./site/SiteScreen.tsx";
import { RegionsPanel } from "./region/RegionsPanel.tsx";
import { resetRegionUi, setRegionUi, useRegionUi } from "./region/store.ts";
import {
  StoryPanel,
  TravelPanel,
  resetStoryUi,
  setStoryUi,
  flashField,
  focusPickButton,
  useFitRoute,
  useStory,
  useStoryUi,
} from "./story/index.ts";
import { refAt } from "./story/refAt.ts";
import { NO_TRAVEL, type TravelDraw } from "./mapDraw.ts";
import {
  addRegionIn,
  editConstraints,
  newConstraintId,
  regionById,
  describeArea,
  regionOutline,
  regionContains,
  removeRegionIn,
} from "../../wizard/region/index.ts";
import { addSiteIn, siteById, siteFor } from "../../wizard/site/index.ts";
import {
  type Constraint,
  snapToShore,
  tally,
  travelWorldOfSurface,
} from "../../wizard/travel/index.ts";
import {
  PICK_SHOWS_PLACES,
  PICK_VIEW,
  STAGE_SUB,
  STAGE_VIEW,
  chainLabel,
  layerChoices,
  monthLabel,
  moonChoices,
  staleChain,
  staleCount,
  stepMonth,
} from "./viewModel.ts";
import { DEPOSIT_KINDS } from "../../wizard/stages/resources.ts";
import { type FeatureRow, kindOfId, kindWords, listLabel } from "../../wizard/features/model.ts";
import "./wizard.css";

/** "Grey burrower · grazer, 30 cm": a species in the chooser, its size never cut off. */
function speciesChoice(r: FeatureRow): string {
  if (!r.name) return listLabel(r);
  const size = typeof r.props["sizeM"] === "number" ? r.props["sizeM"] : null;
  const sizeText =
    size === null
      ? ""
      : size >= 1
        ? `${size.toLocaleString("en")} m`
        : `${Math.round(size * 100)} cm`;
  const sea = r.props["habitat"] === "sea" ? "in the sea" : "";
  const bits = [kindWords(r.kind).singular.toLowerCase(), sea, sizeText].filter(Boolean);
  return `${r.name} · ${bits.join(", ")}`;
}

function LayerKey({ n, onPress }: { n: number; onPress: () => void }) {
  useShortcut(`world.layer${n}`, onPress);
  return null;
}

export function WizardPage() {
  const { id = "" } = useParams();
  const work = useProjectWork();
  const [session, setSession] = useState<WizardSession | null>(null);

  useEffect(() => {
    const s = new WizardSession({
      worldId: id,
      api: work.api,
      engine: createEngine(),
      moonEngine: () => createEngine({ body: "moon" }),
      loadImport: (ref) => loadPicture(ref, work.ref.slug),
    });
    setSession(s);
    void s.load();
    return () => s.dispose();
  }, [id, work]);

  if (!session) return <Progress label="Opening the world" />;
  return <Wizard key={id} session={session} />;
}

/** The screens of every level, inside the audit that spans them. */
function Wizard({ session }: { session: WizardSession }) {
  const goRef: GoRef = useRef(null);
  return (
    <AuditHost session={session} goRef={goRef}>
      <WizardScreens session={session} goRef={goRef} />
    </AuditHost>
  );
}

/** A small menu opened by a button: closes on Escape, on a click elsewhere and on choosing. */
function Menu({
  label,
  direction,
  children,
  className,
}: {
  label: string;
  direction: "up" | "down";
  children: (close: () => void) => React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const items = (): HTMLElement[] =>
    [
      ...(box.current?.querySelectorAll<HTMLElement>('.ww-menu-list [role^="menuitem"]') ?? []),
    ].filter((b) => !(b as HTMLButtonElement).disabled);
  useEffect(() => {
    if (!open) return;
    // A menu of items takes the keyboard in with it: onto the checked one, else the first.
    const list = items();
    (list.find((b) => b.getAttribute("aria-checked") === "true") ?? list[0])?.focus();
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <div
      className={`ww-menu${className ? ` ${className}` : ""}`}
      ref={box}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          box.current?.querySelector<HTMLElement>(".ww-menu-button")?.focus();
          return;
        }
        const list = open ? items() : [];
        if (list.length === 0) return;
        const at = list.indexOf(document.activeElement as HTMLElement);
        const go = (k: number) => {
          e.preventDefault();
          list[(k + list.length) % list.length]?.focus();
        };
        if (e.key === "ArrowDown") go(at + 1);
        else if (e.key === "ArrowUp") go(at < 0 ? list.length - 1 : at - 1);
        else if (e.key === "Home") go(0);
        else if (e.key === "End") go(list.length - 1);
      }}
    >
      <button
        type="button"
        className="ww-menu-button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((o) => !o)}
      >
        {label} <Icon icon={ChevronDown} size="sm" />
      </button>
      {open && (
        <div className={`ww-menu-list is-${direction}`}>
          {children(() => {
            setOpen(false);
            box.current?.querySelector<HTMLElement>(".ww-menu-button")?.focus();
          })}
        </div>
      )}
    </div>
  );
}

/**
 * The breadcrumb's name of this body, which with moons that can be opened becomes a switcher
 * between the planet and its moons. With none it is the plain link to the planet card it always was.
 */
function BodySwitcher({
  state,
  onPick,
  onCard,
  label,
}: {
  state: SessionState;
  onPick: (moonId: string | null) => void;
  onCard: () => void;
  /** What the menu button says when the body's name is already the page's title (a phone's header). */
  label?: string;
}) {
  const moons = useMemo(() => roundMoonsOf(state.home), [state.home]);
  const here =
    label ?? (state.body ? (moons.find((m) => m.id === state.body)?.label ?? "Moon") : state.name);
  if (moons.length === 0 && !state.body) {
    // On a phone the name is the title already: nothing to switch to, nothing to add.
    if (label) return null;
    return (
      <button type="button" className="ww-crumb" title="Open the planet card" onClick={onCard}>
        {state.name}
      </button>
    );
  }
  return (
    <Menu label={here} direction="down" className="ww-moon-switch">
      {(close) => (
        <>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={state.body === null}
            onClick={() => {
              close();
              onPick(null);
            }}
          >
            {state.name} (planet)
          </button>
          {moons.map((m) => (
            <button
              key={m.id}
              type="button"
              role="menuitemradio"
              aria-checked={state.body === m.id}
              onClick={() => {
                close();
                onPick(m.id);
              }}
            >
              {m.label} (moon of {m.hostLabel})
            </button>
          ))}
        </>
      )}
    </Menu>
  );
}

const OVERLAYS = ["rivers", "wind", "graticule", "features", "routes"] as const;
/** What a moon's surface can draw over the map: no rivers, wind or routes without air and people. */
const MOON_OVERLAYS = ["graticule", "features"] as const;
const OVERLAY_NAMES = {
  rivers: "Rivers",
  wind: "Wind arrows",
  graticule: "Grid",
  features: "Places",
  routes: "Routes",
};

function HowItWorks({ seed }: { seed: number }) {
  return (
    <section className="ww-controls ww-how" aria-labelledby="ww-how-h">
      <h2 id="ww-how-h">How this works</h2>
      <ol>
        <li>
          <b>Pick a start.</b> Choose one of the seeds on the map. The world is built from it in a
          few seconds. (Or use Build from seed {seed}.)
        </li>
        <li>
          <b>Look and change.</b> Pick a stage in the pipeline and change its settings, or paint on
          the map with the brush. Nothing re-runs by itself.
        </li>
        <li>
          <b>Run what changed.</b> A stage that depends on something you changed says &ldquo;Out of
          date&rdquo;. Run it and compare before and after, then keep the result or cancel.
        </li>
      </ol>
    </section>
  );
}

function WizardScreens({ session, goRef }: { session: WizardSession; goRef: GoRef }) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const dialogs = useDialogs();
  const root = useRef<HTMLDivElement>(null);
  const layout = useLayout(root);
  const phone = layout === "phone";
  const wide = layout === "wide";
  const [selected, setSelected] = useState<StageId | "planet">("crust");
  // The level: the surface (the default) or the solar system above it (`?level=system`).
  const [params, setParams] = useSearchParams();
  const levelParam = params.get("level");
  const level =
    levelParam === "space"
      ? "space"
      : levelParam === "system"
        ? "system"
        : levelParam === "region"
          ? "region"
          : levelParam === "site"
            ? "site"
            : "surface";
  // A moon's surface is the surface level with `?moon=<id>`: the planet is the one without.
  const moonParam = level === "surface" ? params.get("moon") : null;
  // A level the wizard does not have (`?level=regions`) is the surface: the address says so too.
  useEffect(() => {
    if (!levelParam || levelParam === "surface" || level !== "surface") return;
    const next = new URLSearchParams(params);
    next.delete("level");
    setParams(next, { replace: true });
  }, [levelParam, level]);
  const regionId = params.get("region") ?? "";
  const siteId = params.get("site") ?? "";
  const setLevel = (l: "surface" | "system" | "space") =>
    setParams(l === "surface" ? {} : { level: l });
  const openRegion = (id: string) => setParams({ level: "region", region: id });
  const openSite = (id: string) => setParams({ level: "site", site: id });
  // Opens (making it, the first time) the site of a place: from the Places list or a region's map.
  // A region that holds the place is the one it is opened in; with none the site is made from an area
  // worked out for it, and the author can keep that as a region from the site's screen.
  const openSiteOf = (placeId: string, regionHint: string | null = null, nameHint = "") => {
    const radius = 6371 * state.inputs.planet.radiusEarth;
    const place = state.frame?.features.find((f) => f.id === placeId && f.geom === "point");
    const held =
      regionHint ??
      (place && place.geom === "point"
        ? (state.inputs.regions.find((r) => regionContains(r, radius, place.position))?.id ?? null)
        : null);
    const had = siteFor(state.inputs, placeId, held);
    if (had) return openSite(had.id);
    const meta = state.inputs.featureMeta[placeId]?.name?.trim();
    const name =
      meta ||
      nameHint ||
      (place && typeof place.props["name"] === "string" ? place.props["name"] : "Site");
    let id = "";
    void session
      .edit("Open as a site", (d) => void (id = addSiteIn(d, placeId, held, name).id))
      .then(() => id && openSite(id));
  };
  // The tools across the stages (travel times, story constraints, regions) take the place of a
  // stage's controls while one is open.
  const [tool, setTool] = useState<"travel" | "story" | "regions" | null>(null);
  // A new world shows how the wizard works until a stage is chosen by hand.
  const [picked, setPicked] = useState(false);
  const [view, setView] = useState<ViewId>("satellite");
  const [resource, setResource] = useState<ResourceId>("metals");
  const [month, setMonth] = useState(0);
  const [playing, setPlaying] = useState(false);
  // The Plates layer's time slider: a step of the timeline (null: the present) and whether it plays.
  const [tectStep, setTectStep] = useState<number | null>(null);
  const [tectPlaying, setTectPlaying] = useState(false);
  // The Plates layer keeps its own choice of what to draw over it: places and rivers start off there.
  // What the places are drawn with (the wizard's shapes or a marker set), and what the map then
  // drew of them, for the key.
  const markers = useMarkers(session, state.markers, phone);
  const [placesSeen, setPlacesSeen] = useState<PlacesSeen>(NOTHING_SEEN);
  const [platesOverlays, setPlatesOverlays] = useState<Overlays | null>(null);
  // At a middle width the stage's controls sit under the map and can be folded away.
  const [foldRight, setFoldRight] = useState(false);
  const [mode, setMode] = useState<MapMode>("globe");
  const [show, setShow] = useState<CompareShow>("split");
  const [overlays, setOverlays] = useState<Overlays>({
    rivers: true,
    wind: false,
    graticule: false,
    features: true,
    routes: false,
  });
  const heading = useRef<HTMLHeadingElement>(null);
  const firstSelection = useRef(true);
  // What the screen reader is told: each message is its own line, so one never replaces another.
  const [said, setSaid] = useState<{ id: number; text: string }[]>([]);
  const saidId = useRef(0);

  useScope("world");

  // The address says which body is open: the session follows it (and the address is cleared when
  // the moon cannot be opened, so a link to a moon that is gone lands on the planet).
  useEffect(() => {
    if (state.phase !== "ready" || session.getState().body === moonParam) return;
    void session.setBody(moonParam).then((ok) => {
      if (!ok && moonParam) setParams({}, { replace: true });
    });
    // The address is what drives it; the session's own state is read when it runs.
  }, [moonParam, state.phase]);
  useEffect(() => {
    setTools({ onMoon: state.body !== null, ...(state.body !== null ? { importing: null } : {}) });
  }, [state.body]);
  // A different body starts on its first stage and layer: what was open may not exist there.
  const bodyBefore = useRef(state.body);
  useEffect(() => {
    if (bodyBefore.current === state.body) return;
    bodyBefore.current = state.body;
    setSelected("crust");
    setView("satellite");
    setTool(null);
    setMonth(0);
  }, [state.body]);

  const { inputs, stages, frame, compare, busy, refining } = state;
  // Whether a moon's surface is open, and what it is built from (see wizard/moon/surface.ts).
  const moonId = state.body;
  const surface = useMemo(() => {
    const status = moonId ? moonSurfaceOf(state.home, moonId) : null;
    return status?.ok ? status.surface : null;
  }, [state.home, moonId]);
  const tools = useTools();
  const { paint, lockMask } = useMapPaint(session, state, selected, setView);
  const seaM = state.liveSeaM ?? inputs.planet.seaLevelM;
  const row = (id: StageId) => stages.find((s) => s.id === id);
  const selectedRow = tool || selected === "planet" ? undefined : row(selected);
  const working = busy !== null;

  // Picking a stage shows the layer it made (a layer chosen by hand stays until the next pick).
  const pick = (s: StageId | "planet") => {
    setPicked(true);
    setTool(null);
    setStoryUi({ picking: null });
    setRegionUi({ picking: false });
    setSelected(s);
    if (s === "planet") return;
    const v = PICK_VIEW[s];
    if (v && !layerChoices(world, stages, platesOff).find((c) => c.id === v)?.disabled) setView(v);
    if (PICK_SHOWS_PLACES.has(s)) setOverlays((o) => (o.features ? o : { ...o, features: true }));
    if (s === "civilisations") setOverlays((o) => (o.routes ? o : { ...o, routes: true }));
  };

  // World-lint's "Go to the place": opens the level, and on the surface the stage and the spot.
  const audit = useAuditUi();
  const goTo = (w: Where) => {
    if (w.level === "space")
      setParams(
        w.stage
          ? { level: "space", stage: w.stage, ...(w.ref ? { ref: w.ref } : {}) }
          : { level: "space" },
      );
    else if (w.level === "system")
      setParams({
        level: "system",
        ...(w.stage ? { stage: w.stage } : {}),
        ...(w.ref ? { ref: w.ref } : {}),
      });
    else if (w.level === "region" && w.region) openRegion(w.region);
    else if (w.level === "site" && w.site) setParams({ level: "site", site: w.site });
    else {
      setParams({});
      if (w.level === "story") openTool("story");
      else if (w.stage) pick(w.stage as StageId);
      if (w.lat !== undefined && w.lon !== undefined)
        setTimeout(
          () => fitMap([latLonToVec((w.lat! * Math.PI) / 180, (w.lon! * Math.PI) / 180)]),
          50,
        );
    }
  };
  useEffect(() => {
    goRef.current = goTo;
    return () => {
      goRef.current = null;
    };
  });

  // When a stage is picked its heading takes the focus, so a keyboard or screen-reader user lands
  // on what they chose (not on the first load).
  useEffect(() => {
    if (firstSelection.current) {
      firstSelection.current = false;
      return;
    }
    heading.current?.focus();
  }, [selected]);

  // On a phone the brush's sheet covers the bottom of the screen: bring the map up above it.
  const brushOn = tools.brushOn;
  useEffect(() => {
    if (brushOn && phone)
      root.current?.querySelector(".ww-map")?.scrollIntoView({ block: "start" });
  }, [brushOn, phone]);

  useEffect(() => {
    if (!state.notice) return;
    const id = ++saidId.current;
    setSaid((l) => [...l.slice(-2), { id, text: state.notice! }]);
    const t = window.setTimeout(() => setSaid((l) => l.filter((x) => x.id !== id)), 8000);
    return () => window.clearTimeout(t);
  }, [state.notice]);

  // A comparison shows the layer the stage makes.
  const compareStage = compare?.stage;
  const viewBefore = useRef<ViewId | null>(null);
  useEffect(() => {
    const v = compareStage ? STAGE_VIEW[compareStage] : undefined;
    if (v) {
      if (viewBefore.current === null) viewBefore.current = view;
      setView(v);
    }
    setShow("split");
  }, [compareStage]);
  // A comparison brings the map into view: the page may have been scrolled to the controls that started it.
  useEffect(() => {
    if (!compare) return;
    const id = window.requestAnimationFrame(() =>
      root.current?.querySelector(".ww-map")?.scrollIntoView({ block: "start" }),
    );
    return () => window.cancelAnimationFrame(id);
  }, [!!compare]);
  // Cancel puts the screen back on the layer it showed before the comparison.
  useEffect(() => {
    if (compare) return;
    if (state.compareEnded === "cancelled" && viewBefore.current) setView(viewBefore.current);
    viewBefore.current = null;
  }, [compare, state.compareEnded]);

  // While a comparison is open the controls fold away (at the middle width they sit under the
  // map and would crush it); Confirm or Cancel puts them back as they were.
  const foldBefore = useRef<boolean | null>(null);
  useEffect(() => {
    if (compare) {
      if (foldBefore.current === null) foldBefore.current = foldRight;
      setFoldRight(true);
    } else if (foldBefore.current !== null) {
      setFoldRight(foldBefore.current);
      foldBefore.current = null;
    }
    // Only a comparison opening or closing moves the fold.
  }, [!!compare]);

  // Picking a resource deposit shows that resource on the map.
  const pickedPlace = useFeaturesUi().selected;
  useEffect(() => {
    const def = pickedPlace ? DEPOSIT_KINDS[kindOfId(pickedPlace)] : undefined;
    if (!def) return;
    setView("resources");
    setResource(def.resource);
  }, [pickedPlace]);

  // Picking a species shows its range on the Life layer.
  const featureData = useFeatureData(state);
  const civUi = useCivUi();
  useEffect(() => {
    const row = pickedPlace ? featureData.rows.find((r) => r.id === pickedPlace) : undefined;
    if (!row || !isCivPlace(row.kind)) return;
    // A state, culture or religion shows its own map, with its territory standing out.
    const map = (
      {
        state: "states",
        culture: "cultures",
        religion: "religions",
        "holy-site": "religions",
      } as const
    )[row.kind as "state" | "culture" | "religion" | "holy-site"];
    if (map) {
      setView("civ");
      setCivUi({ map });
    } else if (row.kind === "people") {
      setView("civ");
      setCivUi({ map: "cultures" });
    }
    // A place picked from the list is shown as it is now: the time goes back to the present and
    // the event that was pinned is put down. A ruin or a fallen state shows the last moment it
    // stood, so there is something to see.
    const span = featureData.featureById.get(row.id)?.span;
    const fallen = row.props["ruin"] === true || row.props["alive"] === false;
    let step = PRESENT_STEP;
    if (fallen && span && span[1] !== null) {
      const stops = timeStops(state.frame?.features ?? [], inputs.stages.civilisations.years);
      step = nearestStep(stops, span[1] - 1);
    }
    setCivUi({ event: null, step, playing: false });
  }, [pickedPlace]);
  // Another world starts at the present with nothing picked.
  useEffect(() => resetCivUi, [session]);
  // The pinned event belongs to the Civilisations layer: leaving it puts the pin down.
  useEffect(() => {
    if (view !== "civ") setCivUi({ event: null, playing: false });
  }, [view]);
  useEffect(() => {
    const row = pickedPlace ? featureData.rows.find((r) => r.id === pickedPlace) : undefined;
    if (!row || !isSpeciesKind(row.kind)) return;
    setView("life");
    setTools({ lifeLayer: rangeLayer(row.id) });
  }, [pickedPlace]);

  // Playing steps through the months.
  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => setMonth((m) => stepMonth(m, 1)), 800);
    return () => window.clearInterval(t);
  }, [playing]);

  // Heights that erosion made from heights or rivers that have since changed are not drawn: the
  // views fall back to the first heights, which are what the author is working on.
  const erosionStale = row("erosion")?.status === "stale";
  const shown = useMemo(() => {
    if (!frame || !erosionStale || !frame.rasters["erosion.height"]) return frame;
    const rasters = { ...frame.rasters };
    delete rasters["erosion.height"];
    return { ...frame, rasters };
  }, [frame, erosionStale]);
  const airless = useMemo(
    () => (shown?.body === "moon" ? airlessOf(shown.rasters) : undefined),
    [shown],
  );
  const world = worldOf(makeGrid(shown?.n ?? 32), shown?.rasters ?? {}, seaM, airless);
  // While the full-size run is on its way the peoples and the species are a sketch: no names, no
  // list, nothing to pick (see `isSketch`).
  const sketch = isSketch(state);
  // What the Life layer shows: a map of the world, or the range of the species picked.
  const lifeLayer =
    frame?.rasters[tools.lifeLayer] && !(sketch && speciesOfLayer(tools.lifeLayer))
      ? tools.lifeLayer
      : VEGETATION_LAYER;
  const lifeId = speciesOfLayer(lifeLayer);
  const lifeRow = lifeId ? featureData.rows.find((r) => r.id === lifeId) : undefined;
  const lifeRole: SpeciesKind | undefined =
    lifeRow && isSpeciesKind(lifeRow.kind) ? lifeRow.kind : undefined;
  const lifeMaps = LIFE_MAPS.filter((m) => !!frame?.rasters[m.layer]).map((m) => m.layer);
  const lifeSpecies = SPECIES_KINDS.map((k) => ({
    title: SPECIES_KIND_WORDS[k].plural,
    items: featureData.rows
      .filter((r) => r.kind === k && !!frame?.rasters[rangeLayer(r.id)])
      .sort((a, b) => listLabel(a).localeCompare(listLabel(b)))
      .map((r): LifeChoice => ({ layer: rangeLayer(r.id), text: speciesChoice(r) })),
  })).filter((g) => g.items.length > 0);
  // The Civilisations layer: the map and moment shown, what is drawn over it, the places picked.
  const pickedRow = pickedPlace
    ? (featureData.rows.find((r) => r.id === pickedPlace) ?? null)
    : null;
  const civView = view === "civ";
  const civData = useCiv({
    frame: shown,
    rows: featureData.rows,
    ui: civUi,
    active: civView,
    routes: overlays.routes,
    picked: pickedRow,
    years: inputs.stages.civilisations.years,
    sketch,
  });
  // A comparison draws the layer on both halves: each world with its own borders and names.
  const cmpData = useMemo(
    () =>
      compare
        ? {
            before: featureDataOf(compare.before.features, inputs),
            after: featureDataOf(compare.after.features, inputs),
          }
        : null,
    [compare, inputs],
  );
  const civCmp = civView && !!compare;
  const cmpBefore = useCiv({
    frame: civCmp ? compare.before : null,
    rows: cmpData?.before.rows ?? [],
    ui: civUi,
    active: civCmp,
    routes: false,
    picked: null,
    years: inputs.stages.civilisations.years,
  });
  const cmpAfter = useCiv({
    frame: civCmp ? compare.after : null,
    rows: cmpData?.after.rows ?? [],
    ui: civUi,
    active: civCmp,
    routes: false,
    picked: null,
    years: inputs.stages.civilisations.years,
  });
  // On the Life and population maps the places are read under their dots: only the settlements
  // (and the picked place) are drawn.
  const quiet = view === "life" || (civView && civUi.map === "population");
  // A number under the population key that an author can quote (the present only).
  const people = useMemo(
    () => (civView && frame ? (civSummary(frame.features)?.population ?? null) : null),
    [civView, frame],
  );
  const pins = useFeaturePins(session, state, {
    settlements: civData.settlements,
    holy: civView && civUi.map === "religions",
    only: view === "life",
    sketch,
  });
  const pickEvent = useEventPick(state, setView);
  // Playing walks the time control from the first moment to the present, and stops there.
  useEffect(() => {
    if (!civUi.playing) return;
    const t = window.setInterval(() => {
      const at = readCivUi().step;
      if (at >= PRESENT_STEP) setCivUi({ playing: false });
      else setCivUi({ step: at + 1, event: null });
    }, 700);
    return () => window.clearInterval(t);
  }, [civUi.playing]);
  // Picking a species in the chooser turns the globe to its range, and says so when it is small.
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(t);
  }, [toast]);
  const pickLife = (layer: string) => {
    setTools({ lifeLayer: layer });
    const id = speciesOfLayer(layer);
    const r = id ? featureData.rows.find((x) => x.id === id) : undefined;
    const raster = frame?.rasters[layer];
    if (!r || !raster || !frame) return;
    flyOnly(r.position);
    const grid = makeGrid(frame.n);
    const h = frame.rasters["height.v0"];
    const sea = r.props["habitat"] === "sea";
    let inRange = 0;
    let all = 0;
    for (let i = 0; i < grid.count; i++) {
      if (h && h[i]! > seaM === sea) continue;
      all += grid.area[i]!;
      if (raster[i]! > 0) inRange += grid.area[i]!;
    }
    const share = all > 0 ? (100 * inRange) / all : 0;
    if (inRange > 0 && share < 1)
      setToast(`Its range is small: ${share.toFixed(1)}% of the ${sea ? "sea" : "land"}.`);
    else setToast(null);
  };
  // The Plates layer: the timeline's steps, the one shown, and what to draw over the map.
  const tectSteps = snapshotCount(shown);
  const tectLast = Math.max(0, tectSteps - 1);
  // The brush draws the plates as they begin: while it is on in the history, the map shows the start.
  const tectBrush = tools.brushOn && selected === "plates" && view === "plates" && tectSteps > 1;
  const tectAt = tectBrush ? 0 : Math.min(tectStep ?? tectLast, tectLast);
  const tectShown = view === "plates" || selected === "plates";
  // The plate whose row is open in the panel is outlined, while the panel is the one shown. The
  // outline has its own memo: opening a row does not work the boundaries and arrows out again.
  const openPlate = selected === "plates" ? tools.openPlate : null;
  const tectBase = useMemo(
    () => (tectShown ? tectonicsDraw(shown, tectSteps > 1 ? tectAt : null) : undefined),
    [tectShown, shown, tectSteps, tectAt],
  );
  const tectOutline = useMemo(
    () =>
      tectShown && openPlate !== null
        ? plateOutline(shown, tectSteps > 1 ? tectAt : null, openPlate, tectBase?.lines)
        : null,
    [tectShown, shown, tectSteps, tectAt, openPlate, tectBase],
  );
  const tectDraw = useMemo(
    () => (tectBase && tectOutline ? { ...tectBase, outline: tectOutline } : tectBase),
    [tectBase, tectOutline],
  );
  // A click on a plate opens its row in the panel, and a click on the open plate folds it again
  // (not while the brush paints or a point is being set).
  const pickPlate =
    selected === "plates" && tectDraw && !compare
      ? (at: Vec3) => {
          const index = plateAt(shown, tectSteps > 1 ? tectAt : null, at);
          if (index !== null) setTools({ openPlate: index === tools.openPlate ? null : index });
        }
      : undefined;
  const tectTime = view === "plates" && tectSteps > 1;
  const platesOff = !(inputs.stages.plates?.enabled ?? false);
  const onPlates = view === "plates";
  // Looking back in time: the places and rivers are the present world's, so they are not drawn.
  const looksBack = onPlates && tectTime && tectAt < tectLast;
  // At today, with the heights not rebuilt yet: they are still the world before the plates moved the land.
  const oldPlaces = onPlates && tectTime && !looksBack && row("height")?.status === "stale";
  const baseOverlays: Overlays = onPlates
    ? (platesOverlays ?? { ...overlays, rivers: false, features: false })
    : overlays;
  const shownOverlays: Overlays = looksBack
    ? { ...baseOverlays, rivers: false, features: false, routes: false }
    : baseOverlays;
  const overlayAlpha = oldPlaces ? 0.35 : onPlates ? 0.5 : 1;
  const platesKey = useMemo(
    () => ({
      lengthKm: boundaryLengths(shown),
      hotspots: shown?.features.filter((f) => f.kind === "hotspot").length ?? 0,
    }),
    [shown],
  );
  const platesSummary = tectonicsLines(shown)[0] ?? "";
  const openPlateName = useMemo(
    () =>
      openPlate === null
        ? "Plate"
        : (platesOfFrame(shown).find((p) => p.index === openPlate)?.name ?? "Plate"),
    [shown, openPlate],
  );
  useEffect(() => {
    if (!tectPlaying) return;
    const t = window.setInterval(() => {
      setTectStep((k) => {
        const at = Math.min(k ?? tectLast, tectLast);
        if (at >= tectLast) {
          setTectPlaying(false);
          return at;
        }
        return at + 1;
      });
    }, 700);
    return () => window.clearInterval(t);
  }, [tectPlaying, tectLast]);
  // The first time the plates are made with their stage picked, the map shows them.
  const hasPlates = !!shown?.rasters["plates.id"];
  const hadPlates = useRef(hasPlates);
  useEffect(() => {
    if (hasPlates && !hadPlates.current && selected === "plates") setView("plates");
    hadPlates.current = hasPlates;
  }, [hasPlates]);
  const allChoices = layerChoices(world, stages, platesOff);
  const choices = moonId ? moonChoices(allChoices) : allChoices;
  const monthsReady = !!frame?.rasters["climate.temp.01"];
  const monthsOff = monthsReady
    ? null
    : moonId
      ? "Run Heat and cold to see the day and night."
      : "Run Climate to see the months.";

  const run = (id: StageId) => void session.runStage(id);
  const edit = (label: string, fn: Parameters<WizardSession["edit"]>[1], key?: string) =>
    void session.edit(label, fn, key);

  useShortcut("world.view", () => setMode((m) => (m === "globe" ? "flat" : "globe")));
  // On the Civilisations layer the same keys step the time control, one moment back or on.
  const stepTime = (by: 1 | -1) =>
    setCivUi({
      step: Math.max(0, Math.min(PRESENT_STEP, readCivUi().step + by)),
      event: null,
      playing: false,
    });
  const stepTect = (by: 1 | -1) => {
    setTectPlaying(false);
    setTectStep(Math.max(0, Math.min(tectLast, tectAt + by)));
  };
  useShortcut("world.prevMonth", () =>
    moonId
      ? false
      : civView
        ? stepTime(-1)
        : tectTime
          ? stepTect(-1)
          : monthsReady
            ? setMonth((m) => stepMonth(m, -1))
            : false,
  );
  useShortcut("world.nextMonth", () =>
    moonId
      ? false
      : civView
        ? stepTime(1)
        : tectTime
          ? stepTect(1)
          : monthsReady
            ? setMonth((m) => stepMonth(m, 1))
            : false,
  );
  useShortcut("world.run", () => {
    if (level === "system" || !selectedRow?.built || working) return false;
    void session.runChain(selectedRow.id);
  });
  useShortcut("world.undo", () => void session.undo());
  useShortcut("world.redo", () => void session.redo());

  // The travel tool, the story statements and the regions, on the surface.
  useEffect(() => {
    resetStoryUi();
    resetRegionUi();
  }, []);
  const storyUi = useStoryUi();
  const regionUiState = useRegionUi();
  const surfaceWorld = useMemo(
    () => (frame ? travelWorldOfSurface(frame, inputs) : null),
    // The places read names and the author's own places; the costs read only the frame.
    [
      frame,
      inputs.featureMeta,
      inputs.userFeatures,
      inputs.planet.seaLevelM,
      inputs.planet.radiusEarth,
    ],
  );
  const story = useStory(surfaceWorld, inputs.story, storyUi, tool === "travel");
  // A new route, or "Show the way", turns the map to it.
  useFitRoute(story.shown.route, story.fitKey);
  const radiusKm = 6371 * inputs.planet.radiusEarth;
  const travelDraw = useMemo<TravelDraw>(() => {
    const d = regionUiState.draft;
    const size = d ? { province: 200, kingdom: 500, realm: 1000 }[d.size] : 0;
    return {
      ...NO_TRAVEL,
      ...story.shown,
      regions: inputs.regions.map((r) => ({
        id: r.id,
        name: r.name,
        ring: regionOutline(r, radiusKm),
        selected: tool === "regions",
      })),
      draft: d ? regionOutline({ centre: d.centre, widthKm: size }, radiusKm) : null,
    };
  }, [story.shown, inputs.regions, regionUiState.draft, radiusKm, tool]);
  const picking = tool === "travel" ? storyUi.picking : null;
  const placing = audit?.picking ? (audit.waiting[0] ?? null) : null;
  const mapPick = useMemo(
    () =>
      placing
        ? {
            on: true,
            label: `Tap the map to put ${placing.name}`,
            onCancel: () => audit?.setPicking(false),
            onPick: (at: Vec3) => audit?.placeNext(at),
          }
        : picking && surfaceWorld
          ? {
              on: true,
              label: `Tap the map to set ${picking === "a" ? "From" : "To"}`,
              onCancel: () => {
                setStoryUi({ picking: null });
                focusPickButton(picking);
              },
              onPick: (at: Vec3) => {
                const snapped = snapToShore(surfaceWorld, at, storyUi.mode);
                setStoryUi({
                  [picking]: refAt(
                    surfaceWorld,
                    snapped.at,
                    0.5 * 6371 * inputs.planet.radiusEarth * makeGrid(frame?.n ?? 32).cellWidth,
                    snapped.moved,
                  ),
                  picking: null,
                  focus: null,
                });
                flashField(picking);
              },
            }
          : tool === "regions" && regionUiState.picking
            ? {
                on: true,
                label: "Tap the map to centre the region",
                onCancel: () => {
                  setRegionUi({ picking: false });
                  focusPickButton("region");
                },
                onPick: (at: Vec3) =>
                  setRegionUi({
                    picking: false,
                    draft: {
                      centre: at,
                      size: regionUiState.draft?.size ?? "kingdom",
                      detail: regionUiState.draft?.detail ?? "normal",
                    },
                  }),
              }
            : undefined,
    [
      placing?.id,
      audit?.picking,
      picking,
      surfaceWorld,
      tool,
      storyUi.mode,
      regionUiState.picking,
      regionUiState.draft,
      frame?.n,
      inputs.planet.radiusEarth,
    ],
  );
  // While the travel tool is open and nothing is being picked, a click on a place sets an end:
  // the first empty one, else To.
  const travelPins = useMemo(() => {
    if (tool !== "travel" || !surfaceWorld || !pins || picking) return pins;
    return {
      ...pins,
      onPick: (id: string | null) => {
        const place = id ? surfaceWorld.places.find((p) => p.id === id) : undefined;
        if (!place) return pins.onPick(id);
        const ref = { id: place.id, label: place.name, position: place.position };
        const end = !storyUi.a ? "a" : "b";
        setStoryUi({ [end]: ref, focus: null });
        flashField(end);
      },
    };
  }, [tool, surfaceWorld, pins, picking, storyUi.a]);
  const areaSummary = useMemo(() => {
    const d = regionUiState.draft;
    if (!d || !frame || tool !== "regions") return null;
    const km = { province: 200, kingdom: 500, realm: 1000 }[d.size];
    return describeArea(frame, inputs, d.centre, km);
  }, [regionUiState.draft, frame, inputs, tool]);
  // A region area picked turns the map to it, so the outline is not a few pixels on the globe.
  const draftRing = travelDraw.draft;
  useEffect(() => {
    if (tool === "regions" && draftRing) fitMap(draftRing);
    // The outline is a new array every render; its place and size are what matter.
  }, [tool, regionUiState.draft?.centre, regionUiState.draft?.size]);
  const editStory = (label: string, fn: (list: Constraint[]) => Constraint[], key?: string) =>
    void session.edit(label, (d) => editConstraints(d, "surface", fn), key);
  const storyTally = tally(story.verdicts.values());
  const cross: CrossRow[] = [
    {
      id: "travel",
      title: "Travel times",
      selected: tool === "travel",
      onClick: () => openTool("travel"),
    },
    {
      id: "story",
      title: "Story constraints",
      selected: tool === "story",
      badge: inputs.story.length
        ? storyTally.fails > 0
          ? `${storyTally.fails} fail`
          : `${storyTally.holds} hold`
        : undefined,
      onClick: () => openTool("story"),
    },
    {
      id: "regions",
      title: "Regions",
      selected: tool === "regions",
      badge: inputs.regions.length ? String(inputs.regions.length) : undefined,
      onClick: () => openTool("regions"),
    },
    {
      id: "lint",
      title: "Checks",
      selected: false,
      action: true,
      badge: audit && audit.run.badge.count > 0 ? String(audit.run.badge.count) : undefined,
      onClick: () => audit?.setOpen(!audit.open),
    },
  ];
  function openTool(t: "travel" | "story" | "regions") {
    setPicked(true);
    setTool(t);
    setStoryUi({ picking: null });
    setRegionUi({ picking: false });
  }

  if (state.phase === "loading") return <Progress label="Opening the world" />;
  if (state.phase === "failed") {
    return (
      <div className="center">
        <Problem
          reason={state.error ?? "The world could not be opened."}
          {...(state.missing ? {} : { onRetry: () => void session.load() })}
        />
        <p>
          <Link to="/worlds">Back to the worlds</Link>
        </p>
      </div>
    );
  }

  // The body the address names is being opened (or put away): nothing else is drawn until it is.
  if (state.body !== moonParam) {
    return <Progress label={moonParam ? "Opening the moon" : "Opening the world"} />;
  }

  if (level === "region" && regionById(inputs, regionId)) {
    return (
      <RegionScreen
        key={regionId}
        session={session}
        state={state}
        regionId={regionId}
        markers={markers}
        onSurface={() => setParams({})}
        onSystem={() => setLevel("system")}
        onSpace={() => setLevel("space")}
        onOpenSite={(placeId, name) => openSiteOf(placeId, regionId, name)}
        onOpenCard={() => {
          pick("planet");
          setParams({});
        }}
      />
    );
  }

  if (level === "site" && siteById(inputs, siteId)) {
    return (
      <SiteScreen
        key={siteId}
        session={session}
        state={state}
        siteId={siteId}
        onSurface={() => setParams({})}
        onRegion={openRegion}
        onSystem={() => setLevel("system")}
        onSpace={() => setLevel("space")}
        onOpenCard={() => {
          pick("planet");
          setParams({});
        }}
      />
    );
  }

  if (level === "space") {
    return (
      <SpaceScreen
        session={session}
        state={state}
        onSystem={() => setLevel("system")}
        onSurface={() => setLevel("surface")}
        onOpenCard={() => {
          pick("planet");
          setLevel("surface");
        }}
        onOpenSky={() => setParams({ level: "system", view: "sky" })}
        onOpenStarSystem={(id) => setParams({ level: "system", star: id })}
      />
    );
  }

  if (level === "system") {
    return (
      <SystemScreen
        key={`${params.get("stage") ?? ""}:${params.get("ref") ?? ""}:${params.get("star") ?? ""}`}
        session={session}
        state={state}
        starId={params.get("star")}
        startSky={params.get("view") === "sky"}
        startStage={params.get("stage")}
        startRef={params.get("ref")}
        onSurface={() => setLevel("surface")}
        onOpenMoon={(id) => session.makeMoonWorld(id).then((ok) => ok && setParams({ moon: id }))}
        onSpace={() => {
          // Back from another star's system: the Neighbourhood, with that star still picked.
          const star = params.get("star");
          if (star) setParams({ level: "space", stage: "stars", star });
          else setLevel("space");
        }}
        onEditSky={() => setParams({ level: "space", stage: "sky" })}
        onOpenCard={() => {
          pick("planet");
          setLevel("surface");
        }}
      />
    );
  }

  const fresh = !stages.some((s) => s.built && s.hasOutputs);
  const stale = staleCount(stages);
  const Controls =
    tool || selected === "planet" ? null : (moonId ? MOON_CONTROLS : CONTROLS)[selected];
  const ctx = {
    session,
    state,
    view,
    month,
    selected: tool ? ("planet" as const) : selected,
    setView,
    phone,
    openSite: (placeId: string) => openSiteOf(placeId),
  };
  // Brushes, the quick start, import and the rest are for a planet's surface this round.
  const extensions = moonId ? [] : wizardExtensions();
  const maps = makeMapsState(state);

  async function reroll() {
    if (hasManualWork(inputs)) {
      const ok = await dialogs.confirm({
        title: "Roll a new seed?",
        body: "Your manual edits and locked regions would be thrown away with the old world.",
        action: "Roll a new seed",
        danger: true,
      });
      if (!ok) return;
    }
    await session.rerollSeed();
  }

  const givenStages = new Map(
    (inputs.adopt?.given ?? []).flatMap((g) =>
      g.level === "surface" ? [[g.where, g.how] as const] : [],
    ),
  );
  const pipeline = (
    <PipelinePanel
      stages={stages}
      selected={tool ? null : selected}
      busy={working}
      phone={phone}
      onSelect={pick}
      onPlanet={() => pick("planet")}
      cardLabel={moonId ? "Moon card" : "Planet card"}
      cross={moonId ? [] : cross}
      platesOff={platesOff}
      given={givenStages}
      card={
        inputs.adopt ? (
          <BroughtCard
            inputs={inputs}
            onShowStage={(g) => {
              if (g.level === "system")
                setParams({ level: "system", stage: g.where === "card" ? "card" : g.where });
              else if (g.where === "card") pick("planet");
              else pick(g.where as StageId);
            }}
            onShowPlace={(at) => fitMap([at])}
          />
        ) : undefined
      }
      onToggleLock={(s) => void session.toggleLock(s)}
    />
  );

  // ---- The Run bar. On a wide screen it is a column under the pipeline; on a phone, one row. ----
  // Stages above the picked one that are out of date: running the picked one alone would leave it
  // out of date, so the primary button runs them first (Run Climate → Erosion (3)).
  const chain = selectedRow?.built ? staleChain(stages, selectedRow.id) : [];
  const runTitle = selectedRow?.built
    ? chain.length > 0
      ? chainLabel(chain, selectedRow)
      : `Run ${selectedRow.title}`
    : null;
  const canRun = !!selectedRow?.built && !working && !selectedRow.locked;
  // The picked stage is itself out of date: running it is the next step, not everything after it.
  const selfStale = selectedRow?.status === "stale";
  const rerun = (
    <button
      type="button"
      className={stale > 0 && chain.length === 0 && !selfStale ? "primary" : ""}
      disabled={working || stale === 0}
      onClick={() => void session.rerunDownstream()}
    >
      Run what&rsquo;s out of date{stale > 0 ? ` (${stale})` : ""}
    </button>
  );
  const runOne = selectedRow?.built && (
    <button
      type="button"
      className={stale === 0 || chain.length > 0 || selfStale ? "primary" : ""}
      disabled={working || selectedRow.locked}
      title={selectedRow.locked ? "Unlock the stage to run it." : undefined}
      onClick={() => void session.runChain(selectedRow.id)}
    >
      {runTitle}
    </button>
  );
  // "Run this stage only" uses the old results of what it reads: there are none where one of those
  // was never run.
  const onlyTitle =
    chain.length > 0 && selectedRow && chain.every((r) => r.hasOutputs)
      ? `Run ${selectedRow.title} only`
      : null;
  const onlyHint = `uses the old ${chain.map((r) => r.title).join(" and ")}`;
  const runOnly = onlyTitle && (
    <button
      type="button"
      className="ww-only"
      disabled={working || !canRun}
      title={`Runs ${selectedRow!.title} alone, ${onlyHint}.`}
      onClick={() => run(selectedRow!.id)}
    >
      {onlyTitle} <span>({onlyHint})</span>
    </button>
  );
  const compareButtons = (
    <>
      <button type="button" onClick={() => void session.cancelCompare()}>
        Cancel
      </button>
      <button type="button" className="primary" onClick={() => void session.confirmCompare()}>
        Confirm
      </button>
    </>
  );
  const buildButton = (
    <button type="button" disabled={working} onClick={() => void session.runAll()}>
      Build from seed {inputs.seed}
    </button>
  );
  const busyLine = busy && (
    <div className="ww-busy" role="status">
      <progress value={busy.fraction} max={1} aria-label={busy.label} />
      <span>{busy.label}</span>
      <button type="button" className="ww-ghost" onClick={() => session.cancel()}>
        Cancel
      </button>
    </div>
  );

  let actionButtons: React.ReactNode;
  if (compare) actionButtons = wide ? null : compareButtons;
  else if (fresh) {
    // An empty world: everything in one go, or the picked stage alone (with what it reads).
    actionButtons = (
      <>
        {buildButton}
        {selectedRow?.built && (
          <button
            type="button"
            className="primary ww-run-first"
            disabled={working || selectedRow.locked}
            title={selectedRow.locked ? "Unlock the stage to run it." : undefined}
            onClick={() => void session.runChain(selectedRow.id)}
          >
            {runTitle}
          </button>
        )}
      </>
    );
  } else if (phone) {
    const primary = chain.length > 0 ? runOne : stale > 0 ? rerun : runOne || rerun;
    actionButtons = (
      <>
        {primary}
        <Menu label="More" direction="up" className="ww-more">
          {(close) => (
            <>
              {onlyTitle ? (
                <button
                  type="button"
                  role="menuitem"
                  disabled={!canRun}
                  title={`Uses the old ${chain.map((r) => r.title).join(" and ")}.`}
                  onClick={() => {
                    close();
                    run(selectedRow!.id);
                  }}
                >
                  {onlyTitle} ({onlyHint})
                </button>
              ) : (
                chain.length === 0 &&
                stale > 0 &&
                runOne && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canRun}
                    onClick={() => {
                      close();
                      run(selectedRow!.id);
                    }}
                  >
                    {runTitle}
                  </button>
                )
              )}
              {primary !== rerun && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={working || stale === 0}
                  onClick={() => {
                    close();
                    void session.rerunDownstream();
                  }}
                >
                  Run what&rsquo;s out of date{stale > 0 ? ` (${stale})` : ""}
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                disabled={working}
                onClick={() => {
                  close();
                  void session.runEverything();
                }}
              >
                Run everything
              </button>
              {!moonId && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={!maps.ready || working}
                  title={maps.title}
                  onClick={() => {
                    close();
                    openMakeMaps();
                  }}
                >
                  Make maps…
                </button>
              )}
            </>
          )}
        </Menu>
      </>
    );
  } else {
    actionButtons = (
      <>
        {runOne}
        {runOnly}
        {rerun}
        <button type="button" disabled={working} onClick={() => void session.runEverything()}>
          Run everything
        </button>
      </>
    );
  }
  const sheets = phone
    ? extensions.map((x) => <Fragment key={x.id}>{x.sheet?.(ctx)}</Fragment>)
    : null;
  const showActions = !!busy || !!actionButtons || phone;
  const actions = showActions && (
    <div className="ww-actions" role="group" aria-label="Run">
      {busyLine}
      {sheets}
      {actionButtons}
    </div>
  );

  const HISTORY_WHY =
    "Places and rivers are from today's world, so they are hidden while you look back in time.";
  const overlayItems = (moonId ? MOON_OVERLAYS : OVERLAYS).map((k) => {
    const gone = looksBack && (k === "rivers" || k === "features" || k === "routes");
    return {
      id: k,
      text: OVERLAY_NAMES[k],
      on: baseOverlays[k],
      ...(gone ? { ariaDisabled: true, title: HISTORY_WHY } : {}),
      onClick: () => {
        if (gone) return;
        if (onPlates) setPlatesOverlays({ ...baseOverlays, [k]: !baseOverlays[k] });
        else setOverlays({ ...overlays, [k]: !overlays[k] });
      },
    };
  });

  const showHow = fresh && !picked;
  // The sea-level column matters on Land and sea and on Heights. On a phone it takes room the
  // other stages need, so there it gives way to a button.
  const seaShown =
    !moonId && (!phone || selected === "crust" || selected === "height") && view !== "plates";

  const tectBar = tectTime ? (
    <TectonicsBar
      step={tectAt}
      steps={tectSteps}
      spanMyr={inputs.stages.plates?.spanMyr ?? 100}
      onChange={(k) => {
        setTectPlaying(false);
        setTectStep(k);
      }}
      playing={tectPlaying}
      playDisabled={tectBrush}
      locked={tectBrush}
      onPlay={() => {
        if (!tectPlaying && tectAt >= tectLast) setTectStep(0);
        setTectPlaying((p) => !p);
      }}
    />
  ) : null;
  const moveMyLand = (
    <TectonicsNoHistory
      onMove={() =>
        edit("Tectonics mode", (d) => {
          const p = (d.stages.plates ??= platesSettingsSchema.parse({}));
          p.mode = "forward";
        })
      }
    />
  );

  const tectBarArea = tectTime
    ? tectBar
    : onPlates && !platesOff && shown?.rasters["plates.id"]
      ? moveMyLand
      : null;

  const timeData = civCmp ? cmpAfter : civData;
  const owners = civData.legend.entries.filter((e) => !e.hatch).length;
  const timeBar = (
    <TimeBar
      stops={timeData.stops}
      step={Math.min(civUi.step, timeData.stops.length - 1)}
      onChange={(step) => setCivUi({ step, event: null, playing: false })}
      playing={civUi.playing}
      onPlay={() =>
        setCivUi(
          civUi.playing
            ? { playing: false }
            : { playing: true, ...(civUi.step >= PRESENT_STEP ? { step: 0 } : {}) },
        )
      }
      majors={sketch || compare ? [] : civData.history.filter((e) => e.importance === 3)}
      onPickEvent={pickEvent}
      announce={`${CIV_MAP_TITLES[civUi.map]}, ${civData.legend.when}${
        civUi.map === "population" || sketch ? "" : `: ${owners} ${civUi.map}`
      }`}
    />
  );

  return (
    <div
      className="ww"
      ref={root}
      data-resolution={frame?.n ?? 0}
      data-layout={layout}
      data-sketch={sketch ? "" : undefined}
    >
      <div className="ww-page">
        <header className="ww-head">
          {phone ? (
            <div className="ww-head-links">
              <Link to="/worlds" className="ww-back">
                &lsaquo; Worlds
              </Link>
              <button
                type="button"
                className="ww-back ww-back-btn"
                onClick={() => setLevel("space")}
              >
                Space &rsaquo;
              </button>
              <button
                type="button"
                className="ww-back ww-back-btn"
                onClick={() => setLevel("system")}
              >
                System &rsaquo;
              </button>
            </div>
          ) : (
            <nav className="ww-crumbs" aria-label="Where you are">
              <ol>
                <li>
                  <button
                    type="button"
                    className="ww-crumb"
                    title="Open the space level: the galaxy, the stars round home and the planes"
                    onClick={() => setLevel("space")}
                  >
                    Space
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="ww-crumb"
                    title="Open the solar system this world belongs to"
                    onClick={() => setLevel("system")}
                  >
                    System
                  </button>
                </li>
                <li>
                  <BodySwitcher
                    state={state}
                    onPick={(id) => setParams(id ? { moon: id } : {})}
                    onCard={() => pick("planet")}
                  />
                </li>
                <li>
                  <b aria-current="page">Surface</b>
                </li>
              </ol>
            </nav>
          )}
          <div className="ww-title">
            {moonId ? (
              <h1 className="ww-name ww-name-fixed" data-testid="moon-name">
                {inputs.name}
              </h1>
            ) : (
              <NameField name={state.name} onCommit={(n) => void session.rename(n)} />
            )}
            <div className="ww-head-row">
              {phone && (
                <BodySwitcher
                  label="Switch body"
                  state={state}
                  onPick={(id) => setParams(id ? { moon: id } : {})}
                  onCard={() => pick("planet")}
                />
              )}
              <div className="ww-seed">
                <span>
                  Seed <b>{inputs.seed}</b>
                </span>
                <button
                  type="button"
                  className="ww-icon ww-roll"
                  aria-label="Random seed: roll a new seed"
                  title="Roll a new seed: every stage that is not locked is made again"
                  disabled={working}
                  onClick={() => void reroll()}
                >
                  <Icon icon={Dices} size="md" />
                  {phone && <span>Random</span>}
                </button>
                {!moonId && (
                  <button
                    type="button"
                    className={phone ? "ww-icon" : "ww-ghost ww-browse-seeds"}
                    aria-label="Browse seeds…"
                    title="Browse seeds"
                    disabled={working}
                    onClick={() => setTools({ browsing: true })}
                  >
                    {phone ? <Icon icon={LayoutGrid} size="md" /> : "Browse seeds…"}
                  </button>
                )}
                {!phone && (
                  <button
                    type="button"
                    className="ww-ghost ww-planet-header"
                    title={moonId ? "Open the moon card" : "Open the planet card"}
                    onClick={() => pick("planet")}
                  >
                    {moonId ? "Moon card" : "Planet card"}
                  </button>
                )}
                {moonId ? null : phone ? (
                  <MakeMapsDialog session={session} state={state} />
                ) : (
                  <MakeMaps session={session} state={state} />
                )}
              </div>
              <div className="ww-undo">
                <button
                  type="button"
                  className="ww-icon"
                  aria-label="Undo"
                  title={
                    state.canUndo
                      ? `Undo${state.undoLabel ? `: ${state.undoLabel}` : ""} (Ctrl+Z)`
                      : "Nothing to undo since you opened this world"
                  }
                  disabled={!state.canUndo || working}
                  onClick={() => void session.undo()}
                >
                  <Icon icon={Undo2} size="sm" />
                </button>
                <button
                  type="button"
                  className="ww-icon"
                  aria-label="Redo"
                  title="Redo (Ctrl+Shift+Z)"
                  disabled={!state.canRedo || working}
                  onClick={() => void session.redo()}
                >
                  <Icon icon={Redo2} size="sm" />
                </button>
              </div>
              {!phone && !moonId && <LintBadge surface />}
            </div>
            <SaveLine session={session} />
          </div>
        </header>

        <div className="ww-body">
          <div className="ww-left">{!phone && pipeline}</div>
          {wide && actions}

          <section className="ww-center" aria-label="Map">
            <WaitingBanner built={!!frame} />
            {/* With a marker set the author's places are icons in a ring, told in the map's own key. */}
            <MapKey
              has={
                !!frame &&
                !markers.draw &&
                inputs.userFeatures.some((u) => u.props.adopted === true)
              }
            />
            <div className="ww-toolbar" role="toolbar" aria-label="Map tools">
              <LayerSwitcher choices={choices} value={view} onChange={setView} />
              <div className="ww-toolbar-row">
                <Seg
                  label="Projection"
                  items={(["globe", "flat"] as const).map((m) => ({
                    id: m,
                    text: m === "globe" ? "Globe" : "Flat",
                    on: mode === m,
                    onClick: () => setMode(m),
                  }))}
                />
                {phone ? (
                  <Menu label="Overlays" direction="down" className="ww-overlay-menu">
                    {(close) => (
                      <>
                        <Seg label="Overlays" className="ww-seg is-stack" items={overlayItems} />
                        <MarkersRow m={markers} off={!shownOverlays.features} close={close} />
                      </>
                    )}
                  </Menu>
                ) : (
                  <>
                    <Seg label="Overlays" items={overlayItems} />
                    <MarkersControl m={markers} off={!shownOverlays.features} phone={false} />
                  </>
                )}
                {/* Extension point: other parts of the wizard add their tools here. */}
                <div className="ww-toolbar-slot" data-slot="toolbar">
                  {extensions.map((x) => (
                    <span key={x.id}>{x.toolbar?.(ctx)}</span>
                  ))}
                </div>
              </div>
            </div>

            {phone && <MarkersSheet m={markers} />}
            {phone && !moonId && <MapCornerBadge />}
            <MapView
              markerSet={markers.draw}
              onPlacesSeen={setPlacesSeen}
              frame={shown}
              compare={compare ? { before: compare.before, after: compare.after } : null}
              show={show}
              seaM={seaM}
              view={view}
              month={month}
              resource={resource}
              life={{ layer: lifeLayer, role: lifeRole }}
              civView={compare ? undefined : civData.options}
              civ={compare ? undefined : civData.draw}
              civPair={
                civCmp
                  ? {
                      before: { view: cmpBefore.options, draw: cmpBefore.draw },
                      after: { view: cmpAfter.options, draw: cmpAfter.draw },
                    }
                  : undefined
              }
              quiet={quiet}
              seaRoom={seaShown}
              mode={mode}
              overlays={
                frame || shownOverlays.graticule
                  ? shownOverlays
                  : { ...shownOverlays, graticule: true }
              }
              overlayAlpha={overlayAlpha}
              describedBy={view === "plates" && platesSummary ? "ww-plates-summary" : undefined}
              meta={{}}
              paint={paint}
              lockMask={lockMask}
              pins={travelPins}
              travel={travelDraw}
              pick={mapPick}
              tectonics={tectDraw}
              onGround={pickPlate}
              tectonicStep={tectTime ? tectAt : undefined}
            >
              {!compare && frame && view === "plates" && frame.rasters["plates.id"] && (
                <>
                  <span
                    className="ww-tag ww-tag-plates"
                    data-testid="plates-tag"
                    data-occupies
                    aria-live="polite"
                  >
                    {tectSteps <= 1
                      ? "Fitted to your land: nothing moved"
                      : tectBrush
                        ? "Start: you are drawing the plates as they begin"
                        : tectAt >= tectLast
                          ? oldPlaces
                            ? "Today: run what's out of date to rebuild places and rivers on the moved land"
                            : "Today"
                          : stepWords(tectAt, tectSteps, inputs.stages.plates?.spanMyr ?? 100)}
                  </span>
                  <p id="ww-plates-summary" className="ww-sr">
                    {platesSummary}
                  </p>
                  {selected === "plates" && <PlateChip plate={openPlate} name={openPlateName} />}
                </>
              )}
              {!compare && frame && (
                <Legend
                  view={view}
                  seaM={seaM}
                  month={month}
                  resource={resource}
                  life={{
                    layer: lifeLayer,
                    name: lifeRow ? listLabel(lifeRow) : undefined,
                    role: lifeRole,
                  }}
                  civ={{
                    map: civUi.map,
                    ...civData.legend,
                    ...(civUi.map === "population" &&
                    civUi.step === PRESENT_STEP &&
                    !sketch &&
                    people !== null
                      ? { total: `About ${peopleText(people)} people` }
                      : {}),
                  }}
                  plates={platesKey}
                  airless={airless}
                  places={
                    markers.draw && shownOverlays.features
                      ? { draw: markers.draw, seen: placesSeen }
                      : undefined
                  }
                  afterErosion={!!shown?.rasters["erosion.height"]}
                  sketch={sketch && (civView || (view === "life" && !!lifeId))}
                  onPickEntry={(id) => {
                    const r = featureData.rows.find((x) => x.id === id);
                    if (r) flyTo(r.id, r.position);
                  }}
                />
              )}
              {!compare && frame && civView && (
                <CivMapPick value={civUi.map} onChange={(map) => setCivUi({ map })} />
              )}
              {!compare && frame && view === "life" && (
                <LifePick
                  value={lifeLayer}
                  onChange={pickLife}
                  maps={lifeMaps}
                  species={lifeSpecies}
                />
              )}
              {!compare && frame && view === "resources" && (
                <ResourcePick
                  value={resource}
                  onChange={setResource}
                  has={(r) => !!frame.rasters[`resources.${r}`]}
                />
              )}
              {seaShown ? (
                <SeaHandle
                  value={seaM}
                  onLive={(m) => session.setLiveSea(m)}
                  onCommit={(m) => void session.commitSea(m)}
                />
              ) : (
                phone &&
                !moonId &&
                view !== "plates" && (
                  <SeaButton
                    value={seaM}
                    onLive={(m) => session.setLiveSea(m)}
                    onCommit={(m) => void session.commitSea(m)}
                  />
                )
              )}
              {toast && (
                <p className="ww-toast" role="status" data-nodrag data-occupies>
                  {toast}
                </p>
              )}
              {compare && (
                <span className="ww-tag">
                  {compare.sketch
                    ? "After is a sketch: the full history follows"
                    : "Preview, coarse"}
                </span>
              )}
              {fresh && !working && !tools.quickDismissed && !moonId && (
                <QuickStart session={session} state={state} />
              )}
              {fresh && !working && moonId && (
                <div className="ww-empty" data-nodrag>
                  <p>
                    <b>A moon not built yet.</b> Build its surface in one go and then change what
                    you like.
                  </p>
                </div>
              )}
              {fresh && !working && !moonId && tools.quickDismissed && (
                <div className="ww-empty" data-nodrag>
                  <p>
                    <b>An empty world.</b> Build it in one go and then change what you like, or run
                    the stages one at a time.
                  </p>
                </div>
              )}
              {refining && (
                <div className="ww-refine" data-nodrag role="status">
                  <progress value={refining.fraction} max={1} aria-label="Full resolution" />
                  <span>Full resolution {Math.round(refining.fraction * 100)}%</span>
                  <button type="button" className="ww-ghost" onClick={() => session.cancel()}>
                    Cancel
                  </button>
                </div>
              )}
            </MapView>

            {compare && (
              <section className="ww-compare" aria-label="Before and after">
                <h3>
                  Before and after:{" "}
                  {compare.batch
                    ? `${compare.batch.parts.length} stages made again`
                    : row(compare.stage)?.title}
                </h3>
                {compare.words.nothing ? (
                  <p>Nothing changed: the same settings make the same world.</p>
                ) : (
                  <ul>
                    {compare.words.lines.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                )}
                {compare.sketch && !compare.words.nothing && (
                  <p className="ww-hint">
                    The counts are from a quick sketch of the new world. The full history is worked
                    out once you keep it.
                  </p>
                )}
                {compare.batch && compare.batch.parts.some((p) => p.details.length > 0) && (
                  <details className="ww-compare-details">
                    <summary>Details</summary>
                    <ul>
                      {compare.batch.parts
                        .filter((p) => p.details.length > 0)
                        .map((p) => (
                          <li key={p.stage}>
                            <b>{p.title}:</b> {p.details.join(" ")}
                          </li>
                        ))}
                    </ul>
                  </details>
                )}
                <div className="ww-compare-actions">
                  <Seg
                    label="Show"
                    items={(["before", "split", "after"] as const).map((k) => ({
                      id: k,
                      text: k === "before" ? "Before" : k === "after" ? "After" : "Split",
                      on: show === k,
                      onClick: () => setShow(k),
                    }))}
                  />
                  {wide && <div className="ww-compare-choose">{compareButtons}</div>}
                </div>
              </section>
            )}

            {phone && civView && timeBar}
            {phone && onPlates && tectBarArea}
            {phone && pipeline}

            {onPlates ? (
              phone ? null : (
                tectBarArea
              )
            ) : civView ? (
              !phone && timeBar
            ) : moonId ? (
              // Only the Heat and cold layer has a time of day to choose.
              view === "temperature" ? (
                <DayBar value={month} onChange={setMonth} disabled={monthsOff} />
              ) : null
            ) : (
              <MonthBar
                value={month}
                onChange={(m) => {
                  setPlaying(false);
                  setMonth(m);
                }}
                playing={playing}
                onPlay={() => setPlaying((p) => !p)}
                disabled={monthsOff}
              />
            )}
            <div className="ww-sr" aria-live="polite" role="status">
              {said.map((m) => (
                <p key={m.id}>{m.text}</p>
              ))}
              {month !== 0 && !moonId && <p>Showing {monthLabel(month, true)}.</p>}
              {month !== 0 && moonId && <p>Showing {month === 1 ? "noon" : "midnight"}.</p>}
            </div>
          </section>

          <div className="ww-right" data-folded={foldRight ? "" : undefined}>
            {/* Only drawn when the controls sit under the map (a middle width): it folds them away. */}
            <button
              type="button"
              className="ww-right-fold"
              aria-expanded={!foldRight}
              onClick={() => setFoldRight((f) => !f)}
            >
              <span>
                {tool
                  ? { travel: "Travel times", story: "Story constraints", regions: "Regions" }[tool]
                  : selected === "planet"
                    ? "Planet card"
                    : selectedRow
                      ? `${selectedRow.number}. ${selectedRow.title}`
                      : "Controls"}
              </span>
              <Icon icon={ChevronDown} size="sm" />
            </button>
            {tool === "travel" ? (
              <TravelPanel
                ui={storyUi}
                places={surfaceWorld?.places ?? []}
                result={story.tool}
                seasons={story.seasons}
                onRegionNear={(centre) => {
                  openTool("regions");
                  setRegionUi({
                    draft: { centre, size: "kingdom", detail: "normal" },
                    picking: false,
                  });
                }}
                ready={!!surfaceWorld}
                onAddStatement={(a, b, days) => {
                  const id = newConstraintId(inputs.story);
                  editStory("Add a story statement", (list) => [
                    ...list,
                    {
                      id,
                      kind: "travel",
                      from: a,
                      to: b,
                      mode: storyUi.mode,
                      season: storyUi.season,
                      cmp: "about",
                      days,
                    },
                  ]);
                  setStoryUi({ open: id, focus: id });
                  openTool("story");
                }}
              />
            ) : tool === "story" ? (
              <StoryPanel
                level="surface"
                constraints={inputs.story}
                world={surfaceWorld}
                places={surfaceWorld?.places ?? []}
                verdicts={story.verdicts}
                detail={story.detail}
                ui={storyUi}
                edit={editStory}
              />
            ) : tool === "regions" ? (
              <RegionsPanel
                regions={inputs.regions}
                places={surfaceWorld?.places ?? []}
                ui={regionUiState}
                area={areaSummary}
                ready={!!surfaceWorld && !!frame?.rasters["climate.temp.mean"]}
                onOpen={openRegion}
                onCreate={(centre, km, n) => {
                  let id = "";
                  void session
                    .edit("Open a region", (d) => void (id = addRegionIn(d, centre, km, n).id))
                    .then(() => openRegion(id));
                }}
                onRemove={(id) =>
                  void session.edit("Remove a region", (d) => removeRegionIn(d, id))
                }
              />
            ) : showHow && selected !== "planet" ? (
              <HowItWorks seed={inputs.seed} />
            ) : selected === "planet" && surface ? (
              <MoonCard surface={surface} onOpenSystem={() => setLevel("system")} />
            ) : selected === "planet" ? (
              <section className="ww-controls" aria-labelledby="ww-ctl-h">
                <h2 id="ww-ctl-h" ref={heading} tabIndex={-1}>
                  Planet card
                </h2>
                <p className="ww-hint">
                  The physical values of this world. Both this screen and the solar system map read
                  them.
                </p>
                <PlanetCard inputs={inputs} edit={edit} openSystem={() => setLevel("system")} />
              </section>
            ) : (
              selectedRow && (
                <section className="ww-controls" aria-labelledby="ww-ctl-h">
                  <h2
                    id="ww-ctl-h"
                    ref={heading}
                    tabIndex={-1}
                    className={phone && selectedRow.id === "plates" ? "ww-sr" : undefined}
                  >
                    {selectedRow.number}. {selectedRow.title}
                  </h2>
                  {!moonId && STAGE_SUB[selectedRow.id] && (
                    <p className="ww-sub">{STAGE_SUB[selectedRow.id]}</p>
                  )}
                  <p className="ww-hint">
                    {(moonId ? MOON_STAGE_ABOUT : STAGE_ABOUT)[selectedRow.id]}
                  </p>
                  {selectedRow.status === "stale" && selectedRow.reason && (
                    <p className="ww-stale-note">Out of date. {selectedRow.reason}.</p>
                  )}
                  {Controls && (
                    <Controls
                      inputs={inputs}
                      edit={edit}
                      openPlanet={() => pick("planet")}
                      frame={frame}
                      undo={() => void session.undo()}
                      sketch={sketch}
                      empty={!selectedRow?.hasOutputs}
                      run={() => selectedRow && void session.runChain(selectedRow.id)}
                      remake={() => selectedRow && void session.remake(selectedRow.id)}
                      onUnlock={() => selectedRow && void session.toggleLock(selectedRow.id)}
                    />
                  )}
                  {!moonId && (
                    <Check
                      label="Myth mode (physics limits off)"
                      checked={inputs.mythMode}
                      note="Lets mountains and worlds break the rules of physics. The same switch is on the planet card."
                      onChange={(v) => edit("Myth mode", (d) => void (d.mythMode = v))}
                    />
                  )}
                </section>
              )
            )}
            {/* Extension point: sections other parts of the wizard add under the controls. */}
            <div data-slot="side-panel">
              {extensions.map((x) => (
                <div key={x.id}>{x.sidePanel?.(ctx)}</div>
              ))}
            </div>
          </div>

          {!wide && actions}
        </div>
        {VIEW_IDS.map((_, i) => (
          <LayerKey
            key={i}
            n={i + 1}
            onPress={() => {
              const c = choices[i];
              if (c && !c.disabled) setView(c.id);
            }}
          />
        ))}
      </div>
    </div>
  );
}

function NameField({ name, onCommit }: { name: string; onCommit: (n: string) => void }) {
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  return (
    <h1 className="ww-name">
      <input
        aria-label="World name"
        value={text}
        maxLength={120}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => (text.trim() ? onCommit(text) : setText(name))}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
    </h1>
  );
}

/** The files the wizard made (entries, pictures, maps), which wait among the unsaved changes. */
function FilesWaiting() {
  const { filesMade } = useFeaturesUi();
  const { waiting } = useCounts();
  const words = useWords();
  const n = Math.min(filesMade, waiting);
  if (n <= 0) return null;
  return (
    <Link to="/unpublished" className="ww-files-waiting">
      {n} new {n === 1 ? "file waits" : "files wait"} in {words.title.toLowerCase()}
    </Link>
  );
}

function SaveLine({ session }: { session: WizardSession }) {
  const { save } = useSyncExternalStore(session.subscribe, session.getState);
  return (
    <span className={`ww-save is-${save.state}`} role="status">
      {save.message}
      <FilesWaiting />
      {save.state === "failed" && (
        <button type="button" className="quiet" onClick={() => session.retrySave()}>
          Retry
        </button>
      )}
      {save.state === "stale" && (
        <>
          <button
            type="button"
            className="quiet"
            onClick={() => void session.resolveStale("theirs")}
          >
            Load that version
          </button>
          <button type="button" className="quiet" onClick={() => void session.resolveStale("mine")}>
            Keep mine
          </button>
        </>
      )}
    </span>
  );
}
