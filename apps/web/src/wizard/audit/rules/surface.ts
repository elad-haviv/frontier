/**
 * Surface rules: the land, the water and the places, read from the rasters and features of the built
 * world. They say nothing before the world is built. Every threshold is a share of the area or a
 * distance on the planet, never a count of cells, so the preview and the full build agree.
 */
import { type Grid, type Raster, cellAt, makeGrid } from "../../core/grid.ts";
import { type Feature, type Vec3, maxMountainM } from "../../core/index.ts";
import {
  ALPINE,
  COAST,
  FOREST,
  GRASSLAND,
  ICE,
  JUNGLE,
  OCEAN,
  ROCK,
  SAND,
  SAVANNA,
  SCRUB,
  TAIGA,
  WETLAND,
  whittakerKind,
} from "../../stages/biomes.ts";
import { BIOME_NAMES } from "../../render/index.ts";
import { centroidOf, clusters, finding, keyAt, placeWords, whereAt } from "../helpers.ts";
import type { AuditContext, AuditRule } from "../types.ts";

const EARTH_KM = 6371;

interface Surface {
  grid: Grid;
  r: Readonly<Record<string, Raster>>;
  height: Raster;
  sea: number;
  land: Uint8Array;
  features: readonly Feature[];
  kmPerCell: number;
}

function surface(ctx: AuditContext): Surface | null {
  const s = ctx.surface;
  if (!s) return null;
  const height = s.rasters["erosion.height"] ?? s.rasters["height.v0"];
  if (!height) return null;
  const grid = makeGrid(s.n);
  const sea = ctx.inputs.planet.seaLevelM;
  const land = new Uint8Array(grid.count);
  for (let i = 0; i < grid.count; i++) land[i] = height[i]! > sea ? 1 : 0;
  return {
    grid,
    r: s.rasters,
    height,
    sea,
    land,
    features: s.features,
    kmPerCell: grid.cellWidth * EARTH_KM * ctx.inputs.planet.radiusEarth,
  };
}

const biomeName = (k: number): string => (BIOME_NAMES[k] ?? "unknown").toLowerCase();

/** How wet a biome is, 0 (desert) to 4 (rainforest); -1 for the kinds the temperature decides. */
function wetness(k: number): number {
  if (k === SAND || k === ROCK) return 0;
  if (k === SCRUB) return 1;
  if (k === GRASSLAND || k === SAVANNA) return 2;
  if (k === FOREST || k === TAIGA) return 3;
  if (k === JUNGLE) return 4;
  return -1;
}

// ---- A biome the climate does not give -----------------------------------------------------------------------------

export const biomeVsClimate: AuditRule = {
  id: "surface.biome-vs-climate",
  level: "surface",
  kind: "climate",
  needsSurface: true,
  title: "A biome the climate does not explain",
  about: "A desert where the rain says forest, a rainforest where it is dry, ice where it is warm.",
  check(ctx) {
    const sf = surface(ctx);
    if (!sf || ctx.inputs.stages.biomes.model !== "whittaker") return [];
    const { grid, r } = sf;
    const biome = r["biomes.class"];
    const tMean = r["climate.temp.mean"];
    const tMin = r["climate.temp.min"];
    const tMax = r["climate.temp.max"];
    const rain = r["climate.precip.annual"];
    if (!biome || !tMean || !tMin || !tMax || !rain) return [];
    const wrong = new Uint8Array(grid.count);
    let landCells = 0;
    for (let i = 0; i < grid.count; i++) {
      if (!sf.land[i]) continue;
      landCells++;
      const have = biome[i]!;
      if (have === OCEAN || have === COAST || have === WETLAND) continue;
      const want = whittakerKind({
        tMean: tMean[i]!,
        tMin: tMin[i]!,
        tMax: tMax[i]!,
        precip: rain[i]!,
        altM: sf.height[i]! - sf.sea,
      });
      const a = wetness(have);
      const b = wetness(want);
      const iceWarm = have === ICE && tMax[i]! > 8;
      const dry = a >= 0 && b >= 0 && Math.abs(a - b) >= 3;
      const missingIce = want === ICE && have !== ICE && have !== ALPINE && tMax[i]! < -5;
      if (iceWarm || dry || missingIce) wrong[i] = 1;
    }
    const minCells = Math.max(2, Math.round(landCells * 0.004));
    const out = [];
    for (const group of clusters(grid, (i) => wrong[i] === 1)
      .filter((g) => g.length >= minCells)
      .slice(0, 8)) {
      const c = centroidOf(grid, group);
      const mid = group[Math.floor(group.length / 2)]!;
      const have = biome[mid]!;
      const want = whittakerKind({
        tMean: tMean[mid]!,
        tMin: tMin[mid]!,
        tMax: tMax[mid]!,
        precip: rain[mid]!,
        altM: sf.height[mid]! - sf.sea,
      });
      const key = keyAt(c.lat, c.lon);
      out.push(
        finding(
          biomeVsClimate,
          key,
          "warning",
          {
            level: "surface",
            label: `The ${biomeName(have)} at ${placeWords(c.lat, c.lon)}`,
            lat: c.lat,
            lon: c.lon,
            stage: "biomes",
          },
          `There is ${/^[aeiou]/.test(biomeName(have)) ? "an" : "a"} ${biomeName(have)} at ${placeWords(c.lat, c.lon)}, where the climate gives ${biomeName(want)}.`,
          `The year there averages ${tMean[mid]!.toFixed(0)}°C with ${Math.round(rain[mid]!)} mm of rain, which the simulation turns into ${biomeName(want)}, not ${biomeName(have)}.`,
          {
            fix: {
              id: "biome-edits",
              label: "Let the climate decide there",
              detail:
                'Takes away your brush strokes on the biomes in this area, so the biome follows the climate again; if there are none, adds a note-marker "Unexplained" for you to explain with a ridge or an anomaly.',
            },
            data: {
              lat: c.lat,
              lon: c.lon,
              radiusKm: Math.max(sf.kmPerCell * 2, Math.sqrt(group.length) * sf.kmPerCell),
            },
          },
        ),
      );
    }
    return out;
  },
};

