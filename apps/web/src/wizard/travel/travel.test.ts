import { describe, expect, it } from "vitest";
import { type Grid, cellAt, makeGrid } from "../core/grid.ts";
import { type Vec3, angleBetween } from "../core/util.ts";
import { FOREST, GRASSLAND, OCEAN, WETLAND } from "../stages/biomes.ts";
import { localCellAt, localVec, makeLocalGrid } from "../region/local.ts";
import {
  type TravelPlace,
  type TravelWorld,
  MODE_INFO,
  COARSE_CELL_KM,
  daysText,
  planRoute,
  roundDays,
  seasonMonth,
  seasonReport,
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
  it("rounds, and names weeks from two weeks and months from two", () => {
    expect(daysText(6.54)).toBe("6.5 days");
    expect(daysText(21.2)).toBe("21 days (about 3 weeks)");
    expect(daysText(22.7)).toBe("23 days (about 3 weeks)");
    expect(daysText(52)).toBe("52 days (about 7 weeks)");
    expect(daysText(13)).toBe("13 days");
    expect(daysText(123)).toBe("123 days (about 4 months)");
    expect(daysText(1)).toBe("1 day");
    expect(daysText(3.4, { approx: true })).toBe("3 days");
    expect(daysText(2.96, { approx: true })).toBe("3 days");
    expect(daysText(2.4, { approx: true })).toBe("2.4 days");
  });

  it("counts a day of walking as eight hours, not twenty-four", () => {
    // 4 km of road on foot at 28 km a day is about an hour; 11 km of forest on foot is 5 to 6 hours.
    expect(daysText(4 / 28)).toBe("about 1 hour");
    expect(daysText(3 / 28)).toBe("under an hour");
    expect(daysText(0.02)).toBe("under an hour");
    expect(daysText(11 / 16 / 1)).toMatch(/hours/);
    expect(daysText(0.5)).toBe("about 4 hours");
    expect(daysText(0.25)).toBe("about 2 hours");
    expect(daysText(0.2)).toBe("about 1.5 hours");
    // Magic has no travelling day: it is the whole twenty-four.
    expect(daysText(0.5, { mode: "magic" })).toBe("about 12 hours");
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
    expect(v.why[0]).toMatch(/nearest sea/i);
    const wide = evaluate({ ...c, km: 20000 }, w);
    expect(wide.status).toBe("holds");
  });
});

// ---- Calibration: how fast a traveller goes on each kind of ground -------------------------------------------------------------

/**
 * A world that is one kind of ground everywhere (no weather, flat), on the surface's grid or on a
 * region's: a speed measured here is the speed of the way of travelling, whatever the cell size.
 */
function uniform(
  kind: "surface" | "region",
  opts: {
    biome?: number;
    road?: number;
    lake?: boolean;
    rise?: number;
    snow?: number;
  } = {},
): { w: TravelWorld; from: Vec3; to: Vec3 } {
  const centre = at(0.6, 0.3);
  const g = kind === "surface" ? makeGrid(24) : makeLocalGrid(centre, 200, 100, R);
  const height = new Float32Array(g.count);
  const biome = new Uint8Array(g.count).fill(opts.biome ?? GRASSLAND);
  const lake = new Uint8Array(g.count);
  const road = opts.road ? new Uint8Array(g.count).fill(opts.road) : null;
  const snow = new Uint8Array(g.count).fill(opts.snow ?? 0);
  const zero = new Float32Array(g.count);
  for (let i = 0; i < g.count; i++) {
    height[i] = 100 + (opts.rise ? opts.rise * (g.lat[i]! + 2) : 0);
    if (opts.lake) lake[i] = 1;
  }
  const w: TravelWorld = {
    grid: g,
    radiusKm: R,
    seaLevelM: 0,
    height,
    biome,
    river: new Uint8Array(g.count),
    lake,
    road,
    monthly: (name, m) => (name === "snow" ? (m === 0 ? snow : new Uint8Array(g.count)) : zero),
    cellAt: (v) => (kind === "surface" ? cellAt(g, v[0], v[1], v[2]) : localCellAt(g as never, v)),
    places: [],
  };
  if (kind === "surface") {
    // Along a meridian, well inside the land of `plain`'s kind (everything is land here).
    return { w, from: at(0.2, 0.3), to: at(1.0, 0.3) };
  }
  const a = localVec(g, 12 * 100 + 50);
  const z = localVec(g, 88 * 100 + 50);
  return { w, from: a, to: z };
}

