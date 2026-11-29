/**
 * Worlds (the World Wizard): each is a small JSON document of the author's inputs. The server keeps
 * it as a working file and checks only its envelope; `inputs` is opaque to it. Not lore.
 */
import { z } from "zod";

/** The most a world's saved record may take, as JSON. */
export const WORLD_MAX_BYTES = 3 * 1024 * 1024;

export const WorldId = z.string().regex(/^[a-z0-9]{8}$/);

const WorldName = z.string().trim().min(1).max(120);
const WorldInputs = z.record(z.unknown());

export const WorldRecord = z.object({
  id: WorldId,
  name: WorldName,
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Starts at 1 and goes up by one with every save. */
  revision: z.number().int().min(1),
  inputs: WorldInputs,
});
export type WorldRecord = z.infer<typeof WorldRecord>;

export const WorldListItem = WorldRecord.pick({
  id: true,
  name: true,
  updatedAt: true,
  revision: true,
});
export type WorldListItem = z.infer<typeof WorldListItem>;

export const WorldsResponse = z.object({ worlds: z.array(WorldListItem) });
export type WorldsResponse = z.infer<typeof WorldsResponse>;

export const WorldResponse = z.object({ world: WorldRecord });
export type WorldResponse = z.infer<typeof WorldResponse>;

export const CreateWorldRequest = z.object({ name: WorldName, inputs: WorldInputs });
export type CreateWorldRequest = z.infer<typeof CreateWorldRequest>;

export const SaveWorldRequest = z.object({
  name: WorldName.optional(),
  inputs: WorldInputs,
  /** The revision this save started from; a save from an older one is refused. */
  revision: z.number().int().min(1),
});
export type SaveWorldRequest = z.infer<typeof SaveWorldRequest>;
