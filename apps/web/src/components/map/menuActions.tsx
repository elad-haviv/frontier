import { isLined, type MapFeature } from "@frontier/schema";
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Combine,
  Copy,
  Eye,
  EyeOff,
  GitBranch,
  Layers,
  Lock,
  LockOpen,
  type LucideIcon,
  Palette,
  Pencil,
  Scissors,
  Slash,
  Spline,
  SquareDashedMousePointer,
  Trash2,
  TextCursorInput,
} from "lucide-react";
import { Fragment } from "react";
import { displayKey, shortcutText } from "../../keys.ts";
import { styleOf, stylesFor } from "../../map/mapStyles.ts";
import type { LikeHow } from "../../map/pickMany.ts";
import { ContextMenuItem, ContextMenuSeparator, ContextMenuSub } from "../ui/ContextMenu.tsx";
import { MenuItem, MenuSeparator, MenuSub } from "../ui/Menu.tsx";
import type { MapMenu } from "./MapContextMenu.tsx";
import { ZONE_OP_ICONS } from "./ZoneOpIcon.tsx";

/**
 * One item of a menu as data, so that the same list is drawn as a right-click menu and as a "⋯"
 * menu (stage 60): the map's right-click on a feature and its row in the Layers tab offer the
 * same actions, and cannot drift apart.
 */
export interface MenuAction {
  label: string;
  icon?: LucideIcon | undefined;
  run?: () => void;
  keys?: string | undefined;
  danger?: boolean;
  disabled?: boolean;
  reason?: string | undefined;
  /** A line goes above it. */
  apart?: boolean;
  /** It opens a further menu of these. */
  sub?: MenuAction[];
}

/** The words of each way of "Select all like this". */
const LIKE_WORDS: Record<LikeHow, string> = {
  kind: "Same kind",
  layer: "Same layer",
  style: "Same style",
  type: "Same type",
};

/** The shortcut that locks or unlocks what is focused in the Layers tab. */
export const LOCK_KEYS = "Mod-l";
/** The shortcut that hides or shows what is focused in the Layers tab. */
export const HIDE_KEYS = "h";

/**
 * What a feature offers while editing: on the map's right-click (`where: "map"`) and in its row's
 * menus in the Layers tab (`"row"`). A row adds Rename, and leaves out Branch, which needs the
 * place on the path that was clicked.
 */
