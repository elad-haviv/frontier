/**
 * The map: the world on a 2D canvas, as a globe or a flat map. Drag turns the globe (or pans the
 * flat map), the wheel and a pinch zoom, the arrow keys do the same from the keyboard. While a
 * gesture is under way the picture is drawn smaller and without smoothing, and redrawn properly
 * a moment after it stops, so dragging stays smooth.
 *
 * In a comparison it draws the world twice, before and after, joined at a draggable split (or
 * either one alone).
 */
import {
  type KeyboardEvent as ReactKey,
  type PointerEvent as ReactPointer,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type Grid,
  NO_DATA,
  type RenderWorld,
  type ViewId,
  PREVIEW_N,
  type Vec3,
  airlessOf,
  cellPixels,
  colourCells,
  detailAmount,
  flatScale,
  globeRadius,
  makeGrid,
  pickFlat,
  pickGlobe,
  worldOf,
} from "../../wizard/index.ts";
import type { Frame } from "../../wizard/engine/index.ts";
import {
  type Camera,
  INITIAL_CAMERA,
  type MapMode,
  type Marker,
  type Overlays,
  type MapPick,
  type TravelDraw,
  drawOverlays,
  drawTravel,
  paintCells,
  splitBuffers,
} from "./mapDraw.ts";
import type { SpeciesKind } from "../../wizard/stages/lifeIds.ts";
import type { ResourceId } from "../../wizard/stages/resourceIds.ts";
import type { CivViewOptions } from "../../wizard/render/civ.ts";
import { type CivDraw, NO_CIV, drawCiv, hatchPeople } from "./civ/draw.ts";
import { type MonthValue, monthOf } from "./viewModel.ts";
import { drawTectonics } from "./tectonics/draw.ts";
import type { TectonicsDraw } from "./tectonics/model.ts";
import {
  type IconMemo,
  type LabelBox,
  type MapPins,
  drawPins,
  pinMarkBoxes,
  lookAt,
  nearestPin,
  pressOutcome,
} from "./features/mapPins.ts";
import {
  type MarkerDraw,
  NOTHING_SEEN,
  type PlacesSeen,
  sameSeen,
  useIconsLoaded,
} from "./features/markerIcons.ts";
import {
  type LockMask,
  type MapPaint,
  hatchInto,
  lockColours,
  ringSize,
} from "./tools/mapTools.ts";

export type CompareShow = "split" | "before" | "after";

/** The boxes of what sits over the map (marked `data-occupies`), in the picture's pixels. */
function occupiedBoxes(box: HTMLElement | null, scale: number): LabelBox[] {
  if (!box) return [];
  const at = box.getBoundingClientRect();
  return [...box.querySelectorAll<HTMLElement>("[data-occupies]")].flatMap((el, i) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return [];
    return [
      {
        id: `occupied-${i}`,
        x: (r.left - at.left - 4) * scale,
        y: (r.top - at.top - 4) * scale,
        w: (r.width + 8) * scale,
        h: (r.height + 8) * scale,
        rank: -2,
      },
    ];
  });
}

