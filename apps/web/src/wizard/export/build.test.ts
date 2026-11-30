import { type MapFile, MapFeature, MapFile as MapFileSchema } from "@frontier/schema";
import { beforeAll, describe, expect, it } from "vitest";
import { type Feature, Pipeline, defaultInputs, makeGrid } from "../core/index.ts";
import { type FeatureRow, rowsOf, setEntryIn, setNameIn } from "../features/model.ts";
import { worldOf } from "../render/views.ts";
import { registerWizardStages } from "../stages/index.ts";
import { updateInputs } from "../core/worldState.ts";
import {
  ALL_PARTS,
  type BuildInput,
  buildWorldMap,
  markerRows,
  riverLines,
  summaryWords,
  traceBiomeZones,
  traceLakes,
} from "./build.ts";
import { cleanTitle, entryPathFor, entryText } from "./entries.ts";
import { featureFacts } from "./facts.ts";
import { featuresGeoJson, splitAtSeam } from "./geojson.ts";

registerWizardStages();

const made = (): MapFile =>
  MapFileSchema.parse({
    version: 1,
    id: "abcd1234",
    title: "Test world",
    space: { kind: "sphere", radius: null, unit: "km" },
    images: [
      {
        id: "img00001",
        name: "satellite",
        path: "Uploads/sat.png",
        extent: [-180, -90, 180, 90],
        visible: true,
      },
    ],
    markerSets: [],
    layers: [{ id: "lay00001", name: "Places", visible: true, color: "#9a3b1f" }],
    features: [],
  });

let features: Feature[];
let rows: FeatureRow[];
let input: BuildInput;
let world: ReturnType<typeof worldOf>;
let inputs: ReturnType<typeof defaultInputs>;

beforeAll(async () => {
  inputs = updateInputs(defaultInputs(11, "Test world"), () => {});
  const p = new Pipeline(inputs, { resolution: 32 });
  await p.runAll();
  features = p.features();
  const rasters: Record<string, Float32Array | Uint8Array> = {};
  for (const id of [
    "height.v0",
    "biomes.class",
    "water.lake",
    "climate.temp.mean",
    "climate.precip.annual",
  ]) {
    rasters[id] = p.raster(id) as Float32Array;
  }
  const grid = makeGrid(32);
  world = worldOf(grid, rasters, 0);
  const named = updateInputs(inputs, (d) => {
    const first = features.find((f) => f.kind === "settlement")!;
    setNameIn(d, first.id, "Veria");
    setEntryIn(d, first.id, "Places/Veria.md");
  });
  rows = rowsOf(features, named);
  input = {
    title: "Test world",
    radiusEarth: 1,
    parts: ALL_PARTS,
    zones: traceBiomeZones(grid, rasters["biomes.class"]!),
    lakes: traceLakes(grid, rasters["water.lake"]!),
    rivers: riverLines(features),
    rows,
    terrain: { image: "Uploads/heights.png", seaLevel: 0.31, lowM: -4000.4, highM: 6000.2 },
    styles: [],
  };
}, 60000);

describe("tracing the world into zones and lines", () => {
  it("makes biome zones that are rings of at least three points in range, never water", () => {
    expect(input.zones.length).toBeGreaterThan(3);
    for (const z of input.zones) {
      expect(z.kind).not.toBe("ocean");
      expect(z.points.length).toBeGreaterThanOrEqual(3);
      for (const [lon, lat] of z.points) {
        expect(lon).toBeGreaterThanOrEqual(-180);
        expect(lon).toBeLessThanOrEqual(180);
        expect(Math.abs(lat)).toBeLessThanOrEqual(90);
      }
    }
  });

  it("makes lake outlines and river lines that do not leap across the seam", () => {
    expect(input.rivers.length).toBeGreaterThan(0);
    for (const line of input.rivers) {
      expect(line.length).toBeGreaterThanOrEqual(2);
      for (let k = 1; k < line.length; k++)
        expect(Math.abs(line[k]![0] - line[k - 1]![0])).toBeLessThan(180);
    }
    for (const l of input.lakes) expect(l.points.length).toBeGreaterThanOrEqual(3);
  });

  it("splits a line where it crosses 180 degrees", () => {
    expect(
      splitAtSeam([
        [170, 0],
        [179, 1],
        [-179, 2],
        [-170, 3],
      ]),
    ).toEqual([
      [
        [170, 0],
        [179, 1],
      ],
      [
        [-179, 2],
        [-170, 3],
      ],
    ]);
  });
});

