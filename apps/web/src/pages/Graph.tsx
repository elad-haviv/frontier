/**
 * The graph screen: every entry as a dot coloured by its folder, its type or a property's value
 * (stage 37), every link as a line. Hover shows an entry's opening, a click selects it, Enter or a
 * second tap opens it. The Entries tab and the find field are the keyboard's and screen reader's
 * way in; the Filters tab chooses the colouring and what is shown, remembered on the device.
 */
import { OfflineCopy } from "../components/OfflineCopy.tsx";
import { type FolderColor, TYPES, typeColours, withTypeColour } from "@frontier/schema";
import {
  ChevronDown,
  List,
  Maximize,
  MousePointer2,
  Shuffle,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useNavigate } from "../nav.tsx";
import { entryUrl } from "../api.ts";
import { useRole } from "../components/projectContext.ts";
import { usePageTitle, usePanel, useRightBar } from "../components/shell/panels.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { IconButton } from "../components/ui/IconButton.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { Progress } from "../components/ui/Progress.tsx";
import {
  colourChoices,
  colouring,
  colouringColours,
  folderColour,
  NO_VALUE,
  useTheme,
} from "../graph/colours.ts";
import { useGraphData } from "../graph/data.ts";
import { EntriesPanel } from "../graph/EntriesPanel.tsx";
import {
  applyFilters,
  type GraphFilters,
  hiddenItems,
  hiddenRows,
  readFilters,
  setRow,
  showAll,
  writeFilters,
} from "../graph/filters.ts";
import { FiltersPanel, Swatch } from "../graph/FiltersPanel.tsx";
import { FindField } from "../graph/FindField.tsx";
import { GraphCanvas, type GraphCanvasHandle } from "../graph/GraphCanvas.tsx";
import { GraphLegend } from "../graph/GraphLegend.tsx";
import { Layout } from "../graph/layout.ts";
import { describeNode, emptyReason, type GraphModel } from "../graph/model.ts";
import type { FlatView } from "../graph/pointer.ts";
import { readView, writeView } from "../graph/settings.ts";
import { SelectionCard } from "../graph/SelectionCard.tsx";
import { SelectedPanel } from "../graph/SelectedPanel.tsx";
import { searchSet } from "../graph/search.ts";
import { usePhone } from "../components/Shell.tsx";
import { useShortcut } from "../keys.ts";
import { libraryFileClient } from "../sync/libraryFile.ts";
import "./Graph.css";
import { Loading } from "../components/ui/Loading.tsx";

/** Kept for the visit: the laid-out picture. */
const layout = new Layout();

const ZOOM_STEP = 1.4;

/**
 * Whether the graph's Enter and Esc may act: not while a button, a link, a field or a side-bar
 * panel has the focus, which handle the key themselves.
 */
const graphHasKeys = () =>
  !document.activeElement?.closest(
    "button, a, input, textarea, select, [role=listbox], .right-bar, .bottom-sheet",
  );

/** The types with a colour just chosen here, before the server's graph has it. */
function recoloured(model: GraphModel, chosen: ReadonlyMap<string, FolderColor | undefined>) {
  if (chosen.size === 0) return model;
  const own = model.types.map((t) => ({
    name: t.name,
    color: chosen.has(t.name) ? chosen.get(t.name) : t.auto ? undefined : (t.color ?? undefined),
  }));
  return { ...model, types: typeColours(own) };
}

