/**
 * The world made into the things a Frontier project keeps. All of it is pure: the functions here
 * make map objects (zones, paths, markers, layers, terrain) and check nothing against the
 * network, so they are tested against the schema package's own zod schemas. The screen
 * (pages/wizard/features/exportToFrontier.ts) sends the result through the project's save queue,
 * which is what makes it arrive as unsaved changes.
 *
 * Positions on a map are `[longitude, latitude]` in degrees; the pictures are equirectangular, so a
 * point of the globe and a pixel of the picture agree.
 */
import {
  type BiomeKind,
  type MapFeature,
  type MapFile,
  type MapLayer,
  type MapStyle,
  STARTER_STYLES,
  biomeById,
  orderFeature,
  orderLayer,
  usualStyleOf,
} from "@frontier/schema";
import { BIOMES_LAYER } from "../../map/biomes.ts";
import { regionsOf } from "../../map/findPaths/regions.ts";
import { SEA } from "../../map/findPaths/climate.ts";
import { newItemId } from "../../map/viewUrl.ts";
import { type Feature, type Raster, toEquirect } from "../core/index.ts";
import { COAST, OCEAN } from "../stages/biomes.ts";
import { isSpeciesKind } from "../stages/lifeIds.ts";
import { DEPOSIT_KINDS } from "../stages/resources.ts";
import { type FeatureRow, describe } from "../features/model.ts";
import { isCivRow, isHistoryKind, isRouteKind, isTerritoryKind } from "../features/civ.ts";
import { OWNER_PALETTE, type Rgb, rgbCss } from "../render/civ.ts";
import { lonLat, splitAtSeam } from "./geojson.ts";

/** What of the world goes into the map. */
export interface ExportParts {
  /** The height picture as the map's terrain. */
  terrain: boolean;
  zones: boolean;
  rivers: boolean;
  lakes: boolean;
  landmarks: boolean;
  settlements: boolean;
  /** Notable deposits (ore, coal, oil, salt, stone, fish) as markers on a layer of their own. Left out means yes. */
  resources?: boolean;
  /** The states as zones with their names. Left out means yes. */
  states?: boolean;
  /** Roads, sea lanes and gates as paths. Left out means yes. */
  routes?: boolean;
  /** The holy places of the religions as markers on a layer of their own. Left out means yes. */
  holySites?: boolean;
  /** Markers only for places that have a name. */
  namedOnly: boolean;
}

export const ALL_PARTS: ExportParts = {
  terrain: true,
  zones: true,
  rivers: true,
  lakes: true,
  landmarks: true,
  settlements: true,
  namedOnly: false,
};

export interface Outline {
  /** `[longitude, latitude]` in degrees. */
  points: [number, number][];
  cells: number;
}

export interface BiomeOutline extends Outline {
  kind: BiomeKind;
}

/** A zone's edge never runs further than this many degrees of longitude between two points. */
export const MAX_STEP = 3;
const POLE = 89.5;
const round = (v: number) => Math.round(v * 100) / 100;

/** An outline given in picture cells as `[longitude, latitude]`, with points between where an edge runs far. */
function ringPoints(
  ring: readonly (readonly [number, number])[],
  w: number,
  h: number,
): [number, number][] {
  const pts = ring.map(([x, y]): [number, number] => [
    Math.max(-180, Math.min(180, (x / w) * 360 - 180)),
    Math.max(-POLE, Math.min(POLE, 90 - (y / h) * 180)),
  ]);
  const out: [number, number][] = [];
  for (let n = 0; n < pts.length; n++) {
    const a = pts[n]!;
    const b = pts[(n + 1) % pts.length]!;
    out.push([round(a[0]), round(a[1])]);
    const steps = Math.ceil(Math.abs(b[0] - a[0]) / MAX_STEP);
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      out.push([round(a[0] + (b[0] - a[0]) * t), round(a[1] + (b[1] - a[1]) * t)]);
    }
  }
  return out.filter((p, n) => {
    const before = out[(n + out.length - 1) % out.length]!;
    return p[0] !== before[0] || p[1] !== before[1];
  });
}

