/**
 * The page's side of the features: the rows the panel lists, the pins the map draws, and the
 * handlers that turn a click or a drag into one undoable edit of the world's inputs.
 */
import { useEffect, useMemo } from "react";
import { MARKED_KINDS } from "../mapDraw.ts";
import { placeKindOf } from "../../../wizard/markers/sets.ts";
import { labelRank } from "./mapPins.ts";
import { isSpeciesKind } from "../../../wizard/stages/lifeIds.ts";
import {
  type SettlementNow,
  isCivPlace,
  isHistoryKind,
  isRouteKind,
  isTerritoryKind,
} from "../../../wizard/features/civ.ts";
import { FULL_N } from "../../../wizard/index.ts";
import type { Feature, WorldInputs } from "../../../wizard/index.ts";
import {
  type FeatureRow,
  type HiddenFeature,
  addPlaceIn,
  describe,
  hiddenOf,
  moveIn,
  rowsOf,
} from "../../../wizard/features/model.ts";
import type { SessionState, WizardSession } from "../session.ts";
import type { MapPins, PinPoint } from "./mapPins.ts";
import { featuresUi, resetFeaturesUi, setFeaturesUi, useFeaturesUi } from "./store.ts";

export interface FeatureData {
  rows: FeatureRow[];
  hidden: HiddenFeature[];
  /** The stage's own feature (as the world has it now) by id; none for the author's places. */
  featureById: Map<string, Feature>;
}

const NONE: Feature[] = [];

/**
 * The world is drawn from the coarse run while the full-size one is on its way. What the coarse run
 * makes of the peoples and the species (their names, their number) is not what the full-size run
 * will make, so the screen shows them as a sketch: nothing of them is listed, named or locked.
 */
export function isSketch(state: Pick<SessionState, "frame" | "fullPending">): boolean {
  return state.fullPending && state.frame !== null && state.frame.n < FULL_N;
}

/** The kinds of places a sketch leaves out: peoples and their history, and the species. */
export const isSketchKind = (kind: string): boolean =>
  isCivPlace(kind) || isHistoryKind(kind) || isSpeciesKind(kind);

/** The rows and hidden places of a set of features, under the world's inputs. */
export function featureDataOf(
  features: readonly Feature[],
  inputs: Pick<WorldInputs, "featureMeta" | "userFeatures" | "locks" | "edits"> &
    Partial<Pick<WorldInputs, "seed" | "stages">>,
  sketch = false,
): FeatureData {
  const shown = sketch ? features.filter((f) => !isSketchKind(f.kind)) : features;
  const rows = rowsOf(shown, inputs as WorldInputs);
  return {
    rows: sketch ? rows.filter((r) => !isSketchKind(r.kind) || r.user) : rows,
    hidden: hiddenOf(inputs as WorldInputs),
    featureById: new Map(shown.map((f) => [f.id, f])),
  };
}

/** The places of the world: those the stages made and those the author placed. */
export function useFeatureData(state: SessionState): FeatureData {
  const features = state.frame?.features ?? NONE;
  // The seed and the stages' settings are read for the names made from them (a volcano's).
  const { featureMeta, userFeatures, locks, edits, seed, stages } = state.inputs;
  const sketch = isSketch(state);
  return useMemo(
    () =>
      featureDataOf(features, { featureMeta, userFeatures, locks, edits, seed, stages }, sketch),
    [features, featureMeta, userFeatures, locks, edits, seed, stages, sketch],
  );
}

/** What the Civilisations layer says about the pins: which settlements stood at the moment shown. */
export interface CivPins {
  /** Only the settlements (and the picked place) are drawn: the map is a whole-world one. */
  only?: boolean;
  /** The sketch of the history is shown: nothing of the peoples is listed, and a pick waits. */
  sketch?: boolean;
  /** The settlements that existed then, with their size; null when the layer is not shown. */
  settlements: ReadonlyMap<string, SettlementNow> | null;
  /** The map shows religions, so the holy sites are drawn. */
  holy: boolean;
}

