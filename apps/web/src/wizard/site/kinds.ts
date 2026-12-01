/** What a site is made of: the kinds of building, of district and of state, in plain words. */

export interface BuildingKind {
  id: string;
  title: string;
  /** Footprint in metres: along the street, and back from it. */
  w: number;
  d: number;
  /** What the building is for, in a short phrase for its card. */
  use: string;
  /** Wood burns and stone does not (a share of the buildings of this kind a fire takes). */
  burns: number;
  /** Counts as a home (its people are what a plague empties). */
  home?: boolean;
  /** Counts as a landmark (made by the Landmarks stage, not by the plots). */
  landmark?: boolean;
}

export const BUILDING_KINDS: readonly BuildingKind[] = [
  {
    id: "cottage",
    title: "Cottage",
    w: 5.5,
    d: 7,
    use: "a small family home",
    burns: 0.9,
    home: true,
  },
  { id: "house", title: "House", w: 7, d: 9, use: "a family home", burns: 0.8, home: true },
  {
    id: "townhouse",
    title: "Town house",
    w: 8,
    d: 12,
    use: "a merchant's home and shop",
    burns: 0.6,
    home: true,
  },
  {
    id: "manor",
    title: "Manor",
    w: 15,
    d: 17,
    use: "the home of a rich family",
    burns: 0.35,
    home: true,
  },
  { id: "workshop", title: "Workshop", w: 9, d: 12, use: "a craftsman's workshop", burns: 0.8 },
  { id: "smithy", title: "Smithy", w: 8, d: 10, use: "a smith's forge", burns: 0.7 },
  { id: "inn", title: "Inn", w: 12, d: 16, use: "an inn with a stable", burns: 0.6 },
  { id: "barn", title: "Barn", w: 10, d: 16, use: "a barn for the harvest", burns: 0.9 },
  { id: "granary", title: "Granary", w: 9, d: 9, use: "a store of grain", burns: 0.5 },
  { id: "warehouse", title: "Warehouse", w: 12, d: 26, use: "a warehouse for goods", burns: 0.5 },
  { id: "mill", title: "Mill", w: 8, d: 11, use: "a mill on the water", burns: 0.5 },
  { id: "stable", title: "Stable", w: 8, d: 14, use: "stables", burns: 0.9 },
  { id: "barracks", title: "Barracks", w: 14, d: 36, use: "quarters for the garrison", burns: 0.2 },
  { id: "temple", title: "Temple", w: 20, d: 34, use: "the temple", burns: 0.1, landmark: true },
  { id: "shrine", title: "Shrine", w: 6, d: 6, use: "a small shrine", burns: 0.3, landmark: true },
  {
    id: "market-hall",
    title: "Market hall",
    w: 14,
    d: 26,
    use: "the covered market",
    burns: 0.4,
    landmark: true,
  },
  {
    id: "town-hall",
    title: "Town hall",
    w: 18,
    d: 26,
    use: "where the town is governed",
    burns: 0.2,
    landmark: true,
  },
  {
    id: "guildhall",
    title: "Guildhall",
    w: 14,
    d: 18,
    use: "the hall of the guilds",
    burns: 0.2,
    landmark: true,
  },
  {
    id: "keep",
    title: "Keep",
    w: 26,
    d: 26,
    use: "the strongest tower, home of the lord",
    burns: 0.03,
    landmark: true,
  },
  {
    id: "palace",
    title: "Palace",
    w: 38,
    d: 46,
    use: "the seat of the ruler",
    burns: 0.08,
    landmark: true,
  },
  {
    id: "watchtower",
    title: "Watchtower",
    w: 7,
    d: 7,
    use: "a tower for the watch",
    burns: 0.05,
    landmark: true,
  },
  {
    id: "lighthouse",
    title: "Lighthouse",
    w: 7,
    d: 7,
    use: "a light for the ships",
    burns: 0.03,
    landmark: true,
  },
  {
    id: "mine-head",
    title: "Mine head",
    w: 11,
    d: 15,
    use: "the way down into the mine",
    burns: 0.6,
    landmark: true,
  },
  {
    id: "smelter",
    title: "Smelter",
    w: 12,
    d: 16,
    use: "where the ore is smelted",
    burns: 0.5,
    landmark: true,
  },
  {
    id: "chapel",
    title: "Chapel",
    w: 8,
    d: 14,
    use: "a village chapel",
    burns: 0.3,
    landmark: true,
  },
];
export const BUILDING_KIND = new Map(BUILDING_KINDS.map((k) => [k.id, k]));
export const buildingKind = (id: string): BuildingKind =>
  BUILDING_KIND.get(id) ?? BUILDING_KINDS[1]!;

