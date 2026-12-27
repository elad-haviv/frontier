import { usePointed } from "../../hooks/usePointed.ts";
import {
  hiddenWithin,
  layerTree,
  layersWithin,
  featuresStart,
  lockedWithin,
  type MapFeature,
  type MapFile,
  type MapGroup,
  type MapImage,
  type MapLayer,
  moveLayer,
  orderFeature,
  stepLayer,
  picturesOf,
} from "@frontier/schema";
import { paintSwatch } from "../../map/paintDraw.ts";
import { rampCss } from "../../map/heat.ts";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  ChevronRight,
  CornerDownRight,
  Eye,
  EyeOff,
  GripVertical,
  Group as GroupIcon,
  ImageOff,
  Maximize,
  Move,
  Lock,
  LockOpen,
  type LucideIcon,
  MapPin,
  Pencil,
  Pentagon,
  Plus,
  SquareDashedMousePointer,
  Palette,
  Settings2,
  Shapes,
  Spline,
  Trash2,
  Ungroup,
  Type,
} from "lucide-react";
import {
  type Dispatch,
  Fragment,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  addLayer,
  applyDrop,
  type Drop,
  type Dragged,
  dropFor,
  featureKey,
  groupKey,
  imageKey,
  FEATURE_LIMIT,
  featuresByLayer,
  heirOf,
  kindName,
  layerAndAbove,
  layerKey,
  layerRows,
  moveImage,
  removeLayer,
  type Row,
  setLayer,
} from "../../map/layerRows.ts";
import { setGroup, takeOut } from "../../map/groups.ts";
import { lockItems, renamedLabel } from "../../map/rowActions.ts";
import { deleteFeature } from "../../map/tools.ts";
import { newItemId } from "../../map/viewUrl.ts";
import { displayKey } from "../../keys.ts";
import { imageUrl } from "../../api.ts";
import { DialogFrame } from "../Dialogs.tsx";
import { ContextMenu } from "../ui/ContextMenu.tsx";
import { Icon } from "../ui/Icon.tsx";
import { IconButton } from "../ui/IconButton.tsx";
import { Menu } from "../ui/Menu.tsx";
import type { MapMenu } from "./MapContextMenu.tsx";
import {
  ContextItems,
  featureActions,
  HIDE_KEYS,
  LOCK_KEYS,
  type MenuAction,
  MenuItems,
} from "./menuActions.tsx";
import "./LayerTree.css";

/** The icon of each kind of feature; a kind this page does not know has a plain one. */
const KIND_ICONS: Record<string, LucideIcon> = {
  marker: MapPin,
  path: Spline,
  zone: Pentagon,
  label: Type,
};

/** How far the pointer must move before a press on a row becomes a drag, in pixels. */
const DRAG_START = 5;

export interface LayerTreeProps {
  map: MapFile;
  editing: boolean;
  /** What is hidden now: layers and single features. */
  hidden: Set<string>;
  onHidden: Dispatch<SetStateAction<Set<string>>>;
  /** The layer new features go into. */
  activeLayer: string;
  onActive: (id: string) => void;
  onChange: (next: MapFile) => void;
  /** The feature selected on the map. */
  selected: string | null;
  /** Selects a feature on the map, and centres it. */
  onSelect: (id: string) => void;
  /** A feature's or group's row is pointed at, or no longer: its shape is lit on the map. */
  onPoint?: (id: string | null) => void;
  titleOf: (feature: MapFeature) => string;
  /** The words a group goes by: its name, its entry's title, or "Group". */
  groupTitle?: (group: MapGroup) => string;
  /** Several picked here with Shift or Ctrl/⌘: the map picks them too. */
  onPickSeveral?: (ids: string[]) => void;
  /** Groups these (Ctrl/⌘+G in the tree). */
  onGroup?: (ids: string[]) => void;
  onUngroup?: (group: string) => void;
  /** Deletes a group with its members. */
  onDeleteGroup?: (group: string) => void;
  /** The images shown now (stage 48). */
  shownImages?: Set<string>;
  onShownImages?: Dispatch<SetStateAction<Set<string>>>;
  /** The image being placed on the map: its frame is shown. */
  placing?: string | null;
  /** Shows an image's frame on the map, or none. */
  onPlace?: (id: string | null) => void;
  /** Opens the numbers of where an image lies. */
  onExact?: (id: string) => void;
  /** Opens an image's or paint's look: paint, opacity, blend and mask (stage 56). */
  onLook?: (id: string) => void;
  /** Takes an image off the map, after asking. */
  onRemoveImage?: (id: string) => void;
  /** Makes an image cover the whole map. */
  onFitImage?: (id: string) => void;
  /** Picks everything in a layer on the map (stage 54). */
  onSelectLayer?: (layer: string) => void;
  /**
   * The map's right-click menu for a feature, which its row offers too (stage 60); null or left
   * out: the row has only its eye.
   */
  featureMenu?: (feature: MapFeature) => MapMenu | null;
  /** Deletes features and groups, one step to undo (stage 60). */
  onDeleteItems?: (ids: string[]) => void;
}

/** What the Layers tab passes on to the tree for groups. */
export type GroupTreeProps = Pick<
  LayerTreeProps,
  | "groupTitle"
  | "onPickSeveral"
  | "onGroup"
  | "onUngroup"
  | "onDeleteGroup"
  | "onSelectLayer"
  | "featureMenu"
  | "onPoint"
  | "onDeleteItems"
>;

/** One action of a row's menus, shown both in its right-click menu and its "⋯" menu. */
type Action = MenuAction;

type Open =
  | { kind: "properties"; id: string }
  | { kind: "delete"; id: string }
  | { kind: "into"; id: string }
  | null;

/**
 * The layers as a tree, like a drawing program's layers panel: each layer with its features and
 * its sublayers, shown or hidden, locked, renamed in place, and dragged to a new place. The rows
 * are in the order they are drawn: what is lower is drawn over what is higher.
 */
