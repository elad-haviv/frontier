/**
 * Everything the Civilisations layer needs from the world as it is now, worked out once per change:
 * the moments of the time control, the colours and highlight for the map, the overlay (borders,
 * names, routes, the picked event) and the legend's entries.
 */
import { useMemo } from "react";
import { type Feature, type Vec3, makeGrid } from "../../../wizard/index.ts";
import type { Frame } from "../../../wizard/engine/index.ts";
import { outlines } from "../../../wizard/stages/civ/outline.ts";
import {
  type CivMap,
  type CivViewOptions,
  PRESENT_STEP,
  ownerCells,
  ownerColours,
  ownerLayer,
  civLayer,
  rgbCss,
} from "../../../wizard/render/civ.ts";
import {
  type HistoryItem,
  type SettlementNow,
  type TimeStop,
  historyOf,
  isTerritoryKind,
  labelPoints,
  routesAt,
  settlementsAt,
  timeStops,
} from "../../../wizard/features/civ.ts";
import type { FeatureRow } from "../../../wizard/features/model.ts";
import { type CivDraw, type CivRoute, NO_CIV } from "./draw.ts";
import type { CivUi } from "./store.ts";

/** The kind of feature each map's owners are. */
export const MAP_KIND: Record<CivMap, "state" | "culture" | "religion" | null> = {
  states: "state",
  cultures: "culture",
  religions: "religion",
  population: null,
};

const NONE: Feature[] = [];

export interface CivMapData {
  stops: TimeStop[];
  stop: TimeStop;
  options: CivViewOptions;
  draw: CivDraw;
  legend: { when: string; entries: { label: string; colour: string }[] };
  /** The settlements that existed at the moment shown, with their size then; null off the layer. */
  settlements: ReadonlyMap<string, SettlementNow> | null;
  /** The whole history, for the list. */
  history: HistoryItem[];
}

export function useCiv(input: {
  frame: Frame | null;
  rows: readonly FeatureRow[];
  ui: CivUi;
  /** The layer is the one shown. */
  active: boolean;
  /** The routes overlay is on. */
  routes: boolean;
  picked: FeatureRow | null;
  years: number;
}): CivMapData {
  const { frame, rows, ui, active, routes, picked, years } = input;
  const features = frame?.features ?? NONE;
  const stops = useMemo(() => timeStops(features, years), [features, years]);
  const stop = stops[Math.min(ui.step, stops.length - 1)] ?? stops[stops.length - 1]!;
  const grid = useMemo(() => (frame ? makeGrid(frame.n) : null), [frame?.n]);
  const kind = MAP_KIND[ui.map];

  // The stage's feature ids and the author's names, by kind and number.
  const names = useMemo(() => {
    const out = new Map<string, string>();
    for (const r of rows) {
      const n = r.props["index"];
      if (typeof n === "number" && r.name) out.set(`${r.kind}:${n}`, r.name);
    }
    return out;
  }, [rows]);
  const ids = useMemo(() => {
    const out = new Map<string, string>();
    for (const f of features) {
      const n = f.props["index"];
      if (typeof n === "number") out.set(`${f.kind}:${n}`, f.id);
    }
    return out;
  }, [features]);

  // One colour per owner for the whole history, so a state keeps its colour from year to year.
  const colours = useMemo(() => {
    if (!active || !frame || !grid || !kind) return undefined;
    const rasters = [0, 1, 2, 3, 4, 5].map((s) => frame.rasters[civLayer(ui.map, s)]);
    return ownerColours(grid, rasters, (o) => `${kind}:${ids.get(`${kind}:${o}`) ?? o}`);
  }, [active, frame, grid, ui.map, kind, ids]);

  const raster = frame?.rasters[civLayer(ui.map, ui.step)];
  const rings = useMemo(
    () => (active && grid && raster && kind ? outlines(grid, raster) : null),
    [active, grid, raster, kind],
  );
  const labels = useMemo(() => {
    if (!active || !grid || !raster || !kind) return [];
    return labelPoints(grid, raster)
      .sort((a, b) => b.area - a.area)
      .flatMap((p, rank) => {
        const text = names.get(`${kind}:${p.owner}`);
        return text
          ? [{ id: `${kind}-${p.owner}`, text, position: p.position, rank, area: p.area }]
          : [];
      })
      .slice(0, 40);
  }, [active, grid, raster, kind, names]);

  const entries = useMemo(() => {
    if (!active || !grid || !raster || !kind || !colours) return [];
    return [...ownerCells(grid, raster)]
      .sort((a, b) => b[1] - a[1])
      .flatMap(([owner]) => {
        const label = names.get(`${kind}:${owner}`);
        const c = colours.get(owner);
        return label && c ? [{ label, colour: rgbCss(c) }] : [];
      })
      .slice(0, 14);
  }, [active, grid, raster, kind, colours, names]);

  // A picked state, culture, religion or people: its territory stands out and is outlined.
  const territory = picked && isTerritoryKind(picked.kind) ? picked : null;
  const territoryIndex = territory ? Number(territory.props["index"]) : NaN;
  const territoryLayer = territory ? ownerLayer(territory.kind, ui.step) : null;
  const outline = useMemo((): Vec3[][] => {
    if (!active || !grid || !frame || !territoryLayer || !Number.isFinite(territoryIndex))
      return [];
    const r = frame.rasters[territoryLayer];
    return r ? (outlines(grid, r).get(territoryIndex) ?? []) : [];
  }, [active, grid, frame, territoryLayer, territoryIndex]);

  const history = useMemo(() => historyOf(features, 1), [features]);
  const event = ui.event ? history.find((h) => h.id === ui.event) : undefined;

  const routeSet = useMemo(
    () =>
      routes || active
        ? routesAt(features, active ? stop : (stops[PRESENT_STEP] ?? stop)).flatMap((f) => {
            const k = f.kind;
            if (f.geom !== "path" || (k !== "road" && k !== "sea-lane" && k !== "portal"))
              return [];
            const c = f.props["class"];
            const cls = c === "main" ? "main" : c === "secondary" ? "secondary" : "path";
            return [{ id: f.id, kind: k, cls, points: f.points } satisfies CivRoute];
          })
        : [],
    [routes, active, features, stop, stops],
  );

  const settlements = useMemo(
    () => (active ? settlementsAt(features, stop) : null),
    [active, features, stop],
  );

  const draw = useMemo<CivDraw>(() => {
    if (!routes && !active) return NO_CIV;
    return {
      borders: rings ? [...rings.values()].flat() : [],
      labels,
      routes: routes ? routeSet : [],
      outline,
      event:
        active && event
          ? {
              id: event.id,
              position: event.position,
              title: event.title,
              importance: event.importance,
            }
          : null,
    };
  }, [routes, active, rings, labels, routeSet, outline, event]);

  const territoryHighlight =
    territoryLayer && Number.isFinite(territoryIndex)
      ? { layer: territoryLayer, index: territoryIndex }
      : undefined;
  const options = useMemo<CivViewOptions>(
    () => ({
      map: ui.map,
      step: ui.step,
      ...(colours ? { colours } : {}),
      ...(territoryHighlight ? { highlight: territoryHighlight } : {}),
    }),
    [ui.map, ui.step, colours, territoryHighlight?.layer, territoryHighlight?.index],
  );

  return {
    stops,
    stop,
    options,
    draw,
    legend: { when: stop.step === PRESENT_STEP ? "now" : stop.words, entries },
    settlements,
    history,
  };
}
