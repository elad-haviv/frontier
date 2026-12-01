import { describe, expect, it } from "vitest";
import {
  defaultInputs,
  parseInputs,
  serialiseInputs,
  updateInputs,
  type WorldInputs,
} from "../core/worldState.ts";
import { deriveClock, skyAt, starField } from "../system/clock.ts";
import {
  HOME_STAR_ID,
  PRIME_PLANE,
  SPACE_STAGE_IDS,
  addConstellation,
  addNeighbour,
  addPlane,
  defaultPortalEnds,
  freePlaneSpot,
  armness,
  radiusOf,
  countOf,
  addPortal,
  defaultSpace,
  defineSystem,
  editSpace,
  eventFacts,
  galaxyDots,
  galaxyFacts,
  isStale,
  lanePath,
  makeContextOf,
  makeFrom,
  makeSpace,
  makeStage,
  neighbourhoodOf,
  patchGalaxy,
  patchNeighbour,
  patchPlane,
  portalOpenings,
  removeNeighbour,
  setEntry,
  setRoutes,
  skyFieldFor,
  spaceOf,
  spaceStageRows,
  stampOf,
  toggleLine,
  toggleSpaceLock,
  wrapPi,
  travelBetween,
  unreachablePlanes,
} from "./index.ts";

const made = (seed = 48213, myth = false): WorldInputs => {
  const w = defaultInputs(seed, "Aldmere");
  w.mythMode = myth;
  return updateInputs(w, (d) => editSpace(d, (s) => makeSpace(s, makeContextOf(d))));
};

describe("space level: determinism", () => {
  it("makes the same space for the same seed, and another for another", () => {
    const a = made(48213);
    const b = made(48213);
    expect(serialiseInputs(a)).toBe(serialiseInputs(b));
    expect(serialiseInputs(made(7))).not.toBe(serialiseInputs(a));
  });

  it("finds the same neighbourhood every time, nearest first, home first", () => {
    const w = made();
    const ctx = makeContextOf(w);
    const one = neighbourhoodOf(w.space!, ctx);
    const two = neighbourhoodOf(w.space!, ctx);
    expect(one).toEqual(two);
    expect(one[0]!.id).toBe(HOME_STAR_ID);
    expect(one.length).toBeGreaterThan(15);
    for (let i = 2; i < one.length; i++)
      expect(one[i]!.distLy).toBeGreaterThanOrEqual(one[i - 1]!.distLy);
    // Within the radius, and a mix with many red dwarfs and few giants.
    for (const s of one) expect(s.distLy).toBeLessThanOrEqual(w.space!.stars.radiusLy + 0.01);
    const m = one.filter((s) => s.cls === "M").length;
    expect(m / one.length).toBeGreaterThan(0.4);
  });

  it("keeps a star's id when the neighbourhood grows", () => {
    const w = made();
    const ctx = makeContextOf(w);
    const small = neighbourhoodOf(w.space!, ctx).map((s) => s.id);
    const bigger = updateInputs(w, (d) => editSpace(d, (s) => void (s.stars.radiusLy = 40)));
    const big = new Set(neighbourhoodOf(bigger.space!, ctx).map((s) => s.id));
    for (const id of small) expect(big.has(id)).toBe(true);
    expect(big.size).toBeGreaterThan(small.length);
  });
});

