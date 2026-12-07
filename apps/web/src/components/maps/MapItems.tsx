import {
  Check,
  Copy,
  ExternalLink,
  Layers3,
  Pencil,
  Pin,
  PinOff,
  SquareCheck,
  SquarePen,
  Tag,
  Trash2,
} from "lucide-react";
import { type MouseEvent, type PointerEvent, type ReactNode, useEffect, useRef } from "react";
import { Link, useNavigate } from "../../nav.tsx";
import { mapUrl } from "../../api.ts";
import {
  deckDepth,
  inStack,
  KIND_WORD,
  type MapRow,
  metaText,
  stackText,
  stateText,
} from "../../map/mapsList.ts";
import { useCanWrite } from "../projectContext.ts";
import { usePhone } from "../Shell.tsx";
import { Menu, MenuItem, MenuSeparator } from "../ui/Menu.tsx";
import { Icon } from "../ui/Icon.tsx";
import { MapArt } from "./MapArt.tsx";
import { isDark } from "./KindPictures.tsx";

export interface MapActions {
  onEdit: (row: MapRow) => void;
  onStack: (row: MapRow) => void;
  onRename: (row: MapRow) => void;
  onDelete: (row: MapRow) => void;
  /** Pins or unpins the map: first on the Maps page and in Working on (stage 39). */
  onPin: (row: MapRow) => void;
  /** Opens the Duplicate dialog for the map. */
  onDuplicate: (row: MapRow) => void;
  /** Opens the Tags panel for the map, beside the element given. */
  onTags: (row: MapRow, near: HTMLElement | null) => void;
  /** Starts selecting, with this map selected. */
  onStartSelect: (row: MapRow) => void;
  /** Why renaming and deleting are not possible now, such as no connection; undefined when they are. */
  offline: string | undefined;
  /** Shown beside Pin while nothing is pinned yet. */
  pinHint: boolean;
}

/** How a map stands on the page now: pinned, selected, the page selecting (stage 39). */
export interface MapMarks {
  pinned: boolean;
  selected: boolean;
  /** The page is selecting: a click selects instead of opening, and every tick shows. */
  selecting: boolean;
  /** Just made by Duplicate: drawn highlighted for a moment. */
  flash: boolean;
  /** A click on the tick, or on the card while selecting; with Shift, a run of maps. */
  onSelect: (row: MapRow, shift: boolean) => void;
  /** A long press on a phone: starts selecting with this map. */
  onLongPress: (row: MapRow) => void;
}