export function LayerTree(props: LayerTreeProps) {
  const { map, editing, hidden, onHidden, activeLayer, onActive, onChange, selected } = props;
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  /** The features picked in the list: the selected one, and more with Shift or Ctrl. */
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const tree = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => layerRows(map, { collapsed, showAll }), [map, collapsed, showAll]);
  const hiddenNow = useMemo(() => hiddenWithin(map.layers, hidden), [map.layers, hidden]);
  const locked = useMemo(() => lockedWithin(map.layers), [map.layers]);
  const byLayer = useMemo(() => featuresByLayer(map), [map]);
  const nameOf = (f: MapFeature) => props.titleOf(f) || kindName(f.kind as string);

  // A feature selected on the map is picked here, and its layers opened to show it.
  useEffect(() => {
    if (!selected) {
      setPicked(new Set());
      return;
    }
    setPicked((now) => (now.has(selected) ? now : new Set([selected])));
    anchor.current = selected;
    const f = map.features.find((x) => x.id === selected);
    const g = map.groups?.find((x) => x.id === selected);
    if (g) {
      // A group picked on the map: its layer opened to show its row.
      const up = layerAndAbove(map.layers, g.layer);
      setCollapsed((now) => (up.some((id) => now.has(id)) ? remove(now, up) : now));
      setFocusKey(groupKey(g.id));
      return;
    }
    if (!f) return;
    // A member: its group opened too.
    if (f.group && collapsed.has(f.group)) setCollapsed((now) => remove(now, [f.group!]));
    const above = layerAndAbove(map.layers, f.layer);
    setCollapsed((now) => (above.some((id) => now.has(id)) ? remove(now, above) : now));
    const own = byLayer.get(f.layer) ?? [];
    if (own.indexOf(f) >= FEATURE_LIMIT) setShowAll((now) => new Set(now).add(f.layer));
    setFocusKey(featureKey(selected));
  }, [selected]);
  // Once it is listed, it is scrolled into view, once.
  const toShow = useRef<string | null>(null);
  useEffect(() => {
    toShow.current = selected;
  }, [selected]);
  useEffect(() => {
    if (!toShow.current) return;
    const row = tree.current?.querySelector(`[data-key="${featureKey(toShow.current)}"]`);
    if (!row) return;
    toShow.current = null;
    row.scrollIntoView?.({ block: "nearest" });
  }, [selected, rows]);

  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  };
  const toggleOpen = (id: string) => setCollapsed((c) => toggle(c, id));
  const toggleHidden = (id: string) => onHidden((h) => toggle(h, id));
  const change = (next: MapFile) => {
    if (next !== map) onChange(next);
  };

  function newLayer(parent: string | null) {
    const id = newItemId();
    const made = addLayer(map, id, parent);
    onChange(made.map);
    onActive(id);
    if (parent) setCollapsed((c) => remove(c, [parent]));
    setRenaming(id);
    setFocusKey(layerKey(id));
  }

  function rename(id: string, name: string) {
    setRenaming(null);
    const layer = map.layers.find((l) => l.id === id);
    if (layer && name.trim() && name.trim() !== layer.name) {
      change(setLayer(map, id, { name: name.trim() }));
    }
    focusRow(layerKey(id));
  }

  function deleteLayer(id: string) {
    const count = byLayer.get(id)?.length ?? 0;
    if (count > 0) return setOpen({ kind: "delete", id });
    finishDelete(id, null);
  }
  function finishDelete(id: string, to: string | null) {
    const next = removeLayer(map, id, to);
    change(next);
    if (activeLayer === id || !next.layers.some((l) => l.id === activeLayer)) {
      onActive(to ?? heirOf(map.layers, id) ?? next.layers[0]!.id);
    }
  }

  const actionsFor = (layer: MapLayer): Action[] => {
    const parent = layer.parent ?? null;
    const lockedHere = layer.locked === true;
    const last = map.layers.length === 1;
    return [
      ...(props.onSelectLayer
        ? [
            {
              label: "Select everything in this layer",
              icon: SquareDashedMousePointer,
              run: () => props.onSelectLayer!(layer.id),
              disabled: lockedHere,
              reason: "It is locked",
            },
          ]
        : []),
      { label: "Add a sublayer", icon: Plus, run: () => newLayer(layer.id) },
      { label: "Rename", icon: Pencil, keys: "F2", run: () => setRenaming(layer.id) },
      {
        label: "Properties…",
        icon: Settings2,
        run: () => setOpen({ kind: "properties", id: layer.id }),
      },
      {
        label: "Move up",
        icon: ArrowUp,
        apart: true,
        run: () => change({ ...map, layers: stepLayer(map.layers, layer.id, -1) }),
        disabled: stepLayer(map.layers, layer.id, -1) === map.layers,
        reason: "It is first",
      },
      {
        label: "Move down",
        icon: ArrowDown,
        run: () => change({ ...map, layers: stepLayer(map.layers, layer.id, 1) }),
        disabled: stepLayer(map.layers, layer.id, 1) === map.layers,
        reason: "It is last",
      },
      {
        label: "Move into…",
        icon: CornerDownRight,
        run: () => setOpen({ kind: "into", id: layer.id }),
        disabled: intoChoices(map.layers, layer.id).length === 0,
        reason: "No other layer can hold it",
      },
      {
        label: "Move to the top level",
        icon: ArrowUpToLine,
        run: () => change({ ...map, layers: moveLayer(map.layers, layer.id, null) }),
        disabled: parent === null,
        reason: "It is at the top level",
      },
      {
        label: lockedHere ? "Unlock" : "Lock",
        icon: lockedHere ? LockOpen : Lock,
        apart: true,
        run: () => change(setLayer(map, layer.id, { locked: !lockedHere })),
      },
      {
        label: `Delete ${layer.name}`,
        icon: Trash2,
        danger: true,
        run: () => deleteLayer(layer.id),
        disabled: last,
        reason: "A map keeps at least one layer",
      },
    ];
  };

  // ---- Picking features ---------------------------------------------------------------------

  function pickFeature(id: string, how: { shift: boolean; add: boolean }) {
    const listed = rows.flatMap((r) =>
      r.type === "feature" ? [r.feature.id] : r.type === "group" ? [r.group.id] : [],
    );
    let next: Set<string>;
    if (how.shift && anchor.current && listed.includes(anchor.current)) {
      const a = listed.indexOf(anchor.current);
      const b = listed.indexOf(id);
      next = new Set(listed.slice(Math.min(a, b), Math.max(a, b) + 1));
    } else if (how.add) {
      next = toggle(picked, id);
      anchor.current = id;
    } else {
      next = new Set([id]);
      anchor.current = id;
    }
    setPicked(next);
    // Several picked here are picked on the map too, to group or delete them.
    if (next.size > 1 && props.onPickSeveral) props.onPickSeveral(pickedIds(next));
    else props.onSelect(next.size === 1 ? [...next][0]! : id);
  }
  /** The picked ids in the order of the rows, a group's members left to their group. */
  const pickedIds = (set: ReadonlySet<string>) => {
    const out = rows.flatMap((r) =>
      r.type === "feature" && set.has(r.feature.id)
        ? [r.feature.id]
        : r.type === "group" && set.has(r.group.id)
          ? [r.group.id]
          : [],
    );
    const groups = new Set(out.filter((id) => map.groups?.some((g) => g.id === id)));
    return out.filter((id) => {
      const g = map.features.find((f) => f.id === id)?.group;
      return !(g && groups.has(g));
    });
  };
  const groupName = (g: MapGroup) => props.groupTitle?.(g) ?? (g.label || "Group");

  function renameGroup(id: string, name: string) {
    setRenaming(null);
    change(setGroup(map, id, { label: name.trim() || null }));
    focusRow(groupKey(id));
  }

  function renameImage(id: string, name: string) {
    setRenaming(null);
    const n = name.trim();
    if (n) change({ ...map, images: map.images.map((i) => (i.id === id ? { ...i, name: n } : i)) });
    focusRow(imageKey(id));
  }

  /** Locks or unlocks an image; one locked is not placed on the map any more. */
  function lockImage(image: MapImage, lock: boolean) {
    change(lockItems(map, [image.id], lock));
    if (lock && props.placing === image.id) props.onPlace?.(null);
  }

  /** An image's menu (stage 48). */
  const imageActions = (image: MapImage): Action[] => {
    const shown = props.shownImages?.has(image.id) ?? image.visible;
    const imageLocked = image.locked === true;
    // Its neighbours among its layer's images, to move it past one with the keyboard.
    const layer = image.layer ?? map.layers[0]!.id;
    const own = map.images.filter((i) => i.layer === layer);
    const at = own.findIndex((i) => i.id === image.id);
    const prev = own[at - 1];
    const next = own[at + 1];
    return [
      {
        label: "Place on the map",
        icon: Move,
        disabled: imageLocked,
        reason: "It is locked",
        run: () => {
          if (!shown) props.onShownImages?.((s) => new Set(s).add(image.id));
          props.onPlace?.(image.id);
        },
      },
      { label: "Exact position…", icon: Settings2, run: () => props.onExact?.(image.id) },
      {
        label: image.paint ? "Paint…" : image.heat ? "Heat map…" : "Look…",
        icon: Palette,
        run: () => props.onLook?.(image.id),
      },
      { label: "Rename", icon: Pencil, keys: "F2", run: () => setRenaming(image.id) },
      {
        label: "Move up",
        icon: ArrowUp,
        apart: true,
        disabled: !prev,
        reason: "It is the first image of its layer",
        run: () => prev && change(moveImage(map, image.id, layer, { id: prev.id, after: false })),
      },
      {
        label: "Move down",
        icon: ArrowDown,
        disabled: !next,
        reason: "It is the last image of its layer",
        run: () => next && change(moveImage(map, image.id, layer, { id: next.id, after: true })),
      },
      {
        label: "Fit to the whole map",
        icon: Maximize,
        run: () => props.onFitImage?.(image.id),
      },
      {
        label: imageLocked ? "Unlock" : "Lock",
        icon: imageLocked ? LockOpen : Lock,
        apart: true,
        keys: displayKey(LOCK_KEYS),
        run: () => lockImage(image, !imageLocked),
      },
      {
        label: "Take it off the map",
        icon: ImageOff,
        danger: true,
        disabled: !image.paint && !image.heat && picturesOf(map.images).length === 1,
        reason: "A map keeps at least one image",
        run: () => props.onRemoveImage?.(image.id),
      },
    ];
  };

  // ---- The buttons of feature, group and image rows (stage 60) -----------------------------

  /** What a row's button acts on: all that is picked when the row is one of several picked. */
  const together = (id: string) => (picked.has(id) && picked.size > 1 ? pickedIds(picked) : [id]);
  /** Hides or shows these, as the row's eye now says. */
  function setHiddenOf(ids: string[], hide: boolean) {
    onHidden((h) => {
      const next = new Set(h);
      for (const id of ids) {
        if (hide) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }
  function setLockedOf(ids: string[], lock: boolean) {
    change(lockItems(map, ids, lock));
  }
  /** Deletes these features and groups: one step, with Undo. */
  function deleteItems(ids: string[]) {
    if (props.onDeleteItems) return props.onDeleteItems(ids);
    let next = map;
    for (const id of ids) next = deleteFeature(next, id);
    change(takeOut(next, []));
  }
  function renameFeature(f: MapFeature, typed: string) {
    setRenaming(null);
    const entryTitle = f.entry ? props.titleOf({ ...f, label: null } as MapFeature) || null : null;
    const next = renamedLabel(f, typed, entryTitle);
    if (next) {
      change({
        ...map,
        features: map.features.map((x) =>
          x.id === f.id ? orderFeature({ ...x, ...next } as MapFeature) : x,
        ),
      });
    }
    focusRow(featureKey(f.id));
  }
  /** A feature's menu: the map's right-click menu for it, with Rename (stage 60). */
  const featureMenuOf = (f: MapFeature): Action[] => {
    const menu = props.featureMenu?.(f);
    if (!menu) return [];
    return featureActions(
      {
        ...menu,
        // Its row's eye, lock and delete act on all that is picked with it.
        toggleHidden: () => setHiddenOf(together(f.id), !hidden.has(f.id)),
        toggleLock: () => setLockedOf(together(f.id), f.locked !== true),
        remove: () => deleteItems(together(f.id)),
      },
      f,
      "row",
      { rename: () => setRenaming(f.id) },
    );
  };

  const groupActions = (g: MapGroup): Action[] => {
    const name = groupName(g);
    const first = map.features.find((f) => f.group === g.id);
    const off = hidden.has(g.id);
    return [
      { label: "Rename", icon: Pencil, keys: "F2", run: () => setRenaming(g.id) },
      {
        label: "Go inside",
        icon: CornerDownRight,
        run: () => first && props.onSelect(first.id),
        disabled: !first,
        reason: "It has no members",
      },
      {
        label: "Ungroup",
        icon: Ungroup,
        run: () => props.onUngroup?.(g.id),
      },
      {
        label: off ? `Show ${name}` : `Hide ${name}`,
        icon: off ? Eye : EyeOff,
        apart: true,
        run: () => toggleHidden(g.id),
      },
      {
        label: g.locked ? "Unlock" : "Lock",
        icon: g.locked ? LockOpen : Lock,
        run: () =>
          change(
            setGroup(
              map,
              g.id,
              (g.locked ? { locked: undefined } : { locked: true }) as Partial<MapGroup>,
            ),
          ),
      },
      {
        label: `Delete ${name} with its members`,
        icon: Trash2,
        danger: true,
        apart: true,
        run: () => props.onDeleteGroup?.(g.id),
      },
    ];
  };

  // ---- The keyboard ------------------------------------------------------------------------

  function focusRow(key: string) {
    setFocusKey(key);
    requestAnimationFrame(() =>
      tree.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus(),
    );
  }

  /** The stage 60 keys on a row; answers whether the key was one of them. */
  function rowKey(e: KeyboardEvent<HTMLDivElement>, row: Row): boolean {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const isLock = mod && !e.shiftKey && !e.altKey && key === LOCK_KEYS.slice(-1);
    const isHide = !mod && !e.altKey && !e.shiftKey && key === HIDE_KEYS;
    const isDelete = !mod && (e.key === "Delete" || e.key === "Backspace");
    const isRename = e.key === "F2";
    if (!isLock && !isHide && !isDelete && !isRename) return false;
    const done = () => {
      e.preventDefault();
      e.stopPropagation();
      return true;
    };
    if (row.type === "feature") {
      const f = row.feature;
      if (isRename) {
        if (!props.featureMenu) return false;
        setRenaming(f.id);
        return done();
      }
      if (isHide) setHiddenOf(together(f.id), !hidden.has(f.id));
      if (isLock) setLockedOf(together(f.id), f.locked !== true);
      if (isDelete) deleteItems(together(f.id));
      return done();
    }
    if (row.type === "group") {
      const g = row.group;
      if (isRename) return false;
      if (isHide) setHiddenOf(together(g.id), !hidden.has(g.id));
      if (isLock) setLockedOf(together(g.id), g.locked !== true);
      if (isDelete) {
        if (picked.has(g.id) && picked.size > 1) deleteItems(together(g.id));
        else props.onDeleteGroup?.(g.id);
      }
      return done();
    }
    if (row.type === "image") {
      const image = row.image;
      if (isRename) return false;
      if (isHide) props.onShownImages?.((s) => toggle(s, image.id));
      if (isLock) lockImage(image, image.locked !== true);
      if (isDelete) props.onRemoveImage?.(image.id);
      return done();
    }
    if (row.type === "layer") {
      const layer = row.node.layer;
      if (isRename) return false;
      if (isHide) toggleHidden(layer.id);
      if (isLock) change(setLayer(map, layer.id, { locked: layer.locked !== true }));
      if (isDelete) {
        if (map.layers.length === 1) return false;
        deleteLayer(layer.id);
      }
      return done();
    }
    return false;
  }

  function onRowKey(e: KeyboardEvent<HTMLDivElement>, row: Row, at: number) {
    if (e.target !== e.currentTarget) return;
    const go = (to: Row | undefined) => {
      if (!to) return;
      e.preventDefault();
      focusRow(to.key);
    };
    const parentRow = () => {
      for (let i = at - 1; i >= 0; i--) {
        const r = rows[i]!;
        if ((r.type === "layer" || r.type === "group") && r.depth < row.depth) return r;
      }
    };
    // Ctrl/⌘+G groups what is picked here; with Shift, ungroups the group of this row.
    if (editing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "g") {
      e.preventDefault();
      if (e.shiftKey) {
        const g =
          row.type === "group" ? row.group.id : row.type === "feature" ? row.feature.group : null;
        if (g) props.onUngroup?.(g);
      } else {
        const own =
          row.type === "group" ? row.group.id : row.type === "feature" ? row.feature.id : null;
        const ids = pickedIds(picked.size > 1 ? picked : new Set(own ? [own] : []));
        props.onGroup?.(ids);
      }
      return;
    }
    // Stage 60: H hides, Ctrl/⌘+L locks, Delete deletes what the row stands for, with what is
    // picked with it; F2 renames a feature.
    if (editing && rowKey(e, row)) return;
    if (row.type === "group") {
      const gid = row.group.id;
      switch (e.key) {
        case "ArrowRight":
          if (!row.open) {
            e.preventDefault();
            return toggleOpen(gid);
          }
          return go(rows[at + 1]?.depth === row.depth + 1 ? rows[at + 1] : undefined);
        case "ArrowLeft":
          if (row.open) {
            e.preventDefault();
            return toggleOpen(gid);
          }
          return go(parentRow());
        case "Enter":
        case " ":
          e.preventDefault();
          return pickFeature(gid, { shift: e.shiftKey, add: e.ctrlKey || e.metaKey });
        case "F2":
          if (editing) {
            e.preventDefault();
            setRenaming(gid);
          }
          return;
      }
    }
    switch (e.key) {
      case "ArrowDown":
        return go(rows[at + 1]);
      case "ArrowUp":
        return go(rows[at - 1]);
      case "Home":
        return go(rows[0]);
      case "End":
        return go(rows[rows.length - 1]);
      case "ArrowRight":
        if (row.type === "layer" && !row.open) {
          e.preventDefault();
          return toggleOpen(row.node.layer.id);
        }
        return go(rows[at + 1]?.depth === row.depth + 1 ? rows[at + 1] : undefined);
      case "ArrowLeft":
        if (row.type === "layer" && row.open) {
          e.preventDefault();
          return toggleOpen(row.node.layer.id);
        }
        return go(parentRow());
      case "Enter":
      case " ":
        e.preventDefault();
        if (row.type === "layer" && editing) onActive(row.node.layer.id);
        else if (row.type === "layer") toggleOpen(row.node.layer.id);
        else if (row.type === "feature")
          pickFeature(row.feature.id, { shift: e.shiftKey, add: e.ctrlKey || e.metaKey });
        else if (row.type === "image" && editing) props.onPlace?.(row.image.id);
        else if (row.type === "more") setShowAll((s) => new Set(s).add(row.layer));
        return;
      case "F2":
        if (row.type === "layer" && editing) {
          e.preventDefault();
          setRenaming(row.node.layer.id);
        }
        if (row.type === "image" && editing) {
          e.preventDefault();
          setRenaming(row.image.id);
        }
        return;
    }
  }

  // ---- Dragging ----------------------------------------------------------------------------

  const [drag, setDrag] = useState<{ what: Dragged; label: string; x: number; y: number } | null>(
    null,
  );
  const [drop, setDropState] = useState<{ key: string; drop: Drop } | null>(null);
  const press = useRef<{
    what: Dragged;
    label: string;
    x: number;
    y: number;
    moved: boolean;
    scroller: HTMLElement | null;
    /** The listeners on the window while the press lasts. */
    off: () => void;
  } | null>(null);
  /** A drag just ended: the click that follows it is not a click. */
  const dragged = useRef(false);
  const dropRef = useRef(drop);
  dropRef.current = drop;
  const mapRef = useRef(map);
  mapRef.current = map;

  function startPress(e: ReactPointerEvent, row: Row, fromHandle: boolean) {
    if (!editing || e.button !== 0 || renaming || outside(e)) return;
    if (!fromHandle) {
      // On touch only the handle drags, so the list still scrolls under a finger.
      if (e.pointerType !== "mouse") return;
      if ((e.target as Element).closest("button, input, select, label")) return;
    }
    let what: Dragged;
    let label: string;
    if (row.type === "layer") {
      what = { kind: "layer", id: row.node.layer.id };
      label = row.node.layer.name;
    } else if (row.type === "feature") {
      const ids = picked.has(row.feature.id)
        ? rows.filter((r) => r.type === "feature" && picked.has(r.feature.id)).map((r) => r.key)
        : [row.key];
      what = { kind: "features", ids: ids.map((k) => k.slice(2)) };
      label = ids.length > 1 ? `${ids.length} features` : nameOf(row.feature);
    } else if (row.type === "group") {
      what = { kind: "group", id: row.group.id };
      label = groupName(row.group);
    } else if (row.type === "image") {
      what = { kind: "image", id: row.image.id };
      label = row.image.name;
    } else return;
    if (fromHandle) e.preventDefault();
    press.current?.off();
    // The listeners read the page through refs, so the ones added now stay right.
    const move = (ev: PointerEvent) => onMove(ev);
    const up = () => onUp();
    const cancel = () => endDrag();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    press.current = {
      what,
      label,
      x: e.clientX,
      y: e.clientY,
      moved: false,
      scroller: scrollerOf(tree.current),
      off: () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
      },
    };
  }

  function onMove(e: PointerEvent) {
    const p = press.current;
    if (!p) return;
    if (!p.moved) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_START) return;
      p.moved = true;
    }
    e.preventDefault();
    setDrag({ what: p.what, label: p.label, x: e.clientX, y: e.clientY });
    // Near the top or bottom of the list, it scrolls.
    const box = p.scroller?.getBoundingClientRect();
    if (p.scroller && box) {
      if (e.clientY < box.top + 28) p.scroller.scrollTop -= 12;
      else if (e.clientY > box.bottom - 28) p.scroller.scrollTop += 12;
    }
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-key]");
    const key = el && tree.current?.contains(el) ? el.dataset["key"] : undefined;
    const row = key ? rowsRef.current.find((r) => r.key === key) : undefined;
    if (!el || !row) return setDropState(null);
    const rect = el.getBoundingClientRect();
    const found = dropFor(mapRef.current, p.what, row, (e.clientY - rect.top) / rect.height);
    setDropState(found ? { key: row.key, drop: found } : null);
  }

  function endDrag() {
    press.current?.off();
    press.current = null;
    setDrag(null);
    setDropState(null);
  }
  function onUp() {
    const p = press.current;
    const target = dropRef.current;
    if (p?.moved) {
      dragged.current = true;
      window.setTimeout(() => (dragged.current = false), 0);
      if (target) {
        const next = applyDrop(mapRef.current, target.drop);
        if (next !== mapRef.current) onChangeRef.current(next);
        if (target.drop.kind === "layer" && target.drop.parent) {
          const into = target.drop.parent;
          setCollapsed((c) => remove(c, [into]));
        }
      }
    }
    endDrag();
  }
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => () => press.current?.off(), []);

  // ---- Drawing ------------------------------------------------------------------------------

  const firstKey = rows[0]?.key ?? null;
  const tabKey = focusKey && rows.some((r) => r.key === focusKey) ? focusKey : firstKey;

  const pointed = usePointed<string>(props.onPoint);
  const lights = (row: Row) =>
    row.type === "feature"
      ? pointed.row(row.feature.id)
      : row.type === "group"
        ? pointed.row(row.group.id)
        : null;

  const rowProps = (row: Row, at: number, label: string) => ({
    "data-key": row.key,
    role: "treeitem",
    "aria-level": row.depth + 1,
    "aria-label": label,
    tabIndex: row.key === tabKey ? 0 : -1,
    onFocus: (e: React.FocusEvent) => {
      if (e.target !== e.currentTarget) return;
      setFocusKey(row.key);
      lights(row)?.onFocus(e);
    },
    onBlur: pointed.leave,
    onPointerEnter: lights(row)?.onPointerEnter,
    onPointerLeave: pointed.leave,
    onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => onRowKey(e, row, at),
    onPointerDown: (e: ReactPointerEvent) => startPress(e, row, false),
    style: { "--depth": row.depth } as React.CSSProperties,
  });
  const dropClass = (row: Row) => (drop?.key === row.key ? ` drop-${drop.drop.show}` : "");
  const grip = (row: Row) =>
    editing && (
      <span
        className="lt-grip"
        aria-hidden="true"
        onPointerDown={(e) => {
          e.stopPropagation();
          startPress(e, row, true);
        }}
      >
        <Icon icon={GripVertical} size="sm" />
      </span>
    );

  return (
    <div className="layer-tree">
      <div className="lt-head">
        <h3 id="layers-heading">Layers</h3>
        {editing && (
          <IconButton
            label="Add a layer"
            icon={Plus}
            size="sm"
            className="plain"
            onClick={() => newLayer(null)}
          />
        )}
      </div>
      <div
        ref={tree}
        className={`lt-rows${drag ? " is-dragging" : ""}`}
        role="tree"
        aria-labelledby="layers-heading"
        aria-multiselectable="true"
      >
        {rows.map((row, at) => {
          if (row.type === "more") {
            return (
              <div
                key={row.key}
                {...rowProps(row, at, `${row.rest} more`)}
                className="lt-row lt-more"
              >
                <button
                  type="button"
                  className="quiet"
                  tabIndex={-1}
                  onClick={() => setShowAll((s) => new Set(s).add(row.layer))}
                >
                  Show {row.rest} more
                </button>
              </div>
            );
          }
          if (row.type === "image") {
            const image = row.image;
            const shown = props.shownImages?.has(image.id) ?? image.visible;
            const within = shown && image.layer != null && hiddenNow.has(image.layer);
            const isPlacing = editing && props.placing === image.id;
            const imageLockedHere = image.locked === true;
            const imageLockedWithin =
              !imageLockedHere && image.layer != null && locked.has(image.layer);
            const actions = editing ? imageActions(image) : [];
            const rowEl = (
              <div
                {...rowProps(row, at, image.name)}
                aria-selected={isPlacing}
                className={`lt-row lt-image${isPlacing ? " is-picked" : ""}${!shown || within ? " is-off" : ""}${imageLockedHere || imageLockedWithin ? " is-locked" : ""}${dropClass(row)}`}
                onClick={(e) => {
                  if (dragged.current || outside(e)) return;
                  if ((e.target as Element).closest("button, input")) return;
                  if (editing && !imageLockedHere) props.onPlace?.(image.id);
                }}
                onDoubleClick={(e) => {
                  if (editing && !outside(e) && (e.target as Element).closest(".lt-name")) {
                    setRenaming(image.id);
                  }
                }}
              >
                {grip(row)}
                {image.heat ? (
                  <span
                    className="lt-thumb lt-paint"
                    style={{ background: rampCss(image.heat) }}
                    aria-hidden="true"
                  />
                ) : image.paint ? (
                  <span
                    className="lt-thumb lt-paint"
                    style={{ background: paintSwatch(image.paint) }}
                    aria-hidden="true"
                  />
                ) : (
                  <img className="lt-thumb" src={imageUrl(image.path, 320)} alt="" loading="lazy" />
                )}
                {renaming === image.id ? (
                  <RenameBox
                    name={image.name}
                    label="Image name"
                    onDone={(n) => renameImage(image.id, n)}
                    onCancel={() => {
                      setRenaming(null);
                      focusRow(row.key);
                    }}
                  />
                ) : (
                  <span className="lt-name" title={image.name}>
                    {image.name}
                  </span>
                )}
                <IconButton
                  label={shown ? `Hide ${image.name}` : `Show ${image.name}`}
                  icon={!shown || within ? EyeOff : Eye}
                  size="sm"
                  className={`plain lt-eye${!shown ? " is-on" : ""}`}
                  onClick={() => props.onShownImages?.((s) => toggle(s, image.id))}
                />
                {editing && (
                  <>
                    <LockButton
                      name={image.name}
                      on={imageLockedHere}
                      within={imageLockedWithin}
                      onClick={() => lockImage(image, !imageLockedHere)}
                    />
                    <IconButton
                      label={
                        image.paint
                          ? `Paint of ${image.name}`
                          : image.heat
                            ? `Heat map of ${image.name}`
                            : `Look of ${image.name}`
                      }
                      icon={Palette}
                      size="sm"
                      tabIndex={-1}
                      className="plain lt-extra"
                      onClick={() => props.onLook?.(image.id)}
                    />
                    <IconButton
                      label={`Take ${image.name} off the map`}
                      icon={Trash2}
                      size="sm"
                      tabIndex={-1}
                      className="plain lt-extra"
                      disabled={actions.at(-1)?.disabled ?? false}
                      {...(actions.at(-1)?.reason
                        ? { disabledReason: actions.at(-1)!.reason! }
                        : {})}
                      onClick={() => props.onRemoveImage?.(image.id)}
                    />
                    <Menu label={`More for ${image.name}`} className="plain row-more lt-menu">
                      <MenuItems actions={actions} />
                    </Menu>
                  </>
                )}
              </div>
            );
            return editing ? (
              <ContextMenu
                key={row.key}
                onCloseAutoFocus={(e) => e.preventDefault()}
                items={<ContextItems actions={actions} />}
              >
                {rowEl}
              </ContextMenu>
            ) : (
              <Fragment key={row.key}>{rowEl}</Fragment>
            );
          }
          if (row.type === "feature") {
            const f = row.feature;
            const name = nameOf(f);
            const off = hidden.has(f.id);
            const within =
              !off && (hiddenNow.has(f.layer) || (f.group != null && hidden.has(f.group)));
            const isPicked = picked.has(f.id) || f.id === selected;
            const lockedHere = f.locked === true;
            const lockedWithin =
              !lockedHere &&
              (locked.has(f.layer) ||
                (f.group != null &&
                  map.groups?.some((g) => g.id === f.group && g.locked) === true));
            const withMenu = editing && props.featureMenu !== undefined;
            const lined = f.kind === "path" || f.kind === "zone";
            const featureEl = (
              <div
                key={row.key}
                {...rowProps(row, at, name)}
                aria-selected={isPicked}
                className={`lt-row lt-feature${isPicked ? " is-picked" : ""}${off || within ? " is-off" : ""}${lockedHere || lockedWithin ? " is-locked" : ""}${dropClass(row)}`}
                onClick={(e) => {
                  if (dragged.current || outside(e)) return;
                  if ((e.target as Element).closest("button, input")) return;
                  pickFeature(f.id, { shift: e.shiftKey, add: e.ctrlKey || e.metaKey });
                }}
                onDoubleClick={(e) => {
                  if (withMenu && !outside(e) && (e.target as Element).closest(".lt-name")) {
                    setRenaming(f.id);
                  }
                }}
              >
                {grip(row)}
                <Icon icon={KIND_ICONS[f.kind] ?? Shapes} size="sm" className="lt-kind" />
                {renaming === f.id ? (
                  <RenameBox
                    name={name === kindName(f.kind as string) && !f.label ? "" : name}
                    label="Feature name"
                    onDone={(n) => renameFeature(f, n)}
                    onCancel={() => {
                      setRenaming(null);
                      focusRow(row.key);
                    }}
                  />
                ) : (
                  <span className="lt-name" title={name}>
                    {name}
                  </span>
                )}
                <IconButton
                  label={off ? `Show ${name}` : `Hide ${name}`}
                  icon={off || within ? EyeOff : Eye}
                  size="sm"
                  className={`plain lt-eye${off ? " is-on" : ""}`}
                  onClick={() => setHiddenOf(together(f.id), !off)}
                />
                {withMenu && (
                  <>
                    <LockButton
                      name={name}
                      on={lockedHere}
                      within={lockedWithin}
                      onClick={() => setLockedOf(together(f.id), !lockedHere)}
                    />
                    {lined ? (
                      <Menu
                        label={`Style of ${name}`}
                        icon={Palette}
                        className="plain lt-extra lt-menu"
                      >
                        <Later
                          get={() =>
                            featureMenuOf(f).find((a) => a.icon === Palette && a.sub)?.sub ?? []
                          }
                        />
                      </Menu>
                    ) : (
                      <IconButton
                        label={`Edit ${name}`}
                        icon={Pencil}
                        size="sm"
                        tabIndex={-1}
                        className="plain lt-extra"
                        onClick={() => props.featureMenu?.(f)?.showInBar(f)}
                      />
                    )}
                    <IconButton
                      label={`Delete ${name}`}
                      icon={Trash2}
                      size="sm"
                      tabIndex={-1}
                      className="plain lt-extra"
                      onClick={() => deleteItems(together(f.id))}
                    />
                    <Menu label={`More for ${name}`} className="plain row-more lt-menu">
                      <Later get={() => featureMenuOf(f)} />
                    </Menu>
                  </>
                )}
              </div>
            );
            return withMenu ? (
              <ContextMenu
                key={row.key}
                onCloseAutoFocus={(e) => e.preventDefault()}
                items={<Later get={() => featureMenuOf(f)} context />}
              >
                {featureEl}
              </ContextMenu>
            ) : (
              featureEl
            );
          }
          if (row.type === "group") {
            const g = row.group;
            const name = groupName(g);
            const off = hidden.has(g.id);
            const within = !off && hiddenNow.has(g.layer);
            const isPicked = picked.has(g.id) || g.id === selected;
            const lockedHere = g.locked === true;
            const actions = editing ? groupActions(g) : [];
            const rowEl = (
              <div
                {...rowProps(row, at, name)}
                aria-expanded={row.open}
                aria-selected={isPicked}
                className={`lt-row lt-group${isPicked ? " is-picked" : ""}${off || within ? " is-off" : ""}${lockedHere || locked.has(g.layer) ? " is-locked" : ""}${dropClass(row)}`}
                onClick={(e) => {
                  if (dragged.current || outside(e)) return;
                  if ((e.target as Element).closest("button, input")) return;
                  pickFeature(g.id, { shift: e.shiftKey, add: e.ctrlKey || e.metaKey });
                }}
                onDoubleClick={(e) => {
                  if (editing && !outside(e) && (e.target as Element).closest(".lt-name")) {
                    setRenaming(g.id);
                  }
                }}
              >
                {grip(row)}
                <IconButton
                  label={row.open ? `Collapse ${name}` : `Expand ${name}`}
                  icon={ChevronRight}
                  size="sm"
                  tabIndex={-1}
                  className={`plain lt-twist${row.open ? " is-open" : ""}`}
                  onClick={() => toggleOpen(g.id)}
                />
                <Icon icon={GroupIcon} size="sm" className="lt-kind lt-group-icon" />
                {renaming === g.id ? (
                  <RenameBox
                    name={g.label ?? ""}
                    label="Group name"
                    onDone={(n) => renameGroup(g.id, n)}
                    onCancel={() => {
                      setRenaming(null);
                      focusRow(row.key);
                    }}
                  />
                ) : (
                  <span className="lt-name" title={name}>
                    {name}
                  </span>
                )}
                <span className="lt-count" title={`${row.count} members`}>
                  {row.count}
                </span>
                {editing && (
                  <IconButton
                    label={lockedHere ? `Unlock ${name}` : `Lock ${name}`}
                    icon={lockedHere ? Lock : LockOpen}
                    size="sm"
                    className={`plain lt-lock${lockedHere ? " is-on" : ""}`}
                    aria-pressed={lockedHere}
                    onClick={() => setLockedOf(together(g.id), !lockedHere)}
                  />
                )}
                <IconButton
                  label={off ? `Show ${name}` : `Hide ${name}`}
                  icon={off || within ? EyeOff : Eye}
                  size="sm"
                  className={`plain lt-eye${off ? " is-on" : ""}`}
                  onClick={() => setHiddenOf(together(g.id), !off)}
                />
                {editing && (
                  <>
                    <IconButton
                      label={`Delete ${name} with its members`}
                      icon={Trash2}
                      size="sm"
                      tabIndex={-1}
                      className="plain lt-extra"
                      onClick={() =>
                        picked.has(g.id) && picked.size > 1
                          ? deleteItems(together(g.id))
                          : props.onDeleteGroup?.(g.id)
                      }
                    />
                    <Menu label={`More for ${name}`} className="plain row-more lt-menu">
                      <MenuItems actions={actions} />
                    </Menu>
                  </>
                )}
              </div>
            );
            return editing ? (
              <ContextMenu
                key={row.key}
                onCloseAutoFocus={(e) => e.preventDefault()}
                items={<ContextItems actions={actions} />}
              >
                {rowEl}
              </ContextMenu>
            ) : (
              <Fragment key={row.key}>{rowEl}</Fragment>
            );
          }
          const { layer, children } = row.node;
          const id = layer.id;
          const hasInside = row.count > 0 || children > 0;
          const off = hidden.has(id);
          const within = !off && hiddenNow.has(id);
          const lockedHere = layer.locked === true;
          const lockedWithin = !lockedHere && locked.has(id);
          const current = editing && id === activeLayer;
          const actions = editing ? actionsFor(layer) : [];
          const rowEl = (
            <div
              {...rowProps(row, at, layer.name)}
              aria-expanded={hasInside ? row.open : undefined}
              aria-selected={current}
              aria-current={current ? "true" : undefined}
              className={`lt-row lt-layer${current ? " is-current" : ""}${off || within ? " is-off" : ""}${dropClass(row)}`}
              onClick={(e) => {
                if (dragged.current || outside(e)) return;
                if ((e.target as Element).closest("button, input")) return;
                if (editing) onActive(id);
                else if (hasInside) toggleOpen(id);
              }}
              onDoubleClick={(e) => {
                if (editing && !outside(e) && (e.target as Element).closest(".lt-name")) {
                  setRenaming(id);
                }
              }}
            >
              {grip(row)}
              {hasInside ? (
                <IconButton
                  label={row.open ? `Collapse ${layer.name}` : `Expand ${layer.name}`}
                  icon={ChevronRight}
                  size="sm"
                  tabIndex={-1}
                  className={`plain lt-twist${row.open ? " is-open" : ""}`}
                  onClick={() => toggleOpen(id)}
                />
              ) : (
                <span className="lt-twist-space" />
              )}
              {editing ? (
                <input
                  type="color"
                  className="lt-swatch"
                  aria-label={`Colour of ${layer.name}`}
                  title={`Colour of ${layer.name}`}
                  tabIndex={-1}
                  value={layer.color}
                  onChange={(e) => change(setLayer(map, id, { color: e.target.value }))}
                />
              ) : (
                <span className="lt-swatch" style={{ background: layer.color }} />
              )}
              {renaming === id ? (
                <RenameBox
                  name={layer.name}
                  onDone={(name) => rename(id, name)}
                  onCancel={() => {
                    setRenaming(null);
                    focusRow(row.key);
                  }}
                />
              ) : (
                <span className="lt-name" title={layer.name}>
                  {layer.name}
                  {layer.name === "Biomes" &&
                    layer.parent == null &&
                    map.layers[featuresStart(map)]?.id === id && (
                      <em className="lt-note"> drawn under the rest</em>
                    )}
                </span>
              )}
              <span
                className="lt-count"
                title={`${row.count} ${row.count === 1 ? "feature" : "features"}`}
              >
                {row.count}
              </span>
              <IconButton
                label={off ? `Show ${layer.name}` : `Hide ${layer.name}`}
                icon={off || within ? EyeOff : Eye}
                size="sm"
                className={`plain lt-eye${off ? " is-on" : ""}`}
                onClick={() => toggleHidden(id)}
              />
              {editing && (
                <>
                  <IconButton
                    label={lockedHere ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
                    icon={lockedHere || lockedWithin ? Lock : LockOpen}
                    size="sm"
                    className={`plain lt-lock${lockedHere ? " is-on" : ""}${lockedWithin ? " is-within" : ""}`}
                    aria-pressed={lockedHere}
                    onClick={() => change(setLayer(map, id, { locked: !lockedHere }))}
                  />
                  <IconButton
                    label={`Properties of ${layer.name}`}
                    icon={Settings2}
                    size="sm"
                    tabIndex={-1}
                    className="plain lt-extra"
                    onClick={() => setOpen({ kind: "properties", id })}
                  />
                  <IconButton
                    label={`Delete ${layer.name}`}
                    icon={Trash2}
                    size="sm"
                    tabIndex={-1}
                    className="plain lt-extra"
                    disabled={map.layers.length === 1}
                    disabledReason="A map keeps at least one layer"
                    onClick={() => deleteLayer(id)}
                  />
                  <Menu label={`More for ${layer.name}`} className="plain row-more lt-menu">
                    <MenuItems actions={actions} />
                  </Menu>
                </>
              )}
            </div>
          );
          return editing ? (
            <ContextMenu
              key={row.key}
              // The focus stays where an item put it, such as in the name being typed.
              onCloseAutoFocus={(e) => e.preventDefault()}
              items={<ContextItems actions={actions} />}
            >
              {rowEl}
            </ContextMenu>
          ) : (
            <Fragment key={row.key}>{rowEl}</Fragment>
          );
        })}
      </div>
      {drag &&
        createPortal(
          <div className="lt-ghost" style={{ left: drag.x + 12, top: drag.y + 8 }}>
            {drag.label}
          </div>,
          document.body,
        )}
      {open?.kind === "properties" &&
        overPage(
          <LayerProperties
            map={map}
            id={open.id}
            onClose={() => setOpen(null)}
            onSave={(next) => {
              change(next);
              setOpen(null);
            }}
          />,
        )}
      {open?.kind === "delete" &&
        overPage(
          <DeleteLayer
            map={map}
            id={open.id}
            count={byLayer.get(open.id)?.length ?? 0}
            onClose={() => setOpen(null)}
            onDelete={(to) => {
              finishDelete(open.id, to);
              setOpen(null);
            }}
          />,
        )}
      {open?.kind === "into" &&
        overPage(
          <MoveInto
            map={map}
            id={open.id}
            onClose={() => setOpen(null)}
            onMove={(parent) => {
              change({ ...map, layers: moveLayer(map.layers, open.id, parent) });
              setCollapsed((c) => remove(c, [parent]));
              setOpen(null);
            }}
          />,
        )}
    </div>
  );
}

