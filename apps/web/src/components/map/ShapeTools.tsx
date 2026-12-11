/**
 * The controls for editing shapes freely (stage 58, docs/designs/stage-58-shape-editing.md): turn
 * and flip buttons, the Shape section of the panels (with Turn by and Size), the bar over the map
 * in points, and the strip at its foot that counts the points picked.
 */
import {
  BetweenHorizontalStart,
  FlipHorizontal2,
  FlipVertical2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Spline,
  Trash2,
  Waves,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { shortcutText } from "../../keys.ts";
import type { Detail } from "../../map/useDetail.ts";
import type { ShapeEdit } from "../../map/useShapeEdit.ts";
import { Tip } from "../ui/Tip.tsx";
import "./ShapeTools.css";

/** Turn left and right by 15°, and flip across and upside down. */
export function TurnFlipButtons({ edit, can }: { edit: ShapeEdit; can: boolean }) {
  const off = can ? undefined : true;
  const note = can ? {} : { note: "Pick two or more points, or a shape" };
  const button = (label: string, keys: string, icon: ReactNode, run: () => void) => (
    <Tip label={label} keys={shortcutText(keys)} {...note}>
      <button
        type="button"
        className="quiet shape-icon"
        aria-label={label}
        aria-disabled={off}
        onClick={() => can && run()}
      >
        {icon}
      </button>
    </Tip>
  );
  return (
    <span className="shape-turns" role="group" aria-label="Turn and flip">
      {button("Turn left 15°", "map.turnLeft", <RotateCcw size={16} aria-hidden="true" />, () =>
        edit.turnBy(-15),
      )}
      {button("Turn right 15°", "map.turnRight", <RotateCw size={16} aria-hidden="true" />, () =>
        edit.turnBy(15),
      )}
      {button("Flip across", "map.flipAcross", <FlipVertical2 size={16} aria-hidden="true" />, () =>
        edit.flip(true),
      )}
      {button(
        "Flip upside down",
        "map.flipDown",
        <FlipHorizontal2 size={16} aria-hidden="true" />,
        () => edit.flip(false),
      )}
    </span>
  );
}

/** A number field that acts on Enter, then empties: Turn by, Size. */
function ActField({
  label,
  unit,
  placeholder,
  disabled,
  onAct,
}: {
  label: string;
  unit: string;
  placeholder: string;
  disabled: boolean;
  onAct: (n: number) => boolean | void;
}) {
  const [text, setText] = useState("");
  return (
    <label className="shape-field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="decimal"
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          const n = Number(text);
          if (text.trim() !== "" && Number.isFinite(n) && onAct(n) !== false) setText("");
        }}
      />
      <span className="muted">{unit}</span>
    </label>
  );
}

/**
 * The Shape section of the panel for one feature or several picked: Edit points, turn and flip,
 * and Turn by and Size, which act on Enter.
 */
export function ShapeSection({ edit, can }: { edit: ShapeEdit; can: boolean }) {
  if (edit.whole.length === 0 || edit.inPoints) return null;
  return (
    <fieldset className="shape-section">
      <legend>Shape</legend>
      <div className="shape-row">
        {edit.lined.length > 0 && (
          <Tip label="Edit points" keys={shortcutText("map.enter")}>
            <button type="button" className="quiet" onClick={() => edit.enterPoints()}>
              <Spline size={16} aria-hidden="true" /> Edit points
            </button>
          </Tip>
        )}
        <TurnFlipButtons edit={edit} can={can} />
      </div>
      <div className="shape-row">
        <ActField
          label="Turn by"
          unit="°"
          placeholder="0"
          disabled={!can}
          onAct={(n) => n !== 0 && edit.turnBy(n)}
        />
        <ActField
          label="Size"
          unit="%"
          placeholder="100"
          disabled={!can}
          onAct={(n) => n > 0 && n !== 100 && edit.sizeBy(n / 100)}
        />
      </div>
      {edit.lined.length > 0 && <DetailBlock detail={edit.detail} />}
    </fieldset>
  );
}

