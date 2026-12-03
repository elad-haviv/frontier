import { describe, expect, it } from "vitest";
import { History } from "../core/edits.ts";
import {
  defaultInputs,
  parseInputs,
  serialiseInputs,
  updateInputs,
  type WorldInputs,
} from "../core/worldState.ts";
import {
  addPlanet,
  moveIntoHabitableZone,
  orbitRangeAU,
  patchPlanet,
  patchStar,
  removePlanet,
  toggleStageLock,
} from "../system/index.ts";
import type { SystemInputs } from "../system/schema.ts";
import {
  defineSystem,
  editSpace,
  editStarSystem,
  forgetSystem,
  isStale,
  makeContextOf,
  makeStage,
  neighbourhoodOf,
  patchNeighbour,
  spaceSchema,
  stampOf,
  upstreamOf,
  starOutsideMap,
  starStepLabel,
} from "./index.ts";

interface RawSpace {
  unified?: boolean;
  stars: { edits: Record<string, unknown>; added: { massSolar: number }[] };
  systems: Record<string, { planets: unknown }>;
}

/** A world with space made and a system defined for the fifth star. */
function worldWithSystem(): { w: WorldInputs; id: string } {
  const base = updateInputs(defaultInputs(48213, "Aldmere"), (d) =>
    editSpace(d, (sp) => makeStage(sp, "stars", makeContextOf(d))),
  );
  const star = neighbourhoodOf(base.space!, makeContextOf(base))[4]!;
  const w = updateInputs(base, (d) => editSpace(d, (sp) => defineSystem(sp, star, d.seed, false)));
  return { w, id: star.id };
}

describe("another star's system: one star, one source", () => {
  it("the map reads a defined star's mass and age from its system", () => {
    const { w, id } = worldWithSystem();
    const w2 = updateInputs(w, (d) => {
      const s = d.space!.systems[id]!;
      s.star.massSolar = 0.37;
      s.star.ageGyr = 6.5;
    });
    const star = neighbourhoodOf(w2.space!, makeContextOf(w2)).find((x) => x.id === id)!;
    expect(star.massSolar).toBeCloseTo(0.37, 6);
    expect(star.ageGyr).toBeCloseTo(6.5, 6);
  });

  it("changing the mass on the map changes the system's star, not a second copy", () => {
    const { w, id } = worldWithSystem();
    const w2 = updateInputs(w, (d) =>
      editSpace(d, (sp) => patchNeighbour(sp, id, { massSolar: 0.6, name: "Nadaae" })),
    );
    expect(w2.space!.systems[id]!.star.massSolar).toBe(0.6);
    expect(w2.space!.systems[id]!.edited.star).toBe(true);
    expect(w2.space!.stars.edits[id]).toEqual({ name: "Nadaae" });
    const star = neighbourhoodOf(w2.space!, makeContextOf(w2)).find((x) => x.id === id)!;
    expect(star.massSolar).toBe(0.6);
    expect(star.name).toBe("Nadaae");
  });

  it("a star without a system keeps its mass in its own record, as before", () => {
    const { w } = worldWithSystem();
    const other = neighbourhoodOf(w.space!, makeContextOf(w)).filter(
      (s) => !s.home && !s.defined,
    )[0]!;
    const w2 = updateInputs(w, (d) =>
      editSpace(d, (sp) => patchNeighbour(sp, other.id, { massSolar: 0.9 })),
    );
    expect(w2.space!.stars.edits[other.id]).toEqual({ massSolar: 0.9 });
  });

  it("forgetting a system keeps the star as it was on the map", () => {
    const { w, id } = worldWithSystem();
    const w2 = updateInputs(w, (d) =>
      editSpace(d, (sp) => {
        patchNeighbour(sp, id, { massSolar: 0.62 });
        forgetSystem(sp, id);
      }),
    );
    expect(w2.space!.systems[id]).toBeUndefined();
    const star = neighbourhoodOf(w2.space!, makeContextOf(w2)).find((x) => x.id === id)!;
    expect(star.massSolar).toBeCloseTo(0.62, 6);
    expect(star.defined).toBe(false);
  });

  it("a change to the system's star puts the sky and routes out of date, not nothing", () => {
    const { w, id } = worldWithSystem();
    const made = updateInputs(w, (d) =>
      editSpace(d, (sp) => makeStage(sp, "sky", makeContextOf(d))),
    );
    const ctx = makeContextOf(made);
    expect(isStale(made.space!, "sky", ctx)).toBe(false);
    const edited = updateInputs(made, (d) => {
      d.space!.systems[id]!.star.massSolar = 1.2;
    });
    expect(isStale(edited.space!, "sky", makeContextOf(edited))).toBe(true);
    // Changing a planet of that system does not touch the stage.
    const planet = updateInputs(made, (d) =>
      editStarSystem(d, id, (s) => patchPlanet(s, s.planets[0]!.id, { semiMajorAU: 2.2 })),
    );
    expect(stampOf(planet.space!, "sky", makeContextOf(planet))).toBe(
      stampOf(made.space!, "sky", ctx),
    );
  });
});

