/**
 * How fast people get about in this world (stage 47): `.frontier/travel.json`, one per project,
 * edited in Settings › Travel. Hours travelled in a day, what a day is called, and for each of the
 * four ways of travelling its own name and speeds. Everything left out is Frontier's own value, so
 * a world that changes nothing has no file at all. Find paths reads it for every route.
 */
import { z } from "zod";
import {
  type LibraryFileKind,
  mergeLibraryFile,
  type ParsedLibraryFile,
  parseLibraryFile,
  serialiseLibraryFile,
} from "./libraryFiles.js";

export const TRAVEL_FILE = ".frontier/travel.json";

/** The four ways of travelling Find paths knows. */
export const TRAVEL_WAYS = ["foot", "horse", "cart", "ship"] as const;
export type TravelWay = (typeof TRAVEL_WAYS)[number];

/** A speed in km an hour: up to a fast ship or a flying mount on a road. */
const Kmh = z.number().min(0).max(200);

/** The speeds of one way that are the world's own; each left out is Frontier's. */
export const TravelWaySpeeds = z
  .object({
    id: z.enum(TRAVEL_WAYS),
    /** As in "about 3 days ‹by cart›": "on a kelpie". */
    name: z.string().trim().min(1).max(40).optional(),
    open: Kmh.optional(),
    forest: Kmh.optional(),
    marsh: Kmh.optional(),
    road: Kmh.optional(),
    /** Through a river with no bridge. */
    ford: Kmh.optional(),
    /** Over the sea; 0: it cannot cross it. */
    sea: Kmh.optional(),
    /** The steepest grade it can take, as a fraction. */
    steepest: z.number().min(0.01).max(2).optional(),
  })
  .passthrough();
export type TravelWaySpeeds = z.infer<typeof TravelWaySpeeds>;

export const TravelFile = z
  .object({
    version: z.literal(1),
    /** Hours travelled in a day; left out: 8. */
    hoursADay: z.number().min(1).max(24).optional(),
    /** What a day is called, one and many: "day", "days"; left out: those. */
    day: z.string().trim().min(1).max(24).optional(),
    days: z.string().trim().min(1).max(24).optional(),
    ways: z.array(TravelWaySpeeds).max(TRAVEL_WAYS.length),
  })
  .passthrough()
  .superRefine((file, ctx) => {
    const seen = new Set<string>();
    for (const w of file.ways) {
      if (seen.has(w.id)) {
        ctx.addIssue({ code: "custom", message: `"${w.id}" is listed twice.` });
        return;
      }
      seen.add(w.id);
    }
  });
export type TravelFile = z.infer<typeof TravelFile>;

/** The travel file's entry in the table of library files. */
export const TRAVEL: LibraryFileKind<TravelFile> = {
  name: "travel",
  path: TRAVEL_FILE,
  label: "Travel",
  noun: "travel speeds",
  schema: TravelFile,
  list: "ways",
  topKeys: ["version", "hoursADay", "day", "days", "ways"],
  itemKeys: ["id", "name", "open", "forest", "marsh", "road", "ford", "sea", "steepest"],
  key: (item) => (item as TravelWaySpeeds).id,
  conflict: "travel_changed_on_both",
  empty: () => ({ version: 1, ways: [] }),
};

export const parseTravel = (text: string): ParsedLibraryFile<TravelFile> =>
  parseLibraryFile(TRAVEL, text);
export const serialiseTravel = (file: TravelFile): string => serialiseLibraryFile(TRAVEL, file);
export const mergeTravel = (
  base: TravelFile,
  mine: TravelFile,
  theirs: TravelFile,
): { file: TravelFile; clashes: string[] } => mergeLibraryFile(TRAVEL, base, mine, theirs);