/** What the map is given: the pins, the selection, and what a click or a drag does. */
export function useFeaturePins(
  session: WizardSession,
  state: SessionState,
  civ?: CivPins,
): MapPins {
  const ui = useFeaturesUi();
  const { rows } = useFeatureData(state);

  // Another world starts with nothing picked.
  useEffect(() => {
    resetFeaturesUi();
    return resetFeaturesUi;
  }, [session]);

  // A place that is gone (hidden, deleted, or undone) cannot stay picked. (While a sketch stands in
  // for the world the places are not listed, and the pick waits.)
  const sketch = civ?.sketch === true || isSketch(state);
  useEffect(() => {
    if (sketch) return;
    if (ui.selected && !rows.some((r) => r.id === ui.selected)) setFeaturesUi({ selected: null });
  }, [rows, ui.selected, sketch]);

  const civSettlements = civ?.settlements ?? null;
  const only = civ?.only === true;
  const civHoly = civ?.holy ?? false;
  const points = useMemo<PinPoint[]>(() => {
    const marked = new Set<string>(MARKED_KINDS);
    const out: PinPoint[] = [];
    for (const r of rows) {
      const picked = r.id === ui.selected;
      // A species is shown by its range, not by a pin, unless it is the picked one. Peaks and
      // lakes have a dot of their own; a river is a line, shown by its name. The territories and
      // routes of the Civilisations stage are drawn by the layer, and have a pin only when picked.
      let show: boolean;
      if (picked) show = true;
      else if (isSpeciesKind(r.kind)) show = false;
      else if (isTerritoryKind(r.kind) || isRouteKind(r.kind)) show = false;
      else if (r.kind === "holy-site") show = civHoly;
      else if (civSettlements) {
        // On the Civilisations layer the pins are the places of people: the settlements that
        // stood at the moment shown (the author's own always), and the holy sites on religions.
        show =
          r.kind === "settlement" && (r.props["index"] === undefined || civSettlements.has(r.id));
      } else if (only) {
        // A whole-world map (plant cover) is read under the pins: only settlements stay.
        show = r.kind === "settlement";
      } else show = r.geom === "point" ? !marked.has(r.kind) : r.name !== null;
      if (!show) continue;
      const then = r.kind === "settlement" ? civSettlements?.get(r.id) : undefined;
      const props = then ? { ...r.props, size: then.size, ruin: then.ruin } : r.props;
      const place = r.kind === "settlement" && r.props["index"] !== undefined;
      const placeKind = placeKindOf(r.kind, props);
      out.push({
        id: r.id,
        kind: r.kind,
        position: r.position,
        label: r.label,
        named: r.name !== null,
        user: r.user,
        ...(r.user && r.props["adopted"] === true
          ? { brought: r.props["how"] === "inferred" ? ("inferred" as const) : ("given" as const) }
          : {}),
        locked: r.locked,
        movable:
          r.geom === "point" && !r.locked && !isSpeciesKind(r.kind) && r.kind !== "holy-site",
        rank: labelRank(r.kind, props),
        ...(placeKind ? { place: placeKind } : {}),
        ...(place ? { size: String(props["size"] ?? ""), ruin: props["ruin"] === true } : {}),
        ...(place && r.name ? { hover: `${r.name} (${describe("settlement", props)})` } : {}),
      });
    }
    return out;
  }, [rows, ui.selected, civSettlements, civHoly, only]);

  return useMemo<MapPins>(
    () => ({
      points,
      selected: ui.selected,
      placing: ui.placing !== null,
      fly: ui.fly,
      onPick: (id) => setFeaturesUi({ selected: id }),
      onPlace: (at) => {
        const kind = featuresUi().placing;
        if (!kind) return;
        let id = "";
        void session.edit("Add a place", (d) => {
          id = addPlaceIn(d, kind, at).id;
        });
        setFeaturesUi({ selected: id, placing: null });
      },
      onMove: (id, to) => {
        const row = rows.find((r) => r.id === id);
        if (!row || row.locked || row.geom !== "point" || isSpeciesKind(row.kind)) return;
        void session.edit("Move a place", (d) => moveIn(d, row, to), `move:${id}`);
      },
    }),
    [points, ui.selected, ui.placing, ui.fly, rows, session],
  );
}
