/**
 * Connects the map's pointer to the world's inputs: a stroke becomes brush ops (or locked areas)
 * pushed through `session.edit` under one coalesce key, so the whole drag is one undo step and is
 * drawn at once; when the pointer lifts, the full resolution is built again in the background.
 */
import { useEffect, useMemo, useRef } from "react";
import {
  type StageId,
  type StageOutputs,
  type Vec3,
  lockRegion,
  lockedCells,
  makeGrid,
  stageOfLayer,
} from "../../../wizard/index.ts";
import type { SessionState, WizardSession } from "../session.ts";
import {
  type Availability,
  type StageBrush,
  type ToolMode,
  StrokeSampler,
  brushFor,
  modeFor,
  newStrokeId,
  opposite,
  radiusRad,
  spacingFor,
  stampOp,
  strokeLabel,
} from "./brushModel.ts";
import type { LockMask, MapPaint } from "./mapTools.ts";
import { type ToolsState, useTools } from "./toolsStore.ts";
import type { ViewId } from "../../../wizard/index.ts";

export interface BrushNow {
  availability: Availability;
  /** The mode in force on the selected stage (the one chosen, or the stage's first). */
  mode: ToolMode | null;
  /** The brush is on and can paint now. */
  active: boolean;
}

/** What the brush can do on the selected stage right now. */
export function useBrushNow(
  state: SessionState,
  selected: StageId | "planet",
  tools: ToolsState,
): BrushNow {
  const frame = state.frame;
  const availability = brushFor(selected, state.stages, (l) => !!frame?.rasters[l]);
  const mode = availability.ok ? modeFor(availability.brush, tools.mode) : null;
  const active = tools.brushOn && availability.ok && state.busy === null && state.compare === null;
  return { availability, mode, active };
}

interface Stroke {
  id: string;
  sampler: StrokeSampler | null;
  k: number;
}

export function useMapPaint(
  session: WizardSession,
  state: SessionState,
  selected: StageId | "planet",
  setView: (v: ViewId) => void,
): { paint: MapPaint | undefined; lockMask: LockMask | null } {
  const tools = useTools();
  const now = useBrushNow(state, selected, tools);
  const radius = radiusRad(tools.sizeKm, state.inputs.planet.radiusEarth);

  // The handlers read the latest of everything through this, so `paint` itself stays steady.
  const live = useRef({ state, tools, now, selected, radius });
  live.current = { state, tools, now, selected, radius };
  const stroke = useRef<Stroke | null>(null);

  const paint = useMemo<MapPaint | undefined>(() => {
    if (!now.active) return undefined;
    return {
      on: true,
      radius,
      begin: () => {
        stroke.current = { id: newStrokeId(), sampler: null, k: 0 };
      },
      stamp: (point: Vec3, alt: boolean) => {
        const L = live.current;
        const st = stroke.current;
        if (!st || !L.now.availability.ok || !L.now.mode || L.selected === "planet") return;
        const brush: StageBrush = L.now.availability.brush;
        const mode = alt ? opposite(L.now.mode) : L.now.mode;
        if (!st.sampler) st.sampler = new StrokeSampler(spacingFor(mode, L.radius));
        const points = st.sampler.add(point);
        if (points.length === 0) return;
        const label = strokeLabel(L.now.mode, brush);
        const key = `stroke:${st.id}`;
        if (mode === "lock") {
          const frame = L.state.frame;
          if (!frame) return;
          const grid = makeGrid(frame.n);
          const rasters: StageOutputs["rasters"] = {};
          for (const [id, r] of Object.entries(frame.rasters)) {
            if (stageOfLayer(id) === brush.stage) rasters[id] = r;
          }
          const layers = Object.keys(rasters);
          const locks = points.map((p) =>
            lockRegion(
              grid,
              { rasters, features: [] },
              brush.stage,
              layers,
              p,
              L.radius,
              `${st.id}.${st.k++}`,
            ),
          );
          void session.edit(label, (d) => void d.locks.push(...locks), key);
        } else {
          const ops = points.map((p) => {
            const op = stampOp({
              id: `${st.id}.${st.k++}`,
              brush,
              mode,
              settings: L.tools,
              centre: p,
              radius: L.radius,
            });
            return op!;
          });
          void session.edit(label, (d) => void d.edits.push(...ops), key);
        }
      },
      end: () => {
        const had = stroke.current?.sampler?.count ?? 0;
        stroke.current = null;
        if (had > 0) void session.catchUp();
      },
    };
    // `radius` changes the ring, nothing else the handlers need.
  }, [now.active, radius, session]);

  // Land is drawn from the crust layer, which the satellite picture does not use: paint on what shows.
  const wantView = now.active && selected === "crust";
  useEffect(() => {
    if (wantView) setView("crust");
  }, [wantView, setView]);

  const frame = state.frame;
  const locks = state.inputs.locks;
  const lockMask = useMemo<LockMask | null>(() => {
    if (!tools.showLocks || selected === "planet" || !frame) return null;
    if (!locks.some((l) => l.kind === "region" && l.stage === selected)) return null;
    return { n: frame.n, cells: lockedCells(selected, locks, makeGrid(frame.n)) };
  }, [tools.showLocks, selected, frame?.n, locks]);

  return { paint, lockMask };
}
