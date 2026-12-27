import { findAgain } from "../map/findAgain.ts";
import { inView } from "../glide.ts";
import {
  centreOn,
  extentMiddle,
  initialView,
  makeView,
  measure,
  panBy,
  type Position,
  type Space,
  spinBy,
  switchView,
  turnTo,
} from "@frontier/geo";
import {
  Boxes,
  Group as GroupIcon,
  MapPin,
  Mountain,
  Layers as LayersIcon,
  Paintbrush,
  Palette,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Telescope,
  X,
} from "lucide-react";
import {
  allBiomes,
  biomeById,
  hiddenWithin,
  isLined,
  type MapFeature,
  type MapFile,
  type MapGroup,
  type MapImage,
  type MapLabel,
  type MapLayer,
  type MapStyle,
  type MapTerrain,
  type MapTerrainHint,
  featuresStart,
  featureLocked,
  lockedWithin,
  orderFeature,
  planarSpace,
  reorderFeature,
  withTerrainHints,
  picturesOf,
} from "@frontier/schema";
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { Link, useNavigate } from "../nav.tsx";
import { api, entryUrl, mapImageUrl, mapUrl } from "../api.ts";
import { useDialogs } from "../components/Dialogs.tsx";
import { OfflineCopy } from "../components/OfflineCopy.tsx";
import { DiscoveryPins, OpenDiscovery } from "../components/map/DiscoveryPins.tsx";
import {
  AlongBand,
  askReason,
  ExploreBar,
  ExploreKeys,
  ExplorePanel,
  SpotPins,
} from "../components/map/Explore.tsx";
import type { FindHandle } from "../components/map/FindAreas.tsx";
import type { PathsHandle } from "../components/map/FindPaths.tsx";
import { FeatureEntryDialog } from "../components/map/FeatureEntryDialog.tsx";
import { FeaturePanel } from "../components/map/FeaturePanel.tsx";
import { GhostPins, PlacePanel, usePlace } from "../components/map/PlacePanel.tsx";
import { LayerPanel } from "../components/map/LayerPanel.tsx";
import { ImageFrame } from "../components/map/ImageFrame.tsx";
import { HeatBrush } from "../components/map/HeatBrush.tsx";
import { saveGrid } from "../components/map/HeatFields.tsx";
import { HeatLegend, HeatRead } from "../components/map/HeatLegend.tsx";
import type { KeptField } from "../components/map/SuggestBiomes.tsx";
import { niceRange } from "../map/heat.ts";
import { newItemId } from "../map/viewUrl.ts";
import { gridFile, gridName, keepGrid } from "../map/heatStore.ts";
import { buildHeat } from "../map/heatBuild.ts";
import { HEIGHT_BLANK, heightItem, linkTerrain, paintedTerrain } from "../map/heightPaint.ts";
import { SvgImport, type SvgImporting } from "../components/map/SvgImport.tsx";
import { fitBox, importShapes, layerNameOf, seenThrough } from "../map/svgImport.ts";
import { readSvgShapes } from "../map/svgShapes.ts";
import { coversWhole, drawnImages, imageAt } from "../map/imageLayers.ts";
import { nextWay, useDrawBy } from "../map/drawBy.ts";
import { DEFAULT_REACH, REACH_RANGE } from "../map/magneticTrace.ts";
import { Legend } from "../components/map/Legend.tsx";
import { BiomeKeyList, BiomeLegendCard, BiomeViewOptions } from "../components/map/BiomeLegend.tsx";
import { NamesSection } from "../components/map/NamesSection.tsx";
import { biomeMeaning } from "../components/map/BiomeFields.tsx";
import { BiomePicker } from "../components/map/BiomePicker.tsx";
import type { SuggestHandle, SuggestLegend } from "../components/map/SuggestBiomes.tsx";
import { MapBar } from "../components/map/MapBar.tsx";
import { MapContextMenu, type MapMenu } from "../components/map/MapContextMenu.tsx";
import { type Hovered, MapHover } from "../components/map/MapHover.tsx";
import { FocusBox, MapHints, PickOptions } from "../components/map/MapHints.tsx";
import { MapSetup } from "../components/map/MapSetup.tsx";
import { MapTools } from "../components/map/MapTools.tsx";
import { LabelFrame } from "../components/map/LabelFrame.tsx";
import { DetailGhost } from "../components/map/DetailGhost.tsx";
import { ShapeFrame } from "../components/map/ShapeFrame.tsx";
import {
  PointsOptions,
  DETAIL_SLIDER_ID,
  PointsStrip,
  ShapeSection,
  TurnFlipButtons,
} from "../components/map/ShapeTools.tsx";
import { LayerPicker, SnapControl } from "../components/map/MapOptions.tsx";
import { CentrePanel, MapViewControls, TurnBar } from "../components/map/MapViewControls.tsx";
import { StylesPanel } from "../components/map/StylesPanel.tsx";
import { TimeBar } from "../components/MapTime.tsx";
import { TurnPanel } from "../components/MapTurn.tsx";
import { foldSidebar, openKeySheet, useRefresh } from "../components/Shell.tsx";
import { useFocusMode, useFocusTopRow } from "../map/focusMode.ts";
import { usePageTitle, usePanel, useRightBar, useSheetFloor } from "../components/shell/panels.tsx";
import { IconButton } from "../components/ui/IconButton.tsx";
import { Tip } from "../components/ui/Tip.tsx";
import { useToast } from "../components/ui/Toast.tsx";
import { focusIsFree, shortcutText, useShortcut } from "../keys.ts";
import { askSize } from "../map/askSize.ts";
import { useCurveSetting } from "../map/curveSetting.ts";
import { type MenuTarget, menuTargetOf, type PointerKind } from "../map/gesture.ts";
import { aboveAndBelow } from "../map/layersBeneath.ts";
import { legendOf, paintOf, withStyle } from "../map/mapStyles.ts";
import { asBiomeZones, type BiomeKey, biomeLegend, biomeZones } from "../map/biomes.ts";
import { useBiomeView } from "../map/biomeView.ts";
import { useBiomes } from "../map/useBiomes.ts";
import { useZoneBiome } from "../map/zoneBiome.ts";
import { usePhone } from "../components/Shell.tsx";
import { savePicture } from "../map/savePicture.ts";
import {
  canFinish,
  deleteFeature,
  finishSketch,
  insertPoint,
  placeMarker,
  removePoint,
  removeReason,
  setCurve,
  type Step,
  takeBackPoint,
  type Tool,
} from "../map/tools.ts";
import { folderFor } from "../map/featureEntry.ts";
import { choicesFor, ghostMarker, withProposal } from "../map/place.ts";
import { useSnapSetting, useSnapTargets } from "../map/snap.ts";
import { nearestOnPath } from "../map/joins.ts";
import { useReliefSetting } from "../map/reliefSetting.ts";
import { useNamesSetting } from "../map/namesSetting.ts";
import { useDiscovery } from "../map/useDiscovery.ts";
import { useCanWrite } from "../components/projectContext.ts";
import { sendable, useExplore } from "../map/spots/useExplore.ts";
import type { Spot } from "../map/spots/spots.ts";
import { useMapDraw } from "../map/useMapDraw.ts";
import { useMapFile } from "../map/useMapFile.ts";
import { useMapKeys } from "../map/useMapKeys.ts";
import { useMapStyles } from "../map/useMapStyles.ts";
import { useMapTime, useShownAt } from "../map/useMapTime.ts";
import { openingShown, pointOn, useMapView, useWheelZoom } from "../map/useMapView.ts";
import { usePointer } from "../map/usePointer.ts";
import { shapeAt } from "@frontier/geo";
import {
  addToGroup,
  groupById,
  hiddenMembers,
  membersOf,
  moveGroupTo,
  setGroup,
  takeOut,
  withFeature,
} from "../map/groups.ts";
import { useZoneShapes, ZONE_OP_KEYS, ZONE_OPS } from "../map/useZoneShapes.ts";
import { ZONE_OP_WORDS } from "../map/zoneShapes.ts";
import { ZoneOpIcon } from "../components/map/ZoneOpIcon.tsx";
import {
  kindCounts,
  kindWords,
  likeWays,
  manyShared,
  type PickKind,
  pickedFeatures,
} from "../map/pickMany.ts";
import { useGroupSelection } from "../map/useGroupSelection.ts";
import { useShapeEdit } from "../map/useShapeEdit.ts";
import { presenceOf } from "../map/time.ts";
import { hintsChanged, hintsInUse, restamped } from "../map/terrainHints/hash.ts";
import { projectWork } from "../projectWork.ts";
import { useConnection } from "../sync/connection.ts";
import { type StaleReason, staleReason } from "../map/terrainHints/stale.ts";
import type { Hint } from "../map/terrainHints/tied.ts";
import {
  GroupCard,
  GroupEditor,
  MemberFields,
  PickStrip,
  SeveralPanel,
} from "../components/map/GroupPanel.tsx";
import { queue } from "../sync/queue.ts";
import { Loading } from "../components/ui/Loading.tsx";

/** Find areas, with the worker that looks at the picture, loads when the tool is first chosen. */
const FindAreas = lazy(() => import("../components/map/FindAreas.tsx"));
/** Find paths shares that worker, and loads the same way. */
const FindPaths = lazy(() => import("../components/map/FindPaths.tsx"));
/** The Terrain dialog and the relief it sets up load when they are first wanted. */
const TerrainDialog = lazy(() => import("../components/map/TerrainDialog.tsx"));
const ReliefLayer = lazy(() => import("../components/map/ReliefLayer.tsx"));
/** Suggest biomes works in Find paths' worker, and loads the same way. */
const SuggestBiomes = lazy(() => import("../components/map/SuggestBiomes.tsx"));

/** Kept on the device once the line about the tools is closed (stage 49). */
const TOOLS_TOLD = "frontier.mapToolsTold";

/** The set with the id added, or taken out when it was there. */
const toggled = (set: ReadonlySet<string>, id: string) => {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
};

