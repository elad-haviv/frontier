import {
  CircleHelp,
  FileDown,
  FolderInput,
  History,
  Lock,
  type LucideIcon,
  MessageSquare,
  PanelRight,
  Pencil,
  Pin,
  PinOff,
  Scale,
  TableOfContents,
  TextCursorInput,
  Network,
  Waypoints,
} from "lucide-react";
import { IconButton, IconLink } from "../ui/IconButton.tsx";
import { Menu, MenuItem, MenuSeparator } from "../ui/Menu.tsx";
import { WideMenuItem } from "./WideMenuItem.tsx";
import { commentsLabel } from "../comments/model.ts";
import "./EntryActions.css";

/** One of the entry's actions, drawn as an icon in the bar and as an item in its "⋯". */
interface Action {
  id: string;
  label: string;
  icon: LucideIcon;
  run: () => void;
  /** Why it cannot be used now, such as having no connection. */
  blocked?: string | undefined;
  /** Whether its panel is the one open. */
  pressed?: boolean;
  /** A count shown on the icon, such as the open comments. */
  badge?: number;
}

export interface EntryActionsProps {
  /** The editor's address, for an entry that can be changed; absent for a read-only one. */
  editHref?: string | undefined;
  /** Opens or closes the Outline tab; absent when the entry has no headings. */
  onOutline?: (() => void) | undefined;
  outlineOpen: boolean;
  onGraph: () => void;
  graphOpen: boolean;
  /** Opens or closes the Comments tab (every role); `open` threads wait for an answer. */
  onComments?: (() => void) | undefined;
  commentsOpen?: boolean;
  openComments?: number;
  /** Opens or closes the Private notes tab (stage 43, writers only); `notes` is how many. */
  onNotes?: (() => void) | undefined;
  notesOpen?: boolean;
  notes?: number;
  /** Opens or closes the Relations tab (stage 30); absent where it is not offered. */
  onRelations?: (() => void) | undefined;
  /** Checks the entry against the rest of the lore (stage 77). */
  onCheck?: (() => void) | undefined;
  /** Questions the person on this entry and what it touches (stage 80). */
  onQuestion?: (() => void) | undefined;
  relationsOpen?: boolean;
  /**
   * The side panel (stage 76): on a desktop one button shows or hides it, at the tab used last;
   * each panel is a tab there. `badge` is the open comments.
   */
  panel?: { open: boolean; onToggle: () => void; badge?: number } | undefined;
  /** Pin to "Working on"; absent where the entry cannot be pinned. */
  pin?:
    | {
        pinned: boolean;
        onToggle: () => void;
        /** Why it cannot be done now, such as having no connection. */
        blocked?: string | undefined;
      }
    | undefined;
  /** Present for an entry that can be read with its history; rename and move only for a writer. */
  changes?:
    | {
        onRename?: (() => void) | undefined;
        onMove?: (() => void) | undefined;
        onHistory: () => void;
        onExport: () => void;
        /** Why renaming and moving cannot be done now. */
        offline?: string | undefined;
      }
    | undefined;
}

/** The actions an entry offers, most used first. */
function actionsOf(p: EntryActionsProps): { main: Action[]; rest: Action[] } {
  const main: Action[] = [];
  if (p.onOutline) {
    main.push({
      id: "outline",
      label: "Outline",
      icon: TableOfContents,
      run: p.onOutline,
      pressed: p.outlineOpen,
    });
  }
  if (p.onRelations) {
    main.push({
      id: "relations",
      label: "In trees",
      icon: Network,
      run: p.onRelations,
      pressed: p.relationsOpen ?? false,
    });
  }
  main.push({ id: "graph", label: "Graph", icon: Waypoints, run: p.onGraph, pressed: p.graphOpen });
  if (p.onComments) {
    main.push({
      id: "comments",
      label: commentsLabel(p.openComments ?? 0),
      icon: MessageSquare,
      run: p.onComments,
      pressed: p.commentsOpen ?? false,
      badge: p.openComments ?? 0,
    });
  }
  if (p.onNotes) {
    const n = p.notes ?? 0;
    main.push({
      id: "notes",
      label: n ? `Private notes (${n})` : "Private notes",
      icon: Lock,
      run: p.onNotes,
      pressed: p.notesOpen ?? false,
      badge: n,
    });
  }
  const rest: Action[] = [];
  if (p.onCheck) {
    rest.push({ id: "check", label: "Check against the lore", icon: Scale, run: p.onCheck });
  }
  if (p.onQuestion) {
    rest.push({
      id: "question",
      label: "Question me on this",
      icon: CircleHelp,
      run: p.onQuestion,
    });
  }
  if (p.changes) {
    const c = p.changes;
    if (c.onRename && c.onMove) {
      rest.push(
        {
          id: "rename",
          label: "Rename",
          icon: TextCursorInput,
          run: c.onRename,
          blocked: c.offline,
        },
        { id: "move", label: "Move to…", icon: FolderInput, run: c.onMove, blocked: c.offline },
      );
    }
    rest.push(
      { id: "history", label: "History", icon: History, run: c.onHistory },
      { id: "export", label: "Export", icon: FileDown, run: c.onExport },
    );
  }
  return { main, rest };
}

