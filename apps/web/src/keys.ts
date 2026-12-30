/**
 * Every keyboard shortcut Frontier binds is declared here once: its id, keys, scope and label.
 * One document listener runs the shortcut of the innermost active scope, the editor's keys are
 * built into a CodeMirror keymap from the same list, and the "?" sheet and the tooltips read
 * their words from it, so what the sheet says is what the keys do.
 *
 * Keys are written as CodeMirror writes them: "Mod-b", "Shift-Mod-z", "Escape", "?". Mod is Cmd
 * on a Mac and Ctrl elsewhere.
 */
import { indentLess, indentMore } from "@codemirror/commands";
import { Prec, type Extension } from "@codemirror/state";
import { type Command, keymap, type KeyBinding } from "@codemirror/view";
import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  type BlockStyle,
  command,
  indentListItem,
  outdentListItem,
  setBlockStyle,
  toggleInline,
  toggleList,
} from "./components/editCommands.ts";
import { nextCell, previousCell, tableCommand } from "./components/tableKeys.ts";

/**
 * Where a shortcut applies, from the outside in. When two bound shortcuts share keys, the one
 * of the later scope in this list wins: a dialog over a page, a table inside the editor.
 */
export const SCOPES = [
  "app",
  "home",
  "entry",
  "chronicle",
  "map",
  "maps",
  "media",
  "typeTable",
  "graph",
  "trees",
  "tree",
  "board",
  "inbox",
  "editor",
  "table",
  "dialog",
] as const;
export type Scope = (typeof SCOPES)[number];

export const SCOPE_NAMES: Record<Scope, string> = {
  app: "Everywhere",
  home: "Home",
  entry: "Reading an entry",
  chronicle: "Chronicle",
  map: "Map",
  maps: "List of maps",
  media: "Media library",
  typeTable: "Table",
  graph: "Graph",
  trees: "List of trees",
  tree: "Tree",
  board: "Workshop board",
  inbox: "Inbox",
  editor: "Editor",
  table: "In a table",
  dialog: "Dialogs and menus",
};

export interface Shortcut {
  id: string;
  /** One or more ways to press it; the first is the one shown in tooltips. */
  keys: string[];
  scope: Scope;
  label: string;
  /**
   * Set when Frontier does not run the key itself: a control or a library handles it (a dialog,
   * the switcher, a menu). Such entries are listed in the sheet so it is complete, and are never
   * run by the listener.
   */
  handledBy?: string;
  /** For a screen with a viewing and an editing mode: the one mode the key acts in, if only one. */
  when?: "viewing" | "editing";
  /**
   * Listed in the sheet only while something is bound to it, for a key that works on some screens
   * only (a desktop's, say): the screen that has it binds it, and the sheet shows it from then on.
   */
  listWhenBound?: boolean;
}

type Action = () => boolean | void;

interface Binding {
  action: { current: Action };
  /** Later bindings of the same shortcut win, so a nested page can take a key over. */
  order: number;
}

/** The smallest shape of a key event the registry needs, so tests need no browser. */
export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  defaultPrevented?: boolean;
  target?: unknown;
  preventDefault?: () => void;
}

const passed = new WeakSet<object>();

/**
 * Marks a key as passed on: something used it on the way (a tooltip closed on Escape) but it
 * should still do what it does on the page, so one Escape closes the tooltip and the lightbox.
 */
export function passOn(e: object): void {
  passed.add(e);
}

/** Whether a key is still free: not used yet, or used only by something that passed it on. */
export function isFree(e: { defaultPrevented?: boolean }): boolean {
  return !e.defaultPrevented || passed.has(e);
}

const MODIFIERS = new Set(["mod", "ctrl", "cmd", "meta", "alt", "shift"]);

function parse(spec: string) {
  // A spec ending in "-" names the minus key: "-" is minus alone, "Mod--" is Mod with minus.
  const minus = spec === "-" || spec.endsWith("--");
  const parts = spec === "-" ? [] : (minus ? spec.slice(0, -2) : spec).split("-");
  const key = minus ? "-" : parts.pop()!;
  const mods = new Set(parts.map((p) => p.toLowerCase()));
  for (const m of mods) if (!MODIFIERS.has(m)) throw new Error(`Unknown modifier in "${spec}"`);
  return {
    key,
    mod: mods.has("mod") || mods.has("ctrl") || mods.has("cmd") || mods.has("meta"),
    alt: mods.has("alt"),
    shift: mods.has("shift"),
  };
}

/**
 * Whether a key press is this key. Ctrl and Cmd both count as Mod, as the switcher always
 * allowed. A letter compares without case and needs Shift only when asked for; a sign such as
 * "?" ignores Shift, since some keyboards need it to type the sign at all.
 */
export function matches(spec: string, e: KeyPress): boolean {
  const want = parse(spec);
  const letter = /^[a-z]$/i.test(want.key);
  const key = letter ? e.key.toLowerCase() === want.key.toLowerCase() : e.key === want.key;
  if (!key) return false;
  if (want.mod !== (e.ctrlKey || e.metaKey)) return false;
  if (want.alt !== e.altKey) return false;
  if ((letter || want.key.length > 1) && want.shift !== e.shiftKey) return false;
  return true;
}

/** Whether keys typed here are text: an input, a text area, a list, or editable content. */
export function isTyping(target: unknown): boolean {
  if (!target || typeof target !== "object") return false;
  const t = target as { tagName?: string; isContentEditable?: boolean; type?: string };
  if (t.isContentEditable) return true;
  if (t.tagName === "TEXTAREA" || t.tagName === "SELECT") return true;
  if (t.tagName === "INPUT") {
    return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file"].includes(
      t.type ?? "text",
    );
  }
  return false;
}

/**
 * Whether a key that a focused control also uses (an arrow, Enter, Delete, Backspace, Space) is
 * free for a screen: the focus is on the screen's own frame, or on nothing. Elsewhere the control
 * keeps the key, so an arrow still moves through a list in a side bar.
 */