/** The biome zones of the world: each region of one biome, the largest first. Water is not a zone; ice is. */
export function traceBiomeZones(
  grid: Parameters<typeof toEquirect>[0],
  biomes: Raster,
  w = 360,
  smallest = 24,
): BiomeOutline[] {
  const h = w / 2;
  const pic = toEquirect(grid, biomes, w, h);
  const label = new Uint8Array(w * h);
  for (let i = 0; i < label.length; i++) {
    const b = pic[i]!;
    label[i] = b === OCEAN || b === COAST ? SEA : b;
  }
  const zones: BiomeOutline[] = [];
  for (const region of regionsOf(label, w, h, null, smallest)) {
    const points = ringPoints(region.ring, w, h);
    if (points.length >= 3) zones.push({ kind: region.kind, points, cells: region.cells });
  }
  return zones;
}

/** The outlines of the lakes, the largest first. */
export function traceLakes(
  grid: Parameters<typeof toEquirect>[0],
  lake: Raster,
  w = 720,
): Outline[] {
  const h = w / 2;
  const pic = toEquirect(grid, lake, w, h);
  const label = new Uint8Array(w * h).fill(SEA);
  let any = false;
  for (let i = 0; i < label.length; i++) {
    if (pic[i]! > 0) {
      label[i] = 0;
      any = true;
    }
  }
  if (!any) return [];
  return regionsOf(label, w, h, null, 2)
    .map((r) => ({ points: ringPoints(r.ring, w, h), cells: r.cells }))
    .filter((o) => o.points.length >= 3);
}

/** The rivers as lines in degrees, the biggest first, split where they cross the 180° seam. */
export function riverLines(rivers: readonly Feature[], most = 80): [number, number][][] {
  return rivers
    .filter((f) => f.kind === "river" && f.geom === "path")
    .sort((a, b) => Number(b.props["flow"] ?? 0) - Number(a.props["flow"] ?? 0))
    .slice(0, most)
    .flatMap((f) => (f.geom === "path" ? splitAtSeam(f.points.map(lonLat)) : []));
}

// ---- States and routes -------------------------------------------------------------------------------

/** A state's territory as a zone, in degrees: the owner is the state's number in the raster. */
export interface StateOutline extends Outline {
  owner: number;
}

/** A road, sea lane or gate in use now, as lines in degrees (split where it crosses 180°). */
export interface RouteLine {
  id: string;
  kind: "road" | "sea-lane" | "portal";
  cls: "main" | "secondary" | "path";
  name: string;
  runs: [number, number][][];
}

/** What the map is given of the civilisations stage. */
export interface CivShapes {
  states: readonly StateOutline[];
  /** The colour of each state by its number: states that touch have different ones. */
  colours: ReadonlyMap<number, Readonly<Rgb>>;
  routes: readonly RouteLine[];
}

/**
 * The territory of every state as zones, the largest first. Traced like the biome zones, from one
 * grid, so two states that touch share their border exactly, with no gap and no overlap; land no
 * state holds is left out. A state of islands has a zone for each.
 */
export function traceStateZones(
  grid: Parameters<typeof toEquirect>[0],
  states: Raster,
  w = 720,
  smallest = 6,
): StateOutline[] {
  const h = w / 2;
  const pic = toEquirect(grid, states, w, h);
  const label = new Uint8Array(w * h);
  for (let i = 0; i < label.length; i++) label[i] = pic[i]! === 0 || pic[i]! >= SEA ? SEA : pic[i]!;
  const zones: StateOutline[] = [];
  for (const region of regionsOf(label, w, h, null, smallest)) {
    const owner = label[region.deepest]!;
    const points = ringPoints(region.ring, w, h);
    if (owner !== SEA && points.length >= 3) zones.push({ owner, points, cells: region.cells });
  }
  return zones;
}