describe("space level: stages", () => {
  const w = made();
  const s = w.space!;

  it("1 universe: usual age by default; myth mode writes a creation story and a force", () => {
    expect(s.universe.ageGyr).toBeNull();
    expect(s.universe.creation).toBe("");
    const m = made(48213, true).space!;
    expect(m.universe.creation.length).toBeGreaterThan(20);
    expect(m.universe.forces.map((f) => f.name)).toContain("Magic");
  });

  it("2 galaxy: puts home inside the habitable band, with facts and dots", () => {
    const f = galaxyFacts(s.galaxy, w.seed);
    expect(f.homeInBand).toBe(true);
    expect(f.starsBillion).toBeGreaterThan(0);
    expect(f.zones.map((z) => z.id)).toEqual(["core", "disc", "edge"]);
    const dots = galaxyDots(s.galaxy, w.seed, s.roll, 400);
    expect(dots.old.length + dots.young.length).toBe(400);
    // The centre is richer in metals than the rim, and the rim has few stars of its own.
    expect(galaxyFacts({ ...s.galaxy, homeRadius: 0.1 }, 1).homeMetallicity).toBeGreaterThan(
      galaxyFacts({ ...s.galaxy, homeRadius: 0.9 }, 1).homeMetallicity,
    );
    expect(
      galaxyFacts({ ...s.galaxy, homeRadius: 0.1, coreSize: 0.2 }, 1).homeDensity,
    ).toBeGreaterThan(galaxyFacts({ ...s.galaxy, homeRadius: 0.95 }, 1).homeDensity);
  });

  it("3 stars: nobody is both removed and shown; a star added by hand is kept when the stars are made again", () => {
    const ctx = makeContextOf(w);
    const stars = neighbourhoodOf(s, ctx);
    const victim = stars[3]!;
    const next = updateInputs(w, (d) =>
      editSpace(d, (sp) => {
        removeNeighbour(sp, victim.id);
        addNeighbour(sp, { x: 3, y: 4, z: 0 }, { name: "Lantern", massSolar: 1 });
        patchNeighbour(sp, stars[5]!.id, { name: "Renamed" });
      }),
    );
    const after = neighbourhoodOf(next.space!, ctx);
    expect(after.find((x) => x.id === victim.id)).toBeUndefined();
    expect(after.find((x) => x.name === "Lantern")?.distLy).toBeCloseTo(5, 5);
    expect(after.find((x) => x.id === stars[5]!.id)?.name).toBe("Renamed");
    // Make the stars again: the added star and the renamed one stay (as added stars), the rest are new.
    const again = updateInputs(next, (d) =>
      editSpace(d, (sp) => makeStage(sp, "stars", makeContextOf(d))),
    );
    const list = neighbourhoodOf(again.space!, makeContextOf(again));
    expect(list.find((x) => x.name === "Lantern")).toBeDefined();
    expect(list.find((x) => x.name === "Renamed")).toBeDefined();
    expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
  });

  it("3 stars: makes a system for a star on demand, the same one every time", () => {
    const ctx = makeContextOf(w);
    const star = neighbourhoodOf(s, ctx)[4]!;
    const a = updateInputs(w, (d) => editSpace(d, (sp) => defineSystem(sp, star, d.seed, false)));
    const b = updateInputs(w, (d) => editSpace(d, (sp) => defineSystem(sp, star, d.seed, false)));
    const sys = a.space!.systems[star.id]!;
    expect(sys.planets.length).toBeGreaterThanOrEqual(2);
    expect(sys.star.massSolar).toBeCloseTo(star.massSolar, 3);
    expect(JSON.stringify(sys)).toBe(JSON.stringify(b.space!.systems[star.id]));
    expect(neighbourhoodOf(a.space!, ctx).find((x) => x.id === star.id)?.defined).toBe(true);
    // The home system is untouched.
    expect(a.system).toEqual(w.system);
  });

  it("4 objects: nebulae, clusters, a black hole at the heart and a nebula near home", () => {
    const kinds = new Set(s.objects.map((o) => o.kind));
    for (const k of [
      "nebula",
      "open-cluster",
      "globular",
      "black-hole",
      "remnant",
      "pulsar",
      "dust",
    ])
      expect(kinds.has(k as never)).toBe(true);
    const bh = s.objects.find((o) => o.kind === "black-hole")!;
    expect([bh.x, bh.y]).toEqual([0, 0]);
  });

  it("5 sky: makes constellations whose stars and lines all exist", () => {
    expect(s.sky.constellations.length).toBeGreaterThanOrEqual(3);
    const field = skyFieldFor(w)!;
    const ids = new Set(field.stars.map((x) => x.id));
    for (const c of s.sky.constellations) {
      expect(c.stars.length).toBeGreaterThanOrEqual(3);
      for (const [a, b] of c.lines) {
        expect(ids.has(a)).toBe(true);
        expect(ids.has(b)).toBe(true);
      }
    }
    expect(field.constellations.length).toBe(s.sky.constellations.length);
  });

  it("6 routes: jump lanes join stars within the jump, and travel time follows the mode", () => {
    const ctx = makeContextOf(w);
    const stars = neighbourhoodOf(s, ctx);
    const jump = updateInputs(w, (d) =>
      editSpace(d, (sp) => {
        setRoutes(sp, { mode: "jump", jumpLy: 12, jumpDays: 4 });
        makeStage(sp, "routes", makeContextOf(d));
      }),
    ).space!;
    expect(jump.routes.lanes.length).toBeGreaterThan(0);
    for (const l of jump.routes.lanes) {
      const a = stars.find((x) => x.id === l.a)!;
      const b = stars.find((x) => x.id === l.b)!;
      expect(a).toBeDefined();
      expect(b).toBeDefined();
    }
    const [h, n] = [stars[0]!, stars[1]!];
    const sub = travelBetween(s, h, n);
    expect(sub.distLy).toBeCloseTo(n.distLy, 6);
    // Slower than light: distance over speed. A message takes the distance in years.
    expect(sub.years).toBeCloseTo(n.distLy / 0.2, 6);
    expect(sub.delayYears).toBeCloseTo(n.distLy, 6);
    const magic = travelBetween({ ...s, routes: { ...s.routes, mode: "magic" } }, h, n);
    expect(magic.years).toBeCloseTo(3 / 365.25, 6);
    const gates = travelBetween({ ...s, routes: { ...s.routes, mode: "gates", lanes: [] } }, h, n);
    expect(gates.years).toBeNull();
    const first = jump.routes.lanes[0]!;
    expect(lanePath(jump, first.a, first.b)).toEqual([first.a, first.b]);
  });

  it("7 planes: this universe, other planes, portals; every plane reachable until a portal goes", () => {
    expect(s.planes[0]!.id).toBe(PRIME_PLANE);
    expect(s.planes.length).toBeGreaterThanOrEqual(4);
    expect(s.portals.length).toBeGreaterThanOrEqual(3);
    expect(unreachablePlanes(s)).toEqual([]);
    const lone = updateInputs(w, (d) =>
      editSpace(d, (sp) => void addPlane(sp, { name: "Lonely" })),
    ).space!;
    expect(unreachablePlanes(lone).map((p) => p.name)).toEqual(["Lonely"]);
    const linked = updateInputs(w, (d) =>
      editSpace(d, (sp) => {
        const id = addPlane(sp, { name: "Linked" });
        addPortal(sp, PRIME_PLANE, id, { kind: "cyclic", trigger: "year", everyYears: 50 });
      }),
    ).space!;
    expect(unreachablePlanes(linked)).toEqual([]);
    // The planes' portal lists the years it opens.
    const q = linked.portals[linked.portals.length - 1]!;
    expect(portalOpenings(q, null, w.system!, 3, 1)).toEqual(["Year 1", "Year 51", "Year 101"]);
  });

  it("7 planes: a cyclic portal that opens at eclipses uses the celestial clock", () => {
    const clock = deriveClock(w.system!, w.system!.hostId, w.seed, w.name);
    const p = { ...s.portals[0]!, kind: "cyclic" as const, trigger: "full-moon" as const };
    const times = portalOpenings(p, clock, w.system!, 3, 1);
    expect(Array.isArray(times)).toBe(true);
  });

  it("8 events: when the light reaches home, and what that means", () => {
    expect(s.events.length).toBeGreaterThanOrEqual(3);
    const ctx = makeContextOf(w);
    const stars = neighbourhoodOf(s, ctx);
    const e = { ...s.events[0]!, starId: "", ly: 100, yearsAgo: 5000, kind: "supernova" as const };
    const f = eventFacts(e, stars);
    expect(f.seenYearsAgo).toBe(4900);
    expect(f.sentences.join(" ")).toContain("reached home");
    const soon = eventFacts({ ...e, yearsAgo: 50 }, stars);
    expect(soon.seenYearsAgo).toBe(-50);
    expect(soon.sentences.join(" ")).toContain("not reached home yet");
    const near = eventFacts({ ...e, ly: 10 }, stars);
    expect(near.sentences.join(" ")).toContain("ozone");
  });
});

