import { describe, expect, it } from "vitest";
import { History } from "../core/edits.ts";
import { makeGrid } from "../core/grid.ts";
import { Pipeline } from "../core/pipeline.ts";
import { stableHash } from "../core/util.ts";
import {
  type WorldInputs,
  defaultInputs,
  parseInputs,
  serialiseInputs,
  updateInputs,
} from "../core/worldState.ts";
import { editSystem } from "../system/link.ts";
import { addMoon, patchMoon } from "../system/moons.ts";
import {
  MOON_STAGE_REASONS,
  craterRelief,
  makeCraters,
  moonDay,
  moonStageDefs,
} from "../stages/moon.ts";
import { registerWizardStages } from "../stages/index.ts";
import {
  ROUND_MIN_KM,
  buildMoonView,
  defaultMoonWorld,
  editMoonWorld,
  foldMoonView,
  isRoundMoon,
  moonSurfaceOf,
  moonViewOf,
  moonWorldsBytes,
  pruneMoonWorlds,
} from "./surface.ts";

/** A world with a Moon-like moon (m1) and a small rock (m2) round its planet. */
function worldWithMoons(): WorldInputs {
  let moonId = "";
  let rockId = "";
  return updateInputs(defaultInputs(31415, "Aldoria"), (d) => {
    editSystem(d, (s) => {
      moonId = addMoon(s, d.seed, s.hostId, { semiMajorKm: 384400 })!;
      rockId = addMoon(s, d.seed, s.hostId, { semiMajorKm: 900000 })!;
      patchMoon(s, moonId, { name: "Selene", radiusKm: 1737, eccentricity: 0.05 });
      patchMoon(s, rockId, { name: "Pebble", radiusKm: 40, type: "rocky" });
    });
    void moonId;
    void rockId;
  });
}
const idOf = (w: WorldInputs, name: string) => w.system!.moons.find((m) => m.name === name)!.id;

async function build(inputs: WorldInputs, n = 32) {
  const p = new Pipeline(inputs, { stages: moonStageDefs(), resolution: n });
  const report = await p.runAll({ n });
  return { p, report };
}

describe("a moon's surface: what it is built from", () => {
  const w = worldWithMoons();
  const moon = idOf(w, "Selene");
  const rock = idOf(w, "Pebble");

  it("reads the card from the moon in the solar system, never from the planet", () => {
    const s = moonSurfaceOf(w, moon);
    expect(s.ok).toBe(true);
    if (!s.ok) return;
    const c = s.surface.card;
    expect(c.radiusEarth).toBeCloseTo(1737 / 6371, 3);
    expect(c.gravityG).toBeGreaterThan(0.1);
    expect(c.gravityG).toBeLessThan(0.25);
    expect(c.biosphere).toBe("none");
    expect(c.seaLevelM).toBe(-20000);
    expect(c.axialTiltDeg).toBeLessThan(5);
    expect(s.surface.label).toBe("Selene");
    // A moon locked to its planet: the day is its trip round the planet, the sun's day is longer.
    expect(s.surface.locked).toBe(true);
    expect(s.surface.spinHours).toBeCloseTo(s.surface.facts.periodDays * 24, 3);
    expect(s.surface.solarDayHours).toBeGreaterThan(s.surface.spinHours);
    expect(s.surface.planetInSkyDeg).toBeGreaterThan(1);
  });

  it("a moon too small to be round has no surface and says how big it must be", () => {
    expect(isRoundMoon({ radiusKm: 40, type: "rocky" })).toBe(false);
    expect(isRoundMoon({ radiusKm: ROUND_MIN_KM.icy, type: "icy" })).toBe(true);
    expect(isRoundMoon({ radiusKm: ROUND_MIN_KM.rocky - 1, type: "rocky" })).toBe(false);
    const s = moonSurfaceOf(w, rock);
    expect(s.ok).toBe(false);
    if (!s.ok && s.reason === "too-small") {
      expect(s.minKm).toBe(300);
      expect(s.label).toBe("Pebble");
    } else throw new Error("expected too-small");
    expect(moonViewOf(w, rock)).toBeNull();
    expect(moonSurfaceOf(w, "nope")).toEqual({ ok: false, reason: "missing" });
  });

  it("the card of the smallest round moon fits the card's own limits", () => {
    const small = updateInputs(w, (d) =>
      editSystem(d, (s) => patchMoon(s, moon, { radiusKm: 200, type: "icy" })),
    );
    const s = moonSurfaceOf(small, moon);
    expect(s.ok).toBe(true);
    // Round-tripping the card through the schema must not fall back to Earth's values.
    const view = buildMoonView(small, moon)!;
    const again = parseInputs(JSON.parse(serialiseInputs(view)));
    expect(again.planet.radiusEarth).toBeCloseTo(200 / 6371, 3);
    expect(again.planet.gravityG).toBeLessThan(0.05);
  });
});

