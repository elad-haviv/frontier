/**
 * What an area of the surface holds, before it is opened as a region: how much of it is land, which
 * of the surface's towns and roads it would carry in, and which states it covers. A coarse look
 * (a grid of samples), cheap enough to redo as the author moves the outline.
 */
import { cellAt, makeGrid } from "../core/grid.ts";
import type { WorldInputs } from "../core/worldState.ts";
import { type Vec3 } from "../core/util.ts";
import { OCEAN } from "../stages/biomes.ts";
import type { SurfaceData } from "../travel/world.ts";
import { localCellAt, makeLocalGrid } from "./local.ts";

export interface AreaSummary {
  /** Share of the area that is land, 0..1. */
  land: number;
  towns: string[];
  roads: number;
  states: number;
}

const EARTH_RADIUS_KM = 6371;

export function describeArea(
  surface: SurfaceData,
  inputs: Pick<WorldInputs, "planet" | "featureMeta">,
  centre: Vec3,
  widthKm: number,
): AreaSummary | null {
  const r = surface.rasters;
  const height = (r["erosion.height"] ?? r["height.v0"]) as Float32Array | undefined;
  const biome = r["biomes.class"] as Uint8Array | undefined;
  if (!height || !biome) return null;
  const state = r["civilisations.state"] as Uint8Array | undefined;
  const radiusKm = EARTH_RADIUS_KM * inputs.planet.radiusEarth;
  const sg = makeGrid(surface.n);
  const g = makeLocalGrid(centre, widthKm, 24, radiusKm);
  let land = 0;
  const states = new Set<number>();
  for (let i = 0; i < g.count; i++) {
    const c = cellAt(sg, g.x[i]!, g.y[i]!, g.z[i]!);
    if (height[c]! > inputs.planet.seaLevelM && biome[c] !== OCEAN) {
      land++;
      if (state && state[c]! > 0) states.add(state[c]!);
    }
  }
  const towns: string[] = [];
  let roads = 0;
  for (const f of surface.features) {
    if (f.kind === "settlement" && f.geom === "point") {
      if (f.props["ruin"] === true) continue;
      if (localCellAt(g, f.position as Vec3) >= 0)
        towns.push(inputs.featureMeta[f.id]?.name?.trim() || String(f.props["name"] ?? "A town"));
    } else if (f.kind === "road" && f.geom === "path") {
      if (f.points.some((p) => localCellAt(g, p as Vec3) >= 0)) roads++;
    }
  }
  return { land: land / g.count, towns, roads, states: states.size };
}

/** "About 25% land, 1 town (Dihald), 2 roads, 1 state". */
export function areaText(a: AreaSummary): string {
  const pct = a.land < 0.01 ? "No land" : `About ${Math.round(a.land * 100)}% land`;
  const towns =
    a.towns.length === 0
      ? "no towns"
      : `${a.towns.length} ${a.towns.length === 1 ? "town" : "towns"} (${a.towns.slice(0, 3).join(", ")}${a.towns.length > 3 ? ", …" : ""})`;
  return `${pct} · ${towns} · ${a.roads} ${a.roads === 1 ? "road" : "roads"} · ${a.states} ${a.states === 1 ? "state" : "states"}`;
}
