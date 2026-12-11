/**
 * The pointer on the map as one state machine: pure, with no React and no DOM. `step` takes the
 * state, one pointer event and what the machine may look at, and returns the next state and the
 * effects for the page to carry out (usePointer.ts does that).
 *
 * | State          | Left on                                                                  |
 * | -------------- | ------------------------------------------------------------------------ |
 * | `idle`         | a press: `press`, or `box` while focusing                                 |
 * | `press`        | a move past the threshold: `drag` on a draggable target, else `marquee`  |
 * |                | when picking by area, else `pan`; release: a tap; a second finger: `pinch` |
 * | `marquee`      | release: picks what is inside; a second finger: `pinch` (stage 54)       |
 * | `pan`, `drag`  | release: `idle`; a second finger: `pinch`                                |
 * | `pinch`        | one finger lifted: `pan` with the other, never a tap                     |
 * | `box`          | release: `focus` if big enough; a second finger: `boxCancelled`          |
 * | `boxCancelled` | the last finger lifted: `idle`                                           |
 *
 * A `cancel` ends any state as a release that never taps. The primary button of a mouse starts a
 * gesture; the middle one, or the primary with Space held, only pans; a touch or a pen always
 * starts one. Two fingers zoom about their midpoint and pan by its movement.
 *
 * A mouse moving over the map in `idle` hovers: the machine says what is under it and which
 * cursor to show. Touch and pen moves never hover, since a touch screen has no hover.
 */
import {
  distanceToSegment,
  HANDLE_REACH,
  handleAt,
  type Point as ScreenPoint,
  pointInPolygon,
  type Position,
  type Shape,
  shapeAt,
  type Space,
  vertexAt,
  type View,
} from "@frontier/geo";
import type { MapFeature } from "@frontier/schema";
import { plusHandles, projectAll } from "./handles.ts";
import type { Tool } from "./tools.ts";

export type PointerKind = "mouse" | "touch" | "pen";

export interface Point {
  x: number;
  y: number;
}

/** A box on the screen: where it was started, then where it reaches. */
export type Rect = [number, number, number, number];

/**
 * What lies under a press. Only the selected feature's parts can be dragged: a corner, a "+" (which
 * adds a point there), the marker, or the inside of the zone (which moves the whole zone).
 */
export type Target =
  | { kind: "corner"; feature: string; vertex: number }
  | { kind: "insert"; feature: string; segment: number; at: Position }
  /** In points (stage 58): a point of a shape being edited, in its ring (0: the outline). */
  | { kind: "point"; feature: string; ring: number; vertex: number }
  /** In points: the line from point `segment` of a ring to the next, which picks both ends. */
  | { kind: "line"; feature: string; ring: number; segment: number }
  | { kind: "marker"; feature: string }
  /** The frame's pivot (stage 58), which a drag moves; a tap on it is a tap on the map. */
  | { kind: "pivot"; feature: string }
  | { kind: "zone"; feature: string }
  /** Any piece of the selected group, which moves the whole group; `feature` is the group's id. */
  | { kind: "group"; feature: string }
  /** The selected group's name on the map, which places it by hand. */
  | { kind: "groupName"; feature: string }
  /** A stop of the route Find paths proposes, which a drag moves; `feature` is its number. */
  | { kind: "stop"; feature: string; index: number }
  | { kind: "feature"; feature: string };
export type DragTarget = Exclude<Target, { kind: "feature" }>;

export interface GestureEvent {
  type: "down" | "move" | "up" | "cancel";
  id: number;
  kind: PointerKind;
  /** The button pressed, for a `down`: 0 is the primary one. */
  button: number;
  at: Point;
}

/** What the machine may look at. */
export interface GestureContext {
  /** A press marks a box to focus on. */
  focusing: boolean;
  /** Space is held: a press pans, whatever is under it. */
  spaceHeld?: boolean;
  /**
   * A tap places something rather than selects: a drawing tool while editing, or exploring.
   * Nothing is hovered then, and the cursor is a crosshair.
   */
  placing?: boolean;
  /** What lies under a point of the screen. */
  pick: (at: Point, kind: PointerKind) => Target | null;
  /** Two fingers twisting turn the view (a projection, stage 51): a pinch also says by how much. */
  canTwist?: boolean;
  /**
   * A drag that moves nothing picks by area (stage 54): it draws a box or a free-hand loop
   * rather than panning. Null or left out: it pans.
   */
  marquee?: MarqueeShape | null;
}

