/**
 * The places an adopted world was told about but given no spot: said above the map once it is built,
 * with the two ways to give them one (let the wizard choose, or click where each goes), and, after
 * the wizard chose, where each went and an Undo.
 */
import { Undo2 } from "lucide-react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { fitMap } from "../features/store.ts";
import { useAuditUi } from "./auditStore.tsx";

export function WaitingBanner({ built }: { built: boolean }) {
  const ui = useAuditUi();
  if (!ui || !built) return null;
  const { waiting, placed, picking } = ui;
  if (placed)
    return (
      <div className="ww-waiting is-done" role="status" data-testid="placed-note">
        <p>
          <b>Placed:</b> {placed.text}
        </p>
        <div className="ww-waiting-row">
          <button type="button" className="ww-ghost" onClick={() => fitMap(placed.at)}>
            Show on the map
          </button>
          <button
            type="button"
            className="ww-ghost"
            data-testid="placed-undo"
            onClick={ui.undoPlaced}
          >
            <Icon icon={Undo2} size="sm" /> Undo
          </button>
          <button type="button" className="ww-linklike" onClick={ui.dismissPlaced}>
            Got it
          </button>
        </div>
      </div>
    );
  if (waiting.length === 0) return null;
  const names = waiting.map((w) => w.name);
  return (
    <div className="ww-waiting" data-testid="waiting-banner">
      <p>
        <b>
          {waiting.length === 1
            ? "1 of your places is waiting for a spot"
            : `${waiting.length} of your places are waiting for a spot`}
          :
        </b>{" "}
        {names.join(", ")}.
      </p>
      {picking ? (
        <div className="ww-waiting-row">
          <span role="status">Tap the map where {names[0]} goes.</span>
          <button type="button" className="ww-ghost" onClick={() => ui.setPicking(false)}>
            Stop
          </button>
        </div>
      ) : (
        <div className="ww-waiting-row">
          <button
            type="button"
            className="primary"
            data-testid="waiting-find"
            onClick={ui.placeAll}
          >
            Find spots for them
          </button>
          <button
            type="button"
            className="ww-ghost"
            data-testid="waiting-self"
            onClick={() => ui.setPicking(true)}
          >
            I&rsquo;ll place them myself
          </button>
        </div>
      )}
    </div>
  );
}

/** The key to the diamonds that mark the author's own places on the map. */
export function MapKey({ has }: { has: boolean }) {
  if (!has) return null;
  return (
    <p className="ww-map-key" data-testid="map-key">
      <i className="ww-key-diamond is-given" aria-hidden="true" /> Your places
      <i className="ww-key-diamond is-inferred" aria-hidden="true" /> a spot the wizard chose
    </p>
  );
}