export function MapPage() {
  const dialogs = useDialogs();
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const refresh = useRefresh();
  const navigate = useNavigate();
  const toast = useToast();

  const [notice, setNotice] = useState<string | null>(null);
  // How tall the notice at the map's foot is, so the hints that also sit there stand above it.
  const noticeObserver = useRef<ResizeObserver | null>(null);
  const noticeRoom = useCallback((el: HTMLDivElement | null) => {
    noticeObserver.current?.disconnect();
    noticeObserver.current = null;
    if (!el) return;
    const frameEl = el.parentElement;
    const observer = new ResizeObserver(() =>
      frameEl?.style.setProperty("--map-notice-room", `${el.offsetHeight}px`),
    );
    observer.observe(el);
    noticeObserver.current = observer;
  }, []);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [shownImages, setShownImages] = useState<Set<string>>(new Set());
  // Editing is for writers: a reader opening `?edit=1` simply reads (stage 31c).
  const canWrite = useCanWrite();
  const [wantsEdit, setEditing] = useState(params.get("edit") === "1");
  const editing = wantsEdit && canWrite;
  // Stage 75: a spark's "Explore it" opens the map in editing with the Marker tool picked.
  const [tool, setTool] = useState<Tool>(() =>
    params.get("edit") === "1" && params.get("tool") === "marker" ? "marker" : "select",
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [vertex, setVertex] = useState<number | null>(null);
  const [sketch, setSketch] = useState<Position[]>([]);
  const [activeLayer, setActiveLayer] = useState("");
  /** The image whose frame is on the map, to place it (stage 48), and it while a drag is on. */
  const [framed, setFramed] = useState<string | null>(null);
  /** The heat map being painted on (stage 57). */
  const [heatPainting, setHeatPainting] = useState<string | null>(null);
  /** Suggest biomes opens on this field when New heat map asks for temperature or rain. */
  const [climateStart, setClimateStart] = useState<"temp" | "rain" | undefined>(undefined);
  /** Shapes from an SVG file being placed (stage 52), and the file picker that starts it. */
  const [svgImport, setSvgImport] = useState<SvgImporting | null>(null);
  const svgPicker = useRef<HTMLInputElement>(null);
  const [placingDraft, setPlacingDraft] = useState<MapImage | null>(null);
  // The first time in editing, a line says where the tools are (stage 49).
  const [toolsTold, setToolsTold] = useState(() => {
    try {
      return localStorage.getItem(TOOLS_TOLD) === "1";
    } catch {
      return true;
    }
  });
  // A selected label as the drag of its frame has it (stage 49).
  const [labelDraft, setLabelDraft] = useState<MapLabel | null>(null);
  // Layers and the selected feature are panels of the side bar, beside the map, not over it.
  const bar = useRightBar();
  // Projections: the panel of the turn's three angles, and marking a box to focus on.
  const [turningWanted, setTurning] = useState(false);
  /** The turn's exact numbers are open (stage 51): a double-click on the compass, or the cog. */
  const [turnExact, setTurnExact] = useState(false);
  const [focusing, setFocusing] = useState(false);
  /** A word over the map that goes by itself, such as why a key did nothing. */
  const [said, setSaid] = useState<string | null>(null);
  const saidTimer = useRef<number | undefined>(undefined);
  const say = (words: string) => {
    window.clearTimeout(saidTimer.current);
    setSaid(words);
    saidTimer.current = window.setTimeout(() => setSaid(null), 4000);
  };
  useEffect(() => () => window.clearTimeout(saidTimer.current), []);
  // The right-click menu: what it acts on and where, and whether it is open. It is off while the
  // last press was a touch or held Shift, so touch has no menu and Shift gives the browser's.
  const [menuAt, setMenuAt] = useState<{ target: MenuTarget; at: Position | null } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuOff, setMenuOff] = useState(
    () => !window.matchMedia("(hover: hover) and (pointer: fine)").matches,
  );
  // New paths and zones curved or not; the kind of pointer that last pressed, for the "+" sizes.
  const [curve, setCurveOn] = useCurveSetting();
  // Points of paths and zones snap to the paths and zones beside them, unless turned off here.
  const [snap, setSnap] = useSnapSetting();
  // What they snap to: with Paths off, a new path neither snaps to nor joins another.
  const [snapTargets, setSnapTargets] = useSnapTargets();
  const joinPaths = snap && snapTargets.paths;
  /** The entry being made for a feature, from its entry list or a generated description. */
  const [makingEntry, setMakingEntry] = useState<{
    feature: string;
    name: string;
    body: string;
  } | null>(null);
  // Place with AI: the proposals on the map, and the one picked in its tab.
  const place = usePlace(id);
  const [pickedGhost, setPickedGhost] = useState<string | null>(null);
  /** Find areas while it is on: it takes the taps, and its clicks are undone before the map's. */
  const findRef = useRef<FindHandle | null>(null);
  const [findSteps, setFindSteps] = useState({ undo: false, redo: false });
  /** Find paths, likewise: it also takes the drag of a route's stop. */
  const pathsRef = useRef<PathsHandle | null>(null);
  /** Suggest biomes, likewise. */
  const suggestRef = useRef<SuggestHandle | null>(null);
  const [suggestLegend, setSuggestLegend] = useState<SuggestLegend | null>(null);
  // Biome zones: the owner's own biomes, how they are shown here, and the biome new zones get.
  const { custom } = useBiomes();
  const [biomeView, setBiomeView] = useBiomeView();
  const [zoneBiome, setZoneBiome] = useZoneBiome();
  const phone = usePhone();
  const focusMode = useFocusMode(phone);
  const focusTopRow = useFocusTopRow(focusMode.on);
  // The terrain in use drawn as relief: a view, remembered on this device.
  const [relief, setRelief] = useReliefSetting();
  // The names of paths and zones written on the map: a view, remembered on this device.
  const [pathNames, setPathNames] = useNamesSetting();
  const [terrainOpen, setTerrainOpen] = useState(false);
  const [pressKind, setPressKind] = useState<PointerKind>(() =>
    window.matchMedia("(pointer: coarse)").matches ? "touch" : "mouse",
  );

  const time = useMapTime(id, params, setNotice);
  const file = useMapFile(id, {
    time,
    setNotice,
    onOpen: () => setSelected(null),
    onLoaded: (loaded) => {
      setActiveLayer(loaded.layers[featuresStart(loaded)]!.id);
      const opening = openingShown(loaded, params);
      setHidden(opening.hidden);
      setShownImages(opening.images);
    },
  });
  const { map, change } = file;
  // What is not drawn: the hidden layers with all that is inside them, and hidden features.
  const layers = map?.layers;
  const hiddenNow = useMemo(() => {
    if (!layers || !map) return hidden;
    // A hidden group hides its members.
    return new Set([...hiddenWithin(layers, hidden), ...hiddenMembers(map, hidden)]);
  }, [layers, hidden, map]);
  const locked = useMemo(() => (layers ? lockedWithin(layers) : new Set<string>()), [layers]);
  /**
   * The selected feature is locked, or in a locked layer: it is shown, but cannot be changed on
   * the map.
   */
  const selectedLocked = !!map?.features.some(
    (f) => f.id === selected && (locked.has(f.layer) || f.locked === true),
  );
  const shown = useShownAt(map, time, { selected, editing, hidden: hiddenNow });
  const { onScreen } = shown;
  // The library's path and zone styles, shared by every open map.
  const { styles, change: changeStyles } = useMapStyles();
  /** Adds styles the library lacks: a biome's usual style, the first time it is used. */
  const addStyles = useCallback(
    (add: MapStyle[]) =>
      void changeStyles((f) => ({
        ...f,
        styles: [...f.styles, ...add.filter((s) => !f.styles.some((x) => x.id === s.id))],
      })),
    [changeStyles],
  );
  const drawBiomes = useMemo(
    () => ({ custom, patterns: biomeView.patterns, soft: biomeView.soft }),
    [custom, biomeView.patterns, biomeView.soft],
  );
  // A group perhaps there at the year shown has a faint name, as its members are faint.
  const { seen: seenTime, year: seenYear } = time;
  const groupOpacity = useCallback(
    (g: MapGroup) => (seenTime && presenceOf(g, seenTime, seenYear ?? 0) === "perhaps" ? 0.45 : 1),
    [seenTime, seenYear],
  );
  const groups = useGroupSelection({
    map,
    mapRef: file.mapRef,
    change,
    editing,
    selected,
    setSelected,
    hiddenNow,
    lockedLayers: locked,
    names: file.names,
    styles,
    say,
    toast,
    undo: file.undo,
    opacityOf: groupOpacity,
  });
  // A picked corner lasts while its shape stays on screen.
  useEffect(() => setVertex(null), [onScreen?.shape]);
  const { view, setView, glideTo, viewRef, size, frame, goLayer, zoom, placeLink, viewLink } =
    useMapView(map, {
      params,
      setParams,
      editing,
      time,
      hidden,
      shownImages,
      onWanted: setSelected,
      // Where a feature is at the year shown: the shape in force then, or its first.
      placeOf: (f) => {
        const drawn = shown.resolved.find((r) => r.feature.id === f.id)?.feature ?? f;
        return drawn.kind === "route" ? [0, 0] : !isLined(drawn) ? drawn.at : drawn.points[0]!;
      },
    }); /** Turn is on (stage 51): only a projection turns beneath a drag. */
  const turning = turningWanted && view?.kind === "projected";
  /** Editing shapes freely (stage 58): the frame, points, turn, size and flip. */
  const titleRef = useRef<(f: MapFeature) => string>(() => "");
  const shapeEdit = useShapeEdit({
    map,
    mapRef: file.mapRef,
    change,
    beginStep: file.beginStep,
    resolved: shown.resolved,
    view,
    size,
    editing,
    tool,
    selected,
    selectedLocked,
    group: groups.dragGroup,
    titleOf: (f) => titleRef.current(f),
    say,
  });
  // On a phone the sheet covers the map: going into points, it steps aside (stage 58).
  const hideSheet = bar.hide;
  useEffect(() => {
    if (phone && shapeEdit.inPoints) hideSheet();
  }, [phone, shapeEdit.inPoints, hideSheet]);
  /** How Path and Zone draw (stages 58, 71): Points, Freehand or Magnetic, each its own. */
  const [drawBy, setDrawBy] = useDrawBy();
  const way = tool === "path" || tool === "zone" ? drawBy[tool] : "points";
  /** How far the magnetic lasso looks for an edge, in screen pixels (stage 71). */
  const [reach, setReach] = useState(DEFAULT_REACH);
  /** The pictures shown, topmost last: what the magnetic lasso reads (stage 71). */
  const tracePictures = useMemo(
    () =>
      map
        ? drawnImages(map, shownImages, hiddenNow)
            .map((d) => d.image)
            .filter((i) => i.paint === undefined && i.heat === undefined)
            .map((image) => ({ image, url: mapImageUrl(image.path, 4096) }))
        : [],
    [map?.images, map?.layers, shownImages, hiddenNow],
  );
  const magneticReason = tracePictures.length > 0 ? null : "Needs an image on the map";
  const finishDrawRef = useRef<() => void>(() => undefined);
  const pointsDraw = useMemo(
    () =>
      shapeEdit.pointsOf
        ? { features: new Set(shapeEdit.pointsOf), picked: shapeEdit.picked }
        : null,
    [shapeEdit.pointsOf, shapeEdit.picked],
  );
  const stopTurning = () => {
    setTurning(false);
    setTurnExact(false);
  };

  // While a handle of an image's frame is dragged, the image is drawn as the drag has it.
  const drawnMap = useMemo(
    () =>
      map && (placingDraft || labelDraft)
        ? {
            ...map,
            images: placingDraft
              ? map.images.map((i) => (i.id === placingDraft.id ? placingDraft : i))
              : map.images,
            features: labelDraft
              ? map.features.map((f) => (f.id === labelDraft.id ? labelDraft : f))
              : map.features,
          }
        : map,
    [map, placingDraft, labelDraft],
  );
  const draw = useMapDraw(drawnMap, {
    ...shown,
    view,
    size,
    hidden: hiddenNow,
    shownImages,
    selected,
    vertex,
    sketch,
    tool,
    editing,
    names: file.names,
    pendingNames: file.pendingNames,
    sets: file.sets,
    curve,
    pressKind,
    styles,
    groups: groups.draw,
    biomes: drawBiomes,
    pathNames,
    points: pointsDraw,
  });
  const { titleOf } = draw;
  titleRef.current = titleOf;
  const discovery = useDiscovery(id, { ...time, setNotice, enabled: canWrite });
  /** The moment the map is seen at, which what the AI proposes must fit. */
  const moment = {
    chronicle: time.timeOn ? time.chronicleId : null,
    year: time.timeOn ? time.year : null,
  };
  const { found, openFound, setOpenFound } = discovery;
  // Exploring: the points of interest along the roads and rivers drawn now, and the places chosen.
  // Asking the AI to explore is a writer's: a demotion while the map is open turns it off.
  const exploring = discovery.exploring && !editing && canWrite;
  const { setExploring } = discovery;
  useEffect(() => {
    if (!canWrite && discovery.exploring) setExploring(false);
  }, [canWrite, discovery.exploring, setExploring]);
  const explore = useExplore({
    id,
    map,
    resolved: shown.resolved,
    hidden: hiddenNow,
    styles,
    titleOf,
    exploring,
    year: moment.year,
    moment,
  });

  /** Sets what a tool's step changes. */
  const apply = (step: Step) => {
    // A zone drawn with a biome chosen is a biome zone: in the Biomes layer, in the biome's look.
    const biome = tool === "zone" ? biomeById(zoneBiome, custom) : null;
    const made = step.map?.features.find(
      (f) =>
        f.id === step.selected && f.kind === "zone" && !map?.features.some((x) => x.id === f.id),
    );
    if (step.map && biome && made) {
      const done = asBiomeZones(step.map, [made.id], biome, styles, null);
      if (done.add) addStyles([done.add]);
      step = { ...step, map: done.map };
    }
    if (step.map) change(step.map);
    if (step.selected !== undefined) setSelected(step.selected);
    if (step.vertex !== undefined) setVertex(step.vertex);
    if (step.sketch) setSketch(step.sketch);
    if (step.tool) setTool(step.tool);
  };
  /** Split with a line, finished by a tap on the line's last point (stage 55). */
  const finishSplitRef = useRef<() => void>(() => undefined);
  const pointer = usePointer({
    ...file,
    ...draw,
    ...shown,
    turning,
    viewRef,
    setView,
    size,
    seenRef: time.seenRef,
    yearRef: time.yearRef,
    editing,
    tool,
    // A feature in a locked layer, chosen in the Layers tab, cannot be dragged.
    selected: selectedLocked ? null : selected,
    sketch,
    activeLayer,
    focusing,
    setFocusing,
    exploring: discovery.exploring && canWrite,
    explore: (position, screen, how) => {
      if (!position || !canWrite) return;
      const done = explore.tapAt(
        position,
        screen,
        { add: how.shift, touch: how.kind === "touch" },
        viewRef.current,
        size,
      );
      if (done) openExplore(done === "along" ? null : position);
    },
    apply,
    frame,
    paused: menuOpen,
    curve,
    onPressKind: setPressKind,
    snap,
    snapTargets,
    group: groups.dragGroup,
    // On a phone, Box and Lasso draw only while Select several is on.
    pickMode: phone && !groups.picking ? "click" : groups.pickMode,
    pickArea: groups.pickArea,
    finishSplit: () => finishSplitRef.current(),
    points: shapeEdit.pointsOf
      ? {
          features: shapeEdit.pointsOf,
          picked: shapeEdit.picked,
          setPicked: shapeEdit.setPicked,
          pull: () => shapeEdit.pullOf(),
          leave: shapeEdit.leavePoints,
          toggle: phone,
        }
      : null,
    enterPoints: (id) => shapeEdit.enterPoints([id]),
    // The frame's pivot is dragged through the map, so a tap on it still reaches the map.
    pivot: shapeEdit.canFrame() ? { at: () => shapeEdit.pivotAt(), set: shapeEdit.setPivot } : null,
    way,
    tracePictures,
    reach,
    finishDraw: () => finishDrawRef.current(),
    pickTap: groups.pickTap,
    haloIds: groups.haloIds,
    find: tool === "paths" ? pathsRef : tool === "biomes" ? suggestRef : findRef,
    tapImage: (position) => {
      const now = file.mapRef.current;
      const hit =
        now && position
          ? imageAt(now, planarSpace(now.space), shownImages, hiddenNow, locked, position)
          : null;
      setFramed(hit?.id ?? null);
      return hit !== null;
    },
  });
  const { box, setBox } = pointer;
  const zoneShapes = useZoneShapes({
    map,
    mapRef: file.mapRef,
    change,
    picked: groups.several.length > 0 ? groups.several : selected ? [selected] : [],
    titleOf: draw.titleOf,
    say,
    toast,
    undo: file.undo,
    pick: groups.pickItems,
    preview: pointer.showPreview,
  });
  /**
   * The zones a line may cut: the picked ones, or the selected one, else every zone drawn now in
   * a layer that is not locked.
   */
  const splitTargets = (): string[] => {
    if (groups.several.length > 0) return groups.several;
    if (selected) return [selected];
    const drawn = new Set(draw.shapes.current.map((s) => s.id));
    return (file.mapRef.current?.features ?? [])
      .filter((f) => f.kind === "zone" && drawn.has(f.id) && !featureLocked(map!, f, locked))
      .map((f) => f.id);
  };
  /** Cuts the zones along the line drawn, and goes back to Select. */
  const finishSplit = () => {
    if (sketch.length >= 2) zoneShapes.split(splitTargets(), sketch as [number, number][]);
    setSketch([]);
    setTool("select");
  };
  finishSplitRef.current = finishSplit;
  useWheelZoom(draw.topCanvas, viewRef, setView, [map === null, draw.glError]);

  /** Copies a link, and says so. */
  const copy = (link: string, what: string) =>
    void navigator.clipboard.writeText(link).then(
      () => toast({ message: `Copied a link to ${what}.` }),
      () => toast({ message: "The link could not be copied." }),
    );
  const copyPlace = (feature: string) => copy(placeLink(feature), "this place");
  const copyView = () => copy(viewLink(), "this view");
  const startEditing = (feature: string | null = null) => {
    if (!canWrite) return;
    setEditing(true);
    setTool("select");
    setSketch([]);
    setSelected(feature);
    // The map gets the room (stage 49): the side bar folds while editing, and the map is fitted
    // to the room it then has, unless a feature is being gone to.
    if (!phone) {
      foldSidebar(true);
      if (!feature) {
        fitSoon.current = true;
        // Where the side bar was folded already, nothing changes size: fit anyway.
        window.setTimeout(() => {
          if (!fitSoon.current) return;
          fitSoon.current = false;
          wholeRef.current();
        }, 300);
      }
    }
  };
  const stopEditing = () => {
    void queue.sendNow(file.key);
    if (!phone) foldSidebar(null);
    setEditing(false);
    setTool("select");
    setSketch([]);
    setSelected(null);
    setFramed(null);
    setHeatPainting(null);
    groups.clearPicks();
  };
  const chooseTool = (next: Tool) => {
    setTool(next);
    setHeatPainting(null);
    if (next !== "select") setFramed(null);
    setSketch([]);
    // Find areas keeps the selection: the chosen areas can be added to the selected zone; Find
    // paths keeps it too, to add the proposed path to the selected one.
    if (next !== "select" && next !== "find" && next !== "paths" && next !== "split") {
      setSelected(null);
    }
    if (next !== "select" && next !== "split") groups.clearPicks();
    // Proposals not placed are only previews: they go with the tool.
    if (next !== "place") {
      place.setGhosts([]);
      setPickedGhost(null);
    }
  };
  /** Deletes the picked point if there is one, else the selected feature: one step to undo. */
  const deleteSelection = () => {
    if (shapeEdit.inPoints) return shapeEdit.removePicked();
    const now = file.mapRef.current;
    if (now && groups.several.length > 0) return groups.deletePicked();
    if (!now || !selected) return;
    if (selectedLocked) return say("It is locked.");
    // A group goes with its members, one step to undo.
    if (groupById(now, selected)) return groups.deletePicked([selected]);
    if (vertex !== null && shown.onScreen) {
      const done = removePoint(now, shown.onScreen, vertex);
      if (done && "reason" in done) say(done.reason);
      else if (done) {
        file.setFeature(done.feature);
        setVertex(null);
      }
      return;
    }
    // A group left with one member is dissolved.
    change(takeOut(deleteFeature(now, selected), []));
    setSelected(null);
  };
  const wholeView = () => map && initialView(planarSpace(map.space), size.width, size.height);
  const whole = () => {
    const to = wholeView();
    if (to) glideTo(to);
  };
  // Fitted once the frame has its new size, after the side bar folds.
  const fitSoon = useRef(false);
  const wholeRef = useRef(whole);
  wholeRef.current = whole;
  useEffect(() => {
    if (!fitSoon.current) return;
    fitSoon.current = false;
    const to = wholeView();
    if (to) setView(to);
  }, [size.width, size.height]);
  // Leaving the page while editing gives the side bar back.
  const editingNow = useRef(editing);
  editingNow.current = editing;
  useEffect(() => () => void (editingNow.current && foldSidebar(null)), []);
  // A feature picked ends placing an image; so does stopping editing (stage 48).
  useEffect(() => {
    if (selected) setFramed(null);
  }, [selected]);
  useEffect(() => {
    if (!editing) setFramed(null);
  }, [editing]);
  useEffect(() => setPlacingDraft(null), [framed]);
  /** Shows an image's frame on the map; one that covers the whole map has none. */
  const placeImage = (id: string | null) => {
    const image = id ? map?.images.find((i) => i.id === id) : null;
    if (id && map && image && coversWhole(planarSpace(map.space), image)) {
      setFramed(null);
      say("It covers the whole map. Use Exact position, or make it smaller there first.");
      return;
    }
    if (id) {
      setSelected(null);
      groups.clearPicks();
      setTool("select");
      setShownImages((s) => (s.has(id) ? s : new Set(s).add(id)));
      // On a phone the sheet goes, to show the frame; the image comes into view if it is off it.
      if (phone) bar.hide();
      if (image && view) {
        const v = makeView(view, size.width, size.height);
        const middle = extentMiddle(image.extent);
        const at = v.project(middle);
        const off = !at || at[0] < 0 || at[1] < 0 || at[0] > size.width || at[1] > size.height;
        if (off || phone) glideTo(centreOn(view, middle));
      }
    }
    setFramed(id);
  };
  const placingImage =
    editing && framed && drawnMap ? drawnMap.images.find((i) => i.id === framed) : undefined;
  /** The heat map being painted on, while it is shown (stage 57). */
  const heatImage =
    editing && heatPainting && map
      ? map.images.find((i) => i.id === heatPainting && i.heat && shownImages.has(i.id))
      : undefined;
  /**
   * Keeps Suggest biomes' temperature or rain as a heat map (stage 57): a new one, or the one
   * made from it before, made again.
   */
  const keepClimateHeat = async (f: KeptField) => {
    const now = file.mapRef.current;
    if (!now) return;
    const kind = f.view === "temp" ? "temperature" : "rain";
    const range = niceRange(f.low, f.high);
    const values = f.values.map((v) => Math.max(range[0], Math.min(range[1], v)));
    const grid = { w: f.w, h: f.h, values, version: Date.now() };
    const had = now.images.find((i) => i.heat?.source.kind === kind);
    try {
      let image: MapImage;
      if (had) {
        const { painted: _, ...heat } = had.heat!;
        void _;
        image = await saveGrid(now, { ...had, extent: f.extent }, grid, { ...heat, range });
      } else {
        const name = f.view === "temp" ? "Temperature" : "Rain";
        const file2 = await gridFile(grid, range, gridName(now.title, name));
        const { path } = await api.upload(file2);
        const layer = now.layers.some((l) => l.id === activeLayer)
          ? activeLayer
          : now.layers[0]!.id;
        image = {
          id: newItemId(),
          name,
          path,
          extent: f.extent,
          visible: true,
          layer,
          opacity: 0.75,
          heat: {
            unit: f.view === "temp" ? "°C" : "cm a year",
            range,
            ramp: f.view === "temp" ? "coolwarm" : "rain",
            source: { kind },
          },
        };
        keepGrid(image, grid);
      }
      const at = file.mapRef.current ?? now;
      change({
        ...at,
        images: had ? at.images.map((i) => (i.id === image.id ? image : i)) : [...at.images, image],
      });
      setShownImages((s) => new Set(s).add(image.id));
      say(`Kept as the heat map ${image.name}.`);
    } catch {
      say("The heat map could not be saved. Check the connection and try again.");
    }
  };
  /** Paints on this heat map: the brushes' bar opens, with the heat map shown (stage 57). */
  const paintHeat = (id: string) => {
    setFramed(null);
    setSelected(null);
    groups.clearPicks();
    setTool("select");
    setShownImages((s) => (s.has(id) ? s : new Set(s).add(id)));
    if (phone) bar.hide();
    setHeatPainting(id);
  };
  /**
   * Paints the height map with the heat map brushes: on the heat map item that is the terrain's
   * picture, made first when there is none, from the height map in use (a copy the terrain then
   * reads) or blank, in metres with the sea at 0 m.
   */
  const [heightBusy, setHeightBusy] = useState(false);
  const paintHeight = async () => {
    const now = file.mapRef.current;
    if (!now || heightBusy) return;
    const had = heightItem(now);
    if (had) return paintHeat(had.id);
    setHeightBusy(true);
    try {
      const source = now.terrain ? ({ kind: "height" } as const) : ({ kind: "blank" } as const);
      const built = await buildHeat(now, file.names, source, HEIGHT_BLANK);
      if (typeof built === "string") return say(built);
      const grid = { w: built.frame.w, h: built.frame.h, values: built.values, version: 1 };
      const name = "Height map";
      const { path } = await api.upload(
        await gridFile(grid, built.range, gridName(now.title, name)),
      );
      const layer = now.layers.some((l) => l.id === activeLayer) ? activeLayer : now.layers[0]!.id;
      const image: MapImage = {
        id: newItemId(),
        name,
        path,
        extent: built.frame.extent,
        visible: true,
        layer,
        opacity: 0.6,
        heat: {
          unit: now.terrain ? built.unit : "m",
          range: built.range,
          ramp: "height",
          source,
        },
      };
      keepGrid(image, grid);
      const at = file.mapRef.current ?? now;
      change({ ...at, images: [...at.images, image], terrain: paintedTerrain(at.terrain, image) });
      paintHeat(image.id);
      toast({
        message: now.terrain
          ? "The height map is now a heat map you can paint. Hide it in Layers to see the map."
          : "A new height map, all sea at first: raise the land with the brush.",
      });
    } catch {
      say("The height map could not be saved. Check the connection and try again.");
    } finally {
      setHeightBusy(false);
    }
  };
  const drawing =
    sketch.length > 0 &&
    (tool === "path" ||
      tool === "zone" ||
      tool === "measure" ||
      tool === "place" ||
      tool === "split");
  /** Finishes the path or zone being drawn, when it has the points it needs. */
  const finish = () => {
    if (tool === "split") return finishSplit();
    if (!map || !canFinish(tool, sketch)) return false;
    if (way === "magnetic" && tool === "zone") {
      // A magnetic zone closes back to its first point along the edges too (stage 71).
      const drawn = sketch;
      void pointer.magnetic.between(drawn[drawn.length - 1]!, drawn[0]!).then((back) => {
        const now = file.mapRef.current;
        if (now) apply(finishSketch(now, "zone", [...drawn, ...back], activeLayer, curve));
      });
      return;
    }
    apply(finishSketch(map, tool, sketch, activeLayer, curve, joinPaths));
  };
  finishDrawRef.current = finish;
  /** Curved or straight: the next path or zone while drawing, else the selected one. */
  const toggleCurve = () => {
    if (tool === "path" || tool === "zone" || tool === "paths") return setCurveOn(!curve);
    const chosen = file.mapRef.current?.features.find((f) => f.id === selected);
    if (tool !== "select" || !chosen || !isLined(chosen)) return false;
    file.setFeature(setCurve(chosen, (chosen as { curve?: string }).curve !== "smooth"));
  };
  const schematicMap = map?.space.kind === "flat" && map.space.schematic === true;
  /** Find areas looks at the map's picture: it needs one shown. */
  const hasPicture = !!map?.images.some((i) => shownImages.has(i.id));
  /** Find paths reads the map's picture (a globe's plate too) or its height map. */
  const pathsReason =
    hasPicture || map?.terrain
      ? schematicMap && !hasPicture
        ? "Find paths needs a map image"
        : null
      : "Find paths needs a map image or a height map";
  /** Split with a line cuts zones on flat maps and globes. */
  const splitReason =
    map?.space.kind !== "flat" && map?.space.kind !== "sphere"
      ? "Split works on flat maps and globes"
      : map.features.some((f) => f.kind === "zone")
        ? null
        : "Draw a zone first";
  /** Terrain is for flat maps, for now. */
  const canTerrain = map?.space.kind === "flat" && !schematicMap;
  /** Suggest biomes reads the terrain in use: a height map, or the guess from the picture. */
  const biomesReason = !canTerrain
    ? map?.space.kind === "sphere"
      ? "Suggest biomes works on flat maps for now"
      : "Suggest biomes needs a map with real places"
    : hasPicture || map?.terrain
      ? null
      : "Suggest biomes needs terrain: add a height map";
  /** Done in the Terrain dialog: one change of the map, with Undo in the toast. */
  const setMapTerrain = (terrain: MapFile["terrain"]) => {
    setTerrainOpen(false);
    const now = file.mapRef.current;
    if (!now) return;
    const next: MapFile = { ...now };
    delete next.terrain;
    if (terrain) next.terrain = terrain;
    if (JSON.stringify(next.terrain ?? null) === JSON.stringify(now.terrain ?? null)) return;
    change(next);
    toast({
      message: terrain
        ? "Terrain set: Find paths now uses the height map."
        : "Terrain removed. The image stays in the library.",
      action: { label: "Undo", run: file.undo },
    });
  };
  /**
   * Built from hints in the Terrain dialog: the generated terrain and the hints as one change,
   * with Undo in the toast; the named peaks ticked go on the map as markers in the same change
   * (stage 40). Offline, with no terrain, only the hints are kept.
   */
  const setTerrainFromHints = (
    terrain: MapTerrain | null,
    hints: MapTerrainHint[],
    count: number,
    peaks?: { markers: MapFeature[]; layer: MapLayer | null },
  ) => {
    setTerrainOpen(false);
    const now = file.mapRef.current;
    if (!now) return;
    const next: MapFile = withTerrainHints(now, hints);
    if (terrain) next.terrain = terrain;
    const markers = peaks?.markers ?? [];
    if (peaks?.layer) next.layers = [...next.layers, peaks.layer];
    if (markers.length) next.features = [...next.features, ...markers];
    change(next);
    const built = `Height map built from ${count} ${count === 1 ? "hint" : "hints"}`;
    toast({
      message: !terrain
        ? "Hints kept. Build the height map and use it when you are back online."
        : markers.length
          ? `${built}, and ${markers.length} ${markers.length === 1 ? "peak" : "peaks"} added as markers: Find paths and Relief now use it.`
          : `${built}: Find paths and Relief now use it.`,
      action: { label: "Undo", run: file.undo },
    });
  };

  // ---- A height map from hints that is out of date (stage 40) ----------------------------------

  const online = useConnection().state === "online";
  const drawnNow = useMemo(() => shown.resolved.map((r) => r.feature), [shown.resolved]);
  /** A height map built from hints, and whether the hints as used have changed since. */
  const staleHints = useMemo(
    () => !!map && hintsChanged(map, drawnNow, styles),
    [map, drawnNow, styles],
  );
  /** The picture the height map is built over: the newest shown. */
  const hintsPicture = map
    ? (picturesOf(map.images)
        .reverse()
        .find((i) => shownImages.has(i.id)) ?? null)
    : null;
  const [rebuilding, setRebuilding] = useState(false);
  /** Build again where it is: the same hints, settings and seed, one change with Undo. */
  const buildAgainRef = useRef<() => void>(() => {});
  buildAgainRef.current = () => {
    const now = file.mapRef.current;
    if (!now || !hintsPicture || rebuilding || !online) return;
    const work = projectWork();
    setRebuilding(true);
    import("../map/terrainHints/rebuild.ts")
      .then(({ buildAgain }) => buildAgain(work, now, hintsPicture, drawnNow, styles))
      .then(
        ({ terrain, count }) => {
          setRebuilding(false);
          const at = file.mapRef.current;
          if (!at || !work.open()) return;
          change({ ...at, terrain });
          toast({
            message: `Height map built again from ${count} ${count === 1 ? "hint" : "hints"}.`,
            action: { label: "Undo", run: file.undo },
          });
        },
        () => {
          setRebuilding(false);
          toast({ message: "The height map could not be built again. Try Adjust… instead." });
        },
      );
  };
  const buildAgainNow = () => buildAgainRef.current();
  // The hints as used while the height map was up to date, to say what changed when it is not.
  const lastFresh = useRef<{ hints: Hint[]; drawn: readonly MapFeature[] } | null>(null);
  const [staleWhy, setStaleWhy] = useState<StaleReason | null>(null);
  const toldStale = useRef(false);
  useEffect(() => {
    if (!map?.terrain?.generated) {
      lastFresh.current = null;
      setStaleWhy(null);
      return;
    }
    if (!staleHints) {
      lastFresh.current = { hints: hintsInUse(map, drawnNow, styles), drawn: drawnNow };
      setStaleWhy(null);
      return;
    }
    const was = lastFresh.current;
    if (!was) return;
    lastFresh.current = null;
    const why = staleReason(was.hints, hintsInUse(map, drawnNow, styles), was.drawn, drawnNow);
    setStaleWhy(why);
    // Once in a visit, as the change is made.
    if (toldStale.current || !editing) return;
    toldStale.current = true;
    toast({
      message: `${why ? why.short : "The terrain hints changed"}: the height map is now out of date.`,
      ...(online ? { action: { label: "Build again", run: buildAgainNow } } : {}),
    });
  }, [staleHints, map, drawnNow, styles]);
  // A height map built before stage 40 that is up to date is stamped with the new hash, quietly.
  useEffect(() => {
    if (!map || !editing) return;
    const terrain = restamped(map, drawnNow, styles);
    if (terrain) change({ ...map, terrain }, false);
  }, [map?.terrain, editing]);

  useShortcut("map.names", () => {
    setPathNames(!pathNames);
    say(pathNames ? "Names of paths and zones hidden" : "Names of paths and zones shown");
  });
  // Shift-P and Shift-Z: the tool, in its next way of drawing (stage 71).
  const wayKey = (t: "path" | "zone") => () => {
    if (!editing) return false;
    const next = tool === t ? nextWay(drawBy[t]) : drawBy[t];
    chooseTool(t);
    setDrawBy(t, next);
    if (next === "magnetic" && magneticReason) say(`Magnetic: ${magneticReason.toLowerCase()}`);
  };
  useShortcut("map.pathWay", wayKey("path"));
  useShortcut("map.zoneWay", wayKey("zone"));
  const reachBy = (d: number) => () => {
    if (!editing || way !== "magnetic") return false;
    setReach(Math.max(REACH_RANGE[0], Math.min(REACH_RANGE[1], reach + d)));
  };
  useShortcut("map.reachLess", reachBy(-2));
  useShortcut("map.reachMore", reachBy(2));
  useShortcut("map.relief", () => {
    if (!map?.terrain && tool !== "paths") return false;
    setRelief(!relief);
  });
  const canUndo = findSteps.undo || file.history.past.length > 0;
  const canRedo = findSteps.redo || file.history.future.length > 0;
  const undo = () =>
    findRef.current?.undo() ||
    pathsRef.current?.undo() ||
    suggestRef.current?.undo() ||
    file.undo();
  const redo = () =>
    findRef.current?.redo() ||
    pathsRef.current?.redo() ||
    suggestRef.current?.redo() ||
    file.redo();
  useMapKeys({
    editing,
    frame,
    focusing,
    stopFocus: () => {
      setFocusing(false);
      setBox(null);
    },
    drawing,
    cancelDrawing: () => setSketch([]),
    takeBack: () =>
      setSketch(way === "magnetic" ? pointer.magnetic.takeBack(sketch) : takeBackPoint(sketch)),
    finish,
    toggleCurve,
    tool,
    tools: [
      "select",
      "marker",
      "path",
      "zone",
      "label",
      ...(splitReason === null ? ["split" as const] : []),
      ...(schematicMap ? [] : ["measure" as const]),
      ...(found.ready ? ["place" as const] : []),
      ...(hasPicture ? ["find" as const] : []),
      ...(map && pathsReason === null ? ["paths" as const] : []),
      ...(map && biomesReason === null ? ["biomes" as const] : []),
    ],
    toggleSnap: () => setSnap(!snap),
    setTool: chooseTool,
    vertex,
    clearVertex: () => setVertex(null),
    selected,
    clearSelection: () => setSelected(null),
    edit: () => startEditing(selected),
    done: stopEditing,
    canUndo,
    canRedo,
    undo,
    redo,
    remove: deleteSelection,
    zoom,
    fit: whole,
    pan: (dx, dy) => viewRef.current && setView(panBy(viewRef.current, dx, dy)),
    toggleLayers: () => bar.toggle("layers"),
    toggleTime: () => {
      if (time.chronicles.length === 0) return false;
      time.setTimeOn(!time.timeOn);
      time.setPin(null);
    },
    inside: groups.insideGroup !== null,
    backOut: () => groups.insideGroup && setSelected(groups.insideGroup.id),
    picking: groups.several.length > 0 || groups.picking,
    clearPicks: groups.clearPicks,
    group: () => groups.group(),
    ungroup: () => groups.ungroup(),
    enter: () => {
      if (tool !== "select") return false;
      // A selected group is gone into; a path or zone, into its points (stage 58).
      if (groups.enter() !== false) return;
      return !shapeEdit.inPoints && shapeEdit.lined.length > 0 ? shapeEdit.enterPoints() : false;
    },
    selectAll: () => {
      if (tool !== "select") return false;
      if (shapeEdit.inPoints) return shapeEdit.pickAllPoints();
      return groups.selectAll();
    },
    inPoints: shapeEdit.inPoints,
    detailPending: shapeEdit.detail.pending,
    cancelDetail: () => shapeEdit.detail.cancel(),
    pointsBack: () =>
      shapeEdit.picked.size > 0 ? shapeEdit.setPicked(new Set()) : shapeEdit.leavePoints(),
    turnBy: (d) => (tool === "select" && shapeEdit.turnBy(d) ? undefined : false),
    flip: (across) => (tool === "select" && shapeEdit.flip(across) ? undefined : false),
    zoneOp: (op) => (tool === "select" && zoneShapes.offered ? zoneShapes.run(op) : false),
    split: () => {
      if (splitReason !== null) return false;
      // With a feature selected, it must be a zone that can change.
      const z = file.mapRef.current?.features.find((f) => f.id === selected);
      if (selected && (z?.kind !== "zone" || selectedLocked) && groups.several.length === 0) {
        return false;
      }
      chooseTool("split");
    },
    invert: () => (tool === "select" ? groups.invert() : false),
    duplicate: () => (tool === "select" && groups.duplicate() ? undefined : false),
    nudge: (dx, dy) =>
      shapeEdit.inPoints
        ? pointer.nudgePoints(dx, dy)
        : groups.several.length > 1
          ? pointer.nudge(dx, dy)
          : false,
    turning: turning || turnExact,
    stopTurning,
    focusMode: focusMode.on,
    toggleFocusMode: focusMode.toggle,
  });

  /** Reads an SVG file and puts its shapes in a box over the map, to be placed (stage 52). */
  async function startSvgImport(picked: File) {
    const now = file.mapRef.current;
    if (!now || now.space.kind === "stars" || now.space.kind === "system") return;
    try {
      const read = readSvgShapes(await picked.text());
      if (read.shapes.length === 0) {
        setNotice("This file has no shapes Frontier can use: pictures and text are left out.");
        return;
      }
      setFramed(null);
      setSelected(null);
      chooseTool("select");
      setSvgImport({
        fileName: picked.name,
        read,
        box: fitBox(
          planarSpace(now.space),
          read.aspect,
          (viewRef.current &&
            seenThrough(
              makeView(viewRef.current, size.width, size.height),
              size.width,
              size.height,
            )) ??
            undefined,
        ),
        layer: "new",
        layerName: layerNameOf(picked.name),
        zoneStyle: null,
        pathStyle: null,
      });
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "That file could not be read.");
    }
  }
  function finishSvgImport() {
    const now = file.mapRef.current;
    if (!now || !svgImport) return;
    const made = importShapes(now, svgImport.read.shapes, svgImport.box, svgImport);
    change(made.map);
    setActiveLayer(made.layer);
    setSvgImport(null);
    frame.current?.focus({ preventScroll: true });
  }

  // ---- The page --------------------------------------------------------------------------------

  const feature = useMemo(
    () => map?.features.find((f) => f.id === selected) ?? null,
    [map, selected],
  );
  const measured = useMemo(
    () =>
      map && tool === "measure" && sketch.length > 1
        ? measure(planarSpace(map.space), sketch)
        : null,
    [map, tool, sketch],
  );
  const schematic = map?.space.kind === "flat" && map.space.schematic === true;
  const { above, below } = aboveAndBelow(map, id, file.otherMaps);

  // The panels are declared here, before the page may stop early; what they draw is set below,
  // once the map is known, and read when the shell draws them.
  let layersPanel: ReactNode = null;
  let featurePanel: ReactNode = null;
  // The Styles tab is there while editing; the styles are the library's, not this map's.
  usePanel(
    map && editing
      ? {
          id: "styles",
          title: "Styles",
          icon: Palette,
          render: () => (
            <StylesPanel
              features={map.features}
              onPoint={(style) =>
                pointer.lightUp(
                  style
                    ? map.features
                        .filter((f) => (f as { style?: string }).style === style)
                        .map((f) => f.id)
                    : [],
                )
              }
            />
          ),
        }
      : null,
  );
  // The Marker and Label tools stay on: what was just placed opens its tab, to be named at once.
  const showsFeature =
    feature !== null &&
    (!editing ||
      tool === "select" ||
      tool === "marker" ||
      tool === "label" ||
      tool === "find" ||
      tool === "paths");
  // Place with AI has its own tab while the tool is on.
  let placePanel: ReactNode = null;
  usePanel(
    map && editing && tool === "place"
      ? { id: "place", title: "Place with AI", icon: Sparkles, render: () => placePanel }
      : null,
  );
  usePanel(
    map ? { id: "layers", title: "Layers", icon: LayersIcon, render: () => layersPanel } : null,
  );
  // The map's own settings and its terrain have a tab of their own.
  let setupPanel: ReactNode = null;
  usePanel(
    map ? { id: "setup", title: "Map", icon: SlidersHorizontal, render: () => setupPanel } : null,
  );
  let explorePanel: ReactNode = null;
  usePanel(
    map && exploring
      ? { id: "explore", title: "Explore", icon: Telescope, render: () => explorePanel }
      : null,
  );
  useShortcut("map.explore", () => {
    if (
      !canWrite ||
      editing ||
      !found.ready ||
      !focusIsFree(document.activeElement, frame.current)
    ) {
      return false;
    }
    toggleExploring();
  });
  usePanel(
    showsFeature
      ? {
          id: "feature",
          title: editing ? "Edit feature" : "Selected",
          icon: MapPin,
          render: () => featurePanel,
        }
      : null,
  );
  // A selected group has its own tab, as several picked do (not while the phone's "Select
  // several" is on: the sheet stays closed so the map is free to tap).
  let groupPanel: ReactNode = null;
  const showsGroup = groups.selectedGroup !== null && tool === "select";
  usePanel(
    showsGroup
      ? {
          id: "group",
          title: editing ? "Edit group" : "Selected",
          icon: GroupIcon,
          render: () => groupPanel,
        }
      : null,
  );
  let severalPanel: ReactNode = null;
  const showsSeveral = editing && groups.several.length > 1 && !groups.picking;
  usePanel(
    showsSeveral
      ? {
          id: "several",
          title: `${groups.several.length} selected`,
          icon: Boxes,
          render: () => severalPanel,
        }
      : null,
  );
  // A feature chosen on the map opens its panel; one chosen in the Layers tab leaves that open.
  const showPanel = bar.show;
  const fromLayers = useRef(false);
  useEffect(() => {
    if (showsFeature && !fromLayers.current) showPanel("feature");
    if (showsGroup && !fromLayers.current) showPanel("group");
    fromLayers.current = false;
  }, [selected, showsFeature, showsGroup, showPanel]);
  useEffect(() => {
    if (showsSeveral) showPanel("several");
  }, [showsSeveral, showPanel]);
  /** Selects a feature or a group from the Layers tab, and centres the map on it. */
  const selectFromLayers = (id: string) => {
    const g = map ? groupById(map, id) : null;
    const f = map?.features.find((x) => x.id === (g ? membersOf(map!, g.id)[0]?.id : id));
    if (!f) return;
    fromLayers.current = true;
    // Find areas stays on: a zone chosen in Layers is one to add the chosen areas to.
    if (tool !== "select" && tool !== "find" && tool !== "paths" && editing) chooseTool("select");
    groups.clearPicks();
    setSelected(id);
    setVertex(null);
    // Where it is at the year shown; a kind of feature this page does not know may have either.
    const drawn = (shown.resolved.find((r) => r.feature.id === f.id)?.feature ?? f) as {
      at?: Position;
      points?: Position[];
    };
    const at = drawn.at ?? drawn.points?.[0];
    if (!at || !view) return;
    // On a phone the sheet covers the foot of the map: the feature goes in the middle of the rest.
    const sheet = document.querySelector(".bottom-sheet:not([inert])")?.getBoundingClientRect();
    const box = frame.current?.getBoundingClientRect();
    const covered = sheet && box ? Math.max(0, Math.min(box.bottom - sheet.top, box.height)) : 0;
    const spot = makeView(view, size.width, size.height).project(at);
    if (spot && inView(spot[0], spot[1], size.width, size.height - covered)) return;
    glideTo(panBy(centreOn(view, at), 0, -covered / 2));
  };

  /** Turns exploring on or off; on, the Explore tab opens beside the map (not over it on a phone). */
  function toggleExploring() {
    const on = !discovery.exploring;
    discovery.setExploring(on);
    setSelected(null);
    if (on && !phone) bar.show("explore");
    if (!on && bar.open === "explore") bar.hide();
  }
  /**
   * Shows the Explore tab for what was chosen. On a phone the sheet covers the foot of the map,
   * so the map moves to keep the place (or the whole road) in the strip above it.
   */
  function openExplore(at: Position | null, line: string | null = null) {
    showPanel("explore");
    if (!phone) return;
    // Once the sheet is drawn; measured without its sliding in, where it will come to rest.
    window.setTimeout(() => {
      const v = viewRef.current;
      const sheet = document.querySelector<HTMLElement>(".bottom-sheet:not([inert])");
      const box = frame.current?.getBoundingClientRect();
      if (!v || !box) return;
      const top = sheet
        ? window.innerHeight -
          parseFloat(getComputedStyle(sheet).bottom || "0") -
          sheet.offsetHeight
        : box.bottom;
      const covered = Math.max(0, Math.min(box.bottom - top, box.height));
      const lineId = line ?? explore.along;
      const path = at ? null : explore.found?.lines.find((l) => l.id === lineId);
      let centre = at;
      if (path) {
        const xs = path.line.map((p) => p[0]);
        const ys = path.line.map((p) => p[1]);
        centre = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
      }
      if (!centre) return;
      const spot = at && makeView(v, box.width, box.height).project(at);
      if (spot && inView(spot[0], spot[1], box.width, box.height - covered)) return;
      glideTo(panBy(centreOn(v, centre), 0, -covered / 2));
    }, 60);
  }
  // On a phone the card of what was found is a sheet of its own: the Explore sheet steps aside.
  const hideBar = bar.hide;
  const exploreSheetOpen = bar.open === "explore";
  useEffect(() => {
    if (phone && openFound && exploreSheetOpen) hideBar();
  }, [phone, openFound, exploreSheetOpen, hideBar]);
  const pickSpot = (spot: Spot, add: boolean) => {
    explore.pick(spot, add);
    openExplore(spot.at);
  };
  const askChosen = () => {
    void discovery.ask(sendable(explore.asks)).then((ok) => ok && explore.setChosen([]));
  };

  // The first tap of Place with AI opens its tab, to say what to place there.
  const placing = editing && tool === "place";
  useEffect(() => {
    if (placing && sketch.length === 1) showPanel("place");
  }, [placing, sketch.length, showPanel]);
  usePageTitle(map?.title ?? "Map");
  useSheetFloor(frame, "bottom", map !== null);

  if (file.error) {
    return (
      <div className="center">
        <p className="error">{file.error}</p>
        <Link to="/maps">All maps</Link>
      </div>
    );
  }
  if (!map) return <Loading kind="screen" label="Opening the map" caption="Opening the map…" />;
  if (draw.glError) return <p className="center error">{draw.glError}</p>;

  const sphere = map.space.kind === "sphere";
  const terrainName = map.terrain?.generated
    ? "from hints"
    : map.terrain
      ? (map.terrain.image.split("/").pop() ?? "").replace(/\.[^.]+$/, "")
      : "";
  const generated = !!map.terrain?.generated;
  /** "from 13 hints · coast 94% · rivers 4/4", as the build kept it. */
  const builtFrom = (() => {
    const g = map.terrain?.generated;
    if (!g) return "";
    const n = (map.terrainHints ?? []).filter((h) => h.state === "accepted").length;
    const bits = [`from ${n} ${n === 1 ? "hint" : "hints"}`];
    if (typeof g.coast === "number") bits.push(`coast ${Math.round(g.coast * 100)}%`);
    if (g.rivers && g.rivers[1] > 0) bits.push(`rivers ${g.rivers[0]}/${g.rivers[1]}`);
    return bits.join(" · ");
  })();

  // What the mouse is over, as the tooltip and the preview show it.
  const hoveredFeature = pointer.hovered
    ? shown.resolved.find((r) => r.feature.id === pointer.hovered!.target.feature)?.feature
    : undefined;
  const hovered: Hovered | null =
    pointer.hovered && hoveredFeature
      ? {
          kind:
            pointer.hovered.target.kind === "corner" || pointer.hovered.target.kind === "insert"
              ? pointer.hovered.target.kind
              : "feature",
          feature: hoveredFeature,
          // A member is named with its group: "Aldmere · Skerra".
          title: (() => {
            const g = groupById(map, hoveredFeature.group);
            const own = titleOf(hoveredFeature);
            if (!g) return own;
            return own ? `${groups.titleOfGroup(g)} · ${own}` : groups.titleOfGroup(g);
          })(),
          at: pointer.hovered.at,
          entryPath: hoveredFeature.entry ? (file.names[hoveredFeature.entry]?.path ?? null) : null,
          childTitle: hoveredFeature.child ? (file.children[hoveredFeature.child] ?? null) : null,
          biome: (() => {
            const b =
              hoveredFeature.kind === "zone" ? biomeById(hoveredFeature.biome, custom) : null;
            return b ? `${b.name} · ${biomeMeaning(b)}` : null;
          })(),
        }
      : null;

  /**
   * The right-click menu for what was under the pointer at a place; from a row of the Layers tab
   * (stage 60), for a feature with no place. The zone tools are offered there only on a feature
   * that is picked, as they act on what is picked.
   */
  const menuFor = (target: MenuTarget, at: Position | null, fromRow = false): MapMenu => {
    const menuFeature =
      target.kind !== "nothing"
        ? (map.features.find((f) => f.id === (target as { feature: string }).feature) ?? null)
        : null;
    const menuDrawn = menuFeature && shown.resolved.find((r) => r.feature.id === menuFeature.id);
    const pickedNow =
      !!menuFeature && (selected === menuFeature.id || groups.several.includes(menuFeature.id));
    return {
      target,
      editing,
      feature: menuFeature,
      map,
      entryPath: menuFeature?.entry ? (file.names[menuFeature.entry]?.path ?? null) : null,
      childFound: menuFeature?.child ? menuFeature.child in file.children : false,
      removeReason: menuDrawn ? removeReason(menuDrawn.feature) : null,
      canMove: {
        forward: !!menuFeature && reorderFeature(map.features, menuFeature.id, 1) !== map.features,
        back: !!menuFeature && reorderFeature(map.features, menuFeature.id, -1) !== map.features,
      },
      canExplore: found.ready && canWrite,
      openEntry: (path) => navigate(entryUrl(path)),
      openChild: (f) => f.child && navigate(mapUrl(f.child) + (time.carry ? `?${time.carry}` : "")),
      copyPlace: (f) => copyPlace(f.id),
      editFeature: (f) => startEditing(f.id),
      copyView,
      explore: () => {
        if (!at || !canWrite) return;
        if (!discovery.exploring) toggleExploring();
        explore.chooseHere(at);
        openExplore(at);
      },
      showInBar: (f) => {
        chooseTool("select");
        setSelected(f.id);
        bar.show("feature");
      },
      // Detail… (stage 61): the feature picked, its panel open, the focus on the Detail slider.
      detail:
        editing && menuFeature && isLined(menuFeature) && !featureLocked(map, menuFeature, locked)
          ? (f) => {
              chooseTool("select");
              setSelected(f.id);
              bar.show("feature");
              window.setTimeout(() => document.getElementById(DETAIL_SLIDER_ID)?.focus(), 80);
            }
          : undefined,
      moveToLayer: (f, layer) => change(withFeature(map, orderFeature({ ...f, layer }))),
      reorder: (f, by) => change({ ...map, features: reorderFeature(map.features, f.id, by) }),
      remove: (f) => {
        change(takeOut(deleteFeature(map, f.id), []));
        if (selected === f.id) setSelected(null);
      },
      insertPoint: (f, segment, at) => {
        const drawn = shown.resolved.find((r) => r.feature.id === f.id);
        const done = drawn ? insertPoint(map, drawn, segment, at) : null;
        if (!done) return;
        file.setFeature(done.feature);
        setVertex(done.vertex);
      },
      setCurve: (f, curved) => file.setFeature(setCurve(f, curved)),
      styles,
      setStyle: (f, style) => file.setFeature(withStyle(f, style)),
      removePoint: (f, at) => {
        const drawn = shown.resolved.find((r) => r.feature.id === f.id);
        const done = drawn ? removePoint(map, drawn, at) : null;
        if (done && "feature" in done) {
          file.setFeature(done.feature);
          setVertex(null);
        }
      },
      addMarker: () => at && apply({ ...placeMarker(map, activeLayer, at) }),
      startPath: () => {
        chooseTool("path");
        if (at) setSketch([at]);
      },
      branch: (f) => {
        // From the place on the path nearest the click: finished, it is joined there.
        if (f.kind !== "path" || !at) return;
        const on = nearestOnPath(map.space as Space, f, at).at;
        chooseTool("path");
        setSketch([on]);
      },
      startZone: () => {
        chooseTool("zone");
        if (at) setSketch([at]);
      },
      likeWays: menuFeature ? likeWays(map, menuFeature.id, (e) => file.names[e]?.type) : [],
      selectLike: (f, how) => {
        chooseTool("select");
        groups.selectLike(f.id, how);
      },
      duplicate: (f) => groups.duplicate([groups.groupOfItem(f.id)]),
      selectAll: () => {
        chooseTool("select");
        groups.selectAll();
      },
      zoneOps:
        zoneShapes.offered && (!fromRow || pickedNow)
          ? ZONE_OPS.map((op) => ({
              op,
              label: ZONE_OP_WORDS[op],
              keys: shortcutText(ZONE_OP_KEYS[op]),
              reason: zoneShapes.reason(op),
            }))
          : null,
      runZoneOp: (op) => zoneShapes.run(op),
      split: (f) => {
        setSelected(f.id);
        groups.clearPicks();
        chooseTool("split");
      },
      isHidden: (f) => hidden.has(f.id),
      toggleHidden: (f) => setHidden((h) => toggled(h, f.id)),
      toggleLock: (f) =>
        file.setFeature(orderFeature({ ...f, locked: f.locked === true ? undefined : true })),
    };
  };
  const menu: MapMenu | null = menuAt ? menuFor(menuAt.target, menuAt.at) : null;

  // The legend: the styles of the features drawn now, in shown layers and present at the year.
  const legend = legendOf(
    shown.resolved
      .filter((r) => !hiddenNow.has(r.feature.layer) && !hiddenNow.has(r.feature.id))
      .filter((r) => r.presence !== "not_yet" && r.presence !== "gone")
      .map((r) => r.feature),
    styles,
  );
  // The biomes of the zones drawn now, each in its zones' colour; while suggesting, the ghosts' too.
  const shownNow = shown.resolved
    .filter((r) => !hiddenNow.has(r.feature.layer) && !hiddenNow.has(r.feature.id))
    .filter((r) => r.presence !== "not_yet" && r.presence !== "gone")
    .map((r) => r.feature);
  const layerColours = new Map(map.layers.map((l) => [l.id, l.color]));
  const biomeKeys: BiomeKey[] = biomeLegend(
    biomeZones(map.space as Space, shownNow, custom),
    (f) => paintOf(f, layerColours.get(f.layer), styles).colour,
    allBiomes(custom),
  );
  const ghostKeys: BiomeKey[] =
    editing && tool === "biomes" && suggestLegend
      ? suggestLegend.ghosts
          .filter((k) => !biomeKeys.some((b) => b.biome.id === k))
          .flatMap((k) => {
            const b = biomeById(k, custom);
            return b ? [{ biome: b, colour: b.color, ghost: true }] : [];
          })
      : [];
  const legendKeys = [...biomeKeys, ...ghostKeys];
  const anyBiomes = legendKeys.length > 0 || map.features.some((f) => f.kind === "zone" && f.biome);
  setupPanel = (
    <div className="map-setup-panel">
      <>
        <MapSetup id={id} map={map} otherMaps={file.otherMaps} onChange={change} />
        {canTerrain && (
          <>
            <h3>Terrain</h3>
            <p className="layer-terrain">
              {map.terrain ? (
                <>
                  <span>
                    {terrainName}
                    {generated && (
                      <>
                        {" · "}
                        <span className="terrain-tag" title="Built by Frontier from terrain hints">
                          generated
                        </span>
                      </>
                    )}
                  </span>
                  {generated && (
                    <span
                      className={staleHints ? "terrain-from is-stale" : "muted terrain-from"}
                      role={staleHints ? "status" : undefined}
                    >
                      {staleHints
                        ? `Hints changed since it was built${staleWhy ? `: ${staleWhy.text}` : ""}.`
                        : builtFrom}
                    </span>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      checked={relief}
                      onChange={(e) => setRelief(e.target.checked)}
                    />{" "}
                    Relief
                  </label>
                  {staleHints && (
                    <Tip
                      label={
                        online
                          ? "The same hints and settings"
                          : "Needs a connection to save the image"
                      }
                    >
                      <button
                        type="button"
                        className="primary terrain-again"
                        disabled={!online || !hintsPicture || rebuilding}
                        onClick={buildAgainNow}
                      >
                        {rebuilding ? "Building…" : "Build again"}
                      </button>
                    </Tip>
                  )}
                  <button type="button" className="quiet" onClick={() => setTerrainOpen(true)}>
                    Adjust…
                  </button>
                  {editing && (
                    <button
                      type="button"
                      className="quiet"
                      disabled={heightBusy}
                      onClick={() => void paintHeight()}
                    >
                      <Paintbrush size={14} aria-hidden /> Paint the heights
                    </button>
                  )}
                </>
              ) : (
                <>
                  <span className="muted">
                    {(map.terrainHints?.length ?? 0) > 0
                      ? "Terrain hints kept: build the height map to use them."
                      : "No height map. Find paths guesses the terrain from the picture."}
                  </span>
                  <button type="button" className="quiet" onClick={() => setTerrainOpen(true)}>
                    {(map.terrainHints?.length ?? 0) > 0 ? "Build it…" : "Add a height map…"}
                  </button>
                  {editing && (
                    <button
                      type="button"
                      className="quiet"
                      disabled={heightBusy}
                      onClick={() => void paintHeight()}
                    >
                      <Paintbrush size={14} aria-hidden /> Paint a height map
                    </button>
                  )}
                </>
              )}
            </p>
          </>
        )}
      </>
    </div>
  );
  layersPanel = (
    <LayerPanel
      legend={
        <>
          <Legend styles={legend} />
          <HeatLegend map={map} shownImages={shownImages} hidden={hiddenNow} />
          {anyBiomes && (
            <section className="map-legend" aria-label="Biomes">
              <h3>Biomes</h3>
              <BiomeKeyList keys={legendKeys} />
              <BiomeViewOptions view={biomeView} onView={setBiomeView} />
            </section>
          )}
          <NamesSection
            on={pathNames}
            onChange={setPathNames}
            anyNamed={map.features.some((f) => isLined(f) && titleOf(f).trim() !== "")}
          />
        </>
      }
      timeLine={shown.timeLine}
      map={map}
      hidden={hidden}
      shownImages={shownImages}
      editing={editing}
      activeLayer={activeLayer}
      onHidden={setHidden}
      onShownImages={setShownImages}
      onActive={setActiveLayer}
      onChange={(next) => change(linkTerrain(file.mapRef.current, next))}
      placing={editing ? framed : null}
      onPlace={placeImage}
      onAddShapes={() => svgPicker.current?.click()}
      names={file.names}
      onPaintHeat={paintHeat}
      onClimate={(v) => {
        setClimateStart(v);
        chooseTool("biomes");
        if (phone) bar.hide();
      }}
      selected={selected}
      onSelect={selectFromLayers}
      onPoint={(id) =>
        pointer.lightUp(
          id === null ? [] : groupById(map, id) ? membersOf(map, id).map((f) => f.id) : [id],
          true,
        )
      }
      titleOf={titleOf}
      groupTitle={groups.titleOfGroup}
      onPickSeveral={(ids) => {
        setSelected(null);
        groups.setPicks(ids);
      }}
      onGroup={(ids) => groups.group(ids)}
      onUngroup={(gid) => groups.ungroup(gid)}
      onDeleteGroup={(gid) => groups.deletePicked([gid])}
      onDeleteItems={(ids) => groups.deletePicked(ids)}
      featureMenu={(f) =>
        editing ? menuFor({ kind: "feature", feature: f.id }, null, true) : null
      }
      onSelectLayer={(layer) => {
        chooseTool("select");
        groups.selectLayer(layer);
      }}
    />
  );
  const memberTop =
    feature && editing ? (
      <MemberFields
        map={map}
        feature={feature}
        names={file.names}
        onBack={setSelected}
        onGroup={(gid) => {
          const now = file.mapRef.current ?? map;
          change(gid ? addToGroup(now, [feature.id], gid) : takeOut(now, [feature.id]));
          if (gid === null && feature.group) {
            toast({
              message: "Taken out of the group.",
              action: { label: "Undo", run: file.undo },
            });
          }
        }}
        onNewGroup={() => {
          setSelected(null);
          groups.setPicks([feature.id]);
          groups.setPicking(true);
          say("Tap what to group it with, then Group.");
        }}
      />
    ) : null;
  const selectedGroup = groups.selectedGroup;
  if (selectedGroup && editing) {
    const gid = selectedGroup.id;
    // A key set to undefined goes back to its default: the file leaves undefined keys out.
    const set = (next: object) =>
      change(setGroup(file.mapRef.current ?? map, gid, next as Parameters<typeof setGroup>[2]));
    groupPanel = (
      <GroupEditor
        key={gid}
        group={selectedGroup}
        map={map}
        names={file.names}
        pendingEntry={file.pendingNames[gid] ?? null}
        pendingPath={file.pendingPathOf(gid)}
        titleOf={titleOf}
        styles={styles}
        otherMaps={file.otherMaps}
        shownNow={draw.shapes.current.some((s) => s.id === gid)}
        spans={
          time.seen
            ? time.seen.chronicle.spans.map((s) => ({ id: s.id, name: time.spanName(s) }))
            : null
        }
        focusName={groups.justMade === gid}
        act={{
          set,
          link: (path, title) => file.link(selectedGroup, path, title),
          styleZones: (style) => {
            const now = file.mapRef.current ?? map;
            change({
              ...now,
              features: now.features.map((f) =>
                f.group === gid && f.kind === "zone" ? withStyle(f, style) : f,
              ),
            });
          },
          moveTo: (layer) => change(moveGroupTo(file.mapRef.current ?? map, gid, layer)),
          open: (member) => setSelected(member),
          takeOut: (member) => {
            const now = file.mapRef.current ?? map;
            const next = takeOut(now, [member]);
            change(next);
            if (!groupById(next, gid))
              setSelected(membersOf(now, gid).find((f) => f.id !== member)?.id ?? null);
          },
          ungroup: () => groups.ungroup(gid),
          remove: () => groups.deletePicked([gid]),
          close: () => setSelected(null),
        }}
      />
    );
  } else if (selectedGroup) {
    groupPanel = (
      <GroupCard
        group={selectedGroup}
        map={map}
        names={file.names}
        children={file.children}
        titleOf={titleOf}
        onOpenEntry={(path) => navigate(entryUrl(path))}
        onOpenChild={(child) => navigate(mapUrl(child) + (time.carry ? `?${time.carry}` : ""))}
        onEdit={() => startEditing(selectedGroup.id)}
        onClose={() => setSelected(null)}
      />
    );
  }
  if (groups.several.length > 1) {
    severalPanel = (
      <SeveralPanel
        items={groups.several}
        map={map}
        label={(pid) => {
          const g = groupById(map, pid);
          if (g) return groups.titleOfGroup(g);
          const f = map.features.find((x) => x.id === pid);
          return f ? titleOf(f) || f.kind : pid;
        }}
        counts={kindCounts(map, groups.several)}
        kindWords={(k, n) => kindWords(k as PickKind, n)}
        shared={manyShared(pickedFeatures(map, groups.several))}
        styles={styles}
        groupReason={groups.reason}
        addTo={groups.addTo}
        moveNote={groups.moveNote}
        onOnly={(k, keep) => groups.onlyKind(k as PickKind, keep)}
        onSet={groups.setAll}
        onHide={() => {
          const items = groups.several;
          setHidden((was) => new Set([...was, ...items]));
          groups.clearPicks();
          toast({
            message: `Hid ${items.length}. They come back from the Layers tab.`,
            action: {
              label: "Show",
              run: () => setHidden((was) => new Set([...was].filter((x) => !items.includes(x)))),
            },
          });
        }}
        onDuplicate={() => groups.duplicate()}
        zoneTools={
          <>
            <ShapeSection edit={shapeEdit} can={shapeEdit.canFrame()} />
            {zoneShapes.offered ? (
              <fieldset className="zone-tools">
                <legend>Zone shapes</legend>
                {ZONE_OPS.map((op) => {
                  const why = zoneShapes.reason(op);
                  const show = () => !why && zoneShapes.previewOp(op);
                  const hide = () => zoneShapes.previewOp(null);
                  return (
                    <Tip
                      key={op}
                      label={ZONE_OP_WORDS[op]}
                      keys={shortcutText(ZONE_OP_KEYS[op])}
                      {...(why ? { note: why } : {})}
                    >
                      <button
                        type="button"
                        className="quiet"
                        aria-disabled={why ? true : undefined}
                        onPointerEnter={show}
                        onPointerLeave={hide}
                        onFocus={show}
                        onBlur={hide}
                        onClick={() => !why && zoneShapes.run(op)}
                      >
                        <ZoneOpIcon op={op} />
                        {ZONE_OP_WORDS[op]}
                      </button>
                    </Tip>
                  );
                })}
                <Tip label="Split with a line" keys={shortcutText("map.split")}>
                  <button type="button" className="quiet" onClick={() => chooseTool("split")}>
                    <Scissors size={16} aria-hidden="true" />
                    Split
                  </button>
                </Tip>
              </fieldset>
            ) : null}
          </>
        }
        onGroup={() => groups.group()}
        onDelete={() => groups.deletePicked()}
        onClear={groups.clearPicks}
      />
    );
  }
  if (feature) {
    featurePanel = (
      <FeaturePanel
        feature={feature}
        map={map}
        editing={editing}
        tool={tool}
        file={file}
        time={time}
        onScreen={onScreen}
        vertex={vertex}
        titleOf={titleOf}
        onVertex={setVertex}
        onSelect={setSelected}
        onCopyLink={() => copyPlace(feature.id)}
        onEdit={() => startEditing(feature.id)}
        styles={styles}
        joinPaths={joinPaths}
        nameState={draw.selectedName}
        canWrite={canWrite}
        onEditStyles={() => bar.show("styles")}
        onFindAgain={(f) => {
          findAgain(f);
          setTool("paths");
        }}
        generate={
          found.ready
            ? {
                mapId: id,
                choices: choicesFor(feature.kind, map, styles, file.sets),
                moment,
                onUse: (proposal) => {
                  const now = file.mapRef.current?.features.find((f) => f.id === feature.id);
                  if (now) file.setFeature(withProposal(now, proposal));
                },
              }
            : null
        }
        onMakeEntry={(name, body) => setMakingEntry({ feature: feature.id, name, body })}
        memberTop={
          <>
            {memberTop}
            <ShapeSection edit={shapeEdit} can={shapeEdit.canFrame()} />
          </>
        }
      />
    );
  }
  const placeChoices = choicesFor("marker", map, styles, file.sets);
  placePanel = (
    <PlacePanel
      marked={sketch}
      place={place}
      choices={placeChoices}
      picked={pickedGhost}
      onPick={setPickedGhost}
      onPropose={(ask) =>
        view && place.propose(view, size, sketch, { ...ask, choices: placeChoices }, moment)
      }
      onAccept={(ghost) => {
        const now = file.mapRef.current;
        if (now) change({ ...now, features: [...now.features, ghostMarker(ghost, activeLayer)] });
      }}
      onClear={() => setSketch([])}
    />
  );
  const makingFor = makingEntry && map.features.find((f) => f.id === makingEntry.feature);
  /** The title of the entry a feature stands for, or null. */
  const entryTitle = (feature: string) => {
    const entry = map.features.find((f) => f.id === feature)?.entry;
    return entry ? (file.names[entry]?.title ?? null) : null;
  };
  if (exploring) {
    explorePanel = (
      <ExplorePanel
        x={explore}
        discoveries={found.items}
        seeking={discovery.seeking}
        failed={discovery.failed}
        onAsk={askChosen}
        onOpenFound={(d) => {
          setSelected(null);
          setOpenFound(d);
        }}
        entryTitle={entryTitle}
        onAlong={(line) => {
          explore.setAlong(line);
          openExplore(null, line);
        }}
        onSpot={(spot) => pickSpot(spot, false)}
      />
    );
  }

  return (
    <div className={`map-page${focusMode.on ? " is-focus" : ""}`} ref={focusTopRow}>
      <MapBar
        focusMode={phone ? null : focusMode.on}
        onFocusMode={focusMode.toggle}
        map={map}
        editing={editing}
        saving={file.saving}
        above={above}
        below={below}
        onLayer={goLayer}
        onPicture={(scale) => {
          if (!view || !shown.shownMap) return;
          void savePicture({
            map,
            shown: shown.shownMap,
            state: view,
            width: size.width,
            height: size.height,
            scale,
            shownImages,
            overlay: draw.overlay,
            year: time.timeOn ? time.year : null,
            say: setNotice,
            ...(biomeView.legend && biomeKeys.length > 0
              ? {
                  legend: biomeKeys.map((k) => ({
                    name: k.biome.name,
                    colour: k.colour,
                    pattern: biomeView.patterns ? k.biome.pattern : null,
                  })),
                }
              : {}),
          });
        }}
        onCopyView={copyView}
        canExplore={found.ready && canWrite}
        exploring={exploring}
        onExplore={toggleExploring}
        hasTime={time.chronicles.length > 0}
        timeOn={time.timeOn}
        onTime={() => {
          time.setTimeOn(!time.timeOn);
          time.setPin(null);
        }}
        layersOpen={bar.open === "layers"}
        onLayers={() => bar.toggle("layers")}
        onEdit={() => (editing ? stopEditing() : startEditing())}
        onChange={change}
        onRemove={() => void file.removeMap()}
        onTerrain={canTerrain ? () => setTerrainOpen(true) : undefined}
        onAddShapes={() => svgPicker.current?.click()}
        onKeys={openKeySheet}
      />

      {editing && (
        <MapTools
          tool={tool}
          phone={phone}
          schematic={schematic}
          placeReason={found.ready ? null : "Needs an AI model and key"}
          findReason={hasPicture ? null : "Needs a map picture"}
          pathsReason={pathsReason}
          splitReason={splitReason}
          biomesReason={biomesReason}
          waysOut={{
            onAddPicture: () => bar.show("layers"),
            ...(sphere && view && view.kind !== "plate"
              ? { onFlat: () => setView(switchView(view, "plate", size.width, size.height)) }
              : {}),
          }}
          onTool={chooseTool}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={undo}
          onRedo={redo}
          onKeys={openKeySheet}
          picking={groups.picking}
          pickMode={groups.pickMode}
          onPickMode={groups.setPickMode}
          drawBy={drawBy}
          onDrawBy={(t, w) => {
            chooseTool(t);
            setDrawBy(t, w);
          }}
          magneticReason={magneticReason}
          onSelectAll={() => groups.selectAll()}
          onPicking={(on) => {
            if (!on) return groups.clearPicks();
            chooseTool("select");
            groups.setPicks(selected ? [selected] : []);
            setSelected(null);
            groups.setPicking(true);
          }}
        />
      )}

      <OfflineCopy at={file.offlineAt} className="map-offline" />
      {/* The frame takes the focus when the map is pressed, so the map's keys act on it. */}
      <div
        className="map-frame"
        ref={frame}
        tabIndex={0}
        role="region"
        aria-label="The map"
        onDragOver={(e) => {
          if (editing && e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDrop={(e) => {
          const svg = [...e.dataTransfer.files].find((f) => /\.svg$/i.test(f.name));
          if (!editing || !svg) return;
          e.preventDefault();
          void startSvgImport(svg);
        }}
      >
        <input
          ref={svgPicker}
          type="file"
          accept=".svg,image/svg+xml"
          hidden
          aria-label="An SVG file of shapes"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = "";
            if (picked) void startSvgImport(picked);
          }}
        />
        <canvas ref={draw.glCanvas} className="map-canvas" />
        <canvas
          ref={draw.featureCanvas}
          className="map-canvas map-feature-canvas"
          aria-hidden="true"
        />
        <MapContextMenu
          menu={menu}
          open={menuOpen}
          disabled={menuOff}
          onOpenChange={(open) => {
            setMenuOpen(open);
            if (!open) setMenuAt(null);
          }}
          onClosed={() =>
            frame.current?.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
          }
        >
          <canvas
            ref={draw.topCanvas}
            className={`map-canvas map-top tool-${editing ? tool : "read"}`}
            {...pointer.handlers}
            onPointerDown={(e) => {
              // A touch press, or one with Shift held, leaves the next right-click alone.
              setMenuOff(e.pointerType !== "mouse" || e.shiftKey);
              pointer.handlers.onPointerDown(e);
            }}
            onContextMenu={(e) => {
              if (menuOff || e.shiftKey) return;
              const at = pointOn(e.currentTarget, e);
              const v = viewRef.current && makeView(viewRef.current, size.width, size.height);
              pointer.endHover();
              const picked = pointer.pickAt(at);
              // On a selected group, the menu is the piece's under the pointer.
              const piece =
                picked?.kind === "group" ? shapeAt(draw.shapes.current, [at.x, at.y]) : null;
              setMenuAt({
                target:
                  picked?.kind === "groupName"
                    ? { kind: "nothing" }
                    : piece
                      ? { kind: "feature", feature: piece }
                      : menuTargetOf(picked),
                at: v ? v.unproject(at.x, at.y) : null,
              });
            }}
            onDoubleClick={(e) => {
              // A double-click on a piece of a group goes inside, to that piece.
              if (!editing || tool !== "select") return;
              const at = pointOn(e.currentTarget, e);
              // The piece under the pointer, past the group's name written over it.
              const ids = new Set(map.features.map((f) => f.id));
              const shapes = draw.shapes.current.filter((s) => ids.has(s.id));
              groups.goInside(shapeAt(shapes, [at.x, at.y]));
            }}
          />
        </MapContextMenu>
        <canvas ref={draw.liveCanvas} className="map-canvas map-live" aria-hidden="true" />
        {svgImport && editing && view && (
          <SvgImport
            map={map}
            importing={svgImport}
            view={view}
            size={size}
            phone={phone}
            onChange={setSvgImport}
            onImport={finishSvgImport}
            onCancel={() => {
              setSvgImport(null);
              frame.current?.focus({ preventScroll: true });
            }}
          />
        )}
        {editing && heatImage && view && (
          <HeatBrush
            map={map}
            image={heatImage}
            view={view}
            size={size}
            phone={phone}
            onSaved={(next) => {
              const now = file.mapRef.current;
              if (!now) return;
              change(
                linkTerrain(now, {
                  ...now,
                  images: now.images.map((i) => (i.id === next.id ? next : i)),
                }),
              );
            }}
            onDone={() => {
              setHeatPainting(null);
              frame.current?.focus({ preventScroll: true });
            }}
          />
        )}
        {!heatImage && view && (!editing || tool === "select") && (
          <HeatRead
            map={map}
            view={view}
            size={size}
            shownImages={shownImages}
            hidden={hiddenNow}
            frame={frame}
          />
        )}
        {placingImage && view && shownImages.has(placingImage.id) && (
          <ImageFrame
            space={planarSpace(map.space)}
            image={placingImage}
            view={view}
            size={size}
            phone={phone}
            onPreview={setPlacingDraft}
            onCommit={(next) => {
              const now = file.mapRef.current;
              if (!now) return;
              change({
                ...now,
                images: now.images.map((i) => (i.id === next.id ? next : i)),
              });
            }}
            onDone={() => {
              setFramed(null);
              frame.current?.focus({ preventScroll: true });
            }}
          />
        )}
        {editing && tool === "select" && view && shapeEdit.detail.ghost && (
          <DetailGhost lines={shapeEdit.detail.ghost} view={view} size={size} />
        )}
        {editing && tool === "select" && view && (
          <ShapeFrame
            edit={shapeEdit}
            map={map}
            mapRef={file.mapRef}
            view={view}
            size={size}
            phone={phone}
            change={change}
            beginStep={file.beginStep}
          />
        )}
        {editing &&
          (tool === "select" || tool === "label") &&
          view &&
          feature?.kind === "label" &&
          !selectedLocked &&
          !hiddenNow.has(feature.layer) &&
          groups.several.length <= 1 &&
          !groups.picking && (
            <LabelFrame
              label={labelDraft?.id === feature.id ? labelDraft : feature}
              view={view}
              size={size}
              phone={phone}
              onPreview={setLabelDraft}
              onCommit={(next) => file.setFeature(next)}
              onDone={() => {
                setSelected(null);
                frame.current?.focus({ preventScroll: true });
              }}
            />
          )}
        {relief && map.terrain && tool !== "paths" && (
          <Suspense fallback={null}>
            <ReliefLayer map={map} view={view} size={size} />
          </Suspense>
        )}
        {map.terrain && (
          <span
            className={staleHints ? "terrain-chip is-stale" : "terrain-chip"}
            role="group"
            aria-label="Terrain"
          >
            {editing && (
              <Tip
                label={
                  staleHints
                    ? "The hints changed since the height map was built"
                    : "Adjust the height map in Terrain"
                }
              >
                <button
                  type="button"
                  onClick={() => (staleHints && phone ? bar.show("setup") : setTerrainOpen(true))}
                >
                  {staleHints && <i className="terrain-amber" aria-hidden />}
                  <Mountain size={14} aria-hidden />{" "}
                  {staleHints
                    ? phone
                      ? "Out of date"
                      : "Terrain · out of date"
                    : `Terrain · ${terrainName}`}
                </button>
              </Tip>
            )}
            <Tip label="Draws the terrain as light and shade" keys={shortcutText("map.relief")}>
              <button type="button" aria-pressed={relief} onClick={() => setRelief(!relief)}>
                Relief
              </button>
            </Tip>
          </span>
        )}
        {terrainOpen && canTerrain && (
          <Suspense fallback={null}>
            <TerrainDialog
              map={map}
              picture={
                picturesOf(map.images)
                  .reverse()
                  .find((i) => shownImages.has(i.id)) ?? null
              }
              drawn={shown.resolved.map((r) => r.feature)}
              styles={styles}
              onDone={setMapTerrain}
              onHints={setTerrainFromHints}
              onCancel={() => setTerrainOpen(false)}
            />
          </Suspense>
        )}
        <MapHover hovered={menuOpen ? null : hovered} editing={editing} frame={size} />
        {view && placing && (
          <GhostPins
            ghosts={place.ghosts}
            view={view}
            size={size}
            picked={pickedGhost}
            onPick={(key) => {
              setPickedGhost(key);
              bar.show("place");
            }}
          />
        )}
        {makingEntry && makingFor && (
          <FeatureEntryDialog
            name={makingEntry.name}
            body={makingEntry.body}
            folder={folderFor(map, makingFor.kind, file.names)}
            onClose={() => setMakingEntry(null)}
            onMade={(path, title) => {
              setMakingEntry(null);
              const now = file.mapRef.current?.features.find((f) => f.id === makingFor.id);
              if (now) file.link(now, path, title);
              refresh();
            }}
          />
        )}
        {view && (
          <DiscoveryPins
            items={found.items}
            view={view}
            size={size}
            open={openFound}
            onOpen={(d) => {
              setSelected(null);
              setOpenFound(d);
            }}
          />
        )}
        {exploring && view && (
          <>
            <AlongBand x={explore} view={view} size={size} />
            <SpotPins x={explore} view={view} size={size} onPick={pickSpot} />
            <ExploreBar x={explore} phone={phone} onList={() => showPanel("explore")} />
            <ExploreKeys
              x={explore}
              frame={frame}
              canAsk={askReason(explore, discovery.seeking) === null}
              ask={askChosen}
              cardOpen={openFound !== null}
              closeCard={() => setOpenFound(null)}
              sheetOpen={phone && bar.open === "explore"}
              closeSheet={bar.hide}
              onCursor={(spot) => phone && openExplore(spot.at)}
            />
          </>
        )}
        {exploring && discovery.failed && !discovery.seeking && !openFound && (
          // Why asking found nothing is said over the map too, where the eye is.
          <p className="map-hint map-hint-failed" role="alert">
            {discovery.failed}
          </p>
        )}
        <FocusBox box={box} focusing={focusing} onCancel={() => setFocusing(false)} />
        {/* While a box is marked, its hint and Cancel take the Turn bar's place at the top. */}
        {turning && !focusing && view?.kind === "projected" && (
          <TurnBar
            phone={phone}
            exact={turnExact}
            onExact={() => setTurnExact(!turnExact)}
            focusing={focusing}
            onFocus={() => setFocusing(!focusing)}
            onUpright={() => setView(turnTo(view, [view.rotate[0], 0, 0]))}
            onDone={stopTurning}
          />
        )}
        {turnExact && view?.kind === "projected" && (
          <TurnPanel
            rotate={view.rotate}
            onTurn={(rotate) => setView(turnTo(view, rotate))}
            focusing={focusing}
            onFocus={() => setFocusing(!focusing)}
            onClose={() => setTurnExact(false)}
          />
        )}
        {turnExact && (view?.kind === "globe" || view?.kind === "plate") && (
          <CentrePanel view={view} onView={setView} onClose={() => setTurnExact(false)} />
        )}
        <MapViewControls
          phone={phone}
          sphere={sphere}
          view={view}
          size={size}
          onView={setView}
          turning={turning}
          onTurning={(on) => (on ? setTurning(true) : stopTurning())}
          onExact={() => {
            if (view?.kind === "projected") setTurning(true);
            setTurnExact(true);
          }}
          onSpin={(degrees) => view && setView(spinBy(view, degrees))}
          onStopFocus={() => setFocusing(false)}
          onZoom={zoom}
          onWhole={whole}
        />
        {biomeView.legend && (legendKeys.length > 0 || suggestLegend?.scale) && (
          <BiomeLegendCard
            keys={legendKeys}
            phone={phone}
            scale={editing && tool === "biomes" ? (suggestLegend?.scale ?? null) : null}
          />
        )}
        {editing && tool === "select" && shapeEdit.inPoints && (
          <PointsStrip edit={shapeEdit} total={shapeEdit.pointCount} can={shapeEdit.canFrame()} />
        )}
        {editing &&
          !shapeEdit.inPoints &&
          (groups.picking || groups.several.length > 1 || groups.areaNote) && (
            <PickStrip
              count={groups.several.length}
              canGroup={groups.reason === null}
              addTo={groups.addTo}
              note={groups.areaNote}
              onCancel={groups.clearPicks}
              onGroup={() => groups.group()}
            />
          )}
        {said && (
          <p className="map-hint map-said" role="status">
            {said}
          </p>
        )}
        {/* A balloon at the foot of the map, so it takes no room from the map */}
        {notice && (
          <div className="map-notice" role="status" ref={noticeRoom}>
            <span className="map-notice-message">{notice}</span>
            <IconButton
              label="Dismiss"
              icon={X}
              size="sm"
              className="map-notice-close"
              onClick={() => setNotice(null)}
            />
          </div>
        )}

        {editing && tool === "find" && hasPicture && (
          <Suspense fallback={null}>
            <FindAreas
              map={map}
              mapRef={file.mapRef}
              change={change}
              view={view}
              size={size}
              frame={frame}
              shownImages={shownImages}
              resolved={shown.resolved}
              hidden={hiddenNow}
              locked={locked}
              activeLayer={activeLayer}
              onActiveLayer={setActiveLayer}
              selected={selected}
              onSelect={setSelected}
              onSelectSeveral={(ids) => {
                setSelected(null);
                groups.setPicks(ids);
              }}
              snap={snap}
              styles={styles}
              titleOf={titleOf}
              handle={findRef}
              onSteps={setFindSteps}
              say={say}
            />
          </Suspense>
        )}

        {editing && tool === "paths" && pathsReason === null && (
          <Suspense fallback={null}>
            <FindPaths
              map={map}
              mapRef={file.mapRef}
              change={change}
              view={view}
              size={size}
              frame={frame}
              shownImages={shownImages}
              resolved={shown.resolved}
              hidden={hiddenNow}
              locked={locked}
              activeLayer={activeLayer}
              onActiveLayer={setActiveLayer}
              selected={selected}
              onSelect={setSelected}
              onSelectSeveral={(ids) => {
                setSelected(null);
                groups.setPicks(ids);
              }}
              onGroup={(ids) => groups.group(ids)}
              snap={snap}
              joinPaths={joinPaths}
              curve={curve}
              onCurve={setCurveOn}
              styles={styles}
              titleOf={titleOf}
              handle={pathsRef}
              onSteps={setFindSteps}
              say={say}
              relief={relief}
              onRelief={setRelief}
              onTerrain={() => setTerrainOpen(true)}
            />
          </Suspense>
        )}

        {editing && tool === "biomes" && biomesReason === null && (
          <Suspense fallback={null}>
            <SuggestBiomes
              map={map}
              mapRef={file.mapRef}
              change={change}
              view={view}
              size={size}
              frame={frame}
              shownImages={shownImages}
              resolved={shown.resolved}
              hidden={hiddenNow}
              styles={styles}
              addStyles={addStyles}
              handle={suggestRef}
              onSteps={setFindSteps}
              onLegend={setSuggestLegend}
              onTerrain={() => setTerrainOpen(true)}
              startView={climateStart}
              onKeepHeat={(field) => void keepClimateHeat(field)}
              undoMap={file.undo}
              say={say}
            />
          </Suspense>
        )}

        {editing && !toolsTold && tool === "select" && !selected && (
          <p className="map-first-hint" role="status">
            {phone
              ? "Pick a tool below. More tools has Label, Measure and Find & suggest."
              : "Pick a tool on the left, or press ? for the keys."}{" "}
            <button
              type="button"
              className="plain"
              onClick={() => {
                setToolsTold(true);
                try {
                  localStorage.setItem(TOOLS_TOLD, "1");
                } catch {
                  // Shown again next time, then.
                }
              }}
            >
              Got it
            </button>
          </p>
        )}
        {editing && tool === "select" && !focusing && shapeEdit.inPoints && (
          <PointsOptions
            edit={shapeEdit}
            names={(shapeEdit.pointsOf ?? [])
              .map((fid) => {
                const f = map.features.find((x) => x.id === fid);
                return f ? titleOf(f) || (f.kind === "zone" ? "a zone" : "a path") : "";
              })
              .join(", ")}
            mode={groups.pickMode}
            onMode={groups.setPickMode}
            touch={phone}
          />
        )}
        {editing &&
          tool === "select" &&
          !focusing &&
          !shapeEdit.inPoints &&
          (phone ? groups.picking : toolsTold) && (
            <PickOptions
              mode={groups.pickMode}
              onMode={groups.setPickMode}
              onSelectAll={() => groups.selectAll()}
              touch={phone}
              extra={
                !phone && shapeEdit.whole.length > 0 ? (
                  <>
                    <TurnFlipButtons edit={shapeEdit} can={shapeEdit.canFrame()} />
                    {shapeEdit.lined.length > 0 && (
                      <button
                        type="button"
                        className="quiet"
                        onClick={() => shapeEdit.enterPoints()}
                      >
                        Edit points
                      </button>
                    )}
                  </>
                ) : null
              }
            />
          )}
        {editing && (
          <MapHints
            tool={tool}
            sketch={sketch}
            measured={measured}
            sphere={sphere}
            curve={curve}
            way={way}
            onWay={(w) => (tool === "path" || tool === "zone") && setDrawBy(tool, w)}
            magneticReason={magneticReason}
            reach={reach}
            onReach={setReach}
            layer={
              tool === "zone" && biomeById(zoneBiome, custom)
                ? "Biomes"
                : (map.layers.find((l) => l.id === activeLayer)?.name ?? "")
            }
            biome={
              tool === "zone" ? (
                <BiomePicker value={zoneBiome} onChange={setZoneBiome} custom={custom} compact />
              ) : null
            }
            snap={
              tool === "path" || tool === "zone" || tool === "marker" ? (
                <SnapControl
                  snap={snap}
                  onSnap={setSnap}
                  targets={snapTargets}
                  onTargets={setSnapTargets}
                />
              ) : null
            }
            layerPicker={
              (tool === "zone" && biomeById(zoneBiome, custom)) ||
              !(
                tool === "path" ||
                tool === "zone" ||
                tool === "marker" ||
                tool === "label"
              ) ? null : (
                <LayerPicker
                  map={map}
                  value={activeLayer}
                  locked={locked}
                  onChange={setActiveLayer}
                />
              )
            }
            onCurve={setCurveOn}
            onFinish={finish}
            onClear={() => setSketch([])}
            onSize={async () => {
              const next = await askSize(map, measured ? sketch : null, dialogs);
              if (next) change(next);
            }}
          />
        )}

        {!editing && (
          <OpenDiscovery
            map={id}
            discovery={discovery}
            onKept={(path) => {
              setNotice(`Kept as a new entry, ${path}, with a marker. Both are unsaved changes.`);
              refresh();
              void file.reloadMap();
            }}
          />
        )}
      </div>

      {time.timeOn && time.chronicleId && (
        <TimeBar
          chronicles={time.chronicles}
          chosen={time.chronicleId}
          onChoose={(next) => {
            time.setChosen(next);
            time.setYear(null);
            time.setPin(null);
          }}
          time={time.seen}
          year={time.year ?? 0}
          onYear={time.moveTo}
          stops={shown.stops}
          editing={editing}
          showAll={time.showAll}
          onShowAll={time.setShowAll}
          onClose={() => time.setTimeOn(false)}
        />
      )}
    </div>
  );
}