describe("the map", () => {
  it("is a valid map file with zones, water, markers, terrain and the world's size", () => {
    const built = buildWorldMap(made(), input);
    const parsed = MapFileSchema.safeParse(built.map);
    expect(
      parsed.success,
      JSON.stringify(parsed.success ? "" : parsed.error.issues.slice(0, 3)),
    ).toBe(true);
    for (const f of built.map.features) expect(MapFeature.safeParse(f).success).toBe(true);
    expect(built.counts.zones).toBe(input.zones.length);
    expect(built.counts.rivers).toBeGreaterThan(0);
    expect(built.counts.settlements).toBeGreaterThan(0);
    expect(built.counts.landmarks).toBeGreaterThan(0);
    expect(built.map.terrain).toEqual({
      image: "Uploads/heights.png",
      seaLevel: 0.31,
      range: [-4000, 6000],
      rangeUnit: "m",
    });
    expect(built.map.space).toMatchObject({ kind: "sphere", radius: 6371, unit: "km" });
    expect(built.map.images).toEqual(made().images);
    const layerNames = built.map.layers.map((l) => l.name);
    expect(layerNames).toEqual(
      expect.arrayContaining(["Biomes", "Rivers and lakes", "Landmarks", "Settlements", "Places"]),
    );
    // Every feature is on a layer that exists, and ids are unique.
    const layerIds = new Set(built.map.layers.map((l) => l.id));
    expect(built.map.features.every((f) => layerIds.has(f.layer))).toBe(true);
    expect(new Set(built.map.features.map((f) => f.id)).size).toBe(built.map.features.length);
  });

  it("lays extra pictures on the globe as hidden images", () => {
    const built = buildWorldMap(made(), {
      ...input,
      extraImages: [{ name: "Height", path: "Uploads/heights.png" }],
    });
    expect(built.map.images).toHaveLength(2);
    expect(built.map.images[1]).toMatchObject({
      name: "Height",
      visible: false,
      extent: [-180, -90, 180, 90],
    });
    expect(MapFileSchema.safeParse(built.map).success).toBe(true);
  });

  it("adds the styles the library lacks, and only those", () => {
    const first = buildWorldMap(made(), input);
    expect(first.addStyles.length).toBeGreaterThan(1);
    const second = buildWorldMap(made(), { ...input, styles: first.addStyles });
    expect(second.addStyles).toEqual([]);
    for (const f of first.map.features) {
      if ((f.kind === "zone" || f.kind === "path") && f.style) {
        expect(first.addStyles.some((s) => s.id === f.style)).toBe(true);
      }
    }
  });

  it("gives biome zones their biome, and links markers to their entries", () => {
    const built = buildWorldMap(made(), input);
    const biomed = built.map.features.filter((f) => f.kind === "zone" && f.biome);
    expect(biomed.length).toBe(input.zones.length);
    expect(built.link).toHaveLength(1);
    expect(built.link[0]!.path).toBe("Places/Veria.md");
    const marker = built.map.features.find((f) => f.id === built.link[0]!.id)!;
    expect(marker).toMatchObject({ kind: "marker", label: "Veria" });
  });

  it("puts the resource deposits on a layer of their own, and leaves them out when unticked", () => {
    const built = buildWorldMap(made(), input);
    const deposits = rows.filter((r) =>
      ["ore-deposit", "coal-field", "oil-field", "salt-flat", "quarry", "fishing-ground"].includes(
        r.kind,
      ),
    );
    expect(deposits.length).toBeGreaterThan(5);
    const layer = built.map.layers.find((l) => l.name === "Resources");
    expect(layer).toBeDefined();
    const onIt = built.map.features.filter((f) => f.layer === layer!.id);
    expect(onIt).toHaveLength(deposits.length);
    expect(built.counts.resources).toBe(deposits.length);
    // None of them is among the landmarks.
    const landmarks = built.map.layers.find((l) => l.name === "Landmarks")!;
    expect(built.map.features.filter((f) => f.layer === landmarks.id).length).toBe(
      built.counts.landmarks,
    );
    expect(MapFileSchema.safeParse(built.map).success).toBe(true);
    const without = buildWorldMap(made(), { ...input, parts: { ...ALL_PARTS, resources: false } });
    expect(without.map.layers.some((l) => l.name === "Resources")).toBe(false);
    expect(without.counts.resources).toBeUndefined();
    expect(summaryWords(built.counts)).toMatch(/resource markers/);
  });

  it("leaves out what is unticked", () => {
    const built = buildWorldMap(made(), {
      ...input,
      parts: {
        terrain: false,
        zones: false,
        rivers: false,
        lakes: false,
        landmarks: false,
        settlements: true,
        namedOnly: true,
      },
    });
    expect(built.map.terrain).toBeUndefined();
    expect(built.map.features.map((f) => f.kind)).toEqual(["marker"]);
    expect(built.counts).toEqual({ zones: 0, lakes: 0, rivers: 0, landmarks: 0, settlements: 1 });
    expect(MapFileSchema.safeParse(built.map).success).toBe(true);
  });

  it("marks markers: no rivers, springs or deltas, and named-only filters", () => {
    const all = markerRows(rows, ALL_PARTS);
    expect(all.every((r) => !["river", "spring", "delta"].includes(r.kind))).toBe(true);
    expect(markerRows(rows, { ...ALL_PARTS, namedOnly: true })).toHaveLength(1);
    expect(
      markerRows(rows, { ...ALL_PARTS, settlements: false }).some((r) => r.kind === "settlement"),
    ).toBe(false);
  });

  it("says what it holds in words", () => {
    expect(summaryWords({ zones: 1, lakes: 0, rivers: 12, landmarks: 3, settlements: 0 })).toBe(
      "1 biome zone, 12 rivers, 3 landmark markers",
    );
    expect(summaryWords({ zones: 0, lakes: 0, rivers: 0, landmarks: 0, settlements: 0 })).toMatch(
      /no zones/,
    );
  });
});

