/**
 * Marker sets on the wizard's maps: which picture of a set stands for which kind of place.
 *
 * A marker set is a folder of pictures in the library (the map editor uses them too). The wizard
 * knows a few sets by name and keeps, for each, one table from a kind of place to the picture's
 * name. The wizard's maps and "Make maps…" both read that table, so the map that is made shows the
 * icons the author saw. A kind the table has no picture for keeps the wizard's own shape.
 *
 * There is no guessing by words in a picture's name: a wrong guess (a lighthouse for a hamlet) is
 * worse than a plain shape. A set the wizard has no table for is listed but cannot be chosen yet.
 *
 * All of this is pure: no pictures are loaded here.
 */

/** The kinds of place a marker set may have a picture for. */
export const PLACE_KINDS = [
  "capital",
  "city",
  "town",
  "village",
  "hamlet",
  "port",
  "ruin",
  "holy-site",
  "fort",
  "watchtower",
  "ore",
  "coal",
  "quarry",
  "wonder",
  "landmark",
  "volcano",
] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

/** What each kind is called, in the key and for a screen reader ("Whitecut, village"). */
export const PLACE_WORDS: Record<PlaceKind, string> = {
  capital: "Capital",
  city: "City",
  town: "Town",
  village: "Village",
  hamlet: "Hamlet",
  port: "Port",
  ruin: "Ruin",
  "holy-site": "Holy site",
  fort: "Fort",
  watchtower: "Watchtower",
  ore: "Ore deposit",
  coal: "Coal field",
  quarry: "Quarry",
  wonder: "Natural wonder",
  landmark: "Landmark",
  volcano: "Volcano",
};

/** A set is offered only when it has a picture for each of these: the places every world has. */
export const REQUIRED_KINDS: readonly PlaceKind[] = [
  "capital",
  "city",
  "town",
  "village",
  "hamlet",
];

/** The choice that draws the wizard's own shapes. It is always there. */
export const SHAPES = "shapes";

export interface KnownSet {
  /**
   * What is drawn behind each icon so it reads on any ground. It belongs to the set, not to the
   * ground under the icon. Both sets here are white with a black outline and need nothing.
   */
  backing: "none";
  /** The picture's name for each kind, as the library names it: the file's name without its ending. */
  icons: Partial<Record<PlaceKind, string>>;
}

/**
 * The sets the wizard knows, by the folder's name. The names are the real files': some of
 * Skyrim's are called like "SR-mapicon-Castle_3.png.png", so their names keep one ".png".
 * (`sets.test.ts` checks every name against the list of the set's files.)
 */
export const KNOWN_SETS: Record<string, KnownSet> = {
  Skyrim: {
    backing: "none",
    icons: {
      capital: "Palace_of_the_Kings",
      city: "SR-mapicon-Castle_3.png",
      town: "Town",
      // "Settlement" looks like "Town" when small, so a village is the mill and a hamlet the shack.
      village: "Wheat_Mill",
      hamlet: "Shack",
      port: "Docks",
      ruin: "Nordic_Ruin",
      "holy-site": "Shrine",
      fort: "Fort",
      watchtower: "Nordic_Tower",
      ore: "Mine",
      coal: "SR-mapicon-Smelter.png",
      wonder: "SR-mapicon-Standing_Stones.png",
      landmark: "Landmark",
    },
  },
  ESO: {
    backing: "none",
    icons: {
      capital: "Imperial_City",
      city: "City",
      town: "AvA_Town",
      village: "Town",
      hamlet: "Farm",
      port: "Dock",
      ruin: "Ruin",
      "holy-site": "Wayshrine",
      fort: "Keep",
      watchtower: "Outpost",
      ore: "Mine",
      wonder: "Mundus_Stone",
      landmark: "Locale",
    },
  },
};

/** A marker set of the library, as the server lists it. */
export interface LibrarySet {
  name: string;
  icons: readonly { name: string; path: string }[];
}

export interface SetIcon {
  /** The picture's name in its set (what a map's marker keeps). */
  name: string;
  /** Where the picture is in the library. */
  path: string;
}

