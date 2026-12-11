import type { Length, Position } from "@frontier/geo";
import type { ReactNode } from "react";
import { shortcutText } from "../../keys.ts";
import { lengthText } from "../../map/lengthText.ts";
import { canFinish, FEWEST_POINTS, type Tool } from "../../map/tools.ts";
import { Tip } from "../ui/Tip.tsx";

/** Whether the pointer can hover, as a mouse can: the hint's words follow it. */
const canHover = () =>
  typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

/** The line over the map that says how to use the drawing tools while editing. */
export function MapHints({
  tool,
  sketch,
  measured,
  sphere,
  curve,
  freehand = false,
  onFreehand,
  layer,
  onCurve,
  onFinish,
  onClear,
  onSize,
  biome = null,
  snap = null,
  layerPicker = null,
}: {
  /** The Zone tool's choice of biome for new zones. */
  biome?: ReactNode;
  /** Snapping, on or off, and what it snaps to (stage 49: with the tools that place points). */
  snap?: ReactNode;
  /** The choice of the layer new features go into; without it, the layer is named. */
  layerPicker?: ReactNode;
  tool: Tool;
  /** The points placed so far. */
  sketch: Position[];
  measured: Length | null;
  sphere: boolean;
  /** New paths and zones are curved. */
  curve: boolean;
  /** The Zone tool draws freehand: a drag traces the zone (stage 58). */
  freehand?: boolean;
  onFreehand?: (on: boolean) => void;
  /** The name of the layer new features go into. */
  layer: string;
  onCurve: (curved: boolean) => void;
  onFinish: () => void;
  onClear: () => void;
  /** Asks for the radius of a world, or the scale from the measured line. */
  onSize: () => void;
}) {
  const hover = canHover();
  const into =
    layer && !layerPicker ? <span className="map-hint-layer"> Drawing into {layer}.</span> : null;
  if (tool === "path" || tool === "zone") {
    const ready = canFinish(tool, sketch);
    const finish = tool === "zone" ? "Finish zone" : "Finish path";
    const tracing = tool === "zone" && freehand && sketch.length === 0;
    return (
      <div
        className="map-hint map-options map-draw-hint"
        role="toolbar"
        aria-label={tool === "zone" ? "Zone options" : "Path options"}
      >
        <span className="map-options-caption">
          {tracing
            ? hover
              ? "Hold and trace round the area · Let go to make the zone"
              : "Trace round the area with a finger. Let go to make the zone."
            : hover
              ? "Click to add points · Double-click or Enter to finish · Esc to cancel"
              : "Tap to add points. Tap the last point again to finish."}
          {into}
        </span>{" "}
        {/* A phone's bar stays short, over a short map: there the Zone button, held, offers
            Freehand, and the bar shows the choice only while Freehand is on. */}
        {tool === "zone" && onFreehand && (hover || freehand) && (
          <span className="map-curve" role="group" aria-label="Draw by">
            {([false, true] as const).map((on) => (
              <Tip
                key={String(on)}
                label={on ? "Freehand: hold and trace the zone" : "Points: click each corner"}
              >
                <button
                  type="button"
                  className={freehand === on ? "is-on" : ""}
                  aria-pressed={freehand === on}
                  onClick={() => onFreehand(on)}
                >
                  {on ? "Freehand" : "Points"}
                </button>
              </Tip>
            ))}
          </span>
        )}{" "}
        {tool === "zone" && biome}{" "}
        <span className="map-curve" role="group" aria-label="Straight or curved">
          {([false, true] as const).map((on) => (
            <Tip
              key={String(on)}
              label={
                on ? "Curved: a smooth line through the points" : "Straight from point to point"
              }
              keys={shortcutText("map.curve")}
            >
              <button
                type="button"
                className={curve === on ? "is-on" : ""}
                aria-pressed={curve === on}
                onClick={() => onCurve(on)}
              >
                {on ? "Curved" : "Straight"}
              </button>
            </Tip>
          ))}
        </span>{" "}
        {snap}
        {layerPicker}
        {!tracing && (
          <Tip
            label={finish}
            keys={shortcutText("map.finish")}
            note={
              ready
                ? hover
                  ? "Or double-click the last point · Esc to cancel"
                  : "Or tap the last point again"
                : `A ${tool} needs at least ${FEWEST_POINTS[tool]} points`
            }
          >
            <button
              type="button"
              className="primary"
              aria-disabled={!ready || undefined}
              onClick={() => ready && onFinish()}
            >
              {finish}
            </button>
          </Tip>
        )}
      </div>
    );
  }
  if (tool === "split") {
    const ready = sketch.length >= 2;
    return (
      <div className="map-hint map-options" role="toolbar" aria-label="Split options">
        <span className="map-options-caption">
          {hover
            ? "Draw a line through the zones · Double-click or Enter to cut · Esc to stop"
            : "Tap points across the zones, then Split."}
        </span>{" "}
        <Tip
          label="Split the zones"
          keys={shortcutText("map.finish")}
          {...(ready ? {} : { note: "Draw a line of two or more points first" })}
        >
          <button
            type="button"
            className="primary"
            aria-disabled={!ready || undefined}
            onClick={() => ready && onFinish()}
          >
            Split
          </button>
        </Tip>
      </div>
    );
  }
  if (tool === "marker") {
    return (
      <div className="map-hint map-options" role="toolbar" aria-label="Marker options">
        <span className="map-options-caption">
          {hover ? "Click where each marker goes · Esc to stop" : "Tap where the marker goes."}
          {into}
        </span>{" "}
        {snap}
        {layerPicker}
      </div>
    );
  }
  if (tool === "label") {
    return (
      <div className="map-hint map-options" role="toolbar" aria-label="Label options">
        <span className="map-options-caption">
          {hover
            ? "Click where the words go, then type · Esc to stop"
            : "Tap where the words go, then type."}
          {into}
        </span>{" "}
        {layerPicker}
      </div>
    );
  }
  if (tool === "place") {
    return (
      <p className="map-hint" role="status">
        {sketch.length === 0
          ? "Tap a spot, or tap around an area, to place features there."
          : sketch.length < 3
            ? "Placing around this spot. Tap more points to mark an area."
            : "Placing in this area."}{" "}
        {sketch.length > 0 && (
          <button type="button" className="plain" onClick={onClear}>
            Clear
          </button>
        )}
      </p>
    );
  }
  if (tool === "measure") {
    return (
      <p className="map-hint" role="status">
        {measured ? lengthText(measured, sphere) : "Tap two or more points."}{" "}
        {sketch.length > 0 && (
          <button type="button" className="plain" onClick={onClear}>
            Clear
          </button>
        )}{" "}
        {(sphere || measured) && (
          <button type="button" className="plain" onClick={onSize}>
            {sphere ? "Set the radius" : "Set the scale from this line"}
          </button>
        )}
      </p>
    );
  }
  return null;
}