function Tool({ action, shortcut }: { action: Action; shortcut?: string }) {
  return (
    <span className="entry-tool-wrap">
      <ToolButton action={action} {...(shortcut ? { shortcut } : {})} />
      {action.badge ? (
        <span className="badge entry-tool-badge" aria-hidden="true">
          {action.badge}
        </span>
      ) : null}
    </span>
  );
}

function ToolButton({ action, shortcut }: { action: Action; shortcut?: string }) {
  return (
    <IconButton
      label={action.label}
      icon={action.icon}
      {...(shortcut ? { shortcut } : {})}
      size="sm"
      tipSide="bottom"
      className={`entry-tool entry-tool-${action.id}`}
      disabled={action.blocked !== undefined}
      {...(action.blocked ? { disabledReason: action.blocked } : {})}
      {...(action.pressed !== undefined ? { "aria-pressed": action.pressed } : {})}
      onClick={action.run}
    />
  );
}

function Item({ action }: { action: Action }) {
  return (
    <MenuItem
      icon={action.icon}
      disabled={action.blocked !== undefined}
      disabledReason={action.blocked}
      onSelect={action.run}
    >
      {action.label}
    </MenuItem>
  );
}

/** The pin: an icon that shows whether the entry is pinned. */
function PinTool({ pin }: { pin: NonNullable<EntryActionsProps["pin"]> }) {
  return (
    <IconButton
      label="Pin to Working on"
      icon={Pin}
      size="sm"
      shortcut="entry.pin"
      tipSide="bottom"
      className={`entry-tool entry-tool-pin${pin.pinned ? " is-pinned" : ""}`}
      disabled={pin.blocked !== undefined}
      {...(pin.blocked ? { disabledReason: pin.blocked } : {})}
      aria-pressed={pin.pinned}
      onClick={pin.onToggle}
    />
  );
}

function EditLink({ href, labelled = false }: { href: string; labelled?: boolean }) {
  return (
    <IconLink
      to={href}
      label="Edit"
      icon={Pencil}
      size="sm"
      showLabel={labelled}
      tipSide="bottom"
      className="edit-link entry-tool entry-tool-edit"
    />
  );
}

/** The side panel's button: shows or hides it, with the open comments as a number. */
function PanelTool({ panel }: { panel: NonNullable<EntryActionsProps["panel"]> }) {
  return (
    <Tool
      action={{
        id: "panel",
        label: "Side panel",
        icon: PanelRight,
        run: panel.onToggle,
        pressed: panel.open,
        ...(panel.badge ? { badge: panel.badge } : {}),
      }}
      shortcut="entry.panel"
    />
  );
}

/**
 * The entry's actions in the bar at the top of the page, on a desktop (stage 76): the pin, one
 * button for the side panel (where Outline, In trees, Graph, Comments, Private notes, History and
 * Export are tabs), "⋯" with the rest, and Edit with its name.
 */
export function EntryToolbar(p: EntryActionsProps) {
  const { rest } = actionsOf(p);
  return (
    <div className="entry-tools" role="toolbar" aria-label="Entry actions">
      {p.pin && <PinTool pin={p.pin} />}
      {p.panel && <PanelTool panel={p.panel} />}
      <Menu label="More actions">
        <WideMenuItem />
        {rest.length > 0 && <MenuSeparator />}
        {rest.map((a) => (
          <Item key={a.id} action={a} />
        ))}
      </Menu>
      {p.editHref && <EditLink href={p.editHref} labelled />}
    </div>
  );
}

/**
 * On a phone, in the slim top line: "⋯" with everything, the pin first, and Edit, so the line
 * keeps room for the title.
 */
export function EntryPhoneActions(p: EntryActionsProps) {
  const { main, rest } = actionsOf(p);
  const pin = p.pin;
  return (
    <span className="entry-phone-tools">
      <Menu label="More actions">
        {pin && (
          <>
            <MenuItem
              icon={pin.pinned ? PinOff : Pin}
              disabled={pin.blocked !== undefined}
              disabledReason={pin.blocked}
              onSelect={pin.onToggle}
            >
              {pin.pinned ? "Unpin from Working on" : "Pin to Working on"}
            </MenuItem>
            <MenuSeparator />
          </>
        )}
        {main.map((a) => (
          <Item key={a.id} action={a} />
        ))}
        <WideMenuItem />
        {rest.length > 0 && <MenuSeparator />}
        {rest.map((a) => (
          <Item key={a.id} action={a} />
        ))}
      </Menu>
      {p.editHref && <EditLink href={p.editHref} />}
    </span>
  );
}
