/**
 * The Filters tab (stage 37): what colours the graph, its legend as the filter, the other filters
 * folded below it, and a line naming what is hidden. Every filter applies together.
 */
import * as Popover from "@radix-ui/react-popover";
import type { FolderColor } from "@frontier/schema";
import { X } from "lucide-react";
import { useId, useState } from "react";
import { ColourSwatches } from "../components/ColourSwatches.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import {
  type ColourBy,
  colourChoices,
  colouring,
  type Colouring,
  folderColour,
  knownBy,
  type LegendRow,
  NO_VALUE,
  type Theme,
} from "./colours.ts";
import {
  type GraphFilters,
  type HiddenItem,
  hiddenItems,
  hiddenRows,
  onlyRow,
  setRow,
  showAll,
  showItem,
} from "./filters.ts";
import { APPENDICES, type GraphModel } from "./model.ts";
import "./FiltersPanel.css";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The heading over the legend: what each row is. */
const shownBy = (c: Colouring) =>
  c.by === "folder" ? "Folders shown" : c.by === "type" ? "Types shown" : `Shown, by ${c.name}`;

export function FiltersPanel({
  model,
  filters,
  colour,
  theme,
  canColour,
  onChange,
  onHighlight,
  onTypeColour,
}: {
  model: GraphModel;
  filters: GraphFilters;
  /** The graph's colouring now. */
  colour: Colouring;
  theme: Theme;
  /** An owner may choose a type's colour here, as in Settings › Types and dates. */
  canColour: boolean;
  onChange: (next: GraphFilters) => void;
  /** A legend row is hovered or focused (its key), or left (null). */
  onHighlight: (key: string | null) => void;
  onTypeColour: (type: string, color: FolderColor | undefined) => void;
}) {
  const select = useId();
  const hidden = hiddenItems(model, filters);
  const legendHidden = hiddenRows(model, filters, colour.by);
  const noTypes = colour.by === "type" && colour.rows.every((r) => r.key === NO_VALUE);
  const prop = colour.by.startsWith("prop:")
    ? model.props.find((p) => `prop:${p.key}` === colour.by)
    : undefined;
  const none = colour.rows.find((r) => r.key === NO_VALUE);
  // The other filters, folded: types and folders always, a property only while it hides something.
  const folded: ColourBy[] = (
    [
      "type",
      "folder",
      ...Object.keys(filters.values).map((k) => `prop:${k}` as const),
    ] as ColourBy[]
  ).filter(
    (by) =>
      by !== colour.by &&
      knownBy(model, by) === by &&
      (by === "folder" ? model.folders.length > 0 : true),
  );

  return (
    <div className="graph-filters">
      {hidden.length > 0 && (
        <HiddenLine
          items={hidden}
          onShow={(item) => onChange(showItem(filters, item))}
          onShowAll={() => onChange(showAll(filters))}
        />
      )}
      <label className="graph-filters-label" htmlFor={select}>
        Colour by
      </label>
      <select
        id={select}
        className="graph-colour-by"
        value={colour.by}
        onChange={(e) => onChange({ ...filters, by: e.target.value as ColourBy })}
      >
        {colourChoices(model)
          .slice(0, 2)
          .map((c) => (
            <option key={c.by} value={c.by}>
              {c.label}
            </option>
          ))}
        {model.props.length > 0 && (
          <optgroup label="A property">
            {colourChoices(model)
              .slice(2)
              .map((c) => (
                <option key={c.by} value={c.by}>
                  {c.label}
                </option>
              ))}
          </optgroup>
        )}
      </select>
      {noTypes && (
        <p className="graph-filters-hint">
          No entry has a type yet, so every entry is “No type”. Give a folder a type in the library,
          or add types in Settings › Types and dates.
        </p>
      )}

      {colour.by === "folder" && model.folders.length === 0 ? (
        <p className="muted graph-filters-none">The library has no folders to choose from.</p>
      ) : (
        <fieldset className="graph-legend-rows" onMouseLeave={() => onHighlight(null)}>
          <legend className="graph-filters-label">{shownBy(colour)}</legend>
          {colour.rows.map((row) => (
            <LegendTick
              key={row.key}
              row={row}
              shown={!legendHidden.has(row.key)}
              colour={folderColour(row.color, theme)}
              picker={
                canColour && colour.by === "type" && model.types.some((t) => t.name === row.key)
                  ? {
                      value: row.auto ? undefined : (row.color ?? undefined),
                      onPick: (c) => onTypeColour(row.key, c),
                    }
                  : null
              }
              onTick={(on) => onChange(setRow(filters, colour.by, row.key, on))}
              onOnly={() => onChange(onlyRow(filters, colour, row.key))}
              onHighlight={onHighlight}
            />
          ))}
        </fieldset>
      )}
      {prop && none && (
        <p className="graph-filters-hint">
          Only {prop.types.join(", ")} entries have {prop.key}. The rest are “No {prop.key}”.
        </p>
      )}

      {folded.map((by) => (
        <Folded
          key={by}
          c={colouring(model, by)}
          hidden={hiddenRows(model, filters, by)}
          onTick={(key, on) => onChange(setRow(filters, by, key, on))}
        />
      ))}

      <label className="graph-filter graph-orphans">
        <input
          type="checkbox"
          checked={filters.orphans}
          onChange={(e) => onChange({ ...filters, orphans: e.target.checked })}
        />
        <span className="graph-filter-name">Hide entries left without links</span>
      </label>
    </div>
  );
}