export function focusIsFree(active: unknown, own: unknown): boolean {
  if (!active || active === own) return true;
  return (active as { tagName?: string }).tagName === "BODY";
}

const onMac = () =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const KEY_NAMES: Record<string, string> = {
  Escape: "Esc",
  Enter: "Enter",
  Backspace: "Backspace",
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Tab: "Tab",
  " ": "Space",
};

/** A key as people read it: "Ctrl+Shift+Z", or "⇧⌘Z" on a Mac. */
export function displayKey(spec: string, mac = onMac()): string {
  // Several keys in a row, such as "Escape Tab", read as "Esc then Tab".
  if (spec.includes(" ") && spec !== " ") {
    return spec
      .split(" ")
      .map((s) => displayKey(s, mac))
      .join(" then ");
  }
  const { key, mod, alt, shift } = parse(spec);
  const name = KEY_NAMES[key] ?? (key.length === 1 ? key.toUpperCase() : key);
  if (mac) return `${shift ? "⇧" : ""}${alt ? "⌥" : ""}${mod ? "⌘" : ""}${name}`;
  return [mod && "Ctrl", alt && "Alt", shift && "Shift", name].filter(Boolean).join("+");
}

/** A key made of two presses in a row, such as "g h". */
const isChord = (spec: string) => spec.length > 1 && spec.includes(" ");

/** How long after the first key of a chord the second still counts. */
export const CHORD_MS = 1500;

const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"]);

export function createRegistry() {
  const shortcuts = new Map<string, Shortcut>();
  /** The first key of a chord just pressed, and when. */
  let pending: { key: string; at: number } | null = null;
  const bound = new Map<string, Binding[]>();
  const scopes = new Map<Scope, number>();
  const listeners = new Set<() => void>();
  let counter = 0;
  let version = 0;

  const changed = () => {
    version++;
    for (const l of listeners) l();
  };

  return {
    /** Declares shortcuts. An id is declared once; declaring it again replaces it. */
    register(...list: Shortcut[]) {
      for (const s of list) {
        for (const k of s.keys) if (!k.includes(" ")) parse(k);
        shortcuts.set(s.id, s);
      }
      changed();
    },

    get(id: string): Shortcut | undefined {
      return shortcuts.get(id);
    },

    all(): Shortcut[] {
      return [...shortcuts.values()];
    },

    /** Gives a declared shortcut its action until the returned function is called. */
    bind(id: string, action: { current: Action }): () => void {
      const s = shortcuts.get(id);
      if (!s) throw new Error(`No shortcut "${id}" is declared.`);
      if (s.handledBy) throw new Error(`"${id}" is handled by ${s.handledBy}, not by Frontier.`);
      const binding = { action, order: ++counter };
      bound.set(id, [...(bound.get(id) ?? []), binding]);
      const off = this.enter(s.scope);
      return () => {
        bound.set(
          id,
          (bound.get(id) ?? []).filter((b) => b !== binding),
        );
        off();
      };
    },

    /** Marks a scope as active, so the sheet shows its keys, until the returned function runs. */
    enter(scope: Scope): () => void {
      scopes.set(scope, (scopes.get(scope) ?? 0) + 1);
      changed();
      let left = false;
      return () => {
        if (left) return;
        left = true;
        scopes.set(scope, (scopes.get(scope) ?? 1) - 1);
        changed();
      };
    },

    activeScopes(): Scope[] {
      return SCOPES.filter((s) => s === "app" || (scopes.get(s) ?? 0) > 0);
    },

    /** Runs the action bound to a shortcut, as if its keys were pressed. False when none is. */
    run(id: string): boolean {
      const list = bound.get(id) ?? [];
      const top = list[list.length - 1];
      if (!top) return false;
      return top.action.current() !== false;
    },

    /**
     * Finds and runs the shortcut for a key press. In a typing field only app shortcuts that use
     * a modifier run, so typing "?" in a note types a question mark. Answers whether one ran.
     */
    handle(e: KeyPress, now = Date.now()): boolean {
      if (!isFree(e)) return false;
      // Holding Shift or Alt for the second key of a chord is not a key of its own.
      if (MODIFIER_KEYS.has(e.key)) return false;
      const typing = isTyping(e.target);

      // The second key of a chord ("g" then "h"). Chords are for the page, never for typing.
      const first = pending && now - pending.at < CHORD_MS ? pending.key : null;
      pending = null;
      if (first && !typing) {
        for (const [id, list] of bound) {
          const top = list[list.length - 1];
          const s = shortcuts.get(id);
          if (!top || !s || s.scope !== "app") continue;
          const chord = s.keys.find((k) => isChord(k) && k.split(" ")[0]!.toLowerCase() === first);
          if (!chord || !matches(chord.split(" ")[1]!, e)) continue;
          if (top.action.current() !== false) {
            e.preventDefault?.();
            return true;
          }
        }
      }

      const candidates: { s: Shortcut; b: Binding }[] = [];
      for (const [id, list] of bound) {
        const top = list[list.length - 1];
        const s = shortcuts.get(id);
        if (!top || !s) continue;
        // The editor's own keys are run by CodeMirror, inside the text.
        if (s.scope === "editor" || s.scope === "table") continue;
        if (!s.keys.some((k) => !isChord(k) && matches(k, e))) continue;
        if (typing && !(s.scope === "app" && (e.ctrlKey || e.metaKey || e.altKey))) continue;
        candidates.push({ s, b: top });
      }
      candidates.sort(
        (x, y) => SCOPES.indexOf(y.s.scope) - SCOPES.indexOf(x.s.scope) || y.b.order - x.b.order,
      );
      for (const { b } of candidates) {
        if (b.action.current() !== false) {
          e.preventDefault?.();
          return true;
        }
      }

      // Not a key of its own: perhaps the first of a chord. A key some scope uses by itself (the
      // map's "g") ran above and wins, so a chord never takes a key away from a page.
      if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        for (const [id, list] of bound) {
          const s = shortcuts.get(id);
          if (!list.length || !s || s.scope !== "app") continue;
          const chord = s.keys.find((k) => isChord(k) && matches(k.split(" ")[0]!, e));
          if (chord) {
            pending = { key: chord.split(" ")[0]!.toLowerCase(), at: now };
            break;
          }
        }
      }
      return false;
    },

    /**
     * The sheet: the shortcuts of the active scopes, app first, each group in declared order.
     * The keys that dialogs, menus and lists handle themselves apply wherever one opens, so they
     * are always listed.
     */
    sheet(): { scope: Scope; name: string; items: Shortcut[] }[] {
      const active = new Set(this.activeScopes());
      return SCOPES.map((scope) => ({
        scope,
        name: SCOPE_NAMES[scope],
        items: [...shortcuts.values()].filter(
          (s) =>
            s.scope === scope &&
            (active.has(scope) || (scope === "dialog" && s.handledBy)) &&
            (!s.listWhenBound || (bound.get(s.id)?.length ?? 0) > 0),
        ),
      })).filter((g) => g.items.length > 0);
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    version: () => version,
  };
}

