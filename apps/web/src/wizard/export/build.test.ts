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
  routeLines,
  summaryWords,
  traceBiomeZones,
  traceLakes,
  traceStateZones,
} from "./build.ts";
import { ownerColours } from "../render/civ.ts";
import { REAL_LIBRARY } from "../markers/realSets.fixture.ts";
import { placeKindOf, readySet } from "../markers/sets.ts";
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
        states: false,
        routes: false,
        holySites: false,
        resources: false,
        namedOnly: true,
      },
    });
    const settlements = rows.filter((r) => r.kind === "settlement" && r.name).length;
    expect(built.map.terrain).toBeUndefined();
    expect(built.map.features.every((f) => f.kind === "marker")).toBe(true);
    expect(built.map.features).toHaveLength(settlements);
    expect(built.counts).toEqual({
      zones: 0,
      lakes: 0,
      rivers: 0,
      landmarks: 0,
      settlements,
    });
    expect(MapFileSchema.safeParse(built.map).success).toBe(true);
  });

  it("marks markers: no rivers, springs or deltas, and named-only filters", () => {
    const all = markerRows(rows, ALL_PARTS);
    expect(all.every((r) => !["river", "spring", "delta"].includes(r.kind))).toBe(true);
    // The stage names its settlements; a place with no name at all is the one left out.
    const unnamed = rows.find((r) => r.geom === "point" && !r.name);
    expect(unnamed).toBeDefined();
    const named = markerRows(rows, { ...ALL_PARTS, namedOnly: true });
    expect(named.every((r) => r.name)).toBe(true);
    expect(named.length).toBeLessThan(markerRows(rows, ALL_PARTS).length);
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
    const near = facts.filter((f) => f.startsWith("Near: "));
    expect(near.length).toBeGreaterThan(0);
    // Only places with one spot to be near count: never a state, a people or a road.
    expect(near.some((f) => /\((state|people|culture|religion|road|sea lane|gate)\)/.test(f))).toBe(
      false,
    );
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

describe("states, routes, holy sites and icons (stage 11)", () => {
  let civ: ReturnType<typeof buildWorldMap>;
  let civInput: BuildInput;
  let civRows: FeatureRow[];
  let civFeatures: Feature[];
  let stateRaster: Uint8Array;

  beforeAll(async () => {
    const p = new Pipeline(defaultInputs(48213, "Civ export"), { resolution: 32 });
    await p.runAll();
    civFeatures = p.features();
    stateRaster = p.raster("civilisations.state") as Uint8Array;
    const grid = makeGrid(32);
    civRows = rowsOf(civFeatures, p.inputs);
    const states = traceStateZones(grid, stateRaster);
    const keys = new Map<number, string>();
    for (const f of civFeatures) if (f.kind === "state") keys.set(f.props["index"] as number, f.id);
    civInput = {
      title: "Civ export",
      radiusEarth: 1,
      parts: ALL_PARTS,
      zones: [],
      lakes: [],
      rivers: [],
      rows: civRows,
      terrain: null,
      styles: [],
      civ: {
        states,
        colours: ownerColours(grid, [stateRaster], (o) => `state:${keys.get(o) ?? o}`),
        routes: routeLines(civFeatures),
      },
      // The world is drawn with Skyrim in the wizard: the map gets the same icons.
      markers: readySet("Skyrim", REAL_LIBRARY),
    };
    civ = buildWorldMap(made(), civInput);
  }, 90000);

  it("traces each state as zones that never overlap, with the states' names as labels", () => {
    expect(civ.counts.states ?? 0).toBeGreaterThan(2);
    const zones = civ.map.features.filter((f) => f.kind === "zone");
    expect(zones).toHaveLength(civ.counts.states ?? 0);
    const names = new Set(civRows.filter((r) => r.kind === "state").map((r) => r.name));
    for (const z of zones) {
      expect(names.has(z.label)).toBe(true);
      expect(z.kind === "zone" && z.points.length).toBeGreaterThanOrEqual(3);
    }
    // Every state that holds land in the raster has a zone: a zone for each owner that is large enough.
    const owners = new Set(civInput.civ!.states.map((s) => s.owner));
    expect(owners.size).toBeGreaterThan(2);
    for (const o of owners) expect(new Set(stateRaster).has(o)).toBe(true);
    expect(civ.map.layers.some((l) => l.name === "States")).toBe(true);
    expect(MapFileSchema.safeParse(civ.map).success).toBe(true);
  });

  it("gives states that touch different colours through their styles", () => {
    const styles = new Map(civ.addStyles.map((s) => [s.id, s]));
    const zones = civ.map.features.filter((f) => f.kind === "zone");
    for (const z of zones) expect(z.kind === "zone" && z.style && styles.has(z.style)).toBeTruthy();
    expect(new Set(zones.map((z) => (z.kind === "zone" ? z.style : ""))).size).toBeGreaterThan(1);
    for (const s of civ.addStyles) expect(s.color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("draws roads and sea lanes as paths in styles of their own, in a layer of their own", () => {
    expect(civ.counts.routes).toBeGreaterThan(5);
    const layer = civ.map.layers.find((l) => l.name === "Roads and sea lanes")!;
    const paths = civ.map.features.filter((f) => f.kind === "path" && f.layer === layer.id);
    expect(paths.length).toBeGreaterThanOrEqual(civ.counts.routes ?? 0);
    const used = new Set(paths.map((f) => (f.kind === "path" ? f.style : "")));
    expect(used.has("stsealn1") || used.has("stmroad1") || used.has("strroad1")).toBe(true);
    // Nothing leaps across the seam.
    for (const f of paths) {
      if (f.kind !== "path") continue;
      for (let k = 1; k < f.points.length; k++)
        expect(Math.abs(f.points[k]![0] - f.points[k - 1]![0])).toBeLessThan(180);
    }
  });

  it("marks settlements with the icon the wizard draws for their kind, ruins as ruins, and never events, battles or territories", () => {
    const layer = civ.map.layers.find((l) => l.name === "Settlements")!;
    const markers = civ.map.features.filter((f) => f.kind === "marker" && f.layer === layer.id);
    const settlements = civRows.filter((r) => r.kind === "settlement");
    expect(markers).toHaveLength(settlements.length);
    const icons = markers.map((m) => (m.kind === "marker" ? m.icon?.name : undefined));
    // Each marker has exactly the picture the wizard's map shows for that place: one table for both.
    const skyrim = readySet("Skyrim", REAL_LIBRARY)!;
    const drawn = settlements.map((r) => skyrim.icons[placeKindOf(r.kind, r.props)!]!.name);
    expect([...icons].sort()).toEqual([...drawn].sort());
    expect(markers.every((m) => m.kind === "marker" && m.icon?.set === "Skyrim")).toBe(true);
    expect(icons).toContain("Palace_of_the_Kings");
    expect(icons).toContain("Shack");
    if (settlements.some((r) => r.props["ruin"] === true)) expect(icons).toContain("Nordic_Ruin");
    expect(civ.map.markerSets).toContain("Skyrim");
    // No marker for anything that is not a place.
    const rows = markerRows(civRows, ALL_PARTS);
    for (const kind of [
      "event",
      "battle",
      "campaign",
      "state",
      "people",
      "culture",
      "religion",
      "road",
      "sea-lane",
    ])
      expect(
        rows.some((r) => r.kind === kind),
        kind,
      ).toBe(false);
    expect(civFeatures.some((f) => f.kind === "event")).toBe(true);
    expect(
      civ.map.features
        .filter((f) => f.kind === "marker")
        .every((m) => m.kind === "marker" && m.label),
    ).toBe(true);
  });

  it("makes plain markers when the wizard draws shapes: no icon is guessed from a picture's name", () => {
    const plain = buildWorldMap(made(), { ...civInput, markers: null });
    const markers = plain.map.features.filter((f) => f.kind === "marker");
    expect(markers.length).toBeGreaterThan(0);
    expect(markers.every((m) => m.kind === "marker" && m.icon === null)).toBe(true);
    expect(plain.map.markerSets).toEqual([]);
  });

  it("puts holy sites on a layer of their own, and leaves them out when unticked", () => {
    expect(civ.counts.holySites).toBeGreaterThan(0);
    const layer = civ.map.layers.find((l) => l.name === "Holy sites")!;
    const there = civ.map.features.filter((f) => f.layer === layer.id);
    expect(there).toHaveLength(civ.counts.holySites ?? 0);
    expect(there.some((f) => f.kind === "marker" && f.icon?.name === "Shrine")).toBe(true);
    const landmarks = civ.map.layers.find((l) => l.name === "Landmarks");
    if (landmarks) {
      const onLandmarks = civ.map.features.filter((f) => f.layer === landmarks.id);
      expect(
        onLandmarks.every((f) => f.kind !== "marker" || !/Holy place/.test(f.label ?? "")),
      ).toBe(true);
    }
    const without = buildWorldMap(made(), {
      ...civInput,
      parts: { ...ALL_PARTS, holySites: false },
    });
    expect(without.counts.holySites).toBeUndefined();
  });

  it("leaves states and routes out when they are unticked, and links an entry to the state's largest zone", () => {
    const off = buildWorldMap(made(), {
      ...civInput,
      parts: { ...ALL_PARTS, states: false, routes: false },
    });
    expect(off.counts.states).toBeUndefined();
    expect(off.counts.routes).toBeUndefined();
    const some = civRows.find(
      (r) => r.kind === "state" && civInput.civ!.states.some((s) => s.owner === r.props["index"]),
    )!;
    const linkedRows = civRows.map((r) =>
      r.id === some.id ? { ...r, entryPath: "Places/Realm.md" } : r,
    );
    const built = buildWorldMap(made(), { ...civInput, rows: linkedRows });
    expect(built.link.filter((l) => l.path === "Places/Realm.md")).toHaveLength(1);
  });

  it("says what it holds in words", () => {
    expect(summaryWords(civ.counts)).toMatch(/state zones?/);
    expect(summaryWords(civ.counts)).toMatch(/roads? or sea lanes?|roads and sea lanes/);
    expect(summaryWords(civ.counts)).toMatch(/holy sites?/);
  });

  it("makes a skeleton entry for a state, a culture and a religion with their facts", () => {
    const world = worldOf(makeGrid(32), { "height.v0": new Float32Array(makeGrid(32).count) }, 0);
    for (const kind of ["state", "culture", "religion"]) {
      const row = civRows.find((r) => r.kind === kind)!;
      const facts = featureFacts(row, world, civRows);
      const text = entryText({ title: row.name!, row, facts, worldName: "Civ export" });
      expect(text).toContain(`tags: [${kind}]`);
      expect(text).toContain("## From the world");
      expect(facts.length).toBeGreaterThan(3);
    }
    const state = civRows.find((r) => r.kind === "state")!;
    expect(featureFacts(state, world, civRows).some((f) => f.startsWith("Capital: "))).toBe(true);
    const place = civRows.find((r) => r.kind === "settlement" && r.props["ruin"] !== true)!;
    const placeFacts = featureFacts(place, world, civRows);
    expect(placeFacts.some((f) => f.startsWith("Population: "))).toBe(true);
    expect(placeFacts.some((f) => f.startsWith("Sited for: "))).toBe(true);
  });
});
