/**
 * A picture of a map as it opens, for the embed in an entry (stage 44): the images and the
 * features, drawn once on canvases of their own, in the map's opening view.
 */
import type { ViewState } from "@frontier/geo";
import type { MapFeature, MapFile } from "@frontier/schema";
import { mapPicture } from "../../map/picture.ts";

export function drawOverlayPicture(input: {
  map: MapFile;
  view: ViewState;
  width: number;
  height: number;
  images: { id: string; extent: MapFile["images"][number]["extent"]; url: string }[];
  names: Record<string, { path: string; title: string }>;
}): Promise<Blob> {
  const { map, names } = input;
  const titleOf = (f: MapFeature) => f.label ?? (f.entry ? names[f.entry]?.title : undefined) ?? "";
  return mapPicture({
    map,
    state: input.view,
    width: input.width,
    height: input.height,
    scale: 1,
    images: input.images,
    overlay: {
      hidden: new Set(map.layers.filter((l) => !l.visible).map((l) => l.id)),
      iconFor: () => null,
      titleOf,
      biomes: { custom: [], patterns: true, soft: false },
    },
  });
}