describe("entries, facts and GeoJSON", () => {
  it("cleans a title and makes a path in the Places folder", () => {
    expect(cleanTitle("  The [Sunk] Reach: east/west? ")).toBe("The Sunk Reach east west");
    expect(entryPathFor("Veria")).toBe("Places/Veria.md");
    expect(entryPathFor(" ??? ")).toBeNull();
  });

  it("writes a skeleton entry with a kind tag and facts from the world", () => {
    const row = rows.find((r) => r.name === "Veria")!;
    const facts = featureFacts(row, world, rows);
    expect(facts[0]).toMatch(/^Where: \d+° [NS], \d+° [EW]$/);
    expect(facts.some((f) => f.startsWith("Biome: "))).toBe(true);
    expect(facts.some((f) => f.startsWith("Height: ") || f.startsWith("Depth: "))).toBe(true);
    const text = entryText({
      title: "Veria",
      row: { ...row, note: "Founded by the river." },
      facts,
      worldName: "Test world",
    });
    expect(text).toMatch(/^---\ntype: place\ntags: \[settlement\]\n---\n# Veria\n/);
    expect(text).toContain("A settlement in Test world.");
    expect(text).toContain("## From the world\n\n- Where:");
    expect(text).toContain("## Notes\n\nFounded by the river.");
    const ai = entryText({
      title: "Veria",
      row,
      facts,
      worldName: "W",
      paragraphs: ["A river town."],
    });
    expect(ai.indexOf("A river town.")).toBeLessThan(ai.indexOf("## From the world"));
  });

  it("lists the nearest named places as facts", () => {
    const row = rows.find((r) => !r.name && r.geom === "point")!;
    const facts = featureFacts(row, world, rows);
    expect(facts.some((f) => f.startsWith("Near: Veria"))).toBe(true);
  });

  it("exports points and rivers as GeoJSON", () => {
    const gj = featuresGeoJson(
      rows,
      features.filter((f) => f.geom === "path"),
    );
    expect(gj.type).toBe("FeatureCollection");
    const veria = gj.features.find((f) => f.properties["name"] === "Veria")!;
    expect(veria.geometry.type).toBe("Point");
    expect(veria.properties["entry"]).toBe("Places/Veria.md");
    expect(veria.properties["kind"]).toBe("settlement");
    expect(gj.features.some((f) => f.geometry.type === "MultiLineString")).toBe(true);
    const [lon, lat] = (veria.geometry as { coordinates: [number, number] }).coordinates;
    expect(Math.abs(lon)).toBeLessThanOrEqual(180);
    expect(Math.abs(lat)).toBeLessThanOrEqual(90);
  });
});
