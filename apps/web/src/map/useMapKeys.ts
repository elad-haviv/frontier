/**
 * The map's keys, in the `map` scope of the keys registry. Each acts in viewing, in editing or in
 * both, as keys.ts says; an action that does not apply returns false, so the key passes on. Keys a
 * focused control also uses (the arrows, Delete, Backspace, undo and redo) act only when the focus
 * is on the map's frame or on nothing.
 */
import { type RefObject, useEffect, useRef } from "react";
import { focusIsFree, useScope, useShortcut } from "../keys.ts";
import type { Tool } from "./tools.ts";

/** How far an arrow moves the map, and Shift with an arrow, in pixels. */
export const PAN_STEP = 80;
export const PAN_FAR = 320;

export interface MapKeys {
  editing: boolean;
  /** The map's frame: while it, or nothing, has the focus, the frame's keys are free. */
  frame: RefObject<HTMLElement | null>;
  focusing: boolean;
  stopFocus: () => void;
  /** A path, zone or measured line is being drawn. */
  drawing: boolean;
  cancelDrawing: () => void;
  /** Takes back the last point of the drawing: Delete or Backspace while drawing. */
  takeBack: () => void;
  /** Finishes the path or zone being drawn; false when it has too few points. */
  finish: () => boolean | void;
  /**
   * Turns curves on or off: for the next path or zone while a drawing tool is on, else for the
   * selected path or zone; false when neither applies.
   */
  toggleCurve: () => boolean | void;
  tool: Tool;
  /** The tools this map has: a schematic map has no measuring. */
  tools: Tool[];
  setTool: (tool: Tool) => void;
  vertex: number | null;
  clearVertex: () => void;
  selected: string | null;
  clearSelection: () => void;
  edit: () => void;
  done: () => void;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  /** Deletes the picked point, or else the selection. */
  remove: () => void;
  zoom: (factor: number) => void;
  fit: () => void;
  pan: (dx: number, dy: number) => void;
  toggleLayers: () => void;
  /** Turns time on or off; false when the map has no time to turn on. */
  toggleTime: () => boolean | void;
  /** Snapping on or off. */
  toggleSnap: () => void;
  /** The selection is a member of a group, gone inside it: Esc comes back out to the group. */
  inside?: boolean;
  /** Back out from a member to its group. */
  backOut?: () => void;
  /** Several are picked: Esc lets them go first. */
  picking?: boolean;
  clearPicks?: () => void;
  /** Groups what is picked; false when it cannot be. */
  group?: () => boolean | void;
  /** Ungroups the selected group; false when no group is selected. */
  ungroup?: () => boolean | void;
  /** Goes inside the selected group, to its first member; false when no group is selected. */
  enter?: () => boolean | void;
  /** Picks everything that can be picked (stage 54); false when it cannot. */
  selectAll?: () => boolean | void;
  /** Inverts the pick (stage 54). */
  invert?: () => boolean | void;
  /** Duplicates what is picked (stage 54). */
  duplicate?: () => boolean | void;
  /**
   * Moves what is picked by pixels on the screen (stage 54): the arrows do this rather than pan
   * while several are picked. False when nothing can move.
   */
  nudge?: (dx: number, dy: number) => boolean | void;
  /** A zone tool on what is picked (stage 55); false when it cannot be used. */
  zoneOp?: (op: "merge" | "cut" | "overlap") => boolean | void;
  /** Starts Split with a line on the selected zone (stage 55); false when none is selected. */
  split?: () => boolean | void;
  /** In points (stage 58): Esc lets the picked points go, then leaves points. */
  inPoints?: boolean;
  pointsBack?: () => void;
  /** Stage 61: a Detail change is shown and not yet applied; Esc puts it back. */
  detailPending?: boolean;
  cancelDetail?: () => void;
  /** Turns what is picked by degrees, clockwise (stage 58); false when nothing can turn. */
  turnBy?: (degrees: number) => boolean | void;
  /** Flips what is picked across, or upside down (stage 58); false when nothing can flip. */
  flip?: (across: boolean) => boolean | void;
  /** Turn is on (stage 51): Esc ends it. */
  turning?: boolean;
  stopTurning?: () => void;
  /** Focus mode (stage 50): its key turns it on or off, and Esc leaves it when nothing else is left. */
  focusMode?: boolean;
  toggleFocusMode?: () => boolean | void;
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [1, 0],
  ArrowRight: [-1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};

/**
 * Esc, one step at a time: a Detail change shown (stage 61), the focus box, then the drawing in progress (the tool stays), then a
 * tool other than Select, then points (stage 58: the points picked, then points themselves), then
 * the picked point, then several picked, then from inside a group back out to it, then the
 * selection, then focus mode. Turn, when on, ends right after the focus box. False when none
 * applies.
 */
export function cancelStep(k: MapKeys): boolean {
  if (k.editing && k.detailPending && k.cancelDetail) {
    k.cancelDetail();
    return true;
  }
  if (k.focusing) {
    k.stopFocus();
    return true;
  }
  if (k.turning && k.stopTurning) {
    k.stopTurning();
    return true;
  }
  if (k.editing && k.drawing) {
    k.cancelDrawing();
    return true;
  }
  if (k.editing && k.tool !== "select") {
    k.setTool("select");
    return true;
  }
  if (k.editing && k.inPoints && k.pointsBack) {
    k.pointsBack();
    return true;
  }
  if (k.editing && k.vertex !== null) {
    k.clearVertex();
    return true;
  }
  if (k.picking && k.clearPicks) {
    k.clearPicks();
    return true;
  }
  if (k.inside && k.backOut) {
    k.backOut();
    return true;
  }
  if (k.selected !== null) {
    k.clearSelection();
    return true;
  }
  if (k.focusMode && k.toggleFocusMode) {
    k.toggleFocusMode();
    return true;
  }
  return false;
}

export function useMapKeys(k: MapKeys) {
  useScope("map");
  // The arrow pressed: the registry's actions are not handed the event, so it is heard first,
  // on the way down to the registry's own listener.
  const lastKey = useRef("");
  useEffect(() => {
    const hear = (e: KeyboardEvent) => (lastKey.current = e.key);
    document.addEventListener("keydown", hear, { capture: true });
    return () => document.removeEventListener("keydown", hear, { capture: true });
  }, []);
  const free = () => focusIsFree(document.activeElement, k.frame.current);
  const { editing } = k;

  useShortcut("map.edit", () => (editing ? false : k.edit()));
  useShortcut("map.done", () => (editing ? k.done() : false));
  const tool = (t: Tool) => () => (editing && k.tools.includes(t) ? k.setTool(t) : false);
  useShortcut("map.select", tool("select"));
  useShortcut("map.marker", tool("marker"));
  useShortcut("map.path", tool("path"));
  useShortcut("map.zone", tool("zone"));
  useShortcut("map.measure", tool("measure"));
  useShortcut("map.label", tool("label"));
  useShortcut("map.place", tool("place"));
  useShortcut("map.find", tool("find"));
  useShortcut("map.paths", tool("paths"));
  useShortcut("map.biomes", tool("biomes"));
  useShortcut("map.snap", () => (editing && free() ? k.toggleSnap() : false));
  useShortcut("map.undo", () => (editing && free() && k.canUndo ? k.undo() : false));
  useShortcut("map.redo", () => (editing && free() && k.canRedo ? k.redo() : false));
  useShortcut("map.delete", () => {
    if (!editing || !free()) return false;
    if (k.drawing) return k.takeBack();
    return k.vertex !== null || k.selected !== null || k.picking ? k.remove() : false;
  });
  useShortcut("map.finish", () =>
    editing && free() && k.drawing && (k.tool === "path" || k.tool === "zone" || k.tool === "split")
      ? k.finish()
      : false,
  );
  const zoneOp = (op: "merge" | "cut" | "overlap") => () =>
    editing && free() && k.zoneOp ? k.zoneOp(op) : false;
  useShortcut("map.merge", zoneOp("merge"));
  useShortcut("map.cutAway", zoneOp("cut"));
  useShortcut("map.overlap", zoneOp("overlap"));
  useShortcut("map.split", () => (editing && free() && k.split ? k.split() : false));
  // Ctrl+G and ⌘G are the browser's "find next": the map takes them only from its own frame.
  useShortcut("map.group", () => (editing && free() && k.group ? k.group() : false));
  useShortcut("map.ungroup", () => (editing && free() && k.ungroup ? k.ungroup() : false));
  useShortcut("map.enter", () => (editing && free() && !k.drawing && k.enter ? k.enter() : false));
  useShortcut("map.selectAll", () => (editing && free() && k.selectAll ? k.selectAll() : false));
  useShortcut("map.invert", () => (editing && free() && k.invert ? k.invert() : false));
  useShortcut("map.duplicate", () =>
    editing && free() && !k.drawing && k.duplicate ? k.duplicate() : false,
  );
  const turn = (degrees: number) => () =>
    editing && free() && k.turnBy ? k.turnBy(degrees) : false;
  useShortcut("map.turnLeft", turn(-15));
  useShortcut("map.turnRight", turn(15));
  useShortcut("map.turnLeftFine", turn(-1));
  useShortcut("map.turnRightFine", turn(1));
  useShortcut("map.flipAcross", () => (editing && free() && k.flip ? k.flip(true) : false));
  useShortcut("map.flipDown", () => (editing && free() && k.flip ? k.flip(false) : false));
  useShortcut("map.curve", () => (editing ? k.toggleCurve() : false));
  useShortcut("map.cancel", () => cancelStep(k));
  useShortcut("map.zoomIn", () => k.zoom(1.6));
  useShortcut("map.zoomOut", () => k.zoom(1 / 1.6));
  useShortcut("map.fit", () => k.fit());
  const pan = (by: number) => () => {
    const way = ARROWS[lastKey.current];
    if (!way || !free()) return false;
    // While several are picked, the arrows nudge them instead (stage 54).
    if (
      editing &&
      k.nudge &&
      k.nudge(-way[0] * (by === PAN_STEP ? 1 : 10), -way[1] * (by === PAN_STEP ? 1 : 10)) !== false
    )
      return;
    k.pan(way[0] * by, way[1] * by);
  };
  useShortcut("map.pan", pan(PAN_STEP));
  useShortcut("map.panFar", pan(PAN_FAR));
  useShortcut("map.layers", () => k.toggleLayers());
  useShortcut("map.time", () => k.toggleTime());
  useShortcut("map.focusMode", () => (k.toggleFocusMode ? k.toggleFocusMode() : false));
}
