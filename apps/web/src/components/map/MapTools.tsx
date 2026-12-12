import * as Dropdown from "@radix-ui/react-dropdown-menu";
import {
  type LucideIcon,
  CircleHelp,
  Ellipsis,
  Image,
  LayoutGrid,
  Leaf,
  LassoSelect,
  Map as MapIcon,
  MapPin,
  MousePointer2,
  Pentagon,
  PencilLine,
  Redo2,
  Route,
  Lasso,
  Ruler,
  SquareDashed,
  SquareDashedMousePointer,
  Scissors,
  Settings,
  Sparkles,
  Spline,
  Type,
  Undo2,
  WandSparkles,
} from "lucide-react";
import { type ButtonHTMLAttributes, forwardRef, type ReactNode } from "react";
import { shortcutText } from "../../keys.ts";
import type { Tool } from "../../map/tools.ts";
import type { DrawBy, DrawWay } from "../../map/drawBy.ts";
import { Icon } from "../ui/Icon.tsx";
import { HoldMenu } from "../ui/HoldMenu.tsx";
import { IconButton } from "../ui/IconButton.tsx";
import { MenuHeading, MenuItem, MenuLink, MenuSeparator } from "../ui/Menu.tsx";
import { Tip } from "../ui/Tip.tsx";
import "./MapTools.css";

interface ToolInfo {
  tool: Tool;
  label: string;
  icon: LucideIcon;
  shortcut: string;
  /** One line on what it does, in the Find & suggest list. */
  about?: string;
}

/** The drawing tools: the top of the rail, and the phone's bottom row (with Label in More). */
const DRAW: ToolInfo[] = [
  { tool: "select", label: "Select", icon: MousePointer2, shortcut: "map.select" },
  { tool: "marker", label: "Marker", icon: MapPin, shortcut: "map.marker" },
  { tool: "path", label: "Path", icon: Spline, shortcut: "map.path" },
  { tool: "zone", label: "Zone", icon: Pentagon, shortcut: "map.zone" },
  { tool: "label", label: "Label", icon: Type, shortcut: "map.label" },
];
/** Split with a line (stage 55): a line drawn across zones cuts them in two. */
const SPLIT: ToolInfo = {
  tool: "split",
  label: "Split with a line",
  icon: Scissors,
  shortcut: "map.split",
};
const MEASURE: ToolInfo = {
  tool: "measure",
  label: "Measure",
  icon: Ruler,
  shortcut: "map.measure",
};
/** The tools that read the picture or ask the AI: one button, and a list (stage 49). */
const FIND: ToolInfo[] = [
  {
    tool: "paths",
    label: "Find paths",
    icon: Route,
    shortcut: "map.paths",
    about: "Trace a road or river between two points",
  },
  {
    tool: "place",
    label: "Place with AI",
    icon: Sparkles,
    shortcut: "map.place",
    about: "Ask for towns, ruins or names to be placed for you",
  },
  {
    tool: "biomes",
    label: "Suggest biomes",
    icon: Leaf,
    shortcut: "map.biomes",
    about: "Colour the land by climate, from the terrain",
  },
];
const FIND_TOOLS = new Set<Tool>(FIND.map((t) => t.tool));
/**
 * The Magic wand (stage 71): the Find areas tool, moved from Find & suggest into the Zone
 * button's list, since what it makes is a zone.
 */
const WAND: ToolInfo = {
  tool: "find",
  label: "Magic wand",
  icon: WandSparkles,
  shortcut: "map.find",
  about: "Click an area of like colour in the picture to make it a zone",
};

/** Ways out for a tool that cannot be used now, shown under the list. */
export interface ToolWaysOut {
  /** Opens Layers, where a picture is added. */
  onAddPicture?: (() => void) | undefined;
  /** Shows the map laid flat, where Suggest biomes works. */
  onFlat?: (() => void) | undefined;
}

/**
 * The tools while editing (stage 49, docs/designs/stage-49-globe-map-tools.md). On a desktop, a
 * rail down the map's left edge: the drawing tools, Measure, one "Find & suggest" button whose
 * list holds the tools that read the picture or ask the AI, then Undo, Redo and the keys sheet.
 * On a phone, one row at the foot: Select, Marker, Path, Zone, More tools and Undo. A tool that
 * cannot be used now stays in the list, greyed, saying why.
 */
