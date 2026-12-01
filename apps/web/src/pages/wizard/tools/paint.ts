/**
 * Connects the map's pointer to the world's inputs: a stroke becomes brush ops (or locked areas)
 * pushed through `session.edit` under one coalesce key, so the whole drag is one undo step and is
 * drawn at once; when the pointer lifts, the full resolution is built again in the background.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  type Lock,
  type StageId,
  type Vec3,
  lockedCells,
  makeGrid,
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
import { isRangeLayer } from "../../../wizard/stages/lifeIds.ts";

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
  const availability = brushFor(
    selected,
    state.stages,
    (l) => !!frame?.rasters[l],
    isRangeLayer(tools.lifeLayer) ? tools.lifeLayer : null,
  );
  const mode = availability.ok ? modeFor(availability.brush, tools.mode) : null;
  const active = tools.brushOn && availability.ok && state.busy === null && state.compare === null;
  return { availability, mode, active };
}

interface Disc {
  id: string;
  centre: [number, number, number];
  radius: number;
}

interface Stroke {
  id: string;
  sampler: StrokeSampler | null;
  k: number;
  /** Locked areas of a "Lock area" stroke: kept until the pointer lifts, then locked in one go. */
  discs: Disc[];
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
  // The areas of a lock stroke in progress, drawn hatched before they are locked.
  const [pending, setPending] = useState<Disc[]>([]);

  const paint = useMemo<MapPaint | undefined>(() => {
    if (!now.active) return undefined;
    return {
      on: true,
      radius,
      begin: () => {
        stroke.current = { id: newStrokeId(), sampler: null, k: 0, discs: [] };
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
          for (const p of points) {
            st.discs.push({ id: `${st.id}.${st.k++}`, centre: p, radius: L.radius });
          }
          setPending([...st.discs]);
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
        const st = stroke.current;
        stroke.current = null;
        if (!st?.sampler?.count) return;
        const L = live.current;
        if (st.discs.length > 0 && L.now.availability.ok) {
          const stage = L.now.availability.brush.stage;
          void session.lockAreas(stage, st.discs, "Lock an area").then(() => setPending([]));
        } else if (L.selected === "plates") void session.remake("plates");
        else void session.catchUp();
      },
    };
    // `radius` changes the ring, nothing else the handlers need.
  }, [now.active, radius, session]);

  // Land is drawn from the crust layer, which the satellite picture does not use: paint on what shows.
  const wantView = now.active && selected === "crust";
  useEffect(() => {
    if (wantView) setView("crust");
  }, [wantView, setView]);
  // Plates are drawn on the Plates layer.
  const wantPlates = now.active && selected === "plates";
  useEffect(() => {
    if (wantPlates) setView("plates");
  }, [wantPlates, setView]);
  // A species' range is painted on the Life layer, which shows that range.
  const wantLife = now.active && selected === "life";
  useEffect(() => {
    if (wantLife) setView("life");
  }, [wantLife, setView]);

  const frame = state.frame;
  const locks = state.inputs.locks;
  const lockMask = useMemo<LockMask | null>(() => {
    if (!tools.showLocks || selected === "planet" || !frame) return null;
    const grid = makeGrid(frame.n);
    const drawn: Lock[] = [
      ...locks,
      ...pending.map((d): Lock => ({
        kind: "region",
        id: d.id,
        stage: selected,
        centre: d.centre,
        radius: d.radius,
        n: frame.n,
        layers: {},
      })),
    ];
    if (!drawn.some((l) => l.kind === "region" && l.stage === selected)) return null;
    return { n: frame.n, cells: lockedCells(selected, drawn, grid) };
  }, [tools.showLocks, selected, frame?.n, locks, pending]);

  return { paint, lockMask };
}
