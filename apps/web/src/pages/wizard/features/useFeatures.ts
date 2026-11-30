/**
 * The page's side of the features: the rows the panel lists, the pins the map draws, and the
 * handlers that turn a click or a drag into one undoable edit of the world's inputs.
 */
import { useEffect, useMemo } from "react";
import { MARKED_KINDS } from "../mapDraw.ts";
import { labelRank } from "./mapPins.ts";
import { isSpeciesKind } from "../../../wizard/stages/lifeIds.ts";
import type { Feature, WorldInputs } from "../../../wizard/index.ts";
import {
  type FeatureRow,
  type HiddenFeature,
  addPlaceIn,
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

/** The places of the world: those the stages made and those the author placed. */
export function useFeatureData(state: SessionState): FeatureData {
  const features = state.frame?.features ?? NONE;
  const { featureMeta, userFeatures, locks, edits } = state.inputs;
  return useMemo(() => {
    const inputs = { featureMeta, userFeatures, locks, edits } as WorldInputs;
    return {
      rows: rowsOf(features, inputs),
      hidden: hiddenOf(inputs),
      featureById: new Map(features.map((f) => [f.id, f])),
    };
  }, [features, featureMeta, userFeatures, locks, edits]);
}

/** What the map is given: the pins, the selection, and what a click or a drag does. */
export function useFeaturePins(session: WizardSession, state: SessionState): MapPins {
  const ui = useFeaturesUi();
  const { rows } = useFeatureData(state);

  // Another world starts with nothing picked.
  useEffect(() => {
    resetFeaturesUi();
    return resetFeaturesUi;
  }, [session]);

  // A place that is gone (hidden, deleted, or undone) cannot stay picked.
  useEffect(() => {
    if (ui.selected && !rows.some((r) => r.id === ui.selected)) setFeaturesUi({ selected: null });
  }, [rows, ui.selected]);

  const points = useMemo<PinPoint[]>(() => {
    const marked = new Set<string>(MARKED_KINDS);
    return rows
      .filter(
        (r) =>
          r.id === ui.selected ||
          // A species is shown by its range, not by a pin, unless it is the picked one. Peaks and
          // lakes have a dot of their own; a river is a line, shown by its name.
          (!isSpeciesKind(r.kind) && (r.geom === "point" ? !marked.has(r.kind) : r.name !== null)),
      )
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        position: r.position,
        label: r.label,
        named: r.name !== null,
        user: r.user,
        locked: r.locked,
        movable: r.geom === "point" && !r.locked && !isSpeciesKind(r.kind),
        rank: labelRank(r.kind, r.props),
      }));
  }, [rows, ui.selected]);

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