describe("a moon's surface lives in its planet's saved world", () => {
  const w = worldWithMoons();
  const moon = idOf(w, "Selene");

  it("is kept by the schema: a record with a moon surface reads back the same", () => {
    const edited = updateInputs(w, (d) =>
      editMoonWorld(d, moon, (v) => {
        v.stages.crust.craters = "many";
        v.stages.height.mountainScale = 1.6;
        v.seed += 7;
        v.featureMeta["crater-abc"] = { name: "Tycho" };
      }),
    );
    const text = serialiseInputs(edited);
    const back = parseInputs(text);
    expect(back.moonWorlds?.[moon]?.stages.crust.craters).toBe("many");
    expect(back.moonWorlds?.[moon]?.stages.height.mountainScale).toBe(1.6);
    expect(back.moonWorlds?.[moon]?.seedOffset).toBe(7);
    expect(back.moonWorlds?.[moon]?.featureMeta["crater-abc"]?.name).toBe("Tycho");
    expect(serialiseInputs(back)).toBe(text);
  });

  it("a world without a moon surface saves exactly as it did before", () => {
    const text = serialiseInputs(w);
    expect(text).not.toContain("moonWorlds");
    expect(text).not.toContain('"body"');
    expect(parseInputs(text).moonWorlds).toBeUndefined();
  });

  it("the working view never reaches the saved record, and nothing of the planet changes", () => {
    const edited = updateInputs(w, (d) =>
      editMoonWorld(d, moon, (v) => {
        v.stages.crust.landFraction = 0.5;
        v.edits.push({
          op: "brush",
          id: "b1",
          stage: "height",
          layer: "height.v0",
          mode: "raise",
          centre: [1, 0, 0],
          radius: 0.2,
          strength: 1,
          edge: "soft",
          amount: 500,
        });
        v.locks.push({ kind: "stage", id: "l1", stage: "climate" });
        // Things a screen must never be able to write through the view:
        v.planet.gravityG = 9;
        v.name = "Hijacked";
        v.mythMode = true;
      }),
    );
    expect(edited.planet).toEqual(w.planet);
    expect(edited.name).toBe(w.name);
    expect(edited.mythMode).toBe(w.mythMode);
    expect(edited.stages).toEqual(w.stages);
    expect(edited.edits).toEqual(w.edits);
    expect(edited.locks).toEqual(w.locks);
    expect(edited.seed).toBe(w.seed);
    expect(edited.system).toEqual(w.system);
    expect(edited.featureMeta).toEqual(w.featureMeta);
    expect(edited.userFeatures).toEqual(w.userFeatures);
    const world = edited.moonWorlds![moon]!;
    expect(world.stages.crust.landFraction).toBe(0.5);
    expect(world.edits).toHaveLength(1);
    expect(world.locks).toHaveLength(1);
    // Reading the surface back gives what was written, on the moon's own card.
    const view = buildMoonView(edited, moon)!;
    expect(view.stages.crust.landFraction).toBe(0.5);
    expect(view.planet.gravityG).not.toBe(9);
    expect(view.body?.kind).toBe("moon");
  });

  it("the same saved inputs give the same view object (nothing is rebuilt per render)", () => {
    expect(moonViewOf(w, moon)).toBe(moonViewOf(w, moon));
  });

  it("one history carries both surfaces: an undo step takes back a moon edit", () => {
    const h = new History(w);
    const after = h.apply("Moon: craters", (d) =>
      editMoonWorld(d, moon, (v) => void (v.stages.crust.craters = "few")),
    );
    expect(after.moonWorlds?.[moon]?.stages.crust.craters).toBe("few");
    const undone = h.undo()!;
    expect(undone.moonWorlds).toBeUndefined();
    expect(h.redo()!.moonWorlds?.[moon]?.stages.crust.craters).toBe("few");
  });

  it("the surface of a removed moon is dropped, and one only too small keeps its work", () => {
    const edited = updateInputs(w, (d) =>
      editMoonWorld(d, moon, (v) => void (v.stages.crust.landFraction = 0.6)),
    );
    const smaller = updateInputs(edited, (d) => {
      editSystem(d, (s) => patchMoon(s, moon, { radiusKm: 100 }));
      pruneMoonWorlds(d);
    });
    expect(smaller.moonWorlds?.[moon]).toBeDefined();
    expect(moonViewOf(smaller, moon)).toBeNull();
    const gone = updateInputs(edited, (d) => {
      d.system!.moons = d.system!.moons.filter((m) => m.id !== moon);
      pruneMoonWorlds(d);
    });
    expect(gone.moonWorlds).toBeUndefined();
  });

  it("measures what a surface takes of the record", () => {
    expect(moonWorldsBytes(w)).toBe(0);
    const edited = updateInputs(w, (d) => foldMoonView(d, moon, buildMoonView(d, moon)!));
    expect(moonWorldsBytes(edited)).toBeGreaterThan(300);
    expect(moonWorldsBytes(edited)).toBeLessThan(3000);
  });
});