/** The shapes a drag picks by: a box, or a free-hand loop. */
export type MarqueeShape = "box" | "lasso";

/** The cursors the map shows, by what is under the pointer and what a press would do. */
export type Cursor = "pointer" | "grab" | "grabbing" | "crosshair" | "move" | "copy";

export type Effect =
  | { type: "pan"; dx: number; dy: number }
  | { type: "zoom"; cx: number; cy: number; factor: number }
  /** Two fingers turned by this many degrees, clockwise on the screen. */
  | { type: "twist"; degrees: number }
  | { type: "tap"; at: Point; kind: PointerKind }
  /** Remembers the map once, before a drag first moves it, so the drag is one step to undo. */
  | { type: "beginStep" }
  /** Moves what is dragged to the pointer; `from` is where the press began. */
  | { type: "dragTo"; target: DragTarget; at: Point; from: Point }
  /** The box being marked, or null when there is none. */
  | { type: "box"; rect: Rect | null }
  /** Fits the view to a box, given as its left, top, right and bottom. */
  | { type: "focus"; rect: Rect }
  /** The box or loop being drawn to pick by, or null when there is none (stage 54). */
  | { type: "marquee"; shape: MarqueeShape; points: Point[] | null }
  /** The box or loop let go: what is inside it is picked. A box is its two corners. */
  | { type: "marqueeDone"; shape: MarqueeShape; points: Point[] }
  /** What a mouse is over, or null for nothing; `at` is where it is. */
  | { type: "hover"; target: Target | null; at: Point }
  | { type: "cursor"; name: Cursor };

interface Finger {
  id: number;
  kind: PointerKind;
  at: Point;
}

export type GestureState =
  | { name: "idle" }
  /** A press that has not moved past the threshold; `at` is where it began. */
  | ({ name: "press"; target: Target | null } & Finger)
  | ({ name: "pan" } & Finger)
  | ({ name: "drag"; target: DragTarget; from: Point } & Finger)
  | { name: "pinch"; fingers: [Finger, Finger]; distance: number }
  | { name: "box"; id: number; from: Point; to: Point }
  /** Drawing a box (its corners) or a loop (its points) to pick by. */
  | ({ name: "marquee"; shape: MarqueeShape; points: Point[] } & Finger)
  | { name: "boxCancelled"; ids: number[] };

export const IDLE: GestureState = { name: "idle" };

/** How far a press moves before it is a drag or a pan, by the kind of pointer. */
export const THRESHOLD: Record<PointerKind, number> = { mouse: 6, touch: 10, pen: 10 };

/** The smallest box, each way, that focuses: a smaller one is a slip of the finger. */
export const SMALLEST_BOX = 12;