// ---- A river running uphill ----------------------------------------------------------------------------------------

export const riverUphill: AuditRule = {
  id: "surface.river-uphill",
  level: "surface",
  kind: "water",
  needsSurface: true,
  title: "A river running uphill",
  about: "Water flows down: a river cell must not drain into ground much higher than itself.",
  check(ctx) {
    const sf = surface(ctx);
    if (!sf) return [];
    const river = sf.r["water.river"];
    const to = sf.r["water.to"];
    // The heights the water stage routed over (before erosion cut the valleys deeper).
    const ground = sf.r["height.v0"] ?? sf.height;
    const level = sf.r["water.level"];
    if (!river || !to) return [];
    const { grid } = sf;
    // Heights may have changed since the water was routed (a brush, erosion): a rise of more than
    // 300 m over one cell is a river the ground no longer carries (the stage's own small steps
    // across a flat plain are not).
    const rise = new Float32Array(grid.count);
    for (let i = 0; i < grid.count; i++) {
      if (!river[i]) continue;
      const d = to[i]!;
      if (d < 0 || d === i) continue;
      // Inside a filled hollow (a lake's basin) the water stage runs over a raised surface: not a river uphill.
      if (level && (level[i]! - ground[i]! > 1 || level[d]! - ground[d]! > 1)) continue;
      rise[i] = ground[d]! - ground[i]!;
    }
    const bad = (i: number) => rise[i]! > 300;
    const out = [];
    for (const group of clusters(grid, bad).slice(0, 6)) {
      const c = centroidOf(grid, group);
      const worst = Math.max(...group.map((i) => rise[i]!));
      out.push(
        finding(
          riverUphill,
          keyAt(c.lat, c.lon),
          "problem",
          {
            level: "surface",
            label: `The river near ${placeWords(c.lat, c.lon)}`,
            lat: c.lat,
            lon: c.lon,
            stage: "water",
          },
          `A river near ${placeWords(c.lat, c.lon)} runs uphill by about ${Math.round(worst)} m.`,
          "Rivers follow the lowest ground; here the heights now put the next cell downstream higher, so the water stage's route no longer fits the land.",
        ),
      );
    }
    return out;
  },
};

// ---- A mountain taller than the gravity allows -------------------------------------------------------------------

export const tallMountain: AuditRule = {
  id: "surface.too-tall",
  level: "surface",
  kind: "physics",
  needsSurface: true,
  title: "Mountains taller than the gravity allows",
  about: "A planet's gravity limits how high rock can stand.",
  check(ctx) {
    const sf = surface(ctx);
    if (!sf) return [];
    const limit = maxMountainM(ctx.inputs.planet, ctx.inputs.mythMode);
    const over = (i: number) => sf.height[i]! - sf.sea > limit * 1.05;
    const out = [];
    for (const group of clusters(sf.grid, over).slice(0, 4)) {
      const c = centroidOf(sf.grid, group);
      const peak = Math.max(...group.map((i) => sf.height[i]! - sf.sea));
      out.push(
        finding(
          tallMountain,
          keyAt(c.lat, c.lon),
          "problem",
          {
            level: "surface",
            label: `The peak near ${placeWords(c.lat, c.lon)}`,
            lat: c.lat,
            lon: c.lon,
            stage: "height",
          },
          `A peak near ${placeWords(c.lat, c.lon)} stands ${Math.round(peak).toLocaleString("en-US")} m above the sea.`,
          `This planet's gravity (${ctx.inputs.planet.gravityG} g) lets mountains grow to about ${limit.toLocaleString("en-US")} m.`,
        ),
      );
    }
    return out;
  },
};

