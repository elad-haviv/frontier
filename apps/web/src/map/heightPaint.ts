/**
 * Painting the height map (2026-12-10): the terrain's height picture kept as a heat map item, so
 * the heat map brushes paint the heights. The heat map whose picture is the terrain's is the
 * height map's; a change to its picture or its range is carried to the terrain.
 */
import type { MapFile, MapImage, MapTerrain } from "@frontier/schema";

/** A new height map's heights, in metres: deep sea to high mountains, the sea at 0 m. */
export const HEIGHT_BLANK: [number, number] = [-2000, 3000];
/** Where 0 m lies in that range, as the terrain's sea level. */
export const HEIGHT_BLANK_SEA = 0.4;

/** The heat map item that is the terrain's height map, if it is painted as one. */
export function heightItem(map: MapFile): MapImage | undefined {
  const image = map.terrain?.image;
  return image ? map.images.find((i) => i.heat && i.path === image) : undefined;
}

/**
 * The terrain for a height map painted as this heat map item: a blank one in metres with the sea
 * at 0 m, or the terrain it was copied from, now reading the copy (which is never inverted, and
 * no longer a guess or built from hints).
 */
export function paintedTerrain(
  was: MapTerrain | null | undefined,
  item: Pick<MapImage, "path" | "extent">,
): MapTerrain {
  if (!was) {
    return {
      image: item.path,
      extent: item.extent,
      range: HEIGHT_BLANK,
      rangeUnit: "m",
      seaLevel: HEIGHT_BLANK_SEA,
    };
  }
  const { invert: _i, guessed: _g, generated: _b, ...rest } = was;
  void _i;
  void _g;
  void _b;
  return { ...rest, image: item.path, extent: item.extent };
}

/**
 * Carries a change of the height map's heat map item to the terrain: a picture saved anew, or a
 * new range. Anything else is kept as it is.
 */
export function linkTerrain(prev: MapFile | null, next: MapFile): MapFile {
  const item = prev ? heightItem(prev) : undefined;
  if (!item || !next.terrain || next.terrain.image !== prev!.terrain!.image) return next;
  const now = next.images.find((i) => i.id === item.id);
  if (!now?.heat) return next;
  const range = now.heat.range;
  const sameRange = item.heat!.range[0] === range[0] && item.heat!.range[1] === range[1];
  if (now.path === item.path && sameRange) return next;
  return {
    ...next,
    terrain: {
      ...next.terrain,
      image: now.path,
      ...(next.terrain.range || !sameRange
        ? { range: [range[0], range[1]] as [number, number] }
        : {}),
    },
  };
}