export interface Stepped {
  state: GestureState;
  effects: Effect[];
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const stay = (state: GestureState): Stepped => ({ state, effects: [] });
const draggable = (t: Target | null): t is DragTarget => t !== null && t.kind !== "feature";

/** A pointer type as the browser names it, as one of the machine's kinds. */
export function kindOf(pointerType: string): PointerKind {
  return pointerType === "touch" || pointerType === "pen" ? pointerType : "mouse";
}

/** The cursor over a target: what a press there would do. */
export function cursorFor(
  target: Target | null,
  ctx: Pick<GestureContext, "focusing" | "placing" | "marquee">,
): Cursor {
  if (ctx.focusing || ctx.placing) return "crosshair";
  if (target?.kind === "insert") return "copy";
  if (draggable(target)) return "move";
  // A drag here would draw a box or a loop to pick by.
  if (ctx.marquee) return "crosshair";
  return target ? "pointer" : "grab";
}

/** What a mouse at a point hovers, and the cursor there. */
function hoverAt(at: Point, ctx: GestureContext): Effect[] {
  const target = ctx.focusing || ctx.placing ? null : ctx.pick(at, "mouse");
  return [
    { type: "hover", target, at },
    { type: "cursor", name: cursorFor(target, ctx) },
  ];
}

/** A second finger: the two pinch from where they are. */
function pinch({ id, kind, at }: Finger, second: Finger): Stepped {
  return stay({
    name: "pinch",
    fingers: [{ id, kind, at }, second],
    distance: distance(at, second.at),
  });
}

const MIDDLE = 1;

export function step(state: GestureState, e: GestureEvent, ctx: GestureContext): Stepped {
  // The primary button of a mouse starts a gesture and the middle one pans; the others are left
  // alone.
  if (e.type === "down" && e.kind === "mouse" && e.button !== 0 && e.button !== MIDDLE) {
    return stay(state);
  }
  const finger: Finger = { id: e.id, kind: e.kind, at: e.at };
  const lifted = e.type === "up" || e.type === "cancel";

  switch (state.name) {
    case "idle": {
      // A mouse moving with nothing pressed hovers; a touch or a pen never does.
      if (e.type === "move" && e.kind === "mouse") return { state, effects: hoverAt(e.at, ctx) };
      if (e.type !== "down") return stay(state);
      if (ctx.focusing) {
        // Marking a box to focus on comes before every other use of a drag.
        return {
          state: { name: "box", id: e.id, from: e.at, to: e.at },
          effects: [{ type: "box", rect: [e.at.x, e.at.y, e.at.x, e.at.y] }],
        };
      }
      // The middle button, or Space held, pans over anything, the selected zone too.
      const panOnly = (e.kind === "mouse" && e.button === MIDDLE) || ctx.spaceHeld === true;
      if (panOnly) {
        return {
          state: { name: "pan", ...finger },
          effects: e.kind === "mouse" ? [{ type: "hover", target: null, at: e.at }] : [],
        };
      }
      const pressed: GestureState = { name: "press", ...finger, target: ctx.pick(e.at, e.kind) };
      // A press ends the hover: the name and the preview close.
      if (e.kind === "mouse") {
        return { state: pressed, effects: [{ type: "hover", target: null, at: e.at }] };
      }
      return stay(pressed);
    }

    case "press": {
      if (e.type === "down") return pinch(state, finger);
      if (e.id !== state.id) return stay(state);
      if (e.type === "up") {
        // However long it was held, a press that did not move is a tap where it began.
        return { state: IDLE, effects: [{ type: "tap", at: state.at, kind: state.kind }] };
      }
      if (e.type === "cancel") return stay(IDLE);
      // Not a drag yet: measured from where the press began, so none of the way is lost.
      if (distance(e.at, state.at) < THRESHOLD[state.kind]) return stay(state);
      if (draggable(state.target)) {
        const from = state.at;
        return {
          state: { name: "drag", id: e.id, kind: state.kind, at: e.at, target: state.target, from },
          // A stop of a proposed route is not on the map yet: moving it is no step of the map's.
          effects:
            state.target.kind === "stop" || state.target.kind === "pivot"
              ? [{ type: "dragTo", target: state.target, at: e.at, from }]
              : [{ type: "beginStep" }, { type: "dragTo", target: state.target, at: e.at, from }],
        };
      }
      if (ctx.marquee) {
        const points = [state.at, e.at];
        return {
          state: {
            name: "marquee",
            shape: ctx.marquee,
            points,
            id: e.id,
            kind: state.kind,
            at: e.at,
          },
          effects: [{ type: "marquee", shape: ctx.marquee, points }],
        };
      }
      const pan: Effect = { type: "pan", dx: e.at.x - state.at.x, dy: e.at.y - state.at.y };
      return {
        state: { name: "pan", id: e.id, kind: state.kind, at: e.at },
        effects: state.kind === "mouse" ? [{ type: "cursor", name: "grabbing" }, pan] : [pan],
      };
    }

    case "pan":
    case "drag": {
      if (e.type === "down") return pinch(state, finger);
      if (e.id !== state.id) return stay(state);
      // A mouse let go hovers again where it is, so the cursor says what is under it.
      if (lifted) return { state: IDLE, effects: state.kind === "mouse" ? hoverAt(e.at, ctx) : [] };
      const effect: Effect =
        state.name === "drag"
          ? { type: "dragTo", target: state.target, at: e.at, from: state.from }
          : { type: "pan", dx: e.at.x - state.at.x, dy: e.at.y - state.at.y };
      return { state: { ...state, at: e.at }, effects: [effect] };
    }

    case "marquee": {
      // A second finger lets the box go, and the two pinch.
      if (e.type === "down") {
        const done: Effect = { type: "marquee", shape: state.shape, points: null };
        return { ...pinch(state, finger), effects: [done] };
      }
      if (e.id !== state.id) return stay(state);
      if (e.type === "cancel") {
        return { state: IDLE, effects: [{ type: "marquee", shape: state.shape, points: null }] };
      }
      const points =
        state.shape === "box"
          ? [state.points[0]!, e.at]
          : distance(state.points[state.points.length - 1]!, e.at) < 3
            ? state.points
            : [...state.points, e.at];
      if (e.type === "up") {
        return {
          state: IDLE,
          effects: [
            { type: "marquee", shape: state.shape, points: null },
            { type: "marqueeDone", shape: state.shape, points },
            ...(state.kind === "mouse" ? hoverAt(e.at, ctx) : []),
          ],
        };
      }
      return {
        state: { ...state, points, at: e.at },
        effects: [{ type: "marquee", shape: state.shape, points }],
      };
    }

    case "pinch": {
      const i = state.fingers.findIndex((f) => f.id === e.id);
      // A third finger, or one that is not down, changes nothing.
      if (e.type === "down" || i < 0) return stay(state);
      const other = state.fingers[1 - i]!;
      // One finger lifted: the other pans from where it is, and never taps.
      if (lifted) return stay({ name: "pan", ...other });
      const fingers: [Finger, Finger] = i === 0 ? [finger, other] : [other, finger];
      const [a, b] = fingers;
      const now = distance(a.at, b.at);
      // The midpoint's movement pans; the change in spread zooms about the midpoint.
      const [was0, was1] = state.fingers;
      const cx = (a.at.x + b.at.x) / 2;
      const cy = (a.at.y + b.at.y) / 2;
      const dx = cx - (was0.at.x + was1.at.x) / 2;
      const dy = cy - (was0.at.y + was1.at.y) / 2;
      const effects: Effect[] = dx !== 0 || dy !== 0 ? [{ type: "pan", dx, dy }] : [];
      if (now > 0 && state.distance > 0) {
        effects.push({ type: "zoom", cx, cy, factor: now / state.distance });
      }
      if (ctx.canTwist) {
        const angle = (p: Point, q: Point) => Math.atan2(q.y - p.y, q.x - p.x);
        let turn = ((angle(a.at, b.at) - angle(was0.at, was1.at)) * 180) / Math.PI;
        if (turn > 180) turn -= 360;
        if (turn < -180) turn += 360;
        if (turn !== 0) effects.push({ type: "twist", degrees: turn });
      }
      return {
        state: { name: "pinch", fingers, distance: now > 0 ? now : state.distance },
        effects,
      };
    }

    case "box": {
      if (e.type === "down") {
        // A second finger cancels the box; focusing stays on.
        return {
          state: { name: "boxCancelled", ids: [state.id, e.id] },
          effects: [{ type: "box", rect: null }],
        };
      }
      if (e.id !== state.id) return stay(state);
      if (e.type === "move") {
        if (!ctx.focusing) return stay(state);
        const next = { ...state, to: e.at };
        return {
          state: next,
          effects: [{ type: "box", rect: [state.from.x, state.from.y, e.at.x, e.at.y] }],
        };
      }
      const effects: Effect[] = [{ type: "box", rect: null }];
      const [x0, x1] = [Math.min(state.from.x, state.to.x), Math.max(state.from.x, state.to.x)];
      const [y0, y1] = [Math.min(state.from.y, state.to.y), Math.max(state.from.y, state.to.y)];
      if (ctx.focusing && x1 - x0 >= SMALLEST_BOX && y1 - y0 >= SMALLEST_BOX) {
        effects.push({ type: "focus", rect: [x0, y0, x1, y1] });
      }
      return { state: IDLE, effects };
    }

    case "boxCancelled": {
      if (e.type === "down") return stay({ ...state, ids: [...state.ids, e.id] });
      if (!lifted) return stay(state);
      const ids = state.ids.filter((id) => id !== e.id);
      return stay(ids.length > 0 ? { ...state, ids } : IDLE);
    }
  }
}

/** What `pick` looks at: the view, the mode and tool, the selection as shown, and the shapes drawn. */
export interface PickInput {
  space: Space;
  view: View;
  editing: boolean;
  tool: Tool;
  /** The selected feature with its shape on screen. */
  chosen: MapFeature | undefined;
  /** The shapes on the screen, as the overlay drew them. */
  shapes: Shape[];
  /** The selected group, when a group is selected and can be changed: its id and members. */
  group?: { id: string; members: ReadonlySet<string> } | null;
  /** In points (stage 58): the paths and zones whose points are being edited, as drawn. */
  points?: readonly MapFeature[] | null;
  /** The frame's pivot on the screen (stage 58), or null when there is no frame. */
  pivot?: ScreenPoint | null;
}

/**
 * How near the frame's pivot a press must be to drag it, in pixels (stage 58). A finger in the
 * middle of a shape drags the shape, as before: on a phone the pivot stays where it is.
 */
const PIVOT_REACH: Record<PointerKind, number> = { mouse: 7, touch: 0, pen: 8 };

/** How near a line a press must be to pick it, in pixels. */
export const LINE_REACH: Record<PointerKind, number> = { mouse: 6, touch: 14, pen: 10 };

/** A path's or zone's rings as drawn: its outline, then a zone's holes and parts. */
const ringsDrawn = (f: MapFeature): Position[][] =>
  f.kind === "path"
    ? [f.points]
    : f.kind === "zone"
      ? [f.points, ...((f.rings as Position[][] | undefined) ?? [])]
      : [];

/**
 * In points: a point of a shape being edited, then one of its "+" handles, then a line; else
 * null, and `pick` goes on to the features.
 */
function pickInPoints(
  input: PickInput,
  features: readonly MapFeature[],
  p: ScreenPoint,
  kind: PointerKind,
): Target | null {
  const { view } = input;
  const screens = features.map((f) =>
    ringsDrawn(f).map((ring) => ring.map((q) => view.project(q) ?? FAR)),
  );
  let best: { d: number; target: Target } | null = null;
  features.forEach((f, i) =>
    screens[i]!.forEach((ring, r) => {
      const v = vertexAt(ring, p);
      if (v === null) return;
      const d = Math.hypot(ring[v]![0] - p[0], ring[v]![1] - p[1]);
      if (!best || d < best.d) {
        best = { d, target: { kind: "point", feature: f.id, ring: r, vertex: v } };
      }
    }),
  );
  if (best) return (best as { target: Target }).target;
  for (const f of features) {
    const pluses = plusHandles(input.space, view, f, kind);
    const plus = handleAt(
      pluses.map((h) => h.screen),
      p,
      HANDLE_REACH,
    );
    if (plus !== null) {
      const { segment, at } = pluses[plus]!;
      return { kind: "insert", feature: f.id, segment, at };
    }
  }
  let line: { d: number; target: Target } | null = null;
  features.forEach((f, i) =>
    screens[i]!.forEach((ring, r) => {
      const n = ring.length;
      const last = f.kind === "zone" ? n : n - 1;
      for (let s = 0; s < last; s++) {
        const a = ring[s]!;
        const b = ring[(s + 1) % n]!;
        if (a === FAR || b === FAR) continue;
        const d = distanceToSegment(p, a, b);
        if (d <= LINE_REACH[kind] && (!line || d < line.d)) {
          line = { d, target: { kind: "line", feature: f.id, ring: r, segment: s } };
        }
      }
    }),
  );
  return line ? (line as { target: Target }).target : null;
}

/** Stands in for a point that is not on the screen: never within reach. */
const FAR: ScreenPoint = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];