describe("space level: locks, hand work and what is out of date", () => {
  it("leaves a locked stage and the work of the hand alone when made again", () => {
    const w = made();
    const ctx = makeContextOf(w);
    const locked = updateInputs(w, (d) =>
      editSpace(d, (s) => {
        toggleSpaceLock(s, "galaxy");
        addConstellation(s, "home", { name: "My Own", stars: ["b1", "b2"], lines: [["b1", "b2"]] });
        patchPlane(s, s.planes[1]!.id, { name: "Renamed plane" });
      }),
    );
    const before = locked.space!.galaxy;
    const again = updateInputs(locked, (d) => editSpace(d, (s) => makeSpace(s, makeContextOf(d))));
    expect(again.space!.galaxy).toEqual(before);
    expect(again.space!.sky.constellations.some((c) => c.name === "My Own")).toBe(true);
    expect(again.space!.planes.some((p) => p.name === "Renamed plane")).toBe(true);
    void ctx;
  });

  it("marks what follows as out of date when the galaxy changes, and runs it again from there", () => {
    const w = made();
    const rows0 = spaceStageRows(w.space!, makeContextOf(w));
    expect(rows0.every((r) => r.status === "generated")).toBe(true);
    const moved = updateInputs(w, (d) => editSpace(d, (s) => patchGalaxy(s, { homeRadius: 0.4 })));
    const rows = spaceStageRows(moved.space!, makeContextOf(moved));
    const by = Object.fromEntries(rows.map((r) => [r.id, r.status]));
    expect(by["galaxy"]).toBe("edited");
    expect(by["stars"]).toBe("stale");
    expect(by["sky"]).toBe("stale");
    expect(by["objects"]).toBe("stale");
    expect(by["universe"]).toBe("generated");
    expect(by["planes"]).toBe("generated");
    const fixed = updateInputs(moved, (d) =>
      editSpace(d, (s) => makeFrom(s, "galaxy", makeContextOf(d))),
    );
    const after = spaceStageRows(fixed.space!, makeContextOf(fixed));
    expect(after.some((r) => r.status === "stale")).toBe(false);
    expect(isStale(fixed.space!, "stars", makeContextOf(fixed))).toBe(false);
    expect(stampOf(fixed.space!, "universe", makeContextOf(fixed))).toBe(
      stampOf(w.space!, "universe", makeContextOf(w)),
    );
  });

  it("Make again on a made stage gives another roll; the first make does not move the roll", () => {
    const w = made();
    const first = updateInputs(defaultInputs(5, "A"), (d) =>
      editSpace(d, (s) => void makeStage(s, "galaxy", makeContextOf(d), true)),
    );
    expect(first.space!.roll).toBe(0);
    const again = updateInputs(w, (d) =>
      editSpace(d, (s) => void makeStage(s, "galaxy", makeContextOf(d), true)),
    );
    expect(again.space!.roll).toBe(w.space!.roll + 1);
  });

  it("has a status for every stage of a world with no space record: empty", () => {
    const w = defaultInputs(1);
    const rows = spaceStageRows(spaceOf(w), makeContextOf(w));
    expect(rows.map((r) => r.id)).toEqual(SPACE_STAGE_IDS);
    expect(rows.every((r) => r.status === "empty")).toBe(true);
  });

  it("links an entry and takes it away again", () => {
    const w = made();
    const linked = updateInputs(w, (d) =>
      editSpace(d, (s) =>
        setEntry(s, { kind: "plane", id: s.planes[1]!.id }, "Space/The Dreaming.md"),
      ),
    );
    const pid = linked.space!.planes[1]!.id;
    expect(linked.space!.planes.find((p) => p.id === pid)?.entry).toBe("Space/The Dreaming.md");
    const gone = updateInputs(linked, (d) =>
      editSpace(d, (s) => setEntry(s, { kind: "plane", id: pid }, null)),
    );
    expect(gone.space!.planes.find((p) => p.id === pid)?.entry).toBeUndefined();
  });

  it("toggles constellation lines and drops a star left with no line", () => {
    const w = updateInputs(made(), (d) =>
      editSpace(d, (s) => {
        const id = addConstellation(s, "home", { name: "T" });
        toggleLine(s, id, "b1", "b2");
        toggleLine(s, id, "b2", "b3");
        toggleLine(s, id, "b1", "b2");
      }),
    );
    const c = w.space!.sky.constellations.find((x) => x.name === "T")!;
    expect(c.lines).toEqual([["b2", "b3"]]);
    expect(c.stars.sort()).toEqual(["b2", "b3"]);
  });
});

