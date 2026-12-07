import type { LinedFeature, MapFeature } from "@frontier/schema";
import { type NameState, nameNote } from "../../map/featureNames.ts";
import "./GroupPanel.css";
import "./LayerTree.css";

/**
 * "Write the name on the map" for a path or zone (stage 42), in its Edit feature tab and its
 * Selected card, with a line that says what its name does now. Off is kept in the map file as
 * `nameOnMap: false`; on is the key left out.
 */
export function NameOnMap({
  feature,
  title,
  state,
  biome,
  disabled = false,
  onChange,
}: {
  feature: LinedFeature;
  /** The name it writes: its label, else its entry's title. */
  title: string;
  /** What its name did at the last draw. */
  state: NameState | null;
  /** A biome zone, whose legend explains it when it has no name. */
  biome: boolean;
  /** Turned only by those who can change the map. */
  disabled?: boolean;
  onChange: (next: MapFeature) => void;
}) {
  const named = title.trim() !== "";
  const writes = feature.nameOnMap !== false;
  const note = !named
    ? biome
      ? "This zone has no name, so nothing is written. The legend explains its biome."
      : "Give it a name or an entry to write it."
    : !writes
      ? nameNote("mine")
      : nameNote(state === "none" || state === "mine" || !state ? "shown" : state);
  return (
    <div className="field name-on-map">
      <label className="lt-check">
        <input
          type="checkbox"
          checked={named && writes}
          disabled={!named || disabled}
          onChange={(e) => {
            const next: Record<string, unknown> = { ...feature };
            if (e.target.checked) delete next.nameOnMap;
            else next.nameOnMap = false;
            onChange(next as MapFeature);
          }}
        />
        Write the name on the map
      </label>
      <p className="muted group-note" data-state={named && writes ? (state ?? "") : "mine"}>
        {note}
      </p>
    </div>
  );
}
