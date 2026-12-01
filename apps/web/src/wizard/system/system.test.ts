import { describe, expect, it } from "vitest";
import {
  type PlanetBody,
  type SystemInputs,
  addCompanion,
  autoAgeGyr,
  habitableMiddleAU,
  kmWords,
  mainSequenceLuminosity,
  maxAgeGyr,
  moveIntoHabitableZone,
  addPlanet,
  deriveCard,
  derivePlanet,
  deriveSources,
  deriveStar,
  editSystem,
  generateSystem,
  habitableZone,
  hostOf,
  patchPlanet,
  patchStar,
  randomValue,
  readoutSentence,
  removePlanet,
  setHost,
  spacingWarnings,
  systemOf,
  systemSchema,
  systemStageRows,
  tidalLockTimeGyr,
  toggleStageLock,
} from "./index.ts";
import {
  type WorldInputs,
  defaultInputs,
  parseInputs,
  serialiseInputs,
  updateInputs,
} from "../core/worldState.ts";

function earth(over: Partial<PlanetBody> = {}): PlanetBody {
  return {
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
  };
}
function sys(over: Partial<SystemInputs> = {}, planet: Partial<PlanetBody> = {}): SystemInputs {
  return { ...systemSchema.parse({ planets: [earth(planet)], hostId: "world" }), ...over };
}

