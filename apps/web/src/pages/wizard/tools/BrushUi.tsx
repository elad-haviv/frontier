/**
 * The brush's controls: Move | Brush above the map and, with the brush on, its mode, size,
 * strength and edge; under the stage's controls, what has been done by hand on the stage (clear
 * it, unlock areas, show the locks). Registered as a wizard extension in index.ts.
 */
import { useEffect, useState } from "react";
import { useDialogs } from "../../../components/Dialogs.tsx";
import { useShortcut } from "../../../keys.ts";
import { BIOME_NAMES, BIOME_RGB, type StageId, plateRgb, rgbHex } from "../../../wizard/index.ts";
import { platesOfFrame } from "../tectonics/model.ts";
import { speciesName } from "../../../wizard/features/model.ts";
import { speciesOfLayer } from "../../../wizard/stages/lifeIds.ts";
import type { SessionState } from "../session.ts";
import type { ExtensionContext } from "../extensions.ts";
import {
  MODE_LABELS,
  SIZE_MAX_KM,
  SIZE_MIN_KM,
  STAGE_BRUSHES,
  type ToolMode,
  clearAreaLocks,
  clearStageEdits,
  handWork,
  uses,
} from "./brushModel.ts";
import { Seg } from "../Seg.tsx";
import { useBrushNow } from "./paint.ts";
import { nudgeSize, resetTools, setTools, useTools } from "./toolsStore.ts";

const sizeToPos = (km: number): number =>
  Math.round((Math.log(km / SIZE_MIN_KM) / Math.log(SIZE_MAX_KM / SIZE_MIN_KM)) * 1000);
const posToSize = (pos: number): number =>
  Math.round(SIZE_MIN_KM * Math.pow(SIZE_MAX_KM / SIZE_MIN_KM, pos / 1000));

export function BrushToolbar({ ctx }: { ctx: ExtensionContext }) {
  const tools = useTools();
  const now = useBrushNow(ctx.state, ctx.selected, tools);
  // A reason is shown once the person asks for a brush the stage does not have.
  const [asked, setAsked] = useState(false);

  // A new world starts with the brush off and the quick start in view.
  useEffect(() => {
    resetTools();
  }, []);
  useEffect(() => setAsked(false), [ctx.selected]);

  const toggle = (): boolean => {
    if (!now.availability.ok) {
      setAsked(true);
      return false;
    }
    setTools({ brushOn: !tools.brushOn });
    return true;
  };
  useShortcut("world.brush", () => (ctx.state.compare || ctx.state.busy ? false : toggle()));
  useShortcut("world.sizeDown", () => (tools.brushOn ? void nudgeSize(-1) : false));
  useShortcut("world.sizeUp", () => (tools.brushOn ? void nudgeSize(1) : false));

  const on = now.availability.ok && tools.brushOn;
  const reason = now.availability.ok ? null : now.availability.reason;
  return (
    <>
      <Seg
        label="Pointer tool"
        items={[
          { id: "move", text: "Move", on: !on, onClick: () => setTools({ brushOn: false }) },
          {
            id: "brush",
            text:
              reason && ctx.phone
                ? ctx.selected === "life" && reason.startsWith("Pick a species")
                  ? "Brush (pick a species)"
                  : "Brush (not here)"
                : "Brush",
            on,
            ariaDisabled: !!reason,
            description: reason ?? undefined,
            describedBy: reason && asked ? "ww-brush-why" : undefined,
            title: reason ?? "Paint on the map (B)",
            className: reason ? "is-off" : undefined,
            onClick: () => void toggle(),
          },
        ]}
      />
      {reason && asked && (
        <span className="ww-brush-why" id="ww-brush-why" role="status">
          {reason}
        </span>
      )}
      {/* On a phone the brush's settings are a sheet at the bottom (BrushSheet). */}
      {on && now.mode && !ctx.phone && (
        <BrushBar
          mode={now.mode}
          stage={ctx.selected as StageId}
          sheet={false}
          target={targetOf(ctx.state, tools.lifeLayer, ctx.selected)}
          plates={ctx.selected === "plates" ? platesOfFrame(ctx.state.frame) : []}
        />
      )}
    </>
  );
}

