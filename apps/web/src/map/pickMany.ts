/**
 * Picking many on the map (stage 54): what can be picked, what a box or a loop picks, Select all,
 * Invert, Select all like this, the kinds picked, and the changes made to all of them at once.
 * Pure, with no React: useGroupSelection.ts wires it in.
 *
 * What is picked is a list of items: features, and groups standing for all their members.
 */
import { LABEL_LOOK, type MapFeature, type MapFile, orderFeature } from "@frontier/schema";
import { featureIds, groupById, membersOf, moveGroupTo, pickOf, tidyGroups } from "./groups.ts";

/** What can be picked on the map: features neither hidden, locked, nor in a locked layer or group. */
export function pickableFeatures(
  map: MapFile,
  hidden: ReadonlySet<string>,
  lockedLayers: ReadonlySet<string>,
): Set<string> {
  const lockedGroups = new Set((map.groups ?? []).filter((g) => g.locked).map((g) => g.id));
  return new Set(
    map.features
      .filter(
        (f) =>
          !hidden.has(f.id) &&
          !hidden.has(f.layer) &&
          f.locked !== true &&
          !lockedLayers.has(f.layer) &&
          !(f.group != null && (lockedGroups.has(f.group) || hidden.has(f.group))),
      )
      .map((f) => f.id),
  );
}

/**
 * The items the features found stand for, each once: a feature, or the group it is in. With
 * `whole`, a group counts only when all its pickable members were found, so a box picks a group
 * only when the whole group is inside it.
 */
export function itemsOf(
  map: MapFile,
  found: readonly string[],
  pickable: ReadonlySet<string>,
  whole = false,
): string[] {
  const hit = new Set(found.filter((id) => pickable.has(id)));
  const out: string[] = [];
  for (const f of map.features) {
    if (!hit.has(f.id)) continue;
    const item = pickOf(map, f.id, null) ?? f.id;
    if (out.includes(item)) continue;
    if (whole && item !== f.id) {
      const members = membersOf(map, item).filter((m) => pickable.has(m.id));
      if (!members.every((m) => hit.has(m.id))) continue;
    }
    out.push(item);
  }
  return out;
}

/** How a pick by area joins what was picked: it replaces it, adds to it or takes from it. */
export type PickHow = "replace" | "add" | "remove";

export function combinePick(base: readonly string[], found: readonly string[], how: PickHow) {
  if (how === "replace") return [...found];
  if (how === "remove") return base.filter((id) => !found.includes(id));
  return [...base, ...found.filter((id) => !base.includes(id))];
}

/** Every item that can be picked (Ctrl/⌘-A). */
export function allItems(map: MapFile, pickable: ReadonlySet<string>): string[] {
  return itemsOf(map, [...pickable], pickable);
}

/** Every item that can be picked and is not picked now (Ctrl/⌘-Shift-I). */
export function invertPick(
  map: MapFile,
  picked: readonly string[],
  pickable: ReadonlySet<string>,
): string[] {
  return allItems(map, pickable).filter((id) => !picked.includes(id));
}

export type LikeHow = "kind" | "layer" | "style" | "type";

/** Which ways "Select all like this" offers for a feature: a style and a type only if it has one. */
export function likeWays(
  map: MapFile,
  id: string,
  typeOf: (entry: string) => string | undefined,
): LikeHow[] {
  const f = map.features.find((x) => x.id === id);
  if (!f) return [];
  const ways: LikeHow[] = ["kind", "layer"];
  if ((f.kind === "path" || f.kind === "zone") && f.style) ways.push("style");
  if (f.entry && typeOf(f.entry)) ways.push("type");
  return ways;
}

