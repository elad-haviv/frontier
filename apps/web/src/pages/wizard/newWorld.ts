/** Making a world on the server: fresh inputs with a random seed, named, not built yet. */
import type { CreateWorldRequest, WorldResponse } from "@frontier/schema";
import { defaultInputs } from "../../wizard/index.ts";
import { lastMarkers, recordOf } from "./session.ts";

export const MAX_NAME = 120;

export async function makeWorld(
  api: { createWorld(name: string, inputs: CreateWorldRequest["inputs"]): Promise<WorldResponse> },
  name: string,
): Promise<string> {
  const clean = name.trim().slice(0, MAX_NAME) || "Untitled world";
  const seed = 1 + Math.floor(Math.random() * 999_999);
  // A new world starts with the marker set the author chose last (shapes if none yet).
  const res = await api.createWorld(
    clean,
    recordOf(defaultInputs(seed, clean), false, undefined, lastMarkers()),
  );
  return res.world.id;
}
