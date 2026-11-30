/**
 * The layers and words of stage 10, Life, shared by the stage and the views that draw it (kept
 * apart from `life.ts` so the renderers do not pull in the whole engine).
 *
 * Layers:
 *   life.vegetation    0..1 float: how thickly plants (on land) and algae (in the sea) cover each cell
 *   life.habitability  0..1 float: how well people can live there              (read by Civilisations)
 *   life.crops         0..1 float: farming potential                           (read by Civilisations)
 *   life.pasture       0..1 float: grazing potential                           (read by Civilisations)
 *   life.range.<id>    Uint8, 0 where the species does not live, 30..100 where it does (how well)
 */
export const VEGETATION_LAYER = "life.vegetation";
export const HABITABILITY_LAYER = "life.habitability";
export const CROPS_LAYER = "life.crops";
export const PASTURE_LAYER = "life.pasture";

/** The maps of the whole world, as the Life layer's chooser lists them. */
export const LIFE_MAPS = [
  { layer: VEGETATION_LAYER, name: "Plant and algae cover", short: "Vegetation" },
  { layer: HABITABILITY_LAYER, name: "Where people can live", short: "Habitability" },
  { layer: CROPS_LAYER, name: "Farming potential", short: "Farmland" },
  { layer: PASTURE_LAYER, name: "Grazing potential", short: "Grazing" },
] as const;

const RANGE_PREFIX = "life.range.";
export const rangeLayer = (speciesId: string): string => `${RANGE_PREFIX}${speciesId}`;
export const isRangeLayer = (layer: string): boolean => layer.startsWith(RANGE_PREFIX);
/** The species a range layer belongs to, or undefined for any other layer. */
export const speciesOfLayer = (layer: string): string | undefined =>
  isRangeLayer(layer) ? layer.slice(RANGE_PREFIX.length) : undefined;

/** A range raster value from this on means the species lives there. */
export const PRESENT_FROM = 30;
/** What a brush stroke that adds to a range sets, and the one that takes away. */
export const RANGE_PAINT_ON = 100;
export const RANGE_PAINT_OFF = 0;

/** The feature kinds of the species, one per place in the food chain. */
export const SPECIES_KINDS = ["flora", "grazer", "predator"] as const;
export type SpeciesKind = (typeof SPECIES_KINDS)[number];
export const isSpeciesKind = (kind: string): kind is SpeciesKind =>
  (SPECIES_KINDS as readonly string[]).includes(kind);

export const SPECIES_KIND_WORDS: Record<SpeciesKind, { singular: string; plural: string }> = {
  flora: { singular: "Plant", plural: "Plants and algae" },
  grazer: { singular: "Grazer", plural: "Grazers" },
  predator: { singular: "Predator", plural: "Predators" },
};

/** The map's colour of a species' range, by its place in the food chain. */
export const SPECIES_RGB: Record<SpeciesKind, readonly [number, number, number]> = {
  flora: [70, 170, 70],
  grazer: [226, 170, 50],
  predator: [210, 70, 60],
};