/** The title with the letters that were searched for marked. */
export function Marked({ text, query }: { text: string; query: string }): ReactNode {
  const words = query.split(/\s+/).filter(Boolean);
  if (words.length === 0) return text;
  const pattern = new RegExp(
    `(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
    "gi",
  );
  return text.split(pattern).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

/** The state of a map as a dot and words, never colour alone. Nothing for a published map. */
function StateMark({ row, short = false }: { row: MapRow; short?: boolean }) {
  if (row.state === "published") return <span className="state">&nbsp;</span>;
  return (
    <span className="state">
      <span className={`dot ${row.state === "new" ? "hollow" : "solid"}`} aria-hidden="true" />
      <span className={short ? "state-words short" : "state-words"}>{stateText(row.state)}</span>
    </span>
  );
}

/** A map's tags under its facts: the first few, then how many more (stage 39). */
export function TagsLine({ tags, max }: { tags: string[]; max: number }) {
  if (tags.length === 0) return null;
  return (
    <span className="map-tags" aria-label={`Tags: ${tags.join(", ")}`}>
      {tags.slice(0, max).map((t) => (
        <span key={t} aria-hidden="true">
          {t}
        </span>
      ))}
      {tags.length > max && (
        <span className="more" aria-hidden="true">
          +{tags.length - max}
        </span>
      )}
    </span>
  );
}

/**
 * The tick that selects a map: a real checkbox, a tab stop after the card's link and before its
 * ⋯. Shift-click selects the run from the last map ticked.
 */
function Tick({ row, marks }: { row: MapRow; marks: MapMarks }) {
  return (
    <span className="map-tick">
      <input
        type="checkbox"
        aria-label={`Select ${row.title}`}
        checked={marks.selected}
        onClick={(e: MouseEvent<HTMLInputElement>) => {
          e.preventDefault();
          marks.onSelect(row, e.shiftKey);
        }}
        onChange={() => undefined}
      />
      <Icon icon={Check} size="sm" />
    </span>
  );
}

/**
 * The ⋯ menu of a map: open it, edit it, see its layers stacked, pin it, copy it, tag it, select
 * it, rename it, delete it. A reader pins and selects only.
 */
export function MapMenu({
  row,
  rows,
  actions,
  pinned,
}: {
  row: MapRow;
  rows: MapRow[];
  actions: MapActions;
  pinned: boolean;
}) {
  const navigate = useNavigate();
  const canWrite = useCanWrite();
  const phone = usePhone();
  const stacked = row.kind === "sphere" && inStack(row.id, rows);
  const keys = (k: string) => (phone ? undefined : k);
  return (
    <Menu label={`Actions for ${row.title}`} className="maps-card-menu">
      <MenuItem icon={ExternalLink} onSelect={() => navigate(mapUrl(row.id))}>
        Open
      </MenuItem>
      {canWrite && (
        <MenuItem icon={SquarePen} onSelect={() => actions.onEdit(row)}>
          Edit
        </MenuItem>
      )}
      {stacked && (
        <MenuItem icon={Layers3} onSelect={() => actions.onStack(row)}>
          Layers stacked
        </MenuItem>
      )}
      <MenuItem
        icon={pinned ? PinOff : Pin}
        disabled={actions.offline !== undefined}
        disabledReason={actions.offline}
        note={!pinned && actions.pinHint ? "Keeps it at the top" : undefined}
        {...(keys("P") ? { keys: "P" } : {})}
        onSelect={() => actions.onPin(row)}
      >
        {pinned ? "Unpin" : "Pin to top"}
      </MenuItem>
      {canWrite && (
        <MenuItem
          icon={Copy}
          disabled={actions.offline !== undefined}
          disabledReason={actions.offline}
          onSelect={() => actions.onDuplicate(row)}
        >
          Duplicate…
        </MenuItem>
      )}
      {canWrite && (
        <MenuItem
          icon={Tag}
          {...(keys("T") ? { keys: "T" } : {})}
          onSelect={() =>
            actions.onTags(row, document.querySelector(`[data-id="${row.id}"] .maps-card-menu`))
          }
        >
          Tags…
        </MenuItem>
      )}
      <MenuItem
        icon={SquareCheck}
        {...(keys("X") ? { keys: "X" } : {})}
        onSelect={() => actions.onStartSelect(row)}
      >
        Select
      </MenuItem>
      {canWrite && (
        <>
          <MenuSeparator />
          <MenuItem
            icon={Pencil}
            disabled={actions.offline !== undefined}
            disabledReason={actions.offline}
            onSelect={() => actions.onRename(row)}
          >
            Rename…
          </MenuItem>
          <MenuItem
            icon={Trash2}
            danger
            disabled={actions.offline !== undefined}
            disabledReason={actions.offline}
            onSelect={() => actions.onDelete(row)}
          >
            Delete…
          </MenuItem>
        </>
      )}
    </Menu>
  );
}

/** How long a press on a phone's card lasts before it selects. */
const LONG_PRESS_MS = 450;

/**
 * A long press on a phone's card selects it and starts selecting; the click that ends the press
 * does not then open the map. Moving the finger, as in a scroll, cancels it.
 */
function useLongPress(row: MapRow, marks: MapMarks, phone: boolean) {
  const timer = useRef<number | undefined>(undefined);
  const start = useRef<[number, number] | null>(null);
  const latest = useRef(marks);
  latest.current = marks;
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!phone) return {};
  const cancel = () => {
    window.clearTimeout(timer.current);
    start.current = null;
  };
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if ((e.target as Element).closest(".maps-card-menu, .map-tick")) return;
      start.current = [e.clientX, e.clientY];
      const li = e.currentTarget;
      delete li.dataset.pressed;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        li.dataset.pressed = "1";
        latest.current.onLongPress(row);
      }, LONG_PRESS_MS);
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const at = start.current;
      if (at && Math.hypot(e.clientX - at[0], e.clientY - at[1]) > 8) cancel();
    },
    onContextMenu: (e: MouseEvent<HTMLElement>) => e.preventDefault(),
  };
}

/**
 * While selecting, a click on the card's link selects instead of opening; the click that ends a
 * long press does nothing more.
 */
function linkClick(row: MapRow, marks: MapMarks) {
  return (e: MouseEvent<HTMLAnchorElement>) => {
    const li = e.currentTarget.closest<HTMLElement>("[data-id]");
    if (li?.dataset.pressed) {
      delete li.dataset.pressed;
      e.preventDefault();
      return;
    }
    if (!marks.selecting) return;
    e.preventDefault();
    marks.onSelect(row, e.shiftKey);
  };
}

/**
 * One map as one card. A map that has maps lying under it is drawn as a deck, with sheets behind
 * it; that is how it looks only, since every map still has a card of its own. The whole card is
 * the link that opens the map; the tick and the ⋯ button are further stops. A pinned map has a
 * pin on its picture, and its tags show under its facts.
 */
export function MapCard({
  row,
  rows,
  query,
  actions,
  marks,
}: {
  row: MapRow;
  rows: MapRow[];
  query: string;
  actions: MapActions;
  marks: MapMarks;
}) {
  const phone = usePhone();
  const depth = deckDepth(row.id, rows);
  const stack = stackText(row, rows);
  const press = useLongPress(row, marks, phone);
  const classes = [
    "map-card",
    depth ? `deck deck-${depth}` : "",
    marks.selected ? "selected" : "",
    marks.flash ? "flash" : "",
  ].filter(Boolean);
  return (
    <li className={classes.join(" ")} data-id={row.id} {...press}>
      <div className="map-face">
        <span className={`map-thumb${isDark(row.kind) ? " dark" : ""}`}>
          <MapArt row={row} />
          <span className="map-badges">
            <span className="map-badge">{KIND_WORD[row.kind]}</span>
            {marks.pinned && (
              <span className="map-badge pin" title="Pinned" role="img" aria-label="Pinned">
                <Icon icon={Pin} size="sm" />
              </span>
            )}
          </span>
        </span>
        <div className="map-body">
          <h3>
            <Link
              to={mapUrl(row.id)}
              className="map-link"
              data-map={row.id}
              onClick={linkClick(row, marks)}
            >
              <Marked text={row.title} query={query} />
            </Link>
          </h3>
          <span className="map-meta">{metaText(row)}</span>
          {stack && <span className="map-meta">{stack}</span>}
          <TagsLine tags={row.tags} max={phone ? 1 : 2} />
          <StateMark row={row} />
        </div>
      </div>
      <Tick row={row} marks={marks} />
      <MapMenu row={row} rows={rows} actions={actions} pinned={marks.pinned} />
    </li>
  );
}

/**
 * One map as one row of the list, with the same facts as its card. The tick is a column of its
 * own; the kind is under the name, so the tags have a column.
 */
export function MapRowItem({
  row,
  rows,
  query,
  actions,
  marks,
  lastPinned = false,
}: {
  row: MapRow;
  rows: MapRow[];
  query: string;
  actions: MapActions;
  marks: MapMarks;
  /** The last of the pinned maps, drawn with a heavier rule under it. */
  lastPinned?: boolean;
}) {
  const phone = usePhone();
  const stack = stackText(row, rows);
  const press = useLongPress(row, marks, phone);
  const classes = [
    "map-row",
    marks.selected ? "selected" : "",
    marks.flash ? "flash" : "",
    lastPinned ? "pinned-last" : "",
  ].filter(Boolean);
  return (
    <li className={classes.join(" ")} data-id={row.id} {...press}>
      <Tick row={row} marks={marks} />
      <span className={`map-thumb${isDark(row.kind) ? " dark" : ""}`}>
        <MapArt row={row} />
      </span>
      <div className="map-row-name">
        <h3>
          {marks.pinned && (
            <span className="map-pinmark" title="Pinned" role="img" aria-label="Pinned">
              <Icon icon={Pin} size="sm" />
            </span>
          )}
          <Link
            to={mapUrl(row.id)}
            className="map-link"
            data-map={row.id}
            onClick={linkClick(row, marks)}
          >
            <Marked text={row.title} query={query} />
          </Link>
          {deckDepth(row.id, rows) > 0 && (
            <span className="map-layers" title={stack} role="img" aria-label={stack}>
              <Icon icon={Layers3} size="sm" />
            </span>
          )}
        </h3>
        <span className="map-sub">
          {KIND_WORD[row.kind]} · {metaText(row)}
          {stack ? ` · ${stack}` : ""}
        </span>
      </div>
      <span className="map-tags-cell">
        {row.tags.length > 0 ? (
          <TagsLine tags={row.tags} max={2} />
        ) : (
          <span className="map-no-tags" aria-hidden="true">
            —
          </span>
        )}
      </span>
      <span className="map-features">{row.features}</span>
      <span className="map-state-cell">
        <StateMark row={row} />
        {row.state === "published" && <span className="state">Published</span>}
      </span>
      <MapMenu row={row} rows={rows} actions={actions} pinned={marks.pinned} />
    </li>
  );
}