/** The box being marked to focus on, or the hint that says how to mark it. */
export function FocusBox({
  box,
  focusing,
  onCancel,
}: {
  box: [number, number, number, number] | null;
  focusing: boolean;
  onCancel: () => void;
}) {
  return (
    <>
      {box && (
        <div
          className="focus-box"
          style={{
            left: Math.min(box[0], box[2]),
            top: Math.min(box[1], box[3]),
            width: Math.abs(box[2] - box[0]),
            height: Math.abs(box[3] - box[1]),
          }}
        />
      )}
      {focusing && !box && (
        <p className="map-hint focus-hint" role="status">
          Drag a box around the place to focus on.{" "}
          <button type="button" className="plain" onClick={onCancel}>
            Cancel
          </button>
        </p>
      )}
    </>
  );
}

/**
 * The Select tool's options (stage 54): pick by a click (a tap), a box or a free-hand loop, and
 * Select all. In Click, Shift-drag still draws a box.
 */
export function PickOptions({
  mode,
  onMode,
  onSelectAll,
  touch,
  extra = null,
}: {
  /** More controls at the end of the bar: turn, flip and Edit points for what is picked (stage 58). */
  extra?: ReactNode;
  mode: "click" | "box" | "lasso";
  onMode: (mode: "click" | "box" | "lasso") => void;
  onSelectAll: () => void;
  /** On a touch screen: "Tap" rather than "Click", and one finger draws while two pan. */
  touch: boolean;
}) {
  const modes = [
    [
      "click",
      touch ? "Tap" : "Click",
      touch ? "Tap each one to pick it" : "Click to pick; Shift-drag draws a box",
    ],
    [
      "box",
      "Box",
      touch
        ? "One finger draws a box; two fingers move the map"
        : "Drag a box: what is inside is picked. Alt: what it touches",
    ],
    [
      "lasso",
      "Lasso",
      touch
        ? "One finger draws a loop; two fingers move the map"
        : "Drag a loop: what is inside is picked",
    ],
  ] as const;
  return (
    <div className="map-hint map-options pick-options" role="toolbar" aria-label="Select options">
      <span className="map-options-caption">Pick by</span>{" "}
      <span className="map-curve" role="group" aria-label="Pick by">
        {modes.map(([m, label, tip]) => (
          <Tip key={m} label={tip}>
            <button
              type="button"
              className={mode === m ? "is-on" : ""}
              aria-pressed={mode === m}
              onClick={() => onMode(m)}
            >
              {label}
            </button>
          </Tip>
        ))}
      </span>{" "}
      <Tip label="Select all" keys={shortcutText("map.selectAll")}>
        <button type="button" className="quiet" onClick={onSelectAll}>
          Select all
        </button>
      </Tip>
      {extra && (
        <>
          <span className="map-options-sep" aria-hidden="true" />
          {extra}
        </>
      )}
    </div>
  );
}
