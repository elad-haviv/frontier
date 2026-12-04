/**
 * The table on a phone (stage 36, decision C): a card per entry with its name and the first three
 * shown columns that have a value; a tap opens a sheet with every property as a field.
 */
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { entryUrl } from "../../api.ts";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { useScope } from "../../keys.ts";
import { Link } from "../../nav.tsx";
import { CellEditor, CellView } from "./Cells.tsx";
import { type Column, columnLabel, isEmpty, type Row, shownValue } from "./model.ts";

export function Cards({
  rows,
  columns,
  away,
  onOpen,
}: {
  rows: Row[];
  /** The columns shown, in order. */
  columns: Column[];
  /** Entries not on this device while offline. */
  away: Set<string>;
  onOpen: (row: Row) => void;
}) {
  return (
    <ul className="tt-cards" aria-label="Entries">
      {rows.map((row) => {
        const filled = columns.filter((c) => !isEmpty(shownValue(row, c).value)).slice(0, 3);
        return (
          <li key={row.path}>
            <button
              type="button"
              className={`tt-card${row.unreadable ? " is-unreadable" : ""}${away.has(row.path) ? " is-away" : ""}`}
              onClick={() => onOpen(row)}
            >
              <span className={`tt-card-name${row.draft ? " is-draft" : ""}`}>{row.title}</span>
              {row.unreadable ? (
                <span className="tt-card-line muted">Fix it in the text</span>
              ) : (
                filled.map((c) => (
                  <span key={c.key} className="tt-card-line">
                    <span className="tt-card-key">{columnLabel(c)}</span>{" "}
                    <CellView row={row} col={c} />
                  </span>
                ))
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** One entry's properties as fields, over the lower part of the screen. */
export function EntrySheet({
  row,
  columns,
  canEdit,
  why,
  onKeep,
  onClose,
}: {
  row: Row;
  /** Every column of the type, shown or not. */
  columns: Column[];
  canEdit: boolean;
  /** Why the fields cannot be changed, when the person could otherwise change them. */
  why: string | null;
  onKeep: (row: Row, col: Column, input: string | boolean | string[]) => void;
  onClose: () => void;
}) {
  useScope("dialog");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => before?.focus();
  }, []);
  return (
    <div className="tt-scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        className="tt-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={row.title}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <header>
          <h2>{row.title}</h2>
          <IconButton label="Close" icon={X} onClick={onClose} />
        </header>
        {why && <p className="muted tt-sheet-why">{why}</p>}
        <dl className="tt-sheet-fields">
          {columns.map((c) => (
            <div key={c.key}>
              <dt>
                {columnLabel(c)}
                {c.to && <small> → {c.to}</small>}
              </dt>
              <dd>
                {canEdit && c.kind !== "other" ? (
                  <CellEditor
                    key={JSON.stringify(row.values[c.key] ?? null)}
                    row={row}
                    col={c}
                    label={columnLabel(c)}
                    inSheet
                    onKeep={(input) => onKeep(row, c, input)}
                    onLeave={() => undefined}
                  />
                ) : (
                  <CellView row={row} col={c} />
                )}
              </dd>
            </div>
          ))}
        </dl>
        <p className="tt-sheet-foot">
          <Link to={entryUrl(row.path)} className="tt-open">
            Open entry
          </Link>
        </p>
      </div>
    </div>
  );
}