/** "Hidden: event × · 02 People × · Show all" */
function HiddenLine({
  items,
  onShow,
  onShowAll,
}: {
  items: HiddenItem[];
  onShow: (item: HiddenItem) => void;
  onShowAll: () => void;
}) {
  return (
    <div className="graph-hidden" role="group" aria-label="Hidden">
      <span>Hidden:</span>
      {items.map((item) => (
        <span key={`${item.by}\n${item.key}`} className="graph-hidden-chip">
          {item.label}
          <button
            type="button"
            aria-label={`Show ${item.label}`}
            title={`Show ${item.label}`}
            onClick={() => onShow(item)}
          >
            <Icon icon={X} size="sm" />
          </button>
        </span>
      ))}
      <button type="button" className="plain graph-show-all" onClick={onShowAll}>
        Show all
      </button>
    </div>
  );
}

/** One row of the legend: a tick, the colour, the name and the count, and "Only". */
function LegendTick({
  row,
  shown,
  colour,
  picker,
  onTick,
  onOnly,
  onHighlight,
}: {
  row: LegendRow;
  shown: boolean;
  colour: string | null;
  /** For a type, to an owner: the colour is a button that opens the swatches. */
  picker: { value: FolderColor | undefined; onPick: (c: FolderColor | undefined) => void } | null;
  onTick: (on: boolean) => void;
  onOnly: () => void;
  onHighlight: (key: string | null) => void;
}) {
  const entries = plural(row.count, "entry", "entries");
  return (
    <div
      className={`graph-filter graph-legend-row${shown ? "" : " is-off"}`}
      data-row={row.key}
      onMouseEnter={() => onHighlight(row.key)}
      onFocus={() => onHighlight(row.key)}
      onBlur={() => onHighlight(null)}
    >
      <input
        type="checkbox"
        checked={shown}
        aria-label={`${row.label}, ${entries}`}
        onChange={(e) => onTick(e.target.checked)}
      />
      <span className="graph-filter-name" aria-hidden="true" onClick={() => onTick(!shown)}>
        {row.label}
        {row.auto && <span className="graph-filter-auto"> · auto</span>}
      </span>
      <span className="graph-filter-count" aria-hidden="true">
        {row.count}
      </span>
      <button
        type="button"
        className="plain graph-filter-only"
        aria-label={`Only ${row.label}`}
        onClick={onOnly}
      >
        Only
      </button>
      {picker ? (
        <TypeColour name={row.label} colour={colour} {...picker} />
      ) : (
        <Swatch colour={colour} hollow={row.hollow === true} />
      )}
    </div>
  );
}

/** A legend's colour: a dot, or a ring for no value. */
export function Swatch({ colour, hollow = false }: { colour: string | null; hollow?: boolean }) {
  return (
    <span
      className={`graph-swatch${hollow ? " is-hollow" : ""}`}
      aria-hidden="true"
      style={colour && !hollow ? { background: colour } : undefined}
    />
  );
}

/** A type's colour as a button: the eight colours and Automatic, as in Settings. */
function TypeColour({
  name,
  colour,
  value,
  onPick,
}: {
  name: string;
  colour: string | null;
  value: FolderColor | undefined;
  onPick: (c: FolderColor | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const heading = useId();
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="graph-swatch is-button"
          aria-label={`Colour of ${name}`}
          title={`Colour of ${name}`}
          style={colour ? { background: colour } : undefined}
        />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="graph-colour-pop"
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          aria-labelledby={heading}
        >
          <h2 id={heading} className="graph-colour-pop-title">
            Colour of {name}
          </h2>
          <ColourSwatches
            value={value}
            none="Automatic"
            label={`Colour of ${name}`}
            onChange={(c) => {
              onPick(c);
              setOpen(false);
            }}
          />
          <p className="graph-filters-hint">
            Every view of the graph uses it. Also in Settings › Types and dates.
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Another colouring's rows as a plain tick list, folded unless something in it is hidden. */
function Folded({
  c,
  hidden,
  onTick,
}: {
  c: Colouring;
  hidden: ReadonlySet<string>;
  onTick: (key: string, on: boolean) => void;
}) {
  // The appendices, hidden until ticked, are the default, not a filter: they are not counted.
  const off = c.rows.filter(
    (r) => hidden.has(r.key) && !(c.by === "folder" && r.key === APPENDICES),
  ).length;
  const [open, setOpen] = useState(off > 0);
  const title = c.by === "folder" ? "Folders" : c.by === "type" ? "Types" : c.name;
  return (
    <details
      className="graph-folded"
      open={open}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
    >
      <summary>
        {title} <span>· {off > 0 ? `${off} hidden` : "all shown"}</span>
      </summary>
      {c.rows.map((row) => (
        <label key={row.key} className={`graph-filter${hidden.has(row.key) ? " is-off" : ""}`}>
          <input
            type="checkbox"
            checked={!hidden.has(row.key)}
            onChange={(e) => onTick(row.key, e.target.checked)}
          />
          <span className="graph-filter-name">{row.label}</span>
        </label>
      ))}
    </details>
  );
}