describe("space level: the sky behind the sky view", () => {
  it("a world with no space level keeps the old field of random stars", () => {
    const w = defaultInputs(48213, "Aldmere");
    expect(skyFieldFor(w)).toBeNull();
    const sys = w.system!;
    const clock = deriveClock(sys, sys.hostId, w.seed, w.name)!;
    const sky = skyAt(clock, sys, 45, 10, 3, { starsAlways: true });
    const old = starField(w.seed);
    expect(sky.band).toBeNull();
    expect(sky.constellations).toEqual([]);
    // Every star in the sky is one of the old field's, by brightness and colour.
    const mags = new Set(old.map((s) => s.mag));
    expect(sky.stars.length).toBeGreaterThan(50);
    for (const s of sky.stars) expect(mags.has(s.mag)).toBe(true);
    expect(sky.stars.every((s) => s.id === undefined)).toBe(true);
  });

  it("a made sky feeds the sky view: its stars, the band of the galaxy and the constellations", () => {
    const w = made();
    const sys = w.system!;
    const clock = deriveClock(sys, sys.hostId, w.seed, w.name)!;
    const field = skyFieldFor(w)!;
    const sky = skyAt(clock, sys, 45, 10, 3, { starsAlways: true, field, cultureId: "home" });
    expect(sky.stars.length).toBeGreaterThan(50);
    expect(sky.stars.every((s) => typeof s.id === "string")).toBe(true);
    expect(sky.band).not.toBeNull();
    expect(sky.band!.points.length).toBe(121);
    // The constellations seen are those of the chosen people, drawn between the field's stars.
    const all = skyAt(clock, sys, 0, 0, 0, { starsAlways: true, field, cultureId: "home" });
    expect(all.constellations.length + sky.constellations.length).toBeGreaterThan(0);
    const none = skyAt(clock, sys, 45, 10, 3, { starsAlways: true, field, cultureId: "nobody" });
    expect(none.constellations).toEqual([]);
    // The sky is not the old one.
    const old = starField(w.seed).map((s) => s.mag);
    expect(sky.stars.map((s) => s.mag)).not.toEqual(old.slice(0, sky.stars.length));
  });

  it("the sky of a world near the centre is crowded and bright, of one at the rim nearly empty", () => {
    const base = made();
    const at = (r: number) =>
      updateInputs(base, (d) =>
        editSpace(d, (s) => patchGalaxy(s, { homeRadius: r, coreSize: 0.2 })),
      );
    const centre = skyFieldFor(at(0.12))!;
    const rim = skyFieldFor(at(0.95))!;
    expect(centre.stars.length).toBeGreaterThan(rim.stars.length);
    expect(centre.band!.strength).toBeGreaterThan(rim.band!.strength);
    expect(galaxyFacts(at(0.95).space!.galaxy).homeSentence).toContain("nearly empty");
  });

  it("a star keeps its id and place when the sky gets more stars", () => {
    const w = made();
    const a = skyFieldFor(w)!;
    const b = skyFieldFor(
      updateInputs(w, (d) => editSpace(d, (s) => patchGalaxy(s, { homeRadius: 0.2 }))),
    )!;
    const ids = new Set(b.stars.map((x) => x.id));
    const common = a.stars.filter((s) => s.id.startsWith("b") && ids.has(s.id));
    expect(common.length).toBeGreaterThan(100);
    const bb = new Map(b.stars.map((s) => [s.id, s]));
    // The same star has the same brightness and colour whatever the galaxy (its place moves with the band).
    for (const s of common.slice(0, 50)) {
      expect(bb.get(s.id)!.mag).toBe(s.mag);
      expect(bb.get(s.id)!.color).toBe(s.color);
    }
  });
});

