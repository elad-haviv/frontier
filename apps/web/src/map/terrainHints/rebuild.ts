/**
 * A height map from hints, built at full size and saved in the library: what Use in the Terrain
 * dialog does, and Build again on the map page (stage 40), which builds the same hints with the
 * same settings and seed without opening the dialog.
 */
import { planarSpace } from "@frontier/schema";
import type { MapFeature, MapFile, MapImage, MapStyle, MapTerrain } from "@frontier/schema";
import { mapImageUrl } from "../../api.ts";
import type { ProjectWork } from "../../projectWork.ts";
import { openPicture } from "../findAreas/client.ts";
import { imageFromHints } from "./client.ts";
import { hintsHash } from "./hash.ts";
import { inUse } from "./page.ts";
import type { HintsImage } from "./protocol.ts";
import { resolvedHints, type Hint } from "./tied.ts";
import { type BuildSettings, DEFAULT_SETTINGS } from "./types.ts";

/** The settings a built height map was built with, or the defaults. */
export function settingsOf(map: Pick<MapFile, "terrain">): BuildSettings {
  const g = map.terrain?.generated;
  if (!g) return DEFAULT_SETTINGS;
  return {
    seed: g.seed,
    rough: g.rough,
    sharp: g.sharp,
    erosion: g.erosion,
    detail: g.detail as 1 | 2 | 3,
    carve: g.carve,
    lakes: g.lakes,
  };
}

/** The built image as a PNG file to upload, named after the map. */
export function heightsFile(title: string, png: Uint8Array): File {
  const base = (title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "map").toLowerCase();
  return new File([png as BlobPart], `${base.replace(/\s+/g, "-")}-heights-generated.png`, {
    type: "image/png",
  });
}

/** The terrain of a built image saved at `path`, with what it was built from. */
export function terrainOf(
  image: HintsImage,
  path: string,
  settings: BuildSettings,
  used: readonly Hint[],
  top: { value: number; unit: string } | null,
): MapTerrain {
  const high = image.high > 0 ? image.high : 1;
  return {
    image: path,
    seaLevel: Math.round(image.seaLevel * 1000) / 1000,
    ...(top
      ? {
          range: [Math.round((image.low / high) * top.value), Math.round(top.value)] as [
            number,
            number,
          ],
          rangeUnit: top.unit,
        }
      : {}),
    generated: {
      from: "hints",
      ...settings,
      hints: hintsHash(used),
      solve: image.solve,
      coast: image.checks.coast === null ? null : Math.round(image.checks.coast * 1000) / 1000,
      rivers: [image.checks.drain, image.checks.rivers],
    },
  };
}

/** The picture's natural width, to build at (at most 2048). */
const naturalWidth = (url: string) =>
  new Promise<number | null>((done) => {
    const el = new Image();
    el.onload = () => done(el.naturalWidth || null);
    el.onerror = () => done(null);
    el.src = url;
  });

/**
 * Build again: the map's hints as a build uses them now (tied features as drawn), the same
 * settings and seed and the same top height, built at full size and saved in the library of the
 * project the work began in. Returns the terrain and how many hints it was built from.
 */
export async function buildAgain(
  work: ProjectWork,
  map: MapFile,
  picture: MapImage,
  drawn: readonly MapFeature[],
  styles: readonly MapStyle[],
): Promise<{ terrain: MapTerrain; count: number }> {
  const url = mapImageUrl(picture.path, 4096);
  const ext = picture.extent;
  const used = resolvedHints(planarSpace(map.space), map.terrainHints ?? [], drawn, styles);
  const settings = settingsOf(map);
  const [size, natural] = await Promise.all([
    openPicture({ type: "open", url, round: false }),
    naturalWidth(url),
  ]);
  const image = await imageFromHints({
    url,
    hints: inUse(used, ext, size.w, size.h),
    settings,
    width: Math.min(2048, natural ?? size.w),
  });
  const { path } = await work.api.upload(heightsFile(map.title, image.png));
  const t = map.terrain;
  const top = t?.range ? { value: t.range[1], unit: t.rangeUnit ?? "m" } : null;
  return {
    terrain: terrainOf(image, path, settings, used, top),
    count: used.filter((h) => h.state === "accepted").length,
  };
}
