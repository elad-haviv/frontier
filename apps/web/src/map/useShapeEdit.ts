/**
 * Editing shapes freely on the map page (stage 58, docs/designs/stage-58-shape-editing.md): what
 * the frame goes round, points (the mode in which the points of paths and zones are picked), the
 * pivot, Pull neighbours, and the changes made by the buttons and keys: turn, size, flip, delete
 * points and add points between. The frame's own drags are in ShapeFrame.tsx; the pointer's
 * taps and drags on points in usePointer.ts. The geometry is in reshape.ts.
 */
import {
  makeView,
  type Position,
  sizeAbout,
  type Space,
  turnAbout,
  unitsPerPixel,
  type View,
  type ViewState,
} from "@frontier/geo";
import { isLined, type MapFeature, type MapFile, planarSpace } from "@frontier/schema";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import {
  addBetween,
  allPoints,
  deletePoints,
  deleteReason,
  type Drawn,
  framePlaces,
  type Picked,
  type Pull,
  reshapeMap,
} from "./reshape.ts";
import type { Resolved } from "./time.ts";
import type { Tool } from "./tools.ts";
import { useDetail } from "./useDetail.ts";

/** How far Pull neighbours reaches at first, in pixels on the screen. */
export const PULL_REACH = 80;

/**
 * The bearing of the screen's up at a place, in degrees clockwise from north: 0 on a flat map
 * and where north is up.
 */
export function axisAt(kind: Space["kind"], view: View, at: Position): number {
  if (kind === "flat") return 0;
  const a = view.project(at);
  const b = view.project([at[0], Math.min(90, at[1] + 0.05)]);
  if (!a || !b || (a[0] === b[0] && a[1] === b[1])) return 0;
  // North on the screen, clockwise from up; the screen's up is that much back.
  return -(Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180) / Math.PI;
}

/** The box on the screen around some places: left, top, right, bottom; null when too few. */
export function screenBox(
  view: View,
  places: readonly Position[],
): [number, number, number, number] | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let n = 0;
  for (const p of places) {
    const s = view.project(p);
    if (!s) continue;
    n++;
    x0 = Math.min(x0, s[0]);
    y0 = Math.min(y0, s[1]);
    x1 = Math.max(x1, s[0]);
    y1 = Math.max(y1, s[1]);
  }
  return n >= 2 && (x1 - x0 >= 2 || y1 - y0 >= 2) ? [x0, y0, x1, y1] : null;
}

