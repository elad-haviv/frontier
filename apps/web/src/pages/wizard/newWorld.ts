/** Making a world on the server: fresh inputs with a random seed, named, not built yet. */
import type { CreateWorldRequest, WorldResponse } from "@frontier/schema";
import { defaultInputs } from "../../wizard/index.ts";
import { type LibrarySet, SHAPES, markersForNewWorld } from "../../wizard/markers/sets.ts";
import { lastMarkers, recordOf } from "./session.ts";

export const MAX_NAME = 120;

/**
 * The marker set a new world starts with: the one the author chose last in this browser, when the
 * project's library has it and it is ready, else shapes. The library is asked only when there is
 * a set to look for; if it cannot be read the world starts with shapes.
 */
export async function startingMarkers(
  api: { markerSets?: () => Promise<{ sets: LibrarySet[] }> },
  last: string = lastMarkers(),
): Promise<string> {
  if (last === SHAPES || !api.markerSets) return SHAPES;
  try {
    return markersForNewWorld(last, (await api.markerSets()).sets);
  } catch {
    return SHAPES;
  }
}

export async function makeWorld(
  api: {
    createWorld(name: string, inputs: CreateWorldRequest["inputs"]): Promise<WorldResponse>;
    markerSets?: () => Promise<{ sets: LibrarySet[] }>;
  },
  name: string,
): Promise<string> {
  const clean = name.trim().slice(0, MAX_NAME) || "Untitled world";
  const seed = 1 + Math.floor(Math.random() * 999_999);
  const res = await api.createWorld(
    clean,
    recordOf(defaultInputs(seed, clean), false, undefined, await startingMarkers(api)),
  );
  return res.world.id;
}
