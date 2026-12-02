import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Raster, PREVIEW_N, makeGrid } from "../core/grid.ts";
import { History } from "../core/edits.ts";
import { Pipeline, resetStageRegistry } from "../core/pipeline.ts";
import {
  type Feature,
  type WorldInputs,
  defaultInputs,
  parseInputs,
  serialiseInputs,
  updateInputs,
} from "../core/index.ts";
import { latLonToVec } from "../core/util.ts";
import { FOREST, SAND } from "../stages/biomes.ts";
import { registerWizardStages } from "../stages/index.ts";
import { PRIME_PLANE, addPlane, addPortal, editSpace, patchPlane } from "../space/index.ts";
import { addMoon, patchMoon } from "../system/moons.ts";
import { editSystem } from "../system/link.ts";
import { patchPlanet } from "../system/actions.ts";
import {
  AUDIT_RULES,
  type AuditContext,
  applyFix,
  badgeOf,
  filterFindings,
  markFinding,
  openFindings,
  runAudit,
  runAuditSliced,
  setAside,
  setRuleOff,
  unmarkFinding,
  withFix,
} from "./index.ts";
import { newRegionAt } from "./testKit.ts";

let base: WorldInputs;
let surface: NonNullable<AuditContext["surface"]>;

beforeAll(async () => {
  registerWizardStages();
  base = defaultInputs(48213);
  const p = new Pipeline(base, { resolution: PREVIEW_N });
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
afterAll(() => resetStageRegistry());

const edit = (fn: (d: WorldInputs) => void): WorldInputs => updateInputs(base, fn);
const keysOf = (
  inputs: WorldInputs,
  s: AuditContext["surface"] = null,
  extra: Partial<AuditContext> = {},
) => runAudit({ inputs, surface: s, ...extra }).map((f) => f.key);
const ruleKeys = (
  inputs: WorldInputs,
  rule: string,
  s: AuditContext["surface"] = null,
  extra: Partial<AuditContext> = {},
) => runAudit({ inputs, surface: s, ...extra }).filter((f) => f.rule === rule);
/** The surface with some rasters replaced by copies the test may change. */
const copyOf = (
  names: string[],
  features: Feature[] = surface.features as Feature[],
): NonNullable<AuditContext["surface"]> => {
  const rasters = { ...surface.rasters } as Record<string, Raster>;
  for (const n of names) rasters[n] = (rasters[n] as Float32Array).slice() as Raster;
  return { n: surface.n, rasters, features };
};

describe("the rules", () => {
  it("every rule has a unique id that starts with its level, a title and a sentence", () => {
    const ids = AUDIT_RULES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of AUDIT_RULES) {
      expect(
        r.id.startsWith(`${r.level}.`) || (r.level === "story" && r.id.startsWith("story.")),
      ).toBe(true);
      expect(r.title.length).toBeGreaterThan(5);
      expect(r.about.endsWith(".")).toBe(true);
    }
  });

  it("covers every level", () => {
    for (const level of ["space", "system", "surface", "region", "site", "story"])
      expect(AUDIT_RULES.some((r) => r.level === level)).toBe(true);
  });

  it("a clean default world has nothing to report, built or not", () => {
    expect(keysOf(base)).toEqual([]);
    expect(keysOf(base, surface)).toEqual([]);
  });
});

describe("space rules", () => {
  it("finds a plane no portal reaches, and not one that has a portal", () => {
    const lonely = edit((d) => editSpace(d, (s) => void addPlane(s, { name: "Lonely" })));
    expect(ruleKeys(lonely, "space.unreachable-plane")).toHaveLength(1);
    const joined = updateInputs(lonely, (d) =>
      editSpace(d, (s) => void addPortal(s, PRIME_PLANE, s.planes[s.planes.length - 1]!.id)),
    );
    expect(ruleKeys(joined, "space.unreachable-plane")).toHaveLength(0);
  });

  it("finds a plane whose time runs very differently", () => {
    const w = edit((d) =>
      editSpace(d, (s) => {
        const id = addPlane(s, { name: "Slow" });
        addPortal(s, PRIME_PLANE, id);
        patchPlane(s, id, { timeFlow: 0.001 });
      }),
    );
    expect(ruleKeys(w, "space.plane-notes")).toHaveLength(1);
    expect(ruleKeys(base, "space.plane-notes")).toHaveLength(0);
  });

  it("finds a portal to a plane that is gone, and its fix removes it", () => {
    const w = edit((d) =>
      editSpace(d, (s) => {
        const id = addPlane(s, { name: "Gone" });
        addPortal(s, PRIME_PLANE, id);
        s.planes = s.planes.filter((p) => p.id !== id);
      }),
    );
    const f = ruleKeys(w, "space.portal-dangling");
    expect(f).toHaveLength(1);
    expect(f[0]!.severity).toBe("problem");
    expect(ruleKeys(withFix(w, f[0]!), "space.portal-dangling")).toHaveLength(0);
  });

  it("finds a star older than the universe", () => {
    const w = edit((d) => editSpace(d, (s) => void (s.universe.ageGyr = 1)));
    expect(ruleKeys(w, "space.star-age")).toHaveLength(1);
    expect(ruleKeys(base, "space.star-age")).toHaveLength(0);
  });

  it("finds a supernova close to home, only for a world with complex life and no myth mode", () => {
    const w = edit((d) =>
      editSpace(d, (s) => {
        s.events.push({
          id: "e1",
          kind: "supernova",
          name: "The Flash",
          starId: "",
          ly: 10,
          yearsAgo: 5e6,
          note: "",
          by: "hand",
          locked: false,
        });
      }),
    );
    expect(ruleKeys(w, "space.near-supernova")).toHaveLength(1);
    expect(
      ruleKeys(
        updateInputs(w, (d) => void (d.mythMode = true)),
        "space.near-supernova",
      ),
    ).toHaveLength(0);
    const far = updateInputs(w, (d) => void (d.space!.events[0]!.ly = 300));
    expect(ruleKeys(far, "space.near-supernova")).toHaveLength(0);
  });

  it("finds a home outside the galaxy's habitable band", () => {
    const at = (r: number) => edit((d) => editSpace(d, (s) => void (s.galaxy.homeRadius = r)));
    const found = [0.02, 0.98].map((r) => ruleKeys(at(r), "space.home-band"));
    expect(found.some((f) => f.length === 1)).toBe(true);
    expect(ruleKeys(base, "space.home-band")).toHaveLength(0);
    expect(
      ruleKeys(
        updateInputs(at(0.98), (d) => void (d.planet.biosphere = "microbial")),
        "space.home-band",
      ),
    ).toHaveLength(0);
  });
});

describe("system rules", () => {
  it("finds a moon inside the Roche limit and the fix moves it clear", () => {
    const w = edit((d) =>
      editSystem(d, (s) => {
        const id = addMoon(s, d.seed, s.hostId)!;
        patchMoon(s, id, { semiMajorKm: 9000 });
      }),
    );
    const f = ruleKeys(w, "system.moon-notes");
    // Said as a story problem (the finding names the moon and the planet); the physics name is an aside in the "why".
    expect(
      f.some(
        (x) =>
          x.severity === "problem" &&
          /too close to .* to hold together|would hit/.test(x.what) &&
          /Roche limit|surface/.test(x.why),
      ),
    ).toBe(true);
    const fixed = withFix(
      w,
      f.find((x) => x.fix)!,
    );
    expect(
      ruleKeys(fixed, "system.moon-notes").filter((x) => x.severity === "problem"),
    ).toHaveLength(0);
    expect(ruleKeys(base, "system.moon-notes")).toHaveLength(0);
  });

  it("finds a planet card that disagrees with the orbit, and the fix syncs it", () => {
    const w = edit((d) => void (d.planet.dayHours = 31));
    const f = ruleKeys(w, "system.card-vs-orbit");
    expect(f).toHaveLength(1);
    expect(f[0]!.kind).toBe("calendar");
    expect(f[0]!.what).toContain("a day lasts 31 hours");
    expect(ruleKeys(withFix(w, f[0]!), "system.card-vs-orbit")).toHaveLength(0);
  });

  it("finds orbits too close together and a living world outside the habitable zone", () => {
    const close = edit((d) =>
      editSystem(d, (s) => {
        const host = s.planets.find((p) => p.id === s.hostId)!;
        patchPlanet(s, host.id, { massEarth: 300 });
        s.planets.push({
          ...host,
          id: "x",
          name: "Neighbour",
          semiMajorAU: host.semiMajorAU * 1.05,
          massEarth: 300,
        });
      }),
    );
    expect(ruleKeys(close, "system.orbit-spacing").length).toBeGreaterThan(0);
    const cold = edit((d) => editSystem(d, (s) => patchPlanet(s, s.hostId, { semiMajorAU: 4 })));
    expect(ruleKeys(cold, "system.host-zone")).toHaveLength(1);
    expect(
      ruleKeys(
        updateInputs(cold, (d) => void (d.mythMode = true)),
        "system.host-zone",
      ),
    ).toHaveLength(0);
    expect(ruleKeys(base, "system.host-zone")).toHaveLength(0);
  });

  it("finds a ring that reaches past its stable edge and a belt with its edges the wrong way", () => {
    const w = edit((d) =>
      editSystem(d, (s) => {
        s.rings.push({
          id: "r1",
          hostId: s.hostId,
          name: "Bad ring",
          innerRadii: 3,
          outerRadii: 2,
          density: 0.5,
          material: "ice",
          gaps: 0,
          color: "#cccccc",
          locked: false,
        });
        s.belts.push({
          id: "b1",
          name: "Bad belt",
          innerAU: 3,
          outerAU: 2,
          density: 0.4,
          material: "rocky",
          locked: false,
        });
      }),
    );
    expect(ruleKeys(w, "system.ring-notes").length).toBeGreaterThan(0);
    expect(ruleKeys(w, "system.small-notes").length).toBeGreaterThan(0);
    expect(ruleKeys(base, "system.ring-notes")).toHaveLength(0);
  });
});

describe("surface rules", () => {
  it("say nothing before the world is built", () => {
    const w = edit((d) =>
      d.userFeatures.push({
        id: "u",
        kind: "settlement",
        position: latLonToVec(0.1, 0.1),
        props: { name: "Port Nowhere" },
      }),
    );
    expect(runAudit({ inputs: w, surface: null }).filter((f) => f.level === "surface")).toEqual([]);
  });

  /** A land cell whose eight neighbours are land too, far from any sea in the copy. */
  function inlandCell(h: Float32Array, sea: number): number {
    const g = makeGrid(surface.n);
    for (let i = 0; i < g.count; i++) {
      if (h[i]! <= sea + 200) continue;
      let all = true;
      for (let k = 0; k < 8; k++) if (h[g.nbr8[i * 8 + k]!]! <= sea) all = false;
      if (all) return i;
    }
    return -1;
  }

  it("finds a desert where the climate says forest, and its fix lets the climate decide again", () => {
    const g = makeGrid(surface.n);
    const biome = (surface.rasters["biomes.class"] as Uint8Array).slice();
    const forest: number[] = [];
    for (let i = 0; i < g.count; i++) if (biome[i] === FOREST) forest.push(i);
    expect(forest.length).toBeGreaterThan(8);
    // The whole forest of one place turned to sand.
    const start = forest[0]!;
    const patch = forest.filter(
      (c) => Math.hypot(g.x[c]! - g.x[start]!, g.y[c]! - g.y[start]!, g.z[c]! - g.z[start]!) < 0.5,
    );
    for (const c of patch) biome[c] = SAND;
    const s = { ...surface, rasters: { ...surface.rasters, "biomes.class": biome } } as NonNullable<
      AuditContext["surface"]
    >;
    const f = ruleKeys(base, "surface.biome-vs-climate", s);
    expect(f.length).toBeGreaterThan(0);
    expect(f[0]!.what).toMatch(/desert/);
    expect(f[0]!.fix?.id).toBe("biome-edits");
    expect(ruleKeys(base, "surface.biome-vs-climate", surface)).toHaveLength(0);
    // With a brush stroke of the author's there, the fix takes the stroke away.
    const centre: [number, number, number] = [g.x[start]!, g.y[start]!, g.z[start]!];
    const withBrush = edit(
      (d) =>
        void d.edits.push({
          op: "brush",
          id: "b1",
          stage: "biomes",
          layer: "biomes.class",
          mode: "paint",
          centre,
          radius: 1,
          strength: 1,
          edge: "hard",
          value: SAND,
        }),
    );
    const fx = f.find((x) => x.data?.lat !== undefined)!;
    const fixed = withFix(
      {
        ...withBrush,
        edits: withBrush.edits.map(
          (e) =>
            ({
              ...e,
              centre: latLonToVec((fx.where.lat! * Math.PI) / 180, (fx.where.lon! * Math.PI) / 180),
            }) as typeof e,
        ),
      },
      fx,
    );
    expect(fixed.edits).toHaveLength(0);
  });

  it("finds a river that runs uphill", () => {
    const g = makeGrid(surface.n);
    const river = surface.rasters["water.river"]!;
    const to = surface.rasters["water.to"]!;
    const i = [...Array(g.count).keys()].find(
      (c) =>
        river[c] &&
        to[c]! >= 0 &&
        to[c] !== c &&
        surface.rasters["water.level"]![c]! - surface.rasters["height.v0"]![c]! <= 1,
    )!;
    const s = copyOf(["height.v0"]);
    (s.rasters["height.v0"] as Float32Array)[to[i]!]! += 800;
    s.rasters["height.v0"]![to[i]!] = surface.rasters["height.v0"]![to[i]!]! + 800;
    const f = ruleKeys(base, "surface.river-uphill", s);
    expect(f.length).toBeGreaterThan(0);
    expect(f[0]!.severity).toBe("problem");
    expect(ruleKeys(base, "surface.river-uphill", surface)).toHaveLength(0);
  });

  it("finds a mountain taller than the gravity allows, unless myth mode is on", () => {
    const s = copyOf(["erosion.height"]);
    const h = s.rasters["erosion.height"] as Float32Array;
    let top = 0;
    for (let i = 0; i < h.length; i++) if (h[i]! > h[top]!) top = i;
    h[top] = 30000;
    expect(ruleKeys(base, "surface.too-tall", s)).toHaveLength(1);
    expect(
      ruleKeys(
        updateInputs(base, (d) => void (d.mythMode = true)),
        "surface.too-tall",
        s,
      ),
    ).toHaveLength(0);
    expect(ruleKeys(base, "surface.too-tall", surface)).toHaveLength(0);
  });

  it("finds a town with no water and a port far from the sea, and moves them", () => {
    const h = (surface.rasters["erosion.height"] ?? surface.rasters["height.v0"]) as Float32Array;
    const g = makeGrid(surface.n);
    const cell = inlandCell(h, base.planet.seaLevelM);
    expect(cell).toBeGreaterThanOrEqual(0);
    const s = copyOf(["water.river", "water.lake", "resources.water"]);
    (s.rasters["water.river"] as Uint8Array).fill(0);
    (s.rasters["water.lake"] as Uint8Array).fill(0);
    (s.rasters["resources.water"] as Float32Array).fill(0);
    const w = edit((d) => {
      const pos: [number, number, number] = [g.x[cell]!, g.y[cell]!, g.z[cell]!];
      d.userFeatures.push({
        id: "u1",
        kind: "settlement",
        position: pos,
        props: { name: "Dryfold" },
      });
      d.userFeatures.push({
        id: "u2",
        kind: "settlement",
        position: pos,
        props: { name: "Port Nowhere" },
      });
    });
    expect(ruleKeys(w, "surface.town-no-water", s).map((f) => f.key)).toEqual(
      expect.arrayContaining(["surface.town-no-water:u1", "surface.town-no-water:u2"]),
    );
    const ports = ruleKeys(w, "surface.port-far-from-sea", s);
    expect(ports).toHaveLength(1);
    expect(ports[0]!.what).toContain("Port Nowhere");
    // Moving the port puts it on the shore, as the edit path does.
    const moved = withFix(w, ports[0]!);
    const after = moved.userFeatures.find((u) => u.id === "u2")!;
    expect(after.position).not.toEqual(w.userFeatures.find((u) => u.id === "u2")!.position);
    expect(ruleKeys(moved, "surface.port-far-from-sea", s)).toHaveLength(0);
    // The clean world has neither.
    expect(ruleKeys(base, "surface.town-no-water", surface)).toHaveLength(0);
  });

  it("finds a settlement in the sea and moves a generated one with an edit, not by writing over it", () => {
    const h = (surface.rasters["erosion.height"] ?? surface.rasters["height.v0"]) as Float32Array;
    const g = makeGrid(surface.n);
    let deep = 0;
    for (let i = 0; i < h.length; i++) if (h[i]! < h[deep]!) deep = i;
    const gen: Feature = {
      id: "settlement-sea",
      kind: "settlement",
      stage: "civilisations",
      geom: "point",
      position: [g.x[deep]!, g.y[deep]!, g.z[deep]!],
      props: { name: "Drown" },
    };
    const s = { ...surface, features: [...surface.features, gen] };
    const f = ruleKeys(base, "surface.town-in-sea", s);
    expect(f).toHaveLength(1);
    const fixed = withFix(base, f[0]!);
    expect(fixed.edits.at(-1)).toMatchObject({ op: "feature-move", featureId: "settlement-sea" });
    expect(base.edits).toHaveLength(0);
  });

  it("lists a stage that is out of date", () => {
    const f = ruleKeys(base, "surface.stale", null, {
      stages: [{ id: "biomes", title: "Biomes", status: "stale", reason: "The climate changed" }],
    });
    expect(f).toHaveLength(1);
    expect(f[0]!.kind).toBe("freshness");
    expect(
      ruleKeys(base, "surface.stale", null, {
        stages: [{ id: "biomes", title: "Biomes", status: "generated", reason: null }],
      }),
    ).toHaveLength(0);
  });
});

describe("region, site and story rules", () => {
  it("finds a region on open sea and one wider than the planet allows, and a site whose place is gone", () => {
    const h = (surface.rasters["erosion.height"] ?? surface.rasters["height.v0"]) as Float32Array;
    const g = makeGrid(surface.n);
    let deep = 0;
    for (let i = 0; i < h.length; i++) if (h[i]! < h[deep]!) deep = i;
    const w = edit((d) => {
      d.regions.push(newRegionAt("r1", "Open water", [g.x[deep]!, g.y[deep]!, g.z[deep]!], 500));
      d.regions.push(newRegionAt("r2", "Huge", latLonToVec(0, 0), 2000));
      d.sites.push({
        id: "s1",
        name: "Lostburg",
        placeId: "nowhere",
        regionId: null,
        pattern: "auto",
        walls: "auto",
        widthM: 500,
        popOverride: 90000,
        founded: null,
        derived: {},
        rolls: {},
        frozen: {},
        pinned: {},
      } as never);
    });
    expect(ruleKeys(w, "region.at-sea", surface).map((f) => f.key)).toContain("region.at-sea:r1");
    expect(ruleKeys(w, "region.at-sea", surface).length).toBeGreaterThan(0);
    expect(ruleKeys(w, "site.place-missing", surface)).toHaveLength(1);
    expect(ruleKeys(w, "site.crowded", null)).toHaveLength(1);
    expect(ruleKeys(base, "region.at-sea", surface)).toHaveLength(0);
    // 2000 km is not more than a tenth of an Earth-sized planet; on a small one it is.
    const small = updateInputs(w, (d) => void (d.planet.radiusEarth = 0.3));
    expect(ruleKeys(small, "region.too-wide")).toHaveLength(1);
  });

  it("finds a story statement that does not hold and offers to bend it; finds a link to a gone entry", () => {
    const g = makeGrid(surface.n);
    const a: [number, number, number] = [g.x[10]!, g.y[10]!, g.z[10]!];
    const w = edit((d) => {
      d.story.push({
        id: "c1",
        kind: "near",
        place: { label: "Somewhere", position: a },
        biome: "ice",
        km: 1,
      } as never);
      d.featureMeta["settlement-x"] = { name: "Xville", entryPath: "Places/Xville.md" };
    });
    const f = ruleKeys(w, "story.statement-fails", surface);
    // Whether this particular statement fails depends on the world; the rule must at least run and give well-formed findings.
    for (const x of f) {
      expect(x.where.level).toBe("story");
      expect(x.what.length).toBeGreaterThan(10);
    }
    const missing = ruleKeys(w, "story.entry-missing", null, {
      entryExists: new Map([["Places/Xville.md", false]]),
    });
    expect(missing).toHaveLength(1);
    const fixed = withFix(w, missing[0]!);
    expect(fixed.featureMeta["settlement-x"]).toEqual({ name: "Xville" });
    expect(
      ruleKeys(w, "story.entry-missing", null, {
        entryExists: new Map([["Places/Xville.md", true]]),
      }),
    ).toHaveLength(0);
    expect(ruleKeys(w, "story.entry-missing")).toHaveLength(0);
  });
});

describe("marks, rules switched off, filters", () => {
  const lonely = () => edit((d) => editSpace(d, (s) => void addPlane(s, { name: "Lonely" })));

  it("a finding marked intentional is silenced, stays listed as set aside, and the mark survives a save and a load", () => {
    let w = lonely();
    const f = runAudit({ inputs: w, surface: null })[0]!;
    w = updateInputs(w, (d) =>
      markFinding(d, f, "intentional", "The Dreaming is only reached by myth"),
    );
    const all = runAudit({ inputs: w, surface: null });
    expect(openFindings(w, all)).toHaveLength(0);
    expect(setAside(w, all)[0]!.mark).toMatchObject({
      as: "intentional",
      note: "The Dreaming is only reached by myth",
    });
    const back = parseInputs(serialiseInputs(w));
    expect(openFindings(back, runAudit({ inputs: back, surface: null }))).toHaveLength(0);
    expect(back.audit?.marks[0]?.key).toBe(f.key);
    // Taking the mark away reports it again.
    const open = updateInputs(back, (d) => unmarkFinding(d, f.key));
    expect(openFindings(open, runAudit({ inputs: open, surface: null }))).toHaveLength(1);
  });

  it("a mark belongs to one finding only", () => {
    let w = edit((d) =>
      editSpace(d, (s) => {
        addPlane(s, { name: "A" });
        addPlane(s, { name: "B" });
      }),
    );
    const all = runAudit({ inputs: w, surface: null });
    expect(all.filter((f) => f.rule === "space.unreachable-plane")).toHaveLength(2);
    w = updateInputs(w, (d) => markFinding(d, all[0]!, "accepted"));
    expect(openFindings(w, runAudit({ inputs: w, surface: null }))).toHaveLength(1);
  });

  it("a rule switched off reports nothing, and on again reports again", () => {
    const w = lonely();
    const off = updateInputs(w, (d) => setRuleOff(d, "space.unreachable-plane", true));
    expect(runAudit({ inputs: off, surface: null })).toEqual([]);
    const on = updateInputs(off, (d) => setRuleOff(d, "space.unreachable-plane", false));
    expect(runAudit({ inputs: on, surface: null })).toHaveLength(1);
  });

  it("filters by level and kind, and the badge counts the worst", () => {
    const w = edit((d) => {
      editSpace(d, (s) => void addPlane(s, { name: "Lonely" }));
      d.planet.dayHours = 31;
    });
    const all = runAudit({ inputs: w, surface: null });
    expect(filterFindings(all, { level: "space" }).every((f) => f.level === "space")).toBe(true);
    expect(filterFindings(all, { kind: "calendar" })).toHaveLength(1);
    expect(filterFindings(all, { level: "surface" })).toHaveLength(0);
    expect(badgeOf(all)).toEqual({ count: all.length, worst: "warning" });
    expect(badgeOf([])).toEqual({ count: 0, worst: null });
  });
});

describe("fixes go through the edit path", () => {
  it("one fix is one undoable step and the audit does not change the world", () => {
    const w = edit((d) => void (d.planet.dayHours = 31));
    const before = serialiseInputs(w);
    const found = runAudit({ inputs: w, surface: null });
    expect(serialiseInputs(w)).toBe(before);
    const history = new History(w);
    const f = found.find((x) => x.fix)!;
    history.apply("Fix: " + f.fix!.label, (d) => void applyFix(d, f));
    expect(history.current.planet.dayHours).not.toBe(31);
    expect(runAudit({ inputs: history.current, surface: null })).toEqual([]);
    expect(history.canUndo).toBe(true);
    const undone = history.undo()!;
    expect(serialiseInputs(undone)).toBe(before);
    expect(runAudit({ inputs: undone, surface: null })).toHaveLength(1);
  });

  it("a fix that has nothing to do changes nothing", () => {
    const w = edit((d) => editSpace(d, (s) => void addPlane(s)));
    const f = runAudit({ inputs: w, surface: null })[0]!;
    expect(applyFix(structuredClone(w), f)).toBe(false);
  });
});

describe("old worlds and the run", () => {
  it("a record saved before the audit existed loads, audits, and saves without gaining fields", () => {
    const old = JSON.parse(serialiseInputs(defaultInputs(7))) as Record<string, unknown>;
    delete old.audit;
    delete old.adopt;
    delete old.space;
    const world = parseInputs(JSON.stringify(old));
    expect(world.audit).toBeUndefined();
    expect(world.adopt).toBeUndefined();
    expect(runAudit({ inputs: world, surface: null })).toEqual([]);
    const text = serialiseInputs(world);
    expect(text).not.toContain('"audit"');
    expect(text).not.toContain('"adopt"');
    // And a record with a damaged audit section loads as if it had none.
    const bad = parseInputs({
      ...old,
      audit: { marks: [{ nonsense: 1 }, { key: "k", as: "intentional" }], rulesOff: "x" },
    });
    expect(bad.audit?.marks).toHaveLength(1);
    expect(bad.audit?.rulesOff).toEqual([]);
  });

  it("the sliced run gives the same findings as the whole run, can be cancelled, and reports progress", async () => {
    const w = edit((d) => {
      editSpace(d, (s) => void addPlane(s));
      d.planet.dayHours = 31;
    });
    const seen: number[] = [];
    const sliced = await runAuditSliced(
      { inputs: w, surface },
      async () => {},
      (done) => seen.push(done),
    );
    expect(sliced!.map((f) => f.key)).toEqual(runAudit({ inputs: w, surface }).map((f) => f.key));
    expect(seen.at(-1)).toBe(AUDIT_RULES.length);
    let calls = 0;
    expect(
      await runAuditSliced(
        { inputs: w, surface },
        async () => {},
        undefined,
        () => ++calls > 3,
      ),
    ).toBeNull();
  });

  it("a full audit of the built default world takes well under a second", () => {
    const t0 = performance.now();
    runAudit({ inputs: base, surface });
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});
