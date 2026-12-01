import { describe, expect, it } from "vitest";
import {
  type MoonBody,
  type PlanetBody,
  type SystemInputs,
  addMoon,
  addRing,
  automaticMassLunar,
  deriveMoon,
  deriveRing,
  deriveTides,
  distanceForPeriod,
  editSystem,
  generateMoonsInto,
  generateSystem,
  hostTideRangeM,
  moonLabel,
  patchMoon,
  removeMoon,
  systemSchema,
  systemStageRows,
  toggleStageLock,
  tidalHeatingWm2,
} from "./index.ts";
import { defaultInputs, parseInputs, serialiseInputs } from "../core/worldState.ts";

const earthBody = (over: Partial<PlanetBody> = {}): PlanetBody => ({
  id: "world",
  name: "Earth",
  type: "rocky",
  semiMajorAU: 1,
  eccentricity: 0,
  massEarth: 1,
  radiusEarth: null,
  axialTiltDeg: 23.4,
  dayHours: 24,
  spin: "prograde",
  lock: "auto",
  periapsisDeg: 0,
  phaseDeg: 0,
  color: null,
  ...over,
});
const theMoon = (over: Partial<MoonBody> = {}): MoonBody => ({
  id: "m1",
  hostId: "world",
  name: "",
  type: "rocky",
  radiusKm: 1737.4,
  massLunar: 1,
  semiMajorKm: 384400,
  eccentricity: 0.0549,
  inclinationDeg: 5.145,
  phaseDeg: 0,
  nodeDeg: 0,
  color: null,
  locked: false,
  ...over,
});
function sys(planets: PlanetBody[] = [earthBody()], moons: MoonBody[] = []): SystemInputs {
  return systemSchema.parse({ planets, hostId: planets[0]!.id, moons });
}

describe("a moon's orbit and the checks on it", () => {
  it("Kepler's third law: the Moon takes 27.3 days round the Earth", () => {
    const s = sys([earthBody()], [theMoon()]);
    expect(deriveMoon(s, s.moons[0]!)!.periodDays).toBeCloseTo(27.3, 1);
  });

  it("the period grows as a^1.5 and shrinks with a heavier planet", () => {
    const base = deriveMoon(sys([earthBody()], [theMoon()]), theMoon())!.periodDays;
    const far = theMoon({ semiMajorKm: 384400 * 4 });
    expect(deriveMoon(sys([earthBody()], [far]), far)!.periodDays / base).toBeCloseTo(8, 1);
    const heavy = earthBody({ massEarth: 4 });
    expect(deriveMoon(sys([heavy], [theMoon()]), theMoon())!.periodDays / base).toBeCloseTo(0.5, 1);
  });

  it("the distance for a period is the inverse", () => {
    const s = sys([earthBody()], [theMoon()]);
    expect(Math.abs(distanceForPeriod(s, s.moons[0]!, 27.3217)! - 384400)).toBeLessThan(1000);
  });

  it("our Moon raises no warning; a moon below the surface, inside the Roche limit, or past the Hill sphere does", () => {
    const codes = (m: MoonBody) =>
      deriveMoon(sys([earthBody()], [m]), m)!.warnings.map((w) => w.code);
    expect(codes(theMoon())).toEqual([]);
    expect(codes(theMoon({ semiMajorKm: 5000 }))).toContain("inside-planet");
    expect(codes(theMoon({ semiMajorKm: 9000, eccentricity: 0 }))).toContain("roche");
    expect(codes(theMoon({ semiMajorKm: 13000 }))).toContain("roche-loose");
    expect(codes(theMoon({ semiMajorKm: 2e6 }))).toContain("hill");
    // Half to one Hill sphere (1.5 million km for Earth): unstable, but not lost outright.
    expect(codes(theMoon({ semiMajorKm: 1.0e6, eccentricity: 0 }))).toContain("hill-edge");
    // Going backwards it lasts farther out.
    expect(
      codes(theMoon({ semiMajorKm: 1.0e6, eccentricity: 0, inclinationDeg: 170 })),
    ).not.toContain("hill-edge");
  });

  it("every warning says what is wrong in plain words", () => {
    const m = theMoon({ semiMajorKm: 9000, eccentricity: 0 });
    const w = deriveMoon(sys([earthBody()], [m]), m)!.warnings[0]!;
    expect(w.text).toMatch(/Roche limit/);
    expect(w.text).toMatch(/ring/);
  });

  it("the Roche limit of a rocky moon round Earth is about 9,500 km (rigid) and 18,000 km (loose)", () => {
    const f = deriveMoon(sys([earthBody()], [theMoon()]), theMoon())!;
    expect(f.rocheSolidKm).toBeGreaterThan(8000);
    expect(f.rocheSolidKm).toBeLessThan(11000);
    expect(f.rocheLooseKm).toBeGreaterThan(16000);
    expect(f.rocheLooseKm).toBeLessThan(21000);
  });

  it("tidal locking: our Moon is locked and its day is its month; a far small moon of a light planet is not", () => {
    const f = deriveMoon(sys([earthBody()], [theMoon()]), theMoon())!;
    expect(f.locked).toBe(true);
    expect(f.dayHours).toBeCloseTo(f.periodDays * 24, 6);
    const far = theMoon({ semiMajorKm: 1.2e6, radiusKm: 400, massLunar: null });
    const g = deriveMoon(sys([earthBody({ massEarth: 0.05 })], [far]), far)!;
    expect(g.locked).toBe(false);
    expect(g.dayHours).toBeNull();
  });

  it("tidal heating: Io's size, distance and eccentricity give a few W/m2; a round orbit gives none", () => {
    const jupiterMass = 317.8;
    const w = tidalHeatingWm2(421700, 0.0041, jupiterMass * 5.9722e24, 1821.6);
    expect(w).toBeGreaterThan(1);
    expect(w).toBeLessThan(5);
    expect(tidalHeatingWm2(421700, 0, jupiterMass * 5.9722e24, 1821.6)).toBe(0);
  });

  it("a volcanic moon with nothing to heat it gets a warning", () => {
    const m = theMoon({ type: "volcanic" });
    expect(deriveMoon(sys([earthBody()], [m]), m)!.warnings.map((w) => w.code)).toContain(
      "no-heat",
    );
  });

  it("mass follows the size and type unless set; the lunar mass of the Moon's own size is about one", () => {
    expect(automaticMassLunar({ radiusKm: 1737.4, type: "rocky" })).toBeGreaterThan(0.9);
    expect(automaticMassLunar({ radiusKm: 1737.4, type: "rocky" })).toBeLessThan(1.4);
    expect(automaticMassLunar({ radiusKm: 1737.4, type: "icy" })).toBeLessThan(
      automaticMassLunar({ radiusKm: 1737.4, type: "rocky" }),
    );
  });

  it("two moons packed together are flagged as crowded", () => {
    const a = theMoon({ id: "m1", semiMajorKm: 384400, massLunar: 20 });
    const b = theMoon({ id: "m2", semiMajorKm: 390000, massLunar: 20 });
    const s = sys([earthBody()], [a, b]);
    expect(deriveMoon(s, a)!.warnings.map((w) => w.code)).toContain("crowded");
  });
});

