import { X } from "lucide-react";
import { IconButton } from "../components/ui/IconButton.tsx";
import { Swatch } from "./FiltersPanel.tsx";
import type { ModelNode } from "./model.ts";
import "./SelectionCard.css";

/**
 * The selected entry, at the foot of the canvas: its name, its type and folder, the value it is
 * coloured by when that is a property's, and Open.
 */
export function SelectionCard({
  node,
  colour,
  hollow = false,
  value,
  keys = true,
  onOpen,
  onClear,
  onDetails,
}: {
  node: ModelNode;
  /** Its colour in the graph; null for the faint ink. */
  colour: string | null;
  /** It has no value in the colouring, drawn as a ring. */
  hollow?: boolean;
  /** The value it is coloured by, when that is a property's: "allegiance: Tide Pact". */
  value?: string | undefined;
  /** Whether the graph's keys are bound, so the tooltip names Esc; not in an entry's Graph tab. */
  keys?: boolean;
  onOpen: () => void;
  onClear: () => void;
  /** Opens the entry's links in a sheet, where the side bar is not beside the graph (stage 45). */
  onDetails?: () => void;
}) {
  return (
    <section className="graph-card" aria-label="Selected entry">
      <div className="graph-card-text">
        <h2 className="graph-card-name">{node.title}</h2>
        <p className="graph-card-folder">
          <Swatch colour={colour} hollow={hollow} />
          <span className="graph-card-where">
            {node.type && `${node.type} · `}
            {node.folder || "Top level"}
            {value && ` · ${value}`}
          </span>
          {node.unpublished && <span className="graph-card-state">Unpublished</span>}
        </p>
      </div>
      {onDetails && (
        <button type="button" className="graph-card-details" onClick={onDetails}>
          Details
        </button>
      )}
      <button type="button" className="primary graph-card-open" onClick={onOpen}>
        Open
      </button>
      <IconButton
        label="Clear the selection"
        icon={X}
        size="sm"
        {...(keys ? { shortcut: "graph.clear" } : {})}
        onClick={onClear}
      />
    </section>
  );
}