// ---- Places ---------------------------------------------------------------------------------------------------------------

interface Place {
  id: string;
  name: string;
  position: Vec3;
  kind: string;
  user: boolean;
  stage: string;
  port: boolean;
}

const PORT_WORD = /\b(port|harbou?r|haven|quay|wharf|landing)\b/i;

function placesOf(ctx: AuditContext, sf: Surface): Place[] {
  const meta = ctx.inputs.featureMeta;
  const out: Place[] = [];
  for (const f of sf.features) {
    if (f.kind !== "settlement" || f.geom !== "point") continue;
    // A place that no longer exists (its span has ended) is not a place to judge.
    if (f.span && f.span[1] !== null && f.span[1] !== undefined && f.span[1] < 0) continue;
    const name = meta[f.id]?.name ?? (typeof f.props.name === "string" ? f.props.name : f.id);
    out.push({
      id: f.id,
      name,
      position: f.position,
      kind: f.kind,
      user: false,
      stage: f.stage,
      port: f.props.port === true || PORT_WORD.test(name),
    });
  }
  for (const u of ctx.inputs.userFeatures) {
    if (u.kind !== "settlement") continue;
    const name = meta[u.id]?.name ?? (typeof u.props.name === "string" ? u.props.name : u.id);
    out.push({
      id: u.id,
      name,
      position: u.position,
      kind: u.kind,
      user: true,
      stage: "civilisations",
      port: u.props.port === true || PORT_WORD.test(name),
    });
  }
  return out;
}

/** Cells within `rings` steps of a cell, nearest first, as [cell, steps]. */
function within(grid: Grid, start: number, rings: number): [number, number][] {
  const seen = new Set<number>([start]);
  let frontier = [start];
  const out: [number, number][] = [[start, 0]];
  for (let s = 1; s <= rings; s++) {
    const next: number[] = [];
    for (const c of frontier)
      for (let k = 0; k < 8; k++) {
        const j = grid.nbr8[c * 8 + k]!;
        if (!seen.has(j)) {
          seen.add(j);
          next.push(j);
          out.push([j, s]);
        }
      }
    frontier = next;
  }
  return out;
}

export const townNoWater: AuditRule = {
  id: "surface.town-no-water",
  level: "surface",
  kind: "settlement",
  needsSurface: true,
  title: "A settlement with no water",
  about: "A town needs a river, a lake or the sea within a day or two's walk.",
  check(ctx) {
    const sf = surface(ctx);
    if (!sf) return [];
    const river = sf.r["water.river"];
    const lake = sf.r["water.lake"];
    const fresh = sf.r["resources.water"];
    if (!river || !lake) return [];
    const { grid } = sf;
    // About 150 km: two days on foot.
    const rings = Math.max(1, Math.round(150 / sf.kmPerCell));
    const out = [];
    for (const p of placesOf(ctx, sf)) {
      const cell = cellAt(grid, p.position[0], p.position[1], p.position[2]);
      if (cell < 0 || !sf.land[cell]) continue;
      const near = within(grid, cell, rings);
      const water = near.find(([c]) => river[c] || lake[c] || !sf.land[c]);
      if (water) continue;
      // Where the fresh-water map still shows rain or ground water, people can dig wells.
      if (fresh && fresh[cell]! >= 0.25) continue;
      // The nearest water anywhere, to offer a place to move to.
      const far = within(grid, cell, Math.max(rings * 4, 12)).find(
        ([c]) => river[c] || lake[c] || !sf.land[c],
      );
      out.push(
        finding(
          townNoWater,
          p.id,
          "warning",
          { ...whereAt(p.position, p.name), stage: "civilisations" },
          `${p.name} has no water within about 150 km.`,
          "No river, lake or coast lies within two days' walk, so the people there would have nothing to drink or farm with.",
          far
            ? {
                fix: {
                  id: "move-place",
                  label: "Move it to the nearest water",
                  detail:
                    "Moves the place to the closest river, lake or shore; everything else stays.",
                },
                data: {
                  id: p.id,
                  name: p.name,
                  user: p.user,
                  stage: p.stage,
                  to: [grid.x[far[0]]!, grid.y[far[0]]!, grid.z[far[0]]!],
                },
              }
            : {},
        ),
      );
    }
    return out;
  },
};

