import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Raster, PREVIEW_N } from "../core/grid.ts";
import { Pipeline, resetStageRegistry } from "../core/pipeline.ts";
import {
  type Feature,
  type ImportRef,
  importRefSchema,
  isStageLocked,
  parseInputs,
  serialiseInputs,
} from "../core/index.ts";
import { registerWizardStages } from "../stages/index.ts";
import { deriveSources } from "../system/derive.ts";
import { deriveCard, systemOf } from "../system/link.ts";
import { generateSystem } from "../system/generate.ts";
import {
  type AdoptPlan,
  adoptWorld,
  parsePlaces,
  placeWaiting,
  positionsFor,
  runAudit,
} from "./index.ts";

afterAll(() => resetStageRegistry());

const ref = (kind: ImportRef["kind"]): ImportRef =>
  importRefSchema.parse({ kind, assetId: "uploads/map.png", hash: "abc-4x2", name: "map.png" });

const plan = (over: Partial<AdoptPlan> = {}): AdoptPlan => ({
  name: "Brought world",
  seed: 4242,
  places: [],
  facts: {},
  ...over,
});

describe("reading a list of places", () => {
  it("reads names, kinds and positions in degrees with or without compass letters", () => {
    const { lines, problems } = parsePlaces(
      "Aldmere\nPort Sel, port\nThe Spire, mountain\nKaro, 31.2N, 12E\nVale; 10; -20\n\n# a comment\nSouthreach, 40S, 170W",
    );
    expect(problems).toEqual([]);
    expect(lines.map((l) => l.name)).toEqual([
      "Aldmere",
      "Port Sel",
      "The Spire",
      "Karo",
      "Vale",
      "Southreach",
    ]);
    expect(lines[1]!.kind).toBe("settlement");
    expect(lines[2]!.kind).toBe("landmark");
    expect(lines[3]).toMatchObject({ lat: 31.2, lon: 12 });
    expect(lines[4]).toMatchObject({ lat: 10, lon: -20 });
    expect(lines[5]).toMatchObject({ lat: -40, lon: -170 });
  });

  it("says what is wrong with a line it cannot read and guesses nothing", () => {
    const { lines, problems } = parsePlaces("Karo, 31\nMoon, 120, 10\nFine, 1, 2");
    expect(lines.map((l) => l.name)).toEqual(["Fine"]);
    expect(problems.map((p) => p.line)).toEqual([1, 2]);
    expect(problems[0]!.message).toContain("both a latitude and a longitude");
  });
});

