/**
 * The world's travelling (stage 47): `.frontier/travel.json` read through the library file client,
 * with Frontier's own speeds and day for everything it leaves out.
 */
import { TRAVEL, type TravelFile } from "@frontier/schema";
import { useMemo } from "react";
import { worldTravel, type WorldTravel } from "./findPaths/cost.ts";
import { useLibraryFile } from "../sync/libraryFile.ts";

export function useTravel(): {
  travel: WorldTravel;
  file: TravelFile | null;
  ready: boolean;
  error: string | null;
  change: (fn: (file: TravelFile) => TravelFile) => Promise<void>;
} {
  const file = useLibraryFile(TRAVEL);
  const value = file.value ?? null;
  const travel = useMemo(() => worldTravel(value), [value]);
  return {
    travel,
    file: value,
    ready: file.state === "ready",
    error: file.error,
    change: (fn) => file.client.change(fn),
  };
}
