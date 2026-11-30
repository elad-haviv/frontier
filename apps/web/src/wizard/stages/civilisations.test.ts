import { describe, expect, it } from "vitest";
import { lockFeature } from "../core/edits.ts";
import { type Grid, cellAt, distance, makeGrid } from "../core/grid.ts";
import { Pipeline, type StageContext } from "../core/pipeline.ts";
import {
  type Feature,
  type PointFeature,
  type WorldInputs,
  defaultInputs,
  parseInputs,
  serialiseInputs,
  updateInputs,
} from "../core/worldState.ts";
import { ICE, OCEAN } from "./biomes.ts";
import {
  KEYFRAMES,
  SETTLE_MAX_ALT_M,
  inputOf,
  keyframeYears,
  settlementsSkipped,
  simulate,
} from "./civilisations.ts";
import { shortestPath } from "./civ/spatial.ts";
import { landMask, landmasses } from "./civ/terrain.ts";
import { makeSim } from "./civ/world.ts";
import { registerWizardStages } from "./index.ts";

registerWizardStages();

const cache = new Map<string, Promise<Pipeline>>();
function build(seed: number, edit?: (d: WorldInputs) => void, n = 32, key?: string) {
  const run = async () => {
    const p = new Pipeline(
      updateInputs(defaultInputs(seed, "t"), (d) => edit?.(d)),
      { resolution: n },
    );
    await p.runAll();
    return p;
  };
  if (!key) return run();
  const k = `${seed}|${n}|${key}`;
  if (!cache.has(k)) cache.set(k, run());
  return cache.get(k)!;
}
const outs = (p: Pipeline) => p.outputs("civilisations")!;
const ofKind = (p: Pipeline, kind: string): Feature[] =>
  outs(p).features.filter((f) => f.kind === kind);
const sites = (p: Pipeline) => ofKind(p, "settlement") as PointFeature[];
const cellOf = (g: Grid, f: PointFeature) => cellAt(g, f.position[0], f.position[1], f.position[2]);
const num = (v: unknown): number => (typeof v === "number" ? v : NaN);

/** The connected groups of a state's cells (8-neighbour). */
function components(g: Grid, cells: number[]): number[][] {
  const set = new Set(cells);
  const seen = new Set<number>();
  const out: number[][] = [];
  for (const c of cells) {
    if (seen.has(c)) continue;
    const group: number[] = [];
    const stack = [c];
    seen.add(c);
    while (stack.length) {
      const i = stack.pop()!;
      group.push(i);
      for (let k = 0; k < 8; k++) {
        const j = g.nbr8[i * 8 + k]!;
        if (j !== i && set.has(j) && !seen.has(j)) {
          seen.add(j);
          stack.push(j);
        }
      }
    }
    out.push(group);
  }
  return out;
}

