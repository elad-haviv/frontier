import { useRef, useState } from "react";
import { ApiFailure } from "../../api.ts";
import { below, type MapRow } from "../../map/mapsList.ts";
import { DialogFrame } from "../Dialogs.tsx";
import { ActionButton } from "../ui/ActionButton.tsx";

/**
 * Duplicate… (stage 39): a copy of a map with everything in it, under a title of its own, and for a
 * map with maps lying under it the choice to copy those too (off, since layers can be many and
 * large). The images are shared, not copied. The title starts as "Ezob (copy)", selected, so
 * typing replaces it.
 */
export function DuplicateMapDialog({
  row,
  rows,
  onDuplicate,
  onClose,
}: {
  row: MapRow;
  rows: MapRow[];
  /** Makes the copy; rejects with the reason when it cannot. */
  onDuplicate: (title: string, withUnder: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(`${row.title} (copy)`);
  const [withUnder, setWithUnder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const under = below(row.id, rows);

  async function go() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onDuplicate(title.trim() || `${row.title} (copy)`, withUnder && under.length > 0);
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "The copy could not be made.");
      setBusy(false);
    }
  }

  return (
    <DialogFrame
      title={`Duplicate “${row.title}”`}
      onCancel={onClose}
      onSubmit={() => void go()}
      initialFocus={field}
      className="duplicate-map-dialog"
    >
      <label className="field">
        <span>Title of the copy</span>
        <input
          ref={field}
          type="text"
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      {under.length > 0 && (
        <label className="check duplicate-under">
          <input
            type="checkbox"
            checked={withUnder}
            onChange={(e) => setWithUnder(e.target.checked)}
          />
          <span>
            Also copy the {under.length} {under.length === 1 ? "map" : "maps"} lying under it
            <small>{under.map((u) => u.title).join(", ")}</small>
          </span>
        </label>
      )}
      <p className="muted duplicate-note">
        The copy keeps the {row.features} {row.features === 1 ? "feature" : "features"}, their links
        to entries, the layers, styles and tags. Images are shared, not copied. It is not published
        until you publish.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="dialog-actions">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <ActionButton type="submit" className="primary" disabled={busy}>
          Duplicate
        </ActionButton>
      </p>
    </DialogFrame>
  );
}