/** The bar over the map in points: whose points, how to pick, Pull neighbours, and Done. */
export function PointsOptions({
  edit,
  names,
  mode,
  onMode,
  touch,
}: {
  edit: ShapeEdit;
  names: string;
  mode: "click" | "box" | "lasso";
  onMode: (mode: "click" | "box" | "lasso") => void;
  touch: boolean;
}) {
  const modes = [
    [
      "click",
      touch ? "Tap" : "Click",
      touch ? "Tap points to pick them" : "Click a point or a line; Shift adds",
    ],
    ["box", "Box", touch ? "One finger draws a box; two move the map" : "Drag a box round points"],
    [
      "lasso",
      "Lasso",
      touch ? "One finger draws a loop; two move the map" : "Drag a loop round points",
    ],
  ] as const;
  return (
    <div
      className="map-hint map-options pick-options points-options"
      role="toolbar"
      aria-label="Points"
    >
      <strong className="points-whose" title={names}>
        Points · {names}
      </strong>
      <span className="map-curve" role="group" aria-label="Pick points by">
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
      </span>
      <label className="points-pull">
        <input
          type="checkbox"
          checked={edit.pull}
          onChange={(e) => edit.setPull(e.target.checked)}
        />
        {touch ? "Pull" : "Pull neighbours"}
      </label>
      {edit.pull && !touch && (
        <label className="points-reach">
          <span className="sr-only">Reach</span>
          <input
            type="range"
            min={20}
            max={300}
            value={edit.reach}
            aria-label="Reach of Pull neighbours, in pixels"
            onChange={(e) => edit.setReach(Number(e.target.value))}
          />
        </label>
      )}
      <Tip label="Back to whole shapes" keys="Esc">
        <button type="button" className="primary" onClick={() => edit.leavePoints()}>
          Done
        </button>
      </Tip>
    </div>
  );
}

/** The strip at the foot of the map in points: the points picked, Delete, Add points between. */
export function PointsStrip({
  edit,
  total,
  can,
}: {
  edit: ShapeEdit;
  total: number;
  can: boolean;
}) {
  const n = edit.picked.size;
  const why = edit.removeReason;
  const [detailOpen, setDetailOpen] = useState(false);
  const detailOk = edit.detail.offered;
  const showDetail = detailOpen && detailOk;
  return (
    <div className="pick-strip points-strip" role="status">
      {showDetail && <DetailBlock detail={edit.detail} popup />}
      <span>
        {n > 0 ? (
          <>
            <strong>{n}</strong> of {total} points
          </>
        ) : (
          <span className="muted">Pick points: click one, click a line, or Shift-drag a box</span>
        )}
      </span>
      <Tip
        label="Delete the picked points"
        keys={shortcutText("map.delete")}
        {...(why && n > 0 ? { note: why } : {})}
      >
        <button
          type="button"
          className="quiet"
          aria-disabled={why ? true : undefined}
          onClick={() => !why && edit.removePicked()}
        >
          <Trash2 size={16} aria-hidden="true" /> Delete
        </button>
      </Tip>
      <Tip label="A point in the middle of each picked line">
        <button
          type="button"
          className="quiet"
          aria-disabled={n < 2 ? true : undefined}
          onClick={() => n >= 2 && edit.addPointsBetween()}
        >
          <BetweenHorizontalStart size={16} aria-hidden="true" /> Add points between
        </button>
      </Tip>
      <Tip
        label="Fewer or more points between the first and last picked"
        {...(detailOk ? {} : { note: "Pick two or more points" })}
      >
        <button
          type="button"
          className={`quiet${showDetail ? " is-on" : ""}`}
          aria-disabled={detailOk ? undefined : true}
          aria-expanded={showDetail}
          onClick={() => {
            if (!detailOk) return;
            if (showDetail) edit.detail.cancel();
            setDetailOpen(!showDetail);
          }}
        >
          <Waves size={16} aria-hidden="true" /> Detail
        </button>
      </Tip>
      <TurnFlipButtons edit={edit} can={can} />
    </div>
  );
}

/** The id of the Detail slider, which the feature menu's Detail… puts the focus on. */
export const DETAIL_SLIDER_ID = "shape-detail-slider";

const MODES = [
  ["keep", "Keep shape", "New points go on the old line: nothing moves"],
  ["round", "Round off", "New points go on a smooth curve through the old ones"],
  ["rough", "Rough", "The line wanders off its old place, by a pattern the seed sets"],
] as const;

/**
 * Detail (stage 61): a Fewer ↔ More slider for how many points the picked paths and zones (or
 * the picked stretch) have, shown on the map as it moves; Keep shape, Round off or Rough for new
 * points; and Apply or Cancel. Enter applies, Esc cancels.
 */