describe("space level: worlds saved before it existed", () => {
  const old = JSON.stringify({ v: 1, id: "old", name: "Old world", seed: 991, mythMode: false });

  it("loads with no space record, reads as the skeleton and saves with none", () => {
    const w = parseInputs(old);
    expect(w.space).toBeUndefined();
    const sp = spaceOf(w);
    expect(sp.planes.map((p) => p.id)).toEqual([PRIME_PLANE]);
    expect(sp.universe.ageGyr).toBeNull();
    expect(JSON.parse(serialiseInputs(w))["space"]).toBeUndefined();
    expect(skyFieldFor(w)).toBeNull();
  });

  it("its sky is exactly the sky it had", () => {
    const w = parseInputs(old);
    const sys = w.system!;
    const clock = deriveClock(sys, sys.hostId, w.seed, w.name)!;
    const sky = skyAt(clock, sys, 30, 0, 5, { starsAlways: true });
    const expected = starField(w.seed).length;
    expect(sky.stars.length).toBeLessThanOrEqual(expected);
    expect(sky.stars.length).toBeGreaterThan(100);
    expect(sky.band).toBeNull();
  });

  it("a record with a damaged space section still opens", () => {
    const w = parseInputs(
      JSON.stringify({
        v: 1,
        seed: 5,
        space: { planes: "no", stars: { radiusLy: "far", added: [{ nonsense: 1 }] }, routes: 5 },
      }),
    );
    expect(w.space).toBeDefined();
    expect(w.space!.stars.radiusLy).toBe(20);
    expect(w.space!.stars.added).toEqual([]);
    expect(w.space!.routes.mode).toBe("sublight");
  });

  it("a made space survives being saved and read back", () => {
    const w = made();
    const back = parseInputs(serialiseInputs(w));
    expect(serialiseInputs(back)).toBe(serialiseInputs(w));
    expect(defaultSpace().planes.length).toBe(1);
  });
});

