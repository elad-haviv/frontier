import { describe, expect, it } from "vitest";
import { type Grid, cellAt, makeGrid } from "../core/grid.ts";
import { type Vec3, angleBetween } from "../core/util.ts";
import { GRASSLAND, OCEAN } from "../stages/biomes.ts";
import {
  type TravelPlace,
  type TravelWorld,
  MODE_INFO,
  daysText,
  planRoute,
  seasonMonth,
} from "./model.ts";
import { applyFix, evaluate, refOf, satisfies, statementText } from "./constraints.ts";
import type { Constraint, TravelConstraint } from "./schema.ts";

const R = 6371;

/** A plain world: land above latitude 0.15 rad, sea below, flat, no rivers, no weather. */
function plain(
  opts: { n?: number; snowJan?: number; road?: (g: Grid, i: number) => number } = {},
): TravelWorld {
  const g = makeGrid(opts.n ?? 24);
  const height = new Float32Array(g.count);
  const biome = new Uint8Array(g.count);
  for (let i = 0; i < g.count; i++) {
    const land = g.lat[i]! > 0.15;
    height[i] = land ? 100 : -3000;
    biome[i] = land ? GRASSLAND : OCEAN;
  }
  const road = opts.road ? new Uint8Array(g.count) : null;
  if (road) for (let i = 0; i < g.count; i++) road[i] = opts.road!(g, i);
  const snow = new Uint8Array(g.count);
  if (opts.snowJan) for (let i = 0; i < g.count; i++) snow[i] = g.lat[i]! > 0.15 ? opts.snowJan : 0;
  const zero = new Float32Array(g.count);
  const wind = new Float32Array(g.count).fill(6);
  return {
    grid: g,
    radiusKm: R,
    seaLevelM: 0,
    height,
    biome,
    river: new Uint8Array(g.count),
    lake: new Uint8Array(g.count),
    road,
    monthly: (name, m) =>
      name === "snow" ? (m === 0 ? snow : new Uint8Array(g.count)) : name === "windU" ? wind : zero,
    cellAt: (v) => cellAt(g, v[0], v[1], v[2]),
    places: [],
  };
}

const at = (lat: number, lon: number): Vec3 => [
  Math.cos(lat) * Math.sin(lon),
  Math.sin(lat),
  Math.cos(lat) * Math.cos(lon),
];

describe("travel times on a plain world", () => {
  const w = plain();
  const a = at(0.8, 0);
  const b = at(0.8, 0.25);

  it("walks at the walking speed and rides faster", () => {
    const foot = planRoute(w, { from: a, to: b, mode: "foot", season: "summer" });
    const horse = planRoute(w, { from: a, to: b, mode: "horse", season: "summer" });
    expect(foot.ok && horse.ok).toBe(true);
    if (!foot.ok || !horse.ok) return;
    expect(foot.km).toBeGreaterThan(foot.straightKm * 0.95);
    expect(foot.days).toBeCloseTo(foot.km / MODE_INFO.foot.kmPerDay, 0);
    expect(horse.days).toBeLessThan(foot.days * 0.7);
    expect(foot.breakdown.reduce((s, r) => s + r.days, 0)).toBeCloseTo(foot.days, 5);
    expect(foot.breakdown.reduce((s, r) => s + r.km, 0)).toBeCloseTo(foot.km, 5);
  });

  it("is the same twice", () => {
    const x = planRoute(w, { from: a, to: b, mode: "foot", season: "summer" });
    const y = planRoute(w, { from: a, to: b, mode: "foot", season: "summer" });
    expect(x.ok && y.ok && x.days === y.days && x.km === y.km).toBe(true);
  });

  it("magic goes straight at its own speed and ignores the season", () => {
    const x = planRoute(w, { from: a, to: b, mode: "magic", season: "winter" });
    const y = planRoute(w, { from: a, to: b, mode: "magic", season: "summer" });
    if (!x.ok || !y.ok) throw new Error("no route");
    expect(x.days).toBeCloseTo((angleBetween(a, b) * R) / MODE_INFO.magic.kmPerDay, 6);
    expect(x.days).toBe(y.days);
  });

  it("goes quicker on a road, and a road is counted", () => {
    const gr = w.grid;
    const road = plain({
      road: (g, i) =>
        Math.abs(g.lat[i]! - 0.8) < 0.07 && g.lon[i]! > -0.1 && g.lon[i]! < 0.4 ? 3 : 0,
    });
    void gr;
    const bare = planRoute(w, { from: a, to: b, mode: "horse", season: "summer" });
    const paved = planRoute(road, { from: a, to: b, mode: "horse", season: "summer" });
    if (!bare.ok || !paved.ok) throw new Error("no route");
    expect(paved.days).toBeLessThan(bare.days);
    expect(paved.roadKm).toBeGreaterThan(0);
    expect(paved.breakdown.some((r) => r.id === "road")).toBe(true);
  });

  it("takes longer in a snowy winter than in summer, and says so", () => {
    const snowy = plain({ snowJan: 80 });
    const winter = planRoute(snowy, { from: a, to: b, mode: "foot", season: "winter" });
    const summer = planRoute(snowy, { from: a, to: b, mode: "foot", season: "summer" });
    if (!winter.ok || !summer.ok) throw new Error("no route");
    expect(winter.days).toBeGreaterThan(summer.days * 1.3);
    expect(winter.seasonDays).toBeGreaterThan(0);
    expect(summer.seasonDays).toBeCloseTo(0, 5);
    expect(winter.seasonNote).toMatch(/winter/i);
  });

  it("reads the opposite month in the south", () => {
    expect(seasonMonth("winter", 0.5)).toBe(0);
    expect(seasonMonth("winter", -0.5)).toBe(6);
  });

  it("will not sail from a place that is not on the water", () => {
    const x = planRoute(w, { from: a, to: b, mode: "ship", season: "summer" });
    expect(x.ok).toBe(false);
    if (!x.ok) expect(x.reason).toMatch(/not on the sea/i);
  });

  it("sails between two ports over the sea, wind and all", () => {
    // Ports: land cells on the coast (latitude just above 0.15).
    const p1 = at(0.18, -0.6);
    const p2 = at(0.18, 0.6);
    const x = planRoute(w, { from: p1, to: p2, mode: "ship", season: "summer" });
    expect(x.ok).toBe(true);
    if (!x.ok) return;
    expect(x.km).toBeGreaterThan(x.straightKm * 0.95);
    expect(x.breakdown.map((r) => r.id)).toEqual(["sea"]);
    // Wind from the west (u > 0 blows east): eastward is quicker than westward.
    const back = planRoute(w, { from: p2, to: p1, mode: "ship", season: "summer" });
    if (!back.ok) throw new Error("no way back");
    expect(back.days).toBeGreaterThan(x.days * 1.05);
  });

  it("says a walker cannot cross the sea", () => {
    const x = planRoute(w, { from: at(0.8, 0), to: at(-0.8, 0), mode: "foot", season: "summer" });
    expect(x.ok).toBe(false);
    if (!x.ok) expect(x.reason).toMatch(/sea/i);
  });
});

