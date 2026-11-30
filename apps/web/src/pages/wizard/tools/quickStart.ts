/**
 * The quick start's pure parts: which seeds a gallery page shows for a preset, the inputs a
 * thumbnail is built from, and the picture of a built thumbnail. The thumbnails are made by the
 * real stages at a tiny grid size (the engine, `run` with n = THUMB_N), so what the card shows is
 * what picking it builds, only coarser.
 */
import {
  NOISE_PRESETS,
  type WorldInputs,
  colourCells,
  makeBuffer,
  makeGrid,
  makeRng,
  presetById,
  renderGlobe,
  updateInputs,
  worldOf,
} from "../../../wizard/index.ts";
import type { Frame } from "../../../wizard/engine/index.ts";

/** Cells along a cube face edge of a thumbnail's world: 6 x 16 x 16 = 1,536 cells. */
export const THUMB_N = 16;
export const SEEDS_PER_PAGE = 8;
/** The size of a thumbnail's picture in pixels. */
export const THUMB_PX = 112;

/**
 * The seeds of one gallery page for a preset: always the same for the same preset and page, so
 * coming back to a page shows the same worlds; different presets show different seeds.
 */
export function seedsFor(presetId: string, page: number, count = SEEDS_PER_PAGE): number[] {
  const rng = makeRng(7919, "quick-start", presetId, page);
  const seeds: number[] = [];
  while (seeds.length < count) {
    const s = 1 + Math.floor(rng.next() * 999_999);
    if (!seeds.includes(s)) seeds.push(s);
  }
  return seeds;
}

/**
 * The inputs a seed and preset make from the world as it is now. Hand work belongs to the old
 * world, and imports are a different way in, so both are left out: picking a card builds the
 * same thing its thumbnail shows.
 */
export function withSeedAndPreset(base: WorldInputs, seed: number, presetId: string): WorldInputs {
  const preset = presetById(presetId);
  return updateInputs(base, (d) => {
    d.seed = seed;
    d.edits = [];
    d.locks = d.locks.filter((l) => l.kind === "stage");
    const c = d.stages.crust;
    c.presetId = preset.id;
    c.source = "preset";
    c.landFraction = preset.landFraction;
    c.import = null;
    d.stages.height.import = null;
  });
}

/** The thumbnail's pixels (RGBA, a lit globe) from a built frame at THUMB_N. */
export function thumbPixels(frame: Frame, seaLevelM: number, size = THUMB_PX): Uint8ClampedArray {
  const world = worldOf(makeGrid(frame.n), frame.rasters, seaLevelM);
  const colours = colourCells("satellite", world);
  const buf = makeBuffer(size, size);
  renderGlobe(buf, world.grid, colours, { lon: 0.3, lat: 0.25, zoom: 1 }, { smooth: true });
  return buf.data as Uint8ClampedArray;
}

export const PRESET_CHOICES = NOISE_PRESETS.map((p) => ({
  id: p.id,
  name: p.name,
  blurb: p.blurb,
}));
