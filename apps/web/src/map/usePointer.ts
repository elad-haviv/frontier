/**
 * The pointer on the map: binds the state machine of gesture.ts to the top canvas and carries out
 * its effects (taps, panning, pinching, dragging a marker, a corner, a "+" or the selected zone,
 * the box marked to focus on, and with a mouse, the hover: the cursor, the halo on the live
 * canvas, and while drawing, the line from the last point to the pointer).
 */
import {
  focusOn,
  makeView,
  moveBy,
  outline,
  panBy,
  pointInPolygon,
  type Position,
  type Shape,
  shapeAt,
  type Space,
  spinBy,
  turnBy,
  type View,
  type ViewState,
  zoomAt,
} from "@frontier/geo";
import { isLined, type MapFeature, type MapFile } from "@frontier/schema";
import { type RefObject, useEffect, useRef, useState } from "react";
import {
  type Effect,
  type GestureContext,
  type MarqueeShape,
  type GestureEvent,
  type GestureState,
  IDLE,
  kindOf,
  pick,
  type Point,
  type PointerKind,
  type Rect,
  step,
  type Target,
} from "./gesture.ts";
import { drawLive, type LiveInput } from "./live.ts";
import { boxRing, pickInside } from "./marquee.ts";
import type { PickHow } from "./pickMany.ts";
import { screenLines } from "./overlay.ts";
import { isCurved as isCurvedOf } from "./handles.ts";

type Point2 = [number, number];
import { type MapTime, type Resolved, writeShape } from "./time.ts";
import {
  addSketchPoint,
  dragShape,
  finishSketch,
  insertPoint,
  moveRings,
  moveZone,
  placeLabel,
  withRings,
  placeMarker,
  type Step,
  tapSelect,
  type Tool,
  traceLine,
  traceZone,
} from "./tools.ts";
import type { DrawWay } from "./drawBy.ts";
import { MagneticTrace, type TracePicture } from "./magneticTrace.ts";
import { focusIsFree } from "../keys.ts";
import { SNAP_REACH, type Snapped, snapAt, type SnapTargets } from "./snap.ts";
import { pointOn } from "./useMapView.ts";
import { joinedTo } from "./joins.ts";
import {
  allPoints,
  type Drawn,
  lineEnds,
  parseKey,
  placeOf,
  pointKey,
  type Pull,
  reshapeMap,
} from "./reshape.ts";

/** In points (stage 58): the shapes whose points are edited, and the points picked. */
export interface PointsInput {
  features: readonly string[];
  picked: ReadonlySet<string>;
  setPicked: (next: Set<string>) => void;
  /** Pull neighbours as it is now, or null when it is off. */
  pull: () => Pull | null;
  /** Leaves points: a tap on another feature picks it instead. */
  leave: () => void;
  /** A tap adds or takes away a point, as Shift does (the phone, which has no Shift). */
  toggle: boolean;
}

/** Two taps this close in time and place, on one path or zone, go into its points. */
const DOUBLE_TAP = { ms: 450, px: 12 };

/** What Find areas and Find paths hear from the pointer: taps, and where a mouse is. */
export interface FindPointer {
  tap(at: Point, how: { alt: boolean; shift: boolean; kind: PointerKind }): void;
  /** Where a mouse is over the map, or null when it left or the hover ended. */
  hover(at: Point | null): void;
  /** Find paths: the stop of the proposed route under a press, which a drag then moves. */
  grab?(at: Point, kind: PointerKind): number | null;
  dragStop?(index: number, at: Point): void;
  dropStop?(): void;
}

