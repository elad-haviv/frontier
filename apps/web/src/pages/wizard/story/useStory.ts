import { useEffect, useMemo } from "react";
import {
  type Constraint,
  type RouteResult,
  type SeasonReport,
  type TravelWorld,
  type Verdict,
  evaluate,
  evaluateAll,
  planRoute,
  resolve,
  seasonReport,
} from "../../../wizard/travel/index.ts";
import type { Vec3 } from "../../../wizard/index.ts";
import { fitMap } from "../features/store.ts";
import type { TravelDraw } from "../mapDraw.ts";
import type { StoryUi } from "./store.ts";

export type { TravelDraw };

export interface StoryData {
  /** The tool's own route: from A to B, by the way and in the season chosen. */
  tool: RouteResult | null;
  verdicts: Map<string, Verdict>;
  /** The statement open in the list, with what could be changed (worked out only for that one). */
  detail: Verdict | null;
  /** What the map shows for the tool or the focused statement. */
  shown: Pick<TravelDraw, "route" | "mode" | "a" | "b">;
  /** The four seasons of the tool's trip, compared. */
  seasons: SeasonReport | null;
  /** Changes when the map should turn to a new route (not for another season of the same one). */
  fitKey: string;
}

export function useStory(
  world: TravelWorld | null,
  constraints: readonly Constraint[],
  ui: StoryUi,
  showTool: boolean,
): StoryData {
  const aPos = world && ui.a ? resolve(ui.a, world) : null;
  const bPos = world && ui.b ? resolve(ui.b, world) : null;
  const tool = useMemo<RouteResult | null>(
    () =>
      world && aPos && bPos
        ? planRoute(world, {
            from: aPos.position,
            to: bPos.position,
            mode: ui.mode,
            season: ui.season,
            ends: [aPos.id ?? "", bPos.id ?? ""],
          })
        : null,
    [world, aPos?.position, bPos?.position, aPos?.id, bPos?.id, ui.mode, ui.season],
  );
  const seasons = useMemo<SeasonReport | null>(
    () =>
      world && aPos && bPos && tool?.ok && tool.mode !== "magic"
        ? seasonReport(
            world,
            {
              from: aPos.position,
              to: bPos.position,
              mode: ui.mode,
              season: ui.season,
              ends: [aPos.id ?? "", bPos.id ?? ""],
            },
            tool,
          )
        : null,
    [world, tool, aPos?.position, bPos?.position, aPos?.id, bPos?.id, ui.mode, ui.season],
  );
  const verdicts = useMemo(() => evaluateAll(constraints, world), [constraints, world]);
  const open = constraints.find((c) => c.id === ui.open) ?? null;
  const detail = useMemo(() => (world && open ? evaluate(open, world, true) : null), [world, open]);
  const focused = ui.focus ? (verdicts.get(ui.focus) ?? null) : null;
  const focusC = ui.focus ? (constraints.find((c) => c.id === ui.focus) ?? null) : null;
  const shown = useMemo<StoryData["shown"]>(() => {
    if (focusC && world) {
      const ends =
        focusC.kind === "travel"
          ? [
              resolve(focusC.from, world)?.position ?? null,
              resolve(focusC.to, world)?.position ?? null,
            ]
          : [resolve(focusC.place, world)?.position ?? null, null];
      return {
        route: focused?.route?.points ?? null,
        mode: focusC.kind === "travel" ? focusC.mode : "foot",
        a: ends[0] ?? null,
        b: ends[1] ?? null,
      };
    }
    if (!showTool) return { route: null, mode: ui.mode, a: null, b: null };
    return {
      route: tool?.ok ? tool.points : null,
      mode: ui.mode,
      a: aPos?.position ?? null,
      b: bPos?.position ?? null,
    };
  }, [focusC, focused, world, showTool, tool, ui.mode, aPos?.position, bPos?.position]);
  const pos = (v: Vec3 | null | undefined) => (v ? v.map((x) => x.toFixed(4)).join(",") : "-");
  const fitKey = shown.route
    ? `${ui.focus ?? "tool"}|${pos(shown.a)}|${pos(shown.b)}|${shown.mode}`
    : "";
  return { tool, verdicts, detail, shown, seasons, fitKey };
}

/** Turns the map to the route when a new one appears (new ends, a new way of travelling, or "Show the way"). */
export function useFitRoute(route: Vec3[] | null, key: string): void {
  useEffect(() => {
    if (route && route.length > 1) fitMap(route);
    // Only a new key is a new route; the same route in another season is not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