/** Every item like a feature: of the same kind, in the same layer, with the same style or type. */
export function likeThis(
  map: MapFile,
  id: string,
  how: LikeHow,
  pickable: ReadonlySet<string>,
  typeOf: (entry: string) => string | undefined = () => undefined,
): string[] {
  const f = map.features.find((x) => x.id === id);
  if (!f) return [];
  const styleOf = (x: MapFeature) => (x.kind === "path" || x.kind === "zone" ? x.style : undefined);
  const type = f.entry ? typeOf(f.entry) : undefined;
  const same = (x: MapFeature) => {
    if (how === "kind") return x.kind === f.kind;
    if (how === "layer") return x.layer === f.layer;
    if (how === "style") return styleOf(f) !== undefined && styleOf(x) === styleOf(f);
    return type !== undefined && !!x.entry && typeOf(x.entry) === type;
  };
  return itemsOf(
    map,
    map.features.filter(same).map((x) => x.id),
    pickable,
  );
}

/** The kinds of the picked items, as the panel's chips name them. */
export type PickKind = MapFeature["kind"] | "group";

export function kindOfItem(map: MapFile, id: string): PickKind | null {
  if (groupById(map, id)) return "group";
  return map.features.find((f) => f.id === id)?.kind ?? null;
}

/** How many of each kind are picked, in a fixed order. */
export function kindCounts(map: MapFile, items: readonly string[]): [PickKind, number][] {
  const order: PickKind[] = ["marker", "label", "path", "zone", "route", "group"];
  const counts = new Map<PickKind, number>();
  for (const id of items) {
    const k = kindOfItem(map, id);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return order.filter((k) => counts.has(k)).map((k) => [k, counts.get(k)!]);
}

/** The chips' words: "3 markers", "1 zone". */
export function kindWords(kind: PickKind, count: number): string {
  const one: Record<PickKind, string> = {
    marker: "marker",
    label: "label",
    path: "path",
    zone: "zone",
    route: "route",
    group: "group",
  };
  return `${count} ${one[kind]}${count === 1 ? "" : "s"}`;
}

/** The picked items, keeping only one kind or leaving one out. */
export function withKind(map: MapFile, items: readonly string[], kind: PickKind, keep: boolean) {
  return items.filter((id) => (kindOfItem(map, id) === kind) === keep);
}

/** The features the picked items stand for. */
export function pickedFeatures(map: MapFile, items: readonly string[]): MapFeature[] {
  const ids = new Set(items.flatMap((id) => featureIds(map, id)));
  return map.features.filter((f) => ids.has(f.id));
}

/**
 * What all of some features share: the value when they all have the same, "mixed" when they
 * differ, or null when none of them has the setting (`read` gives undefined for those).
 */
export function shared<T>(
  features: readonly MapFeature[],
  read: (f: MapFeature) => T | undefined,
): T | "mixed" | null {
  let first: { value: T } | null = null;
  for (const f of features) {
    const value = read(f);
    if (value === undefined) continue;
    if (!first) first = { value };
    else if (first.value !== value) return "mixed";
  }
  return first ? first.value : null;
}

/** What the panel can set on all the picked at once. */
export interface ManyChange {
  layer?: string;
  /** The style of the paths, and of the zones; null takes it away. */
  pathStyle?: string | null;
  zoneStyle?: string | null;
  /** The names of paths and zones written on the map, or not. */
  nameOnMap?: boolean;
  /** The colour and size of labels. */
  color?: string;
  size?: number;
}

/** The map with one change made to every picked item that has the setting. */
export function setOnAll(map: MapFile, items: readonly string[], change: ManyChange): MapFile {
  let next = map;
  if (change.layer !== undefined) {
    const layer = change.layer;
    if (!map.layers.some((l) => l.id === layer)) return map;
    for (const id of items) {
      if (groupById(next, id)) next = moveGroupTo(next, id, layer);
    }
    const lone = new Set(items.filter((id) => !groupById(map, id)));
    let left = false;
    next = {
      ...next,
      features: next.features.map((f) => {
        if (!lone.has(f.id) || f.layer === layer) return f;
        // A member taken to another layer leaves its group.
        if (f.group != null) left = true;
        return orderFeature({ ...f, layer, group: null });
      }),
    };
    if (left) next = tidyGroups(next);
  }
  const touched = new Set(items.flatMap((id) => featureIds(map, id)));
  const edit = (f: MapFeature): MapFeature => {
    if (!touched.has(f.id)) return f;
    let g = f as MapFeature & Record<string, unknown>;
    const style =
      g.kind === "path" ? change.pathStyle : g.kind === "zone" ? change.zoneStyle : undefined;
    if (style !== undefined) {
      g = { ...g };
      if (style) g.style = style;
      else delete g.style;
    }
    if ((g.kind === "path" || g.kind === "zone") && change.nameOnMap !== undefined) {
      g = { ...g };
      if (change.nameOnMap) delete g.nameOnMap;
      else g.nameOnMap = false;
    }
    if (g.kind === "label" && change.color !== undefined) g = { ...g, color: change.color };
    if (g.kind === "label" && change.size !== undefined) g = { ...g, size: change.size };
    return g === f ? f : orderFeature(g);
  };
  if (
    change.pathStyle !== undefined ||
    change.zoneStyle !== undefined ||
    change.nameOnMap !== undefined ||
    change.color !== undefined ||
    change.size !== undefined
  ) {
    next = { ...next, features: next.features.map(edit) };
  }
  return next;
}

/**
 * The map with a copy of each picked item, a group copied with its members; the copies keep
 * everything but their ids (and joins to paths that are not copied). Returns the copies' items.
 */
export function duplicateItems(
  map: MapFile,
  items: readonly string[],
  newId: () => string,
): { map: MapFile; items: string[] } {
  const ids = new Map<string, string>();
  for (const id of items) {
    for (const f of featureIds(map, id)) ids.set(f, newId());
    if (groupById(map, id)) ids.set(id, newId());
  }
  const groups = (map.groups ?? []).filter((g) => items.includes(g.id));
  const copies: MapFeature[] = [];
  for (const f of map.features) {
    const id = ids.get(f.id);
    if (!id) continue;
    const g = { ...f, id } as MapFeature & Record<string, unknown>;
    if (f.group != null) g.group = ids.get(f.group) ?? null;
    if (typeof g.startOn === "string") g.startOn = ids.get(g.startOn) ?? null;
    if (typeof g.endOn === "string") g.endOn = ids.get(g.endOn) ?? null;
    if (g.kind === "route") g.stops = (g.stops as string[]).map((s) => ids.get(s) ?? s);
    copies.push(orderFeature(g));
  }
  const groupCopies = groups.map((g) => ({ ...g, id: ids.get(g.id)! }));
  return {
    map: {
      ...map,
      features: [...map.features, ...copies],
      ...(groupCopies.length > 0 ? { groups: [...(map.groups ?? []), ...groupCopies] } : {}),
    },
    items: items.map((id) => ids.get(id) ?? id),
  };
}

/** What the panel for many shows: each setting all the picked share, "mixed", or null for none. */
export function manyShared(features: readonly MapFeature[]) {
  const lined = (kind: "path" | "zone") => (f: MapFeature) =>
    f.kind === kind ? (f.style ?? "") : undefined;
  return {
    layer: shared(features, (f) => f.layer),
    pathStyle: shared(features, lined("path")),
    zoneStyle: shared(features, lined("zone")),
    nameOnMap: shared(features, (f) =>
      f.kind === "path" || f.kind === "zone" ? f.nameOnMap !== false : undefined,
    ),
    color: shared(features, (f) =>
      f.kind === "label" ? (f.color ?? LABEL_LOOK.color) : undefined,
    ),
    size: shared(features, (f) => (f.kind === "label" ? (f.size ?? LABEL_LOOK.size) : undefined)),
  };
}

/** The features the picked items stand for, in the order they were picked (stage 55). */
export function featuresInPickOrder(map: MapFile, items: readonly string[]): MapFeature[] {
  const byId = new Map(map.features.map((f) => [f.id, f]));
  const seen = new Set<string>();
  const out: MapFeature[] = [];
  for (const id of items) {
    for (const f of featureIds(map, id)) {
      const feature = byId.get(f);
      if (feature && !seen.has(f)) {
        seen.add(f);
        out.push(feature);
      }
    }
  }
  return out;
}