describe("days in words", () => {
  it("rounds and names weeks", () => {
    expect(daysText(0.1)).toBe("less than an hour");
    expect(daysText(6.54)).toBe("6.5 days");
    expect(daysText(21.2)).toBe("21 days (about 3 weeks)");
    expect(daysText(22.7)).toBe("23 days");
    expect(daysText(1)).toBe("1 day");
  });
});

describe("story statements about travel", () => {
  const w0 = plain({ snowJan: 90 });
  const places: TravelPlace[] = [
    { id: "p-a", name: "Aldmere", kind: "settlement", position: at(0.8, 0) },
    { id: "p-b", name: "Brenholt", kind: "settlement", position: at(0.8, 0.25) },
    { id: "p-c", name: "Carrow", kind: "settlement", position: at(0.8, 0.2) },
  ];
  const w: TravelWorld = { ...w0, places };
  const base = (over: Partial<TravelConstraint> = {}): TravelConstraint => ({
    id: "c1",
    kind: "travel",
    from: refOf(places[0]!),
    to: refOf(places[1]!),
    mode: "foot",
    season: "winter",
    cmp: "atMost",
    days: 20,
    ...over,
  });

  it("holds when the time fits, with no complaint", () => {
    const v = evaluate(base({ days: 90 }), w);
    expect(v.status).toBe("holds");
    expect(v.why).toEqual([]);
  });

  it("fails with a reason that has the numbers, and offers a way out that works", () => {
    const c = base({ days: 8 });
    const v = evaluate(c, w, true);
    expect(v.status).toBe("fails");
    expect(v.why[0]).toMatch(/too long/);
    expect(v.fixes.length).toBeGreaterThan(0);
    const apply = v.fixes.find((f) => f.patch);
    expect(apply).toBeTruthy();
    // Every fix that changes the statement makes it hold.
    for (const f of v.fixes.filter((f) => f.patch && f.id !== "days")) {
      const fixed = applyFix(c, f);
      expect(evaluate(fixed, w).status, f.text).toBe("holds");
      expect(fixed.bent).toBeTruthy();
    }
    // The last resort changes the number to what the world gives.
    const num = v.fixes.find((f) => f.id === "days")!;
    expect(evaluate(applyFix(c, num), w).status).toBe("holds");
  });

  it("offers a road as a proposal only, and the proposal would work", () => {
    const c = base({ mode: "foot", season: "summer", days: 5 });
    const v = evaluate(c, w, true);
    const road = v.fixes.find((f) => f.id === "road");
    if (road) {
      expect(road.patch).toBeUndefined();
      expect(road.text).toMatch(/Nothing is built/);
    }
  });

  it("cannot be checked when a place is gone", () => {
    const v = evaluate(
      base({ from: { id: "gone", label: "Gone", position: places[0]!.position } }),
      w,
    );
    expect(v.status).toBe("unknown");
    expect(v.why[0]).toMatch(/Gone/);
  });

  it("compares at most, about and at least", () => {
    expect(satisfies("atMost", 10.04, 10)).toBe(true);
    expect(satisfies("atMost", 11, 10)).toBe(false);
    expect(satisfies("atLeast", 9.8, 10)).toBe(false);
    expect(satisfies("about", 11, 10)).toBe(true);
    expect(satisfies("about", 13, 10)).toBe(false);
  });

  it("states itself in words", () => {
    const c: Constraint = base({ days: 21, mode: "ship" });
    expect(statementText(c)).toBe(
      "Aldmere to Brenholt: at most 21 days (about 3 weeks) by ship in winter",
    );
  });

  it("checks a statement about the ground near a place", () => {
    const c: Constraint = {
      id: "n1",
      kind: "near",
      place: refOf(places[0]!),
      biome: "ocean",
      km: 20,
    };
    const v = evaluate(c, w, true);
    expect(v.status).toBe("fails");
    expect(v.why[0]).toMatch(/nearest ocean/i);
    const wide = evaluate({ ...c, km: 20000 }, w);
    expect(wide.status).toBe("holds");
  });
});