describe("migrating a record that kept the star's mass twice", () => {
  /** A record as the old version saved it: a system, and a changed mass and age on the map. */
  function oldRecord(): { raw: { space: RawSpace }; id: string } {
    const { w, id } = worldWithSystem();
    const raw = JSON.parse(serialiseInputs(w)) as { space: RawSpace };
    const space = raw.space;
    delete space.unified;
    space.stars.edits[id] = { massSolar: 0.45, ageGyr: 3, name: "Kept" };
    return { raw, id };
  }

  it("the map's value, the newer one, goes into the system once", () => {
    const { raw, id } = oldRecord();
    const w = parseInputs(raw);
    const sys = w.space!.systems[id]!;
    expect(sys.star.massSolar).toBe(0.45);
    expect(sys.star.ageGyr).toBe(3);
    expect(w.space!.stars.edits[id]).toEqual({ name: "Kept" });
    expect(w.space!.unified).toBe(true);
    const star = neighbourhoodOf(w.space!, makeContextOf(w)).find((x) => x.id === id)!;
    expect(star.massSolar).toBe(0.45);
  });

  it("an edit holding only a mass is dropped; the planets are not touched", () => {
    const { raw, id } = oldRecord();
    const space = raw.space;
    const before = JSON.stringify(space.systems[id]!.planets);
    space.stars.edits[id] = { massSolar: 0.45 };
    const w = parseInputs(raw);
    expect(w.space!.stars.edits[id]).toBeUndefined();
    expect(JSON.stringify(w.space!.systems[id]!.planets)).toBe(before);
  });

  it("a migrated value counts as changed by hand: forgetting the system keeps it on the map", () => {
    const { raw, id } = oldRecord();
    raw.space.stars.edits[id] = { massSolar: 0.33 };
    const w = parseInputs(raw);
    expect(w.space!.systems[id]!.edited.star).toBe(true);
    const forgotten = updateInputs(w, (d) => editSpace(d, (sp) => forgetSystem(sp, id)));
    const star = neighbourhoodOf(forgotten.space!, makeContextOf(forgotten)).find(
      (x) => x.id === id,
    )!;
    expect(star.massSolar).toBeCloseTo(0.33, 6);
  });

  it("an added star's copy moves in as well", () => {
    const base = updateInputs(defaultInputs(5, "Aldmere"), (d) =>
      editSpace(d, (sp) => {
        sp.stars.added.push({
          id: "n1",
          name: "Lantern",
          massSolar: 0.7,
          ageGyr: 4,
          x: 3,
          y: 2,
          z: 0,
          color: null,
          note: "",
        });
      }),
    );
    const star = neighbourhoodOf(base.space!, makeContextOf(base)).find((x) => x.id === "n1")!;
    const w = updateInputs(base, (d) =>
      editSpace(d, (sp) => defineSystem(sp, star, d.seed, false)),
    );
    const raw = JSON.parse(serialiseInputs(w)) as { space: RawSpace };
    delete raw.space.unified;
    raw.space.stars.added[0]!.massSolar = 0.8;
    const loaded = parseInputs(raw);
    expect(loaded.space!.systems["n1"]!.star.massSolar).toBe(0.8);
  });

  it("runs once: a later change to the system is not overwritten by a stale copy", () => {
    const { raw, id } = oldRecord();
    const w = parseInputs(raw);
    const changed = updateInputs(w, (d) => {
      d.space!.systems[id]!.star.massSolar = 0.9;
    });
    const again = parseInputs(JSON.parse(serialiseInputs(changed)));
    expect(again.space!.systems[id]!.star.massSolar).toBe(0.9);
  });

  it("a record with no systems, or no space at all, is read as before", () => {
    const plain = parseInputs(JSON.parse(serialiseInputs(defaultInputs(1, "A"))));
    expect(plain.space).toBeUndefined();
    const empty = spaceSchema.parse({});
    expect(empty.unified).toBe(true);
    expect(Object.keys(empty.systems)).toHaveLength(0);
  });
});