export type Registry = ReturnType<typeof createRegistry>;

/** The app's one registry. */
export const keys = createRegistry();

keys.register(
  // Everywhere
  { id: "app.switcher", keys: ["Mod-k"], scope: "app", label: "Go to an entry" },
  { id: "app.keys", keys: ["?"], scope: "app", label: "Show keyboard shortcuts" },
  // Two presses in a row (stage 25). Where a page uses the first key by itself, the page wins.
  { id: "app.home", keys: ["g h"], scope: "app", label: "Go to Home" },
  { id: "app.projects", keys: ["g p"], scope: "app", label: "Go to All projects" },
  { id: "app.random", keys: ["g r"], scope: "app", label: "Open a random entry" },
  { id: "home.spark", keys: ["s"], scope: "home", label: "Another spark" },
  { id: "app.trees", keys: ["g t"], scope: "app", label: "Go to Trees" },
  // Stage 28: the library pane on a desktop (on a phone the Library is a panel in the drawer).
  {
    id: "app.library",
    keys: ["g l"],
    scope: "app",
    label: "Show or hide the Library",
    // The library is a pane on a desktop only; a phone has no such key.
    listWhenBound: true,
  },
  {
    id: "app.sidebar",
    keys: ["Mod-\\"],
    scope: "app",
    label: "Fold or unfold the side bar",
  },
  {
    id: "switcher.move",
    keys: ["ArrowDown", "ArrowUp"],
    scope: "app",
    label: "Move through the results of Go to an entry",
    handledBy: "the switcher",
  },
  {
    id: "switcher.open",
    keys: ["Enter"],
    scope: "app",
    label: "Open the chosen result",
    handledBy: "the switcher",
  },

  // Reading an entry (stage 25). Its own scope, so none of them runs while a text is being typed:
  // Alt+Left moves the cursor by a word on a Mac, and "p" is a letter. The editor
  // binds none of them.
  {
    id: "entry.back",
    keys: ["Alt-ArrowLeft"],
    scope: "entry",
    label: "Back to the last entry viewed",
  },
  {
    id: "entry.previous",
    keys: ["Alt-ArrowUp"],
    scope: "entry",
    label: "Previous entry in the folder",
  },
  { id: "entry.next", keys: ["Alt-ArrowDown"], scope: "entry", label: "Next entry in the folder" },
  { id: "entry.pin", keys: ["p"], scope: "entry", label: "Pin or unpin the entry" },
  // Stage 76: the entry's panels are tabs of one side panel, shown or hidden by one button.
  { id: "entry.panel", keys: ["]"], scope: "entry", label: "Show or hide the side panel" },

  // The editor. Bold to Help are run by CodeMirror from editorKeymap() below.
  { id: "editor.bold", keys: ["Mod-b"], scope: "editor", label: "Bold" },
  { id: "editor.italic", keys: ["Mod-i"], scope: "editor", label: "Italic" },
  { id: "editor.underline", keys: ["Mod-u"], scope: "editor", label: "Underline" },
  { id: "editor.strike", keys: ["Shift-Mod-x"], scope: "editor", label: "Strikethrough" },
  { id: "editor.numbered", keys: ["Shift-Mod-7"], scope: "editor", label: "Numbered list" },
  { id: "editor.bullets", keys: ["Shift-Mod-8"], scope: "editor", label: "Bullet list" },
  ...[1, 2, 3, 4, 5, 6].map((n) => ({
    id: `editor.heading${n}`,
    keys: [`Shift-Mod-${n}`],
    scope: "editor" as const,
    label: `Heading ${n}`,
  })),
  { id: "editor.paragraph", keys: ["Shift-Mod-0"], scope: "editor", label: "Paragraph" },
  { id: "editor.save", keys: ["Mod-s"], scope: "editor", label: "Save now" },
  {
    id: "editor.publish",
    keys: ["Mod-Enter"],
    scope: "editor",
    label: "Publish the entry (a draft without a connection)",
  },
  { id: "editor.done", keys: ["Shift-Mod-Enter"], scope: "editor", label: "Save as a draft" },
  {
    id: "editor.help",
    keys: ["Mod-j"],
    scope: "editor",
    label: "Writing help on the selection or paragraph",
  },
  {
    id: "editor.generateImage",
    keys: ["Mod-Alt-i"],
    scope: "editor",
    label: "Generate an image for this entry",
  },
  {
    id: "editor.consult",
    keys: ["Mod-Alt-r"],
    scope: "editor",
    label: "Consult: the AI's opinion of this entry",
  },
  {
    id: "editor.indent",
    keys: ["Tab"],
    scope: "editor",
    label: "Indent; in a list, put the item under the one above",
  },
  { id: "editor.outdent", keys: ["Shift-Tab"], scope: "editor", label: "Indent less" },
  {
    id: "editor.undo",
    keys: ["Mod-z"],
    scope: "editor",
    label: "Undo",
    handledBy: "CodeMirror",
  },
  {
    id: "editor.redo",
    keys: ["Shift-Mod-z", "Mod-y"],
    scope: "editor",
    label: "Redo",
    handledBy: "CodeMirror",
  },
  {
    id: "editor.leave",
    keys: ["Escape Tab"],
    scope: "editor",
    label: "Leave the text, to the next control",
    handledBy: "CodeMirror",
  },

  // In a table, inside the editor
  { id: "table.next", keys: ["Tab"], scope: "table", label: "Next cell" },
  { id: "table.previous", keys: ["Shift-Tab"], scope: "table", label: "Previous cell" },
  { id: "table.addRow", keys: ["Mod-Enter"], scope: "table", label: "Add a row below" },
  {
    id: "table.addColumn",
    keys: ["Shift-Mod-Enter"],
    scope: "table",
    label: "Add a column to the right",
  },
  {
    id: "table.deleteRow",
    keys: ["Shift-Mod-Backspace"],
    scope: "table",
    label: "Delete this row",
  },
  {
    id: "table.deleteColumn",
    keys: ["Alt-Mod-Backspace"],
    scope: "table",
    label: "Delete this column",
  },

  // The map. Each label says whether the key acts while viewing, while editing, or both.
  { id: "map.edit", keys: ["e"], scope: "map", label: "Edit the map", when: "viewing" },
  { id: "map.done", keys: ["Mod-Enter"], scope: "map", label: "Done editing", when: "editing" },
  { id: "map.select", keys: ["v"], scope: "map", label: "Select tool", when: "editing" },
  { id: "map.marker", keys: ["m"], scope: "map", label: "Marker tool", when: "editing" },
  { id: "map.path", keys: ["p"], scope: "map", label: "Path tool", when: "editing" },
  { id: "map.zone", keys: ["z"], scope: "map", label: "Zone tool", when: "editing" },
  { id: "map.measure", keys: ["r"], scope: "map", label: "Measure tool", when: "editing" },
  { id: "map.label", keys: ["w"], scope: "map", label: "Label tool", when: "editing" },
  { id: "map.place", keys: ["g"], scope: "map", label: "Place with AI", when: "editing" },
  {
    id: "map.find",
    keys: ["f"],
    scope: "map",
    label: "Magic wand (Zone): make zones from areas of like colour",
    when: "editing",
  },
  {
    id: "map.findMode",
    keys: ["x"],
    scope: "map",
    label: "Magic wand: clicks add or remove (Alt-click removes, Shift-click adds)",
    when: "editing",
  },
  {
    id: "map.findMake",
    keys: ["Enter"],
    scope: "map",
    label: "Magic wand: make a zone of the chosen areas",
    when: "editing",
  },
  {
    id: "map.findClear",
    keys: ["Escape"],
    scope: "map",
    label: "Magic wand: clear the chosen areas, then the selection",
    when: "editing",
  },
  { id: "map.paths", keys: ["d"], scope: "map", label: "Find paths tool", when: "editing" },
  {
    id: "map.pathsRiver",
    keys: ["1"],
    scope: "map",
    label: "Find paths: a river",
    when: "editing",
  },
  {
    id: "map.pathsRoute",
    keys: ["2"],
    scope: "map",
    label: "Find paths: a route",
    when: "editing",
  },
  {
    id: "map.pathsTrace",
    keys: ["3"],
    scope: "map",
    label: "Find paths: trace a painted line",
    when: "editing",
  },
  {
    id: "map.pathsSwitch",
    keys: ["x"],
    scope: "map",
    label: "Find paths: a river from its source or its mouth; a route's next way",
    when: "editing",
  },
  {
    id: "map.pathsMake",
    keys: ["Enter"],
    scope: "map",
    label: "Find paths: make the path",
    when: "editing",
  },
  {
    id: "map.pathsClear",
    keys: ["Escape"],
    scope: "map",
    label: "Find paths: clear what is proposed, then the selection",
    when: "editing",
  },
  {
    id: "map.explore",
    keys: ["x"],
    scope: "map",
    label: "Explore: points of interest along roads and rivers, on or off",
    when: "viewing",
  },
  {
    id: "map.spots",
    keys: ["i"],
    scope: "map",
    label: "Explore: show or hide the points of interest",
    when: "viewing",
  },
  {
    id: "map.spotNext",
    keys: ["]"],
    scope: "map",
    label: "Explore: the next point of interest (along the path explored, else all)",
    when: "viewing",
  },
  {
    id: "map.spotPrevious",
    keys: ["["],
    scope: "map",
    label: "Explore: the previous point of interest",
    when: "viewing",
  },
  {
    id: "map.spotToggle",
    keys: [" "],
    scope: "map",
    label: "Explore: add or take out the point of interest at the cursor",
    when: "viewing",
  },
  {
    id: "map.spotAll",
    keys: ["a"],
    scope: "map",
    label: "Explore: choose every spot along the path (again: clear them)",
    when: "viewing",
  },
  {
    id: "map.spotAsk",
    keys: ["Enter"],
    scope: "map",
    label: "Explore: ask what is at the places chosen",
    when: "viewing",
  },
  {
    id: "map.spotBack",
    keys: ["Escape"],
    scope: "map",
    label: "Explore: close the card, then clear the choice, then leave the path",
    when: "viewing",
  },
  { id: "map.biomes", keys: ["b"], scope: "map", label: "Suggest biomes tool", when: "editing" },
  {
    id: "map.biomesShow",
    keys: ["1"],
    scope: "map",
    label: "Suggest biomes: show the biomes",
    when: "editing",
  },
  {
    id: "map.biomesTemp",
    keys: ["2"],
    scope: "map",
    label: "Suggest biomes: show the temperature",
    when: "editing",
  },
  {
    id: "map.biomesRain",
    keys: ["3"],
    scope: "map",
    label: "Suggest biomes: show the rainfall",
    when: "editing",
  },
  {
    id: "map.biomesAccept",
    keys: ["Enter"],
    scope: "map",
    label: "Suggest biomes: accept the suggestion under the pointer",
    when: "editing",
  },
  {
    id: "map.biomesAcceptAll",
    keys: ["Shift-Enter"],
    scope: "map",
    label: "Suggest biomes: accept all",
    when: "editing",
  },
  {
    id: "map.biomesSkip",
    keys: ["Delete", "Backspace"],
    scope: "map",
    label: "Suggest biomes: skip the suggestion under the pointer",
    when: "editing",
  },
  { id: "map.relief", keys: ["h"], scope: "map", label: "Show or hide the relief of the terrain" },
  {
    id: "map.names",
    keys: ["n"],
    scope: "map",
    label: "Show or hide the names of paths and zones",
  },
  {
    id: "map.snap",
    keys: ["s"],
    scope: "map",
    label: "Snap to other paths and zones, on or off (hold Alt to place freely)",
    when: "editing",
  },
  { id: "map.undo", keys: ["Mod-z"], scope: "map", label: "Undo", when: "editing" },
  { id: "map.redo", keys: ["Shift-Mod-z", "Mod-y"], scope: "map", label: "Redo", when: "editing" },
  {
    id: "map.delete",
    keys: ["Delete", "Backspace"],
    scope: "map",
    label: "Delete the picked point or the selection; while drawing, take back the last point",
    when: "editing",
  },
  {
    id: "map.cancel",
    keys: ["Escape"],
    scope: "map",
    label:
      "Stop, one step at a time: the focus box, the drawing, the tool, the point, the picks, back out of a group, the selection",
  },
  { id: "map.zoomIn", keys: ["=", "+"], scope: "map", label: "Zoom in" },
  { id: "map.zoomOut", keys: ["-"], scope: "map", label: "Zoom out" },
  { id: "map.fit", keys: ["0"], scope: "map", label: "Show the whole map" },
  {
    id: "map.pan",
    keys: ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
    scope: "map",
    label: "Move the map",
  },
  {
    id: "map.panFar",
    keys: ["Shift-ArrowUp", "Shift-ArrowDown", "Shift-ArrowLeft", "Shift-ArrowRight"],
    scope: "map",
    label: "Move the map further",
  },
  { id: "map.layers", keys: ["l"], scope: "map", label: "Show or hide the Layers tab" },
  { id: "map.time", keys: ["t"], scope: "map", label: "Turn time on or off" },
  {
    id: "map.focusMode",
    keys: ["\\"],
    scope: "map",
    label: "Focus: hide the side bars and the top bar, or bring them back",
  },
  {
    id: "map.finish",
    keys: ["Enter"],
    scope: "map",
    label: "Finish the path or zone",
    when: "editing",
  },
  {
    id: "map.group",
    keys: ["Mod-g"],
    scope: "map",
    label: "Group the picked features, or add them to the picked group",
    when: "editing",
  },
  { id: "map.ungroup", keys: ["Shift-Mod-g"], scope: "map", label: "Ungroup", when: "editing" },
  // Stage 54: picking many.
  {
    id: "map.selectAll",
    keys: ["Mod-a"],
    scope: "map",
    label: "Pick everything in the shown, unlocked layers",
    when: "editing",
  },
  {
    id: "map.invert",
    keys: ["Shift-Mod-i"],
    scope: "map",
    label: "Invert the pick",
    when: "editing",
  },
  {
    id: "map.duplicate",
    keys: ["Mod-d"],
    scope: "map",
    label: "Duplicate what is picked",
    when: "editing",
  },
  // Stage 55: zone shapes, on the picked zones.
  {
    id: "map.merge",
    keys: ["Shift-Mod-m"],
    scope: "map",
    label: "Merge the picked zones into the first",
    when: "editing",
  },
  {
    id: "map.cutAway",
    keys: ["Shift-Mod-x"],
    scope: "map",
    label: "Cut the other picked zones away from the first",
    when: "editing",
  },
  {
    id: "map.overlap",
    keys: ["Shift-Mod-o"],
    scope: "map",
    label: "Keep only where the picked zones overlap",
    when: "editing",
  },
  {
    id: "map.split",
    keys: ["k"],
    scope: "map",
    label: "Split zones with a line",
    when: "editing",
  },
  // Stage 71: ways of drawing, and the magnetic lasso.
  {
    id: "map.pathWay",
    keys: ["Shift-p"],
    scope: "map",
    label: "Path tool: the next way of drawing (points, freehand, magnetic)",
    when: "editing",
  },
  {
    id: "map.zoneWay",
    keys: ["Shift-z"],
    scope: "map",
    label: "Zone tool: the next way of drawing (points, freehand, magnetic)",
    when: "editing",
  },
  {
    id: "map.reachLess",
    keys: ["["],
    scope: "map",
    label: "Magnetic lasso: look for an edge nearer the pointer",
    when: "editing",
  },
  {
    id: "map.reachMore",
    keys: ["]"],
    scope: "map",
    label: "Magnetic lasso: look for an edge further from the pointer",
    when: "editing",
  },
  // Stage 58: editing shapes freely.
  {
    id: "map.turnLeft",
    keys: ["["],
    scope: "map",
    label: "Turn what is picked 15° to the left",
    when: "editing",
  },
  {
    id: "map.turnRight",
    keys: ["]"],
    scope: "map",
    label: "Turn what is picked 15° to the right",
    when: "editing",
  },
  {
    id: "map.turnLeftFine",
    keys: ["{"],
    scope: "map",
    label: "Turn what is picked 1° to the left",
    when: "editing",
  },
  {
    id: "map.turnRightFine",
    keys: ["}"],
    scope: "map",
    label: "Turn what is picked 1° to the right",
    when: "editing",
  },
  {
    id: "map.flipAcross",
    keys: ["Shift-h"],
    scope: "map",
    label: "Flip what is picked across",
    when: "editing",
  },
  {
    id: "map.flipDown",
    keys: ["Shift-v"],
    scope: "map",
    label: "Flip what is picked upside down",
    when: "editing",
  },
  {
    id: "map.nudge",
    keys: ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
    scope: "map",
    label: "Nudge what is picked a pixel (with Shift, ten)",
    when: "editing",
    handledBy: "the map, while several are picked",
  },
  {
    id: "map.enter",
    keys: ["Enter"],
    scope: "map",
    label:
      "Go inside the selected group, or into the points of the picked paths and zones (Esc comes back out)",
    when: "editing",
  },
  {
    id: "map.curve",
    keys: ["c"],
    scope: "map",
    label: "Straight or curved, while drawing or for the selected path or zone",
    when: "editing",
  },
  {
    id: "map.turn",
    keys: ["Enter"],
    scope: "map",
    label: "Turn the map to the typed angle",
    handledBy: "the Turn panel",
  },
  // Stage 57: painting a heat map's values.
  {
    id: "map.heatBrushSize",
    keys: ["[", "]"],
    scope: "map",
    label: "Painting a heat map: a smaller or larger brush (with Shift, weaker or stronger)",
    when: "editing",
    handledBy: "the heat map's brush",
  },
  {
    id: "map.heatBrushMode",
    keys: ["1", "2", "3", "4", "5"],
    scope: "map",
    label: "Painting a heat map: Raise, Lower, Set, Smooth or Erase",
    when: "editing",
    handledBy: "the heat map's brush",
  },
  // Stage 49: a selected label, in its frame on the map.
  {
    id: "map.labelTurn",
    keys: ["[", "]"],
    scope: "map",
    label: "Turn the selected label a degree (with Shift, 15°)",
    when: "editing",
    handledBy: "the label's frame",
  },
  {
    id: "map.labelSize",
    keys: ["+", "-"],
    scope: "map",
    label: "Make the selected label's words bigger or smaller",
    when: "editing",
    handledBy: "the label's frame",
  },
  {
    id: "map.labelWords",
    keys: ["Enter"],
    scope: "map",
    label: "Type the selected label's words",
    when: "editing",
    handledBy: "the label's frame",
  },

  // The list of maps
  { id: "maps.find", keys: ["/"], scope: "maps", label: "Find a map" },
  { id: "maps.new", keys: ["n"], scope: "maps", label: "New map" },
  // Stage 39: on a focused map, select, pin and tag; a selection of maps acts as one.
  { id: "maps.select", keys: ["x"], scope: "maps", label: "Select or unselect the map" },
  {
    id: "maps.extend",
    keys: ["Shift-ArrowDown", "Shift-ArrowUp", "Shift-ArrowLeft", "Shift-ArrowRight"],
    scope: "maps",
    label: "Select the next map as well",
    handledBy: "the list of maps",
  },
  {
    id: "maps.selectAll",
    keys: ["Mod-a"],
    scope: "maps",
    label: "Select every map shown (on a map)",
  },
  { id: "maps.pin", keys: ["p"], scope: "maps", label: "Pin or unpin the map, or the selection" },
  { id: "maps.tags", keys: ["t"], scope: "maps", label: "Tags for the map, or the selection" },
  { id: "maps.endSelect", keys: ["Escape"], scope: "maps", label: "End the selection" },

  // The Media library (stage 79): what a selection of files does.
  {
    id: "media.selectAll",
    keys: ["Mod-a"],
    scope: "media",
    label: "Select every file shown (while selecting)",
  },
  { id: "media.tags", keys: ["t"], scope: "media", label: "Tags for the selected files" },
  { id: "media.playlists", keys: ["l"], scope: "media", label: "Playlists for the selected files" },
  {
    id: "media.delete",
    keys: ["Delete"],
    scope: "media",
    label: "Delete the selected files, or take them out of the playlist",
  },
  { id: "media.endSelect", keys: ["Escape"], scope: "media", label: "End the selection" },

  // A type's entries as a table (stage 36). The table is a grid: one tab stop, the arrows inside.
  { id: "typeTable.find", keys: ["/"], scope: "typeTable", label: "Find in the table" },
  {
    id: "typeTable.move",
    keys: ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
    scope: "typeTable",
    label: "Move between cells (from Find, the down arrow goes to the first cell)",
    handledBy: "the table",
  },
  {
    id: "typeTable.edit",
    keys: ["Enter", "F2"],
    scope: "typeTable",
    label: "Change the cell; on a name, open the entry; on a heading, sort by it",
    handledBy: "the table",
  },
  {
    id: "typeTable.keep",
    keys: ["Enter"],
    scope: "typeTable",
    label: "Keep the change (leaving the cell keeps it too)",
    handledBy: "the table",
  },
  {
    id: "typeTable.leave",
    keys: ["Escape"],
    scope: "typeTable",
    label: "Leave the change; again, leave the table",
    handledBy: "the table",
  },

  // The graph
  { id: "graph.find", keys: ["/"], scope: "graph", label: "Find an entry in the graph" },
  { id: "graph.open", keys: ["Enter"], scope: "graph", label: "Open the selected entry" },
  { id: "graph.clear", keys: ["Escape"], scope: "graph", label: "Clear the selection" },
  { id: "graph.fit", keys: ["0"], scope: "graph", label: "Fit the graph" },
  { id: "graph.zoomIn", keys: ["="], scope: "graph", label: "Zoom in" },
  { id: "graph.zoomOut", keys: ["-"], scope: "graph", label: "Zoom out" },
  { id: "graph.colour", keys: ["c"], scope: "graph", label: "Colour by the next choice" },
  {
    id: "graph.nudgeLeft",
    keys: ["Alt-ArrowLeft"],
    scope: "graph",
    label: "Move the selected node left",
  },
  {
    id: "graph.nudgeRight",
    keys: ["Alt-ArrowRight"],
    scope: "graph",
    label: "Move the selected node right",
  },
  {
    id: "graph.nudgeUp",
    keys: ["Alt-ArrowUp"],
    scope: "graph",
    label: "Move the selected node up",
  },
  {
    id: "graph.nudgeDown",
    keys: ["Alt-ArrowDown"],
    scope: "graph",
    label: "Move the selected node down",
  },

  // Trees (stage 30). The drawing takes its own arrow keys while it has the focus.
  { id: "trees.new", keys: ["n"], scope: "trees", label: "New tree" },
  // A Workshop board (stage 90).
  { id: "board.new", keys: ["n"], scope: "board", label: "New card" },
  { id: "board.tasks", keys: ["t"], scope: "board", label: "Show or hide the tasks" },
  {
    id: "board.open",
    keys: ["Enter"],
    scope: "board",
    label: "Open the card",
    handledBy: "the card",
  },
  {
    id: "board.choose",
    keys: ["c"],
    scope: "board",
    label: "Choose the card, or the selected ones",
  },
  {
    id: "board.aside",
    keys: ["x"],
    scope: "board",
    label: "Set the card aside, or the selected ones",
  },
  {
    id: "board.select",
    keys: ["Shift-Enter"],
    scope: "board",
    label: "Select the card (or Shift and click)",
    handledBy: "the card",
  },
  {
    id: "board.close",
    keys: ["Escape"],
    scope: "board",
    label: "Close the card, end the selection",
  },
  { id: "tree.find", keys: ["/"], scope: "tree", label: "Find someone in the tree" },
  { id: "tree.add", keys: ["a"], scope: "tree", label: "Add to the selected card" },
  {
    id: "tree.compare",
    keys: ["c"],
    scope: "tree",
    label: "How are they related? Then pick the second",
  },
  { id: "tree.fit", keys: ["f"], scope: "tree", label: "Show the whole tree" },
  { id: "tree.zoomIn", keys: ["=", "+"], scope: "tree", label: "Zoom in" },
  { id: "tree.zoomOut", keys: ["-"], scope: "tree", label: "Zoom out" },
  {
    id: "tree.move",
    keys: ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
    scope: "tree",
    label: "Move to a parent, a child, or along the row",
    handledBy: "the tree drawing",
  },
  {
    id: "tree.open",
    keys: ["Enter"],
    scope: "tree",
    label: "Open the entry",
    handledBy: "the tree drawing",
  },
  {
    id: "tree.clear",
    keys: ["Escape"],
    scope: "tree",
    label: "Stop comparing, close",
    handledBy: "the tree drawing",
  },

  // The inbox (stage 33)
  { id: "inbox.next", keys: ["j"], scope: "inbox", label: "Next proposal" },
  { id: "inbox.previous", keys: ["k"], scope: "inbox", label: "Previous proposal" },
  { id: "inbox.accept", keys: ["a"], scope: "inbox", label: "Accept the proposal" },
  { id: "inbox.reject", keys: ["r"], scope: "inbox", label: "Reject the proposal" },
  { id: "inbox.edit", keys: ["e"], scope: "inbox", label: "Edit the proposal" },

  // The chronicle
  { id: "chronicle.undo", keys: ["Mod-z"], scope: "chronicle", label: "Undo" },
  { id: "chronicle.redo", keys: ["Shift-Mod-z"], scope: "chronicle", label: "Redo" },
  { id: "chronicle.up", keys: ["ArrowUp"], scope: "chronicle", label: "Select the event above" },
  {
    id: "chronicle.down",
    keys: ["ArrowDown"],
    scope: "chronicle",
    label: "Select the event below",
  },
  { id: "chronicle.left", keys: ["ArrowLeft"], scope: "chronicle", label: "Move it earlier" },
  { id: "chronicle.right", keys: ["ArrowRight"], scope: "chronicle", label: "Move it later" },
  {
    id: "chronicle.leftFar",
    keys: ["Shift-ArrowLeft"],
    scope: "chronicle",
    label: "Move it ten steps earlier",
  },
  {
    id: "chronicle.rightFar",
    keys: ["Shift-ArrowRight"],
    scope: "chronicle",
    label: "Move it ten steps later",
  },
  {
    id: "chronicle.endEarlier",
    keys: ["Alt-ArrowLeft"],
    scope: "chronicle",
    label: "Move only its end earlier",
  },
  {
    id: "chronicle.endLater",
    keys: ["Alt-ArrowRight"],
    scope: "chronicle",
    label: "Move only its end later",
  },
  {
    id: "chronicle.startEarlier",
    keys: ["Alt-Shift-ArrowLeft"],
    scope: "chronicle",
    label: "Move only its start earlier",
  },
  {
    id: "chronicle.startLater",
    keys: ["Alt-Shift-ArrowRight"],
    scope: "chronicle",
    label: "Move only its start later",
  },
  { id: "chronicle.name", keys: ["Enter"], scope: "chronicle", label: "Edit its name" },
  { id: "chronicle.dates", keys: ["d"], scope: "chronicle", label: "Edit its dates" },
  { id: "chronicle.add", keys: ["n"], scope: "chronicle", label: "Add an event" },
  { id: "chronicle.fold", keys: [" "], scope: "chronicle", label: "Fold or unfold a group" },
  { id: "chronicle.zoom1", keys: ["1"], scope: "chronicle", label: "Zoom to years" },
  { id: "chronicle.zoom2", keys: ["2"], scope: "chronicle", label: "Zoom to decades" },
  { id: "chronicle.zoom3", keys: ["3"], scope: "chronicle", label: "Zoom to centuries" },
  { id: "chronicle.zoom4", keys: ["4"], scope: "chronicle", label: "Zoom to millennia" },
  { id: "chronicle.fit", keys: ["f"], scope: "chronicle", label: "Fit everything" },
  { id: "chronicle.zoomIn", keys: ["+", "="], scope: "chronicle", label: "Zoom in" },
  { id: "chronicle.zoomOut", keys: ["-"], scope: "chronicle", label: "Zoom out" },
  {
    id: "chronicle.mapYear",
    keys: ["y"],
    scope: "chronicle",
    label: "Put the map year at the selected event's start",
  },
  {
    id: "chronicle.delete",
    keys: ["Delete", "Backspace"],
    scope: "chronicle",
    label: "Delete the selected event",
  },
  {
    id: "chronicle.deselect",
    keys: ["Escape"],
    scope: "chronicle",
    label: "Deselect and close the details",
  },

  // Dialogs, menus and the lists that choose
  { id: "lightbox.close", keys: ["Escape"], scope: "dialog", label: "Close the image" },
  { id: "lightbox.next", keys: ["ArrowRight"], scope: "dialog", label: "Next image" },
  { id: "lightbox.previous", keys: ["ArrowLeft"], scope: "dialog", label: "Previous image" },
  {
    id: "dialog.answer",
    keys: ["Enter"],
    scope: "dialog",
    label: "Answer a question with its main button",
    handledBy: "the question box",
  },
  {
    id: "dialog.cancel",
    keys: ["Escape"],
    scope: "dialog",
    label: "Cancel a question, a menu or a list",
    handledBy: "the question box, menus and lists",
  },
  {
    id: "menu.move",
    keys: ["ArrowDown", "ArrowUp"],
    scope: "dialog",
    label: "Move through a menu or a list",
    handledBy: "menus and lists",
  },
  {
    id: "menu.choose",
    keys: ["Enter", " "],
    scope: "dialog",
    label: "Choose the item in a menu or a list",
    handledBy: "menus and lists",
  },
  {
    id: "properties.commit",
    keys: ["Enter"],
    scope: "editor",
    label: "Keep what was typed in a property",
    handledBy: "the Properties panel",
  },
);

