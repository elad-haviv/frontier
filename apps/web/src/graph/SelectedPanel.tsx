import { type ReactNode } from "react";
import { Swatch } from "./FiltersPanel.tsx";
import { byName } from "@frontier/schema";
import type { GraphModel, Shown } from "./model.ts";
import "./SelectedPanel.css";

/**
 * The Selected tab of the graph's side bar, and the phone's Details sheet (stage 45): the entry
 * picked on the graph, and the entries it links to and those linking to it, each a button that
 * picks that entry and brings it to the middle.
 */
export function SelectedPanel({
  model,
  shown,
  selected,
  colourOf,
  hollowOf,
  onSelect,
  onOpen,
}: {
  model: GraphModel;
  shown: Shown;
  selected: number | null;
  /** An entry's colour in the graph; null for the faint ink. */
  colourOf: (i: number) => string | null;
  hollowOf: (i: number) => boolean;
  onSelect: (i: number) => void;
  onOpen: (i: number) => void;
}) {
  if (selected === null) {
    return <p className="muted graph-selected-none">Select an entry on the graph.</p>;
  }
  const node = model.nodes[selected]!;
  const sorted = (list: number[]) =>
    [...new Set(list)]
      .filter((j) => shown.has[j] && j !== selected)
      .sort((a, b) => byName(model.nodes[a]!.title, model.nodes[b]!.title));
  const out = sorted(node.out);
  const into = sorted(node.in);
  const hidden = new Set([...node.out, ...node.in].filter((j) => j !== selected && !shown.has[j]));

  const list = (title: string, items: number[]): ReactNode => (
    <section className="graph-selected-group" aria-label={title}>
      <h3>
        {title} <span>{items.length}</span>
      </h3>
      {items.length === 0 ? (
        <p className="muted">None</p>
      ) : (
        <ul>
          {items.map((j) => (
            <li key={j}>
              <button type="button" className="graph-selected-row" onClick={() => onSelect(j)}>
                <Swatch colour={colourOf(j)} hollow={hollowOf(j)} />
                <span className="graph-selected-name">{model.nodes[j]!.title}</span>
                <span className="graph-selected-type">{model.nodes[j]!.type ?? ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <div className="graph-selected">
      <h2>{node.title}</h2>
      <p className="graph-selected-where muted">
        {node.type && `${node.type} · `}
        {node.folder || "Top level"}
        {node.unpublished && " · Unpublished"}
      </p>
      <button type="button" className="primary" onClick={() => onOpen(selected)}>
        Open
      </button>
      {list("Links out", out)}
      {list("Links in", into)}
      {hidden.size > 0 && (
        <p className="muted graph-selected-hidden">
          {hidden.size} linked {hidden.size === 1 ? "entry is" : "entries are"} hidden by the
          filters.
        </p>
      )}
    </div>
  );
}
