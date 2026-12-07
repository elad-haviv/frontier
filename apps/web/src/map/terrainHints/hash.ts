/**
 * A short hash of a map's terrain hints in use: what a built height map depends on. Kept in
 * `terrain.generated.hints`, it tells a height map from hints changed since: another device, a
 * review on this one, or (stage 40) a feature a hint is tied to that was moved, reshaped, removed,
 * restyled or renamed. Small and alone, without the finder or the builder, so the map page can
 * check it.
 */
import { planarSpace } from "@frontier/schema";
import type { MapFeature, MapFile, MapStyle, MapTerrain, MapTerrainHint } from "@frontier/schema";
import { type Hint, resolvedHints } from "./tied.ts";

function fnv(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) ^ (h2 >>> 15);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

/**
 * The hash of the hints as a build uses them (stage 40): give it the hints with each tied hint's
 * shape and name taken from its feature (`resolvedHints`, or the dialog's own). A tied hint is
 * known by its feature, so the hash does not depend on the id the dialog gave it.
 */
export function hintsHash(hints: readonly MapTerrainHint[]): string {
  const used = hints
    .filter((h) => h.state === "accepted")
    .map((h) => [
      h.by.startsWith("feature:") ? h.by : h.id,
      h.kind,
      h.at ?? null,
      h.points ?? null,
      h.h ?? null,
      h.h2 ?? null,
      h.strength ?? null,
      h.flip ?? null,
      h.name ?? null,
    ])
    .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1));
  return fnv(JSON.stringify(used));
}

/** The hash as builds before stage 40 kept it: of the hints as the map keeps them, no shapes. */
export function legacyHintsHash(hints: readonly MapTerrainHint[]): string {
  const used = hints
    .filter((h) => h.state === "accepted")
    .map((h) => [
      h.id,
      h.kind,
      h.at ?? null,
      h.points ?? null,
      h.h ?? null,
      h.h2 ?? null,
      h.strength ?? null,
      h.flip ?? null,
    ])
    .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1));
  return fnv(JSON.stringify(used));
}

type Mapish = Pick<MapFile, "space"> & {
  terrain?: MapTerrain | null | undefined;
  terrainHints?: readonly MapTerrainHint[] | undefined;
};

/** The hints of a map as a build uses them, with its features as drawn now. */
export function hintsInUse(
  map: Mapish,
  drawn: readonly MapFeature[],
  styles: readonly MapStyle[],
): Hint[] {
  return resolvedHints(planarSpace(map.space), map.terrainHints ?? [], drawn, styles);
}

/**
 * Whether a terrain built from hints was built from other hints than the map has now. A height
 * map built before stage 40 kept the older hash, which knows nothing of the features: it is
 * checked by that until it is stamped again (`restamped`) or built again.
 */
export function hintsChanged(
  map: Mapish,
  drawn: readonly MapFeature[],
  styles: readonly MapStyle[],
): boolean {
  const g = map.terrain?.generated;
  if (!g) return false;
  if (!g.solve) return g.hints !== legacyHintsHash(map.terrainHints ?? []);
  return g.hints !== hintsHash(hintsInUse(map, drawn, styles));
}

/**
 * A height map built before stage 40 that is up to date by the older hash, stamped with the new
 * one, so it does not show as out of date only because the hash changed (and so a feature moved
 * from now on is seen). It was built with the smooth slope, which it says. Null when there is
 * nothing to stamp: not built from hints, built since stage 40, or out of date already.
 */
export function restamped(
  map: Mapish,
  drawn: readonly MapFeature[],
  styles: readonly MapStyle[],
): MapTerrain | null {
  const t = map.terrain;
  const g = t?.generated;
  if (!t || !g || g.solve) return null;
  if (g.hints !== legacyHintsHash(map.terrainHints ?? [])) return null;
  return {
    ...t,
    generated: { ...g, solve: "laplace", hints: hintsHash(hintsInUse(map, drawn, styles)) },
  };
}
