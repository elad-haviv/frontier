/**
 * "Columns" (stage 36): which of the type's properties this device shows, the keys only some
 * entries have, and "Show only: no … yet" for each column shown, the filter for filling gaps.
 */
import * as Popover from "@radix-ui/react-popover";
import { Columns3 } from "lucide-react";
import { Icon } from "../../components/ui/Icon.tsx";
import { type Column, columnLabel } from "./model.ts";

export function ColumnsButton({
  columns,
  shown,
  missing,
  onShow,
  onMissing,
}: {
  columns: Column[];
  shown: (col: Column) => boolean;
  /** The columns whose empty cells alone are shown. */
  missing: string[];
  onShow: (col: Column, show: boolean) => void;
  onMissing: (key: string, on: boolean) => void;
}) {
  const given = columns.filter((c) => c.from !== "own");
  const own = columns.filter((c) => c.from === "own");
  const row = (c: Column) => (
    <li key={c.key} className="tt-col-row">
      <label>
        <input type="checkbox" checked={shown(c)} onChange={(e) => onShow(c, e.target.checked)} />
        <span>
          {columnLabel(c)}
          {c.from === "own" && (
            <small>
              {" "}
              · {c.entries} {c.entries === 1 ? "entry" : "entries"}
            </small>
          )}
          {c.from === "date" && <small> · a date</small>}
        </span>
      </label>
      {shown(c) && (
        <button
          type="button"
          className="chip"
          aria-pressed={missing.includes(c.key)}
          aria-label={`Show only: no ${columnLabel(c)} yet`}
          onClick={() => onMissing(c.key, !missing.includes(c.key))}
        >
          No {columnLabel(c)} yet
        </button>
      )}
    </li>
  );
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" className="quiet tt-columns-button">
          <Icon icon={Columns3} size="sm" /> Columns
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="tt-columns"
          align="end"
          sideOffset={4}
          collisionPadding={8}
          aria-label="Columns"
        >
          {columns.length === 0 ? (
            <p className="muted">No properties to show.</p>
          ) : (
            <>
              {given.length > 0 && (
                <>
                  <h3>The type's</h3>
                  <ul>{given.map(row)}</ul>
                </>
              )}
              {own.length > 0 && (
                <>
                  <h3>Only some entries have</h3>
                  <ul>{own.map(row)}</ul>
                </>
              )}
              <p className="muted tt-columns-note">Kept on this device.</p>
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