describe("forgetting a system keeps values the map can hold", () => {
  it("rounds an age and a mass the map cannot hold, and the card can say so first", () => {
    const { w, id } = worldWithSystem();
    expect(starOutsideMap(w.space!.systems[id]!)).toBe(false);
    const big = updateInputs(w, (d) => {
      const s = d.space!.systems[id]!;
      s.star.massSolar = 300;
      s.star.ageGyr = 5000;
      s.edited.star = true;
    });
    expect(starOutsideMap(big.space!.systems[id]!)).toBe(true);
    const forgotten = updateInputs(big, (d) => editSpace(d, (sp) => forgetSystem(sp, id)));
    expect(forgotten.space!.stars.edits[id]).toEqual({ massSolar: 150, ageGyr: 1000 });
    // It survives a save and a load: the age is not silently dropped.
    const again = parseInputs(JSON.parse(serialiseInputs(forgotten)));
    expect(again.space!.stars.edits[id]).toEqual({ massSolar: 150, ageGyr: 1000 });
  });
});

describe("the stage stamps of a world with no system for any star", () => {
  it("have no extra entry, so they are the stamps the stages were made with", () => {
    const { w } = worldWithSystem();
    const none = updateInputs(w, (d) => {
      d.space!.systems = {};
    });
    const key = (x: WorldInputs) =>
      (upstreamOf(x.space!, "sky", makeContextOf(x)) as unknown[][])[1]!.length;
    expect(key(none)).toBe(6);
    expect(key(w)).toBe(7);
  });
});

