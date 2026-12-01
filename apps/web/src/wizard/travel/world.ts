/**
 * The surface as a travel map, and the places a route can start or end at. Pure: takes the rasters
 * and features of a built world (a frame, or a pipeline's outputs) and the world's inputs.
 */
import { type Grid, type Raster, cellAt, makeGrid } from "../core/grid.ts";
import { type Feature, type Vec3, type WorldInputs, featureAnchor } from "../core/index.ts";
import type { MonthlyName, TravelPlace, TravelWorld } from "./model.ts";

/** The rasters and features of a built surface. A `Frame` is one. */
export interface SurfaceData {
  n: number;
  rasters: Readonly<Record<string, Raster>>;
  features: readonly Feature[];
}

const EARTH_RADIUS_KM = 6371;
const LAYER: Record<MonthlyName, string> = {
  temp: "temp",
  snow: "snow",
  seaice: "seaice",
  precip: "precip",
  windU: "windU",
  windV: "windV",
};

/** The raster for a month of a monthly layer (month 0..11), looked up in a set of rasters. */
export function monthlyFrom(
  rasters: Readonly<Record<string, Raster | undefined>>,
): TravelWorld["monthly"] {
  return (name, month) => rasters[`climate.${LAYER[name]}.${String(month + 1).padStart(2, "0")}`];
}

/** The kinds of feature a route can start or end at. */
const PLACE_KINDS = new Set(["settlement", "fort"]);

/** Names and positions of the places of a map: living settlements, forts and places the author added. */
export function placesOf(
  features: readonly Feature[],
  inputs: Pick<WorldInputs, "featureMeta" | "userFeatures">,
  extra: readonly {
    id: string;
    kind: string;
    position: Vec3;
    props: Record<string, unknown>;
  }[] = [],
): TravelPlace[] {
  const out: TravelPlace[] = [];
  const seen = new Set<string>();
  const push = (id: string, kind: string, position: Vec3, props: Record<string, unknown>) => {
    if (seen.has(id)) return;
    if (props["ruin"] === true) return;
    const named = inputs.featureMeta[id]?.name?.trim();
    const made = typeof props["name"] === "string" ? props["name"].trim() : "";
    const name = named || made;
    seen.add(id);
    out.push({ id, name: name || `Unnamed ${kind}`, kind, position });
  };
  for (const f of features) {
    if (!PLACE_KINDS.has(f.kind) || f.geom !== "point") continue;
    push(f.id, f.kind, featureAnchor(f), f.props);
  }
  for (const u of inputs.userFeatures) {
    if (u.kind === "settlement" || u.kind === "landmark" || u.kind === "custom")
      push(u.id, u.kind, u.position, u.props);
  }
  for (const e of extra) push(e.id, e.kind, e.position, e.props);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** The surface as a travel map, or null when the stages it needs (heights, water, biomes) have not run. */
export function travelWorldOfSurface(
  data: SurfaceData,
  inputs: Pick<WorldInputs, "planet" | "featureMeta" | "userFeatures">,
): TravelWorld | null {
  const r = data.rasters;
  const height = (r["erosion.height"] ?? r["height.v0"]) as Float32Array | undefined;
  const biome = r["biomes.class"] as Uint8Array | undefined;
  const river = r["water.river"] as Uint8Array | undefined;
  const lake = r["water.lake"] as Uint8Array | undefined;
  if (!height || !biome || !river || !lake) return null;
  const grid: Grid = makeGrid(data.n);
  const road = (r["civilisations.road"] as Uint8Array | undefined) ?? null;
  return {
    grid,
    radiusKm: EARTH_RADIUS_KM * inputs.planet.radiusEarth,
    seaLevelM: inputs.planet.seaLevelM,
    height,
    biome,
    river,
    lake,
    road,
    monthly: monthlyFrom(r),
    cellAt: (v) => cellAt(grid, v[0], v[1], v[2]),
    places: placesOf(data.features, inputs),
  };
}
