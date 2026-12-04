/**
 * What a cell of a type's table shows, and the field that opens in it to change it (stage 36):
 * the same fields the Properties panel uses, one per kind.
 */
import { isThingKind, linkOf, type ThingKind } from "@frontier/vault";
import { useEffect, useId, useRef, useState } from "react";
import { entryUrl } from "../../api.ts";
import { EntryCombobox } from "../../components/EntryCombobox.tsx";
import { linkTarget } from "../../components/linkComplete.ts";
import { ThingCombobox, ThingLink } from "../../components/ThingCombobox.tsx";
import { Link } from "../../nav.tsx";
import { type Column, isEmpty, linkLabel, type Row, shownValue, valueText } from "./model.ts";

/** The links a value holds, as written between the brackets. */
const linksIn = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).map(linkOf).filter((l): l is string => l !== null);

/** A cell as it reads: a faint dash when empty, the type's value in grey, links as chips. */
export function CellView({ row, col }: { row: Row; col: Column }) {
  const { value, fromType } = shownValue(row, col);
  if (isEmpty(value)) {
    return (
      <span className="tt-empty" aria-label="Empty">
        –
      </span>
    );
  }
  let shown: React.ReactNode;
  if (col.kind === "link" || (col.kind !== "other" && linksIn(value).length > 0)) {
    const links = linksIn(value);
    shown = links.length ? (
      <span className="tt-chips-in">
        {links.map((inner) => {
          const target = row.targets?.[inner];
          return target ? (
            <Link
              key={inner}
              to={entryUrl(target)}
              className="tt-chip"
              tabIndex={-1}
              onClick={(e) => e.stopPropagation()}
            >
              {linkLabel(inner)}
            </Link>
          ) : (
            <span key={inner} className="tt-chip is-unwritten" title="Not written yet">
              {linkLabel(inner)}
            </span>
          );
        })}
      </span>
    ) : (
      valueText(value, col.kind)
    );
  } else if (isThingKind(col.kind)) {
    shown = <ThingLink value={value} />;
  } else if (col.kind === "other") {
    shown = (
      <span className="muted" title="Change this one in the text">
        {JSON.stringify(value)}
      </span>
    );
  } else {
    shown = valueText(value, col.kind);
  }
  return fromType ? (
    <span className="tt-given" title="From the type">
      {shown}
    </span>
  ) : (
    <>{shown}</>
  );
}

/** What was typed in a text field: the entry's own value as words; the type's is a placeholder. */
function typedOf(row: Row, col: Column): string {
  const own = row.values[col.key];
  if (isEmpty(own)) return "";
  if (Array.isArray(own)) return own.map(String).join(", ");
  return linkOf(own) ?? String(own);
}

/**
 * The field for one cell, by the column's kind. `onKeep` writes what was given ("" for none);
 * `onLeave` closes it unchanged. Enter keeps, Escape leaves, leaving the field keeps (a list to
 * choose from leaves unchanged when it closes without a choice).
 */
export function CellEditor({
  row,
  col,
  label,
  onKeep,
  onLeave,
  inSheet = false,
}: {
  row: Row;
  col: Column;
  label: string;
  onKeep: (input: string | boolean | string[]) => void;
  onLeave: () => void;
  /** In the phone's sheet the field stays: nothing closes, and it is not focused at once. */
  inSheet?: boolean;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const labelId = useId();
  const done = useRef(false);
  const keep = (input: string | boolean | string[]) => {
    if (done.current && !inSheet) return;
    done.current = true;
    onKeep(input);
  };
  const leave = () => {
    if (done.current && !inSheet) return;
    done.current = true;
    onLeave();
  };
  const [typed, setTyped] = useState(() => typedOf(row, col));
  const given = shownValue(row, col);
  const placeholder = given.fromType ? valueText(given.value, col.kind) : "Empty";

  // A list to choose from opens at once in the table.
  useEffect(() => {
    if (inSheet) return;
    if (col.kind === "link" || isThingKind(col.kind)) {
      box.current?.querySelector<HTMLButtonElement>("button[role=combobox]")?.click();
    }
  }, []);

  const keys = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape" && !inSheet) {
      e.preventDefault();
      e.stopPropagation();
      leave();
    } else if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      keep((e.currentTarget as HTMLInputElement).value);
    }
  };

  if (col.kind === "link" || isThingKind(col.kind)) {
    return (
      <span
        ref={box}
        className="tt-editor tt-editor-list"
        onKeyDown={(e) => {
          // Escape on the closed list leaves the cell; the open list closes itself first.
          if (!inSheet && e.key === "Escape" && !box.current?.querySelector("[cmdk-root]")) {
            e.stopPropagation();
            leave();
          }
        }}
        onBlur={(e) => {
          if (!inSheet && !box.current?.contains(e.relatedTarget as Node | null)) leave();
        }}
      >
        <span className="sr-only" id={labelId}>
          {label}
        </span>
        {col.kind === "link" ? (
          <EntryCombobox
            labelledBy={labelId}
            value={linkOf(row.values[col.key]) ?? null}
            allowNone
            {...(col.to ? { preferType: col.to } : {})}
            onChange={(path, title) => {
              if (!path) keep("");
              else void linkTarget(path, title).then((target) => keep(target));
            }}
          />
        ) : (
          <ThingCombobox
            kind={col.kind as ThingKind}
            value={row.values[col.key]}
            labelledBy={labelId}
            onChange={(next) => keep(next ?? "")}
          />
        )}
      </span>
    );
  }

  if (col.kind === "choice") {
    const now = typeof row.values[col.key] === "string" ? (row.values[col.key] as string) : "";
    const all = col.options ?? [];
    return (
      <select
        className="tt-editor"
        aria-label={label}
        autoFocus={!inSheet}
        defaultValue={now}
        onChange={(e) => keep(e.target.value)}
        onKeyDown={(e) => {
          if (!inSheet && e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            leave();
          }
        }}
        onBlur={() => !inSheet && leave()}
      >
        <option value="">{given.fromType ? `${placeholder} (the type's)` : "Not chosen"}</option>
        {(now && !all.includes(now) ? [...all, now] : all).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }

  if (col.kind === "checkbox") {
    const own = row.values[col.key];
    const on = typeof own === "boolean" ? own : given.value === true;
    return (
      <input
        type="checkbox"
        aria-label={label}
        checked={on}
        onChange={(e) => keep(e.target.checked)}
      />
    );
  }

  return (
    <input
      className="tt-editor"
      type={col.kind === "date" ? "date" : "text"}
      inputMode={col.kind === "number" ? "decimal" : undefined}
      aria-label={label}
      autoFocus={!inSheet}
      placeholder={col.kind === "list" && !given.fromType ? "Separate with commas" : placeholder}
      value={typed}
      onChange={(e) => setTyped(e.target.value)}
      onKeyDown={keys}
      onBlur={(e) => keep(e.target.value)}
    />
  );
}