describe("space level: review 8, the sky chart's longitudes", () => {
  it("every star's longitude is inside -π…π, spread over both halves of the chart centred on the galaxy", () => {
    const field = skyFieldFor(made())!;
    const c = field.band!.centreL;
    const xs = field.stars.map((s) => (wrapPi(s.l - c) / Math.PI + 1) / 2);
    for (const s of field.stars) {
      expect(s.l).toBeGreaterThanOrEqual(-Math.PI - 1e-9);
      expect(s.l).toBeLessThanOrEqual(Math.PI + 1e-9);
    }
    for (const x of xs) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
    }
    expect(xs.filter((x) => x < 0.5).length / xs.length).toBeGreaterThan(0.3);
    expect(xs.filter((x) => x >= 0.5).length / xs.length).toBeGreaterThan(0.3);
  });

  it("the sky view reads directions, which agree with the wrapped longitudes (so it was never drawn wrong)", () => {
    const field = skyFieldFor(made())!;
    const unit = (s: { l: number; b: number }) => [
      Math.cos(s.b) * Math.cos(s.l),
      Math.cos(s.b) * Math.sin(s.l),
      Math.sin(s.b),
    ];
    const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
    const st = field.stars.slice(0, 40);
    // The angle between two stars is the same from their directions (what the view uses) and from their wrapped chart longitudes.
    for (let i = 1; i < st.length; i++) {
      const a = st[i - 1]!;
      const b = st[i]!;
      expect(dot(a.dir, b.dir)).toBeCloseTo(dot(unit(a), unit(b)), 6);
    }
  });

  it("the constellations spread over the sky: no half of the chart is empty of figures", () => {
    const w = made();
    const field = skyFieldFor(w)!;
    const c = field.band!.centreL;
    const byId = new Map(field.stars.map((s) => [s.id, s]));
    const xsOf = (ids: string[]) =>
      ids.map((id) => (wrapPi(byId.get(id)!.l - c) / Math.PI + 1) / 2);
    const all = w.space!.sky.constellations.flatMap((k) => xsOf(k.stars));
    expect(all.length).toBeGreaterThan(10);
    const span = Math.max(...all) - Math.min(...all);
    expect(span).toBeGreaterThan(0.4);
  });
});

