/** The resources of stage 8, by id and in words: shared by the stage and the views that draw it. */
export const RESOURCE_IDS = [
  "metals",
  "coal",
  "oil",
  "salt",
  "stone",
  "fertile",
  "timber",
  "fish",
  "water",
  "game",
] as const;
export type ResourceId = (typeof RESOURCE_IDS)[number];

export const RESOURCE_NAMES: Record<ResourceId, string> = {
  metals: "Metal ores",
  coal: "Coal",
  oil: "Oil and gas",
  salt: "Salt",
  stone: "Building stone",
  fertile: "Fertile soil",
  timber: "Timber",
  fish: "Fish",
  water: "Fresh water",
  game: "Game",
};

/** The layer id of a resource's raster. */
export const resourceLayer = (id: ResourceId): string => `resources.${id}`;

/** How a resource reads when the planet cannot have it. */
export const RESOURCE_NEEDS: Partial<Record<ResourceId, string>> = {
  coal: "land plants",
  oil: "life",
  fertile: "life on land",
  timber: "land plants",
  fish: "animals",
  game: "animals",
};