/** On a phone: the brush's settings in the place of the Run bar, with a Done that puts it down. */
export function BrushSheet({ ctx }: { ctx: ExtensionContext }) {
  const tools = useTools();
  const now = useBrushNow(ctx.state, ctx.selected, tools);
  if (!ctx.phone || !now.availability.ok || !tools.brushOn || !now.mode) return null;
  return (
    <BrushBar
      mode={now.mode}
      stage={ctx.selected as StageId}
      sheet
      target={targetOf(ctx.state, tools.lifeLayer, ctx.selected)}
      plates={ctx.selected === "plates" ? platesOfFrame(ctx.state.frame) : []}
    />
  );
}

/** For the Life stage: the species whose range the brush paints, in words. */
function targetOf(state: SessionState, layer: string, selected: string): string | null {
  const id = selected === "life" ? speciesOfLayer(layer) : undefined;
  return id ? speciesName(state.frame?.features ?? [], state.inputs.featureMeta, id) : null;
}

function BrushBar({
  mode,
  stage,
  sheet,
  target,
  plates = [],
}: {
  mode: ToolMode;
  stage: StageId;
  sheet: boolean;
  /** What is painted on, where that is a choice (a species). */
  target?: string | null;
  /** The plates, for "Draw a plate". */
  plates?: readonly { index: number; name: string; slot: number }[];
}) {
  const tools = useTools();
  const brush = STAGE_BRUSHES[stage]!;
  const needs = uses(mode);
  return (
    <div className={`ww-brushbar${sheet ? " is-sheet" : ""}`} role="group" aria-label="Brush">
      {target && (
        <p className="ww-hint ww-brushbar-note" role="status">
          Painting the range of {target}.
        </p>
      )}
      <Seg
        label="Brush mode"
        items={brush.modes.map((m) => ({
          id: m,
          text: MODE_LABELS[m],
          on: mode === m,
          onClick: () => setTools({ mode: m }),
        }))}
      />
      <label className="ww-mini">
        <span>Size</span>
        <input
          type="range"
          min={0}
          max={1000}
          step={1}
          value={sizeToPos(tools.sizeKm)}
          aria-label="Brush size"
          aria-valuetext={`${tools.sizeKm} kilometres`}
          onChange={(e) => setTools({ sizeKm: posToSize(Number(e.target.value)) })}
        />
        <output>{tools.sizeKm.toLocaleString("en")} km</output>
      </label>
      {needs.strength && (
        <label className="ww-mini">
          <span>Strength</span>
          <input
            type="range"
            min={5}
            max={100}
            step={5}
            value={Math.round(tools.strength * 100)}
            aria-label="Brush strength"
            onChange={(e) => setTools({ strength: Number(e.target.value) / 100 })}
          />
          <output>{Math.round(tools.strength * 100)}%</output>
        </label>
      )}
      {needs.height && (
        <label className="ww-mini">
          <span>Height</span>
          <input
            type="number"
            className="ww-num-input"
            aria-label="Height to set, in metres"
            min={-11000}
            max={40000}
            step={50}
            value={tools.heightM}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) setTools({ heightM: v });
            }}
          />
          <span>m</span>
        </label>
      )}
      {needs.biome && (
        <label className="ww-mini">
          <span>Biome</span>
          <i
            className="ww-swatch"
            style={{ background: rgbHex(BIOME_RGB[tools.biome] ?? [128, 128, 128]) }}
            aria-hidden="true"
          />
          <select
            aria-label="Biome to paint"
            value={tools.biome}
            onChange={(e) => setTools({ biome: Number(e.target.value) })}
          >
            {BIOME_NAMES.map((n, i) => (
              <option key={n} value={i}>
                {n}
              </option>
            ))}
          </select>
        </label>
      )}
      {needs.plate && (
        <label className="ww-mini">
          <span>Plate</span>
          <i
            className="ww-swatch"
            style={{
              background: rgbHex(
                plateRgb(plates.find((p) => p.index === tools.plate)?.slot ?? tools.plate, true),
              ),
            }}
            aria-hidden="true"
          />
          <select
            aria-label="Plate to draw"
            value={tools.plate}
            onChange={(e) => setTools({ plate: Number(e.target.value) })}
          >
            {plates.map((p) => (
              <option key={p.index} value={p.index}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {needs.edge && (
        <Seg
          label="Edge"
          items={(["soft", "hard"] as const).map((e) => ({
            id: e,
            text: e === "soft" ? "Soft edge" : "Hard edge",
            on: tools.edge === e,
            onClick: () => setTools({ edge: e }),
          }))}
        />
      )}
      {sheet && (
        <button
          type="button"
          className="primary ww-brush-done"
          onClick={() => setTools({ brushOn: false })}
        >
          Done
        </button>
      )}
      {mode === "lock" ? (
        <p className="ww-hint ww-brushbar-note">
          Drag over what should stay as it is: a re-run leaves the hatched area alone.
        </p>
      ) : (
        <p className="ww-hint ww-brushbar-note">
          Alt held while painting does the opposite. {tools.brushOn ? "B turns the brush off." : ""}
        </p>
      )}
    </div>
  );
}

/** What is done by hand on the selected stage, and the ways to take it back. */
export function HandWorkPanel({ ctx }: { ctx: ExtensionContext }) {
  const tools = useTools();
  const dialogs = useDialogs();
  const { selected, session, state } = ctx;
  if (selected === "planet" || !STAGE_BRUSHES[selected]) return null;
  const stage = selected;
  const title = state.stages.find((s) => s.id === stage)?.title ?? stage;
  const made = !!state.stages.find((s) => s.id === stage)?.hasOutputs;
  const work = handWork(state.inputs, stage);
  const nothing = work.strokes + work.areas + work.other === 0;
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  async function clearEdits() {
    const ok = await dialogs.confirm({
      title: `Clear my edits on ${title}?`,
      body: `${plural(work.strokes, "brush stroke")}${work.other ? ` and ${plural(work.other, "other edit")}` : ""} on ${title} go back to what the stage makes. Undo brings them back.`,
      action: "Clear my edits",
      danger: true,
    });
    if (ok) await session.edit(`Clear my edits (${title})`, (d) => clearStageEdits(d, stage));
  }

  return (
    <section className="ww-handwork" aria-label={`By hand on ${title}`}>
      <h3>By hand</h3>
      <p className="ww-hint">
        {nothing
          ? made
            ? `Nothing on ${title} was done by hand. Turn on the brush to paint on it.`
            : `Nothing is made yet. Run ${title} first, then turn on the brush to paint on it.`
          : `${plural(work.strokes, "brush stroke")}, ${plural(work.areas, "locked area")}${work.other ? `, ${plural(work.other, "other edit")}` : ""}. These stay when ${title} is run again.`}
      </p>
      <div className="ww-row">
        <button
          type="button"
          className="ww-ghost"
          disabled={work.strokes + work.other === 0 || state.busy !== null}
          onClick={() => void clearEdits()}
        >
          Clear my edits on this stage
        </button>
        <button
          type="button"
          className="ww-ghost"
          disabled={work.areas === 0 || state.busy !== null}
          onClick={() =>
            void session.edit(`Unlock all areas (${title})`, (d) => clearAreaLocks(d, stage))
          }
        >
          Unlock all areas
        </button>
      </div>
      <label className="ww-check">
        <input
          type="checkbox"
          checked={tools.showLocks}
          onChange={(e) => setTools({ showLocks: e.target.checked })}
        />
        <span>Show locked areas on the map</span>
      </label>
    </section>
  );
}
