import * as Popover from "@radix-ui/react-popover";
import { Check, Minus, Plus, Search } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../api.ts";
import { hasTag, type MapRow, tagCounts } from "../../map/mapsList.ts";
import { isFree } from "../../keys.ts";
import { Icon } from "../ui/Icon.tsx";

/** The tags entries use, read once a page while a panel asks for them. */
let entryTags: Promise<string[]> | null = null;
function loadEntryTags(): Promise<string[]> {
  entryTags ??= api.mapEntryTags().then(
    (r) => r.entries,
    () => {
      entryTags = null;
      return [];
    },
  );
  return entryTags;
}

/** One line of the panel: a tag, whether the maps have it, and where else it is used. */
interface TagLine {
  tag: string;
  state: "true" | "false" | "mixed";
  /** "3 maps", "on entries", or for a mixed tick "2 of 3 · 5 maps". */
  sub: string;
}

/**
 * The lines of the Tags panel (stage 39): the tags maps use, most used first, then those only
 * entries use, narrowed to what is typed. Each says whether the maps given have it: all of them,
 * some (mixed) or none.
 */
export function tagLines(
  maps: MapRow[],
  rows: MapRow[],
  fromEntries: string[],
  typed: string,
): { lines: TagLine[]; make: string | null } {
  const counts = tagCounts(rows);
  const used = new Map(counts.map((c) => [c.tag.toLowerCase(), c.count]));
  const names = [
    ...counts.map((c) => c.tag),
    ...fromEntries.filter((t) => !used.has(t.toLowerCase())),
  ];
  const q = typed.trim().replace(/\s+/g, " ").toLowerCase();
  const lines = names
    .filter((t) => t.toLowerCase().includes(q))
    .map((tag): TagLine => {
      const n = maps.filter((m) => hasTag(m, tag)).length;
      const state = n === 0 ? "false" : n === maps.length ? "true" : "mixed";
      const count = used.get(tag.toLowerCase());
      const where = count ? `${count} ${count === 1 ? "map" : "maps"}` : "on entries";
      return { tag, state, sub: state === "mixed" ? `${n} of ${maps.length} · ${where}` : where };
    });
  const exact = names.some((t) => t.toLowerCase() === q);
  return { lines, make: q && !exact ? typed.trim().replace(/\s+/g, " ") : null };
}

/**
 * The Tags panel of one map or of a selection (stage 39): the tags already used, a tick each, and
 * a field to find one or type a new one. A tick saves at once, for every map given; a dash says
 * some of them have the tag. On a desktop it is a small panel beside what opened it; on a phone
 * a bottom sheet with rows a finger can hit.
 *
 * Keys: the field has the focus; the down arrow goes into the list and the up arrow back; Space
 * ticks; Enter in the field adds the typed tag; Escape closes.
 */
