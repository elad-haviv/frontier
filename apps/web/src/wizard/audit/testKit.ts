/** Small builders for tests of the audit. */
import { type WorldInputs } from "../core/index.ts";
import { newRegion } from "../region/schema.ts";

export const newRegionAt = (
  id: string,
  name: string,
  centre: [number, number, number],
  widthKm: number,
): WorldInputs["regions"][number] => newRegion(id, name, centre, widthKm);
