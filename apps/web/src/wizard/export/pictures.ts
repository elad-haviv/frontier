/**
 * The pictures of a world for export: the satellite view and the height map as equirectangular
 * RGBA buffers (2:1, west edge at -180 degrees), from a frame of the engine. Pure; the screen turns
 * a buffer into a PNG.
 */
import {
  type Raster,
  type PixelBuffer,
  type ViewId,
  colourCells,
  heightsToGrey,
  makeGrid,
  renderEquirect,
  worldOf,
} from "../index.ts";

/** What a picture is made from: the rasters of one resolution and the sea level. */
export interface PictureSource {
  n: number;
  rasters: Record<string, Raster>;
  seaLevelM: number;
}

/** The world as one layer's colours, painted smoothly into a `width` by `width / 2` picture. */
export function layerPicture(source: PictureSource, view: ViewId, width: number): PixelBuffer {
  const grid = makeGrid(source.n);
  const world = worldOf(grid, source.rasters, source.seaLevelM);
  return renderEquirect(grid, colourCells(view, world), width, Math.round(width / 2), true);
}

export const satellitePicture = (source: PictureSource, width: number): PixelBuffer =>
  layerPicture(source, "satellite", width);

export interface HeightPicture {
  pixels: PixelBuffer;
  /** The metres black and white stand for. */
  lowM: number;
  highM: number;
  /** Where the sea is, as a grey from 0 to 1. */
  seaLevel: number;
}

/** The lowest and highest height of the world, in metres. */
export function heightRange(heights: Raster): { lowM: number; highM: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < heights.length; i++) {
    const v = heights[i]!;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return { lowM: Math.round(lo), highM: Math.round(hi) };
}

/** The height map: 8-bit grey, black the lowest ground (or sea floor), white the highest. */
export function heightPicture(source: PictureSource, width: number): HeightPicture | null {
  const heights = source.rasters["erosion.height"] ?? source.rasters["height.v0"];
  if (!heights) return null;
  const grid = makeGrid(source.n);
  const { lowM, highM } = heightRange(heights);
  const g = heightsToGrey(grid, heights, width, Math.round(width / 2), {
    lowM,
    highM,
    seaLevelM: source.seaLevelM,
  });
  return { pixels: g.pixels, lowM: g.lowM, highM: g.highM, seaLevel: g.seaLevel };
}