export interface MapViewProps {
  frame: Frame | null;
  /** In a comparison: the two worlds to show; `frame` is then ignored. */
  compare: { before: Frame; after: Frame } | null;
  show: CompareShow;
  seaM: number;
  view: ViewId;
  month: MonthValue;
  /** Which resource the resources view shows. */
  resource?: ResourceId | undefined;
  /** What the Life view shows: a map of the world, or one species' range, and its place in the food chain. */
  life?: { layer: string; role?: SpeciesKind | undefined } | undefined;
  /** What the Civilisations layer shows (the map, the moment, the colours) and what it draws over it. */
  civView?: CivViewOptions | undefined;
  civ?: CivDraw | undefined;
  /** In a comparison: the layer's options and overlay for each half. */
  civPair?:
    | {
        before: { view: CivViewOptions; draw: CivDraw };
        after: { view: CivViewOptions; draw: CivDraw };
      }
    | undefined;
  /** Whole-world maps (plant cover, population): the places' own dots are left off, settlements stay. */
  quiet?: boolean | undefined;
  /** The sea-level column is drawn, so the picture stops short of it. Default true. */
  seaRoom?: boolean | undefined;
  mode: MapMode;
  overlays: Overlays;
  meta: Record<string, { name?: string | undefined }>;
  /** The brush: when it is on, one pointer paints and two still pan and zoom. */
  paint?: MapPaint | undefined;
  /** Cells a locked area covers: drawn as hatching over the map. */
  lockMask?: LockMask | null | undefined;
  /** The places of the world: drawn over the map, picked by a click, moved by a drag. */
  pins?: MapPins | undefined;
  /** The travel tool's route and ends, and the outlines of the regions, drawn over the map. */
  travel?: TravelDraw | undefined;
  /** While on, a click on the map (not a drag) sets a point instead of picking a place. */
  pick?: MapPick | undefined;
  /** The plates' boundaries, arrows and hotspots, drawn over the map when given. */
  tectonics?: TectonicsDraw | undefined;
  /** The Plates layer's step of the timeline (the present when left out). */
  tectonicStep?: number | undefined;
  /** How opaque the places, rivers and routes are drawn (1 when left out): the Plates layer fades them. */
  overlayAlpha?: number | undefined;
  /** A click on the map (not a drag) that hit no place: told where on the world it was. */
  onGround?: ((at: Vec3) => void) | undefined;
  /** The id of a text that describes the map for a screen reader. */
  describedBy?: string | undefined;
  /** The marker set the places are drawn with; none draws the wizard's own shapes. */
  markerSet?: MarkerDraw | null | undefined;
  /** Told what the map drew of the places (which kinds as icons, any dots), for the key. */
  onPlacesSeen?: ((seen: PlacesSeen) => void) | undefined;
  children?: ReactNode;
}

const ZOOM_MAX = 8;
/** The most pixels a drawing of the map may have (about 1500 x 2400: a laptop at 1.5x), less with made-up detail, which costs more. */
const PIXEL_BUDGET = 3_600_000;
const DETAIL_PIXEL_BUDGET = 1_800_000;

/**
 * The device pixels to a CSS pixel to draw the map at: the screen's own up to 2, but never more
 * pixels than the budget, so a dense screen's redraw costs about what it always did; the budget
 * shrinks smoothly as detail (0 to 1) comes in, so zooming never makes the picture jump in size.
 */
export function pixelRatioFor(cssW: number, cssH: number, device: number, detail: number): number {
  const budget = PIXEL_BUDGET + (DETAIL_PIXEL_BUDGET - PIXEL_BUDGET) * detail;
  const fits = Math.sqrt(budget / Math.max(1, cssW * cssH));
  return Math.max(1, Math.min(device, 2, fits));
}

/** The views that are a picture of kinds of ground: zoomed in, they get made-up detail, not a soft blend of cells. */
export const DETAIL_VIEWS: ReadonlySet<ViewId> = new Set<ViewId>(["satellite", "biomes"]);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function worldFor(frame: Frame, seaM: number): RenderWorld {
  return worldOf(
    makeGrid(frame.n),
    frame.rasters,
    seaM,
    frame.body === "moon" ? airlessOf(frame.rasters) : undefined,
  );
}

const GREY = (grid: Grid): Uint8ClampedArray => {
  const c = new Uint8ClampedArray(grid.count * 4);
  for (let i = 0; i < grid.count; i++) {
    c[i * 4] = NO_DATA[0];
    c[i * 4 + 1] = NO_DATA[1];
    c[i * 4 + 2] = NO_DATA[2];
    c[i * 4 + 3] = 255;
  }
  return c;
};