/** Other kinds of object, for the cards. */
export const OBJECT_WORDS: Record<string, string> = {
  street: "Street",
  lane: "Lane",
  road: "Road",
  track: "Track",
  bridge: "Bridge",
  ford: "Ford",
  wall: "Wall",
  gate: "Gate",
  tower: "Tower",
  district: "District",
  field: "Field",
  tree: "Tree",
  square: "Square",
  well: "Well",
  quay: "Quay",
  pier: "Pier",
  boat: "Boat",
};

export const DISTRICT_KINDS = [
  { id: "market", title: "Market", colour: "#d9a441", about: "Trade, shops and the great square." },
  { id: "residential", title: "Homes", colour: "#9db98a", about: "Where most people live." },
  { id: "craft", title: "Crafts", colour: "#c07a4f", about: "Workshops, smithies and mills." },
  {
    id: "harbour",
    title: "Harbour",
    colour: "#5a9fd0",
    about: "The quays, warehouses and ship trade.",
  },
  { id: "temple", title: "Temple", colour: "#a98bd0", about: "The holy quarter." },
  {
    id: "rich",
    title: "Rich quarter",
    colour: "#e0c26a",
    about: "Manors and large houses on the best ground.",
  },
  {
    id: "poor",
    title: "Poor quarter",
    colour: "#a09584",
    about: "Crowded homes on low or outlying ground.",
  },
  {
    id: "military",
    title: "Citadel",
    colour: "#8a8f9b",
    about: "The keep, the barracks and their yards.",
  },
  {
    id: "suburb",
    title: "Suburb",
    colour: "#b9b07a",
    about: "Houses and yards outside the walls.",
  },
] as const;
export type DistrictKind = (typeof DISTRICT_KINDS)[number]["id"];
export const DISTRICT_KIND = new Map<string, (typeof DISTRICT_KINDS)[number]>(
  DISTRICT_KINDS.map((k) => [k.id, k]),
);

/** The states an object can be in at a year. */
export const OBJECT_STATES = [
  { id: "standing", title: "Standing" },
  { id: "damaged", title: "Damaged" },
  { id: "burnt", title: "Burnt" },
  { id: "empty", title: "Empty" },
  { id: "abandoned", title: "Abandoned" },
  { id: "ruined", title: "Ruined" },
  { id: "overgrown", title: "Overgrown ruin" },
  { id: "removed", title: "Pulled down" },
] as const;
export type ObjectState = (typeof OBJECT_STATES)[number]["id"];
export const STATE_WORDS = Object.fromEntries(OBJECT_STATES.map((s) => [s.id, s.title])) as Record<
  ObjectState,
  string
>;

/** The size of a place, from the people it has at its largest. */
export const SITE_CLASSES = [
  { id: "hamlet", title: "Hamlet", maxPop: 300 },
  { id: "village", title: "Village", maxPop: 1500 },
  { id: "town", title: "Town", maxPop: 8000 },
  { id: "city", title: "City", maxPop: 30000 },
  { id: "great", title: "Great city", maxPop: Infinity },
] as const;
export type SiteClassId = (typeof SITE_CLASSES)[number]["id"];
export const siteClassOf = (pop: number): (typeof SITE_CLASSES)[number] =>
  SITE_CLASSES.find((c) => pop < c.maxPop) ?? SITE_CLASSES[SITE_CLASSES.length - 1]!;
/** Districts begin with the towns. */
export const DISTRICTS_FROM_POP = 1500;

/** How a culture builds, by climate: the roofs and walls the map draws. */
export const STYLES = [
  { id: "timber", title: "Timber and thatch", wall: "#b79b72", roof: "#8a6a3f", edge: "#4a3a24" },
  { id: "stone", title: "Stone and slate", wall: "#c3bdb0", roof: "#6d727c", edge: "#3c3f47" },
  { id: "adobe", title: "Adobe and flat roofs", wall: "#d9bf94", roof: "#c9a577", edge: "#6e5535" },
  { id: "tile", title: "Plaster and red tile", wall: "#e2d6bd", roof: "#b2553a", edge: "#5c2f22" },
  { id: "log", title: "Log and turf", wall: "#a2845a", roof: "#5f7a49", edge: "#3b3320" },
] as const;
export type StyleId = (typeof STYLES)[number]["id"];
