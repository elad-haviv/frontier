/**
 * Making the world into maps in the project. The pictures are uploaded, a globe map is made over
 * the satellite picture, and the zones, rivers, lakes and markers are put on it through the
 * project's save queue, so all of it arrives as unsaved changes the author reviews and saves
 * (exactly as everything else in Frontier does). Each run makes a new map: nothing from an earlier
 * run is changed or replaced.
 */
import type { MapStyle } from "@frontier/schema";
import { isHistoryKind } from "../../../wizard/features/civ.ts";
import { ownerColours } from "../../../wizard/render/civ.ts";
import { KEYFRAMES } from "../../../wizard/stages/civ/types.ts";
import type { ProjectWork } from "../../../projectWork.ts";
import { type Feature, type WorldInputs } from "../../../wizard/index.ts";
import {
  ALL_PARTS,
  type BuildInput,
  type BiomeOutline,
  type Built,
  type CivShapes,
  type ExportParts,
  type Outline,
  buildWorldMap,
  riverLines,
  routeLines,
  traceBiomeZones,
  traceLakes,
  traceStateZones,
} from "../../../wizard/export/build.ts";
import { layerPicture, heightPicture, heightRange } from "../../../wizard/export/pictures.ts";
import type { ReadySet } from "../../../wizard/markers/sets.ts";
import { featuresGeoJson } from "../../../wizard/export/geojson.ts";
import { rowsOf, type FeatureRow } from "../../../wizard/features/model.ts";
import { makeGrid, worldOf, type RenderWorld } from "../../../wizard/index.ts";
import type { Frame } from "../../../wizard/engine/index.ts";
import { fileName, pngFile } from "./png.ts";

/** The world's things that become map objects, found once for the dialog's counts and for making. */
export interface Prepared {
  frame: Frame;
  inputs: WorldInputs;
  rows: FeatureRow[];
  zones: BiomeOutline[];
  lakes: Outline[];
  rivers: [number, number][][];
  paths: Feature[];
  world: RenderWorld;
  civ: CivShapes;
  heightRange: { lowM: number; highM: number } | null;
}

export function prepare(frame: Frame, inputs: WorldInputs): Prepared {
  const grid = makeGrid(frame.n);
  const biomes = frame.rasters["biomes.class"];
  const lake = frame.rasters["water.lake"];
  const heights = frame.rasters["erosion.height"] ?? frame.rasters["height.v0"];
  // Voyages and marches are history, not lines of the map.
  const paths = frame.features.filter((f) => f.geom === "path" && !isHistoryKind(f.kind));
  const stateRaster = frame.rasters["civilisations.state"];
  const rows = rowsOf(frame.features, inputs);
  const stateKey = new Map<number, string>();
  for (const f of frame.features) {
    if (f.kind === "state" && typeof f.props["index"] === "number")
      stateKey.set(f.props["index"], f.id);
  }
  const civ: CivShapes = {
    states: stateRaster ? traceStateZones(grid, stateRaster) : [],
    colours: stateRaster
      ? ownerColours(
          grid,
          [
            stateRaster,
            ...Array.from(
              { length: KEYFRAMES },
              (_, k) => frame.rasters[`civilisations.state.kf${k + 1}`],
            ),
          ],
          (o) => `state:${stateKey.get(o) ?? o}`,
        )
      : new Map(),
    routes: routeLines(frame.features),
  };
  return {
    frame,
    inputs,
    rows,
    zones: biomes ? traceBiomeZones(grid, biomes) : [],
    lakes: lake ? traceLakes(grid, lake) : [],
    rivers: riverLines(frame.features),
    paths,
    world: worldOf(grid, frame.rasters, inputs.planet.seaLevelM),
    civ,
    heightRange: heights ? heightRange(heights) : null,
  };
}

export interface Plan {
  title: string;
  /** Picture width: the height is half of it. */
  width: number;
  parts: ExportParts;
  /** The height picture also laid on the map as a layer, hidden until turned on. */
  heightLayer: boolean;
  /** The biome colours also laid on the map as a layer, hidden until turned on. */
  biomeLayer: boolean;
}

export const DEFAULT_PLAN = (title: string): Plan => ({
  title,
  width: 4096,
  parts: ALL_PARTS,
  heightLayer: false,
  biomeLayer: false,
});

/** Titles of the maps made on this page since it was opened: the project's list may not have them yet. */
const madeTitles = new Set<string>();
export const titlesMadeHere = (): ReadonlySet<string> => madeTitles;

/**
 * A title for a new map that none of `taken` has: the world's name, then "…, map 2", "…, map 3".
 * (Making maps again makes another map, so the second should not look like the first.)
 */
export function freshTitle(base: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((t) => t.trim().toLowerCase()));
  if (!used.has(base.trim().toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const t = `${base}, map ${n}`;
    if (!used.has(t.toLowerCase())) return t;
  }
}

