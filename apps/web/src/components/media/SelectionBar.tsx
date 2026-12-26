/**
 * What a selection of files offers (stage 79). On a desktop a bar floats at the foot of the page,
 * as on Maps; on a phone the count takes the top line and the actions sit along the bottom, over
 * the player bar.
 */
import { Link2, ListMusic, ListX, type LucideIcon, Play, Tag, Trash2, X } from "lucide-react";
import type { MouseEvent } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../ui/Icon.tsx";
import { toolbarArrows } from "../ui/toolbarArrows.ts";
import { filesInWords } from "./mediaSelect.ts";
// The bar, the phone's two bars and the panel look as they do on Maps.
import "../../pages/Maps.css";

interface Action {
  key: string;
  label: string;
  /** The shorter word under the icon on a phone. */
  short: string;
  icon: LucideIcon;
  disabled?: boolean;
  title?: string | undefined;
  danger?: boolean;
  run: (e: MouseEvent<HTMLButtonElement>) => void;
}

export function SelectionBar({
  count,
  hidden,
  shown,
  allShown,
  phone,
  panel,
  canPlay,
  canWrite,
  canDelete,
  inPlaylist,
  offline,
  onAll,
  onNone,
  onEnd,
  onPanel,
  onPlay,
  onCopy,
  onTakeOut,
  onDelete,
}: {
  /** How many files are selected, and how many of them are not on the page now. */
  count: number;
  hidden: number;
  /** How many files the page shows, and whether each is selected. */
  shown: number;
  allShown: boolean;
  phone: boolean;
  /** The panel that is open, for its button. */
  panel: "tags" | "playlists" | null;
  canPlay: boolean;
  canWrite: boolean;
  canDelete: boolean;
  inPlaylist: boolean;
  /** Why a delete has to wait, without a connection. */
  offline: string | undefined;
  onAll: () => void;
  onNone: () => void;
  onEnd: () => void;
  onPanel: (what: "tags" | "playlists", near: HTMLElement) => void;
  onPlay: () => void;
  onCopy: () => void;
  onTakeOut: () => void;
  onDelete: () => void;
}) {
  const none = count === 0;
  const actions: Action[] = [
    ...(canWrite
      ? [
          {
            key: "playlists",
            label: "Playlists…",
            short: "Playlists",
            icon: ListMusic,
            run: (e: MouseEvent<HTMLButtonElement>) => onPanel("playlists", e.currentTarget),
          },
          {
            key: "tags",
            label: "Tags…",
            short: "Tags",
            icon: Tag,
            run: (e: MouseEvent<HTMLButtonElement>) => onPanel("tags", e.currentTarget),
          },
        ]
      : []),
    { key: "play", label: "Play", short: "Play", icon: Play, disabled: !canPlay, run: onPlay },
    { key: "copy", label: "Copy links", short: "Links", icon: Link2, run: onCopy },
    ...(!canWrite
      ? []
      : inPlaylist
        ? [{ key: "out", label: "Take out", short: "Take out", icon: ListX, run: onTakeOut }]
        : [
            {
              key: "delete",
              label: "Delete…",
              short: "Delete",
              icon: Trash2,
              danger: true,
              disabled: !canDelete || offline !== undefined,
              title: offline,
              run: onDelete,
            },
          ]),
  ];
  const buttons = actions.map((a) => (
    <button
      key={a.key}
      type="button"
      className={`act${a.danger ? " danger" : ""}`}
      disabled={none || a.disabled}
      title={a.title ?? (phone ? undefined : a.label)}
      aria-label={a.label}
      {...(a.key === "tags" || a.key === "playlists" ? { "aria-expanded": panel === a.key } : {})}
      onClick={a.run}
    >
      <Icon icon={a.icon} {...(phone ? {} : { size: "sm" as const })} />
      <span>{phone ? a.short : a.label}</span>
    </button>
  ));

  if (phone) {
    return createPortal(
      <>
        <div className="maps-phone-selhead media-selhead">
          <button type="button" className="x" aria-label="End selection" onClick={onEnd}>
            <Icon icon={X} />
          </button>
          <b aria-live="polite">
            {count} selected{hidden > 0 && <small> · {hidden} not shown</small>}
          </b>
          <button type="button" className="txt" onClick={allShown ? onNone : onAll}>
            {allShown ? "None" : "All"}
          </button>
        </div>
        <div
          className="maps-phone-actbar media-actbar"
          role="toolbar"
          aria-label="Selected files"
          style={{ gridTemplateColumns: `repeat(${actions.length}, 1fr)` }}
          onKeyDown={toolbarArrows}
        >
          {buttons}
        </div>
      </>,
      document.body,
    );
  }
  return (
    <div className="maps-selbar-wrap">
      <div
        className="maps-selbar media-selbar"
        role="toolbar"
        aria-label="Selected files"
        onKeyDown={toolbarArrows}
      >
        <span className="count" aria-live="polite">
          {filesInWords(count)} selected
          {hidden > 0 && <small> · {hidden} not shown here</small>}
        </span>
        {!allShown && shown > 0 && (
          <button type="button" className="all" onClick={onAll}>
            Select all {shown}
          </button>
        )}
        <span className="vr" aria-hidden="true" />
        {buttons}
        <span className="vr" aria-hidden="true" />
        <button
          type="button"
          className="x"
          aria-label="End selection (Esc)"
          title="End selection (Esc)"
          onClick={onEnd}
        >
          <Icon icon={X} />
        </button>
      </div>
    </div>
  );
}