export function useShapeEdit(o: {
  map: MapFile | null;
  mapRef: RefObject<MapFile | null>;
  change: (next: MapFile, remember?: boolean) => void;
  beginStep: () => void;
  resolved: readonly Resolved[];
  view: ViewState | null;
  size: { width: number; height: number };
  editing: boolean;
  tool: Tool;
  selected: string | null;
  /** The selected feature cannot be changed on the map (its layer is locked). */
  selectedLocked: boolean;
  /** Everything picked, or the selected group, as the pointer drags it (stage 54). */
  group: { members: ReadonlySet<string> } | null;
  titleOf: (f: MapFeature) => string;
  say: (words: string) => void;
}) {
  const { map, editing, tool, selected } = o;
  /** The paths and zones whose points are being edited, or null outside points. */
  const [pointsOf, setPointsOf] = useState<string[] | null>(null);
  /** The points picked, as keys (reshape.ts). */
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [pull, setPull] = useState(false);
  const [reach, setReach] = useState(PULL_REACH);
  /** Where the frame turns and sizes about, when moved off its middle. */
  const [pivot, setPivot] = useState<Position | null>(null);

  const drawn = useMemo(
    () => new Map<string, Drawn>(o.resolved.map((r) => [r.feature.id, r])),
    [o.resolved],
  );
  const kinds = (id: string) => drawn.get(id)?.feature.kind;
  /** Whole features the frame goes round: what is picked or the selected group, or the selected. */
  const whole = useMemo(() => {
    if (!editing || tool !== "select" || !map) return [];
    const ids = o.group ? [...o.group.members] : selected && !o.selectedLocked ? [selected] : [];
    return ids.filter((id) => {
      const k = kinds(id);
      return k === "marker" || k === "label" || k === "path" || k === "zone";
    });
  }, [editing, tool, map, o.group, selected, o.selectedLocked, drawn]);
  const wholeKey = whole.join();
  /** The paths and zones among them, whose points can be edited. */
  const lined = whole.filter((id) => {
    const f = drawn.get(id)?.feature;
    return !!f && isLined(f);
  });

  const inPoints = pointsOf !== null;
  const target: Picked = useMemo(
    () => (inPoints ? { whole: [], points: picked } : { whole, points: new Set<string>() }),
    [inPoints, picked, wholeKey],
  );

  // Points end when editing or the Select tool ends, or when what they were for is no longer
  // picked; the picked points go with them.
  useEffect(() => {
    if (!pointsOf) return;
    const still = pointsOf.filter((id) => whole.includes(id));
    if (!editing || tool !== "select" || still.length === 0) {
      setPointsOf(null);
      setPicked(new Set());
    } else if (still.length !== pointsOf.length) setPointsOf(still);
  }, [editing, tool, wholeKey]);
  // A new pick turns and sizes about its own middle again.
  const pickedKey = [...picked].join();
  useEffect(() => setPivot(null), [wholeKey, pickedKey, inPoints]);

  const space = map ? planarSpace(map.space) : null;
  const viewNow = () => (o.view ? makeView(o.view, o.size.width, o.size.height) : null);

  /** The last box found, for the view it was found in: the frame and its pivot ask for it twice. */
  const lastBox = useRef<{ key: unknown[]; box: ReturnType<typeof screenBox> } | null>(null);
  /** The frame's box on the screen now, or null when it would not show. */
  function frameBox(view: View | null = viewNow()) {
    if (!view || !map) return null;
    const key = [view.state, view.width, view.height, map, drawn, target];
    const last = lastBox.current;
    if (last && last.key.every((k, i) => k === key[i])) return last.box;
    // Within half a pixel of the box of every point: thinned as the drawn zone is, sharing its work.
    const tolerance = 0.5 * unitsPerPixel(view.state);
    const box = screenBox(view, framePlaces(drawn, map, target, tolerance));
    lastBox.current = { key, box };
    return box;
  }
  /** Where the frame turns and sizes about: the pivot moved by hand, else the box's middle. */
  function pivotAt(view: View | null = viewNow()): Position | null {
    if (pivot) return pivot;
    const box = frameBox(view);
    if (!view || !box) return null;
    return view.unproject((box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
  }
  /** Pull neighbours as the pointer measures it: in pixels on the screen. */
  function pullOf(view: View | null = viewNow()): Pull | null {
    if (!inPoints || !pull || !view) return null;
    return {
      reach,
      distance: (a, b) => {
        const s = view.project(a);
        const t = view.project(b);
        return s && t ? Math.hypot(s[0] - t[0], s[1] - t[1]) : Infinity;
      },
    };
  }

  /** Changes what the frame goes round by one move of every point: one step to undo. */
  function reshapeOnce(make: (centre: Position, axis: number) => (p: Position) => Position) {
    const now = o.mapRef.current;
    const view = viewNow();
    const centre = pivotAt(view);
    if (!now || !view || !centre || !space || !frameBox(view)) return false;
    const move = make(centre, axisAt(space.kind, view, centre));
    o.change(reshapeMap(now, drawn, target, move, pullOf(view)));
    return true;
  }
  const kind = space?.kind ?? "flat";
  const turnBy = (degrees: number) => reshapeOnce((c) => (p) => turnAbout(kind, c, p, degrees));
  const sizeBy = (factor: number) =>
    reshapeOnce((c, axis) => (p) => sizeAbout(kind, c, p, factor, factor, axis));
  const flip = (across: boolean) =>
    reshapeOnce((c, axis) => (p) => sizeAbout(kind, c, p, across ? -1 : 1, across ? 1 : -1, axis));

  /** Goes into the points of these paths and zones (all that are picked, by default). */
  function enterPoints(ids: string[] = lined) {
    const ok = ids.filter((id) => lined.includes(id));
    if (ok.length === 0) {
      o.say(
        whole.length === 0 ? "Pick a path or a zone first" : "Only paths and zones have points",
      );
      return false;
    }
    setPointsOf(ok);
    setPicked(new Set());
    return true;
  }
  function leavePoints() {
    setPointsOf(null);
    setPicked(new Set());
  }
  /** Every point of the shapes being edited (Ctrl/⌘-A in points). */
  function pickAllPoints() {
    if (!pointsOf || !map) return;
    setPicked(new Set(allPoints(drawn, map, pointsOf)));
  }
  const removeReason = map ? deleteReason(drawn, map, picked, o.titleOf) : "No map";
  /** Takes the picked points away: one step to undo. */
  function removePicked() {
    const now = o.mapRef.current;
    if (!now) return;
    const reason = deleteReason(drawn, now, picked, o.titleOf);
    if (reason) return o.say(reason);
    const next = deletePoints(now, drawn, picked);
    if (!next) return;
    o.change(next);
    setPicked(new Set());
  }
  /** Adds a point in the middle of every picked line: one step to undo. */
  function addPointsBetween() {
    const now = o.mapRef.current;
    if (!now) return;
    const done = addBetween(now, drawn, picked);
    if (!done) return o.say("Pick two points next to each other");
    o.change(done.map);
    setPicked(done.points);
  }

  /** Fewer or more points (stage 61): for the whole shapes, or in points the picked stretch. */
  const detail = useDetail({
    map,
    mapRef: o.mapRef,
    change: o.change,
    drawn,
    lined: inPoints ? [] : lined,
    points: inPoints ? picked : null,
    view: o.view,
    size: o.size,
    setPicked,
  });

  return {
    detail,
    /** Whole features the frame goes round outside points. */
    whole,
    /** The paths and zones among them. */
    lined,
    pointsOf,
    inPoints,
    /** How many points the shapes in points have. */
    pointCount: pointsOf && map ? allPoints(drawn, map, pointsOf).length : 0,
    picked,
    setPicked,
    target,
    drawn,
    pull,
    setPull,
    reach,
    setReach,
    pivot,
    setPivot,
    frameBox,
    pivotAt,
    pullOf,
    turnBy,
    sizeBy,
    flip,
    enterPoints,
    leavePoints,
    pickAllPoints,
    removeReason,
    removePicked,
    addPointsBetween,
    /** The frame can turn and size what is picked now. */
    canFrame: () => frameBox() !== null,
  };
}

export type ShapeEdit = ReturnType<typeof useShapeEdit>;
