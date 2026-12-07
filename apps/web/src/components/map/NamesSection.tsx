import { shortcutText } from "../../keys.ts";
import { Tip } from "../ui/Tip.tsx";
import "./Biomes.css";

/**
 * Layers › Names (stage 42): markers' names, always written (shown ticked so the section is
 * complete), and the names of paths and zones, a view on this device turned with N.
 */
export function NamesSection({
  on,
  onChange,
  anyNamed,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  /** Some path or zone has a name to write. */
  anyNamed: boolean;
}) {
  return (
    <section className="map-legend map-names" aria-label="Names">
      <h3>Names</h3>
      <p className="biome-view map-names-rows" role="group" aria-label="Names on the map">
        <label>
          <input type="checkbox" checked disabled /> Places
        </label>
        <Tip label="Show or hide the names of paths and zones" keys={shortcutText("map.names")}>
          <label>
            <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />{" "}
            Paths and zones
          </label>
        </Tip>
      </p>
      <p className="muted map-names-note">
        {anyNamed
          ? "Written where they fit at this zoom. On this device only."
          : "No path or zone has a name yet. Name one in its side bar."}
      </p>
    </section>
  );
}