export function MapTools({
  tool,
  phone,
  schematic,
  placeReason,
  findReason,
  pathsReason,
  biomesReason = null,
  splitReason = null,
  waysOut = {},
  onTool,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onKeys,
  picking = false,
  onPicking,
  pickMode = "click",
  onPickMode,
  onSelectAll,
  drawBy,
  onDrawBy,
  magneticReason = null,
}: {
  tool: Tool;
  phone: boolean;
  schematic: boolean;
  /** Why Place with AI cannot be used, or null when it can. */
  placeReason: string | null;
  /** Why Find areas cannot be used, or null when it can. */
  findReason: string | null;
  /** Why Find paths cannot be used, or null when it can. */
  pathsReason: string | null;
  /** Why Suggest biomes cannot be used, or null when it can. */
  biomesReason?: string | null;
  /** Why Split with a line cannot be used, or null when it can. */
  splitReason?: string | null;
  waysOut?: ToolWaysOut;
  onTool: (tool: Tool) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** Opens the keyboard shortcuts. */
  onKeys: () => void;
  /** "Select several": each tap on the map picks, to group or delete them (on a phone). */
  picking?: boolean;
  onPicking?: (on: boolean) => void;
  /** How Select picks (stage 54): held down, the Select button lists the ways. */
  pickMode?: PickMode;
  onPickMode?: (mode: PickMode) => void;
  onSelectAll?: () => void;
  /**
   * How Path and Zone draw (stages 58, 71): held down, each button lists Points, Freehand and
   * Magnetic; Zone's list also holds the Magic wand.
   */
  drawBy?: DrawBy;
  onDrawBy?: (tool: "path" | "zone", way: DrawWay) => void;
  /** Why the magnetic lasso cannot be used, or null when it can. */
  magneticReason?: string | null;
}) {
  const reasons: Partial<Record<Tool, string | null>> = {
    find: findReason,
    paths: pathsReason,
    place: placeReason,
    biomes: biomesReason,
  };
  const toolButton = (t: ToolInfo, showLabel: boolean, why: string | null = null) => (
    <IconButton
      key={t.tool}
      label={t.label}
      icon={t.icon}
      shortcut={t.shortcut}
      showLabel={showLabel}
      tipSide={phone ? "top" : "right"}
      aria-pressed={tool === t.tool}
      {...(why ? { disabled: true, disabledReason: why } : {})}
      onClick={() => onTool(t.tool)}
    />
  );
  /** The Path and Zone buttons: held down, each lists its ways of drawing (stages 58, 71). */
  const drawButton = (t: ToolInfo, showLabel: boolean) =>
    drawBy && onDrawBy && (t.tool === "path" || t.tool === "zone") ? (
      <DrawButton
        key={t.tool}
        info={t}
        kind={t.tool}
        phone={phone}
        showLabel={showLabel}
        tool={tool}
        way={drawBy[t.tool]}
        magneticReason={magneticReason}
        wandReason={findReason}
        onTool={onTool}
        onWay={(w) => onDrawBy(t.tool as "path" | "zone", w)}
      />
    ) : (
      toolButton(t, showLabel)
    );
  /** The Find & suggest tools, each with its line and key, or why it cannot be used. */
  const findItems = (
    <>
      {FIND.map((t) => {
        const why = reasons[t.tool] ?? null;
        return (
          <MenuItem
            key={t.tool}
            icon={t.icon}
            disabled={why !== null}
            checked={tool === t.tool}
            textValue={t.label}
            keys={shortcutText(t.shortcut)}
            onSelect={() => onTool(t.tool)}
          >
            <span className="map-find-name">{t.label}</span>
            <span className="map-find-about">{why ? reasonText(why, t.label) : t.about}</span>
          </MenuItem>
        );
      })}
      {pathsReason && waysOut.onAddPicture && (
        <MenuItem icon={Image} onSelect={waysOut.onAddPicture}>
          Add a map picture in Layers
        </MenuItem>
      )}
      {placeReason && (
        <MenuLink to="/settings/ai/models" icon={Settings}>
          Choose an AI model in Settings
        </MenuLink>
      )}
      {biomesReason && waysOut.onFlat && (
        <MenuItem icon={MapIcon} onSelect={waysOut.onFlat}>
          Show the map laid flat
        </MenuItem>
      )}
    </>
  );
  const findActive = FIND.find((t) => t.tool === tool);

  if (phone) {
    const moreActive =
      tool === "label" || tool === "measure" || tool === "split"
        ? tool
        : (findActive?.tool ?? null);
    const moreInfo = [...DRAW, SPLIT, MEASURE, ...FIND].find((t) => t.tool === moreActive);
    return (
      <div className="map-tools is-phone" role="toolbar" aria-label="Map tools">
        {DRAW.filter((t) => t.tool !== "label").map((t) =>
          t.tool === "zone" || t.tool === "path" ? drawButton(t, true) : toolButton(t, true),
        )}
        <ToolList
          label="More tools"
          side="top"
          trigger={
            <RailButton
              label={moreInfo ? moreInfo.label : "More tools"}
              aria-label="More tools"
              icon={moreInfo?.icon ?? Ellipsis}
              pressed={moreInfo !== undefined}
              showLabel
            />
          }
        >
          {toolItem(DRAW[4]!, tool, onTool)}
          {toolItem(SPLIT, tool, onTool, splitReason)}
          {!schematic && toolItem(MEASURE, tool, onTool)}
          <MenuItem icon={Redo2} disabled={!canRedo} onSelect={onRedo}>
            Redo
          </MenuItem>
          {onPicking && (
            <MenuItem icon={LayoutGrid} checked={picking} onSelect={() => onPicking(!picking)}>
              Select several
            </MenuItem>
          )}
          <MenuSeparator />
          <MenuHeading>Find &amp; suggest</MenuHeading>
          {findItems}
        </ToolList>
        <IconButton
          label="Undo"
          icon={Undo2}
          shortcut="map.undo"
          showLabel
          disabled={!canUndo}
          disabledReason="Nothing to undo yet"
          onClick={onUndo}
        />
      </div>
    );
  }

  return (
    <div
      className="map-tools map-rail"
      role="toolbar"
      aria-label="Map tools"
      aria-orientation="vertical"
    >
      {DRAW.map((t) =>
        t.tool === "select" && onPickMode ? (
          <SelectButton
            key="select"
            info={t}
            pressed={tool === "select"}
            mode={pickMode}
            onSelect={() => onTool("select")}
            onMode={(m) => {
              onTool("select");
              onPickMode(m);
            }}
            onSelectAll={onSelectAll}
          />
        ) : t.tool === "zone" || t.tool === "path" ? (
          drawButton(t, false)
        ) : (
          toolButton(t, false)
        ),
      )}
      {toolButton(SPLIT, false, splitReason)}
      {!schematic && (
        <>
          <span className="map-rail-rule" aria-hidden="true" />
          {toolButton(MEASURE, false)}
        </>
      )}
      <span className="map-rail-rule" aria-hidden="true" />
      <ToolList
        label="Find & suggest"
        side="right"
        trigger={
          <RailButton
            label={findActive ? `Find & suggest: ${findActive.label}` : "Find & suggest"}
            aria-label="Find & suggest"
            icon={findActive?.icon ?? Sparkles}
            pressed={findActive !== undefined}
            more
          />
        }
      >
        {findItems}
      </ToolList>
      {onPicking && (
        <IconButton
          label="Select several"
          icon={LayoutGrid}
          tipSide="right"
          className="pick-several"
          aria-pressed={picking}
          onClick={() => onPicking(!picking)}
        />
      )}
      <span className="map-rail-gap" />
      <IconButton
        label="Undo"
        icon={Undo2}
        shortcut="map.undo"
        tipSide="right"
        disabled={!canUndo}
        disabledReason="Nothing to undo yet"
        onClick={onUndo}
      />
      <IconButton
        label="Redo"
        icon={Redo2}
        shortcut="map.redo"
        tipSide="right"
        disabled={!canRedo}
        disabledReason="Nothing to redo"
        onClick={onRedo}
      />
      <IconButton
        label="Keyboard shortcuts"
        icon={CircleHelp}
        shortcut="app.keys"
        tipSide="right"
        onClick={onKeys}
      />
    </div>
  );
}