describe("tides", () => {
  it("Earth with its Moon: about 0.37 m from the Moon, 0.17 m from the Sun, 0.55 m at spring tide", () => {
    const s = sys([earthBody()], [theMoon()]);
    const t = deriveTides(s, "world")!;
    expect(t.moons[0]!.rangeM).toBeGreaterThan(0.3);
    expect(t.moons[0]!.rangeM).toBeLessThan(0.45);
    expect(t.starM).toBeGreaterThan(0.12);
    expect(t.starM).toBeLessThan(0.22);
    expect(t.springM).toBeGreaterThan(0.45);
    expect(t.springM).toBeLessThan(0.7);
    expect(t.neapM).toBeLessThan(t.springM);
    expect(t.stabilisesTilt).toBe(true);
    expect(t.words).toContain("moderate");
  });

  it("the tide goes as mass over distance cubed: twice as far gives an eighth", () => {
    const near = deriveTides(sys([earthBody()], [theMoon()]), "world")!.moons[0]!.rangeM;
    const far = theMoon({ semiMajorKm: 768800 });
    const f = deriveTides(sys([earthBody()], [far]), "world")!.moons[0]!.rangeM;
    expect(near / f).toBeCloseTo(8, 3);
  });

  it("no moons: only the star's tide, and the tilt is not held steady", () => {
    const t = deriveTides(sys(), "world")!;
    expect(t.moons).toEqual([]);
    expect(t.springM).toBeCloseTo(t.starM, 9);
    expect(t.stabilisesTilt).toBe(false);
  });

  it("is written to the surface only once the moons stage has said anything", () => {
    const s = sys();
    expect(hostTideRangeM(s)).toBeUndefined();
    s.edited.moons = true;
    expect(hostTideRangeM(s)).toBeGreaterThan(0);
  });
});

describe("rings", () => {
  it("a ring past the loose Roche limit, or with a moon inside it, is warned about", () => {
    const s = sys([earthBody({ type: "gas-giant", massEarth: 318, semiMajorAU: 5 })]);
    const id = addRing(s, "world")!;
    const r = s.rings.find((x) => x.id === id)!;
    expect(deriveRing(s, r)!.warnings).toEqual([]);
    r.outerRadii = 8;
    expect(deriveRing(s, r)!.warnings.join(" ")).toMatch(/Roche limit/);
    r.outerRadii = 2.2;
    s.moons.push(theMoon({ semiMajorKm: ((r.innerRadii + r.outerRadii) / 2) * 71000 }));
    expect(deriveRing(s, r)!.warnings.join(" ")).toMatch(/inside this ring/);
  });
});