export function GraphPage() {
  const data = useGraphData();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const bar = useRightBar();
  const theme = useTheme();
  const { isOwner } = useRole();
  const [filters, setFilters] = useState(readFilters);
  const [lit, setLit] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [query, setQuery] = useState("");
  /** How many nodes were carried by hand and stay where they were put (stage 45). */
  const [held, setHeld] = useState(0);
  const phone = usePhone();
  const [chosen, setChosen] = useState<ReadonlyMap<string, FolderColor | undefined>>(new Map());
  const canvas = useRef<GraphCanvasHandle>(null);
  const find = useRef<HTMLInputElement>(null);
  const { model } = data;

  // A colour chosen here holds until the server's graph has it.
  useEffect(() => setChosen(new Map()), [model]);
  const seen = useMemo(() => (model ? recoloured(model, chosen) : null), [model, chosen]);
  const colour = useMemo(() => (seen ? colouring(seen, filters.by) : null), [seen, filters.by]);
  const colours = useMemo(
    () => (colour ? colouringColours(colour, theme) : undefined),
    [colour, theme],
  );
  const shown = useMemo(() => (model ? applyFilters(model, filters) : null), [model, filters]);
  // What is typed in the find field lights the entries that match; else a legend row's entries.
  const found = useMemo(
    () => (model && shown ? searchSet(model, shown, query) : null),
    [model, shown, query],
  );
  /** The entry pointed at in the Entries list. */
  const [pointed, setPointed] = useState<number | null>(null);
  const highlight = useMemo(() => {
    if (found) return found;
    if (!colour || lit === null) return null;
    return new Set(colour.rowOf.flatMap((k, i) => (k === lit ? [i] : [])));
  }, [colour, lit, found]);
  const focusPath = params.get("focus");
  const wanted = model && focusPath !== null ? (model.byPath.get(focusPath) ?? null) : null;
  const selected = wanted !== null && shown?.has[wanted] ? wanted : null;

  // Where the canvas opens: the entry in the address, else the view left in this session.
  const arrival = useRef<{ focus: number | null; view: FlatView | null } | null>(null);
  if (model && arrival.current === null) arrival.current = { focus: wanted, view: readView() };

  const select = (i: number | null) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (i === null || !model) next.delete("focus");
        else next.set("focus", model.nodes[i]!.path);
        return next;
      },
      { replace: true },
    );
  const selectAndCentre = (i: number) => {
    select(i);
    canvas.current?.centre(i);
  };
  const open = (i: number) => model && navigate(entryUrl(model.nodes[i]!.path));
  const change = (next: GraphFilters) => {
    writeFilters(next);
    setFilters(next);
  };
  /** Shows what the "Hidden:" line names, and every folder too if that still shows nothing. */
  const showEverything = () => {
    if (!model) return;
    const next = showAll(filters);
    if (applyFilters(model, next).nodes.length > 0) change(next);
    else change({ ...next, folders: Object.fromEntries(model.folders.map((f) => [f.path, true])) });
  };
  /** An owner's shortcut to the type's colour in the types file, as Settings changes it. */
  const setTypeColour = (name: string, color: FolderColor | undefined) => {
    setChosen((m) => new Map(m).set(name, color));
    const types = libraryFileClient(TYPES);
    void types
      .change((f) => ({
        ...f,
        types: f.types.map((t) => (t.name === name ? withTypeColour(t, color) : t)),
      }))
      .then(() => types.flush())
      .then(
        () => data.retry(),
        () => setSaid(`The colour of ${name} could not be kept.`),
      );
  };

  useShortcut("graph.find", () => find.current?.focus(), model !== null);
  useShortcut(
    "graph.open",
    () => {
      if (selected === null || !graphHasKeys()) return false;
      open(selected);
    },
    model !== null,
  );
  useShortcut(
    "graph.clear",
    () => {
      if (selected === null || !graphHasKeys()) return false;
      select(null);
    },
    model !== null,
  );
  const nudge = (dx: number, dy: number) => {
    if (selected === null || !graphHasKeys()) return false;
    canvas.current?.nudge(selected, dx, dy);
  };
  useShortcut("graph.nudgeLeft", () => nudge(-20, 0), model !== null);
  useShortcut("graph.nudgeRight", () => nudge(20, 0), model !== null);
  useShortcut("graph.nudgeUp", () => nudge(0, -20), model !== null);
  useShortcut("graph.nudgeDown", () => nudge(0, 20), model !== null);
  useShortcut("graph.fit", () => canvas.current?.fit(), model !== null);
  useShortcut("graph.zoomIn", () => canvas.current?.zoom(ZOOM_STEP), model !== null);
  useShortcut("graph.zoomOut", () => canvas.current?.zoom(1 / ZOOM_STEP), model !== null);
  useShortcut(
    "graph.colour",
    () => {
      if (!model || !colour) return false;
      const choices = colourChoices(model);
      const at = choices.findIndex((c) => c.by === colour.by);
      const next = choices[(at + 1) % choices.length]!;
      change({ ...filters, by: next.by });
      setSaid(
        `Coloured by ${next.by.startsWith("prop:") ? next.by.slice(5) : next.label.toLowerCase()}`,
      );
    },
    model !== null,
  );

  const hidden = model ? hiddenItems(model, filters) : [];
  usePanel(
    model && shown
      ? {
          id: "entries",
          title: "Entries",
          icon: List,
          render: () => (
            <EntriesPanel
              model={model}
              shown={shown}
              selected={selected}
              onSelect={selectAndCentre}
              onOpen={open}
              onPoint={setPointed}
            />
          ),
        }
      : null,
  );
  usePanel(
    model && shown && colour
      ? {
          id: "selected",
          title: "Selected",
          icon: MousePointer2,
          render: () => (
            <SelectedPanel
              model={model}
              shown={shown}
              selected={selected}
              colourOf={(i) => folderColour(colour.colourOf[i], theme)}
              hollowOf={(i) => colour.hollow[i] === true}
              onSelect={selectAndCentre}
              onOpen={open}
            />
          ),
        }
      : null,
  );
  usePanel(
    seen && colour
      ? {
          id: "filters",
          title: "Filters",
          icon: SlidersHorizontal,
          render: () => (
            <FiltersPanel
              model={seen}
              filters={filters}
              colour={colour}
              theme={theme}
              canColour={isOwner}
              onChange={change}
              onHighlight={setLit}
              onTypeColour={setTypeColour}
            />
          ),
        }
      : null,
  );
  const dot = hidden.length > 0 ? " has-dot" : "";
  const noteProp = hidden.length > 0 ? { note: "Some entries are hidden" } : {};
  usePageTitle(
    "Graph",
    model ? (
      <IconButton
        label="Filters"
        icon={SlidersHorizontal}
        size="sm"
        className={`graph-phone-filters${dot}`}
        {...noteProp}
        aria-pressed={bar.open === "filters"}
        onClick={() => bar.toggle("filters")}
      />
    ) : undefined,
  );

  if (!model || !shown || !colour || !seen) {
    return (
      <div className="graph-page">
        {data.loading && <Progress label="Loading the graph" />}
        {data.error ? (
          <div className="graph-message">
            <Problem reason={data.error} onRetry={data.retry} />
          </div>
        ) : (
          <Loading kind="screen" label="Loading the graph" caption="Loading the graph…" />
        )}
      </div>
    );
  }

  const empty = emptyReason(model, shown);
  const node = selected !== null ? model.nodes[selected]! : null;
  const legendHidden = hiddenRows(model, filters, colour.by);
  const colourName = (i: number) => folderColour(colour.colourOf[i], theme);
  const valueOf = (i: number) => {
    if (!colour.by.startsWith("prop:")) return undefined;
    const row = colour.rows.find((r) => r.key === colour.rowOf[i]);
    return `${colour.name}: ${row && row.key !== NO_VALUE ? row.label : "none"}`;
  };
  return (
    <div className="graph-page">
      {data.loading && <Progress label="Loading the graph again" />}
      <div className="graph-frame">
        <OfflineCopy at={data.at ?? null} className="graph-offline" />
        {empty ? (
          <Empty reason={empty} onShowAll={showEverything} />
        ) : (
          <GraphCanvas
            ref={canvas}
            model={model}
            shown={shown}
            layout={layout}
            selected={selected}
            onSelect={(i) => {
              select(i);
              // On a desktop the side bar's Selected tab follows a node picked on the graph.
              if (i !== null && !phone) bar.show("selected");
            }}
            onOpen={open}
            draggable
            onMoved={(i, n) => {
              setHeld(n);
              setSaid(
                i === null
                  ? "Nodes arranged again"
                  : `Moved ${model.nodes[i]!.title}. It stays where it is until Re-arrange.`,
              );
            }}
            arrival={arrival.current!}
            onViewSettled={writeView}
            label={describeGraph(shown.nodes.length, shown.edges.length)}
            colours={colours}
            hollow={colour.hollow}
            highlight={highlight}
            pointed={pointed}
          />
        )}
        <div className="graph-tools">
          <FindField
            model={model}
            shown={shown}
            inputRef={find}
            onChoose={(i) => {
              selectAndCentre(i);
              canvas.current?.focus();
            }}
            onLeave={() => canvas.current?.focus()}
            onQuery={setQuery}
            matches={found ? found.size : null}
          />
          <div className="graph-zoom" role="group" aria-label="Zoom">
            <IconButton
              label="Zoom in"
              icon={ZoomIn}
              shortcut="graph.zoomIn"
              onClick={() => canvas.current?.zoom(ZOOM_STEP)}
            />
            <IconButton
              label="Zoom out"
              icon={ZoomOut}
              shortcut="graph.zoomOut"
              onClick={() => canvas.current?.zoom(1 / ZOOM_STEP)}
            />
            <IconButton
              label="Fit the graph"
              icon={Maximize}
              shortcut="graph.fit"
              onClick={() => canvas.current?.fit()}
            />
            {held > 0 && (
              <IconButton
                label="Re-arrange"
                icon={Shuffle}
                showLabel
                onClick={() => canvas.current?.rearrange()}
              />
            )}
          </div>
        </div>
        <button
          type="button"
          className="graph-chip"
          aria-label={`Filters: by ${colour.name.toLowerCase()}${hidden.length > 0 ? `, ${hidden.length} hidden` : ""}`}
          onClick={() => bar.show("filters")}
        >
          <span className="graph-chip-dots" aria-hidden="true">
            {colour.rows
              .filter((r) => !legendHidden.has(r.key))
              .slice(0, 5)
              .map((r) => (
                <Swatch
                  key={r.key}
                  colour={folderColour(r.color, theme)}
                  hollow={r.hollow === true}
                />
              ))}
          </span>
          <span aria-hidden="true">
            By {colour.by === "folder" || colour.by === "type" ? colour.by : colour.name}
            {hidden.length > 0 && ` · ${hidden.length} hidden`}
          </span>
          <Icon icon={ChevronDown} size="sm" />
        </button>
        <div className="graph-panel-buttons">
          <IconButton
            label="Entries"
            icon={List}
            showLabel
            aria-pressed={bar.open === "entries"}
            onClick={() => bar.toggle("entries")}
          />
          <IconButton
            label="Filters"
            icon={SlidersHorizontal}
            showLabel
            className={dot.trim() || undefined}
            {...noteProp}
            aria-pressed={bar.open === "filters"}
            onClick={() => bar.toggle("filters")}
          />
        </div>
        {!empty && (
          <GraphLegend
            colour={colour}
            hidden={legendHidden}
            theme={theme}
            onToggle={(key, on) => change(setRow(filters, colour.by, key, on))}
            onHighlight={setLit}
          />
        )}
        {node && (
          <SelectionCard
            node={node}
            colour={colourName(selected!)}
            hollow={colour.hollow[selected!] === true}
            value={valueOf(selected!)}
            onOpen={() => open(selected!)}
            onClear={() => select(null)}
            {...(phone ? { onDetails: () => bar.show("selected") } : {})}
          />
        )}
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {selected !== null ? describeNode(model, shown, selected) : ""}
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {said}
      </p>
    </div>
  );
}

const describeGraph = (nodes: number, edges: number) =>
  `Graph of ${nodes.toLocaleString("en")} ${nodes === 1 ? "entry" : "entries"} and ` +
  `${edges.toLocaleString("en")} ${edges === 1 ? "link" : "links"}. The Entries tab lists them.`;

/** Nothing is shown: an empty library, or the filters hide every entry. */
function Empty({
  reason,
  onShowAll,
}: {
  reason: NonNullable<ReturnType<typeof emptyReason>>;
  onShowAll: () => void;
}) {
  return (
    <div className="graph-message graph-empty">
      <h2>Nothing to show</h2>
      {reason === "empty" ? (
        <p className="muted">The library has no entries yet.</p>
      ) : (
        <>
          <p className="muted">The filters hide every entry.</p>
          <button type="button" className="quiet" onClick={onShowAll}>
            Show all
          </button>
        </>
      )}
    </div>
  );
}