describe("a moon's stages", () => {
  const w = worldWithMoons();
  const moon = idOf(w, "Selene");

  it("runs Ground, Heights, Heat and cold and Landmarks, and lists the others with a reason", async () => {
    const view = buildMoonView(w, moon)!;
    const { p, report } = await build(view);
    const ran = report.ran.map((r) => r.stage);
    expect(ran).toEqual(["crust", "height", "climate", "landmarks"]);
    const rows = p.stages();
    expect(rows.map((r) => r.id)).toHaveLength(11);
    for (const id of Object.keys(MOON_STAGE_REASONS)) {
      const def = p.def(id as never);
      expect(def.built).toBe(false);
      expect(def.unavailable).toBeTruthy();
      expect(p.status(id as never)).toBe("empty");
    }
    expect(p.def("water").unavailable).toBe("With no air there is no rain, so no rivers or seas.");
    for (const id of ["crust", "height", "climate", "landmarks"] as const) {
      expect(p.def(id).unavailable).toBeUndefined();
      expect(p.status(id)).toBe("generated");
    }
    // Running one of the stages that do not apply by name is refused, not built.
    await expect(p.run("water")).rejects.toThrow();
  });

  it("Landmarks runs on the heights alone, with no water or biomes behind it", async () => {
    const view = buildMoonView(w, moon)!;
    const p = new Pipeline(view, { stages: moonStageDefs(), resolution: 32 });
    // Run only Landmarks by name: what it reads (Ground, Heights) is built first, nothing else.
    await p.run("landmarks", { n: 32 });
    expect(p.status("landmarks")).toBe("generated");
    expect(p.status("crust")).toBe("generated");
    expect(p.status("height")).toBe("generated");
    expect(p.status("climate")).toBe("empty");
    expect(p.status("water")).toBe("empty");
    expect(p.status("biomes")).toBe("empty");
    const kinds = new Set(p.features(32).map((f) => f.kind));
    expect(kinds.has("crater")).toBe(true);
    expect(kinds.has("river")).toBe(false);
    expect(kinds.has("settlement")).toBe(false);
  });

  it("changing the ground makes Heights and Landmarks stale, and Heat and cold when it reads it", async () => {
    const view = buildMoonView(w, moon)!;
    const { p } = await build(view);
    const changed = updateInputs(view, (d) => void (d.stages.crust.landFraction = 0.4));
    p.setInputs(changed);
    expect(p.status("crust")).toBe("stale");
    expect(p.status("height")).toBe("stale");
    expect(p.status("landmarks")).toBe("stale");
    expect(p.status("climate")).toBe("stale");
    // Naming and the amount of landmarks touch nothing before them.
    const back = updateInputs(view, (d) => void (d.stages.landmarks.amount = "many"));
    p.setInputs(back);
    expect(p.status("crust")).toBe("generated");
    expect(p.status("height")).toBe("generated");
    expect(p.status("climate")).toBe("generated");
    expect(p.status("landmarks")).toBe("stale");
  });

  it("the ground is Moon-like: heights stay inside the relief cap, craters cut, heat swings", async () => {
    const view = buildMoonView(w, moon)!;
    const { p } = await build(view);
    const h = p.raster("height.v0")!;
    const cap = Math.round(0.0055 * 1737 * 1000);
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of h) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    expect(hi).toBeLessThanOrEqual(cap);
    expect(lo).toBeGreaterThanOrEqual(-cap);
    expect(hi - lo).toBeGreaterThan(cap * 0.5);
    // Every cell is above the datum's sea: this moon has no sea.
    expect(lo).toBeGreaterThan(view.planet.seaLevelM);
    const max = p.raster("climate.temp.max")!;
    const min = p.raster("climate.temp.min")!;
    let hottest = -Infinity;
    let coldest = Infinity;
    for (let i = 0; i < max.length; i++) {
      hottest = Math.max(hottest, max[i]!);
      coldest = Math.min(coldest, min[i]!);
    }
    // The Moon: about 120 C at noon on the equator, and well under -150 C at night.
    expect(hottest).toBeGreaterThan(100);
    expect(hottest).toBeLessThan(140);
    expect(coldest).toBeLessThan(-150);
    for (let m = 1; m <= 12; m++) {
      expect(p.raster(`climate.temp.${String(m).padStart(2, "0")}`)).toBeDefined();
    }
    expect(p.raster("climate.precip.annual")).toBeNull();
    expect(p.raster("water.river")).toBeNull();
    expect(p.raster("biomes.class")).toBeNull();
  });

  it("is deterministic: the same moon builds the same surface, another moon another one", async () => {
    const view = buildMoonView(w, moon)!;
    const a = await build(view);
    const b = await build(buildMoonView(w, moon)!);
    const same = (x: Pipeline, y: Pipeline) =>
      stableHash([...x.raster("height.v0")!]) === stableHash([...y.raster("height.v0")!]);
    expect(same(a.p, b.p)).toBe(true);
    const other = updateInputs(w, (d) => {
      editSystem(d, (s) => {
        const id = addMoon(s, d.seed, s.hostId, { semiMajorKm: 600000 })!;
        patchMoon(s, id, { name: "Twin", radiusKm: 1737 });
      });
    });
    const twin = await build(buildMoonView(other, idOf(other, "Twin"))!);
    expect(same(a.p, twin.p)).toBe(false);
    // The same landmarks, with the same ids (names hang on them).
    expect(a.p.features(32).map((f) => f.id)).toEqual(b.p.features(32).map((f) => f.id));
  });

  it("the sun's day sets the cold: a long night is colder than a short one", () => {
    const common = {
      latRad: 0,
      declRad: 0,
      flux: 1,
      albedo: 0.12,
      internalWm2: 0.02,
    };
    const long = moonDay({ ...common, solarDayS: 29.5 * 86400 });
    const short = moonDay({ ...common, solarDayS: 10 * 3600 });
    expect(long.maxK).toBeGreaterThan(370);
    expect(long.maxK).toBeLessThan(400);
    expect(long.minK).toBeLessThan(short.minK);
    expect(short.maxK - short.minK).toBeLessThan(long.maxK - long.minK);
  });
});

