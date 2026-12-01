/**
 * A place for the travel tool or a statement: a list of the map's places (settlements, forts and
 * the author's own), and a button that makes the next click on the map the choice. A point picked
 * on the map that is not a place is a point, named by where it is.
 */
import { useId } from "react";
import { Crosshair } from "lucide-react";
import { Icon } from "../../../components/ui/Icon.tsx";
import type { PlaceRef, TravelPlace } from "../../../wizard/travel/index.ts";

const POINT = "__point";

export function PlacePick({
  label,
  value,
  places,
  onChange,
  picking,
  onPickMap,
  field,
}: {
  label: string;
  value: PlaceRef | null;
  places: readonly TravelPlace[];
  onChange: (ref: PlaceRef | null, place: TravelPlace | null) => void;
  /** The next click on the map sets this one. */
  picking?: boolean;
  /** Absent where the map cannot be picked on (a statement being edited). */
  onPickMap?: () => void;
  /** Names the field for the page to find ("a", "b"): it is scrolled to and lit when a point fills it. */
  field?: string;
}) {
  const id = useId();
  const known = value?.id !== undefined && places.some((p) => p.id === value.id);
  const current = !value ? "" : known ? value.id! : POINT;
  return (
    <div className="st-place" {...(field ? { "data-pickfield": field } : {})}>
      <div className="st-place-head">
        <label htmlFor={id}>{label}</label>
        {onPickMap && (
          <button
            type="button"
            className="st-pickmap"
            aria-pressed={!!picking}
            {...(field ? { "data-pickbtn": field } : {})}
            aria-label={`Pick ${label.toLowerCase()} on the map`}
            title={
              picking
                ? "Click the map to set it (click here or press Esc to stop)"
                : "Click the map to set it"
            }
            onClick={onPickMap}
          >
            <Icon icon={Crosshair} size="sm" />
            <span>{picking ? "Click the map" : "On the map"}</span>
          </button>
        )}
      </div>
      <select
        id={id}
        value={current}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "") onChange(null, null);
          else if (v === POINT) return;
          else {
            const p = places.find((x) => x.id === v);
            if (p) onChange({ id: p.id, label: p.name, position: p.position }, p);
          }
        }}
      >
        <option value="">Choose a place…</option>
        {value && !known && <option value={POINT}>{value.label}</option>}
        {places.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
            {p.kind === "fort" ? " (fort)" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}