/**
 * Binds an action to a declared shortcut while the component is mounted and `enabled` is true.
 * The newest action is always the one run, without binding again on each render.
 */
export function useShortcut(id: string, action: Action, enabled = true, registry = keys): void {
  const ref = useRef(action);
  ref.current = action;
  useEffect(() => {
    if (!enabled) return;
    return registry.bind(id, ref);
  }, [id, enabled, registry]);
}

/** Marks a scope as active while the component is mounted, so the sheet lists its keys. */
export function useScope(scope: Scope, enabled = true, registry = keys): void {
  useEffect(() => {
    if (!enabled) return;
    return registry.enter(scope);
  }, [scope, enabled, registry]);
}

/** Re-renders when shortcuts are declared, bound or released. */
export function useRegistry(registry = keys): Registry {
  useSyncExternalStore(registry.subscribe, registry.version);
  return registry;
}

/** The keys of a shortcut as shown beside its name, or "" when it has none. */
export function shortcutText(id: string | undefined, registry = keys): string {
  const s = id ? registry.get(id) : undefined;
  return s?.keys[0] ? displayKey(s.keys[0]) : "";
}

/** Listens for every key press on the page and runs the matching shortcut. Mount once. */
export function useKeyListener(registry = keys): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => void registry.handle(e);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [registry]);
}