/** Why a tool cannot be used, without its own name in front: "Works on flat maps for now". */
function reasonText(why: string, name: string): string {
  const rest = why.startsWith(`${name} `) ? why.slice(name.length + 1) : why;
  return rest[0]!.toUpperCase() + rest.slice(1);
}

/** Whether a tool is one of those in the Find & suggest list. */
export const isFindTool = (tool: Tool) => FIND_TOOLS.has(tool);

/** One tool as an item of a list, marked when it is the one in use. */
function toolItem(
  t: ToolInfo,
  tool: Tool,
  onTool: (tool: Tool) => void,
  why: string | null = null,
) {
  return (
    <MenuItem
      key={t.tool}
      icon={t.icon}
      disabled={why !== null}
      checked={tool === t.tool}
      keys={shortcutText(t.shortcut)}
      onSelect={() => onTool(t.tool)}
    >
      {t.label}
    </MenuItem>
  );
}

/** A list of tools that opens from a button of the rail or the phone's row. */
function ToolList({
  label,
  side,
  trigger,
  children,
}: {
  label: string;
  side: "right" | "top";
  trigger: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dropdown.Root>
      <Dropdown.Trigger asChild>{trigger}</Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content
          className={`ui-menu map-tool-list${side === "top" ? " is-sheet" : ""}`}
          side={side}
          align={side === "right" ? "start" : "center"}
          sideOffset={8}
          collisionPadding={8}
          aria-label={label}
        >
          {children}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

export type PickMode = "click" | "box" | "lasso";

const PICK_MODES: [PickMode, string, string, LucideIcon][] = [
  ["click", "Click", "Click picks one; Shift-drag draws a box", MousePointer2],
  ["box", "Box", "Drag a box: what is inside is picked", SquareDashed],
  ["lasso", "Lasso", "Drag a loop: what is inside is picked", Lasso],
];

/**
 * The rail's Select button: a click picks the tool; held down (or right-clicked, or ArrowDown)
 * it lists the ways Select picks, Click, Box and Lasso, as drawing programs do.
 */
function SelectButton({
  info,
  pressed,
  mode,
  onSelect,
  onMode,
  onSelectAll,
}: {
  info: ToolInfo;
  pressed: boolean;
  mode: PickMode;
  onSelect: () => void;
  onMode: (mode: PickMode) => void;
  onSelectAll?: (() => void) | undefined;
}) {
  return (
    <HoldMenu
      onPress={onSelect}
      items={
        <>
          <MenuHeading>Pick by</MenuHeading>
          {PICK_MODES.map(([m, label, about, icon]) => (
            <MenuItem
              key={m}
              icon={icon}
              checked={m === mode}
              textValue={label}
              onSelect={() => onMode(m)}
            >
              <span className="map-find-name">{label}</span>
              <span className="map-find-about">{about}</span>
            </MenuItem>
          ))}
          {onSelectAll && (
            <>
              <MenuSeparator />
              <MenuItem
                icon={SquareDashedMousePointer}
                keys={shortcutText("map.selectAll")}
                onSelect={onSelectAll}
              >
                Select all
              </MenuItem>
            </>
          )}
        </>
      }
    >
      <IconButton
        label={info.label}
        icon={info.icon}
        shortcut={info.shortcut}
        note="Hold for Box or Lasso"
        tipSide="right"
        className="has-more"
        aria-pressed={pressed}
      />
    </HoldMenu>
  );
}

/** The ways of drawing a path or zone (stages 58, 71), each with its icon and line. */
const WAYS: { way: DrawWay; label: string; icon: LucideIcon; path: string; zone: string }[] = [
  {
    way: "points",
    label: "Points",
    icon: Pentagon,
    path: "Click each point; double-click to finish",
    zone: "Click each corner; double-click to finish",
  },
  {
    way: "freehand",
    label: "Freehand",
    icon: PencilLine,
    path: "Hold and trace the line",
    zone: "Hold and trace round the area",
  },
  {
    way: "magnetic",
    label: "Magnetic",
    icon: LassoSelect,
    path: "Move along an edge in the picture; the line sticks to it",
    zone: "Move round an edge in the picture; the line sticks to it",
  },
];

/**
 * The Path or Zone button (stages 58, 71): a click picks the tool, drawing the way last chosen;
 * held down (or right-clicked, or ArrowDown) it lists the ways: Points, Freehand and Magnetic,
 * and for a zone the Magic wand. The button wears the icon of the way in use.
 */
function DrawButton({
  info,
  kind,
  phone,
  showLabel,
  tool,
  way,
  magneticReason,
  wandReason,
  onTool,
  onWay,
}: {
  info: ToolInfo;
  kind: "path" | "zone";
  phone: boolean;
  showLabel: boolean;
  tool: Tool;
  way: DrawWay;
  magneticReason: string | null;
  wandReason: string | null;
  onTool: (tool: Tool) => void;
  onWay: (way: DrawWay) => void;
}) {
  const wand = kind === "zone" && tool === "find";
  const icon = wand
    ? WandSparkles
    : way === "points"
      ? info.icon
      : (WAYS.find((w) => w.way === way)?.icon ?? info.icon);
  return (
    <HoldMenu
      onPress={() => onTool(kind)}
      side={phone ? "top" : "right"}
      items={
        <>
          <MenuHeading>Draw by</MenuHeading>
          {WAYS.map((w) => {
            const why = w.way === "magnetic" ? magneticReason : null;
            return (
              <MenuItem
                key={w.way}
                icon={w.icon}
                disabled={why !== null}
                checked={tool === kind && w.way === way}
                textValue={w.label}
                onSelect={() => {
                  onTool(kind);
                  onWay(w.way);
                }}
              >
                <span className="map-find-name">{w.label}</span>
                <span className="map-find-about">{why ?? w[kind]}</span>
              </MenuItem>
            );
          })}
          {kind === "zone" && (
            <MenuItem
              icon={WAND.icon}
              disabled={wandReason !== null}
              checked={wand}
              textValue={WAND.label}
              keys={shortcutText(WAND.shortcut)}
              onSelect={() => onTool("find")}
            >
              <span className="map-find-name">{WAND.label}</span>
              <span className="map-find-about">{wandReason ?? WAND.about}</span>
            </MenuItem>
          )}
        </>
      }
    >
      <IconButton
        label={info.label}
        icon={icon}
        shortcut={info.shortcut}
        showLabel={showLabel}
        note={
          kind === "zone"
            ? "Hold for Freehand, Magnetic or Magic wand"
            : "Hold for Freehand or Magnetic"
        }
        tipSide={phone ? "top" : "right"}
        className="has-more"
        aria-pressed={tool === kind || wand}
      />
    </HoldMenu>
  );
}

/** A rail button that opens a list: its icon, a small corner mark, and its name in a tooltip. */
const RailButton = forwardRef<
  HTMLButtonElement,
  {
    label: string;
    icon: LucideIcon;
    pressed: boolean;
    showLabel?: boolean;
    more?: boolean;
    keys?: string;
    note?: string;
    "aria-label": string;
  } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label">
>(function RailButton(
  { label, icon, pressed, showLabel = false, more = false, keys, note, ...rest },
  ref,
) {
  return (
    <Tip
      label={label}
      side={showLabel ? "top" : "right"}
      {...(keys ? { keys } : {})}
      {...(note ? { note } : {})}
    >
      <button
        {...rest}
        ref={ref}
        type="button"
        aria-pressed={pressed}
        className={`ui-icon-button${showLabel ? " has-label" : ""}${more ? " has-more" : ""}`}
      >
        <Icon icon={icon} size="md" />
        {showLabel && (
          <span className="ui-icon-button-label" aria-hidden="true">
            {label}
          </span>
        )}
      </button>
    </Tip>
  );
});
