/**
 * The Tags and Playlists panels of a selection (stage 79): one line for each, ticked when every
 * selected file has it and dashed when some do, with a field to find one or make a new one. A
 * tick is kept at once. Beside its button on a desktop, a sheet on a phone, as the maps' Tags are.
 */
import * as Popover from "@radix-ui/react-popover";
import { Check, Minus, Plus, Search } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isFree } from "../../keys.ts";
import { Icon } from "../ui/Icon.tsx";
import { filesInWords, type PanelLine, tickOf } from "./mediaSelect.ts";

export function SelectionPanel({
  what,
  count,
  lines,
  near,
  sheet,
  onToggle,
  onMake,
  onClose,
}: {
  what: "tags" | "playlists";
  /** How many files are selected. */
  count: number;
  lines: PanelLine[];
  /** The button it opens beside, on a desktop. */
  near: HTMLElement | null;
  sheet: boolean;
  onToggle: (id: string, on: boolean) => void;
  onMake: (name: string) => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => field.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const tags = what === "tags";
  const title = `${tags ? "Tags" : "Playlists"} for ${filesInWords(count)}`;
  const find = tags ? "Find or make a tag" : "Find or make a playlist";
  const words = typed
    .trim()
    .replace(/\s+/g, " ")
    .replace(tags ? /^#+/ : /^$/, "");
  const same = (l: PanelLine) => l.name.toLowerCase() === words.toLowerCase();
  const found = lines.filter((l) => l.name.toLowerCase().includes(words.toLowerCase()));
  const known = lines.find(same);
  const note = tags
    ? "A tick puts the tag on all of them; a dash means some have it."
    : "Files join at the end, in the order shown. One already there is not added twice.";

  function enter() {
    if (!words) return;
    if (known) onToggle(known.id, true);
    else onMake(words);
    setTyped("");
  }
  function rowKeys(e: KeyboardEvent<HTMLElement>) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(list.current?.querySelectorAll<HTMLElement>(".map-tag-line") ?? [])];
    const at = items.indexOf(e.target as HTMLElement);
    if (e.key === "ArrowUp" && at <= 0) field.current?.focus();
    else items[Math.min(items.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))]?.focus();
  }

  const body = (
    <div className="map-tags-panel" role="dialog" aria-label={title}>
      {!sheet && (
        <header>
          <b>{title}</b>
        </header>
      )}
      <div className="map-tags-find">
        <Icon icon={Search} size="sm" />
        <input
          ref={field}
          type="text"
          value={typed}
          placeholder={find}
          aria-label={find}
          autoComplete="off"
          maxLength={tags ? 40 : 120}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              enter();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              list.current?.querySelector<HTMLElement>(".map-tag-line")?.focus();
            }
          }}
        />
      </div>
      {lines.length === 0 && !words && (
        <p className="map-tags-empty">
          {tags ? "No file has a tag yet." : "There are no playlists yet."} Type a name to make one.
        </p>
      )}
      <div
        className="map-tags-list"
        ref={list}
        role="group"
        aria-label={tags ? "Tags" : "Playlists"}
        onKeyDown={rowKeys}
      >
        {found.map((l) => {
          const tick = tickOf(l.has, count);
          return (
            <button
              key={l.id}
              type="button"
              className="map-tag-line"
              role="checkbox"
              aria-checked={tick}
              onClick={() => onToggle(l.id, tick !== "true")}
            >
              <span className="box" aria-hidden="true">
                {tick === "true" && <Icon icon={Check} size="sm" />}
                {tick === "mixed" && <Icon icon={Minus} size="sm" />}
              </span>
              <span className="name">
                {tags && "#"}
                {l.name}
              </span>
              {tick === "mixed" && (
                <small>
                  {l.has} of {count}
                </small>
              )}
            </button>
          );
        })}
        {words && !known && (
          <button type="button" className="map-tag-line make" onClick={enter}>
            <span className="box" aria-hidden="true">
              <Icon icon={Plus} size="sm" />
            </span>
            <span className="name">
              {tags ? `Make the tag #${words.toLowerCase()}` : `Make the playlist “${words}”`}
            </span>
          </button>
        )}
      </div>
      <footer>
        <small>{note}</small>
        <button type="button" className="primary" onClick={onClose}>
          Done
        </button>
      </footer>
    </div>
  );

  if (sheet) {
    return createPortal(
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
          <h3>{title}</h3>
          {body}
        </div>
      </div>,
      document.body,
    );
  }
  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Anchor virtualRef={{ current: near ?? document.body }} />
      <Popover.Portal>
        <Popover.Content
          className="map-tags-pop media-select-pop"
          side="top"
          align="start"
          sideOffset={12}
          collisionPadding={8}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            field.current?.focus();
          }}
          onPointerDownOutside={(e) => {
            // Its own button closes it by being pressed again.
            if (near?.contains(e.target as Node)) e.preventDefault();
          }}
          onKeyDown={(e) => {
            // The page's own keys are not for the panel.
            if (e.key !== "Escape") e.stopPropagation();
          }}
        >
          {body}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