export function usePointer(p: {
  map: MapFile | null;
  mapRef: RefObject<MapFile | null>;
  viewRef: RefObject<ViewState | null>;
  setView: (view: ViewState) => void;
  size: { width: number; height: number };
  topCanvas: RefObject<HTMLCanvasElement | null>;
  /** The canvas above the features, for the hover halo. */
  liveCanvas: RefObject<HTMLCanvasElement | null>;
  /** The map's frame: a press gives it the focus, so the map's keys act. */
  frame: RefObject<HTMLElement | null>;
  shapes: RefObject<Shape[]>;
  coarse: { current: boolean };
  redrawNow: () => void;
  resolvedRef: RefObject<Resolved[]>;
  seenRef: RefObject<MapTime | null>;
  yearRef: RefObject<number | null>;
  editing: boolean;
  tool: Tool;
  selected: string | null;
  sketch: Position[];
  activeLayer: string;
  focusing: boolean;
  setFocusing: (focusing: boolean) => void;
  exploring: boolean;
  /** A click while exploring: where on the map and on the screen, and how. */
  explore: (
    position: Position | null,
    screen: Point,
    how: { shift: boolean; kind: PointerKind },
  ) => void;
  setFeature: (next: MapFeature, remember?: boolean) => void;
  beginStep: () => void;
  apply: (step: Step) => void;
  /** While the context menu is open, nothing is hovered. */
  paused: boolean;
  /** New paths and zones are curved: the rubber band shows the curve. */
  curve: boolean;
  /** Tells the page the kind of pointer that pressed the map, which sizes the "+" handles. */
  onPressKind: (kind: PointerKind) => void;
  /** Points of paths and zones snap to other paths and zones near them. */
  snap: boolean;
  /** What they snap to; left out: everything. */
  snapTargets?: SnapTargets;
  /** The Find areas tool, while it is on: it takes the taps and the hover. */
  find?: RefObject<FindPointer | null>;
  /** Changes the whole map: a group moved by a drag, as one step with `beginStep`. */
  change: (next: MapFile, remember?: boolean) => void;
  /**
   * The selected group, when one is selected and can be changed on the map; or everything picked
   * (stage 54), whose groups are `picked`: a drag on any of it moves it all.
   */
  group: { id: string; members: ReadonlySet<string>; picked?: ReadonlySet<string> } | null;
  /**
   * What a tap on a feature (or a group's name), or on nothing, selects: the page decides, by the
   * groups and by whether Shift or Ctrl/⌘ was held to pick several.
   */
  pickTap: (
    hit: string | null,
    how: { add: boolean; kind: PointerKind; piece: string | null },
  ) => void;
  /** The features lit with a hovered one: its group's, unless the selection is inside it. */
  haloIds: (feature: string) => ReadonlySet<string>;
  /**
   * A tap with the Select tool on no feature, while editing (stage 48): picks the image there to
   * place it, saying whether there was one.
   */
  tapImage?: (position: Position | null) => boolean;
  /** Turn is on (stage 51): a drag on the map turns the globe beneath a projection. */
  turning?: boolean;
  /** How the Select tool picks (stage 54): a click, or a drag drawing a box or a loop. */
  pickMode?: "click" | MarqueeShape;
  /**
   * A box or loop let go (stage 54): the features inside it (or with Alt, touching it), and
   * whether they replace what is picked, add to it (Shift) or are taken from it (Ctrl/⌘-Shift).
   */
  pickArea?: (found: string[], how: PickHow, shape: MarqueeShape) => void;
  /** Split with a line: the line drawn is finished, and cuts the zone (stage 55). */
  finishSplit?: () => void;
  /** In points (stage 58), or null outside them. */
  points?: PointsInput | null;
  /** A double-click or double tap on a path or zone: goes into its points (stage 58). */
  enterPoints?: (feature: string) => void;
  /** The frame's pivot (stage 58): where it is, and a drag on the map moves it. */
  pivot?: { at: () => Position | null; set: (at: Position) => void } | null;
  /**
   * How the Path or Zone tool draws (stage 71): Points, Freehand (a drag traces the line or loop)
   * or Magnetic (the line sticks to the edges in the pictures).
   */
  way?: DrawWay;
  /** The pictures shown, topmost last, which the magnetic lasso reads (stage 71). */
  tracePictures?: readonly TracePicture[];
  /** How far from the pointer, in screen pixels, the magnetic lasso looks for an edge. */
  reach?: number;
  /** Finishes the path or zone being drawn (Enter, a double-click, the first point tapped). */
  finishDraw?: () => void;
}) {
  /** The last tap with the Select tool, for a double tap. */
  const lastTap = useRef<{ at: Point; time: number; feature: string } | null>(null);
  /** The points dragged, as the drag began: so the drag never drifts (stage 58). */
  const pointsStart = useRef<{
    map: MapFile;
    drawn: Map<string, Drawn>;
    picked: Set<string>;
    pull: Pull | null;
  } | null>(null);
  /** The features as drawn now, by id. */
  const drawnNow = () =>
    new Map<string, Drawn>(p.resolvedRef.current.map((r) => [r.feature.id, r]));
  /** Alt held with the last pointer event: points go exactly where they are put. */
  const altHeld = useRef(false);
  /** Shift, Ctrl or ⌘ held as the map was pressed: a tap adds to what is picked. */
  const addHeld = useRef(false);
  /** Where each piece of a dragged group was when the drag began. */
  const groupStart = useRef<{
    group: string;
    pieces: { resolved: Resolved; points: Position[]; rings?: Position[][] | undefined }[];
    at: Position | null;
    /** Names of picked groups placed by hand, which move with them (stage 54). */
    names: { group: string; at: Position }[];
  } | null>(null);
  /** Shift held with the last pointer event: Find areas adds whatever its mode. */
  const shiftHeld = useRef(false);
  /** Ctrl or ⌘ held with the last pointer event: with Shift, a box takes away (stage 54). */
  const modHeld = useRef(false);
  /** What a zone tool would make (stage 55), on the live canvas. */
  const preview = useRef<NonNullable<LiveInput["preview"]> | null>(null);
  /** The box or loop being drawn to pick by, on the live canvas. */
  const marquee = useRef<NonNullable<LiveInput["marquee"]> | null>(null);
  /** Where the point being placed or dragged snaps to now, marked on the live canvas. */
  const snapMark = useRef<Snapped | null>(null);
  const { size, editing, tool, selected, focusing } = p;
  /** How the tool draws now: only Path and Zone have ways (stage 71). */
  const way: DrawWay =
    editing && (tool === "path" || tool === "zone") ? (p.way ?? "points") : "points";
  /** The sketch as it is now, ahead of the page's next render when the lasso adds to it. */
  const sketchNow = useRef(p.sketch);
  sketchNow.current = p.sketch;
  /** The magnetic lasso (stage 71), made once. */
  const traceRef = useRef<MagneticTrace | null>(null);
  /** This render's live painter and sketch adder, for the lasso's answers that come later. */
  const latest = useRef<{ paint: () => void; add: (points: Position[]) => void }>({
    paint: () => undefined,
    add: () => undefined,
  });
  latest.current = { paint: () => paintLive(), add: (points) => add(points) };
  traceRef.current ??= new MagneticTrace(() => latest.current.paint(), {
    now: () => sketchNow.current,
    add: (points) => latest.current.add(points),
  });
  const trace = traceRef.current;
  /** The finger over the map while tracing magnetically, for the loupe. */
  const loupeAt = useRef<Point | null>(null);
  /** The last click with the magnetic lasso, for a double-click. */
  const lastMagnetic = useRef<{ at: Point; time: number } | null>(null);
  /** A line being started (the press waits for its edge). */
  const starting = useRef(false);
  /** Space is held: a drag pans, even over the selected zone. */
  const spaceHeld = useRef(false);
  /** The shape on screen of what is dragged, as it was when the drag began. */
  const dragStart = useRef<{
    feature: string;
    points: Position[];
    /** A zone's other rings (stage 55), which move with it. */
    rings?: Position[][] | undefined;
  } | null>(null);
  /** The halo's target, and where the mouse is while drawing: the live canvas shows both. */
  const halo = useRef<Target | null>(null);
  const bandAt = useRef<Point | null>(null);
  const drawing = () =>
    editing &&
    (tool === "path" ||
      tool === "zone" ||
      tool === "measure" ||
      tool === "place" ||
      tool === "split") &&
    p.sketch.length > 0;
  const [box, setBox] = useState<Rect | null>(null);
  const machine = useRef<GestureState>(IDLE);
  /** What the mouse is over, and where it met it: kept until what it is over changes. */
  const [hovered, setHovered] = useState<{ target: Target; at: Point } | null>(null);
  const hoverKey = useRef("");
  /** The last mouse move with nothing pressed, waiting for the next frame. */
  const waiting = useRef<{ event: GestureEvent; frame: number } | null>(null);

  const viewNow = () => {
    const state = p.viewRef.current;
    return state ? makeView(state, size.width, size.height) : null;
  };
  const chosen = () => p.resolvedRef.current.find((r) => r.feature.id === selected)?.feature;
  const space = () => p.map?.space as Space | undefined;
  /** Sets the view at once, so a pan and a zoom in one step build on each other. */
  const moveView = (next: ViewState) => {
    (p.viewRef as { current: ViewState | null }).current = next;
    p.setView(next);
  };

  /**
   * The rubber band at a point of the screen: the sketch's outline with the pointer as its next
   * point, drawn by the same function as a finished feature. None off the globe.
   */
  function bandFor(at: Point | null): NonNullable<LiveInput["band"]> | null {
    const view = viewNow();
    const s = space();
    const magnetic = way === "magnetic";
    const position =
      at && view
        ? magnetic
          ? (view.unproject(at.x, at.y) ?? null)
          : (snapFor(at, null)?.at ?? view.unproject(at.x, at.y))
        : null;
    if (!view || !s || !drawing()) return null;
    if (!position && !magnetic) return null;
    // The magnetic lasso's band is its live line, wherever the pointer stuck (stage 71).
    const sketch = sketchNow.current;
    const points = magnetic
      ? [...sketch, ...trace.wire]
      : position
        ? [...sketch, position]
        : sketch;
    if (points.length < 2) return null;
    const curve = tool !== "measure" && tool !== "place" && tool !== "split" && p.curve;
    if (tool !== "zone" && tool !== "place") {
      return {
        line: screenLines(view, outline(s, points, { curve, closed: false }).line),
        closing: [],
      };
    }
    const o = outline(s, points, { curve, closed: true });
    const turn = o.spans[points.length - 1] ?? o.line.length - 1;
    return {
      line: screenLines(view, o.line.slice(0, turn + 1)),
      closing: screenLines(view, o.line.slice(turn)),
    };
  }

  /**
   * Where a point of the screen snaps to, while editing with snapping on and Alt not held; `skip`
   * is the feature whose point it is. Measuring does not snap.
   */
  function snapFor(at: Point, skip: string | null): Snapped | null {
    const view = viewNow();
    if (!view || !p.snap || altHeld.current || !editing || tool === "measure" || tool === "split")
      return null;
    // A path joined to the one being changed shares the dragged corner: snapping to it would
    // hold the corner where it was.
    const now = p.mapRef.current;
    const joined = new Set<string>();
    if (skip && now) {
      for (const j of joinedTo(now, skip)) joined.add(j.path);
      const own = now.features.find((f) => f.id === skip);
      if (own?.kind === "path") {
        if (own.startOn) joined.add(own.startOn);
        if (own.endOn) joined.add(own.endOn);
      }
    }
    return snapAt(
      view,
      p.resolvedRef.current.map((r) => r.feature).filter((f) => !joined.has(f.id)),
      p.shapes.current,
      [at.x, at.y],
      skip,
      SNAP_REACH,
      p.snapTargets,
    );
  }

  /** Features lit from outside the map, such as the Styles pane's row under the cursor. */
  const lit = useRef<readonly string[]>([]);
  const litAlone = useRef(false);
  /** `alone`: these only, not the rest of their groups. */
  function lightUp(ids: readonly string[], alone = false) {
    lit.current = ids;
    litAlone.current = alone;
    paintLive();
  }

  /**
   * Shows what a zone tool would make (stage 55): the features with their new shapes, and the
   * ids of those that would go, greyed. Null takes the preview away.
   */
  function showPreview(next: { features: MapFeature[]; gone: string[] } | null) {
    const view = viewNow();
    const s = space();
    if (!next || !view || !s) {
      preview.current = null;
      paintLive();
      return;
    }
    const rings: Point2[][] = [];
    const lines: Point2[][] = [];
    for (const f of next.features) {
      if (f.kind === "zone") {
        for (const ring of [f.points, ...(f.rings ?? [])]) {
          rings.push(
            ...screenLines(
              view,
              outline(s, ring as Position[], { curve: isCurvedOf(f), closed: true }).line,
            ),
          );
        }
      } else if (f.kind === "path") {
        lines.push(
          ...screenLines(view, outline(s, f.points, { curve: isCurvedOf(f), closed: false }).line),
        );
      }
    }
    const gone = new Set(next.gone);
    preview.current = {
      rings,
      lines,
      gone: p.shapes.current
        .filter((sh) => gone.has(sh.id) && sh.kind !== "marker")
        .map((sh) => (sh as { points: Point2[] }).points),
    };
    paintLive();
  }

  /** Draws the hover halo of a target, or clears it. */
  function drawHalo(target: Target | null) {
    halo.current = target;
    paintLive();
  }

  /** Draws the live canvas: the halo, and the rubber band. */
  function paintLive() {
    const target = halo.current;
    const canvas = p.liveCanvas.current;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(size.width * ratio))
      canvas.width = Math.round(size.width * ratio);
    if (canvas.height !== Math.round(size.height * ratio))
      canvas.height = Math.round(size.height * ratio);
    let corner: [number, number] | null = null;
    if (target?.kind === "corner") {
      const shape = chosen();
      const at = shape && isLined(shape) ? shape.points[target.vertex] : undefined;
      corner = at ? (viewNow()?.project(at) ?? null) : null;
    }
    // A "+" is ringed as a corner is.
    if (target?.kind === "insert") corner = viewNow()?.project(target.at) ?? null;
    if (target?.kind === "point" && p.mapRef.current) {
      const at = placeOf(drawnNow(), p.mapRef.current, {
        feature: target.feature,
        ring: target.ring,
        index: target.vertex,
      });
      corner = at ? (viewNow()?.project(at) ?? null) : null;
    }
    drawLive(canvas.getContext("2d")!, {
      width: size.width,
      height: size.height,
      shapes:
        target && target.kind !== "corner" && target.kind !== "insert" && target.kind !== "point"
          ? p.shapes.current.filter((s) => p.haloIds(target.feature).has(s.id))
          : litShapes(),
      corner,
      band: bandFor(bandAt.current),
      snap: snapMark.current,
      marquee: marquee.current,
      preview: preview.current,
      magnetic: magneticLive(),
      loupe: loupeLive(),
    });
  }
  /** The magnetic lasso's points and reach ring, on the live canvas (stage 71). */
  function magneticLive(): NonNullable<LiveInput["magnetic"]> | null {
    const view = viewNow();
    if (way !== "magnetic" || !view) return null;
    const sketch = sketchNow.current;
    const anchors: Point2[] = [];
    for (const n of [1, ...trace.anchors]) {
      const at = sketch[n - 1];
      const q = at ? view.project(at) : null;
      if (q && !anchors.some((a) => a[0] === q[0] && a[1] === q[1])) anchors.push(q);
    }
    const at = bandAt.current;
    return {
      anchors,
      reach: at && !loupeAt.current ? { at: [at.x, at.y], r: p.reach ?? 12 } : null,
    };
  }
  /** The loupe over the finger while tracing on a touch screen (stage 71). */
  function loupeLive(): NonNullable<LiveInput["loupe"]> | null {
    const view = viewNow();
    const at = loupeAt.current;
    if (!view || !at) return null;
    const r = 56;
    const zoom = 2;
    const part = trace.loupe(view, at, r, zoom);
    return part ? { at: [at.x, at.y], r, zoom, ...part } : null;
  }
  function litShapes() {
    if (lit.current.length === 0) return [];
    const ids = new Set(
      litAlone.current ? lit.current : lit.current.flatMap((id) => [...p.haloIds(id)]),
    );
    return p.shapes.current.filter((s) => ids.has(s.id));
  }
  // A point added, or taken back, moves the band with it.
  useEffect(() => paintLive(), [p.sketch, p.curve]);
  // The magnetic lasso reads the pictures shown, and starts again with each line (stage 71).
  const sphere = p.map?.space.kind === "sphere";
  useEffect(() => {
    if (way === "magnetic") trace.setPictures(p.tracePictures ?? [], sphere);
  }, [way, p.tracePictures, sphere]);
  useEffect(() => {
    if (p.sketch.length === 0) {
      trace.reset();
      paintLive();
    }
  }, [p.sketch.length === 0, way, tool]);

  /** Sets what is hovered, when it changed: the halo and the name follow. */
  function hover(hit: Target | null, at: Point) {
    // The frame's pivot has no name or halo of its own (stage 58).
    const target = hit?.kind === "pivot" ? null : hit;
    const key = target
      ? `${target.kind}:${target.feature}:${"vertex" in target ? target.vertex : ""}:${"segment" in target ? target.segment : ""}`
      : "";
    if (key === hoverKey.current) return;
    hoverKey.current = key;
    drawHalo(target);
    if (!target) {
      setHovered(null);
      return;
    }
    // A marker's name points at the marker; a path's or zone's at where the pointer met it.
    const marker = p.shapes.current.find((s) => s.id === target.feature && s.kind === "marker") as
      { at: [number, number] } | undefined;
    const point =
      target.kind !== "corner" &&
      target.kind !== "insert" &&
      target.kind !== "point" &&
      target.kind !== "line" &&
      marker
        ? { x: marker.at[0], y: marker.at[1] }
        : at;
    setHovered({ target, at: point });
  }

  /** Ends the hover: the halo, the name and the preview go. */
  function endHover() {
    if (waiting.current) cancelAnimationFrame(waiting.current.frame);
    waiting.current = null;
    bandAt.current = null;
    snapMark.current = null;
    hover(null, { x: 0, y: 0 });
    paintLive();
    p.find?.current?.hover(null);
  }

  // Space held pans, while the keys are the map's: not while typing in a field.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key !== " " || !focusIsFree(document.activeElement, p.frame.current)) return;
      spaceHeld.current = true;
      // The page does not scroll under the map.
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === " ") spaceHeld.current = false;
    };
    const lost = () => (spaceHeld.current = false);
    document.addEventListener("keydown", down);
    document.addEventListener("keyup", up);
    window.addEventListener("blur", lost);
    return () => {
      document.removeEventListener("keydown", down);
      document.removeEventListener("keyup", up);
      window.removeEventListener("blur", lost);
    };
  }, []);

  // A change of mode, tool or view ends the hover; the cursor comes back from the tool's class.
  useEffect(() => {
    endHover();
    const canvas = p.topCanvas.current;
    if (canvas) canvas.style.cursor = "";
  }, [editing, tool, p.exploring, focusing, p.paused, selected]);
  useEffect(() => endHover(), [p.viewRef.current, p.map, size]);

  function tap(x: number, y: number, kind: PointerKind) {
    // Only two taps in a row on the same piece make a double tap: any tap between them, on a
    // corner or elsewhere, starts again (else picking a corner, Esc, Esc and a quick tap on the
    // zone went into its points instead of selecting it).
    const last = lastTap.current;
    lastTap.current = null;
    const v = viewNow();
    const now = p.mapRef.current;
    if (!v || !now) return;
    const position = v.unproject(x, y);

    if (p.exploring && !editing) {
      p.explore(position, { x, y }, { shift: shiftHeld.current, kind });
      return;
    }

    if (editing && (tool === "find" || tool === "paths" || tool === "biomes")) {
      const how = { alt: altHeld.current, shift: shiftHeld.current, kind };
      p.find?.current?.tap({ x, y }, how);
      return;
    }
    if (editing && (tool === "marker" || tool === "label")) {
      if (!position) return;
      const place = tool === "marker" ? placeMarker : placeLabel;
      p.apply(place(now, p.activeLayer, position));
      return;
    }
    if (editing && tool === "split") {
      // Split with a line (stage 55): each tap adds a point; a tap on the last point cuts.
      const step = addSketchPoint(p.map ?? now, v, "measure", p.sketch, p.activeLayer, [x, y]);
      if (step) p.apply(step);
      else if (p.sketch.length >= 2) p.finishSplit?.();
      return;
    }
    if (editing && (tool === "path" || tool === "zone" || tool === "measure" || tool === "place")) {
      // Freehand, a path or zone is traced, not tapped (stages 58, 71).
      if (!p.map || way === "freehand") return;
      if (way === "magnetic") return void magneticTap({ x, y });
      const snapped = snapFor({ x, y }, null);
      const step = addSketchPoint(
        p.map,
        v,
        tool,
        p.sketch,
        p.activeLayer,
        snapped ? snapped.screen : [x, y],
        p.curve,
        snapped?.at,
        p.snap && p.snapTargets?.paths !== false,
      );
      if (step) p.apply(step);
      return;
    }

    // In points (stage 58): a tap picks a point, a line's two ends, or adds a point at a "+".
    const pts = editing && tool === "select" ? p.points : null;
    if (pts) {
      const found = context().pick({ x, y }, kind);
      // A tap on the frame's pivot is a tap on what is under it.
      const under = found?.kind === "pivot" ? shapeAt(p.shapes.current, [x, y]) : null;
      const hit: Target | null =
        found?.kind === "pivot"
          ? under === null
            ? null
            : { kind: "feature", feature: under }
          : found;
      const add = addHeld.current || pts.toggle;
      const drawn = drawnNow();
      if (hit?.kind === "point" || hit?.kind === "line") {
        const keys =
          hit.kind === "point"
            ? [pointKey({ feature: hit.feature, ring: hit.ring, index: hit.vertex })]
            : lineEnds(drawn, now, hit.feature, hit.ring, hit.segment);
        const next = new Set(add ? pts.picked : []);
        // A point tapped with Shift (or on a phone) comes off when it was on.
        if (add && hit.kind === "point" && pts.picked.has(keys[0]!)) next.delete(keys[0]!);
        else for (const k of keys) next.add(k);
        pts.setPicked(next);
        return;
      }
      if (hit?.kind === "insert") {
        const d = p.resolvedRef.current.find((r) => r.feature.id === hit.feature);
        const done = d ? insertPoint(now, d, hit.segment, hit.at) : null;
        if (done) {
          p.setFeature(done.feature);
          pts.setPicked(new Set([pointKey({ feature: hit.feature, ring: 0, index: done.vertex })]));
        }
        return;
      }
      if (hit?.kind === "feature" && !pts.features.includes(hit.feature)) {
        // Another feature: points end, and it is picked as ever.
        pts.leave();
      } else {
        if (!add) pts.setPicked(new Set());
        return;
      }
    }

    // A "+" of the selected feature puts a point there, on the line, and picks it.
    const target = editing ? context().pick({ x, y }, kind) : null;
    const drawn = p.resolvedRef.current.find((r) => r.feature.id === selected);
    if (target?.kind === "insert" && drawn) {
      const done = insertPoint(now, drawn, target.segment, target.at);
      if (done) {
        p.setFeature(done.feature);
        p.apply({ vertex: done.vertex });
      }
      return;
    }

    const step = tapSelect(v, editing, chosen(), p.shapes.current, [x, y]);
    // A corner of the selected shape is picked here; what a tap selects, the page decides.
    if (step.selected === undefined) return p.apply(step);
    p.apply({ vertex: null });
    if (editing && tool === "select" && step.selected === null && !addHeld.current) {
      if (p.tapImage?.(position)) return p.pickTap(null, { add: false, kind, piece: null });
    }
    // The piece of a feature under the tap, past any group's name written over it.
    const ids = new Set(now.features.map((f) => f.id));
    const piece = shapeAt(
      p.shapes.current.filter((s) => ids.has(s.id)),
      [x, y],
    );
    // A second tap on the same path or zone goes into its points (stage 58); with its group
    // selected, the second tap goes inside the group first, as ever.
    if (editing && tool === "select" && p.enterPoints && piece && !pts && !p.group) {
      const t = performance.now();
      const lined = now.features.some(
        (f) => f.id === piece && (f.kind === "path" || f.kind === "zone"),
      );
      if (
        lined &&
        last &&
        last.feature === piece &&
        t - last.time < DOUBLE_TAP.ms &&
        Math.hypot(last.at.x - x, last.at.y - y) < DOUBLE_TAP.px
      ) {
        p.enterPoints(piece);
        return;
      }
      lastTap.current = { at: { x, y }, time: t, feature: piece };
    }
    p.pickTap(step.selected, { add: editing && addHeld.current, kind, piece });
  }

  /** Adds points to the sketch now, ahead of the page's next render. */
  function add(points: Position[]) {
    if (points.length === 0) return;
    const next = [...sketchNow.current, ...points];
    sketchNow.current = next;
    p.apply({ sketch: next });
  }

  /** Starts a magnetic line on the edge within reach of a point of the screen (stage 71). */
  async function magneticStart(at: Point) {
    const view = viewNow();
    if (!view || starting.current) return;
    starting.current = true;
    try {
      const first = await trace.start(view, at, p.reach ?? 12);
      if (!first || sketchNow.current.length > 0) return;
      trace.anchors = [1];
      add([first]);
    } finally {
      starting.current = false;
    }
  }

  /**
   * A click or tap with the magnetic lasso (stage 71): the first starts the line; then each lays a
   * point down at the edge near it, the line between following the edges. A double-click, or a tap
   * on the first point of a zone or the last point of a path, finishes.
   */
  async function magneticTap(at: Point) {
    const view = viewNow();
    if (!view) return;
    const sketch = sketchNow.current;
    const was = lastMagnetic.current;
    const now = performance.now();
    lastMagnetic.current = { at, time: now };
    if (sketch.length === 0) return magneticStart(at);
    const near = (q: Position | undefined, r: number) => {
      const s = q ? view.project(q) : null;
      return !!s && Math.hypot(s[0] - at.x, s[1] - at.y) < r;
    };
    const double =
      was && now - was.time < DOUBLE_TAP.ms && Math.hypot(was.at.x - at.x, was.at.y - at.y) < 8;
    if (
      double ||
      (tool === "zone" && sketch.length >= 3 && near(sketch[0], 12)) ||
      (sketch.length >= 2 && near(sketch[sketch.length - 1], 8))
    ) {
      lastMagnetic.current = null;
      trace.settle();
      p.finishDraw?.();
      return;
    }
    const line = await trace.lineTo(view, at, p.reach ?? 12, altHeld.current);
    if (line.length === 0) return;
    trace.anchors.push(sketchNow.current.length + line.length);
    add(line);
    paintLive();
  }

  /** A drag with the magnetic lasso, as a finger traces an edge (stage 71). */
  function magneticDrag(points: Point[] | null, touch: boolean) {
    const view = viewNow();
    if (!points || !view) {
      loupeAt.current = null;
      paintLive();
      return;
    }
    const at = points[points.length - 1]!;
    if (touch) loupeAt.current = at;
    bandAt.current = at;
    if (sketchNow.current.length === 0) {
      void magneticStart(points[0]!);
    } else trace.follow(view, at, p.reach ?? 12, altHeld.current);
    paintLive();
  }

  function carryOut(effect: Effect, e: GestureEvent) {
    const state = p.viewRef.current;
    switch (effect.type) {
      case "hover":
        if (way === "magnetic") {
          // The live line follows the pointer along the edges (stage 71).
          bandAt.current = effect.at;
          const view = viewNow();
          if (view && sketchNow.current.length > 0) {
            trace.follow(view, effect.at, p.reach ?? 12, altHeld.current);
          }
          paintLive();
          hover(null, effect.at);
          return;
        }
        if (drawing() || bandAt.current || snapMark.current) {
          bandAt.current = drawing() ? effect.at : null;
          snapMark.current = drawing() ? snapFor(effect.at, null) : null;
          paintLive();
        }
        hover(effect.target, effect.at);
        if (editing && (tool === "find" || tool === "paths" || tool === "biomes"))
          p.find?.current?.hover(effect.at);
        return;
      case "cursor":
        // Set on the canvas directly: the cursor follows every move without drawing the page.
        if (p.topCanvas.current) p.topCanvas.current.style.cursor = effect.name;
        return;
      case "tap":
        tap(effect.at.x, effect.at.y, effect.kind);
        return;
      case "beginStep":
        dragStart.current = null;
        groupStart.current = null;
        pointsStart.current = null;
        p.beginStep();
        return;
      case "box":
        setBox(effect.rect);
        return;
      case "marquee":
        if (way === "magnetic") {
          magneticDrag(effect.points, e.kind === "touch");
          return;
        }
        marquee.current = effect.points
          ? {
              shape: effect.shape,
              points: effect.points.map((q) => [q.x, q.y]),
              // A freehand path is a line, not a loop (stage 71).
              ...(way === "freehand" && tool === "path" ? { open: true } : {}),
            }
          : null;
        paintLive();
        return;
      case "marqueeDone": {
        if (way === "magnetic") {
          // The finger lifted: the line traced so far settles (stage 71).
          loupeAt.current = null;
          const settled = trace.settle();
          if (settled.length > 0) {
            trace.anchors.push(sketchNow.current.length + settled.length);
            add(settled);
          }
          paintLive();
          return;
        }
        if (editing && tool === "path" && way === "freehand") {
          // A line traced with the Path tool becomes a path (stage 71).
          const view = viewNow();
          const line =
            view &&
            traceLine(
              view,
              effect.points.map((q): Point2 => [q.x, q.y]),
            );
          if (line && p.map) {
            p.apply(
              finishSketch(
                p.map,
                "path",
                line,
                p.activeLayer,
                p.curve,
                p.snap && p.snapTargets?.paths !== false,
              ),
            );
          }
          return;
        }
        if (editing && tool === "zone" && way === "freehand") {
          // A loop traced with the Zone tool becomes a zone (stage 58).
          const view = viewNow();
          const loop =
            view &&
            traceZone(
              view,
              effect.points.map((q): Point2 => [q.x, q.y]),
            );
          if (loop && p.map) {
            p.apply(finishSketch(p.map, "zone", loop, p.activeLayer, p.curve));
          }
          return;
        }
        const ring =
          effect.shape === "box"
            ? boxRing(effect.points[0]!, effect.points[effect.points.length - 1]!)
            : effect.points.map((q): [number, number] => [q.x, q.y]);
        const now = p.mapRef.current;
        const pts = p.points;
        const view = viewNow();
        if (pts && now && view) {
          // In points, the points inside the box or loop are picked.
          const inside = allPoints(drawnNow(), now, pts.features).filter((k) => {
            const at = placeOf(drawnNow(), now, parseKey(k));
            const s = at ? view.project(at) : null;
            return !!s && pointInPolygon(s, ring);
          });
          const next = new Set(
            shiftHeld.current && modHeld.current ? [] : shiftHeld.current ? pts.picked : [],
          );
          if (shiftHeld.current && modHeld.current) {
            for (const k of pts.picked) if (!inside.includes(k)) next.add(k);
          } else for (const k of inside) next.add(k);
          pts.setPicked(next);
          return;
        }
        const ids = new Set(now?.features.map((f) => f.id));
        const found = pickInside(
          p.shapes.current.filter((s) => ids.has(s.id)),
          ring,
          altHeld.current,
        );
        const how: PickHow =
          shiftHeld.current && modHeld.current ? "remove" : shiftHeld.current ? "add" : "replace";
        p.pickArea?.(found, how, effect.shape);
        return;
      }
      case "focus":
        if (!state) return;
        p.setView(focusOn(state, size.width, size.height, effect.rect));
        p.setFocusing(false);
        return;
      case "pan":
        if (!state) return;
        // A touch pan draws the picture coarsely until the finger is lifted.
        p.coarse.current = e.kind === "touch";
        // With Turn on, or Alt held, a drag turns the globe beneath a projection (stage 51).
        moveView(
          state.kind === "projected" && (p.turning || altHeld.current)
            ? turnBy(state, effect.dx, effect.dy, shiftHeld.current)
            : panBy(state, effect.dx, effect.dy),
        );
        return;
      case "twist":
        if (!state) return;
        p.coarse.current = e.kind === "touch";
        moveView(spinBy(state, effect.degrees));
        return;
      case "zoom":
        if (!state) return;
        moveView(zoomAt(state, size.width, size.height, effect.cx, effect.cy, effect.factor));
        return;
      case "dragTo": {
        const view = viewNow();
        const { target } = effect;
        if (target.kind === "stop") {
          p.find?.current?.dragStop?.(target.index, effect.at);
          return;
        }
        if (target.kind === "pivot") {
          // The frame's pivot (stage 58): where it turns and sizes about.
          const to = view?.unproject(effect.at.x, effect.at.y);
          if (to) p.pivot?.set(to);
          return;
        }
        // A corner, or a point pulled out of a "+", snaps to the paths and zones beside it.
        const snapped =
          target.kind === "corner" || target.kind === "insert"
            ? snapFor(effect.at, target.feature)
            : null;
        if (snapped || snapMark.current) {
          snapMark.current = snapped;
          paintLive();
        }
        const position = snapped?.at ?? view?.unproject(effect.at.x, effect.at.y);
        const now = p.mapRef.current;
        const drawn = p.resolvedRef.current.find((r) => r.feature.id === effect.target.feature);
        // When the pointer leaves the globe, what is dragged stays where it last was.
        if (!view || !position || !now) return;
        if ((target.kind === "point" || target.kind === "line") && p.points) {
          movePoints(now, view, target, effect.from, effect.at);
          return;
        }
        if (!drawn && target.kind !== "group" && target.kind !== "groupName") return;
        if (target.kind === "groupName") {
          // Placed by hand: it stays where it is put, relative to the map.
          const group = now.groups?.find((g) => g.id === target.feature);
          if (!group) return;
          p.change(
            {
              ...now,
              groups: now.groups!.map((g) => (g.id === group.id ? { ...g, at: position } : g)),
            },
            false,
          );
          return;
        }
        if (target.kind === "group") {
          const from = view.unproject(effect.from.x, effect.from.y);
          if (from) moveGroup(now, target.feature, from, position);
          return;
        }
        if (!drawn) return;
        if (target.kind === "insert" || target.kind === "zone") {
          // Both start from the shape as it was at the press, so neither drifts.
          if (dragStart.current?.feature !== target.feature && isLined(drawn.feature)) {
            const own = now.features.find((f) => f.id === target.feature);
            dragStart.current = {
              feature: target.feature,
              points: drawn.feature.points,
              rings: own?.kind === "zone" ? own.rings : undefined,
            };
          }
          const start = dragStart.current;
          if (!start) return;
          const before: Resolved = {
            ...drawn,
            feature: { ...drawn.feature, points: start.points } as MapFeature,
          };
          if (target.kind === "insert") {
            const done = insertPoint(now, before, target.segment, position);
            if (!done) return;
            p.setFeature(done.feature, false);
            if (p.points) {
              const key = pointKey({ feature: target.feature, ring: 0, index: done.vertex });
              if (!p.points.picked.has(key) || p.points.picked.size !== 1) {
                p.points.setPicked(new Set([key]));
              }
            } else p.apply({ vertex: done.vertex });
          } else {
            const from = view.unproject(effect.from.x, effect.from.y);
            const next = from
              ? moveZone(now, before, start.points, from, position, start.rings)
              : null;
            if (next) p.setFeature(next, false);
          }
          return;
        }
        const vertex = target.kind === "corner" ? target.vertex : null;
        const next = dragShape(
          now,
          drawn,
          vertex,
          position,
          p.seenRef.current,
          p.yearRef.current ?? 0,
        );
        if (next) p.setFeature(next, false);
        return;
      }
    }
  }

  /**
   * In points (stage 58): moves the picked points as the pointer went from `from` to `at` on the
   * screen. The point or line pressed is picked first if it was not (with Shift, added). One point
   * alone snaps as a corner does; with Pull neighbours, the points near follow.
   */
  function movePoints(
    now: MapFile,
    view: NonNullable<ReturnType<typeof viewNow>>,
    target: Extract<Target, { kind: "point" | "line" }>,
    fromScreen: Point,
    at: Point,
  ) {
    const pts = p.points;
    const s = space();
    if (!pts || !s) return;
    if (!pointsStart.current) {
      const drawn = drawnNow();
      const keys =
        target.kind === "point"
          ? [pointKey({ feature: target.feature, ring: target.ring, index: target.vertex })]
          : lineEnds(drawn, now, target.feature, target.ring, target.segment);
      let picked = new Set(pts.picked);
      if (!keys.every((k) => picked.has(k))) {
        picked = new Set(addHeld.current || pts.toggle ? [...picked, ...keys] : keys);
        pts.setPicked(picked);
      }
      pointsStart.current = { map: now, drawn, picked, pull: pts.pull() };
    }
    const start = pointsStart.current;
    let from = view.unproject(fromScreen.x, fromScreen.y);
    let to = view.unproject(at.x, at.y);
    if (target.kind === "point" && start.picked.size === 1 && !start.pull) {
      // One point alone goes exactly to the pointer, or to what it snaps to.
      const snapped = snapFor(at, target.feature);
      snapMark.current = snapped;
      paintLive();
      from = placeOf(start.drawn, start.map, {
        feature: target.feature,
        ring: target.ring,
        index: target.vertex,
      });
      to = snapped?.at ?? to;
    }
    if (!from || !to) return;
    const a = from;
    const b = to;
    const moved = reshapeMap(
      start.map,
      start.drawn,
      { whole: [], points: start.picked },
      (q) => moveBy(s, [q], a, b)[0]!,
      start.pull,
    );
    p.change(moved, false);
  }

  /** In points: moves the picked points by some pixels (the arrow keys): one step to undo. */
  function nudgePoints(dx: number, dy: number): boolean {
    const view = viewNow();
    const now = p.mapRef.current;
    const s = space();
    const pts = p.points;
    if (!view || !now || !s || !pts || pts.picked.size === 0) return false;
    const from = view.unproject(size.width / 2, size.height / 2);
    const to = view.unproject(size.width / 2 + dx, size.height / 2 + dy);
    if (!from || !to) return false;
    p.change(
      reshapeMap(
        now,
        drawnNow(),
        { whole: [], points: pts.picked },
        (q) => moveBy(s, [q], from, to)[0]!,
        pts.pull(),
      ),
    );
    return true;
  }

  /**
   * Moves every piece of a group, and its name placed by hand, as the pointer went from `from` to
   * `to`: each from where it was when the drag began, so nothing drifts. One change of the map.
   */
  function moveGroup(now: MapFile, id: string, from: Position, to: Position) {
    const s = space();
    if (!s) return;
    if (groupStart.current?.group !== id) {
      groupStart.current = {
        group: id,
        // The selected group's members, or everything picked (stage 54).
        pieces: p.resolvedRef.current
          .filter((r) =>
            p.group?.id === id ? p.group.members.has(r.feature.id) : r.feature.group === id,
          )
          .map((r) => ({
            resolved: r,
            rings: now.features.find((f) => f.id === r.feature.id && f.kind === "zone")?.rings as
              Position[][] | undefined,
            points: isLined(r.feature)
              ? r.feature.points
              : r.feature.kind === "route"
                ? []
                : [r.feature.at],
          })),
        at: now.groups?.find((g) => g.id === id)?.at ?? null,
        names: (now.groups ?? [])
          .filter((g) => g.id !== id && g.at && p.group?.id === id && p.group.picked?.has(g.id))
          .map((g) => ({ group: g.id, at: g.at! })),
      };
    }
    const start = groupStart.current;
    const moved = new Map<string, MapFeature>();
    for (const { resolved, points, rings } of start.pieces) {
      const feature = now.features.find((f) => f.id === resolved.feature.id);
      if (!feature) continue;
      const to2 = moveBy(s, points, from, to);
      const shape = isLined(resolved.feature) ? { points: to2 } : { at: to2[0]! };
      const next = writeShape(feature, resolved.shape, shape);
      moved.set(feature.id, rings ? withRings(next, moveRings(s, rings, from, to)) : next);
    }
    // Names placed by hand move with their groups.
    const names = new Map(start.names.map((n) => [n.group, moveBy(s, [n.at], from, to)[0]!]));
    if (start.at) names.set(id, moveBy(s, [start.at], from, to)[0]!);
    p.change(
      {
        ...now,
        features: now.features.map((f) => moved.get(f.id) ?? f),
        ...(names.size > 0 && now.groups
          ? {
              groups: now.groups.map((g) => (names.has(g.id) ? { ...g, at: names.get(g.id)! } : g)),
            }
          : {}),
      },
      false,
    );
  }

  /**
   * Moves what is picked by some pixels on the screen (the arrow keys, stage 54): one step to
   * undo. False when nothing picked can move.
   */
  function nudge(dx: number, dy: number): boolean {
    const view = viewNow();
    const now = p.mapRef.current;
    const g = p.group;
    if (!view || !now || !g) return false;
    const from = view.unproject(size.width / 2, size.height / 2);
    const to = view.unproject(size.width / 2 + dx, size.height / 2 + dy);
    if (!from || !to) return false;
    groupStart.current = null;
    p.beginStep();
    moveGroup(now, g.id, from, to);
    groupStart.current = null;
    return true;
  }

  /** The frame's pivot on the screen, or null when there is no frame. */
  function pivotScreen(view: View): [number, number] | null {
    const at = editing && tool === "select" ? p.pivot?.at() : null;
    return at ? view.project(at) : null;
  }

  const context = (): GestureContext => ({
    focusing,
    // Picking by area: in Box or Lasso, any drag on nothing; in Click, a drag with Shift.
    marquee:
      editing &&
      (tool === "zone" || tool === "path") &&
      !focusing &&
      way !== "points" &&
      (way === "magnetic" || p.sketch.length === 0)
        ? "lasso"
        : editing && tool === "select" && !focusing
          ? p.pickMode && p.pickMode !== "click"
            ? p.pickMode
            : shiftHeld.current
              ? "box"
              : null
          : null,
    canTwist: p.viewRef.current?.kind === "projected",
    spaceHeld: spaceHeld.current,
    placing: editing ? tool !== "select" : p.exploring,
    pick: (at, kind) => {
      const view = viewNow();
      const s = space();
      if (!view || !s) return null;
      if (editing && tool === "paths") {
        const stop = p.find?.current?.grab?.(at, kind) ?? null;
        return stop === null ? null : { kind: "stop", feature: String(stop), index: stop };
      }
      return pick(
        {
          space: s,
          view,
          editing,
          tool,
          chosen: chosen(),
          shapes: p.shapes.current,
          group: p.group,
          pivot: pivotScreen(view),
          points: p.points
            ? p.resolvedRef.current
                .filter((r) => p.points!.features.includes(r.feature.id))
                .map((r) => r.feature)
            : null,
        },
        at,
        kind,
      );
    },
  });

  /** Runs one event through the machine and carries out what it says. */
  function run(event: GestureEvent) {
    const before = machine.current;
    const { state, effects } = step(before, event, context());
    machine.current = state;
    for (const effect of effects) carryOut(effect, event);
    return { before, state };
  }

  function handle(e: React.PointerEvent, type: GestureEvent["type"]) {
    altHeld.current = e.altKey;
    if (type === "down") addHeld.current = e.shiftKey || e.ctrlKey || e.metaKey;
    shiftHeld.current = e.shiftKey;
    modHeld.current = e.ctrlKey || e.metaKey;
    const event: GestureEvent = {
      type,
      id: e.pointerId,
      kind: kindOf(e.pointerType),
      button: e.button,
      at: pointOn(p.topCanvas.current!, e),
    };
    if (type === "move" && machine.current.name === "idle") {
      // A touch or pen moving with nothing pressed is no part of a gesture. A mouse hovers,
      // asked once a frame, and not while the context menu is open.
      if (event.kind !== "mouse" || p.paused) return;
      if (waiting.current) {
        waiting.current.event = event;
        return;
      }
      waiting.current = {
        event,
        frame: requestAnimationFrame(() => {
          const last = waiting.current?.event;
          waiting.current = null;
          if (last && machine.current.name === "idle") run(last);
        }),
      };
      return;
    }
    if (type === "down") {
      if (waiting.current) cancelAnimationFrame(waiting.current.frame);
      waiting.current = null;
      p.onPressKind(event.kind);
      // Pressing the map gives its frame the focus, so the keys act again after a button.
      // No focus ring: the press itself shows where the focus went.
      p.frame.current?.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    }
    const { before, state } = run(event);
    if (before.name === "drag" && state.name !== "drag" && before.target.kind === "stop") {
      p.find?.current?.dropStop?.();
    }
    // Whatever was pressed keeps the pointer until it is lifted, even off the canvas.
    if (type === "down" && state !== before) {
      (e.target as Element).setPointerCapture(e.pointerId);
    }
    if (state.name === "idle" && p.coarse.current) {
      p.coarse.current = false;
      p.redrawNow();
    }
    // A drag that ended takes its snap mark with it; while drawing, the next move sets it again.
    if (state.name === "idle" && before.name !== "idle" && snapMark.current) {
      snapMark.current = null;
      paintLive();
    }
  }

  return {
    /** The magnetic lasso (stage 71): its line closed back along the edges, and Backspace. */
    magnetic: trace,
    box,
    setBox,
    hovered,
    endHover,
    lightUp,
    nudge,
    nudgePoints,
    showPreview,
    /** What lies under a point of the canvas, as a press there would find it. */
    pickAt: (at: Point) => context().pick(at, "mouse"),
    handlers: {
      onPointerDown: (e: React.PointerEvent) => handle(e, "down"),
      onPointerMove: (e: React.PointerEvent) => handle(e, "move"),
      onPointerUp: (e: React.PointerEvent) => handle(e, "up"),
      onPointerCancel: (e: React.PointerEvent) => handle(e, "cancel"),
      // The middle button pans the map; the browser's own scrolling would fight it.
      onMouseDown: (e: React.MouseEvent) => e.button === 1 && e.preventDefault(),
      // Leaving the frame ends the hover.
      onPointerLeave: (e: React.PointerEvent) => {
        if (machine.current.name === "idle" && e.pointerType === "mouse") endHover();
      },
    },
  };
}
