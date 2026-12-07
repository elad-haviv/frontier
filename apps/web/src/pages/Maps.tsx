import {
  Copy,
  Grid2x2,
  List,
  ListChecks,
  Pin,
  PinOff,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useNavigate } from "../nav.tsx";
import { api, ApiFailure, mapUrl } from "../api.ts";
import { useDialogs } from "../components/Dialogs.tsx";
import { DuplicateMapDialog } from "../components/maps/DuplicateMapDialog.tsx";
import { MapArt } from "../components/maps/MapArt.tsx";
import { isDark, KIND_PICTURES } from "../components/maps/KindPictures.tsx";
import {
  type MapActions,
  MapCard,
  type MapMarks,
  MapRowItem,
} from "../components/maps/MapItems.tsx";
import { MapTags } from "../components/maps/MapTags.tsx";
import { NewMapDialog } from "../components/maps/NewMapDialog.tsx";
import { useCanWrite } from "../components/projectContext.ts";
import { usePhone, useRefresh } from "../components/Shell.tsx";
import { Combobox } from "../components/ui/Combobox.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { Progress } from "../components/ui/Progress.tsx";
import { useToast } from "../components/ui/Toast.tsx";
import { pinMaps, pinnedMaps, usePins } from "../keepGoing/pins.ts";
import { useScope, useShortcut } from "../keys.ts";
import {
  byKind,
  clickSelect,
  counts,
  defaultView,
  filterAndSort,
  isFiltered,
  type Kind,
  KIND_CHIP,
  KIND_PLURAL,
  KIND_WORD,
  KINDS,
  type MapRow,
  metaText,
  NO_FILTERS,
  NO_TAG,
  pinnedFirst,
  recentMaps,
  rowOf,
  savedView,
  saveView,
  type Sort,
  someTitles,
  tagCounts,
  tagRow,
  tagStillUsed,
  toggledTags,
  toolsFor,
} from "../map/mapsList.ts";
import { useNeedsConnection } from "../sync/connection.ts";
import { failureOf, useAsync } from "../useAsync.ts";
import "./Maps.css";
import { projectWork } from "../projectWork.ts";

/** Kept on the device once a map has been pinned: the hint beside Pin is not needed again. */
const PIN_HINT_KEY = "frontier.maps.pinHintSeen";
function pinHintSeen(): boolean {
  try {
    return localStorage.getItem(PIN_HINT_KEY) === "1";
  } catch {
    return true;
  }
}
function notePinHintSeen(): void {
  try {
    localStorage.setItem(PIN_HINT_KEY, "1");
  } catch {
    // Shown again next time.
  }
}

/** How long a copy just made stays highlighted. */
const FLASH_MS = 1700;

/**
 * The library of maps (stage 23). Each map is one card with a picture; a map that has maps lying
 * under it is drawn as a deck, which is only how it looks. The page grows into its tools: nothing
 * but cards for a few maps, then search and sort, then filters and the maps opened last. New map
 * is a dialog, so the page is always the library and never a form.
 *
 * Stage 39 organises it: the person's pinned maps lead, under their own heading; tags in the map's
 * file group maps, with a row of chips to filter by one; Duplicate… copies a map; and maps can be
 * selected (a tick on hover, Select, a long press on a phone) to pin, tag, copy or delete together.
 */
