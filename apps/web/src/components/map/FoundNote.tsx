/**
 * The note Find paths kept on a path it made (stage 47). Editing: the note in full, when it was
 * made, a mark once the path has been changed by hand since, Find again and Remove note. Reading:
 * the one line for readers, when there is one.
 */
import type { MapFeature, PathFound } from "@frontier/schema";
import { changedSince, foundOf, madeOn, withoutFound } from "../../map/found.ts";
import "./FoundNote.css";

export function FoundNote({
  feature,
  onChange,
  onFindAgain,
}: {
  feature: MapFeature;
  onChange: (next: MapFeature) => void;
  /** Opens Find paths with the clicks and choices it was found with; absent where it can't. */
  onFindAgain?: ((found: PathFound) => void) | undefined;
}) {
  const found = foundOf(feature);
  if (!found) return null;
  const changed = changedSince(feature);
  const date = madeOn(found.at);
  return (
    <section className="field found-note" aria-label="Found with Find paths">
      <span>
        Found with Find paths
        {changed && <span className="found-changed">changed since</span>}
      </span>
      <div className="found-box">
        <p>{found.note}</p>
        <p className="found-meta">
          {[date, changed ? "the path has been changed by hand since; the time may be off" : ""]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <div className="found-actions">
          {onFindAgain && found.again && (
            <button
              type="button"
              title="Opens Find paths with the same ends, stops and way of travelling"
              onClick={() => onFindAgain(found)}
            >
              Find again
            </button>
          )}
          <button type="button" onClick={() => onChange(withoutFound(feature))}>
            Remove note
          </button>
        </div>
      </div>
    </section>
  );
}

/** For readers: the one line, such as "About 16 days by cart, Harbor to Ostmere." */
export function FoundBrief({ feature }: { feature: MapFeature }) {
  const brief = foundOf(feature)?.brief;
  if (!brief) return null;
  return <p className="found-brief">{brief}</p>;
}