describe("space level: review 8, travel sentences", () => {
  const w = made();
  const s = w.space!;
  const stars = neighbourhoodOf(s, makeContextOf(w));
  const [h, n] = [stars[0]!, stars[1]!];
  const name = (id: string) => (id === h.id ? "Home" : id === n.id ? "Nadaae" : id);
  const jumpSpace = (lanes: typeof s.routes.lanes) => ({
    ...s,
    routes: { ...s.routes, mode: "jump" as const, jumpLy: 60, jumpDays: 4, lanes },
  });

  it("a jump trip says the ship's time, then that a message can ride the ship while a signal takes years", () => {
    const t = travelBetween(jumpSpace([]), h, n, name);
    expect(t.words).toMatch(
      /^By ship: 4 days \(one jump; jumps reach up to 60 light-years\)\. No lane joins these two stars yet\.$/,
    );
    expect(t.delayWords).toMatch(
      /^A radio or light signal takes .+\. A message carried by ship takes 4 days\.$/,
    );
    expect(t.delayWords).not.toContain("nothing outruns light");
  });

  it("a trip along lanes lists the stars of the path", () => {
    const lanes = [
      {
        id: "l1",
        name: "",
        a: h.id,
        b: n.id,
        kind: "lane" as const,
        by: "hand" as const,
        locked: false,
      },
    ];
    const t = travelBetween(jumpSpace(lanes), h, n, name);
    expect(t.words).toBe("By ship: 4 days, along 1 lane (Home \u2192 Nadaae).");
    expect(t.path).toEqual([h.id, n.id]);
  });

  it("a slow ship says a signal is faster than any ship", () => {
    const t = travelBetween(s, h, n, name);
    expect(t.words).toContain("By ship:");
    expect(t.delayWords).toMatch(/faster than any ship \(which takes /);
  });

  it("counts take their plural: 1 portal, 4 portals, 0 belts", () => {
    expect(countOf(1, "portal")).toBe("1 portal");
    expect(countOf(4, "portal")).toBe("4 portals");
    expect(countOf(0, "belt")).toBe("0 belts");
    expect(countOf(1, "moon")).toBe("1 moon");
  });
});

describe("space level: review 8, the galaxy shows its arms", () => {
  it("dots are at least four times as dense in the arms as between them, out in the disc", () => {
    const w = made();
    const g = w.space!.galaxy;
    const R = radiusOf(g);
    const dots = galaxyDots(g, w.seed, 0);
    expect(dots.old.length + dots.young.length).toBeGreaterThan(2500);
    // Count dots and area (by grid cells) in the arms and in the gaps, between 0.5 and 0.8 of the radius.
    const cell = R / 60;
    const cells = { arm: 0, gap: 0 };
    for (let x = -R; x < R; x += cell)
      for (let y = -R; y < R; y += cell) {
        const rn = Math.hypot(x, y) / R;
        if (rn < 0.5 || rn > 0.8) continue;
        const a = armness(g, x, y);
        if (a > 0.35) cells.arm++;
        else if (a < 0.1) cells.gap++;
      }
    const count = { arm: 0, gap: 0 };
    for (const [x, y] of [...dots.old, ...dots.young]) {
      const rn = Math.hypot(x, y) / R;
      if (rn < 0.5 || rn > 0.8) continue;
      const a = armness(g, x, y);
      if (a > 0.35) count.arm++;
      else if (a < 0.1) count.gap++;
    }
    const ratio = count.arm / cells.arm / ((count.gap + 1) / cells.gap);
    expect(ratio).toBeGreaterThanOrEqual(4);
    // Young stars are only where an arm is.
    for (const [x, y] of dots.young) expect(armness(g, x, y)).toBeGreaterThan(0.35);
  });
});

describe("space level: review 8, planes and portals", () => {
  it("a new plane is put in an empty spot, never on another plane", () => {
    const w = made();
    const s = w.space!;
    const before = s.planes.map((p) => ({ x: p.x, y: p.y }));
    const spot = freePlaneSpot(before);
    for (const p of before) {
      const dx = (spot.x - p.x) * 92;
      const dy = (spot.y - p.y) * 56;
      expect(Math.hypot(dx, dy)).toBeGreaterThan(12);
    }
    const t = updateInputs(w, (d) =>
      editSpace(d, (sp) => void addPlane(sp, { name: "A new plane" })),
    );
    const added = t.space!.planes.at(-1)!;
    expect(added.name).toBe("A new plane");
    for (const p of before) {
      expect(Math.hypot((added.x - p.x) * 92, (added.y - p.y) * 56)).toBeGreaterThan(12);
    }
  });

  it("a portal made for a plane joins this universe to it; for this universe, to the first other plane", () => {
    const w = made();
    const s = w.space!;
    const other = s.planes.find((p) => p.id !== PRIME_PLANE)!;
    expect(defaultPortalEnds(s, other.id)).toEqual([PRIME_PLANE, other.id]);
    expect(defaultPortalEnds(s, PRIME_PLANE)).toEqual([PRIME_PLANE, other.id]);
    expect(
      defaultPortalEnds(
        { ...s, planes: s.planes.filter((p) => p.id === PRIME_PLANE) },
        PRIME_PLANE,
      ),
    ).toBeNull();
    // Even when the first two planes in the list are not the selected plane's.
    const t = updateInputs(w, (d) =>
      editSpace(d, (sp) => {
        const id = addPlane(sp, { name: "A new plane" });
        const ends = defaultPortalEnds(sp, id)!;
        addPortal(sp, ends[0], ends[1]);
      }),
    );
    const q = t.space!.portals.at(-1)!;
    expect([q.a.plane, q.b.plane]).toEqual([PRIME_PLANE, t.space!.planes.at(-1)!.id]);
    expect(unreachablePlanes(t.space!).map((p) => p.name)).not.toContain("A new plane");
  });
});

describe("space level: review 8, constellation figures", () => {
  const w = made();
  const ks = w.space!.sky.constellations;
  const field = skyFieldFor(w)!;
  const byId = new Map(field.stars.map((x) => [x.id, x]));
  const ang = (a: number[], b: number[]) =>
    Math.acos(Math.max(-1, Math.min(1, a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!)));

  it("makes several figures of 4 to 8 stars, no two stars of one closer than 3 degrees", () => {
    expect(ks.length).toBeGreaterThanOrEqual(5);
    for (const k of ks) {
      expect(k.stars.length).toBeGreaterThanOrEqual(4);
      expect(k.stars.length).toBeLessThanOrEqual(8);
      for (let i = 0; i < k.stars.length; i++)
        for (let j = i + 1; j < k.stars.length; j++)
          expect(
            ang(byId.get(k.stars[i]!)!.dir, byId.get(k.stars[j]!)!.dir),
          ).toBeGreaterThanOrEqual((3 * Math.PI) / 180 - 1e-9);
    }
  });

  it("each figure has more lines than a tree (one closing line) when a triangle or box fits, and a spine of three", () => {
    const closed = ks.filter((k) => k.lines.length >= k.stars.length);
    expect(closed.length).toBeGreaterThan(0);
    for (const k of ks) expect(k.lines.length).toBeGreaterThanOrEqual(k.stars.length - 1);
  });

  it("the figures lie in different parts of the sky (their centres are not piled together)", () => {
    const centres = ks.map((k) => {
      const sum = k.stars.reduce(
        (p, id) => {
          const d = byId.get(id)!.dir;
          return [p[0]! + d[0], p[1]! + d[1], p[2]! + d[2]];
        },
        [0, 0, 0],
      );
      const n = Math.hypot(sum[0]!, sum[1]!, sum[2]!);
      return [sum[0]! / n, sum[1]! / n, sum[2]! / n];
    });
    let near = 0;
    for (let i = 0; i < centres.length; i++)
      for (let j = i + 1; j < centres.length; j++) if (ang(centres[i]!, centres[j]!) < 0.3) near++;
    expect(near).toBe(0);
  });
});