export function featureActions(
  menu: MapMenu,
  feature: MapFeature,
  where: "map" | "row",
  row: { rename?: () => void } = {},
): MenuAction[] {
  const curved = (feature as { curve?: string }).curve === "smooth";
  const lined = isLined(feature);
  const out: MenuAction[] = [
    { label: "Edit in the side bar", icon: Pencil, run: () => menu.showInBar(feature) },
  ];
  if (where === "row" && row.rename) {
    out.push({ label: "Rename", icon: TextCursorInput, keys: "F2", run: row.rename });
  }
  if (lined) {
    out.push({
      label: curved ? "Make it straight" : "Make it curved",
      icon: curved ? Slash : Spline,
      keys: shortcutText("map.curve"),
      run: () => menu.setCurve(feature, !curved),
    });
  }
  if (feature.kind === "path" && where === "map") {
    out.push({
      label: "Branch a path from here",
      icon: GitBranch,
      run: () => menu.branch(feature),
    });
  }
  if (lined) {
    const current = styleOf(feature, menu.styles)?.id ?? null;
    out.push({
      label: feature.kind === "path" ? "Path style" : "Zone style",
      icon: Palette,
      sub: [null, ...stylesFor(menu.styles, feature.kind)].map((style) => {
        const id = style?.id ?? null;
        return {
          label: style?.name ?? "None",
          disabled: id === current,
          reason: id ? "It has this style" : "It has no style",
          run: () => menu.setStyle(feature, id),
        };
      }),
    });
  }
  if (menu.zoneOps) {
    out.push({
      label: "Zone shapes",
      icon: Combine,
      sub: menu.zoneOps.map((z) => ({
        label: z.label,
        icon: ZONE_OP_ICONS[z.op],
        keys: z.keys,
        disabled: z.reason !== null,
        reason: z.reason ?? undefined,
        run: () => menu.runZoneOp(z.op),
      })),
    });
  }
  if (feature.kind === "zone") {
    out.push({
      label: "Split with a line",
      icon: Scissors,
      keys: shortcutText("map.split"),
      run: () => menu.split(feature),
    });
  }
  if (menu.detail && lined) {
    out.push({ label: "Detail…", icon: Spline, run: () => menu.detail!(feature) });
  }
  out.push(
    {
      label: "Select all like this",
      icon: SquareDashedMousePointer,
      sub: menu.likeWays.map((how) => ({
        label: LIKE_WORDS[how],
        run: () => menu.selectLike(feature, how),
      })),
    },
    {
      label: "Duplicate",
      icon: Copy,
      keys: shortcutText("map.duplicate"),
      run: () => menu.duplicate(feature),
    },
    {
      label: "Move to layer",
      icon: Layers,
      sub: menu.map.layers.map((layer) => ({
        label: layer.name,
        disabled: layer.id === feature.layer,
        reason: "It is in this layer",
        run: () => menu.moveToLayer(feature, layer.id),
      })),
    },
    {
      label: "Bring forward",
      icon: ArrowUpToLine,
      disabled: !menu.canMove.forward,
      reason: "It is already in front of its kind in its layer",
      run: () => menu.reorder(feature, 1),
    },
    {
      label: "Send back",
      icon: ArrowDownToLine,
      disabled: !menu.canMove.back,
      reason: "It is already behind its kind in its layer",
      run: () => menu.reorder(feature, -1),
    },
  );
  const hidden = menu.isHidden(feature);
  const locked = feature.locked === true;
  // The keys work with the row focused, so only the row's menu shows them.
  const keys = (spec: string) => (where === "row" ? displayKey(spec) : undefined);
  out.push(
    {
      label: hidden ? "Show" : "Hide",
      icon: hidden ? Eye : EyeOff,
      apart: true,
      keys: keys(HIDE_KEYS),
      run: () => menu.toggleHidden(feature),
    },
    {
      label: locked ? "Unlock" : "Lock",
      icon: locked ? LockOpen : Lock,
      keys: keys(LOCK_KEYS),
      run: () => menu.toggleLock(feature),
    },
    {
      label: "Delete",
      icon: Trash2,
      danger: true,
      keys: shortcutText("map.delete"),
      run: () => menu.remove(feature),
    },
  );
  return out;
}

/** The actions as a right-click menu's items. */
export function ContextItems({ actions }: { actions: MenuAction[] }) {
  return actions.map((a, i) => (
    <Fragment key={`${i}-${a.label}`}>
      {a.apart && i > 0 && <ContextMenuSeparator />}
      {a.sub ? (
        <ContextMenuSub label={a.label} {...(a.icon ? { icon: a.icon } : {})}>
          <ContextItems actions={a.sub} />
        </ContextMenuSub>
      ) : (
        <ContextMenuItem
          {...(a.icon ? { icon: a.icon } : {})}
          onSelect={() => a.run?.()}
          {...(a.keys ? { keys: a.keys } : {})}
          danger={a.danger ?? false}
          disabled={a.disabled ?? false}
          disabledReason={a.reason}
        >
          {a.label}
        </ContextMenuItem>
      )}
    </Fragment>
  ));
}

/** The actions as a "⋯" menu's items. */
export function MenuItems({ actions }: { actions: MenuAction[] }) {
  return actions.map((a, i) => (
    <Fragment key={`${i}-${a.label}`}>
      {a.apart && i > 0 && <MenuSeparator />}
      {a.sub ? (
        <MenuSub label={a.label} {...(a.icon ? { icon: a.icon } : {})}>
          <MenuItems actions={a.sub} />
        </MenuSub>
      ) : (
        <MenuItem
          {...(a.icon ? { icon: a.icon } : {})}
          onSelect={() => a.run?.()}
          {...(a.keys ? { keys: a.keys } : {})}
          danger={a.danger ?? false}
          disabled={a.disabled ?? false}
          disabledReason={a.reason}
        >
          {a.label}
        </MenuItem>
      )}
    </Fragment>
  ));
}