describe("making moons from the seed", () => {
  const world = (seed: number) => {
    const w = defaultInputs(seed, "Aldmere");
    return generateSystem(seed, w.system!, false);
  };

  it("is repeatable: the same seed and system give the same moons, rings, belts and comets", () => {
    for (const seed of [1, 7, 48213]) {
      const a = world(seed);
      const b = world(seed);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    }
  });

  it("different seeds give different systems", () => {
    expect(JSON.stringify(world(1).moons)).not.toBe(JSON.stringify(world(2).moons));
  });

  it("gas giants get many moons, rocky planets few, and none of the made moons is unstable", () => {
    let giantMoons = 0;
    let giants = 0;
    let rockyMoons = 0;
    let rocky = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = world(seed);
      for (const p of s.planets) {
        const own = s.moons.filter((m) => m.hostId === p.id);
        if (p.type === "gas-giant") {
          giants++;
          giantMoons += own.length;
        } else if (p.type === "rocky") {
          rocky++;
          rockyMoons += own.length;
        }
      }
      for (const m of s.moons) {
        const bad = deriveMoon(s, m)!.warnings.filter((w) =>
          ["inside-planet", "roche", "hill", "hill-edge", "heavy"].includes(w.code),
        );
        expect(bad, `seed ${seed} ${m.id}`).toEqual([]);
      }
      for (const r of s.rings) expect(deriveRing(s, r)!.warnings, `seed ${seed}`).toEqual([]);
      expect(s.made.moons).toBe(true);
    }
    expect(giants).toBeGreaterThan(5);
    expect(giantMoons / giants).toBeGreaterThan(rockyMoons / Math.max(1, rocky) + 1);
  });

  it("a locked moon stays through Generate; a locked stage is left alone", () => {
    const s = world(5);
    const keep = s.moons[0]!;
    keep.locked = true;
    const before = JSON.stringify(keep);
    const next = structuredClone(s);
    generateMoonsInto(5, next);
    expect(JSON.stringify(next.moons.find((m) => m.id === keep.id))).toBe(before);
    const locked = structuredClone(s);
    toggleStageLock(locked, "moons");
    const again = generateSystem(5, locked, false);
    expect(JSON.stringify(again.moons)).toBe(JSON.stringify(locked.moons));
  });

  it("removing a planet takes its moons with it", () => {
    const w = defaultInputs(3, "A");
    w.system = world(3);
    const victim = w.system.planets.find(
      (p) => p.id !== w.system!.hostId && w.system!.moons.some((m) => m.hostId === p.id),
    );
    if (!victim) return;
    editSystem(w, (s) => {
      s.planets = s.planets.filter((p) => p.id !== victim.id);
    });
    expect(w.system.moons.some((m) => m.hostId === victim.id)).toBe(false);
  });
});

describe("editing", () => {
  it("add, change and remove a moon mark the stage edited; the status row says so", () => {
    const s = sys();
    expect(systemStageRows(s)[4]!.status).toBe("empty");
    const id = addMoon(s, 1, "world")!;
    expect(s.moons.length).toBe(1);
    expect(systemStageRows(s)[4]!.status).toBe("edited");
    patchMoon(s, id, { radiusKm: 500 });
    expect(s.moons[0]!.radiusKm).toBe(500);
    removeMoon(s, id);
    expect(s.moons.length).toBe(0);
    expect(moonLabel(sys([earthBody()], [theMoon()]), theMoon(), "Earth")).toBe("Earth I");
  });

  it("locking a single moon is not an edit of the stage", () => {
    const s = sys([earthBody()], [theMoon()]);
    patchMoon(s, "m1", { locked: true });
    expect(s.edited.moons).toBe(false);
  });
});

describe("saved worlds", () => {
  it("a world saved before moons existed loads without any and keeps its surface inputs", () => {
    const w = defaultInputs(48213, "Aldmere");
    // A record from before this step: no moons, rings, belts, comets, flags or tide.
    const old = JSON.parse(serialiseInputs(w));
    delete old.system.moons;
    delete old.system.rings;
    delete old.system.belts;
    delete old.system.comets;
    delete old.system.made;
    delete old.system.edited.moons;
    delete old.system.edited.small;
    delete old.system.locks.moons;
    delete old.system.locks.small;
    delete old.planet.tideRangeM;
    const back = parseInputs(old);
    expect(back.system!.moons).toEqual([]);
    expect(back.system!.belts).toEqual([]);
    expect(back.system!.made).toEqual({ moons: false, small: false });
    expect(back.planet.tideRangeM).toBeUndefined();
    expect(systemStageRows(back.system!).map((r) => r.status)).toContain("empty");
    // Even older: no system at all.
    const older = JSON.parse(serialiseInputs(w));
    delete older.system;
    const back2 = parseInputs(older);
    expect(back2.system!.moons).toEqual([]);
    expect(JSON.stringify(back2.planet)).toBe(JSON.stringify(back.planet));
  });

  it("moons survive a save and load, and a bad moon is dropped instead of failing the world", () => {
    const w = defaultInputs(9, "A");
    editSystem(w, (s) => void addMoon(s, 9, s.hostId));
    const raw = JSON.parse(serialiseInputs(w));
    raw.system.moons.push({ id: 5 }, "junk");
    const back = parseInputs(raw);
    expect(back.system!.moons.length).toBe(1);
    expect(back.planet.tideRangeM).toBeGreaterThan(0);
  });
});