export const portFarFromSea: AuditRule = {
  id: "surface.port-far-from-sea",
  level: "surface",
  kind: "settlement",
  needsSurface: true,
  title: "A port far from the sea",
  about: "A place called a port or harbour must lie on the water's edge.",
  check(ctx) {
    const sf = surface(ctx);
    if (!sf) return [];
    const { grid } = sf;
    const rings = Math.max(1, Math.round(120 / sf.kmPerCell));
    const out = [];
    for (const p of placesOf(ctx, sf)) {
      if (!p.port) continue;
      const cell = cellAt(grid, p.position[0], p.position[1], p.position[2]);
      if (cell < 0) continue;
      if (within(grid, cell, rings).some(([c]) => !sf.land[c])) continue;
      const far = within(grid, cell, Math.max(rings * 4, 12)).find(([c]) => !sf.land[c]);
      out.push(
        finding(
          portFarFromSea,
          p.id,
          "warning",
          { ...whereAt(p.position, p.name), stage: "civilisations" },
          `${p.name} is called a port but lies far from the sea.`,
          "No sea or ocean is within about 120 km, so ships could not reach it.",
          far
            ? {
                fix: {
                  id: "move-place",
                  label: "Move it to the shore",
                  detail: "Moves the place to the nearest coast.",
                },
                data: {
                  id: p.id,
                  name: p.name,
                  user: p.user,
                  stage: p.stage,
                  to: [grid.x[far[0]]!, grid.y[far[0]]!, grid.z[far[0]]!],
                },
              }
            : {},
        ),
      );
    }
    return out;
  },
};

export const townInSea: AuditRule = {
  id: "surface.town-in-sea",
  level: "surface",
  kind: "settlement",
  needsSurface: true,
  title: "A settlement in the sea",
  about: "A place on the map must stand on land.",
  check(ctx) {
    const sf = surface(ctx);
    if (!sf) return [];
    const { grid } = sf;
    const out = [];
    for (const p of placesOf(ctx, sf)) {
      const cell = cellAt(grid, p.position[0], p.position[1], p.position[2]);
      if (cell < 0 || sf.land[cell]) continue;
      // A harbour town on the shore may sit in a coastal cell: only deep water counts.
      if (sf.height[cell]! > sf.sea - 80) continue;
      const near = within(grid, cell, 12).find(([c]) => sf.land[c]);
      out.push(
        finding(
          townInSea,
          p.id,
          "problem",
          { ...whereAt(p.position, p.name), stage: "civilisations" },
          `${p.name} stands in the sea.`,
          `The ground under it lies ${Math.round(sf.sea - sf.height[cell]!)} m below the sea's surface.`,
          near
            ? {
                fix: {
                  id: "move-place",
                  label: "Move it to the nearest land",
                  detail: "Moves the place to the closest dry cell.",
                },
                data: {
                  id: p.id,
                  name: p.name,
                  user: p.user,
                  stage: p.stage,
                  to: [grid.x[near[0]]!, grid.y[near[0]]!, grid.z[near[0]]!],
                },
              }
            : {},
        ),
      );
    }
    return out;
  },
};

// ---- Out of date ----------------------------------------------------------------------------------------------------------

export const staleStages: AuditRule = {
  id: "surface.stale",
  level: "surface",
  kind: "freshness",
  title: "Results older than their inputs",
  about: "A stage that was not run again after the stage it reads changed.",
  looksAt: (ctx) => !!ctx.surface,
  check(ctx) {
    const stale = (ctx.stages ?? []).filter((s) => s.status === "stale");
    if (stale.length === 0) return [];
    const first = stale[0]!;
    const names =
      stale.length === 1
        ? first.title
        : stale.length === 2
          ? `${first.title} and ${stale[1]!.title}`
          : `${first.title} and ${stale.length - 1} more stages`;
    return [
      finding(
        staleStages,
        "",
        "note",
        { level: "surface", label: first.title, stage: first.id },
        `${names} ${stale.length === 1 ? "is" : "are"} out of date${stale.length === 1 && first.reason ? `: ${first.reason.charAt(0).toLowerCase()}${first.reason.slice(1)}` : ""}.`,
        "What is shown was made from an earlier state of the stages it reads, so it may disagree with them until it is run again.",
      ),
    ];
  },
};

export const SURFACE_RULES: AuditRule[] = [
  biomeVsClimate,
  riverUphill,
  tallMountain,
  townNoWater,
  portFarFromSea,
  townInSea,
  staleStages,
];