export function DetailBlock({ detail, popup }: { detail: Detail; popup?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const [seedText, setSeedText] = useState<string | null>(null);
  const d = detail;
  if (!d.offered) return null;
  const more = d.count > d.total;
  const showModes = d.count >= d.total;
  const drift = d.drift < 1 ? "under 1 px" : `${Math.round(d.drift)} px`;
  const note = !d.pending
    ? null
    : d.fewer
      ? `the edge moves up to ${drift} at this zoom`
      : d.mode === "rough"
        ? "the line wanders off its old place"
        : d.mode === "round" || !more
          ? "new points round it off"
          : "the shape stays as it is";
  return (
    <div
      className={`shape-detail${popup ? " is-popup" : ""}`}
      role="group"
      aria-label="Detail"
      onKeyDown={(e) => {
        if (e.key === "Escape" && d.pending) {
          e.preventDefault();
          e.stopPropagation();
          d.cancel();
        } else if (e.key === "Enter" && d.pending && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault();
          e.stopPropagation();
          (e.target as HTMLElement).blur?.();
          d.apply();
        }
      }}
    >
      <div className="shape-detail-head">
        <span className="shape-detail-title">Detail</span>
        <label className="shape-detail-count">
          <input
            type="number"
            inputMode="numeric"
            aria-label="Points"
            value={text ?? String(d.count)}
            onFocus={() => setText(String(d.count))}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => {
              const n = Number(text);
              if (text !== null && text.trim() !== "" && Number.isFinite(n) && n !== d.count)
                d.setCount(n);
              setText(null);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.stopPropagation();
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
            }}
          />
          <span>points</span>
        </label>
      </div>
      <div className="shape-detail-slider">
        <span>Fewer</span>
        <input
          id={popup ? undefined : DETAIL_SLIDER_ID}
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(d.pos)}
          aria-label="Detail: fewer or more points"
          aria-valuetext={`${d.count} points`}
          onChange={(e) => d.setPos(Number(e.target.value))}
        />
        <span>More</span>
      </div>
      {d.atFewest && d.pos < 50 && (
        <p className="muted shape-detail-note">As few as these shapes can have</p>
      )}
      {d.pending && (
        <p className="shape-detail-note">
          <strong>{d.count === d.total ? d.total : `${d.total} → ${d.count}`}</strong> points ·{" "}
          {note}
        </p>
      )}
      {showModes && (
        <span className="map-curve shape-detail-modes" role="group" aria-label="New points">
          {MODES.map(([m, label, tip]) => (
            <Tip key={m} label={tip}>
              <button
                type="button"
                className={d.mode === m ? "is-on" : ""}
                aria-pressed={d.mode === m}
                onClick={() => d.setMode(m)}
              >
                {label}
              </button>
            </Tip>
          ))}
        </span>
      )}
      {showModes && d.mode === "rough" && (
        <div className="shape-detail-rough">
          <label>
            <span className="shape-detail-label">How far</span>
            <span className="muted">Near</span>
            <input
              type="range"
              min={2}
              max={100}
              value={Math.round(d.far * 100)}
              aria-label="How far the points move"
              onChange={(e) => d.setFar(Number(e.target.value) / 100)}
            />
            <span className="muted">Far</span>
          </label>
          <label>
            <span className="shape-detail-label">Scale</span>
            <span className="muted">Smooth</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(d.scale * 100)}
              aria-label="Scale: smooth or spiky"
              onChange={(e) => d.setScale(Number(e.target.value) / 100)}
            />
            <span className="muted">Spiky</span>
          </label>
          <div className="shape-detail-seed">
            <label>
              <span className="shape-detail-label">Seed</span>
              <input
                type="text"
                spellCheck={false}
                aria-label="Seed"
                value={seedText ?? d.seed}
                onChange={(e) => {
                  setSeedText(e.target.value);
                  d.setSeed(e.target.value);
                }}
                onBlur={() => setSeedText(null)}
              />
            </label>
            <Tip label="Again">
              <button
                type="button"
                className="quiet shape-icon"
                aria-label="Again"
                onClick={() => {
                  setSeedText(null);
                  d.again();
                }}
              >
                <RefreshCw size={15} aria-hidden="true" />
              </button>
            </Tip>
          </div>
        </div>
      )}
      {d.pending && (
        <div className="shape-detail-acts">
          <Tip label="Make the change" keys="Enter">
            <button type="button" className="primary" onClick={() => d.apply()}>
              Apply
            </button>
          </Tip>
          <Tip label="Put it back" keys="Esc">
            <button type="button" onClick={() => d.cancel()}>
              Cancel
            </button>
          </Tip>
        </div>
      )}
    </div>
  );
}