describe("civilisations stage (the simulation)", () => {
  it("is built, and has the settings the spec names", async () => {
    const { listStages } = await import("../core/pipeline.ts");
    const def = listStages().find((d) => d.id === "civilisations")!;
    expect(def.built).toBe(true);
    const s = defaultInputs(1).stages.civilisations;
    expect(s.settlements).toBeGreaterThan(5);
    expect(s.peoples).toBeGreaterThan(0);
    expect(s.years).toBeGreaterThan(300);
    expect(["tribal", "bronze", "iron", "medieval", "renaissance"]).toContain(s.era);
    expect(s.aggressiveness).toBeGreaterThanOrEqual(0);
    expect(s.magic).toBe(0);
  });

  it("makes settlement points with names, sizes, reasons and a date", async () => {
    const p = await build(3, undefined, 32, "base");
    const fs = sites(p);
    expect(fs.length).toBeGreaterThan(5);
    // The places standing at once keep to the setting (ruins are the history's, not counted).
    expect(fs.filter((f) => f.props["ruin"] !== true).length).toBeLessThanOrEqual(
      defaultInputs(3).stages.civilisations.settlements,
    );
    for (const f of fs) {
      expect(f.geom).toBe("point");
      expect(["hamlet", "town", "city", "capital"]).toContain(f.props["size"]);
      expect(String(f.props["reasons"]).length).toBeGreaterThan(0);
      expect(String(f.props["name"]).length).toBeGreaterThan(1);
      expect(num(f.props["pop"])).toBeGreaterThanOrEqual(f.props["ruin"] === true ? 0 : 1);
      expect(num(f.props["founded"])).toBeLessThanOrEqual(0);
    }
    expect(fs.some((f) => f.props["size"] === "capital")).toBe(true);
    // Names are not repeated.
    const names = fs.map((f) => String(f.props["name"]).toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it("follows the count setting", async () => {
    const few = sites(
      await build(3, (d) => {
        d.stages.civilisations.settlements = 5;
      }),
    );
    expect(few.length).toBeLessThanOrEqual(5);
    expect(few.length).toBeGreaterThan(0);
  });

  it("caps the places standing at once, not the ruins the history leaves", async () => {
    // A violent history leaves ruins; they do not use up the setting, and the world still has
    // as many living places as the setting allows.
    const p = await build(
      3,
      (d) => {
        d.stages.civilisations.settlements = 12;
        d.stages.civilisations.aggressiveness = 1;
        d.stages.civilisations.years = 4000;
      },
      32,
      "ruins",
    );
    const all = sites(p);
    const living = all.filter((f) => f.props["ruin"] !== true);
    expect(living.length).toBeLessThanOrEqual(12);
    expect(living.length).toBeGreaterThan(0);
    expect(all.length).toBeLessThanOrEqual(3 * 12 + 12);
  });

  it("is deterministic", async () => {
    const a = await build(8);
    const b = await build(8);
    expect(b.outputs("civilisations")!.features).toEqual(a.outputs("civilisations")!.features);
    for (const layer of [
      "civilisations.state",
      "civilisations.culture",
      "civilisations.population",
    ]) {
      expect(Array.from(b.raster(layer) as Uint8Array)).toEqual(
        Array.from(a.raster(layer) as Uint8Array),
      );
    }
  });

  it("puts no settlement in the sea, on ice, in a lake or on high mountains", async () => {
    const p = await build(8, undefined, 32, "seed8");
    const g = makeGrid(32);
    const height = p.raster("height.v0") as Float32Array;
    const biome = p.raster("biomes.class") as Uint8Array;
    const lake = p.raster("water.lake") as Uint8Array;
    const sea = p.inputs.planet.seaLevelM;
    expect(sites(p).length).toBeGreaterThan(0);
    for (const f of sites(p)) {
      const c = cellOf(g, f);
      expect(height[c]!).toBeGreaterThan(sea);
      expect(height[c]! - sea).toBeLessThanOrEqual(SETTLE_MAX_ALT_M);
      expect(biome[c]).not.toBe(ICE);
      expect(biome[c]).not.toBe(OCEAN);
      expect(lake[c]).toBe(0);
    }
  });

  it("keeps settlements well apart", async () => {
    const p = await build(8, undefined, 32, "seed8");
    const g = makeGrid(32);
    const a = sites(p);
    for (let i = 0; i < a.length; i++)
      for (let j = i + 1; j < a.length; j++)
        expect(distance(g, cellOf(g, a[i]!), cellOf(g, a[j]!))).toBeGreaterThanOrEqual(0.05);
  });

  it("makes states with capitals, in territory that is mostly one piece", async () => {
    const p = await build(3, undefined, 32, "base");
    const g = makeGrid(32);
    const state = p.raster("civilisations.state") as Uint8Array;
    const states = ofKind(p, "state").filter((f) => f.props["alive"] === true);
    expect(states.length).toBeGreaterThan(0);
    let total = 0;
    let main = 0;
    for (const st of states) {
      const index = num(st.props["index"]);
      const cells: number[] = [];
      for (let i = 0; i < state.length; i++) if (state[i] === index) cells.push(i);
      expect(cells.length).toBe(num(st.props["cells"]));
      expect(cells.length).toBeGreaterThan(0);
      const parts = components(g, cells).sort((a, b) => b.length - a.length);
      total += cells.length;
      main += parts[0]!.length;
      // A state has its capital inside it.
      const cap = sites(p).find((f) => num(f.props["index"]) === num(st.props["capital"]));
      expect(cap).toBeDefined();
      expect(state[cellOf(g, cap!)]).toBe(index);
      expect(st.geom).toBe("polygon");
      if (st.geom === "polygon") expect(st.rings.length).toBeGreaterThan(0);
    }
    // Colonies overseas are allowed, but the body of each state is one piece.
    expect(main / total).toBeGreaterThan(0.8);
  });

  it("stops state borders at mountains and seas, not at rivers", async () => {
    const p = await build(3, undefined, 32, "base");
    const g = makeGrid(32);
    const state = p.raster("civilisations.state") as Uint8Array;
    const river = p.raster("water.river") as Uint8Array;
    const height = p.raster("height.v0") as Float32Array;
    const sea = p.inputs.planet.seaLevelM;
    let border = 0;
    let onRiver = 0;
    let baseline = 0;
    let land = 0;
    for (let i = 0; i < g.count; i++) {
      if (height[i]! <= sea) continue;
      land++;
      if (river[i]! > 0) baseline++;
      const a = state[i]!;
      if (a === 0) continue;
      for (let k = 0; k < 4; k++) {
        const b = state[g.nbr4[i * 4 + k]!]!;
        if (b !== 0 && b !== a) {
          border++;
          if (river[i]! > 0) onRiver++;
          break;
        }
      }
    }
    expect(border).toBeGreaterThan(0);
    // Rivers are not a magnet for borders: no more of them on the border than on the land at large.
    expect(onRiver / border).toBeLessThanOrEqual((baseline / land) * 1.6 + 0.02);
  });

  it("joins its settlements by routes, and the routes run over land or sea as they say", async () => {
    const p = await build(3, undefined, 32, "base");
    const g = makeGrid(32);
    const height = p.raster("height.v0") as Float32Array;
    const biome = p.raster("biomes.class") as Uint8Array;
    const lake = p.raster("water.lake") as Uint8Array;
    const sea = p.inputs.planet.seaLevelM;
    const land = landMask(height, sea, lake, biome);
    const { id: isle } = landmasses(g, land);
    const living = sites(p).filter((f) => f.props["ruin"] === false);
    const roads = ofKind(p, "road");
    expect(roads.length).toBeGreaterThan(0);
    // Union-find over the land routes: every settlement of one landmass is in one group.
    const parent = new Map<number, number>();
    const find = (x: number): number => {
      if (!parent.has(x)) parent.set(x, x);
      let r = x;
      while (parent.get(r) !== r) r = parent.get(r)!;
      parent.set(x, r);
      return r;
    };
    const all = [...roads, ...ofKind(p, "sea-lane"), ...ofKind(p, "portal")];
    for (const r of all) {
      parent.set(find(num(r.props["from"])), find(num(r.props["to"])));
    }
    const byIsle = new Map<number, PointFeature[]>();
    for (const f of living) {
      const k = isle[cellOf(g, f)]!;
      byIsle.set(k, [...(byIsle.get(k) ?? []), f]);
    }
    // Every settlement of a landmass is joined to the others, unless no way over land exists
    // between them (a ridge or an ice sheet cuts the landmass in two).
    const sim = makeSim(inputOf(fakeContext(p)), g);
    for (const group of byIsle.values()) {
      const roots = new Map<number, PointFeature>();
      for (const f of group) roots.set(find(num(f.props["index"])), f);
      const reps = [...roots.values()];
      for (let i = 1; i < reps.length; i++) {
        expect(
          shortestPath(g, sim.t.edge, cellOf(g, reps[0]!), cellOf(g, reps[i]!), sim.scratch),
        ).toBeNull();
      }
    }
    for (const r of roads) {
      expect(r.geom).toBe("path");
      if (r.geom !== "path") continue;
      expect(r.points.length).toBeGreaterThanOrEqual(2);
      // The ends are at settlements.
      const first = cellAt(g, r.points[0]![0], r.points[0]![1], r.points[0]![2]);
      expect(land[first]).toBe(1);
      expect(["main", "secondary", "path"]).toContain(r.props["class"]);
    }
    for (const r of ofKind(p, "sea-lane")) {
      if (r.geom !== "path") continue;
      const mid = r.points[Math.floor(r.points.length / 2)]!;
      expect(land[cellAt(g, mid[0], mid[1], mid[2])]).toBe(0);
    }
  });

  it("carries goods along the routes", async () => {
    const p = await build(3, undefined, 32, "base");
    const goods = ofKind(p, "road").flatMap((r) => (r.props["goods"] as string[]) ?? []);
    expect(goods.length).toBeGreaterThan(0);
    expect(ofKind(p, "road").some((r) => r.props["class"] === "main")).toBe(true);
  });

  it("keeps a history in date order, inside the simulated years", async () => {
    const p = await build(3, undefined, 32, "base");
    const years = defaultInputs(3).stages.civilisations.years;
    const events = outs(p).features.filter((f) => ["event", "battle", "campaign"].includes(f.kind));
    expect(events.length).toBeGreaterThan(10);
    const ys = events.map((f) => num(f.props["year"]));
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    for (const y of ys) {
      expect(y).toBeGreaterThanOrEqual(-years);
      expect(y).toBeLessThanOrEqual(0);
    }
    const types = new Set(events.map((f) => f.props["type"]));
    for (const t of ["founding", "state", "religion"]) expect(types.has(t)).toBe(true);
    for (const e of events) {
      expect(String(e.props["title"]).length).toBeGreaterThan(3);
      expect(String(e.props["text"]).length).toBeGreaterThan(3);
    }
  });

  it("a peaceful world has fewer wars than a warlike one", async () => {
    const wars = async (a: number) => {
      const p = await build(
        3,
        (d) => {
          d.stages.civilisations.aggressiveness = a;
        },
        32,
        `aggr${a}`,
      );
      return outs(p).features.filter((f) => f.props["type"] === "war").length;
    };
    expect(await wars(1)).toBeGreaterThan(await wars(0));
  });

  it("makes cultures in a tree, religions that spread and holy places", async () => {
    const p = await build(3, undefined, 32, "base");
    const cultures = ofKind(p, "culture");
    const peoples = ofKind(p, "people");
    expect(peoples.length).toBeGreaterThan(0);
    expect(cultures.length).toBeGreaterThanOrEqual(peoples.length);
    const indices = new Set(cultures.map((c) => num(c.props["index"])));
    for (const c of cultures) {
      const parent = num(c.props["parent"]);
      if (parent > 0) expect(indices.has(parent)).toBe(true);
      expect(c.props["race"]).toBe("human");
    }
    const religions = ofKind(p, "religion");
    expect(religions.length).toBeGreaterThan(0);
    expect(ofKind(p, "holy-site").length).toBe(religions.length);
    const religion = p.raster("civilisations.religion") as Uint8Array;
    expect(Math.max(...religion)).toBeGreaterThan(0);
    expect(Math.max(...religion)).toBeLessThanOrEqual(religions.length);
  });

  it("keeps the map layers consistent with the features", async () => {
    const p = await build(3, undefined, 32, "base");
    const states = ofKind(p, "state").length;
    const cultures = ofKind(p, "culture").length;
    const state = p.raster("civilisations.state") as Uint8Array;
    const culture = p.raster("civilisations.culture") as Uint8Array;
    expect(Math.max(...state)).toBeLessThanOrEqual(states);
    expect(Math.max(...culture)).toBeLessThanOrEqual(cultures);
    const g = makeGrid(32);
    const pop = p.raster("civilisations.population") as Float32Array;
    const sea = p.inputs.planet.seaLevelM;
    const height = p.raster("height.v0") as Float32Array;
    for (let i = 0; i < g.count; i++) if (height[i]! <= sea) expect(pop[i]).toBe(0);
    expect(Math.max(...pop)).toBeGreaterThan(0.5);
    for (const layer of [
      "civilisations.habitability",
      "civilisations.capacity",
      "civilisations.road",
    ])
      expect(p.raster(layer)?.length).toBe(g.count);
  });

  it("keeps the state of the land at keyframes, for a timeline", async () => {
    const p = await build(3, undefined, 32, "base");
    const g = makeGrid(32);
    const years = defaultInputs(3).stages.civilisations.years;
    expect(keyframeYears(years)).toHaveLength(KEYFRAMES);
    const covered = (layer: string) => {
      const r = p.raster(layer) as Uint8Array;
      let n = 0;
      for (let i = 0; i < g.count; i++) if (r[i]) n++;
      return n;
    };
    for (let k = 1; k <= KEYFRAMES; k++) {
      expect(p.raster(`civilisations.state.kf${k}`)?.length).toBe(g.count);
      expect(p.raster(`civilisations.population.kf${k}`)?.length).toBe(g.count);
    }
    const popSum = (layer: string) => {
      const r = p.raster(layer) as Float32Array;
      let s = 0;
      for (const v of r) s += v;
      return s;
    };
    // People spread over the centuries.
    expect(popSum("civilisations.population.kf1")).toBeLessThan(popSum("civilisations.population"));
    expect(covered("civilisations.state.kf1")).toBeLessThanOrEqual(
      covered("civilisations.state") + g.count / 4,
    );
    const ordered = keyframeYears(years);
    expect(ordered).toEqual([...ordered].sort((a, b) => a - b));
  });

  it("has twelve keyframes, the first near the start of history and the rest in even steps", async () => {
    expect(KEYFRAMES).toBe(12);
    const ys = keyframeYears(2400);
    expect(ys).toHaveLength(12);
    // About 3% in: -2,328 of 2,400 years; the last is a step before now.
    expect(ys[0]).toBe(-2328);
    expect(ys[11]).toBe(-194);
    const steps = ys.slice(1).map((y, k) => y - ys[k]!);
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThanOrEqual(1);
    // Short and long histories too: strictly rising, inside the history.
    for (const years of [300, 1000, 8000]) {
      const k = keyframeYears(years);
      for (let i = 0; i < k.length; i++) {
        expect(k[i]!).toBeGreaterThan(-years);
        expect(k[i]!).toBeLessThan(0);
        if (i > 0) expect(k[i]!).toBeGreaterThan(k[i - 1]!);
      }
    }
    // The run keeps a raster and a year of settlement growth for every one of them.
    const p = await build(3, undefined, 32, "base");
    const sample = sites(p)[0]!;
    expect((sample.props["growthYears"] as number[]).slice(0, 12)).toEqual(
      keyframeYears(defaultInputs(3).stages.civilisations.years),
    );
    expect((sample.props["growth"] as unknown[]).length).toBe(13);
    // The first keyframe is a world just begun: far fewer people and places than at the end.
    const popSum = (layer: string) => (p.raster(layer) as Float32Array).reduce((a, b) => a + b, 0);
    expect(popSum("civilisations.population.kf1")).toBeLessThan(
      0.25 * popSum("civilisations.population"),
    );
  });

  it("makes a longer, richer history with a higher era, and nothing new from a tribal one", async () => {
    const tribal = await build(
      3,
      (d) => {
        d.stages.civilisations.era = "tribal";
      },
      32,
      "tribal",
    );
    const modern = await build(
      3,
      (d) => {
        d.stages.civilisations.era = "renaissance";
      },
      32,
      "renaissance",
    );
    const tech = (p: Pipeline) => Math.max(...ofKind(p, "people").map((f) => num(f.props["tech"])));
    expect(tech(tribal)).toBeLessThan(0.3);
    expect(tech(modern)).toBeGreaterThan(tech(tribal));
    const sum = (p: Pipeline) => {
      let s = 0;
      for (const v of p.raster("civilisations.population") as Float32Array) s += v;
      return s;
    };
    expect(sum(modern)).toBeGreaterThan(sum(tribal));
  });

  it("makes none on a world with no life, unless myth mode is on", async () => {
    const dead = await build(8, (d) => {
      d.planet.biosphere = "none";
    });
    expect(sites(dead)).toHaveLength(0);
    expect(settlementsSkipped(dead.inputs)).toMatch(/no life/);
    const myth = await build(8, (d) => {
      d.planet.biosphere = "none";
      d.mythMode = true;
    });
    expect(settlementsSkipped(myth.inputs)).toBeNull();
    expect(sites(myth).length).toBeGreaterThan(0);
  });

  it("keeps its ids when what is downstream of height changes", async () => {
    const p = await build(8);
    const before = sites(p).map((f) => f.id);
    p.setInputs(
      updateInputs(p.inputs, (d) => {
        d.stages.climate.precipScale = 1.05;
      }),
    );
    await p.runFrom("climate");
    const after = sites(p).map((f) => f.id);
    const kept = after.filter((id) => before.includes(id));
    expect(kept.length).toBeGreaterThanOrEqual(Math.floor(before.length / 2));
  });
});

describe("civilisations: hand edits and old worlds", () => {
  it("takes the author's own settlements into the world, without making a copy of them", async () => {
    const base = await build(3, undefined, 32, "base");
    const g = makeGrid(32);
    const state = base.raster("civilisations.state") as Uint8Array;
    // A land cell where nobody settled and the ground is free: an empty corner of a landmass.
    const taken = new Set(sites(base).map((f) => cellOf(g, f)));
    const height = base.raster("height.v0") as Float32Array;
    const score = base.raster("civilisations.habitability") as Float32Array;
    const sea = base.inputs.planet.seaLevelM;
    let pick = -1;
    for (let i = 0; i < g.count; i++) {
      if (height[i]! > sea && score[i]! > 0.2 && !taken.has(i) && state[i] === 0) {
        pick = i;
        break;
      }
    }
    expect(pick).toBeGreaterThanOrEqual(0);
    const p = await build(3, (d) => {
      d.userFeatures.push({
        id: "mine-1",
        kind: "settlement",
        position: [g.x[pick]!, g.y[pick]!, g.z[pick]!],
        props: {},
      });
    });
    // Not emitted twice: the author's point draws itself.
    expect(outs(p).features.some((f) => f.id === "mine-1")).toBe(false);
    // But the world knows it: a route reaches it, and people live there.
    const routes = outs(p).features.filter((f) => ["road", "sea-lane"].includes(f.kind));
    expect(routes.some((r) => r.props["fromId"] === "mine-1" || r.props["toId"] === "mine-1")).toBe(
      true,
    );
    expect((p.raster("civilisations.population") as Float32Array)[pick]!).toBeGreaterThan(0);
  });

  it("keeps a locked settlement exactly as it was when the world is made again", async () => {
    const p = await build(3, undefined, 32, "base");
    const target = sites(p).find((f) => f.props["size"] === "city") ?? sites(p)[1]!;
    const lock = lockFeature(target);
    const again = await build(3, (d) => {
      d.locks.push(lock);
      d.stages.civilisations.years = 2000;
      d.stages.civilisations.aggressiveness = 0.9;
    });
    const same = sites(again).filter((f) => f.id === target.id);
    expect(same).toHaveLength(1);
    expect(same[0]).toEqual(target);
    // And the world has the place in it: no second settlement within its spacing.
    const g = makeGrid(32);
    const near = sites(again).filter(
      (f) => f.id !== target.id && distance(g, cellOf(g, f), cellOf(g, target)) < 0.04,
    );
    expect(near).toHaveLength(0);
  });

  it("takes the author's own events as facts: an invasion in a given year stays in the history", async () => {
    const base = await build(3, undefined, 32, "base");
    const site = sites(base)[0]!;
    const p = await build(3, (d) => {
      d.events.push({
        id: "inv-1",
        kind: "invasion",
        time: -1000,
        position: site.position,
        payload: { name: "Northmen" },
      });
    });
    const inv = outs(p).features.filter((f) => f.props["type"] === "invasion");
    expect(inv).toHaveLength(1);
    expect(inv[0]!.props["pinned"]).toBe(true);
    expect(inv[0]!.props["source"]).toBe("manual");
    expect(Math.abs(num(inv[0]!.props["year"]) + 1000)).toBeLessThanOrEqual(120);
    expect(ofKind(p, "people").some((f) => f.props["name"] === "Northmen")).toBe(true);
    const ys = outs(p)
      .features.filter((f) => ["event", "battle", "campaign"].includes(f.kind))
      .map((f) => num(f.props["year"]));
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
  });

  it("opens a world saved before the simulation, with the new settings at their defaults", () => {
    const old = {
      v: 1,
      seed: 5,
      stages: { civilisations: { settlements: 14 } },
    };
    const parsed = parseInputs(old);
    expect(parsed.stages.civilisations.settlements).toBe(14);
    expect(parsed.stages.civilisations.peoples).toBe(4);
    expect(parsed.stages.civilisations.era).toBe("medieval");
    const again = parseInputs(serialiseInputs(parsed));
    expect(again.stages.civilisations).toEqual(parsed.stages.civilisations);
    const broken = parseInputs({ stages: { civilisations: { years: "long", era: "future" } } });
    expect(broken.stages.civilisations.years).toBe(2400);
    expect(broken.stages.civilisations.era).toBe("medieval");
  });
});

describe("civilisations: food", () => {
  it("lets the population follow the food", async () => {
    const p = await build(3, undefined, 32, "base");
    const total = (scale: number, tweak?: (i: ReturnType<typeof inputOf>) => void) => {
      const ctx = fakeContext(p);
      const input = inputOf(ctx);
      input.food.crops = input.food.crops.map((v) => v * scale);
      input.food.pasture = input.food.pasture.map((v) => v * scale);
      input.food.habit = input.food.habit.map((v) => v * scale);
      tweak?.(input);
      return simulate(input).totalPop;
    };
    const rich = total(1);
    const poor = total(0.4);
    expect(poor).toBeLessThan(rich * 0.8);
    expect(rich).toBeGreaterThan(0);
  });

  it("reads the Life stage's maps when it has run, and the land's own soil and water when not", async () => {
    const p = await build(3, undefined, 32, "base");
    const g = makeGrid(32);
    const without = inputOf(fakeContext(p));
    const crops = new Float32Array(g.count).fill(0.9);
    const pasture = new Float32Array(g.count).fill(0.1);
    const habit = new Float32Array(g.count).fill(0.8);
    const withLife = inputOf(
      fakeContext(p, { "life.crops": crops, "life.pasture": pasture, "life.habitability": habit }),
    );
    // Where there is land the Life values are what the simulation reads.
    const land = landMask(withLife.height, withLife.seaLevelM, withLife.lake, withLife.biome);
    let checked = 0;
    for (let i = 0; i < g.count; i++) {
      if (!land[i]) continue;
      expect(withLife.food.crops[i]).toBeCloseTo(0.9, 5);
      expect(withLife.food.pasture[i]).toBeCloseTo(0.1, 5);
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
    // Without it the food comes from soil, water and climate: it varies from place to place.
    const vals = new Set<number>();
    for (let i = 0; i < g.count; i++)
      if (land[i]) vals.add(Math.round(without.food.crops[i]! * 20));
    expect(vals.size).toBeGreaterThan(3);
    // A land the Life stage calls barren is far emptier than one it calls rich.
    const barren = inputOf(
      fakeContext(p, {
        "life.crops": new Float32Array(g.count),
        "life.pasture": new Float32Array(g.count),
        "life.habitability": new Float32Array(g.count).fill(0.05),
      }),
    );
    expect(simulate(barren).totalPop).toBeLessThan(simulate(withLife).totalPop * 0.5);
  });
});

/** A stage context over a finished pipeline, optionally with extra layers (the Life stage's). */
function fakeContext(p: Pipeline, extra: Record<string, Float32Array> = {}): StageContext {
  const hasLife = Object.keys(extra).length > 0;
  return {
    stage: "civilisations",
    grid: makeGrid(p.resolution),
    n: p.resolution,
    inputs: p.inputs,
    slice: null,
    rng: undefined as never,
    upstream: (dep) => p.outputs(dep)!,
    has: (dep) => (dep === "life" ? hasLife : !!p.outputs(dep)),
    raster: (layer) => extra[layer] ?? p.raster(layer),
    progress: () => undefined,
    cancelled: false,
    throwIfCancelled: () => undefined,
    importField: () => null,
  } as StageContext;
}

/** The share of the land people live on (2 or more a km2) that belongs to a state. */
function stateShare(p: Pipeline): number {
  const g = makeGrid(p.resolution);
  const pop = p.raster("civilisations.population") as Float32Array;
  const state = p.raster("civilisations.state") as Uint8Array;
  let peopled = 0;
  let held = 0;
  for (let i = 0; i < g.count; i++) {
    if (pop[i]! < 2) continue;
    peopled += g.area[i]!;
    if (state[i]! > 0) held += g.area[i]!;
  }
  return held / Math.max(1e-9, peopled);
}

const WORLDS = [3, 11, 48213, 77, 1234];
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe("civilisations: how believable the numbers are", () => {
  it("has most of the peopled land in a state at the Medieval era", async () => {
    const shares: number[] = [];
    for (const seed of WORLDS) shares.push(stateShare(await build(seed, undefined, 96, "full")));
    console.info(
      `medieval: state share of peopled land ${shares.map((v) => Math.round(v * 100)).join(" ")}%`,
    );
    for (const v of shares) {
      expect(v).toBeGreaterThan(0.58);
      expect(v).toBeLessThan(0.92);
    }
    expect(mean(shares)).toBeGreaterThan(0.7);
    expect(mean(shares)).toBeLessThan(0.85);
  }, 240000);

  it("has less of it in a state in the earlier eras", async () => {
    const eras: Record<string, number[]> = { tribal: [], bronze: [] };
    for (const seed of [3, 11, 48213]) {
      const p = await build(seed, undefined, 96);
      for (const era of ["tribal", "bronze"] as const) {
        p.setInputs(
          updateInputs(p.inputs, (d) => {
            d.stages.civilisations.era = era;
          }),
        );
        await p.run("civilisations");
        eras[era]!.push(stateShare(p));
      }
    }
    console.info(
      `state share of peopled land: tribal ${eras["tribal"]!.map((v) => Math.round(v * 100)).join(" ")}%, bronze ${eras["bronze"]!.map((v) => Math.round(v * 100)).join(" ")}%`,
    );
    expect(mean(eras["tribal"]!)).toBeLessThan(0.55);
    expect(mean(eras["tribal"]!)).toBeLessThan(mean(eras["bronze"]!));
    expect(mean(eras["bronze"]!)).toBeLessThan(0.72);
  }, 240000);

  it("has many hamlets and towns and few cities, not a land of cities", async () => {
    for (const seed of WORLDS) {
      const p = await build(seed, undefined, 96, "full");
      const living = sites(p).filter((f) => f.props["ruin"] !== true);
      const count = (size: string) => living.filter((f) => f.props["size"] === size).length;
      const hamlets = count("hamlet");
      const towns = count("town");
      const cities = count("city");
      expect(hamlets / living.length, `seed ${seed}`).toBeGreaterThan(0.35);
      expect(hamlets / living.length, `seed ${seed}`).toBeLessThan(0.7);
      expect(hamlets + towns, `seed ${seed}`).toBeGreaterThan(0.6 * living.length);
      expect(cities + count("capital"), `seed ${seed}`).toBeLessThan(hamlets);
      expect(hamlets).toBeGreaterThan(cities);
    }
  }, 240000);

  it("names a city-state after its capital, and leaves ruins in a long history", async () => {
    const { stateLabel } = await import("./civ/polity.ts");
    const state = {
      name: "Digtygard",
      capitalName: "Dofjord",
      type: "city-state",
      idx: 0,
    } as Parameters<typeof stateLabel>[0];
    expect(stateLabel(state)).toMatch(/Dofjord/);
    expect(stateLabel(state)).not.toMatch(/Digtygard/);
    expect(stateLabel({ ...state, type: "kingdom" })).toMatch(/Digtygard/);
    let ruined = 0;
    for (const seed of [...WORLDS, 11]) {
      const p = await build(
        seed,
        undefined,
        seed === 11 ? 32 : 96,
        seed === 11 ? "base11" : "full",
      );
      for (const st of ofKind(p, "state")) {
        if (st.props["type"] === "city-state")
          expect(String(st.props["name"])).toContain(String(st.props["capitalName"]));
      }
      if (sites(p).some((f) => f.props["ruin"] === true)) ruined++;
    }
    expect(ruined).toBeGreaterThanOrEqual(5);
  }, 240000);

  it("keeps its history in grammar: no 'arises', no plural clans, figures to two digits", async () => {
    const p = await build(48213, undefined, 96, "full");
    const events = ofKind(p, "event");
    expect(events.length).toBeGreaterThan(20);
    for (const e of events) {
      const title = String(e.props["title"]);
      expect(title).not.toMatch(/ arises$| fades$/);
      // Figures in the text ("about 12,000 people") have at most two figures that are not zeros.
      for (const m of String(e.props["text"]).matchAll(/about ([\d,]+) people/g)) {
        const digits = m[1]!.replace(/,/g, "");
        expect(digits.replace(/0+$/, "").length, `${e.props["text"]}`).toBeLessThanOrEqual(2);
      }
    }
    const faiths = events.filter((e) => e.props["type"] === "religion");
    expect(faiths.length).toBeGreaterThan(0);
    for (const e of faiths)
      expect(String(e.props["title"])).toMatch(/ (first worshipped near|founded after) /);
  }, 240000);
});

describe("civilisations: the preview is a coarse version of the same history", () => {
  const namesOf = (p: Pipeline, kind: string, aliveOnly = false) =>
    ofKind(p, kind)
      .filter((f) => !aliveOnly || f.props["alive"] === true)
      .map((f) => String(f.props["name"]));

  it("starts the same peoples, with the same names, and about as many states", async () => {
    let shared = 0;
    for (const seed of [3, 77, 1234]) {
      const coarse = await build(seed, undefined, 32, "coarse");
      const fine = await build(seed, undefined, 96, "full");
      const n = defaultInputs(seed).stages.civilisations.peoples;
      expect(namesOf(coarse, "people").slice(0, n)).toEqual(namesOf(fine, "people").slice(0, n));
      const sa = namesOf(coarse, "state", true);
      const sb = namesOf(fine, "state", true);
      expect(sa.length / sb.length, `seed ${seed}`).toBeGreaterThan(0.5);
      expect(sa.length / sb.length, `seed ${seed}`).toBeLessThan(2);
      shared += sa.filter((x) => sb.includes(x)).length;
    }
    // Some of the states standing now are the same ones, with the same names.
    expect(shared).toBeGreaterThanOrEqual(4);
  }, 240000);

  it("draws the homelands from the seed, not from the grid", async () => {
    // The first settlement of each people is in or by its homeland.
    const homes = (p: Pipeline): Vec[] => {
      const first = new Map<string, Vec>();
      for (const f of ofKind(p, "settlement") as PointFeature[]) {
        const key = String(f.props["peopleName"]);
        const year = num(f.props["founded"]);
        const prev = first.get(key);
        if (!prev || year < prev.year) first.set(key, { year, at: f.position });
      }
      return [...first.values()];
    };
    let near = 0;
    let all = 0;
    for (const seed of [3, 77, 1234]) {
      const a = homes(await build(seed, undefined, 32, "coarse"));
      const b = homes(await build(seed, undefined, 96, "full"));
      for (const v of a.slice(0, defaultInputs(seed).stages.civilisations.peoples)) {
        all++;
        const d = Math.min(
          ...b.map((w) =>
            Math.acos(
              Math.max(-1, Math.min(1, v.at[0] * w.at[0] + v.at[1] * w.at[1] + v.at[2] * w.at[2])),
            ),
          ),
        );
        if (d < 0.25) near++;
      }
    }
    // Most of the preview's peoples begin within about 1,600 km of where they begin at full size.
    expect(near / all).toBeGreaterThan(0.6);
  }, 240000);
});

interface Vec {
  year: number;
  at: [number, number, number];
}

describe("civilisations at full size", () => {
  it("runs in about a second", async () => {
    const p = await build(3, undefined, 96, "full");
    const ctx = fakeContext(p);
    const input = inputOf(ctx);
    const t0 = performance.now();
    const r = simulate(input);
    const ms = performance.now() - t0;
    console.info(`civilisations: full size simulation ${Math.round(ms)} ms`);
    expect(r.settlements.length).toBeGreaterThan(10);
    expect(ms).toBeLessThan(6000);
  }, 120000);
});