export function MapsPage() {
  const maps = useAsync(() => api.maps(), "maps");
  const navigate = useNavigate();
  const refresh = useRefresh();
  const dialogs = useDialogs();
  const toast = useToast();
  const offline = useNeedsConnection();
  const phone = usePhone();
  const pins = usePins();
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState<Sort | null>(null);
  const [view, setView] = useState<"grid" | "list" | null>(() => savedView());
  const [making, setMaking] = useState<Kind | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [selecting, setSelecting] = useState(false);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [tagsFor, setTagsFor] = useState<{ ids: string[]; near: HTMLElement | null } | null>(null);
  const [duplicating, setDuplicating] = useState<MapRow | null>(null);
  /** Tags changed here and not yet in the list from the server, by map. */
  const [tagEdits, setTagEdits] = useState<Record<string, string[]>>({});
  /** A copy just made, shown right after its original until the page is left. */
  const [justMade, setJustMade] = useState<{ id: string; after: string } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [hintSeen, setHintSeen] = useState(pinHintSeen);
  const search = useRef<HTMLInputElement>(null);
  const cards = useRef<HTMLDivElement>(null);
  /** Tag saves run one after another, so each starts from what the one before saved. */
  const tagChain = useRef<Promise<void>>(Promise.resolve());
  const moreTagsLabel = useId();

  const server = useMemo(() => (maps.state === "ready" ? maps.value.maps.map(rowOf) : []), [maps]);
  const rows = useMemo(
    () => server.map((r) => (tagEdits[r.id] ? { ...r, tags: tagEdits[r.id]! } : r)),
    [server, tagEdits],
  );
  // A change of tags the server's list now has is no longer kept here.
  useEffect(() => {
    setTagEdits((now) => {
      const left = Object.entries(now).filter(([id, tags]) => {
        const r = server.find((x) => x.id === id);
        return r !== undefined && r.tags.join("\n") !== tags.join("\n");
      });
      return left.length === Object.keys(now).length ? now : Object.fromEntries(left);
    });
  }, [server]);
  // Maps gone from the list are no longer selected.
  useEffect(() => {
    setSelected((now) => {
      const kept = [...now].filter((id) => rows.some((r) => r.id === id));
      return kept.length === now.size ? now : new Set(kept);
    });
  }, [rows]);

  const pinIds = useMemo(() => pinnedMaps(pins), [pins]);
  const isPinned = (id: string) => pinIds.includes(id);
  const hasEdits = rows.some((r) => r.edited !== null);
  const sortNow: Sort = sort ?? (hasEdits ? "recent" : "name");
  const viewNow = view ?? defaultView(rows.length);
  // A tag whose last map lost it goes from the row, and the row goes back to All.
  const filtersNow = { ...filters, tag: tagStillUsed(rows, filters.tag) };
  const filtering = isFiltered(filtersNow);
  const tools = toolsFor(rows.length, filtering);
  const tags = useMemo(() => tagCounts(rows), [rows]);
  const untagged = rows.filter((r) => r.tags.length === 0).length;
  const sorted = useMemo(() => {
    const list = filterAndSort(rows, filtersNow, sortNow);
    // A copy just made comes right after its original.
    if (justMade) {
      const copy = list.findIndex((r) => r.id === justMade.id);
      if (copy >= 0 && list.some((r) => r.id === justMade.after)) {
        const [made] = list.splice(copy, 1);
        list.splice(list.findIndex((r) => r.id === justMade.after) + 1, 0, made!);
      }
    }
    return list;
    // filtersNow is made each render from these.
  }, [rows, filters, sortNow, justMade]);
  const { pinned, rest } = useMemo(() => pinnedFirst(sorted, pinIds), [sorted, pinIds]);
  const shown = useMemo(() => [...pinned, ...rest], [pinned, rest]);
  const order = shown.map((r) => r.id);
  const count = counts(rows);
  const recent = useMemo(
    () => (tools.recent && !filtering ? recentMaps(rows) : []),
    [rows, tools.recent, filtering],
  );
  const selectingNow = selecting || selected.size > 0;
  const chosen = rows.filter((r) => selected.has(r.id));

  // Making, editing, renaming, tagging, copying and deleting maps are writers' (stage 31c); a
  // reader pins and selects.
  const canWrite = useCanWrite();

  // ---- Selecting -------------------------------------------------------------------------------

  function endSelect() {
    setSelected(new Set());
    setSelecting(false);
    setAnchor(null);
  }
  function select(row: MapRow, shift: boolean) {
    const next = clickSelect(selected, order, anchor, row.id, shift);
    setSelected(next.selected);
    setAnchor(next.anchor);
    // Unticking the last ends the selection.
    setSelecting(next.selected.size > 0);
  }
  function startSelect(row: MapRow) {
    setSelecting(true);
    setSelected(new Set([...selected, row.id]));
    setAnchor(row.id);
  }
  function selectAll() {
    setSelected(new Set(order));
    setSelecting(true);
  }

  // ---- Pins, tags, copies and deletions ---------------------------------------------------------

  async function pin(ids: string[]) {
    if (ids.length === 0) return;
    if (offline) {
      toast({ message: offline });
      return;
    }
    const on = !ids.every(isPinned);
    const what =
      ids.length === 1
        ? `“${rows.find((r) => r.id === ids[0])?.title ?? ""}”`
        : `${ids.length} maps`;
    try {
      await pinMaps(ids, on);
      if (on) {
        notePinHintSeen();
        setHintSeen(true);
      }
      toast({
        message: on
          ? `Pinned ${what}. ${ids.length === 1 ? "It is" : "They are"} in Working on too.`
          : `Unpinned ${what}.`,
      });
    } catch (err) {
      toast({ message: err instanceof ApiFailure ? err.message : "The pin could not be changed." });
    }
  }

  function openTags(ids: string[], near: HTMLElement | null) {
    if (!canWrite || ids.length === 0) return;
    setTagsFor({ ids, near });
  }

  /** Ticks or unticks a tag on maps: shown at once, and saved like a rename, map by map. */
  function setTag(ids: string[], tag: string, on: boolean) {
    const now = Object.fromEntries(
      ids.map((id) => [id, toggledTags(rows.find((r) => r.id === id)?.tags ?? [], tag, on)]),
    );
    setTagEdits((edits) => ({ ...edits, ...now }));
    const work = projectWork();
    tagChain.current = tagChain.current.then(async () => {
      try {
        for (const id of ids) {
          const made = await work.api.map(id);
          const before = made.map.tags ?? [];
          const tags = toggledTags(before, tag, on);
          if (tags.join("\n") === before.join("\n")) continue;
          await work.queue.put(
            `map:${id}`,
            { ...made.map, tags },
            { draftId: "", revision: made.revision, baseBlob: made.blob, base: made.map, delay: 0 },
          );
          await work.queue.sendNow(`map:${id}`);
        }
        if (!work.open()) return;
        refresh();
        maps.retry();
      } catch (err) {
        toast({
          message: err instanceof ApiFailure ? err.message : "The tags could not be saved.",
        });
      }
    });
  }

  async function duplicate(row: MapRow, title: string, withUnder: boolean) {
    const work = projectWork();
    const made = await work.api.duplicateMap(row.id, title, withUnder);
    if (!work.open()) return;
    setDuplicating(null);
    endSelect();
    setJustMade({ id: made.id, after: row.id });
    setFlash(made.id);
    window.setTimeout(() => setFlash((f) => (f === made.id ? null : f)), FLASH_MS);
    refresh();
    maps.retry();
    const layers = made.under.length;
    toast({
      message: `Made “${title}”${layers ? ` and ${layers} ${layers === 1 ? "layer" : "layers"}` : ""}.`,
      action: { label: "Open it", run: () => navigate(mapUrl(made.id)) },
    });
  }

  async function remove(list: MapRow[]) {
    if (list.length === 0) return;
    const work = projectWork();
    const ids = list.map((r) => r.id);
    const one = list.length === 1;
    const features = list.reduce((n, r) => n + r.features, 0);
    const lying = rows.filter(
      (x) => x.under && ids.includes(x.under) && !ids.includes(x.id),
    ).length;
    const featureWords = `${features} ${features === 1 ? "feature" : "features"}`;
    const ok = await dialogs.confirm({
      title: one ? `Delete the map "${list[0]!.title}"?` : `Delete ${list.length} maps?`,
      body: `${one ? `It holds ${featureWords}.` : `${someTitles(list)}. Together they hold ${featureWords}.`}${
        lying
          ? ` The ${lying === 1 ? "map" : `${lying} maps`} lying under ${one ? "it" : "them"} stay.`
          : ""
      } ${one ? "It is" : "They are"} removed from the library when you save a version.`,
      action: one ? "Delete the map" : `Delete ${list.length} maps`,
      danger: true,
    });
    if (!ok) return;
    for (const id of ids) await work.queue.drop(`map:${id}`);
    try {
      if (one) await work.api.deleteMap(ids[0]!);
      else await work.api.deleteMaps(ids);
    } catch (err) {
      toast({
        message: err instanceof ApiFailure ? err.message : "The maps could not be deleted.",
      });
    }
    if (!work.open()) return;
    endSelect();
    if (!one) {
      toast({
        message: `Deleted ${list.length} maps. They leave the library when you save a version.`,
      });
    }
    refresh();
    maps.retry();
  }

  const actions: MapActions = {
    offline,
    pinHint: !hintSeen && pinIds.length === 0,
    onEdit: (r) => navigate(`${mapUrl(r.id)}?edit=1`),
    onStack: (r) => navigate(`/stack/${r.id}`),
    onRename: async (r) => {
      // The project the map is in, taken before the dialog: the person may switch while it is open.
      const work = projectWork();
      const title = await dialogs.prompt({
        title: `Rename the map "${r.title}"`,
        label: "Title",
        initial: r.title,
        action: "Rename",
      });
      if (!title?.trim() || title.trim() === r.title) return;
      // Saved like any change to a map: kept on this device until the server has it.
      const made = await work.api.map(r.id);
      await work.queue.put(
        `map:${r.id}`,
        { ...made.map, title: title.trim() },
        { draftId: "", revision: made.revision, baseBlob: made.blob, base: made.map, delay: 0 },
      );
      await work.queue.sendNow(`map:${r.id}`);
      if (!work.open()) return;
      refresh();
      maps.retry();
    },
    onDelete: (r) => void remove([r]),
    onPin: (r) => void pin([r.id]),
    onDuplicate: (r) => setDuplicating(r),
    onTags: (r, near) => openTags([r.id], near),
    onStartSelect: startSelect,
  };

  const marksOf = (r: MapRow): MapMarks => ({
    pinned: isPinned(r.id),
    selected: selected.has(r.id),
    selecting: selectingNow,
    flash: flash === r.id,
    onSelect: select,
    onLongPress: startSelect,
  });

  // ---- Keys --------------------------------------------------------------------------------------

  /** The map whose card or row has the focus, if any. */
  function focused(): MapRow | null {
    const at = document.activeElement?.closest<HTMLElement>("[data-id]");
    if (!at || !cards.current?.contains(at)) return null;
    return rows.find((r) => r.id === at.dataset.id) ?? null;
  }
  /** What a key acts on: the selection, or else the map with the focus. */
  const targets = (): string[] => {
    if (selected.size > 0) return [...selected];
    const f = focused();
    return f ? [f.id] : [];
  };

  useScope("maps");
  useShortcut("maps.find", () => {
    if (!search.current) return false;
    search.current.focus();
  });
  useShortcut("maps.new", () => (canWrite ? setMaking("flat") : false));
  useShortcut("maps.select", () => {
    const f = focused();
    if (!f) return false;
    select(f, false);
  });
  useShortcut("maps.selectAll", () => {
    if (!focused()) return false;
    selectAll();
  });
  useShortcut("maps.pin", () => {
    const ids = targets();
    if (ids.length === 0) return false;
    void pin(ids);
  });
  useShortcut("maps.tags", () => {
    const ids = targets();
    if (!canWrite || ids.length === 0) return false;
    const f = focused();
    openTags(
      ids,
      selected.size > 0
        ? document.querySelector(".maps-selbar")
        : (document.querySelector(`[data-id="${f?.id}"] .maps-card-menu`) as HTMLElement | null),
    );
  });
  useShortcut("maps.endSelect", () => {
    if (tagsFor) {
      setTagsFor(null);
      return;
    }
    if (!selectingNow) return false;
    endSelect();
  });

  // The arrows move between cards and rows; Enter opens the one with the focus. With Shift, the
  // map left and the one reached are both selected.
  function arrows(e: KeyboardEvent<HTMLElement>) {
    const keys = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"];
    if (!keys.includes(e.key) || !(e.target instanceof HTMLAnchorElement)) return;
    const links = [...(cards.current?.querySelectorAll<HTMLAnchorElement>("a.map-link") ?? [])];
    const at = links.indexOf(e.target);
    if (at < 0) return;
    // In a grid a row is as many cards as lie on one line of the same grid.
    const list = e.target.closest("ul");
    const inList = links.filter((l) => l.closest("ul") === list);
    const top = inList[0]?.closest("li")?.getBoundingClientRect().top;
    const perRow =
      viewNow === "grid"
        ? Math.max(
            1,
            inList.filter((l) => l.closest("li")?.getBoundingClientRect().top === top).length,
          )
        : 1;
    if (viewNow === "list" && (e.key === "ArrowRight" || e.key === "ArrowLeft")) return;
    const step =
      e.key === "ArrowRight"
        ? 1
        : e.key === "ArrowLeft"
          ? -1
          : e.key === "ArrowDown"
            ? perRow
            : -perRow;
    const next = links[at + step];
    if (!next) return;
    e.preventDefault();
    if (e.shiftKey) {
      const from = e.target.dataset.map;
      const to = next.dataset.map;
      if (from && to) {
        setSelected(new Set([...selected, from, to]));
        setSelecting(true);
        setAnchor((a) => a ?? from);
      }
    }
    next.focus();
  }

  function clearSearch() {
    setFilters({ ...filters, query: "" });
    search.current?.focus();
  }

  const unreadable = maps.state === "ready" ? maps.value.problems : [];
  const loading = maps.state === "loading";
  const groups = sortNow === "kind" && tools.groups && !filtering && viewNow === "grid";
  const headings = !filtering && pinned.length > 0;
  const showTools = tools.search || tools.chips || tags.length > 0;
  const tagName = (t: string) => (t === NO_TAG ? "without a tag" : `tagged ${t}`);
  const allSelectedPinned = chosen.length > 0 && chosen.every((r) => isPinned(r.id));
  const one = chosen.length === 1 ? chosen[0]! : null;

  const card = (r: MapRow) => (
    <MapCard
      key={r.id}
      row={r}
      rows={rows}
      query={filters.query}
      actions={actions}
      marks={marksOf(r)}
    />
  );
  const grid = (list: MapRow[], label: string, extra?: ReactNode) => (
    <ul className="maps-grid" aria-label={label}>
      {list.map(card)}
      {extra}
    </ul>
  );
  const newTile = canWrite && !filtering && tools.newTile && (
    <li className="map-newtile">
      <button type="button" onClick={() => setMaking("flat")}>
        <Plus size={20} aria-hidden="true" />
        <span>New map</span>
      </button>
    </li>
  );
  const rest_ = groups ? (
    byKind(rest).map((g) => (
      <section key={g.kind} aria-label={KIND_PLURAL[g.kind]}>
        <h2 className="maps-group">
          {KIND_PLURAL[g.kind]} <small>{g.rows.length}</small>
        </h2>
        {grid(g.rows, KIND_PLURAL[g.kind])}
      </section>
    ))
  ) : headings && (rest.length > 0 || newTile) ? (
    <section aria-label="All maps">
      <h2 className="maps-group">
        All maps <small>{rest.length}</small>
      </h2>
      {grid(rest, "All maps", newTile)}
    </section>
  ) : null;

  return (
    <article
      className={`entry wide maps maps-page${selectingNow ? " selecting" : ""}`}
      data-selecting={selectingNow || undefined}
    >
      <header className="maps-head">
        <h1>Maps</h1>
        {rows.length > 0 && (
          <span className="maps-count" aria-live="polite">
            {filtering
              ? `${shown.length} of ${rows.length} maps`
              : `${rows.length} ${rows.length === 1 ? "map" : "maps"}`}
          </span>
        )}
        <span className="maps-grow" />
        {!phone && rows.length > 0 && (
          <button
            type="button"
            className="maps-select-btn"
            aria-pressed={selectingNow}
            onClick={() => (selectingNow ? endSelect() : setSelecting(true))}
          >
            <Icon icon={ListChecks} size="sm" />
            Select
          </button>
        )}
        {tools.view && (
          <div className="maps-toggle" role="group" aria-label="View">
            {(
              [
                ["grid", "Grid of cards", Grid2x2],
                ["list", "List", List],
              ] as const
            ).map(([v, label, ViewIcon]) => (
              <button
                key={v}
                type="button"
                aria-pressed={viewNow === v}
                aria-label={label}
                title={label}
                onClick={() => {
                  setView(v);
                  saveView(v);
                }}
              >
                <ViewIcon size={18} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
        {canWrite && (
          <button type="button" className="primary maps-new" onClick={() => setMaking("flat")}>
            <Plus size={18} aria-hidden="true" />
            <span className="maps-new-label">New map</span>
          </button>
        )}
      </header>
      <p className="muted lede">
        A map is drawn over an image of yours, or, for a star map or a system model, in open space.
        Its markers, paths and zones point at entries.
      </p>

      {failureOf(maps) && <Problem reason={failureOf(maps)!.message} onRetry={maps.retry} />}
      {maps.reloading && <Progress />}
      {unreadable.length > 0 && (
        <div className="maps-banner" role="alert">
          <details open>
            <summary>
              {unreadable.length} {unreadable.length === 1 ? "map" : "maps"} could not be read
            </summary>
            {unreadable.map((p) => (
              <p key={p.path}>
                {p.path} is not shown as a map. {p.message}
              </p>
            ))}
          </details>
        </div>
      )}

      {showTools && (
        <div className="maps-tools">
          {tools.search && (
            <div className="maps-search">
              <Search size={16} aria-hidden="true" />
              <input
                ref={search}
                type="search"
                placeholder="Find a map"
                aria-label="Find a map"
                value={filters.query}
                autoComplete="off"
                onChange={(e) => setFilters({ ...filters, query: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && filters.query) {
                    e.preventDefault();
                    e.stopPropagation();
                    setFilters({ ...filters, query: "" });
                  } else if (e.key === "ArrowDown") {
                    const first = cards.current?.querySelector<HTMLAnchorElement>("a.map-link");
                    if (first) {
                      e.preventDefault();
                      first.focus();
                    }
                  }
                }}
              />
              {filters.query ? (
                <button type="button" aria-label="Clear search" onClick={clearSearch}>
                  <X size={16} aria-hidden="true" />
                </button>
              ) : (
                <kbd aria-hidden="true">/</kbd>
              )}
            </div>
          )}
          {tools.chips && (
            <div className="maps-chips" role="group" aria-label="Show">
              {(["all", ...KINDS] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  className="chip"
                  aria-pressed={filters.kind === k}
                  onClick={() => setFilters({ ...filters, kind: k })}
                >
                  {k === "all" ? "All" : KIND_CHIP[k]} <small>{count[k]}</small>
                </button>
              ))}
              <span className="maps-sep" aria-hidden="true" />
              <button
                type="button"
                className="chip"
                aria-pressed={filters.needsPublishing}
                onClick={() =>
                  setFilters({ ...filters, needsPublishing: !filters.needsPublishing })
                }
              >
                Needs publishing <small>{count.needsPublishing}</small>
              </button>
            </div>
          )}
          {rows.length >= 12 && (
            <label className="maps-sort">
              Sort
              <select
                value={sortNow}
                aria-label="Sort maps"
                onChange={(e) => setSort(e.target.value as Sort)}
              >
                <option value="recent" disabled={!hasEdits}>
                  Recently edited
                </option>
                <option value="name">Name</option>
                <option value="kind">Kind</option>
              </select>
            </label>
          )}
          {tags.length > 0 && (
            <TagChips
              tags={tags}
              chosen={filtersNow.tag}
              all={rows.length}
              untagged={untagged}
              labelId={moreTagsLabel}
              onChoose={(tag) => setFilters({ ...filters, tag })}
            />
          )}
        </div>
      )}

      {loading && (
        <ul className="maps-grid" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i} className="map-card skeleton">
              <div className="map-face">
                <span className="map-thumb" />
                <div className="map-body">
                  <h3>&nbsp;</h3>
                  <span className="map-meta">&nbsp;</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {maps.state === "ready" && rows.length === 0 && (
        <div className="maps-empty">
          <div className="maps-four" aria-hidden="true">
            {KINDS.map((k) => (
              <span key={k} className={`map-thumb${isDark(k) ? " dark" : ""}`}>
                <span className={`map-art drawing${isDark(k) ? " dark" : ""}`}>
                  {KIND_PICTURES[k]}
                </span>
              </span>
            ))}
          </div>
          <h2>No maps yet</h2>
          <p>
            Draw a world over an image of yours, or place stars and planets in open space. Each
            map's markers point at entries.
          </p>
          {canWrite && (
            <button type="button" className="primary" onClick={() => setMaking("flat")}>
              <Plus size={18} aria-hidden="true" /> Make the first map
            </button>
          )}
        </div>
      )}

      {recent.length > 0 && (
        <section className="maps-recent" aria-label="Recently opened">
          <h2>Recently opened</h2>
          <ul>
            {recent.map((r) => (
              <li key={r.id}>
                <Link to={mapUrl(r.id)} className={`recent-card`}>
                  <span className={`map-thumb${isDark(r.kind) ? " dark" : ""}`}>
                    <MapArt row={r} />
                  </span>
                  <span>
                    <b>{r.title}</b>
                    <small>
                      {KIND_WORD[r.kind]} · {metaText(r).split(" · ")[1] ?? ""}
                    </small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {maps.state === "ready" && rows.length > 0 && shown.length === 0 && (
        <div className="maps-none">
          <b>
            {filters.query.trim()
              ? `No map ${filtersNow.tag !== "all" ? `${tagName(filtersNow.tag)} ` : ""}is called “${filters.query.trim()}”.`
              : "No map matches these filters."}
          </b>
          {filters.query.trim() && (filters.kind !== "all" || filters.needsPublishing) && (
            <span>A filter is on as well.</span>
          )}
          <span>
            {filters.query.trim() && (
              <button type="button" onClick={clearSearch}>
                Clear search
              </button>
            )}
            {(filters.kind !== "all" || filters.needsPublishing) && (
              <button
                type="button"
                onClick={() => setFilters({ ...filters, kind: "all", needsPublishing: false })}
              >
                Show all kinds
              </button>
            )}
            {filtersNow.tag !== "all" && (
              <button type="button" onClick={() => setFilters({ ...filters, tag: "all" })}>
                Show all tags
              </button>
            )}
          </span>
        </div>
      )}

      <div ref={cards} className="maps-cards" onKeyDown={arrows}>
        {shown.length > 0 && viewNow === "grid" && (
          <>
            {headings && (
              <section aria-label="Pinned">
                <h2 className="maps-group is-pinned">
                  <Icon icon={Pin} size="sm" /> Pinned <small>{pinned.length}</small>
                </h2>
                {grid(pinned, "Pinned maps")}
              </section>
            )}
            {headings || groups ? rest_ : grid(shown, "Maps", newTile)}
          </>
        )}
        {shown.length > 0 && viewNow === "list" && (
          <div className="maps-list">
            <div className="maps-list-head" aria-hidden="true">
              <span />
              <span />
              <span>Name</span>
              <span>Tags</span>
              <span>Features</span>
              <span>State</span>
              <span />
            </div>
            <ul aria-label="Maps">
              {shown.map((r, i) => (
                <MapRowItem
                  key={r.id}
                  row={r}
                  rows={rows}
                  query={filters.query}
                  actions={actions}
                  marks={marksOf(r)}
                  lastPinned={headings && i === pinned.length - 1}
                />
              ))}
            </ul>
          </div>
        )}
      </div>

      {selectingNow && !phone && (
        <div className="maps-selbar-wrap">
          <div
            className="maps-selbar"
            role="toolbar"
            aria-label="Selected maps"
            onKeyDown={toolbarArrows}
          >
            <span className="count" aria-live="polite">
              {chosen.length} {chosen.length === 1 ? "map" : "maps"} selected
            </span>
            {chosen.length < shown.length && (
              <button type="button" className="all" onClick={selectAll}>
                Select all {shown.length}
              </button>
            )}
            <span className="vr" aria-hidden="true" />
            <button
              type="button"
              className="act"
              disabled={chosen.length === 0 || offline !== undefined}
              title={offline}
              onClick={() => void pin([...selected])}
            >
              <Icon icon={allSelectedPinned ? PinOff : Pin} size="sm" />
              {allSelectedPinned ? "Unpin" : "Pin"}
            </button>
            {canWrite && (
              <button
                type="button"
                className="act"
                disabled={chosen.length === 0}
                onClick={(e) => openTags([...selected], e.currentTarget)}
              >
                <Icon icon={Tag} size="sm" />
                Tags…
              </button>
            )}
            {canWrite && one && (
              <button
                type="button"
                className="act"
                disabled={offline !== undefined}
                title={offline}
                onClick={() => setDuplicating(one)}
              >
                <Icon icon={Copy} size="sm" />
                Duplicate…
              </button>
            )}
            {canWrite && (
              <button
                type="button"
                className="act danger"
                disabled={chosen.length === 0 || offline !== undefined}
                title={offline}
                onClick={() => void remove(chosen)}
              >
                <Icon icon={Trash2} size="sm" />
                Delete…
              </button>
            )}
            <span className="vr" aria-hidden="true" />
            <button
              type="button"
              className="x"
              aria-label="End selection (Esc)"
              title="End selection (Esc)"
              onClick={endSelect}
            >
              <Icon icon={X} />
            </button>
          </div>
        </div>
      )}

      {selectingNow && phone && (
        <>
          <div className="maps-phone-selhead">
            <button type="button" className="x" aria-label="End selection" onClick={endSelect}>
              <Icon icon={X} />
            </button>
            <b aria-live="polite">{chosen.length} selected</b>
            <button
              type="button"
              className="txt"
              onClick={() => (chosen.length === shown.length ? endSelect() : selectAll())}
            >
              {chosen.length === shown.length ? "None" : "All"}
            </button>
          </div>
          <div
            className={`maps-phone-actbar${canWrite ? "" : " is-reader"}`}
            role="toolbar"
            aria-label="Selected maps"
          >
            <button
              type="button"
              disabled={chosen.length === 0 || offline !== undefined}
              onClick={() => void pin([...selected])}
            >
              <Icon icon={allSelectedPinned ? PinOff : Pin} />
              {allSelectedPinned ? "Unpin" : "Pin"}
            </button>
            {canWrite && (
              <>
                <button
                  type="button"
                  disabled={chosen.length === 0}
                  onClick={() => openTags([...selected], null)}
                >
                  <Icon icon={Tag} />
                  Tags
                </button>
                <button
                  type="button"
                  disabled={!one || offline !== undefined}
                  onClick={() => one && setDuplicating(one)}
                >
                  <Icon icon={Copy} />
                  Duplicate
                </button>
                <button
                  type="button"
                  className="danger"
                  disabled={chosen.length === 0 || offline !== undefined}
                  onClick={() => void remove(chosen)}
                >
                  <Icon icon={Trash2} />
                  Delete
                </button>
              </>
            )}
          </div>
        </>
      )}

      {tagsFor && (
        <MapTags
          maps={rows.filter((r) => tagsFor.ids.includes(r.id))}
          rows={rows}
          near={tagsFor.near}
          sheet={phone}
          onToggle={(tag, on) => setTag(tagsFor.ids, tag, on)}
          onClose={() => setTagsFor(null)}
        />
      )}
      {duplicating && canWrite && (
        <DuplicateMapDialog
          row={duplicating}
          rows={rows}
          onDuplicate={(title, withUnder) => duplicate(duplicating, title, withUnder)}
          onClose={() => setDuplicating(null)}
        />
      )}
      {making && canWrite && <NewMapDialog initialKind={making} onClose={() => setMaking(null)} />}
    </article>
  );
}

/** The selection bar is a toolbar: the arrows move between its buttons. */
function toolbarArrows(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
  const at = items.indexOf(e.target as HTMLButtonElement);
  if (at < 0) return;
  e.preventDefault();
  items[(at + (e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length]?.focus();
}

/**
 * The tag chips (stage 39), shown once one map has a tag: All, each tag with how many maps have
 * it, and No tag. One tag at a time. Past eight tags the rest are in a "More tags" list.
 */
function TagChips({
  tags,
  chosen,
  all,
  untagged,
  labelId,
  onChoose,
}: {
  tags: { tag: string; count: number }[];
  chosen: string;
  all: number;
  untagged: number;
  labelId: string;
  onChoose: (tag: string) => void;
}) {
  const { chips, more } = tagRow(tags, chosen);
  return (
    <div className="maps-chips maps-tag-chips" role="group" aria-label="Tags">
      <span className="lbl" aria-hidden="true">
        <Icon icon={Tag} size="sm" />
        Tags
      </span>
      <button
        type="button"
        className="chip"
        aria-pressed={chosen === "all"}
        onClick={() => onChoose("all")}
      >
        All <small>{all}</small>
      </button>
      {chips.map((c) => (
        <button
          key={c.tag}
          type="button"
          className="chip"
          aria-pressed={chosen.toLowerCase() === c.tag.toLowerCase()}
          onClick={() => onChoose(c.tag)}
        >
          {c.tag} <small>{c.count}</small>
        </button>
      ))}
      {more.length > 0 && (
        <span className="maps-more-tags">
          <span id={labelId} hidden>
            More tags
          </span>
          <Combobox
            labelledBy={labelId}
            options={more.map((c) => ({ value: c.tag, label: `${c.tag} (${c.count})` }))}
            value=""
            placeholder="More tags"
            findLabel="Find a tag"
            onChange={onChoose}
          />
        </span>
      )}
      {untagged > 0 && (
        <>
          <span className="maps-sep" aria-hidden="true" />
          <button
            type="button"
            className="chip"
            aria-pressed={chosen === NO_TAG}
            onClick={() => onChoose(NO_TAG)}
          >
            No tag <small>{untagged}</small>
          </button>
        </>
      )}
    </div>
  );
}