export function MapView(props: MapViewProps) {
  const {
    frame,
    compare,
    show,
    seaM,
    view,
    month,
    resource,
    life,
    civView,
    civ = NO_CIV,
    civPair,
    quiet,
    seaRoom = true,
    mode,
    overlays,
    meta,
    paint,
    lockMask,
    pins,
    travel,
    pick,
    tectonics,
    tectonicStep,
    overlayAlpha = 1,
    onGround,
    describedBy,
    markerSet = null,
    onPlacesSeen,
  } = props;
  // A picture of the marker set that arrives is drawn at once.
  const iconsLoaded = useIconsLoaded();
  const lastSeen = useRef<PlacesSeen>(NOTHING_SEEN);
  // Which places were icons at the last full drawing: kept while the map is dragged.
  const iconMemo = useRef<IconMemo>({ icons: null });
  const tellSeen = (seen: PlacesSeen) => {
    if (sameSeen(seen, lastSeen.current)) return;
    lastSeen.current = seen;
    onPlacesSeen?.(seen);
  };
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const camera = useRef<Camera>(structuredClone(INITIAL_CAMERA));
  const size = useRef({ w: 0, h: 0 });
  const [split, setSplit] = useState(0.5);
  const [hover, setHover] = useState<{ x: number; y: number; text: string } | null>(null);
  const markers = useRef<Marker[]>([]);
  const gesture = useRef({ moving: false, timer: 0 });
  const raf = useRef(0);

  const lockCols = useMemo(() => (lockMask ? lockColours(lockMask.cells) : null), [lockMask]);
  const ring = useRef<HTMLDivElement>(null);
  const stroking = useRef(false);
  // A press on the map that may become a click on a pin, a click that places one, or a pin drag.
  const press = useRef<{ id: string | null; x: number; y: number; moved: boolean } | null>(null);
  const dragPin = useRef<{ id: string; position: Vec3 } | null>(null);
  const pickPress = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  // A press that may turn out to be a click on the ground (for `onGround`), not a drag.
  const groundPress = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const monthArg = monthOf(month);
  const lifeLayer = life?.layer;
  const lifeRole = life?.role;
  const viewOptions = useMemo(
    () => ({
      month: monthArg,
      ...(resource ? { resource } : {}),
      ...(lifeLayer ? { life: lifeLayer } : {}),
      ...(lifeRole ? { lifeRole } : {}),
      ...(civView ? { civ: civView } : {}),
      ...(tectonicStep !== undefined ? { step: tectonicStep } : {}),
    }),
    [monthArg, resource, lifeLayer, lifeRole, civView, tectonicStep],
  );
  // Colours per cell: recomputed only when the data, the layer, the month or the sea level change.
  const main = useMemo(() => {
    if (!frame) return null;
    const world = worldFor(frame, seaM);
    return {
      world,
      colours: colourCells(view, world, viewOptions),
    };
  }, [frame, seaM, view, viewOptions]);
  const pair = useMemo(() => {
    if (!compare) return null;
    const make = (f: Frame, civ: CivViewOptions | undefined) => {
      const world = worldFor(f, seaM);
      return {
        world,
        colours: colourCells(view, world, civ ? { ...viewOptions, civ } : viewOptions),
      };
    };
    return {
      before: make(compare.before, civPair?.before.view),
      after: make(compare.after, civPair?.after.view),
    };
  }, [compare, seaM, view, viewOptions, civPair]);

  /** How much made-up detail the map shows now (0 to 1), by its zoom, in the CSS pixels (about). */
  const detailNow = (): number => {
    const g = main?.world.grid;
    if (!g || !DETAIL_VIEWS.has(view)) return 0;
    const { w, h } = size.current;
    const cam = camera.current;
    const perRadian = mode === "globe" ? globeRadius(w, h, cam.globe) : flatScale(w, h, cam.flat);
    return detailAmount(cellPixels(g, perRadian * 1.5));
  };

  const draw = (quality: "fast" | "good") => {
    const cv = canvas.current;
    if (!cv) return;
    const { w: cssW, h: cssH } = size.current;
    if (cssW < 4 || cssH < 4) return;
    const dpr = pixelRatioFor(cssW, cssH, window.devicePixelRatio || 1, detailNow());
    const scale = quality === "fast" ? 0.5 : dpr;
    const w = Math.max(2, Math.round(cssW * scale));
    const h = Math.max(2, Math.round(cssH * scale));
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const smooth = quality === "good";
    const cam = camera.current;
    let source: { world: RenderWorld; colours: Uint8ClampedArray } | null = main;
    let pixels;
    if (pair) {
      const a = paintCells(
        "a",
        mode,
        w,
        h,
        pair.before.world.grid,
        pair.before.colours,
        cam,
        smooth,
        DETAIL_VIEWS.has(view),
      );
      const b = paintCells(
        "b",
        mode,
        w,
        h,
        pair.after.world.grid,
        pair.after.colours,
        cam,
        smooth,
        DETAIL_VIEWS.has(view),
      );
      const from = show === "before" ? w : show === "after" ? 0 : split * w;
      pixels = splitBuffers(a, b, from);
      source = pair.after;
    } else {
      const grid = main?.world.grid ?? makeGrid(PREVIEW_N);
      pixels = paintCells(
        "a",
        mode,
        w,
        h,
        grid,
        main?.colours ?? GREY(grid),
        cam,
        smooth,
        DETAIL_VIEWS.has(view),
      );
      if (civ.hatch) {
        const m = paintCells(
          "hatch",
          mode,
          w,
          h,
          makeGrid(civ.hatch.n),
          civ.hatch.colours,
          cam,
          false,
        );
        hatchPeople(pixels, m, scale);
      }
      if (lockMask && lockCols) {
        const m = paintCells("lock", mode, w, h, makeGrid(lockMask.n), lockCols, cam, false);
        hatchInto(pixels, m, scale);
      }
    }
    ctx.putImageData(new ImageData(pixels.data as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
    if (source) {
      const feats = (compare ? (show === "before" ? compare.before : compare.after) : frame)
        ?.features;
      ctx.save();
      ctx.globalAlpha = overlayAlpha;
      const overlay = drawOverlays(
        ctx,
        mode,
        w,
        h,
        cam,
        {
          world: source.world,
          features: feats ?? [],
          overlays: quiet ? { ...overlays, features: false } : overlays,
          month: monthArg,
          forceWind: view === "wind",
          meta,
        },
        scale,
      );
      ctx.restore();
      if (tectonics && !compare) drawTectonics(ctx, mode, w, h, cam, tectonics, scale);
      // What lies over the map (the key, the pickers) is not written under.
      const occupied = occupiedBoxes(box.current, scale);
      let civBoxes: LabelBox[] = [];
      // The pins drawn (all, or only the picked one), so the names of states are kept off them.
      const shownPins = pins
        ? {
            points: overlays.features
              ? pins.points
              : pins.points.filter((p) => p.id === pins.selected),
            selected: pins.selected,
          }
        : null;
      const pinMarks =
        shownPins && !compare
          ? pinMarkBoxes(mode, w, h, cam, shownPins, scale, dragPin.current, markerSet)
          : [];
      if (compare && civPair) {
        // Both halves keep their borders and names, each on its own side of the split.
        const from = show === "before" ? w : show === "after" ? 0 : split * w;
        for (const [half, x0, x1] of [
          [civPair.before, 0, from],
          [civPair.after, from, w],
        ] as const) {
          if (x1 - x0 < 1) continue;
          ctx.save();
          ctx.beginPath();
          ctx.rect(x0, 0, x1 - x0, h);
          ctx.clip();
          drawCiv(ctx, mode, w, h, cam, half.draw, scale, occupied, "dark", pinMarks);
          ctx.restore();
        }
      } else if (!compare)
        civBoxes = drawCiv(ctx, mode, w, h, cam, civ, scale, occupied, "dark", pinMarks);
      ctx.save();
      ctx.globalAlpha = overlayAlpha;
      const placed =
        pins && shownPins && !compare
          ? drawPins(
              ctx,
              mode,
              w,
              h,
              cam,
              shownPins,
              scale,
              dragPin.current,
              [...civBoxes, ...occupied],
              markerSet,
              overlays.features ? tellSeen : undefined,
              iconMemo.current,
              gesture.current.moving,
            )
          : [];
      if (!(pins && !compare && overlays.features && markerSet)) tellSeen(NOTHING_SEEN);
      ctx.restore();
      if (travel && !compare) drawTravel(ctx, mode, w, h, cam, travel, scale);
      markers.current = [...overlay, ...placed].map((m) => ({
        ...m,
        x: m.x / scale,
        y: m.y / scale,
      }));
    } else if (overlays.graticule) {
      // An empty world still shows its grid, so the map is not just grey.
      drawOverlays(
        ctx,
        mode,
        w,
        h,
        cam,
        {
          world: worldOf(makeGrid(PREVIEW_N), {}, 0),
          features: [],
          overlays: { ...overlays, rivers: false, wind: false, features: false },
          month: "year",
          forceWind: false,
          meta,
        },
        scale,
      );
    }
  };

  // Draw after every render in which something changed; a gesture draws itself through `kick`.
  // (Hovering changes state too, which must not redraw the world, so the list is spelled out.)
  useEffect(() => {
    if (gesture.current.moving) return;
    draw("good");
  }, [
    main,
    pair,
    mode,
    overlays,
    show,
    split,
    view,
    monthArg,
    meta,
    lockMask,
    lockCols,
    pins?.points,
    pins?.selected,
    civ,
    civPair,
    travel,
    tectonics,
    overlayAlpha,
    markerSet,
    iconsLoaded,
  ]);

  // The observer outlives every render, so it calls the latest `draw` (the first render's would
  // see no world and leave only the grid after a resize).
  const drawRef = useRef(draw);
  drawRef.current = draw;
  useEffect(() => {
    // The canvas is the map less the strip the sea-level handle sits in, so the globe's disc
    // never goes under the handle.
    const el = canvas.current;
    if (!el) return;
    const measure = () => {
      size.current = { w: el.clientWidth, h: el.clientHeight };
      drawRef.current("good");
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The key opening or folding changes what the names must keep clear of.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const again = () => drawRef.current("good");
    el.addEventListener("toggle", again, true);
    return () => el.removeEventListener("toggle", again, true);
  }, []);

  /** Redraws now at gesture quality, and properly shortly after the gesture stops. */
  const kick = () => {
    gesture.current.moving = true;
    if (!raf.current) {
      raf.current = requestAnimationFrame(() => {
        raf.current = 0;
        draw("fast");
      });
    }
    window.clearTimeout(gesture.current.timer);
    gesture.current.timer = window.setTimeout(() => {
      gesture.current.moving = false;
      draw("good");
    }, 160);
  };
  useEffect(
    () => () => {
      window.clearTimeout(gesture.current.timer);
      cancelAnimationFrame(raf.current);
    },
    [],
  );

  // The features panel asks the map to turn to a place.
  const flySeq = pins?.fly?.seq;
  useEffect(() => {
    if (!pins?.fly) return;
    lookAt(camera.current, pins.fly.position);
    const span = pins.fly.span;
    if (span !== undefined) {
      // Zoom so that a cap of this angular radius fills about 70% of the shorter side.
      const { w, h } = size.current;
      const short = Math.min(w, h);
      const a = Math.max(span, 0.002);
      if (mode === "globe") {
        camera.current.globe.zoom = clamp(0.35 / (0.48 * Math.sin(Math.min(a, 1.2))), 1, ZOOM_MAX);
      } else {
        const s1 = Math.min(w / (2 * Math.PI), h / Math.PI);
        camera.current.flat.zoom = clamp((0.35 * short) / (a * s1), 1, ZOOM_MAX);
      }
    }
    kick();
  }, [flySeq]);

  // ---- Gestures -----------------------------------------------------------------------------------

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);

  const turn = (dx: number, dy: number) => {
    const { w, h } = size.current;
    const cam = camera.current;
    if (mode === "globe") {
      const R = globeRadius(w, h, cam.globe);
      cam.globe.lon -= dx / R;
      cam.globe.lat = clamp(cam.globe.lat + dy / R, -1.45, 1.45);
    } else {
      const s = flatScale(w, h, cam.flat);
      cam.flat.centreLon -= dx / s;
      cam.flat.centreLat = clamp((cam.flat.centreLat ?? 0) + dy / s, -1.4, 1.4);
    }
    kick();
  };

  const zoomBy = (factor: number) => {
    const cam = camera.current;
    if (mode === "globe") cam.globe.zoom = clamp(cam.globe.zoom * factor, 1, ZOOM_MAX);
    else cam.flat.zoom = clamp((cam.flat.zoom ?? 1) * factor, 1, ZOOM_MAX);
    kick();
  };

  // The wheel listener is put on once (it must not be passive), so it asks the latest `zoomBy`:
  // the first render's would draw the world as it was then, with nothing on it.
  const zoomRef = useRef(zoomBy);
  zoomRef.current = zoomBy;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomRef.current(Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [mode]);

  /** The point of the world under the pointer, or null off the globe. */
  const pointAt = (e: ReactPointer<HTMLDivElement>): Vec3 | null => {
    const rect = e.currentTarget.getBoundingClientRect();
    const { w, h } = size.current;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const cam = camera.current;
    return mode === "globe" ? pickGlobe(x, y, w, h, cam.globe) : pickFlat(x, y, w, h, cam.flat);
  };

  /** Moves the brush's ring under the pointer, sized to the brush; hidden for touch and off the globe. */
  const placeRing = (e: ReactPointer<HTMLDivElement> | null) => {
    const el = ring.current;
    if (!el) return;
    if (!e || !paint?.on || e.pointerType === "touch" || !pointAt(e)) {
      el.style.display = "none";
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const { w, h } = size.current;
    const cam = camera.current;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const flat = mode === "flat";
    const s = flat ? flatScale(w, h, cam.flat) : globeRadius(w, h, cam.globe);
    const lat = flat ? (cam.flat.centreLat ?? 0) - (y - h / 2) / s : 0;
    const { rx, ry } = ringSize(mode, paint.radius, s, lat);
    el.style.display = "block";
    el.style.width = `${2 * rx}px`;
    el.style.height = `${2 * ry}px`;
    el.style.transform = `translate(${x - rx}px, ${y - ry}px)`;
  };

  const endStroke = () => {
    if (!stroking.current) return;
    stroking.current = false;
    paint?.end();
  };

  const down = (e: ReactPointer<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-nodrag]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinch.current = 0;
    setHover(null);
    if (pick?.on && !paint?.on && pointers.current.size === 1 && e.button === 0) {
      // A click that sets a point: it counts only if it does not become a drag.
      pickPress.current = { x: e.clientX, y: e.clientY, moved: false };
      press.current = null;
    } else if (pins && !paint?.on && pointers.current.size === 1 && e.button === 0) {
      const rect = e.currentTarget.getBoundingClientRect();
      const hit = nearestPin(markers.current, e.clientX - rect.left, e.clientY - rect.top);
      // While a place is being added every click is for the map, a pin under it or not.
      press.current = {
        id: pins.placing ? null : (hit?.id ?? null),
        x: e.clientX,
        y: e.clientY,
        moved: false,
      };
    } else press.current = null;
    // Only a press on the map itself: one on the key or another control over the map is for that
    // control, and never reaches the ground under it.
    const onMap = e.target === e.currentTarget || e.target === canvas.current;
    groundPress.current =
      onGround && onMap && !pick?.on && !paint?.on && pointers.current.size === 1 && e.button === 0
        ? { x: e.clientX, y: e.clientY, moved: false }
        : null;
    if (paint?.on && pointers.current.size === 1 && (e.button === 0 || e.pointerType === "touch")) {
      stroking.current = true;
      paint.begin();
      // A finger waits for its first move, so the start of a pinch does not leave a dab.
      const at = e.pointerType === "touch" ? null : pointAt(e);
      if (at) paint.stamp(at, e.altKey);
    } else if (stroking.current) {
      // A second finger: stop painting and let the two pan and zoom.
      endStroke();
    }
  };
  const move = (e: ReactPointer<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const was = pointers.current.get(e.pointerId);
    placeRing(e);
    if (!was) {
      if (paint?.on) return;
      // Not dragging: the nearest marker within reach gives its label.
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      let best: Marker | null = null;
      let bestD = 12 * 12;
      for (const m of markers.current) {
        const d = (m.x - x) ** 2 + (m.y - y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = m;
        }
      }
      setHover((old) => (best ? { x: best.x, y: best.y, text: best.label } : old ? null : old));
      return;
    }
    const now = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, now);
    const pp = pickPress.current;
    if (pp && (pointers.current.size > 1 || Math.hypot(e.clientX - pp.x, e.clientY - pp.y) > 4))
      pp.moved = true;
    const gp = groundPress.current;
    if (gp && (pointers.current.size > 1 || Math.hypot(e.clientX - gp.x, e.clientY - gp.y) > 4))
      gp.moved = true;
    const pr = press.current;
    if (pr && pointers.current.size === 1) {
      if (!pr.moved && Math.hypot(e.clientX - pr.x, e.clientY - pr.y) > 4) pr.moved = true;
      // The picked pin follows the pointer; any other press turns the map as before.
      const pin =
        pr.moved && pr.id && pr.id === pins?.selected
          ? pins?.points.find((p) => p.id === pr.id)
          : null;
      if (pin?.movable) {
        const at = pointAt(e);
        if (at) {
          dragPin.current = { id: pin.id, position: at };
          kick();
        }
        return;
      }
    } else if (pr) pr.moved = true;
    if (stroking.current && pointers.current.size === 1) {
      const at = pointAt(e);
      if (at) paint?.stamp(at, e.altKey);
    } else if (pointers.current.size === 1) turn(now.x - was.x, now.y - was.y);
    else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (pinch.current > 0) zoomBy(d / pinch.current);
      pinch.current = d;
    }
  };
  const up = (e: ReactPointer<HTMLDivElement>) => {
    const pp = pickPress.current;
    if (pp && pointers.current.has(e.pointerId)) {
      pickPress.current = null;
      if (!pp.moved && pick?.on) {
        const at = pointAt(e);
        if (at) pick.onPick(at);
      }
    }
    const pr = press.current;
    // Whether the press was for a place (picked, moved or added): then it is not for the ground.
    let forPlace = false;
    if (pr && pins && pointers.current.has(e.pointerId)) {
      press.current = null;
      const dragged = dragPin.current;
      dragPin.current = null;
      const out = pressOutcome({
        pinId: pr.id,
        moved: pr.moved,
        dragging: dragged?.id ?? null,
        placing: pins.placing,
        selected: pins.selected,
      });
      if (out.kind === "move" && dragged) {
        pins.onMove(dragged.id, dragged.position);
        draw("good");
      } else if (out.kind === "pick") pins.onPick(out.id);
      else if (out.kind === "place") {
        const at = pointAt(e);
        if (at) pins.onPlace(at);
      } else if (out.kind === "unpick") pins.onPick(null);
      forPlace = out.kind === "move" || out.kind === "pick" || out.kind === "place";
    }
    const gp = groundPress.current;
    if (gp && pointers.current.has(e.pointerId)) {
      groundPress.current = null;
      if (!gp.moved && !forPlace && e.type === "pointerup") {
        const at = pointAt(e);
        if (at) onGround?.(at);
      }
    }
    pointers.current.delete(e.pointerId);
    pinch.current = 0;
    endStroke();
  };

  // Putting the brush down (or off, or switching stage) ends a stroke and hides the ring.
  useEffect(() => {
    if (!paint?.on) {
      if (stroking.current) {
        stroking.current = false;
      }
      placeRing(null);
    }
  }, [paint?.on]);

  // Escape ends picking, wherever the focus is.
  const cancelPick = pick?.on ? pick.onCancel : undefined;
  useEffect(() => {
    if (!cancelPick) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelPick();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cancelPick]);

  const key = (e: ReactKey<HTMLDivElement>) => {
    const step = 24;
    const map: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const m = map[e.key];
    if (m) {
      e.preventDefault();
      turn(m[0], m[1]);
    } else if (e.key === "+" || e.key === "=") zoomBy(1.25);
    else if (e.key === "-") zoomBy(0.8);
  };

  return (
    <div
      ref={box}
      className={`ww-map${paint?.on ? " is-painting" : ""}${pins?.placing || pick?.on ? " is-placing" : ""}`}
      data-sea={seaRoom ? undefined : "off"}
      role="group"
      aria-label="World map. Drag or use the arrow keys to turn it, the wheel or plus and minus to zoom."
      aria-describedby={describedBy}
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={() => {
        setHover(null);
        placeRing(null);
      }}
      onKeyDown={key}
    >
      <canvas ref={canvas} className="ww-canvas" aria-hidden="true" />
      {paint?.on && <div ref={ring} className="ww-brush-ring" aria-hidden="true" />}
      {pick?.on && pick.label && (
        <div className="ww-pickbar" role="status">
          <span>{pick.label}</span>
          {pick.onCancel && (
            <button
              type="button"
              className="ww-pickbar-cancel"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={pick.onCancel}
            >
              Cancel
            </button>
          )}
        </div>
      )}
      {hover && (
        <div className="ww-hover" style={{ left: hover.x, top: hover.y }} role="status">
          {hover.text}
        </div>
      )}
      {compare && show === "split" && <SplitHandle value={split} onChange={setSplit} />}
      {compare && (
        <>
          {show !== "after" && <span className="ww-side ww-side-before">Before</span>}
          {show !== "before" && <span className="ww-side ww-side-after">After</span>}
        </>
      )}
      {props.children}
    </div>
  );
}

function SplitHandle({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const drag = useRef(false);
  const set = (e: ReactPointer<HTMLDivElement>) => {
    // The split runs across the picture, which stops short of the sea-level strip.
    const parent = (
      e.currentTarget.parentElement!.querySelector(".ww-canvas") ?? e.currentTarget.parentElement!
    ).getBoundingClientRect();
    onChange(clamp((e.clientX - parent.left) / parent.width, 0.02, 0.98));
  };
  return (
    <div
      className="ww-split"
      data-nodrag
      role="slider"
      tabIndex={0}
      aria-label="Before and after split"
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-valuetext={`${Math.round(value * 100)}% before`}
      style={{ left: `calc((100% - var(--sea-room, 0px)) * ${value})` }}
      onPointerDown={(e) => {
        drag.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        set(e);
      }}
      onPointerMove={(e) => drag.current && set(e)}
      onPointerUp={() => (drag.current = false)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onChange(clamp(value - 0.05, 0.02, 0.98));
        else if (e.key === "ArrowRight") onChange(clamp(value + 0.05, 0.02, 0.98));
        else return;
        e.preventDefault();
      }}
    >
      <span aria-hidden="true">{"↔"}</span>
    </div>
  );
}