/** The binding of an editor shortcut, run by CodeMirror: the page's action, if one is bound. */
const runBound = (id: string, registry: Registry) => (): boolean => registry.run(id);

/**
 * The editor's keys as a CodeMirror keymap, ahead of CodeMirror's own: table keys first, so Tab
 * moves between cells inside a table and indents elsewhere, and Mod-Enter adds a row in a table
 * and means Done elsewhere. Ctrl+I is italic here, not CodeMirror's "select the parent syntax",
 * and Ctrl+U underline, not "undo the selection".
 */
export function editorKeymap(registry = keys): Extension {
  const key = (id: string) => registry.get(id)!.keys;
  const bind = (id: string, run: Command, extra: { preventDefault?: boolean } = {}): KeyBinding[] =>
    key(id).map((k) => ({ key: k, run, ...extra }));
  const bindings: KeyBinding[] = [
    ...bind("table.next", nextCell),
    ...bind("table.previous", previousCell),
    ...bind("table.addRow", tableCommand("addRow")),
    ...bind("table.addColumn", tableCommand("addColumn")),
    ...bind("table.deleteRow", tableCommand("deleteRow")),
    ...bind("table.deleteColumn", tableCommand("deleteColumn")),
    ...bind(
      "editor.bold",
      command((s) => toggleInline(s, "bold")),
    ),
    ...bind(
      "editor.italic",
      command((s) => toggleInline(s, "italic")),
    ),
    ...bind(
      "editor.underline",
      command((s) => toggleInline(s, "underline")),
    ),
    ...bind(
      "editor.strike",
      command((s) => toggleInline(s, "strike")),
    ),
    ...bind(
      "editor.numbered",
      command((s) => toggleList(s, "numbered")),
    ),
    ...bind(
      "editor.bullets",
      command((s) => toggleList(s, "bullet")),
    ),
    ...(["paragraph", "h1", "h2", "h3", "h4", "h5", "h6"] as BlockStyle[]).flatMap((style) =>
      bind(
        style === "paragraph" ? "editor.paragraph" : `editor.heading${style[1]}`,
        command(
          (s) => setBlockStyle(s, style) ?? { changes: s.changes([]), selection: s.selection },
        ),
      ),
    ),
    // The browser's "Save page" never opens from the editor, even before the page binds Save.
    ...bind("editor.save", runBound("editor.save", registry), { preventDefault: true }),
    ...bind("editor.done", runBound("editor.done", registry)),
    ...bind("editor.publish", runBound("editor.publish", registry)),
    // The browser's own Ctrl+J (its downloads) never opens from the editor.
    ...bind("editor.help", runBound("editor.help", registry), { preventDefault: true }),
    ...bind("editor.consult", runBound("editor.consult", registry), { preventDefault: true }),
    ...bind("editor.generateImage", runBound("editor.generateImage", registry), {
      preventDefault: true,
    }),
    // In a list Tab nests the item; elsewhere it indents the line.
    ...bind("editor.indent", (v) => command(indentListItem)(v) || indentMore(v)),
    ...bind("editor.outdent", (v) => command(outdentListItem)(v) || indentLess(v)),
  ];
  return Prec.high(keymap.of(bindings));
}
