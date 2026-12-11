/**
 * What the buttons of a row in the Layers tab change (stage 60), with no React: locking features,
 * groups and images, and a feature's name typed in place.
 */
import {
  type MapFeature,
  type MapFile,
  orderFeature,
  orderGroup,
  orderImage,
} from "@frontier/schema";

/**
 * The map with these features, groups and images locked or unlocked. A lock that is off is left
 * out of the file. The same map comes back when nothing changes.
 */
export function lockItems(map: MapFile, ids: readonly string[], lock: boolean): MapFile {
  const want = new Set(ids);
  const is = (x: { locked?: boolean | undefined }) => x.locked === true;
  let changed = false;
  const features = map.features.map((f) => {
    if (!want.has(f.id) || is(f) === lock) return f;
    changed = true;
    return orderFeature({ ...f, locked: lock ? true : undefined });
  });
  const groups = map.groups?.map((g) => {
    if (!want.has(g.id) || is(g) === lock) return g;
    changed = true;
    return orderGroup({ ...g, locked: lock ? true : undefined });
  });
  const images = map.images.map((i) => {
    if (!want.has(i.id) || is(i) === lock) return i;
    changed = true;
    return orderImage({ ...i, locked: lock ? true : undefined });
  });
  if (!changed) return map;
  return { ...map, features, images, ...(groups ? { groups } : {}) };
}

/**
 * A feature's own name after its name was typed in its row: what is typed, or none when that is
 * nothing or its entry's title, so the entry's title shows again. A label keeps its words when
 * nothing is typed, as a label always has words. Null: no change.
 */
export function renamedLabel(
  feature: MapFeature,
  typed: string,
  entryTitle: string | null,
): { label: string | null } | null {
  const text = typed.trim();
  const now = feature.label ?? null;
  if (feature.kind === "label") return text && text !== now ? { label: text } : null;
  const next = !text || (entryTitle !== null && text === entryTitle) ? null : text;
  return next === now ? null : { label: next };
}