/**
 * What a press is on, in this order, the first three only while editing with Select: a corner of
 * the selected path or zone; one of its "+" handles (shown, and found, by the pointer's kind); the
 * selected marker, or the inside of the selected zone; then any feature; then nothing.
 */
export function pick(input: PickInput, at: Point, kind: PointerKind = "mouse"): Target | null {
  const { view, chosen } = input;
  const p: ScreenPoint = [at.x, at.y];
  const group = input.group;
  const onPivot =
    kind !== "touch" &&
    input.editing &&
    input.tool === "select" &&
    !!input.pivot &&
    Math.hypot(input.pivot[0] - p[0], input.pivot[1] - p[1]) <= PIVOT_REACH[kind];
  if (input.editing && input.tool === "select" && input.points) {
    const found = pickInPoints(input, input.points, p, kind);
    if (found) return found;
    if (onPivot) return { kind: "pivot", feature: "" };
    const feature = shapeAt(input.shapes, p);
    return feature === null ? null : { kind: "feature", feature };
  }
  if (onPivot) return { kind: "pivot", feature: "" };
  if (input.editing && input.tool === "select" && group) {
    // The name is dragged to place it; any piece drags the whole group.
    if (insideDrawn(input.shapes, group.id, p)) return { kind: "groupName", feature: group.id };
    const piece = shapeAt(
      input.shapes.filter((s) => group.members.has(s.id)),
      p,
    );
    if (piece !== null) return { kind: "group", feature: group.id };
  }
  if (input.editing && input.tool === "select" && chosen) {
    if (chosen.kind === "marker") {
      const s = view.project(chosen.at);
      if (s && Math.hypot(s[0] - at.x, s[1] - at.y) < 24) {
        return { kind: "marker", feature: chosen.id };
      }
    } else if (chosen.kind === "label") {
      // A label is dragged from anywhere on its words, as a marker is from its dot.
      if (insideDrawn(input.shapes, chosen.id, p)) return { kind: "marker", feature: chosen.id };
    } else if (chosen.kind === "path" || chosen.kind === "zone") {
      // A corner on the far side of a globe is not drawn, so it cannot be picked.
      const corner = vertexAt(
        projectAll(view, chosen.points).map((s) => s ?? FAR),
        p,
      );
      if (corner !== null) return { kind: "corner", feature: chosen.id, vertex: corner };
      const pluses = plusHandles(input.space, view, chosen, kind);
      const plus = handleAt(
        pluses.map((h) => h.screen),
        p,
        HANDLE_REACH,
      );
      if (plus !== null) {
        const { segment, at: position } = pluses[plus]!;
        return { kind: "insert", feature: chosen.id, segment, at: position };
      }
      if (chosen.kind === "zone" && insideDrawn(input.shapes, chosen.id, p)) {
        return { kind: "zone", feature: chosen.id };
      }
    }
  }
  const feature = shapeAt(input.shapes, p);
  return feature === null ? null : { kind: "feature", feature };
}

/** Whether a point of the screen is inside a zone as it was drawn, by any of its pieces. */
function insideDrawn(shapes: Shape[], id: string, p: ScreenPoint): boolean {
  return shapes.some(
    (s) =>
      s.id === id &&
      s.kind === "zone" &&
      (s.inside ? s.inside(p) : s.points.length >= 3 && pointInPolygon(p, s.points)),
  );
}

/**
 * What a right-click acts on: a corner or a "+" of the selected feature, a feature, or an empty
 * place.
 */
export type MenuTarget =
  | { kind: "corner"; feature: string; vertex: number }
  | { kind: "insert"; feature: string; segment: number; at: Position }
  | { kind: "feature"; feature: string }
  | { kind: "nothing" };

/** The context menu's target from what `pick` found: the selected marker or zone is a feature. */
export function menuTargetOf(target: Target | null): MenuTarget {
  if (!target || target.kind === "stop" || target.kind === "pivot") return { kind: "nothing" };
  if (target.kind === "corner" || target.kind === "insert") return target;
  if (target.kind === "point" && target.ring === 0) {
    return { kind: "corner", feature: target.feature, vertex: target.vertex };
  }
  return { kind: "feature", feature: target.feature };
}
