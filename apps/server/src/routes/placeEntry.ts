import type { RouteApp } from "../projects/facade.js";
import { PlaceEntryRequest } from "../ai/placeEntry.js";
import type { Services } from "../app.js";
import { whileAsked } from "./writing.js";

export function placeEntryRoutes(app: RouteApp, s: Services): void {
  /**
   * The World Wizard's "Draft with AI" for one named place: a short entry from the facts the wizard
   * knows of it. Nothing is saved; the author accepts or discards the draft on the page.
   */
  app.post("/api/world/place-entry", async (request, reply) => {
    const input = PlaceEntryRequest.parse(request.body);
    return { draft: await s.placeEntry.write(input, { signal: whileAsked(reply) }) };
  });
}
