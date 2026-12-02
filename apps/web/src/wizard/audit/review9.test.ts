/** The ninth review of the import and the checks: kind-aware placement, fix previews, Given facts, marks, summaries. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Raster, PREVIEW_N, makeGrid } from "../core/grid.ts";
import { Pipeline, resetStageRegistry } from "../core/pipeline.ts";
import {
  type Feature,
  type ImportRef,
  type WorldInputs,
  importRefSchema,
  parseInputs,
  serialiseInputs,
  updateInputs,
  defaultInputs,
} from "../core/index.ts";
import { explainStale } from "../engine/reasons.ts";
import { registerWizardStages } from "../stages/index.ts";
import { editSystem, systemOf } from "../system/link.ts";
import { addMoon, patchMoon } from "../system/moons.ts";
import {
  type AdoptPlan,
  type Finding,
  adoptWorld,
  applyFix,
  checkSummary,
  degreesOnPicture,
  keepFinding,
  keptWords,
  landShareOfMask,
  parsePlaces,
  placeOne,
  placeWaitingDetailed,
  previewFix,
  reportMarkdown,
  runAudit,
  whereWords,
  withFix,
} from "./index.ts";
import { latLonToVec } from "../core/util.ts";

afterAll(() => resetStageRegistry());

const ref = (kind: ImportRef["kind"], over: Partial<ImportRef> = {}): ImportRef =>
  importRefSchema.parse({
    kind,
    assetId: "uploads/map.png",
    hash: "abc-4x2",
    name: "map.png",
    ...over,
  });
const plan = (over: Partial<AdoptPlan> = {}): AdoptPlan => ({
  name: "Brought world",
  seed: 48213,
  places: [],
  facts: {},
  ...over,
});

describe("reading the list of places, with a table of how each line was read", () => {
  it("reads a line with and without coordinates, and says where each one is", () => {
    const { rows, lines, problems } = parsePlaces(
      "Aldmere\nPort Sel, port\nThe Spire, mountain\nKaro, 20N, 10E\nVale, 30%, 40%",
    );
    expect(problems).toEqual([]);
    expect(rows.map((r) => whereWords(r))).toEqual([
      "waits for a spot",
      "waits for a spot",
      "waits for a spot",
      "20°N 10°E",
      "30% across, 40% down the picture",
    ]);
    // A kind word that is not a settlement word makes a landmark, and the table says which word did it.
    expect(rows[2]).toMatchObject({ kind: "landmark", kindWord: "mountain" });
    expect(rows[1]).toMatchObject({ kind: "settlement" });
    expect(lines.find((l) => l.name === "Port Sel")?.role).toBe("port");
    expect(lines.find((l) => l.name === "The Spire")?.role).toBe("peak");
    expect(lines[4]).toMatchObject({ xPct: 30, yPct: 40 });
  });

  it("names the bad number, once, and says what it probably is", () => {
    const { rows, problems } = parsePlaces(
      "Vale, 95, 20\nHill, 20, 200\nMap, 300, 500\nOdd, x1, 2\nHalf, 30%, 12",
    );
    expect(problems.map((p) => p.line)).toEqual([1, 2, 3, 4, 5]);
    expect(problems[0]!.message).toBe(
      '"Vale": 95 is not a latitude (from 90 S to 90 N). Did you mean "Vale, 20, 95" (latitude first)?',
    );
    expect(problems[1]!.message).toContain("200 is not a longitude");
    expect(problems[2]!.message).toContain("look like map coordinates");
    expect(rows[0]!.problem).toBe(problems[0]!.message);
    expect(rows.every((r) => r.where === null)).toBe(true);
  });

  it("turns a spot on the picture into degrees by the picture's frame", () => {
    const whole = { latMinDeg: -90, latMaxDeg: 90, lonMinDeg: -180, lonMaxDeg: 180 };
    expect(degreesOnPicture(whole, 50, 50)).toEqual({ lat: 0, lon: 0 });
    expect(degreesOnPicture(whole, 0, 0)).toEqual({ lat: 90, lon: -180 });
    const part = { latMinDeg: 0, latMaxDeg: 40, lonMinDeg: 10, lonMaxDeg: 50 };
    expect(degreesOnPicture(part, 25, 50)).toEqual({ lat: 20, lon: 20 });
  });
});

describe("the land share of a Given mask", () => {
  it("is read by area, so a half-world mask is half and the stage shows what step 2 said", () => {
    const grid = makeGrid(24);
    const mask = new Uint8Array(grid.count);
    for (let i = 0; i < grid.count; i++) mask[i] = grid.y[i]! > 0 ? 1 : 0;
    expect(landShareOfMask(grid, mask)).toBeCloseTo(0.5, 1);
    // A band of land near the equator covers a larger share of the sphere than of the map's rows.
    const band = new Uint8Array(grid.count);
    for (let i = 0; i < grid.count; i++) band[i] = Math.abs(grid.y[i]!) < 0.5 ? 1 : 0;
    expect(landShareOfMask(grid, band)).toBeCloseTo(0.5, 1);
  });

  it("an adopted whole-world picture carries the share step 2 read; a part of the world does not", () => {
    const a = adoptWorld(plan({ landImport: ref("landmask"), landShare: 0.425 }));
    expect(a.inputs.stages.crust.landFraction).toBe(0.425);
    const part = adoptWorld(
      plan({
        landImport: ref("landmask", { latMinDeg: 0, latMaxDeg: 40, lonMinDeg: 10, lonMaxDeg: 50 }),
        landShare: 0.425,
      }),
    );
    expect(part.inputs.stages.crust.landFraction).toBe(0.3);
  });
});

describe("a fix says what it will change, and changes exactly that", () => {
  const troubled = (): WorldInputs =>
    updateInputs(defaultInputs(48213), (d) => {
      d.planet.dayHours = 31;
      editSystem(d, (s) => {
        const id = addMoon(s, d.seed, s.hostId)!;
        patchMoon(s, id, { semiMajorKm: 9000 });
      });
      // The card keeps the author's 31; the system's planet says 24.
      d.planet.dayHours = 31;
    });
  const moonFinding = (w: WorldInputs): Finding =>
    runAudit({ inputs: w, surface: null }).find((f) => f.rule === "system.moon-notes" && f.fix)!;
  const stages = [
    { id: "crust", title: "Land and sea", status: "generated", deps: [] },
    { id: "height", title: "Heights", status: "generated", deps: ["crust"] },
    { id: "climate", title: "Climate", status: "generated", deps: ["height"] },
    { id: "erosion", title: "Erosion", status: "generated", deps: ["height", "climate"] },
    { id: "biomes", title: "Biomes", status: "generated", deps: ["climate", "erosion"] },
    { id: "life", title: "Life", status: "empty", deps: ["biomes"] },
  ];

  it("moving a moon leaves the planet card's day alone (it was 31 and the orbit says 24)", () => {
    const w = troubled();
    const f = moonFinding(w);
    expect(w.planet.dayHours).toBe(31);
    const fixed = withFix(w, f);
    expect(fixed.planet.dayHours).toBe(31);
    // The finding about the card is still there: the fix did not quietly settle it.
    expect(
      runAudit({ inputs: fixed, surface: null }).some((x) => x.rule === "system.card-vs-orbit"),
    ).toBe(true);
    expect(
      runAudit({ inputs: fixed, surface: null }).some((x) => x.rule === "system.moon-notes"),
    ).toBe(false);
  });

  it("the preview lists the new distance, the stages that go out of date, and equals the result", () => {
    const w = troubled();
    const f = moonFinding(w);
    const p = previewFix(w, f, stages)!;
    const fixed = withFix(w, f);
    const moon = systemOf(fixed).moons[0]!;
    const line = p.lines.find((l) => l.what.includes("distance"))!;
    expect(line.before).toBe("9,000 km");
    expect(line.after).toBe(`${moon.semiMajorKm.toLocaleString("en-US")} km`);
    expect(p.result).toBe(
      `Move ${moon.name || moon.id} out to ${moon.semiMajorKm.toLocaleString("en-US")} km`,
    );
    // No line about the card's day: nothing of it changes.
    expect(p.lines.some((l) => /day/.test(l.what))).toBe(false);
    expect(p.touchesGiven).toBe(false);
    // Tides are read by erosion and what reads erosion; climate reads only the card's day, tilt and light.
    expect(p.stale).toEqual(["Erosion", "Biomes"]);
    // Every card key the preview lists is what the fix wrote.
    for (const l of p.lines.filter((x) => x.what.startsWith("Planet card")))
      expect(l.after).not.toBe(l.before);
  });

  it("taking the card from the orbit lists the day it will rewrite, with the stage that goes stale", () => {
    const w = updateInputs(defaultInputs(48213), (d) => void (d.planet.dayHours = 31));
    const f = runAudit({ inputs: w, surface: null }).find(
      (x) => x.rule === "system.card-vs-orbit",
    )!;
    const p = previewFix(w, f, stages)!;
    expect(p.lines).toEqual([
      { what: "Planet card, day", before: "31 h", after: "24 h", given: false },
    ]);
    expect(p.result).toBe("Set the card's day to 24 h");
    expect(p.stale).toEqual(["Climate", "Erosion", "Biomes"]);
    expect(withFix(w, f).planet.dayHours).toBe(24);
  });

  it("a Given fact is never changed by a fix; the author can still choose to", () => {
    const a = adoptWorld(plan({ facts: { dayHours: 30 } }));
    // The solar system's own day is edited out from under the card, which keeps the author's 30.
    const w = updateInputs(a.inputs, (d) => {
      const s = d.system!;
      s.planets.find((p) => p.id === s.hostId)!.dayHours = 20;
    });
    const f = runAudit({ inputs: w, surface: null }).find(
      (x) => x.rule === "system.card-vs-orbit",
    )!;
    const p = previewFix(w, f)!;
    expect(p.lines[0]).toMatchObject({
      what: "Planet card, day",
      before: "30 h",
      after: "20 h",
      given: true,
    });
    expect(p.touchesGiven).toBe(true);
    const refused = updateInputs(w, (d) => void applyFix(d, f));
    expect(refused).toEqual(w);
    expect(updateInputs(w, (d) => void applyFix(d, f, { allowGiven: true })).planet.dayHours).toBe(
      20,
    );
  });

  it("moving a place the author gave asks first; a place the wizard chose moves in one press", () => {
    const to: [number, number, number] = [0, 1, 0];
    const mk = (id: string, how: string): WorldInputs =>
      updateInputs(defaultInputs(1), (d) => {
        d.userFeatures.push({
          id,
          kind: "settlement",
          position: latLonToVec(0.2, 0.2),
          props: { name: "Karo", adopted: true, how },
        });
      });
    const fnd = (id: string): Finding => ({
      key: "surface.town-in-sea:" + id,
      rule: "surface.town-in-sea",
      level: "surface",
      kind: "settlement",
      severity: "problem",
      where: { level: "surface", label: "Karo" },
      what: "Karo stands in the sea.",
      why: "x",
      fix: { id: "move-place", label: "Move it to the nearest land", detail: "d" },
      data: { id, name: "Karo", user: true, stage: "civilisations", to },
    });
    const given = mk("a", "given");
    const pg = previewFix(given, fnd("a"))!;
    expect(pg.lines[0]).toMatchObject({ what: "Karo", given: true });
    expect(pg.result).toBe("Move Karo to the nearest land");
    expect(
      updateInputs(given, (d) => void applyFix(d, fnd("a"))).userFeatures[0]!.position,
    ).toEqual(given.userFeatures[0]!.position);
    const chosen = mk("b", "inferred");
    expect(previewFix(chosen, fnd("b"))!.touchesGiven).toBe(false);
    expect(
      updateInputs(chosen, (d) => void applyFix(d, fnd("b"))).userFeatures[0]!.position,
    ).toEqual(to);
  });
});

describe("marks from the two old choices are still read", () => {
  it("an old record's marks load, read as kept, and the new choice stores the same two words", () => {
    const old = {
      seed: 5,
      audit: {
        marks: [
          {
            key: "space.unreachable-plane:p1",
            as: "intentional",
            note: "Dreams",
            rule: "space.unreachable-plane",
            label: "Lonely",
          },
          { key: "k2", as: "accepted", note: "", rule: "r", label: "l" },
          { key: "k3", as: "nonsense", note: 4, rule: "r", label: "l" },
        ],
        rulesOff: [],
      },
    };
    const w = parseInputs(JSON.stringify(old));
    expect(w.audit?.marks.map((m) => keptWords(m))).toEqual([
      "Kept: Dreams",
      "Kept, no reason given",
      "Kept, no reason given",
    ]);
    expect(w.audit?.marks[0]!.level).toBeUndefined();
    const f: Finding = {
      key: "x:1",
      rule: "space.unreachable-plane",
      level: "space",
      kind: "reach",
      severity: "note",
      where: { level: "space", label: "Space › Planes › Lonely" },
      what: "Lonely cannot be reached.",
      why: "y",
    };
    const kept = updateInputs(w, (d) => keepFinding(d, f, "A myth"));
    const bare = updateInputs(kept, (d) => keepFinding(d, { ...f, key: "x:2" }, "  "));
    expect(bare.audit!.marks.find((m) => m.key === "x:1")).toMatchObject({
      as: "intentional",
      note: "A myth",
      level: "space",
      where: "Space › Planes › Lonely",
    });
    expect(bare.audit!.marks.find((m) => m.key === "x:2")).toMatchObject({
      as: "accepted",
      note: "",
    });
    const text = serialiseInputs(bare);
    expect(serialiseInputs(parseInputs(text))).toBe(text);
  });
});

describe("the reason a stage is out of date after the author's places change", () => {
  it("reads as a sentence, not as 'forced changed'", () => {
    expect(
      explainStale({
        before: { forced: [] },
        after: { forced: [{ id: "a" }] },
        seedBefore: 1,
        seedAfter: 1,
        upstream: [],
      }),
    ).toBe("Your places changed");
  });
});

describe("on a built world", () => {
  let built: AdoptPlan & { surface?: never };
  let surface: { n: number; rasters: Record<string, Raster>; features: Feature[] };
  let adopted: WorldInputs;
  beforeAll(async () => {
    registerWizardStages();
    built = plan({
      places: [
        { name: "Port Sel", kind: "settlement", role: "port" },
        { name: "The Spire", kind: "landmark", role: "peak" },
        { name: "Karo", kind: "settlement" },
        { name: "Old Diggings", kind: "landmark", role: "mine" },
      ],
    });
    adopted = adoptWorld(built).inputs;
    const p = new Pipeline(adopted, { resolution: PREVIEW_N });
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

  it("places each place by what it is, and the checks have nothing to say about what was placed", () => {
    const draft = structuredClone(adopted);
    const placed = placeWaitingDetailed(draft, surface);
    expect(placed.map((p) => p.how)).toEqual([
      "on the coast",
      "on high ground",
      "on watered land",
      "in the hills",
    ]);
    const grid = makeGrid(surface.n);
    const sea = draft.planet.seaLevelM;
    const height = surface.rasters["erosion.height"] ?? surface.rasters["height.v0"]!;
    const port = placed[0]!;
    // The port's cell is land with sea in reach of the next cell.
    let cell = 0;
    let bestDot = -2;
    for (let i = 0; i < grid.count; i++) {
      const d = grid.x[i]! * port.at[0] + grid.y[i]! * port.at[1] + grid.z[i]! * port.at[2];
      if (d > bestDot) {
        bestDot = d;
        cell = i;
      }
    }
    expect(height[cell]!).toBeGreaterThan(sea);
    expect([...Array(8).keys()].some((k) => height[grid.nbr8[cell * 8 + k]!]! <= sea)).toBe(true);
    const ids = new Set(placed.map((p) => p.id));
    const found = runAudit({ inputs: draft, surface }).filter(
      (f) => [...ids].some((id) => f.key.includes(id)) || ids.has(String(f.data?.id)),
    );
    expect(found).toEqual([]);
    // They are the wizard's choice, not the author's, and are listed so.
    expect(draft.userFeatures.every((u) => u.props.how === "inferred")).toBe(true);
    // The same every time.
    expect(placeWaitingDetailed(structuredClone(adopted), surface)).toEqual(placed);
  });

  it("the author can place one by hand, and it is theirs", () => {
    const draft = structuredClone(adopted);
    const id = draft.adopt!.unplaced[0]!.id;
    expect(placeOne(draft, id, [0, 0, 1])).toBe(true);
    expect(draft.adopt!.unplaced.map((u) => u.id)).not.toContain(id);
    expect(draft.userFeatures.find((u) => u.id === id)!.props).toMatchObject({
      how: "given",
      port: true,
    });
    expect(placeOne(draft, id, [0, 0, 1])).toBe(false);
  });

  it("says what each level checked and which checks had nothing to look at", () => {
    const ctx = { inputs: adopted, surface };
    const clean = checkSummary(ctx, runAudit(ctx));
    const by = Object.fromEntries(clean.levels.map((l) => [l.level, l]));
    expect(by.space).toMatchObject({ ran: 6, passed: 4 });
    expect(by.surface).toMatchObject({ ran: 7, passed: 7, nothing: [] });
    expect(by.space!.nothing).toHaveLength(2);
    expect(by.region).toMatchObject({ passed: 0, why: "no regions yet" });
    expect(by.region!.nothing).toHaveLength(2);
    expect(by.story!.nothing).toHaveLength(2);
    expect(clean.ran).toBe(clean.levels.reduce((n, l) => n + l.ran, 0));
    expect(clean.passed + clean.nothing).toBe(clean.ran);
    // Before the surface is built, the surface checks "had nothing to look at".
    const unbuilt = checkSummary({ inputs: adopted, surface: null }, []);
    expect(unbuilt.levels.find((l) => l.level === "surface")).toMatchObject({ passed: 0 });
    // The report says it in words, with the date.
    const md = reportMarkdown({
      world: "W",
      open: [],
      aside: [],
      rulesOff: [],
      surfaceChecked: true,
      date: new Date("2026-12-02T10:00:00Z"),
      seed: 48213,
      summary: clean,
    });
    expect(md).toContain("2 December 2026 · seed 48213");
    expect(md).toContain("## What was checked");
    expect(md).toContain("Regions (nothing to check)");
  });
});