describe("stars from mass", () => {
  it("a Sun-mass star is the Sun", () => {
    const s = deriveStar({ massSolar: 1 });
    expect(s.luminositySolar).toBeCloseTo(1, 2);
    expect(s.radiusSolar).toBeCloseTo(1, 2);
    expect(s.temperatureK).toBeGreaterThan(5740);
    expect(s.temperatureK).toBeLessThan(5800);
    expect(s.spectralClass).toBe("G");
    expect(s.spectralType).toBe("G2");
    expect(s.ageGyr).toBeCloseTo(4.6, 1);
    expect(s.lifetimeGyr).toBeCloseTo(10, 1);
    expect(s.colour).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("goes from red dwarf to blue giant as the mass rises", () => {
    const classes = [0.2, 0.7, 1, 1.4, 2.2, 8, 40].map(
      (m) => deriveStar({ massSolar: m }).spectralClass,
    );
    expect(classes).toEqual(["M", "K", "G", "F", "A", "B", "O"]);
    const red = deriveStar({ massSolar: 0.2 });
    expect(red.luminositySolar).toBeLessThan(0.02);
    expect(red.lifetimeGyr).toBeGreaterThan(100);
    expect(red.activity).toBe("high");
    const blue = deriveStar({ massSolar: 40 });
    expect(blue.lifetimeGyr).toBeLessThan(0.05);
  });

  it("luminosity and temperature rise with mass, and a star brightens with age", () => {
    const l = [0.1, 0.3, 0.6, 1, 2, 5, 20].map((m) => deriveStar({ massSolar: m }).luminositySolar);
    for (let i = 1; i < l.length; i++) expect(l[i]!).toBeGreaterThan(l[i - 1]!);
    const young = deriveStar({ massSolar: 1, ageGyr: 0.5 });
    const old = deriveStar({ massSolar: 1, ageGyr: 9 });
    expect(old.luminositySolar).toBeGreaterThan(young.luminositySolar * 1.5);
    expect(young.lifeStage).toBe("young");
    expect(old.lifeStage).toBe("late");
  });

  it("a colour of the person's own replaces the one from the temperature", () => {
    expect(deriveStar({ massSolar: 1, color: "#ff00aa" }).colour).toBe("#ff00aa");
  });
});

describe("orbits and what a planet receives", () => {
  it("an Earth-like orbit gives flux 1, a 365 day year and about 255 K", () => {
    const s = sys();
    const f = derivePlanet(s, earth());
    expect(f.fluxMean).toBeCloseTo(1, 2);
    expect(f.fluxAtA).toBeCloseTo(1, 2);
    expect(f.periodDays).toBeCloseTo(365.25, 0);
    expect(f.eqTempK).toBeGreaterThan(253);
    expect(f.eqTempK).toBeLessThan(257);
    expect(f.zone).toBe("inside");
    expect(f.gravityG).toBeCloseTo(1, 1);
    expect(f.lock.tidallyLocked).toBe(false);
    expect(f.dayHours).toBe(24);
  });

  it("Kepler: a year grows as a^1.5 and shrinks with a heavier star", () => {
    const s = sys();
    expect(derivePlanet(s, earth({ semiMajorAU: 4 })).periodYears).toBeCloseTo(8, 3);
    const heavy = sys({ star: { ...s.star, massSolar: 4 } });
    expect(derivePlanet(heavy, earth()).periodYears).toBeCloseTo(0.5, 3);
  });

  it("habitable zone bounds scale with the square root of luminosity", () => {
    const a = habitableZone(1);
    const b = habitableZone(4);
    expect(b.inner / a.inner).toBeCloseTo(2, 6);
    expect(b.outer / a.outer).toBeCloseTo(2, 6);
    expect(a.inner).toBeGreaterThan(0.9);
    expect(a.inner).toBeLessThan(1);
    expect(a.outer).toBeGreaterThan(1.3);
    expect(a.outer).toBeLessThan(1.45);
    const src = deriveSources(sys());
    expect(src.frostLineAU).toBeCloseTo(2.7, 2);
  });

  it("an eccentric orbit swings the flux between perihelion and aphelion", () => {
    const s = sys();
    const f = derivePlanet(s, earth({ eccentricity: 0.5 }));
    expect(f.fluxPerihelion).toBeCloseTo(4, 3);
    expect(f.fluxAphelion).toBeCloseTo(1 / 2.25, 3);
    expect(f.fluxMean).toBeCloseTo(1 / Math.sqrt(0.75), 3);
    expect(f.eqTempPerihelionK).toBeGreaterThan(f.eqTempK);
    expect(f.eqTempAphelionK).toBeLessThan(f.eqTempK);
    expect(f.perihelionAU).toBeCloseTo(0.5, 6);
    expect(f.aphelionAU).toBeCloseTo(1.5, 6);
  });

  it("too hot, too cold and inside are told apart", () => {
    const s = sys();
    expect(derivePlanet(s, earth({ semiMajorAU: 0.6 })).zone).toBe("too-hot");
    expect(derivePlanet(s, earth({ semiMajorAU: 2 })).zone).toBe("too-cold");
    expect(derivePlanet(s, earth({ semiMajorAU: 1.2 })).zone).toBe("inside");
  });

  it("gravity comes from mass and radius, and the Hill sphere from mass and distance", () => {
    const s = sys();
    const big = derivePlanet(s, earth({ massEarth: 2, radiusEarth: 1.25 }));
    expect(big.gravityG).toBeCloseTo(2 / 1.5625, 4);
    const f = derivePlanet(s, earth());
    expect(f.hillAU).toBeGreaterThan(0.009);
    expect(f.hillAU).toBeLessThan(0.011);
  });

  it("warns about an orbit inside the star", () => {
    const f = derivePlanet(sys(), earth({ semiMajorAU: 0.005 }));
    expect(f.warnings.join(" ")).toMatch(/Too close to the star/);
  });

  it("warns about orbits too close together", () => {
    const s = sys();
    s.planets.push({ ...earth({ id: "p2", name: "Twin", semiMajorAU: 1.01, massEarth: 300 }) });
    expect(spacingWarnings(s).length).toBe(1);
    s.planets[1]!.semiMajorAU = 3;
    expect(spacingWarnings(s).length).toBe(0);
  });
});

describe("tidal locking", () => {
  it("a close-in planet of a red dwarf is locked and its day is its year", () => {
    const s = sys({ star: { ...sys().star, massSolar: 0.2 } });
    const hz = deriveSources(s).habitableZoneAU;
    const f = derivePlanet(s, earth({ semiMajorAU: (hz.inner + hz.outer) / 2 }));
    expect(f.zone).toBe("inside");
    expect(f.lock.state).toBe("locked");
    expect(f.lock.tidallyLocked).toBe(true);
    expect(f.dayHours).toBeCloseTo(f.periodYears * 365.25 * 24, 3);
    expect(f.lock.timeGyr).toBeLessThan(1);
  });

  it("Earth is not locked, giants are never locked, and the person can overrule", () => {
    expect(tidalLockTimeGyr(1, 1, 1, 1, "rocky")).toBeGreaterThan(50);
    expect(tidalLockTimeGyr(0.01, 1, 300, 11, "gas-giant")).toBe(Infinity);
    const s = sys();
    expect(derivePlanet(s, earth({ lock: "locked" })).lock.tidallyLocked).toBe(true);
    const red = sys({ star: { ...s.star, massSolar: 0.2 } });
    expect(derivePlanet(red, earth({ semiMajorAU: 0.08, lock: "free" })).lock.tidallyLocked).toBe(
      false,
    );
  });

  it("an eccentric close-in planet is caught in a 3:2 resonance, not locked", () => {
    const s = sys({ star: { ...sys().star, massSolar: 0.2 } });
    const f = derivePlanet(s, earth({ semiMajorAU: 0.08, eccentricity: 0.3 }));
    expect(f.lock.state).toBe("resonance");
    expect(f.lock.tidallyLocked).toBe(false);
    expect(f.dayHours).toBeCloseTo((f.periodYears * 365.25 * 24 * 2) / 3, 3);
  });
});

describe("two stars", () => {
  it("close together the planets circle both: luminosities and masses add", () => {
    const s = sys();
    addCompanion(s, { massSolar: 1, separationAU: 0.2 });
    const src = deriveSources(s);
    expect(src.mode).toBe("both");
    expect(src.luminosity).toBeCloseTo(2, 2);
    expect(src.centralMassSolar).toBeCloseTo(2, 5);
    expect(src.stableOutsideAU).toBeGreaterThan(0.3);
    expect(src.habitableZoneAU.inner).toBeCloseTo(habitableZone(2).inner, 6);
    const f = derivePlanet(s, earth({ semiMajorAU: 2 }));
    expect(f.fluxMean).toBeCloseTo(2 / 4, 3);
    expect(f.periodYears).toBeCloseTo(Math.sqrt(8 / 2), 3);
    expect(derivePlanet(s, earth({ semiMajorAU: 0.3 })).warnings.join(" ")).toMatch(/both stars/);
  });

  it("far apart the planets circle the main star and the companion adds a little light", () => {
    const s = sys();
    addCompanion(s, { massSolar: 0.5, separationAU: 50 });
    const src = deriveSources(s);
    expect(src.mode).toBe("primary");
    expect(src.luminosity).toBeCloseTo(1, 2);
    expect(src.companionFlux).toBeGreaterThan(0);
    expect(src.companionFlux).toBeLessThan(0.001);
    expect(src.stableInsideAU).toBeGreaterThan(5);
    expect(src.stableInsideAU).toBeLessThan(25);
    const f = derivePlanet(s, earth({ semiMajorAU: 30 }));
    expect(f.warnings.join(" ")).toMatch(/companion/);
  });

  it("the arrangement can be chosen by hand", () => {
    const s = sys();
    addCompanion(s, { massSolar: 1, separationAU: 0.2, planetsOrbit: "primary" });
    expect(deriveSources(s).mode).toBe("primary");
  });
});

describe("the system in a world's inputs", () => {
  it("a new world has a default system that gives back exactly its planet card", () => {
    const w = defaultInputs(5, "Aldmere");
    expect(w.system).not.toBeNull();
    const c = deriveCard(w.system!);
    expect(c.fluxEarth).toBeCloseTo(w.planet.fluxEarth, 9);
    expect(c.eccentricity).toBeCloseTo(w.planet.eccentricity, 9);
    expect(c.axialTiltDeg).toBe(w.planet.axialTiltDeg);
    expect(c.dayHours).toBe(w.planet.dayHours);
    expect(c.gravityG).toBeCloseTo(w.planet.gravityG, 9);
    expect(c.radiusEarth).toBe(w.planet.radiusEarth);
    expect(c.tidallyLocked).toBe(false);
    expect(c.yearDays).toBeCloseTo(365.25, 3);
    expect(w.system!.planets).toHaveLength(1);
  });

  it("an old world without a system opens with a default one and nothing changes", () => {
    const old = {
      v: 1,
      id: "w",
      name: "Old",
      seed: 9,
      planet: {
        radiusEarth: 1.3,
        gravityG: 1.2,
        axialTiltDeg: 31,
        dayHours: 30,
        spin: "retrograde",
        fluxEarth: 0.73,
        eccentricity: 0.12,
        greenhouseOffsetC: 8,
        seaLevelM: 150,
        biosphere: "microbial",
      },
    };
    const w = parseInputs(old);
    expect(w.system).not.toBeNull();
    expect(w.planet).toEqual({ ...old.planet });
    const c = deriveCard(w.system!);
    expect(c.fluxEarth).toBeCloseTo(0.73, 9);
    expect(c.eccentricity).toBeCloseTo(0.12, 9);
    expect(c.gravityG).toBeCloseTo(1.2, 9);
    expect(c.radiusEarth).toBeCloseTo(1.3, 9);
    expect(c.dayHours).toBe(30);
    expect(c.spin).toBe("retrograde");
    expect(c.tidallyLocked).toBe(false);
  });

  it("an old world whose day is 100000 hours opens as tidally locked", () => {
    const w = parseInputs({ seed: 1, planet: { dayHours: 100000 } });
    expect(deriveCard(w.system!).tidallyLocked).toBe(true);
    expect(hostOf(w.system!).lock).toBe("locked");
  });

  it("a world that was already near its star but not locked keeps saying so", () => {
    const w = parseInputs({ seed: 1, planet: { fluxEarth: 4, dayHours: 24 } });
    expect(deriveCard(w.system!).tidallyLocked).toBe(false);
    expect(deriveCard(w.system!).dayHours).toBe(24);
  });

  it("garbage in the system block falls back to a default one", () => {
    const w = parseInputs({ seed: 1, system: { planets: "no", star: 4 } });
    expect(w.system!.planets.length).toBe(1);
    const w2 = parseInputs({ seed: 1, system: "x" });
    expect(w2.system!.star.massSolar).toBe(1);
  });

  it("round-trips through serialise and parse", () => {
    let w = defaultInputs(3, "Round");
    w = updateInputs(w, (d) =>
      editSystem(d, (s) => {
        patchStar(s, { massSolar: 0.6, color: "#ffaa00" });
        addCompanion(s, { massSolar: 0.3, separationAU: 40 });
        addPlanet(s, d.seed, { aAU: 3.2 });
        patchPlanet(s, "world", { axialTiltDeg: 12 });
      }),
    );
    const back = parseInputs(serialiseInputs(w));
    expect(back.system).toEqual(w.system);
    expect(back.planet).toEqual(w.planet);
    expect(serialiseInputs(back)).toBe(serialiseInputs(w));
  });

  it("systemOf gives a default for inputs that have none", () => {
    const w = defaultInputs(3, "X");
    w.system = null;
    expect(systemOf(w).planets[0]!.id).toBe("world");
  });
});

describe("editing the system writes the planet card", () => {
  it("a lighter star lowers the flux on the card, and the card says tilt stays", () => {
    const w0 = defaultInputs(3, "W");
    const w1 = updateInputs(w0, (d) => editSystem(d, (s) => patchStar(s, { massSolar: 0.6 })));
    expect(w1.planet.fluxEarth).toBeLessThan(0.3);
    expect(w1.planet.axialTiltDeg).toBe(w0.planet.axialTiltDeg);
    expect(w1.planet.seaLevelM).toBe(w0.planet.seaLevelM);
    expect(w1.planet.greenhouseOffsetC).toBe(w0.planet.greenhouseOffsetC);
    expect(w1.planet.biosphere).toBe(w0.planet.biosphere);
    expect(w1.system!.edited.star).toBe(true);
    expect(w1.system!.edited.planets).toBe(false);
  });

  it("moving the planet changes flux and year; tilt and day go to the card stage", () => {
    const w1 = updateInputs(defaultInputs(3, "W"), (d) =>
      editSystem(d, (s) => {
        patchPlanet(s, "world", { semiMajorAU: 1.5 });
        patchPlanet(s, "world", { axialTiltDeg: 5, dayHours: 30 });
      }),
    );
    expect(w1.planet.fluxEarth).toBeCloseTo(1 / 2.25, 3);
    expect(w1.planet.yearDays).toBeCloseTo(365.25 * Math.pow(1.5, 1.5), 1);
    expect(w1.planet.axialTiltDeg).toBe(5);
    expect(w1.planet.dayHours).toBe(30);
    expect(w1.system!.edited.planets).toBe(true);
    expect(w1.system!.edited.card).toBe(true);
  });

  it("a very light star locks the world and writes the flag and the day", () => {
    const w1 = updateInputs(defaultInputs(3, "W"), (d) =>
      editSystem(d, (s) => {
        patchStar(s, { massSolar: 0.2 });
        patchPlanet(s, "world", { semiMajorAU: 0.08 });
      }),
    );
    expect(w1.planet.tidallyLocked).toBe(true);
    expect(w1.planet.dayHours).toBeCloseTo(w1.planet.yearDays! * 24, 3);
  });

  it("only rocky and ocean planets can be the world; the world cannot be removed", () => {
    const w1 = updateInputs(defaultInputs(3, "W"), (d) =>
      editSystem(d, (s) => {
        const g = addPlanet(s, d.seed, { aAU: 9 });
        patchPlanet(s, g, { type: "gas-giant" });
        expect(setHost(s, g)).toBe(false);
        expect(removePlanet(s, "world")).toBe(false);
        const r = addPlanet(s, d.seed, { aAU: 0.5 });
        patchPlanet(s, r, { type: "ocean" });
        expect(setHost(s, r)).toBe(true);
        expect(removePlanet(s, g)).toBe(true);
      }),
    );
    expect(w1.system!.hostId).not.toBe("world");
    expect(w1.system!.planets.length).toBe(2);
  });

  it("the status rows show generated, edited and locked", () => {
    const s = sys();
    expect(systemStageRows(s).map((r) => r.status)).toEqual([
      "generated",
      "empty",
      "generated",
      "generated",
      "empty",
      "empty",
      "generated",
    ]);
    patchStar(s, { massSolar: 0.8 });
    toggleStageLock(s, "planets");
    const rows = systemStageRows(s);
    expect(rows[0]!.status).toBe("edited");
    expect(rows[2]!.status).toBe("locked");
    // Only the formation disc is still to come (moons, small bodies and the clock are built).
    expect(rows.filter((r) => !r.built).length).toBe(1);
  });

  it("says in plain words what the surface gets", () => {
    expect(readoutSentence(sys(), earth())).toBe(
      "Gets as much light as Earth (1.00\u00d7). A year of 365 days. Not tidally locked. In the habitable zone.",
    );
    const far = readoutSentence(sys(), earth({ semiMajorAU: 2 }));
    expect(far).toContain("Too cold for the habitable zone.");
    expect(far).toContain("A year of 1,0");
  });

  it("formats moon distances in million km, or km with separators", () => {
    expect(kmWords(1471105)).toBe("1.47 million km");
    expect(kmWords(384400)).toBe("384,400 km");
  });

  it("moves a planet to the middle of the habitable zone as one change", () => {
    const w = updateInputs(defaultInputs(3, "W"), (d) =>
      editSystem(d, (s) => {
        patchStar(s, { massSolar: 0.25 });
      }),
    );
    expect(derivePlanet(w.system!, hostOf(w.system!)).zone).toBe("too-cold");
    const mid = habitableMiddleAU(w.system!);
    const w2 = updateInputs(w, (d) =>
      editSystem(d, (s) => void moveIntoHabitableZone(s, s.hostId, false)),
    );
    expect(hostOf(w2.system!).semiMajorAU).toBeCloseTo(mid, 2);
    expect(derivePlanet(w2.system!, hostOf(w2.system!)).zone).toBe("inside");
    expect(w2.planet.fluxEarth).toBeGreaterThan(0.5);
  });

  it("the automatic age is 46% of the lifetime, never more than 4.6 billion years", () => {
    expect(autoAgeGyr(10)).toBeCloseTo(4.6, 9);
    expect(autoAgeGyr(5)).toBeCloseTo(2.3, 9);
    expect(autoAgeGyr(264)).toBe(4.6);
    const red = deriveStar({ massSolar: 0.25 });
    expect(red.ageGyr).toBe(4.6);
    expect(red.lifeStage).toBe("young");
    expect(red.luminositySolar).toBeCloseTo(mainSequenceLuminosity(0.25), 6);
    const hot = deriveStar({ massSolar: 8 });
    expect(hot.ageGyr).toBeCloseTo(0.46 * hot.lifetimeGyr, 9);
    expect(maxAgeGyr(264, false)).toBe(13.5);
    expect(maxAgeGyr(264, true)).toBe(264);
    expect(maxAgeGyr(5, false)).toBeCloseTo(4.75, 9);
  });

  it("the life phase follows age over lifetime", () => {
    const life = deriveStar({ massSolar: 1 }).lifetimeGyr;
    expect(deriveStar({ massSolar: 1, ageGyr: 0.05 * life }).lifeStage).toBe("young");
    expect(deriveStar({ massSolar: 1, ageGyr: 0.5 * life }).lifeStage).toBe("prime");
    expect(deriveStar({ massSolar: 1, ageGyr: 0.9 * life }).lifeStage).toBe("late");
  });
});

describe("generating a system from the seed", () => {
  const base = (): WorldInputs => defaultInputs(77, "Gen");

  it("is deterministic and keeps the world's planet", () => {
    const w = base();
    const a = generateSystem(w.seed, w.system!, false);
    const b = generateSystem(w.seed, w.system!, false);
    expect(a).toEqual(b);
    const c = generateSystem(78, w.system!, false);
    expect(c).not.toEqual(a);
    expect(a.planets.length).toBeGreaterThanOrEqual(3);
    expect(a.hostId).toBe("world");
    const host = a.planets.find((p) => p.id === "world")!;
    expect(host.axialTiltDeg).toBe(w.planet.axialTiltDeg);
    // The star changed, but the world gets about the same light as before.
    expect(derivePlanet(a, host).fluxAtA).toBeCloseTo(w.planet.fluxEarth, 1);
    // Rocky inside the frost line, giants beyond.
    const frost = deriveSources(a).frostLineAU;
    for (const p of a.planets) {
      if (p.id === "world") continue;
      if (p.semiMajorAU < frost * 0.9) expect(["rocky", "ocean"]).toContain(p.type);
      else if (p.semiMajorAU < frost * 2.5) expect(["gas-giant", "ice-giant"]).toContain(p.type);
    }
    // Spacing grows with distance.
    const as = a.planets.map((p) => p.semiMajorAU);
    expect([...as].sort((x, y) => x - y)).toEqual(as);
    expect(a.seedOffset).toBe(1);
  });

  it("pressing it again gives another system, and it can be repeated from the same state", () => {
    const w = base();
    const first = generateSystem(w.seed, w.system!, false);
    const second = generateSystem(w.seed, first, false);
    expect(second.seedOffset).toBe(2);
    expect(second.planets.map((p) => p.semiMajorAU)).not.toEqual(
      first.planets.map((p) => p.semiMajorAU),
    );
  });

  it("leaves a locked stage alone", () => {
    const w = base();
    const locked = structuredClone(w.system!);
    toggleStageLock(locked, "star");
    patchStar(locked, { massSolar: 0.77 });
    locked.locks.star = true;
    const out = generateSystem(w.seed, locked, false);
    expect(out.star).toEqual(locked.star);
    const p2 = structuredClone(w.system!);
    p2.locks.planets = true;
    const out2 = generateSystem(w.seed, p2, false);
    expect(out2.planets).toEqual(p2.planets);
  });

  it("makes planets that fit a two-star system", () => {
    const w = base();
    const s = structuredClone(w.system!);
    addCompanion(s, { massSolar: 0.8, separationAU: 0.3 });
    const out = generateSystem(w.seed, s, false);
    const src = deriveSources(out);
    for (const p of out.planets) {
      if (p.id !== "world") expect(p.semiMajorAU).toBeGreaterThan(src.stableOutsideAU);
    }
  });

  it("Random for one parameter is repeatable and in a sensible range", () => {
    const w = base();
    const s = w.system!;
    const host = hostOf(s);
    expect(randomValue("starMass", 5, s, null)).toBe(randomValue("starMass", 5, s, null));
    const m = randomValue("starMass", 5, s, null);
    expect(m).toBeGreaterThanOrEqual(0.3);
    expect(m).toBeLessThanOrEqual(1.7);
    const d = randomValue("distance", 5, s, host);
    const hz = deriveSources(s).habitableZoneAU;
    expect(d).toBeGreaterThanOrEqual(hz.inner);
    expect(d).toBeLessThanOrEqual(hz.outer);
    expect(randomValue("tilt", 5, s, host)).toBeLessThan(45);
  });
});