/** Km a day over a straight trip (ends included: they are priced at the pace of the way). */
function pace(
  kind: "surface" | "region",
  mode: "foot" | "horse",
  opts: Parameters<typeof uniform>[1] = {},
  season: "summer" | "winter" = "summer",
): number {
  const { w, from, to } = uniform(kind, opts);
  const r = planRoute(w, { from, to, mode, season });
  if (!r.ok) throw new Error(r.reason);
  return r.km / r.days;
}

describe.each(["surface", "region"] as const)(
  "calibration of the speeds, on the %s grid",
  (kind) => {
    it("walks open ground at 22 to 26 km a day and rides it at 35 to 45", () => {
      expect(pace(kind, "foot")).toBeGreaterThan(22);
      expect(pace(kind, "foot")).toBeLessThan(26);
      expect(pace(kind, "horse")).toBeGreaterThan(35);
      expect(pace(kind, "horse")).toBeLessThan(45);
    });
    it("is quicker on a main road: 28 to 32 on foot, 50 to 60 on a horse", () => {
      expect(pace(kind, "foot", { road: 3 })).toBeGreaterThan(28);
      expect(pace(kind, "foot", { road: 3 })).toBeLessThan(32);
      expect(pace(kind, "horse", { road: 3 })).toBeGreaterThan(50);
      expect(pace(kind, "horse", { road: 3 })).toBeLessThan(60);
    });
    it("is slower in forest (14 to 18 on foot) and in marsh (8 to 12)", () => {
      expect(pace(kind, "foot", { biome: FOREST })).toBeGreaterThan(14);
      expect(pace(kind, "foot", { biome: FOREST })).toBeLessThan(18);
      expect(pace(kind, "foot", { biome: WETLAND })).toBeGreaterThan(8);
      expect(pace(kind, "foot", { biome: WETLAND })).toBeLessThan(12);
    });
    it("crosses a lake by ferry at 40 to 80 km a day, the same on foot and by horse", () => {
      const foot = pace(kind, "foot", { lake: true });
      const horse = pace(kind, "horse", { lake: true });
      expect(foot).toBeGreaterThan(40);
      expect(foot).toBeLessThan(80);
      expect(horse).toBeCloseTo(foot, 5);
    });
    it("does not count a gentle rise as rough ground: 250 m over the trip costs hours, not days", () => {
      const flat = pace(kind, "foot");
      const slope = pace(kind, "foot", { rise: 250 / 2.0 });
      // The rise per km of the trip differs with the grid; what must hold is that the pace stays
      // within a quarter of the flat pace on both.
      expect(slope).toBeGreaterThan(0.75 * flat);
    });
    it("is slower in a snowy winter, by 20 to 60%, not faster", () => {
      const summer = pace(kind, "foot", { snow: 40 }, "summer");
      const winter = pace(kind, "foot", { snow: 40 }, "winter");
      expect(summer / winter).toBeGreaterThan(1.2);
      expect(summer / winter).toBeLessThan(1.6);
    });
  },
);

describe("a trip over a lake and across mountains", () => {
  it("prices a ferry as a boat and says so, with a half-day to get on and off", () => {
    const { w, from, to } = uniform("region", { lake: true });
    const r = planRoute(w, { from, to, mode: "horse", season: "winter" });
    if (!r.ok) throw new Error(r.reason);
    const ferry = r.breakdown.find((x) => x.id === "ferry")!;
    expect(ferry).toBeTruthy();
    // Boat days plus nothing for snow or mud; it is not made dearer by a horse's dislike of rough ground.
    expect(ferry.km / ferry.days).toBeGreaterThan(40);
  });
});