describe("editing another star's system leaves the home world alone", () => {
  const snapshot = (w: WorldInputs) =>
    JSON.stringify({
      planet: w.planet,
      system: w.system,
      name: w.name,
      seed: w.seed,
      mythMode: w.mythMode,
    });

  it("every change to a planet, the star, a new or a removed planet leaves the card and home system as they were", () => {
    const { w, id } = worldWithSystem();
    const before = snapshot(w);
    const first = w.space!.systems[id]!.planets[0]!.id;
    const steps: ((s: SystemInputs) => void)[] = [
      (s) => patchPlanet(s, first, { semiMajorAU: 0.31 }),
      (s) => patchPlanet(s, first, { dayHours: 7, axialTiltDeg: 80, spin: "retrograde" }),
      (s) => patchPlanet(s, first, { lock: "locked", massEarth: 3 }),
      (s) => patchStar(s, { massSolar: 0.2 }),
      (s) => void addPlanet(s, 1, { aAU: 4 }),
      (s) => void moveIntoHabitableZone(s, first, false),
      (s) => toggleStageLock(s, "planets"),
    ];
    let cur = w;
    for (const step of steps)
      cur = updateInputs(cur, (d) => void editStarSystem(d, id, (s) => step(s)));
    // The other system did change.
    expect(cur.space!.systems[id]!.star.massSolar).toBe(0.2);
    expect(cur.space!.systems[id]!.planets.find((p) => p.id === first)!.dayHours).toBe(7);
    // The home world did not: not the card, not the tides, not the day length, not the system.
    expect(snapshot(cur)).toBe(before);
    expect(cur.planet).toEqual(w.planet);
    expect(cur.planet.tideRangeM).toBe(w.planet.tideRangeM);
  });

  it("removing a planet there, even the one marked as its host, keeps the system whole", () => {
    const { w, id } = worldWithSystem();
    const sys = w.space!.systems[id]!;
    const before = snapshot(w);
    const hostId = sys.hostId;
    const next = updateInputs(
      w,
      (d) =>
        void editStarSystem(d, id, (s) => {
          expect(removePlanet(s, hostId, true)).toBe(true);
        }),
    );
    const after = next.space!.systems[id]!;
    expect(after.planets.some((p) => p.id === hostId)).toBe(false);
    expect(after.planets.some((p) => p.id === after.hostId)).toBe(true);
    expect(snapshot(next)).toBe(before);
    // The home world's own planet still cannot be removed that way.
    const home = updateInputs(w, (d) => void editStarSystem(d, id, () => undefined));
    expect(snapshot(home)).toBe(before);
  });

  it("moons of a removed planet go with it", () => {
    const { w, id } = worldWithSystem();
    const sys = w.space!.systems[id]!;
    const withMoon = updateInputs(w, (d) => {
      const s = d.space!.systems[id]!;
      const p = s.planets[1]!;
      s.moons.push({ ...s.moons[0]!, id: "mx", hostId: p.id } as never);
    });
    const hostOfMoon = withMoon.space!.systems[id]!.moons.find((m) => m.id === "mx")!.hostId;
    const next = updateInputs(
      withMoon,
      (d) => void editStarSystem(d, id, (s) => void removePlanet(s, hostOfMoon, true)),
    );
    expect(next.space!.systems[id]!.moons.some((m) => m.hostId === hostOfMoon)).toBe(false);
    expect(sys.planets.length).toBeGreaterThan(1);
  });

  it("a star with no system says so and changes nothing", () => {
    const { w } = worldWithSystem();
    let ran = false;
    const next = updateInputs(w, (d) => {
      ran = editStarSystem(d, "no-such-star", () => void 0);
    });
    expect(ran).toBe(false);
    expect(snapshot(next)).toBe(snapshot(w));
    expect(JSON.stringify(next.space)).toBe(JSON.stringify(w.space));
  });

  it("the surface range on a distance applies to home's planet only", () => {
    const { w, id } = worldWithSystem();
    const sys = w.space!.systems[id]!;
    const p = sys.planets[0]!;
    const [homeLo, homeHi] = orbitRangeAU(sys, { ...p, id: sys.hostId }, false, true);
    const [lo, hi] = orbitRangeAU(sys, { ...p, id: sys.hostId }, false, false);
    expect(lo).toBeLessThanOrEqual(homeLo);
    expect(hi).toBeGreaterThanOrEqual(homeHi);
    expect(hi).toBeGreaterThan(homeHi);
  });
});

describe("undo steps are named for the star and the planet", () => {
  it("one list: the home step and the other star's steps, each with its name", () => {
    const { w, id } = worldWithSystem();
    const h = new History(w);
    h.apply("Planet distance", (d) => editStarSystem(d, id, () => undefined));
    h.apply(starStepLabel("Nadaae", "Planet d distance"), (d) =>
      editStarSystem(d, id, (s) => patchPlanet(s, s.planets[0]!.id, { semiMajorAU: 0.9 })),
    );
    h.apply(starStepLabel("Nadaae", "Add a planet"), (d) =>
      editStarSystem(d, id, (s) => void addPlanet(s, 1)),
    );
    expect(h.undoLabels.slice(-2)).toEqual(["Nadaae: planet d distance", "Nadaae: add a planet"]);
    const back = h.undo()!;
    expect(back.space!.systems[id]!.planets.length).toBe(w.space!.systems[id]!.planets.length);
    expect(h.undo()!.space!.systems[id]!.planets[0]!.semiMajorAU).toBe(
      w.space!.systems[id]!.planets[0]!.semiMajorAU,
    );
  });
});
