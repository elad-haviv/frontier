import { CreateWorldRequest, SaveWorldRequest, WORLD_MAX_BYTES, WorldId } from "@frontier/schema";
import { z } from "zod";
import { ApiError } from "../errors.js";
import type { Services } from "../app.js";
import type { RouteApp } from "../projects/facade.js";

const IdParam = z.object({ id: WorldId });
/** The envelope around a record of at most `WORLD_MAX_BYTES`; the store checks the record itself. */
const bodyLimit = WORLD_MAX_BYTES + 64 * 1024;

export function worldRoutes(app: RouteApp, s: Services): void {
  const load = async (id: string) => {
    const world = await s.worlds.get(id);
    if (!world) throw new ApiError("not_found", "There is no such world.");
    return world;
  };

  app.get("/api/worlds", async () => ({
    worlds: (await s.worlds.list()).map(({ id, name, updatedAt, revision }) => ({
      id,
      name,
      updatedAt,
      revision,
    })),
  }));

  app.get("/api/worlds/:id", async (request) => ({
    world: await load(IdParam.parse(request.params).id),
  }));

  app.post("/api/worlds", { bodyLimit }, async (request) => ({
    world: await s.worlds.create(CreateWorldRequest.parse(request.body)),
  }));

  app.put("/api/worlds/:id", { bodyLimit }, async (request) => ({
    world: await s.worlds.save(
      IdParam.parse(request.params).id,
      SaveWorldRequest.parse(request.body),
    ),
  }));

  app.delete("/api/worlds/:id", async (request) => {
    await s.worlds.remove(IdParam.parse(request.params).id);
    return { ok: true };
  });
}