describe("cratering", () => {
  it("makes the same craters from the same seed, at any grid size", () => {
    const a = makeCraters(99, "normal", 1737, 9500);
    const b = makeCraters(99, "normal", 1737, 9500);
    expect(a).toEqual(b);
    expect(a.length).toBe(180);
    expect(makeCraters(100, "normal", 1737, 9500)).not.toEqual(a);
    expect(makeCraters(99, "few", 1737, 9500).length).toBeLessThan(a.length);
    expect(makeCraters(99, "many", 1737, 9500).length).toBeGreaterThan(a.length);
    // Biggest first; many small ones and a few big.
    expect(a[0]!.rho).toBeGreaterThanOrEqual(a[a.length - 1]!.rho);
    expect(a.filter((c) => c.rho < 0.05).length).toBeGreaterThan(a.length / 2);
    // The relief at two resolutions agrees at the same place (the crater list is the truth).
    const coarse = makeGrid(32);
    const fine = makeGrid(64);
    const big = a[0]!;
    const r1 = craterRelief(coarse, [big]);
    const r2 = craterRelief(fine, [big]);
    const at = (g: ReturnType<typeof makeGrid>, r: Float32Array) => {
      let best = 0;
      let bestD = -Infinity;
      for (let i = 0; i < g.count; i++) {
        const d = g.x[i]! * big.centre[0] + g.y[i]! * big.centre[1] + g.z[i]! * big.centre[2];
        if (d > bestD) {
          bestD = d;
          best = i;
        }
      }
      return r[best]!;
    };
    expect(at(coarse, r1)).toBeLessThan(0);
    expect(at(fine, r2)).toBeLessThan(0);
    expect(Math.abs(at(coarse, r1) - at(fine, r2))).toBeLessThan(big.depthM * 0.5);
  });

  it("more craters make rougher ground, and a crater is a bowl with a rim", () => {
    const grid = makeGrid(48);
    const c = makeCraters(5, "few", 1737, 9500)[0]!;
    const rel = craterRelief(grid, [c]);
    let min = 0;
    let max = 0;
    for (const v of rel) {
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
    expect(min).toBeLessThan(-c.depthM * 0.5);
    expect(max).toBeGreaterThan(0);
  });
});

describe("editing a moon never changes the planet's own surface", () => {
  registerWizardStages();
  it("builds the planet identically before and after the moon's surface is worked on", async () => {
    const w = worldWithMoons();
    const moon = idOf(w, "Selene");
    const hash = async (inputs: WorldInputs) => {
      const p = new Pipeline(inputs, { resolution: 24 });
      await p.run("height", { n: 24 });
      await p.run("climate", { n: 24 });
      return stableHash({
        h: [...p.raster("height.v0")!],
        t: [...p.raster("climate.temp.mean")!],
        statuses: p.statuses(),
      });
    };
    const before = await hash(w);
    const worked = updateInputs(w, (d) =>
      editMoonWorld(d, moon, (v) => {
        v.stages.crust.landFraction = 0.3;
        v.stages.height.mountainScale = 3;
        v.stages.climate.tempOffsetC = 40;
        v.seed += 99;
        v.edits.push({
          op: "brush",
          id: "b2",
          stage: "height",
          layer: "height.v0",
          mode: "raise",
          centre: [0, 1, 0],
          radius: 0.3,
          strength: 1,
          edge: "soft",
          amount: 900,
        });
      }),
    );
    expect(await hash(worked)).toBe(before);
    // And the planet's stages have no reason to be out of date: the hashes the pipeline compares are equal.
    const p1 = new Pipeline(w, { resolution: 24 });
    await p1.run("height", { n: 24 });
    p1.setInputs(worked);
    expect(p1.status("crust")).toBe("generated");
    expect(p1.status("height")).toBe("generated");
  });

  it("the starting surface is what a fresh moon world is", () => {
    const d = defaultMoonWorld();
    expect(d.stages.crust.landFraction).toBe(0.8);
    expect(d.stages.crust.craters).toBe("normal");
    expect(d.edits).toEqual([]);
  });
});