/** The routes in use now (a road that was abandoned is not drawn) as lines in degrees. */
export function routeLines(features: readonly Feature[]): RouteLine[] {
  const out: RouteLine[] = [];
  for (const f of features) {
    if (f.geom !== "path" || !isRouteKind(f.kind) || f.points.length < 2) continue;
    if (f.span && f.span[1] !== null) continue;
    const runs = splitAtSeam(f.points.map(lonLat));
    if (runs.length === 0) continue;
    const c = f.props["class"];
    out.push({
      id: f.id,
      kind: f.kind as RouteLine["kind"],
      cls: c === "main" ? "main" : c === "secondary" ? "secondary" : "path",
      name: typeof f.props["name"] === "string" ? f.props["name"] : "",
      runs,
    });
  }
  return out;
}

const COLOUR_NAMES = [
  "terracotta",
  "blue",
  "ochre",
  "green",
  "violet",
  "teal",
  "rose",
  "olive",
  "orange",
  "indigo",
  "brown",
  "lime",
  "magenta",
  "sand",
];

/** The zone style of a state's colour: the palette entry nearest to it. */
function stateStyle(colour: Readonly<Rgb>): MapStyle {
  let best = 0;
  let bestD = Infinity;
  OWNER_PALETTE.forEach((p, i) => {
    const d = (p[0] - colour[0]) ** 2 + (p[1] - colour[1]) ** 2 + (p[2] - colour[2]) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return {
    id: `stcol${best.toString(36).padStart(3, "0")}`,
    name: `State: ${COLOUR_NAMES[best] ?? best + 1}`,
    for: "zone",
    color: rgbCss(OWNER_PALETTE[best]!),
    width: 1.5,
    dash: "solid",
    fill: 0.3,
  };
}

const ROUTE_STYLES: Record<string, MapStyle> = {
  main: {
    id: "stmroad1",
    name: "Main road",
    for: "path",
    color: "#5a3416",
    width: 3,
    dash: "solid",
    counts: "road",
  },
  secondary: {
    id: "strroad1",
    name: "Road",
    for: "path",
    color: "#7a5230",
    width: 2,
    dash: "long",
    counts: "road",
  },
  path: {
    id: "sttrack1",
    name: "Track",
    for: "path",
    color: "#8a6a44",
    width: 1,
    dash: "dashed",
    counts: "road",
  },
  "sea-lane": {
    id: "stsealn1",
    name: "Sea lane",
    for: "path",
    color: "#2f7fc0",
    width: 2,
    dash: "dashed",
  },
  portal: {
    id: "stgate01",
    name: "Gate route",
    for: "path",
    color: "#8a3fc4",
    width: 2,
    dash: "dash-dot",
  },
};

// ---- Icons by size -----------------------------------------------------------------------------------

/** A marker icon set of the project (its name and the icons in it). */
export interface IconSet {
  name: string;
  icons: readonly { name: string; path: string }[];
}

/** The words an icon's name may hold for each kind of place, best first. */
const ICON_WORDS: Record<string, readonly string[]> = {
  capital: ["capital", "castle", "palace", "crown", "fortress", "keep", "citadel"],
  city: ["city", "walled", "castle", "fort", "tower"],
  town: ["town", "village", "houses", "settlement"],
  hamlet: ["hamlet", "village", "hut", "house", "farm", "camp"],
  ruin: ["ruin", "tomb", "grave", "broken"],
  holy: ["temple", "shrine", "church", "altar", "holy", "chapel"],
};

/** The project's icon for a kind of place, or null when none of its sets has one by that name. */
export function iconFor(
  sets: readonly IconSet[],
  what: "capital" | "city" | "town" | "hamlet" | "ruin" | "holy",
): { set: string; name: string } | null {
  for (const word of ICON_WORDS[what]!) {
    for (const set of sets) {
      const icon = set.icons.find((i) => i.name.toLowerCase().includes(word));
      if (icon) return { set: set.name, name: icon.name };
    }
  }
  return null;
}

// ---- The map ---------------------------------------------------------------------------------------

export const WATER_LAYER = "Rivers and lakes";
export const LANDMARKS_LAYER = "Landmarks";
export const SETTLEMENTS_LAYER = "Settlements";
export const RESOURCES_LAYER = "Resources";
export const STATES_LAYER = "States";
export const ROUTES_LAYER = "Roads and sea lanes";
export const HOLY_LAYER = "Holy sites";

/** What the map is built from. */
export interface BuildInput {
  /** The world's name. */
  title: string;
  radiusEarth: number;
  parts: ExportParts;
  zones: readonly BiomeOutline[];
  lakes: readonly Outline[];
  rivers: readonly [number, number][][];
  rows: readonly FeatureRow[];
  /** The height picture's path in the library, with what its greys mean. */
  terrain: { image: string; seaLevel: number; lowM: number; highM: number } | null;
  /** The zone and path styles the library already has. */
  styles: readonly MapStyle[];
  /** The states and routes of the civilisations stage, traced (see `traceStateZones`). */
  civ?: CivShapes;
  /** The project's marker icon sets, so a settlement's size can pick an icon. */
  iconSets?: readonly IconSet[];
  /** More pictures laid on the globe, hidden until the author turns them on (each a layer of its own). */
  extraImages?: readonly { name: string; path: string }[];
}

export interface Built {
  map: MapFile;
  /** Styles the library lacks that the map uses; the screen adds them to the library. */
  addStyles: MapStyle[];
  /** Markers that stand for entries: the screen links them by path when the map is saved. */
  link: { id: string; path: string }[];
  counts: {
    zones: number;
    lakes: number;
    rivers: number;
    landmarks: number;
    settlements: number;
    /** Only present when the map has resource markers. */
    resources?: number;
    /** The zones of the states, the lines of the routes and the holy sites: only when the map has them. */
    states?: number;
    routes?: number;
    holySites?: number;
  };
}

const SETTLEMENT_KINDS = new Set(["settlement"]);
const HOLY_KINDS = new Set(["holy-site"]);
const RESOURCE_KINDS = new Set(Object.keys(DEPOSIT_KINDS));
const LANDMARK_SKIP = new Set(["river", "spring", "delta"]);

/**
 * Which of the rows go to the map as markers: landmarks and the author's places, peaks and lakes,
 * settlements, and the holy sites of the religions on a layer of their own. Events and battles are
 * history, not places, and are never markers; states, peoples, cultures and religions are
 * territories and routes are lines.
 */
export function markerRows(rows: readonly FeatureRow[], parts: ExportParts): FeatureRow[] {
  return rows.filter((r) => {
    if (r.geom !== "point") return false;
    // Species are not places on a map: they have ranges, and entries of their own.
    if (isSpeciesKind(r.kind)) return false;
    if (isHistoryKind(r.kind) || isTerritoryKind(r.kind) || isRouteKind(r.kind)) return false;
    if (parts.namedOnly && !r.name) return false;
    if (HOLY_KINDS.has(r.kind)) return parts.holySites !== false;
    if (SETTLEMENT_KINDS.has(r.kind)) return parts.settlements;
    if (RESOURCE_KINDS.has(r.kind)) return parts.resources !== false;
    return parts.landmarks && !LANDMARK_SKIP.has(r.kind);
  });
}

/** What a marker says: the place's name, or what it is when it has none; a ruin says so. */
function markerLabel(r: FeatureRow): string {
  const base = r.name ?? describe(r.kind, r.props);
  return r.kind === "settlement" && r.props["ruin"] === true ? `${base} (ruin)` : base;
}

/** The globe map the server made (a picture and one layer), given everything the world makes of it. */
export function buildWorldMap(made: MapFile, input: BuildInput): Built {
  const { parts } = input;
  const addStyles: MapStyle[] = [];
  const have = (style: MapStyle) =>
    input.styles.some((s) => s.id === style.id) || addStyles.some((s) => s.id === style.id);
  const need = (style: MapStyle) => {
    if (!have(style)) addStyles.push(style);
    return style.id;
  };

  const layers: MapLayer[] = [...made.layers];
  const features: MapFeature[] = [];
  const link: Built["link"] = [];
  const counts: Built["counts"] = { zones: 0, lakes: 0, rivers: 0, landmarks: 0, settlements: 0 };
  const layer = (name: string, color: string): string => {
    const l = orderLayer({ id: newItemId(), name, visible: true, color });
    layers.unshift(l);
    return l.id;
  };

  if (parts.zones && input.zones.length > 0) {
    const biomes = layer(BIOMES_LAYER, "#7a8a5a");
    for (const zone of input.zones) {
      const biome = biomeById(zone.kind, []);
      if (!biome || zone.points.length < 3) continue;
      features.push(
        orderFeature({
          id: newItemId(),
          kind: "zone",
          layer: biomes,
          points: zone.points,
          curve: "smooth",
          style: need(usualStyleOf(biome)),
          biome: zone.kind,
          entry: null,
          label: null,
          child: null,
        } as MapFeature),
      );
      counts.zones++;
    }
  }

  if (parts.states !== false && input.civ && input.civ.states.length > 0) {
    const stateRows = new Map<number, FeatureRow>();
    for (const r of input.rows) {
      if (r.kind === "state" && typeof r.props["index"] === "number") {
        stateRows.set(r.props["index"], r);
      }
    }
    const realms = layer(STATES_LAYER, "#8a5a2a");
    const linked = new Set<number>();
    for (const zone of input.civ.states) {
      if (zone.points.length < 3) continue;
      const row = stateRows.get(zone.owner);
      const colour = input.civ.colours.get(zone.owner);
      const id = newItemId();
      features.push(
        orderFeature({
          id,
          kind: "zone",
          layer: realms,
          points: zone.points,
          curve: "smooth",
          ...(colour ? { style: need(stateStyle(colour)) } : {}),
          entry: null,
          label: row?.name ?? null,
          child: null,
        } as MapFeature),
      );
      // The entry belongs to the state's largest zone only.
      if (row?.entryPath && !linked.has(zone.owner)) {
        linked.add(zone.owner);
        link.push({ id, path: row.entryPath });
      }
      counts.states = (counts.states ?? 0) + 1;
    }
  }

  const lakeShapes = parts.lakes ? input.lakes.filter((l) => l.points.length >= 3) : [];
  const riverShapes = parts.rivers ? input.rivers.filter((r) => r.length >= 2) : [];
  if (lakeShapes.length > 0 || riverShapes.length > 0) {
    const water = layer(WATER_LAYER, "#2f6f9f");
    const lakeStyle = STARTER_STYLES.find((s) => s.counts === "water" && s.for === "zone");
    const riverStyle = STARTER_STYLES.find((s) => s.counts === "river" && s.for === "path");
    // The lakes first, so the rivers that run through them are drawn over them.
    for (const lake of lakeShapes) {
      features.push(
        orderFeature({
          id: newItemId(),
          kind: "zone",
          layer: water,
          points: lake.points,
          curve: "smooth",
          ...(lakeStyle ? { style: need(lakeStyle) } : {}),
          entry: null,
          label: null,
          child: null,
        } as MapFeature),
      );
      counts.lakes++;
    }
    for (const line of riverShapes) {
      features.push(
        orderFeature({
          id: newItemId(),
          kind: "path",
          layer: water,
          points: line,
          curve: "smooth",
          ...(riverStyle ? { style: need(riverStyle) } : {}),
          entry: null,
          label: null,
          child: null,
        } as MapFeature),
      );
      counts.rivers++;
    }
  }

  const routeShapes = parts.routes !== false && input.civ ? input.civ.routes : [];
  if (routeShapes.length > 0) {
    const roads = layer(ROUTES_LAYER, "#7a5230");
    // Sea lanes and gates first, the roads over them, the main roads last.
    const order = (r: RouteLine) =>
      r.kind === "portal"
        ? 0
        : r.kind === "sea-lane"
          ? 1
          : r.cls === "path"
            ? 2
            : r.cls === "secondary"
              ? 3
              : 4;
    for (const route of [...routeShapes].sort((a, b) => order(a) - order(b))) {
      const style = ROUTE_STYLES[route.kind === "road" ? route.cls : route.kind]!;
      for (const run of route.runs) {
        features.push(
          orderFeature({
            id: newItemId(),
            kind: "path",
            layer: roads,
            points: run,
            curve: "smooth",
            style: need(style),
            entry: null,
            label: route.cls === "main" || route.kind !== "road" ? route.name || null : null,
            child: null,
          } as MapFeature),
        );
      }
      counts.routes = (counts.routes ?? 0) + 1;
    }
  }

  const markers = markerRows(input.rows, parts);
  const settle = markers.filter((r) => SETTLEMENT_KINDS.has(r.kind));
  const holy = markers.filter((r) => HOLY_KINDS.has(r.kind));
  const deposits = markers.filter((r) => RESOURCE_KINDS.has(r.kind));
  const land = markers.filter(
    (r) => !SETTLEMENT_KINDS.has(r.kind) && !RESOURCE_KINDS.has(r.kind) && !HOLY_KINDS.has(r.kind),
  );
  const sets = input.iconSets ?? [];
  const usedSets = new Set<string>();
  /** A settlement's icon by its size (a ruin has its own); a holy site has the project's temple, if it has one. */
  const iconOf = (r: FeatureRow): { set: string; name: string } | null => {
    const what = HOLY_KINDS.has(r.kind)
      ? "holy"
      : r.kind !== "settlement" || !isCivRow(r)
        ? null
        : r.props["ruin"] === true
          ? "ruin"
          : (String(r.props["size"]) as "capital" | "city" | "town" | "hamlet");
    const icon = what ? iconFor(sets, what) : null;
    if (icon) usedSets.add(icon.set);
    return icon;
  };
  for (const [rows, name, color, key] of [
    [land, LANDMARKS_LAYER, "#6b5a3c", "landmarks"],
    [deposits, RESOURCES_LAYER, "#7a4a8a", "resources"],
    [holy, HOLY_LAYER, "#6b4a8a", "holySites"],
    [settle, SETTLEMENTS_LAYER, "#9a3b1f", "settlements"],
  ] as const) {
    if (rows.length === 0) continue;
    const id = layer(name, color);
    for (const r of rows) {
      const markerId = newItemId();
      features.push(
        orderFeature({
          id: markerId,
          kind: "marker",
          layer: id,
          at: lonLat(r.position),
          icon: iconOf(r),
          entry: null,
          label: markerLabel(r),
          child: null,
        } as MapFeature),
      );
      if (r.entryPath) link.push({ id: markerId, path: r.entryPath });
      counts[key] = (counts[key] ?? 0) + 1;
    }
  }

  const map: MapFile = {
    ...made,
    space:
      made.space.kind === "sphere"
        ? { ...made.space, radius: Math.round(6371 * input.radiusEarth), unit: "km" }
        : made.space,
    layers,
    markerSets: [...new Set([...made.markerSets, ...usedSets])],
    images: [
      ...made.images,
      ...(input.extraImages ?? []).map((i) => ({
        id: newItemId(),
        name: i.name,
        path: i.path,
        extent: [-180, -90, 180, 90] as [number, number, number, number],
        visible: false,
      })),
    ],
    features: [...made.features, ...features],
    ...(parts.terrain && input.terrain
      ? {
          terrain: {
            image: input.terrain.image,
            seaLevel: Math.round(input.terrain.seaLevel * 1000) / 1000,
            range: [Math.round(input.terrain.lowM), Math.round(input.terrain.highM)],
            rangeUnit: "m",
          },
        }
      : {}),
  };
  return { map, addStyles, link, counts };
}

/** The words that say what a map will hold: "3,104 biome zones, 41 rivers..." for the dialog. */
export function summaryWords(counts: Built["counts"]): string {
  const bits: string[] = [];
  const add = (n: number, one: string, many: string) => {
    if (n > 0) bits.push(`${n.toLocaleString("en")} ${n === 1 ? one : many}`);
  };
  add(counts.zones, "biome zone", "biome zones");
  add(counts.lakes, "lake", "lakes");
  add(counts.rivers, "river", "rivers");
  add(counts.states ?? 0, "state zone", "state zones");
  add(counts.routes ?? 0, "road or sea lane", "roads and sea lanes");
  add(counts.landmarks, "landmark marker", "landmark markers");
  add(counts.holySites ?? 0, "holy site", "holy sites");
  add(counts.resources ?? 0, "resource marker", "resource markers");
  add(counts.settlements, "settlement marker", "settlement markers");
  return bits.length ? bits.join(", ") : "no zones, lines or markers";
}
