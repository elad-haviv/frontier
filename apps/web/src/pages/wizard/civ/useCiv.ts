/**
 * Everything the Civilisations layer needs from the world as it is now, worked out once per change:
 * the moments of the time control, the colours and highlight for the map, the overlay (borders,
 * names, routes, the picked event) and the legend's entries.
 */
import { useMemo } from "react";
import { type Feature, type Vec3, makeGrid } from "../../../wizard/index.ts";
import type { Frame } from "../../../wizard/engine/index.ts";
import { cellAt } from "../../../wizard/core/grid.ts";
import { outlines } from "../../../wizard/stages/civ/outline.ts";
import {
  type CivMap,
  type CivViewOptions,
  PRESENT_STEP,
  TIME_STEPS,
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
import { type CivDraw, type CivRoute, NO_CIV, smoothRing } from "./draw.ts";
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
  legend: {
    when: string;
    entries: { label: string; colour: string; hatch?: boolean; id?: string }[];
    /** Only the shape of the territories is known yet: no names, no list. */
    sketch: boolean;
  };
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
  /** The full-size history is still being worked out: draw the territories, name nothing. */
  sketch?: boolean;
}): CivMapData {
  const { frame, rows, ui, active, routes, picked, years } = input;
  const sketch = input.sketch === true;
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
    const rasters = Array.from(
      { length: TIME_STEPS },
      (_, s) => frame.rasters[civLayer(ui.map, s)],
    );
    return ownerColours(grid, rasters, (o) => `${kind}:${ids.get(`${kind}:${o}`) ?? o}`);
  }, [active, frame, grid, ui.map, kind, ids]);

  const raster = frame?.rasters[civLayer(ui.map, ui.step)];
  const rings = useMemo(
    () => (active && grid && raster && kind ? outlines(grid, raster) : null),
    [active, grid, raster, kind],
  );
  const labels = useMemo(() => {
    if (!active || !grid || !raster || !kind || sketch) return [];
    return labelPoints(grid, raster)
      .sort((a, b) => b.area - a.area)
      .flatMap((p, rank) => {
        const text = names.get(`${kind}:${p.owner}`);
        return text
          ? [
              {
                id: `${kind}-${p.owner}`,
                text,
                position: p.position,
                rank,
                area: p.area,
                owner: p.owner,
              },
            ]
          : [];
      })
      .slice(0, 40);
  }, [active, grid, raster, kind, names, sketch]);

  // Land where people live (2 or more to the square kilometre) but no state rules: drawn in the
  // colour of its people, hatched. Only the states map has it.
  const peopleRaster = frame?.rasters["civilisations.people"];
  const peopleColours = useMemo(() => {
    if (!active || !grid || !peopleRaster || ui.map !== "states") return undefined;
    return ownerColours(grid, [peopleRaster], (o) => `people:${ids.get(`people:${o}`) ?? o}`);
  }, [active, grid, peopleRaster, ui.map, ids]);
  const unruled = useMemo(() => {
    if (!active || !grid || !peopleRaster || !peopleColours || ui.map !== "states" || !raster)
      return null;
    const pop = frame?.rasters[civLayer("population", ui.step)];
    if (!pop) return null;
    const colours = new Uint8ClampedArray(grid.count * 4);
    const area = new Map<number, number>();
    for (let i = 0; i < grid.count; i++) {
      const p = peopleRaster[i]!;
      if (raster[i] !== 0 || pop[i]! < 2 || p === 0) continue;
      const c = peopleColours.get(p);
      if (!c) continue;
      colours[i * 4] = c[0];
      colours[i * 4 + 1] = c[1];
      colours[i * 4 + 2] = c[2];
      colours[i * 4 + 3] = 255;
      area.set(p, (area.get(p) ?? 0) + grid.area[i]!);
    }
    return area.size > 0 ? { n: grid.n, colours, area } : null;
  }, [active, grid, peopleRaster, peopleColours, ui.map, ui.step, raster, frame]);

  const entries = useMemo(() => {
    if (!active || !grid || !raster || !kind || !colours || sketch) return [];
    const owners = [...ownerCells(grid, raster)]
      .sort((a, b) => b[1] - a[1])
      .flatMap(([owner]) => {
        const label = names.get(`${kind}:${owner}`);
        const c = colours.get(owner);
        const id = ids.get(`${kind}:${owner}`);
        return label && c ? [{ label, colour: rgbCss(c), ...(id ? { id } : {}) }] : [];
      })
      .slice(0, 14);
    const hatched =
      unruled && peopleColours
        ? [...unruled.area]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .flatMap(([p]) => {
              const label = names.get(`people:${p}`);
              const c = peopleColours.get(p);
              return label && c
                ? [{ label: `Lands of the ${label} (no state)`, colour: rgbCss(c), hatch: true }]
                : [];
            })
        : [];
    return [...owners, ...hatched];
  }, [active, grid, raster, kind, colours, names, ids, sketch, unruled, peopleColours]);

  // A picked state, culture, religion or people: its territory stands out and is outlined.
  const territory = picked && isTerritoryKind(picked.kind) ? picked : null;
  const territoryIndex = territory ? Number(territory.props["index"]) : NaN;
  const territoryLayer = territory ? ownerLayer(territory.kind, ui.step) : null;
  const outline = useMemo((): Vec3[][] => {
    if (!active || !grid || !frame || !territoryLayer || !Number.isFinite(territoryIndex))
      return [];
    const r = frame.rasters[territoryLayer];
    return r ? (outlines(grid, r).get(territoryIndex) ?? []).map((ring) => smoothRing(ring)) : [];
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

  const borders = useMemo(
    () => (rings ? [...rings.values()].flat().map((ring) => smoothRing(ring)) : []),
    [rings],
  );

  const draw = useMemo<CivDraw>(() => {
    if (!routes && !active) return NO_CIV;
    return {
      borders: borders,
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
      hatch: unruled ? { n: unruled.n, colours: unruled.colours } : null,
      ownerAt: grid && raster ? (v: Vec3) => raster[cellAt(grid, v[0], v[1], v[2])] ?? 0 : null,
    };
  }, [routes, active, borders, labels, routeSet, outline, event, unruled, grid, raster]);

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
    legend: { when: stop.step === PRESENT_STEP ? "now" : stop.words, entries, sketch },
    settlements,
    history,
  };
}