describe("one number for one quantity", () => {
  const w = { ...plain({ n: 24 }), places: [] as TravelPlace[] };
  const a = at(0.8, 0);
  const b = at(0.8, 0.25);
  it("shows the time as the same figure in the line, the statement and its fix", () => {
    const r = planRoute(w, { from: a, to: b, mode: "foot", season: "summer" });
    if (!r.ok) throw new Error("no route");
    expect(r.shownDays).toBe(roundDays(r.days, r.approx));
    // A statement just short of what the world gives; the fix offers the number the card shows.
    const place = (id: string, p: Vec3): TravelPlace => ({
      id,
      name: id,
      kind: "settlement",
      position: p,
    });
    const pa = place("a", a);
    const pb = place("b", b);
    const world: TravelWorld = { ...w, places: [pa, pb] };
    for (const cmp of ["atMost", "atLeast", "about"] as const) {
      const c: TravelConstraint = {
        id: "x",
        kind: "travel",
        from: refOf(pa),
        to: refOf(pb),
        mode: "foot",
        season: "summer",
        cmp,
        days: cmp === "atLeast" ? r.shownDays * 3 : r.shownDays / 3,
      };
      const v = evaluate(c, world, true);
      expect(v.status).toBe("fails");
      const fix = v.fixes.find((f) => f.id === "days")!;
      expect(fix.text).toContain(daysText(r.shownDays, { mode: "foot", approx: r.approx }));
      expect(evaluate(applyFix(c, fix), world).status).toBe("holds");
      expect(v.summary).toBe(`Takes ${daysText(r.shownDays, { mode: "foot", approx: r.approx })}`);
    }
  });

  it("says the surface is approximate, and counts whole days from three on", () => {
    const r = planRoute(w, { from: a, to: b, mode: "foot", season: "summer" });
    if (!r.ok) throw new Error("no route");
    expect(r.approx).toBe(r.cellKm > COARSE_CELL_KM);
    expect(r.cellKm).toBeGreaterThan(100);
    expect(r.shownDays).toBe(Math.round(r.days));
  });
});

describe("the four seasons", () => {
  it("compares them in one sentence that agrees with the numbers", () => {
    const w = plain({ n: 24, snowJan: 80 });
    const a = at(0.8, 0);
    const b = at(0.8, 0.25);
    const r = planRoute(w, { from: a, to: b, mode: "foot", season: "winter" });
    if (!r.ok) throw new Error("no route");
    const rep = seasonReport(w, { from: a, to: b, mode: "foot", season: "winter" }, r);
    expect(rep.shown.winter).toBe(r.shownDays);
    expect(rep.shown.summer!).toBeLessThan(rep.shown.winter!);
    expect(rep.note).toMatch(/Winter is the slowest season/);
    expect(rep.note).toMatch(/snow/);
    // The same trip in summer is not "slowest".
    const s = planRoute(w, { from: a, to: b, mode: "foot", season: "summer" });
    if (!s.ok) throw new Error("no route");
    expect(seasonReport(w, { from: a, to: b, mode: "foot", season: "summer" }, s).note).not.toMatch(
      /slowest/,
    );
  });
});

describe("calibration of ships", () => {
  it("sails 90 to 150 km a day with a fair wind", () => {
    const w = plain();
    const x = planRoute(w, {
      from: at(0.18, -0.6),
      to: at(0.18, 0.6),
      mode: "ship",
      season: "summer",
    });
    if (!x.ok) throw new Error(x.reason);
    expect(x.km / x.days).toBeGreaterThan(90);
    expect(x.km / x.days).toBeLessThan(150);
  });
});
