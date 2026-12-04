/**
 * The legend over the canvas's bottom-left corner (stage 37, desktop): the colouring's values and
 * their colours, so the picture reads with the side bar shut. A row is a button that hides or
 * shows its entries; hovering or focusing it lights them.
 */
import { type Colouring, folderColour, type Theme } from "./colours.ts";
import { Swatch } from "./FiltersPanel.tsx";
import "./GraphLegend.css";

export function GraphLegend({
  colour,
  hidden,
  theme,
  onToggle,
  onHighlight,
}: {
  colour: Colouring;
  hidden: ReadonlySet<string>;
  theme: Theme;
  onToggle: (key: string, shown: boolean) => void;
  onHighlight: (key: string | null) => void;
}) {
  if (colour.rows.length === 0) return null;
  return (
    <div
      className="graph-legend"
      role="group"
      aria-label="Legend"
      onMouseLeave={() => onHighlight(null)}
    >
      <p className="graph-legend-title" aria-hidden="true">
        {colour.name}
      </p>
      {colour.rows.map((row) => {
        const shown = !hidden.has(row.key);
        return (
          <button
            key={row.key}
            type="button"
            className={`graph-legend-item${shown ? "" : " is-off"}`}
            aria-pressed={shown}
            onClick={() => onToggle(row.key, !shown)}
            onMouseEnter={() => onHighlight(row.key)}
            onFocus={() => onHighlight(row.key)}
            onBlur={() => onHighlight(null)}
          >
            <Swatch colour={folderColour(row.color, theme)} hollow={row.hollow === true} />
            <span>{row.label}</span>
          </button>
        );
      })}
    </div>
  );
}