/**
 * The event came from a menu drawn elsewhere on the page but inside the row in React, whose
 * events still pass through the row: a row does nothing with those.
 */
const outside = (e: { target: EventTarget; currentTarget: EventTarget }) =>
  !(e.currentTarget as Node).contains(e.target as Node);

/** A dialog over the whole page, outside the side bar and its styles. */
const overPage = (node: ReactNode) => createPortal(node, document.body);

const remove = (set: Set<string>, ids: string[]) => {
  const next = new Set(set);
  for (const id of ids) next.delete(id);
  return next;
};

/** The nearest box around the list that scrolls, for scrolling while dragging. */
function scrollerOf(el: HTMLElement | null): HTMLElement | null {
  for (let at = el?.parentElement ?? null; at; at = at.parentElement) {
    const overflow = getComputedStyle(at).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && at.scrollHeight > at.clientHeight) {
      return at;
    }
  }
  return null;
}

/** A row's lock (stage 60): engaged, or greyed when its layer or group locks it. */
function LockButton({
  name,
  on,
  within,
  onClick,
}: {
  name: string;
  on: boolean;
  within: boolean;
  onClick: () => void;
}) {
  return (
    <IconButton
      label={on ? `Unlock ${name}` : `Lock ${name}`}
      icon={on || within ? Lock : LockOpen}
      size="sm"
      className={`plain lt-lock${on ? " is-on" : ""}${within ? " is-within" : ""}`}
      aria-pressed={on}
      onClick={onClick}
    />
  );
}