/** A set that can be drawn: its name in the library and the picture for each kind it has one for. */
export interface ReadySet {
  set: string;
  icons: Partial<Record<PlaceKind, SetIcon>>;
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * The library's set by this name as the wizard can draw it, or null when the wizard has no table
 * for it or the library's folder lacks one of the pictures every world needs.
 */
export function readySet(name: string, library: readonly LibrarySet[]): ReadySet | null {
  const found = library.find((s) => sameName(s.name, name));
  const table = Object.entries(KNOWN_SETS).find(([n]) => sameName(n, name))?.[1];
  if (!found || !table) return null;
  const byName = new Map(found.icons.map((i) => [i.name, i]));
  const icons: Partial<Record<PlaceKind, SetIcon>> = {};
  for (const kind of PLACE_KINDS) {
    const icon = table.icons[kind] ? byName.get(table.icons[kind]) : undefined;
    if (icon) icons[kind] = { name: icon.name, path: icon.path };
  }
  if (REQUIRED_KINDS.some((k) => !icons[k])) return null;
  return { set: found.name, icons };
}

/** One line of the Markers menu. */
export interface MarkerChoice {
  /** What is saved with the world: "shapes" or the set's name. */
  id: string;
  label: string;
  /** Listed but not to be chosen: the wizard cannot draw this set yet. */
  disabled: boolean;
  /** A few of its pictures, to show beside its name. */
  samples: readonly SetIcon[];
}

/**
 * The Markers menu: Shapes first, then the sets that can be chosen, then the ones that are not
 * ready, greyed (so a folder of loose pictures does not sit right under Shapes like a broken choice).
 */
export function markerChoices(library: readonly LibrarySet[]): MarkerChoice[] {
  const out: MarkerChoice[] = [];
  for (const s of library) {
    const ready = readySet(s.name, library);
    out.push({
      id: s.name,
      label: s.name,
      disabled: !ready,
      samples: ready ? REQUIRED_KINDS.slice(0, 4).map((k) => ready.icons[k]!) : [],
    });
  }
  return [
    { id: SHAPES, label: "Shapes", disabled: false, samples: [] },
    ...out.filter((c) => !c.disabled),
    ...out.filter((c) => c.disabled),
  ];
}

/**
 * What a new world starts with: the set the author chose last, but only when this project's
 * library has it and it is ready; otherwise shapes. ("(missing)" is only for a choice that was
 * saved with a world.)
 */
export function markersForNewWorld(last: string, library: readonly LibrarySet[]): string {
  return readySet(last, library)?.set ?? SHAPES;
}

/**
 * What the world's saved choice means with this library: the set to draw, and the words on the
 * Markers button. A saved set that is gone (or no longer complete) draws shapes and says "(missing)".
 */
export function markersInUse(
  saved: string,
  library: readonly LibrarySet[],
): { ready: ReadySet | null; label: string; missing: boolean } {
  if (saved === SHAPES || !saved) return { ready: null, label: "Shapes", missing: false };
  const ready = readySet(saved, library);
  return ready
    ? { ready, label: ready.set, missing: false }
    : { ready: null, label: `${saved} (missing)`, missing: true };
}

/**
 * The kind of place a feature of the wizard is, for its picture; null for what no set draws (a
 * peak, a lake, a spring, a species).
 *
 * A port is a harbour town or smaller: a port city or capital keeps its city picture. A settlement
 * the author placed without a size counts as a town.
 */
export function placeKindOf(kind: string, props: Record<string, unknown>): PlaceKind | null {
  if (kind === "settlement") {
    if (props["ruin"] === true) return "ruin";
    const size = String(props["size"] ?? "");
    if (size === "capital" || props["capital"] === true) return "capital";
    if (size === "city") return "city";
    if (props["port"] === true) return "port";
    if (size === "village" || size === "hamlet") return size;
    return "town";
  }
  if (kind === "fort") return props["size"] === "tower" ? "watchtower" : "fort";
  if (kind === "holy-site") return "holy-site";
  if (kind === "ore-deposit") return "ore";
  if (kind === "coal-field") return "coal";
  if (kind === "quarry" || kind === "wonder" || kind === "landmark" || kind === "volcano")
    return kind;
  return null;
}

/**
 * How early a place gets its icon when two would overlap: capitals, cities, towns, ports, then
 * the rest. (The author's own places come before all of these: see `placeIcons`.)
 */
export function iconRank(kind: PlaceKind): number {
  return kind === "capital"
    ? 0
    : kind === "city"
      ? 1
      : kind === "town"
        ? 2
        : kind === "port"
          ? 3
          : 4;
}