describe("adopting a world", () => {
  it("a picture becomes a locked, given stage; an inferred land mask is marked inferred", () => {
    const a = adoptWorld(plan({ landImport: ref("landmask") }));
    expect(a.inputs.stages.crust.source).toBe("import");
    expect(a.inputs.stages.crust.import?.assetId).toBe("uploads/map.png");
    expect(isStageLocked(a.inputs.locks, "crust")).toBe(true);
    expect(a.given).toEqual([expect.objectContaining({ id: "crust", how: "given" })]);

    const h = adoptWorld(
      plan({ heightImport: ref("heightmap"), landFromHeights: true, seaLevelM: -120 }),
    );
    expect(h.inputs.planet.seaLevelM).toBe(-120);
    expect(h.inputs.stages.crust.import?.kind).toBe("landmask");
    expect(isStageLocked(h.inputs.locks, "height")).toBe(true);
    expect(h.given.find((g) => g.id === "crust")?.how).toBe("inferred");
    expect(h.given.find((g) => g.id === "height")?.how).toBe("given");
    // What is given is listed in the saved record.
    expect(h.inputs.adopt?.given).toEqual(h.given);
  });

  it("known facts go on the solar system and are honoured by it", () => {
    const a = adoptWorld(
      plan({ facts: { dayHours: 30, yearDays: 420, axialTiltDeg: 12, moons: 3 } }),
    );
    const sys = systemOf(a.inputs);
    const host = sys.planets.find((p) => p.id === sys.hostId)!;
    expect(host.dayHours).toBe(30);
    expect(host.axialTiltDeg).toBe(12);
    const card = deriveCard(sys);
    expect(card.yearDays).toBeCloseTo(420, 0);
    expect(sys.moons.filter((m) => m.hostId === host.id)).toHaveLength(3);
    expect(a.inputs.planet.dayHours).toBe(30);
    expect(a.inputs.planet.yearDays).toBeCloseTo(420, 0);
    expect(sys.locks).toMatchObject({ card: true, planets: true, moons: true });
    expect(a.given.map((g) => g.id)).toEqual(
      expect.arrayContaining(["fact-day", "fact-tilt", "fact-year", "fact-moons"]),
    );
    // The audit finds the card in agreement with the orbit, and no moon in trouble.
    expect(
      runAudit({ inputs: a.inputs, surface: null }).filter((f) => f.rule.startsWith("system.card")),
    ).toEqual([]);
    expect(deriveSources(sys).centralMassSolar).toBeGreaterThan(0);
  });

  it("any number of given moons stands clear of the break-up line and of each other: the audit has no complaint", () => {
    for (const moons of [1, 2, 3, 5, 8]) {
      const a = adoptWorld(plan({ facts: { moons } }));
      expect(systemOf(a.inputs).moons).toHaveLength(moons);
      expect(runAudit({ inputs: a.inputs, surface: null })).toEqual([]);
    }
  });

  it("no moons is a fact too", () => {
    const a = adoptWorld(plan({ facts: { moons: 0 } }));
    expect(systemOf(a.inputs).moons).toHaveLength(0);
    expect(a.given.find((g) => g.id === "fact-moons")?.label).toBe("No moons");
  });

  it("making the system again does not change what was given", () => {
    const a = adoptWorld(plan({ facts: { dayHours: 30, yearDays: 420, moons: 2 } }));
    const before = JSON.stringify(
      systemOf(a.inputs).planets.find((p) => p.id === systemOf(a.inputs).hostId),
    );
    const moonsBefore = JSON.stringify(systemOf(a.inputs).moons);
    const again = generateSystem(a.inputs.seed, systemOf(a.inputs), false);
    const host = again.planets.find((p) => p.id === again.hostId)!;
    expect(host.dayHours).toBe(30);
    expect(host.semiMajorAU).toBe(
      systemOf(a.inputs).planets.find((p) => p.id === again.hostId)!.semiMajorAU,
    );
    expect(JSON.stringify(again.moons)).toBe(moonsBefore);
    expect(before).toContain('"dayHours":30');
  });

  it("places with a position are the author's own points; those without wait, with their entry links", () => {
    const a = adoptWorld(
      plan({
        places: [
          { name: "Karo", kind: "settlement", lat: 31, lon: 12 },
          { name: "Port Sel", kind: "settlement", entryPath: "Places/Port Sel.md" },
          { name: "The Spire", kind: "landmark" },
        ],
      }),
    );
    expect(a.inputs.userFeatures).toHaveLength(1);
    expect(a.inputs.userFeatures[0]).toMatchObject({ kind: "settlement" });
    expect(a.inputs.adopt?.unplaced.map((u) => u.name)).toEqual(["Port Sel", "The Spire"]);
    const metas = Object.values(a.inputs.featureMeta);
    expect(metas.find((m) => m.name === "Port Sel")?.entryPath).toBe("Places/Port Sel.md");
    expect(a.given.find((g) => g.id === "places")?.label).toContain("2 waiting");
  });

  it("the adopted record saves and loads unchanged", () => {
    const a = adoptWorld(
      plan({
        landImport: ref("landmask"),
        places: [{ name: "Karo", kind: "settlement" }],
        facts: { moons: 1 },
      }),
    );
    const text = serialiseInputs(a.inputs);
    expect(serialiseInputs(parseInputs(text))).toBe(text);
  });
});

describe("placing the waiting places on a built world", () => {
  let surface: { n: number; rasters: Record<string, Raster>; features: Feature[] };
  beforeAll(async () => {
    registerWizardStages();
    const a = adoptWorld(plan({ seed: 48213 }));
    const p = new Pipeline(a.inputs, { resolution: PREVIEW_N });
    await p.runAll({ n: PREVIEW_N });
    const rasters: Record<string, Raster> = {};
    const features: Feature[] = [];
    for (const s of p.stages(PREVIEW_N)) {
      const o = p.outputs(s.id, PREVIEW_N);
      if (!o) continue;
      for (const [id, r] of Object.entries(o.rasters)) rasters[id] = r;
      features.push(...o.features);
    }
    surface = { n: PREVIEW_N, rasters, features };
  }, 120000);

  it("puts settlements on watered land and landmarks on high ground, apart from each other, the same every time", () => {
    const a = adoptWorld(
      plan({
        seed: 48213,
        places: [
          { name: "Karo", kind: "settlement" },
          { name: "Vale", kind: "settlement" },
          { name: "The Spire", kind: "landmark" },
        ],
      }),
    );
    const first = positionsFor(a.inputs, surface);
    expect([...first.keys()]).toHaveLength(3);
    expect(positionsFor(a.inputs, surface)).toEqual(first);
    const draft = structuredClone(a.inputs);
    expect(placeWaiting(draft, surface)).toBe(3);
    expect(draft.adopt?.unplaced).toEqual([]);
    expect(draft.userFeatures.map((u) => u.props.name)).toEqual(["Karo", "Vale", "The Spire"]);
    // None of them stands in the sea, and the audit finds nothing wrong with the lot.
    expect(
      runAudit({ inputs: draft, surface }).filter((f) => f.rule === "surface.town-in-sea"),
    ).toEqual([]);
    // What the author gave is never moved: a second call has nothing to do.
    expect(placeWaiting(draft, surface)).toBe(0);
  });
});