/**
 * A menu's items, worked out only when the menu opens: a feature's menu reads much of the map,
 * which a long list of rows should not do for every row each time it is drawn.
 */
function Later({ get, context = false }: { get: () => Action[]; context?: boolean }) {
  const actions = get();
  return context ? <ContextItems actions={actions} /> : <MenuItems actions={actions} />;
}

/** The name of a layer, typed in place: Enter or leaving keeps it, Escape puts it back. */
function RenameBox({
  name,
  onDone,
  onCancel,
  label = "Layer name",
}: {
  name: string;
  onDone: (name: string) => void;
  onCancel: () => void;
  label?: string;
}) {
  const [text, setText] = useState(name);
  const box = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  useEffect(() => {
    // After the menu that asked for it has closed, which would otherwise take the focus back.
    const wait = window.setTimeout(() => {
      box.current?.focus();
      box.current?.select();
    }, 0);
    return () => window.clearTimeout(wait);
  }, []);
  const finish = (keep: boolean) => {
    if (finished.current) return;
    finished.current = true;
    if (keep) onDone(text);
    else onCancel();
  };
  return (
    <input
      ref={box}
      type="text"
      className="lt-rename"
      aria-label={label}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          finish(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
    />
  );
}

/** The layers a layer may be moved into: not itself, not what is inside it. */
function intoChoices(layers: readonly MapLayer[], id: string) {
  const within = layersWithin(layers, id);
  const parent = layers.find((l) => l.id === id)?.parent ?? null;
  return layerTree(layers).filter(
    (n) => n.layer.id !== id && !within.has(n.layer.id) && n.layer.id !== parent,
  );
}

/** A layer's name, set in from the left by how deep it is, for a list of choices. */
const indented = (name: string, depth: number) => `${" ".repeat(depth)}${name}`;

/** A layer's settings: its name, colour, where it is, whether it opens shown, and its lock. */
function LayerProperties({
  map,
  id,
  onClose,
  onSave,
}: {
  map: MapFile;
  id: string;
  onClose: () => void;
  onSave: (next: MapFile) => void;
}) {
  const layer = map.layers.find((l) => l.id === id)!;
  const [name, setName] = useState(layer.name);
  const [color, setColor] = useState(layer.color);
  const [visible, setVisible] = useState(layer.visible);
  const [lockedHere, setLocked] = useState(layer.locked === true);
  const [parent, setParent] = useState(layer.parent ?? "");
  const within = layersWithin(map.layers, id);
  const places = layerTree(map.layers).filter((n) => n.layer.id !== id && !within.has(n.layer.id));
  return (
    <DialogFrame
      title={`Properties of ${layer.name}`}
      className="layer-properties"
      onCancel={onClose}
      onSubmit={() => {
        let next = setLayer(map, id, {
          name: name.trim() || layer.name,
          color,
          visible,
          locked: lockedHere,
        });
        if ((layer.parent ?? "") !== parent) {
          next = { ...next, layers: moveLayer(next.layers, id, parent || null) };
        }
        onSave(next);
      }}
    >
      <label className="dialog-field">
        <span>Name</span>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="dialog-field lt-colour-field">
        <span>Colour</span>
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
      </label>
      <label className="dialog-field">
        <span>Inside</span>
        <select value={parent} onChange={(e) => setParent(e.target.value)}>
          <option value="">Nothing: the top level</option>
          {places.map((n) => (
            <option key={n.layer.id} value={n.layer.id}>
              {indented(n.layer.name, n.depth)}
            </option>
          ))}
        </select>
      </label>
      <label className="lt-check">
        <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
        Shown when the map opens
      </label>
      <label className="lt-check">
        <input type="checkbox" checked={lockedHere} onChange={(e) => setLocked(e.target.checked)} />
        Locked: its features cannot be picked on the map
      </label>
      <p className="dialog-actions">
        <button type="button" className="quiet" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Save
        </button>
      </p>
    </DialogFrame>
  );
}

/** Deleting a layer that holds features: move them to another layer, or delete them too. */
function DeleteLayer({
  map,
  id,
  count,
  onClose,
  onDelete,
}: {
  map: MapFile;
  id: string;
  count: number;
  onClose: () => void;
  onDelete: (to: string | null) => void;
}) {
  const layer = map.layers.find((l) => l.id === id)!;
  const [how, setHow] = useState<"move" | "delete">("move");
  const [to, setTo] = useState(heirOf(map.layers, id) ?? "");
  const places = layerTree(map.layers).filter((n) => n.layer.id !== id);
  const subs = map.layers.some((l) => l.parent === id);
  const features = count === 1 ? "1 feature" : `${count} features`;
  return (
    <DialogFrame
      title={`Delete ${layer.name}?`}
      body={`It holds ${features}.${subs ? " Its sublayers stay, in its place." : ""}`}
      onCancel={onClose}
      onSubmit={() => onDelete(how === "move" ? to : null)}
    >
      <fieldset className="lt-delete-choice">
        <legend className="sr-only">What happens to its features</legend>
        <label className="lt-check">
          <input type="radio" checked={how === "move"} onChange={() => setHow("move")} />
          Move them to
          <select
            aria-label="The layer they move to"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setHow("move");
            }}
          >
            {places.map((n) => (
              <option key={n.layer.id} value={n.layer.id}>
                {indented(n.layer.name, n.depth)}
              </option>
            ))}
          </select>
        </label>
        <label className="lt-check">
          <input type="radio" checked={how === "delete"} onChange={() => setHow("delete")} />
          Delete them too
        </label>
      </fieldset>
      <p className="dialog-actions">
        <button type="button" className="quiet" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="primary danger-solid">
          Delete the layer
        </button>
      </p>
    </DialogFrame>
  );
}

/** "Move into…": the layer to put this one inside, without dragging. */
function MoveInto({
  map,
  id,
  onClose,
  onMove,
}: {
  map: MapFile;
  id: string;
  onClose: () => void;
  onMove: (parent: string) => void;
}) {
  const layer = map.layers.find((l) => l.id === id)!;
  const choices = intoChoices(map.layers, id);
  const [to, setTo] = useState(choices[0]?.layer.id ?? "");
  return (
    <DialogFrame
      title={`Move ${layer.name} into…`}
      onCancel={onClose}
      onSubmit={() => to && onMove(to)}
    >
      <label className="dialog-field">
        <span>The layer to put it in</span>
        <select value={to} onChange={(e) => setTo(e.target.value)}>
          {choices.map((n) => (
            <option key={n.layer.id} value={n.layer.id}>
              {indented(n.layer.name, n.depth)}
            </option>
          ))}
        </select>
      </label>
      <p className="dialog-actions">
        <button type="button" className="quiet" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Move
        </button>
      </p>
    </DialogFrame>
  );
}