/** The build input without the pictures: what the dialog counts. */
export function buildInput(
  p: Prepared,
  plan: Plan,
  styles: readonly MapStyle[],
  markers: ReadySet | null = null,
): BuildInput {
  return {
    title: plan.title,
    radiusEarth: p.inputs.planet.radiusEarth,
    parts: plan.parts,
    zones: p.zones,
    lakes: p.lakes,
    rivers: p.rivers,
    rows: p.rows,
    terrain: null,
    styles,
    civ: p.civ,
    markers,
  };
}

export interface Made {
  map: string;
  title: string;
  counts: Built["counts"];
  /** The pictures uploaded, by what they are. */
  pictures: string[];
}

const tick = () => new Promise<void>((r) => setTimeout(r, 30));

/** Makes the map. `say` tells the page what is being done. */
export async function makeMaps(
  work: ProjectWork,
  p: Prepared,
  plan: Plan,
  styles: readonly MapStyle[],
  addStyles: (styles: MapStyle[]) => Promise<void>,
  say: (words: string) => void,
  markers: ReadySet | null = null,
): Promise<Made> {
  const name = fileName(plan.title);
  const source = {
    n: p.frame.n,
    rasters: p.frame.rasters,
    seaLevelM: p.inputs.planet.seaLevelM,
  };
  say("Painting the satellite picture…");
  // Let the page show the words before the painting holds the thread.
  await tick();
  const satellite = await pngFile(layerPicture(source, "satellite", plan.width), `${name} map.png`);
  const heights = plan.parts.terrain || plan.heightLayer ? heightPicture(source, plan.width) : null;
  const heightFile = heights ? await pngFile(heights.pixels, `${name} heights.png`) : null;
  const biomeFile =
    plan.biomeLayer && p.frame.rasters["biomes.class"]
      ? await pngFile(layerPicture(source, "biomes", plan.width), `${name} biomes.png`)
      : null;

  say("Sending the pictures…");
  const picture = await work.api.upload(satellite);
  const uploadedHeights = heightFile ? await work.api.upload(heightFile) : null;
  const uploadedBiomes = biomeFile ? await work.api.upload(biomeFile) : null;

  say("Making the map…");
  const { id } = await work.api.createMap(plan.title, "sphere", picture.path);
  const made = await work.api.map(id);
  const input: BuildInput = {
    ...buildInput(p, plan, styles, markers),
    terrain:
      uploadedHeights && heights
        ? {
            image: uploadedHeights.path,
            seaLevel: heights.seaLevel,
            lowM: heights.lowM,
            highM: heights.highM,
          }
        : null,
    extraImages: [
      ...(plan.heightLayer && uploadedHeights
        ? [{ name: "Height", path: uploadedHeights.path }]
        : []),
      ...(uploadedBiomes ? [{ name: "Biome colours", path: uploadedBiomes.path }] : []),
    ],
  };
  const built = buildWorldMap(made.map, input);
  if (built.addStyles.length > 0) await addStyles(built.addStyles);
  say("Putting everything on the map…");
  await work.queue.put(`map:${id}`, built.map, {
    draftId: "",
    revision: made.revision,
    baseBlob: made.blob,
    base: made.map,
    delay: 0,
    ...(built.link.length ? { link: built.link } : {}),
  });
  await work.queue.sendNow(`map:${id}`);
  madeTitles.add(plan.title);
  return {
    map: id,
    title: plan.title,
    counts: built.counts,
    pictures: [
      "satellite picture",
      ...(uploadedHeights ? ["height picture"] : []),
      ...(uploadedBiomes ? ["biome picture"] : []),
    ],
  };
}

// ---- Plain files -------------------------------------------------------------------------------------

export async function satelliteFile(p: Prepared, title: string, width: number): Promise<File> {
  const source = { n: p.frame.n, rasters: p.frame.rasters, seaLevelM: p.inputs.planet.seaLevelM };
  return pngFile(layerPicture(source, "satellite", width), `${fileName(title)} satellite.png`);
}

export async function heightFile(
  p: Prepared,
  title: string,
  width: number,
): Promise<{ file: File; lowM: number; highM: number } | null> {
  const source = { n: p.frame.n, rasters: p.frame.rasters, seaLevelM: p.inputs.planet.seaLevelM };
  const h = heightPicture(source, width);
  if (!h) return null;
  return {
    file: await pngFile(h.pixels, `${fileName(title)} heights ${h.lowM} to ${h.highM} m.png`),
    lowM: h.lowM,
    highM: h.highM,
  };
}

export function geoJsonFile(p: Prepared, title: string): File {
  const names = Object.fromEntries(
    Object.entries(p.inputs.featureMeta).map(([id, m]) => [id, m.name]),
  );
  const json = featuresGeoJson(p.rows, p.paths, names);
  return new File([JSON.stringify(json, null, 2)], `${fileName(title)} features.geojson`, {
    type: "application/geo+json",
  });
}