export function MapTags({
  maps,
  rows,
  near,
  sheet,
  onToggle,
  onClose,
}: {
  /** The maps the ticks are for. */
  maps: MapRow[];
  /** Every map, for how many use each tag. */
  rows: MapRow[];
  /** What the panel opens beside, on a desktop. */
  near: HTMLElement | null;
  /** Drawn as a bottom sheet, on a phone. */
  sheet: boolean;
  onToggle: (tag: string, on: boolean) => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [fromEntries, setFromEntries] = useState<string[]>([]);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // The field takes the focus once the menu that opened the panel has closed and given its own
  // back to its button.
  useEffect(() => {
    const timer = window.setTimeout(() => field.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    let live = true;
    void loadEntryTags().then((t) => live && setFromEntries(t));
    return () => {
      live = false;
    };
  }, []);
  const { lines, make } = useMemo(
    () => tagLines(maps, rows, fromEntries, typed),
    [maps, rows, fromEntries, typed],
  );
  const one = maps.length === 1;
  const title = one ? `Tags for ${maps[0]!.title}` : `Tags for ${maps.length} maps`;
  const anyTags = rows.some((r) => r.tags.length > 0);

  function addTyped() {
    const tag = typed.trim().replace(/\s+/g, " ");
    if (!tag) return;
    // A tag already used is ticked; a new one is made. Either way every map gets it.
    const known = lines.find((l) => l.tag.toLowerCase() === tag.toLowerCase());
    onToggle(known?.tag ?? tag, true);
    setTyped("");
  }

  function rowKeys(e: KeyboardEvent<HTMLElement>) {
    const items = [...(list.current?.querySelectorAll<HTMLElement>(".map-tag-line") ?? [])];
    const at = items.indexOf(e.target as HTMLElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      items[Math.min(items.length - 1, at + 1)]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (at <= 0) field.current?.focus();
      else items[at - 1]?.focus();
    }
  }

  const body: ReactNode = (
    <div className="map-tags-panel" role="dialog" aria-label={title}>
      {!sheet && (
        <header>
          <b>{title}</b>
          <small>
            {one
              ? "Shared with everyone, published with the next version."
              : "A tick adds the tag to every selected map; a dash means some have it."}
          </small>
        </header>
      )}
      <div className="map-tags-find">
        <Icon icon={Search} size="sm" />
        <input
          ref={field}
          autoFocus
          type="text"
          value={typed}
          placeholder="Find or make a tag"
          aria-label="Find or make a tag"
          autoComplete="off"
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addTyped();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              list.current?.querySelector<HTMLElement>(".map-tag-line")?.focus();
            }
          }}
        />
      </div>
      {!anyTags && !typed.trim() && (
        <p className="map-tags-empty">
          No map has a tag yet. Type one to make it: a campaign, an era, a region.
        </p>
      )}
      <div className="map-tags-list" ref={list} role="group" aria-label="Tags" onKeyDown={rowKeys}>
        {lines.map((l) => (
          <button
            key={l.tag}
            type="button"
            className="map-tag-line"
            role="checkbox"
            aria-checked={l.state}
            onClick={() => onToggle(l.tag, l.state !== "true")}
          >
            <span className="box" aria-hidden="true">
              {l.state === "true" && <Icon icon={Check} size="sm" />}
              {l.state === "mixed" && <Icon icon={Minus} size="sm" />}
            </span>
            <span className="name">{l.tag}</span>
            <small>{l.sub}</small>
          </button>
        ))}
        {make && (
          <button type="button" className="map-tag-line make" onClick={addTyped}>
            <span className="box" aria-hidden="true">
              <Icon icon={Plus} size="sm" />
            </span>
            <span className="name">Make the tag “{make}”</span>
          </button>
        )}
      </div>
      <footer>
        <small>
          {one
            ? "Tags already on entries are offered too."
            : "Saved like a rename: kept on this device until sent."}
        </small>
        <button type="button" className="primary" onClick={onClose}>
          Done
        </button>
      </footer>
    </div>
  );

  if (sheet) {
    return (
      <div
        className="map-tags-scrim"
        onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        onKeyDown={(e) => {
          if (e.key === "Escape" && isFree(e.nativeEvent)) {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="map-tags-sheet">
          <span className="grab" aria-hidden="true" />
          <h3>
            {title}
            <small>
              {one
                ? "Shared with everyone, published with the next version."
                : "A dash means some of them have it."}
            </small>
          </h3>
          {body}
        </div>
      </div>
    );
  }
  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Anchor virtualRef={{ current: near ?? document.body }} />
      <Popover.Portal>
        <Popover.Content
          className="map-tags-pop"
          side="bottom"
          align="end"
          sideOffset={6}
          collisionPadding={8}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            field.current?.focus();
          }}
          onKeyDown={(e) => {
            // The page's own keys (x, p, t) are not for the panel.
            if (e.key !== "Escape") e.stopPropagation();
          }}
        >
          {body}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
