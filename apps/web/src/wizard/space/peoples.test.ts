import { describe, expect, it } from "vitest";
import { defaultInputs, updateInputs, type WorldInputs } from "../core/worldState.ts";
import { listStages } from "../core/pipeline.ts";
import { projectOf } from "../engine/ran.ts";
import { registerWizardStages } from "../stages/index.ts";
import {
  type PeoplesView,
  type SkyCulture,
  HOME_CULTURE,
  addCulture,
  editSpace,
  ensurePeopleCulture,
  makeContextOf,
  makePeopleSet,
  makeSky,
  makeSpace,
  matchPeoples,
  peoplesView,
  skyChoices,
  skyCultures,
  skyCulturesWithFigures,
} from "./index.ts";

const culture = (id: string, pid: string, name: string): SkyCulture => ({
  id,
  name,
  people: { id: pid, name },
  roll: 0,
});
const known = (...ps: [string, string][]): PeoplesView => ({
  status: "known",
  peoples: ps.map(([id, name]) => ({ id, name })),
});

describe("matching a set to the peoples of the History", () => {
  it("matches the same id and name", () => {
    const m = matchPeoples([culture("c1", "p-a", "Oskavi")], known(["p-a", "Oskavi"]).peoples);
    expect(m.get("c1")?.id).toBe("p-a");
  });

  it("follows a people whose homeland moved (new id, same name)", () => {
    const m = matchPeoples([culture("c1", "p-a", "Oskavi")], known(["p-z", "Oskavi"]).peoples);
    expect(m.get("c1")?.id).toBe("p-z");
  });

  it("ignores case and spacing in a name", () => {
    const m = matchPeoples([culture("c1", "p-a", "Oskavi")], known(["p-z", " oskavi "]).peoples);
    expect(m.get("c1")?.id).toBe("p-z");
  });

  it("follows a people that was renamed but did not move (same id)", () => {
    const m = matchPeoples(
      [culture("c1", "p-a", "Oskavi")],
      known(["p-a", "Oskavi of the Reach"]).peoples,
    );
    expect(m.get("c1")?.name).toBe("Oskavi of the Reach");
  });

  it("does not mix two peoples up when their ids and names are swapped about", () => {
    const m = matchPeoples(
      [culture("c1", "p-a", "Oskavi"), culture("c2", "p-b", "Tharen")],
      known(["p-b", "Oskavi"], ["p-a", "Tharen"]).peoples,
    );
    // Names win over ids: each set follows its people's name.
    expect(m.get("c1")?.name).toBe("Oskavi");
    expect(m.get("c2")?.name).toBe("Tharen");
  });

  it("gives no match when the name is carried by two peoples, and the id is gone", () => {
    const m = matchPeoples(
      [culture("c1", "p-a", "Oskavi")],
      known(["p-y", "Oskavi"], ["p-z", "Oskavi"]).peoples,
    );
    expect(m.get("c1")).toBeNull();
  });

  it("gives no match when both the name and the id changed, and one people is never taken twice", () => {
    const m = matchPeoples(
      [culture("c1", "p-a", "Oskavi"), culture("c2", "p-b", "Oskavi")],
      known(["p-z", "Oskavi"]).peoples,
    );
    expect(m.get("c1")).toBeNull();
    expect(m.get("c2")).toBeNull();
    const none = matchPeoples([culture("c1", "p-a", "Oskavi")], known(["p-q", "Dren"]).peoples);
    expect(none.get("c1")).toBeNull();
  });

  it("leaves a people the author added out of the matching", () => {
    const m = matchPeoples(
      [{ id: "c1", name: "Sea-folk", roll: 0 }],
      known(["p-a", "Sea-folk"]).peoples,
    );
    expect(m.size).toBe(0);
  });
});

describe("the chooser's entries", () => {
  const ks = (cid: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: `${cid}-${i}`,
      cultureId: cid,
      name: `K${i}`,
      myth: "",
      stars: [],
      lines: [],
      by: "seed" as const,
      locked: false,
    }));

  it("lists the peoples of the History with their counts, 'none yet' for one with no set", () => {
    const view = known(["p-a", "Oskavi"], ["p-b", "Tharen"]);
    const c = skyChoices(
      [culture("c1", "p-a", "Oskavi")],
      [...ks("home", 2), ...ks("c1", 4)],
      view,
    );
    expect(c.shared).toMatchObject({ name: "Shared by all peoples", count: 2 });
    expect(c.history.map((h) => [h.name, h.count, h.cultureId])).toEqual([
      ["Oskavi", 4, "c1"],
      ["Tharen", 0, null],
    ]);
    // A people with no set is picked by the id it has in the History, never by its place in the list.
    expect(c.history[1]!.value).toBe("people:p-b");
  });

  it("keeps the peoples the author added in their own group", () => {
    const c = skyChoices(
      [{ id: "c1", name: "Sea-folk", roll: 0 }],
      ks("c1", 1),
      known(["p-a", "Oskavi"]),
    );
    expect(c.added.map((a) => a.name)).toEqual(["Sea-folk"]);
    expect(c.history.map((h) => h.name)).toEqual(["Oskavi"]);
  });

  it("keeps the set of a people that is no longer in the History, and deletes nothing", () => {
    const cultures = [culture("c1", "p-a", "Oskavi"), culture("c2", "p-b", "Zorvan")];
    const sets = [...ks("c1", 3), ...ks("c2", 5)];
    const c = skyChoices(cultures, sets, known(["p-a", "Oskavi"]));
    expect(c.kept.map((k) => [k.name, k.count])).toEqual([["Zorvan", 5]]);
    expect(c.history.map((h) => h.name)).toEqual(["Oskavi"]);
    expect(sets).toHaveLength(8);
  });

  it("does not list a kept people that has no constellations left", () => {
    const c = skyChoices([culture("c2", "p-b", "Zorvan")], [], known(["p-a", "Oskavi"]));
    expect(c.kept).toEqual([]);
  });

  it("keeps a moved people's set under History (not kept) and under its present name", () => {
    const c = skyChoices([culture("c1", "p-a", "Oskavi")], ks("c1", 3), known(["p-z", "Oskavi"]));
    expect(c.kept).toEqual([]);
    expect(c.history).toHaveLength(1);
    expect(c.history[0]).toMatchObject({ cultureId: "c1", count: 3 });
  });

  it("while the peoples are not known, never calls a set kept and lists it under the name it was given", () => {
    for (const status of ["absent", "building"] as const) {
      const c = skyChoices([culture("c1", "p-a", "Oskavi")], ks("c1", 3), { status, peoples: [] });
      expect(c.kept).toEqual([]);
      expect(c.history.map((h) => [h.name, h.count])).toEqual([["Oskavi", 3]]);
      expect(c.status).toBe(status);
    }
  });

  it("reads the peoples only once the History is built at full size", () => {
    expect(peoplesView(null, false, false).status).toBe("absent");
    expect(peoplesView([], false, false).status).toBe("absent");
    expect(peoplesView([], true, true).status).toBe("building");
    expect(peoplesView([], true, false).status).toBe("known");
  });

  it("the sky seen from the world lists only the peoples that have constellations, by their present name", () => {
    const w = world();
    const view = known(["p-z", "Oskavi"], ["p-b", "Tharen"]);
    const next = updateInputs(w, (d) =>
      editSpace(d, (s) => {
        const a = ensurePeopleCulture(s, { id: "p-a", name: "Oskavi" }, []);
        makePeopleSet(s, makeContextOf({ ...d, space: s }), a, false);
        ensurePeopleCulture(s, { id: "p-b", name: "Tharen" }, view.peoples);
        addCulture(s, "Sea-folk");
      }),
    );
    const names = skyCulturesWithFigures(next.space!, view).map((c) => c.name);
    expect(names).toEqual(["Shared by all peoples", "Oskavi"]);
    expect(skyCultures(next.space!, view).map((c) => c.name)).toContain("Tharen");
    expect(HOME_CULTURE.id).toBe("home");
  });
});

function world(): WorldInputs {
  const w = defaultInputs(48213, "Aldmere");
  return updateInputs(w, (d) => editSpace(d, (s) => makeSpace(s, makeContextOf(d))));
}

const OSKAVI = { id: "p-a", name: "Oskavi" };
const THAREN = { id: "p-b", name: "Tharen" };

describe("making a people's own constellations", () => {
  const withTwo = (): WorldInputs =>
    updateInputs(world(), (d) =>
      editSpace(d, (s) => {
        const peoples = [OSKAVI, THAREN];
        const a = ensurePeopleCulture(s, OSKAVI, peoples);
        makePeopleSet(s, makeContextOf({ ...d, space: s }), a, false);
      }),
    );
  const setOf = (w: WorldInputs, id: string) =>
    w.space!.sky.constellations.filter((c) => c.cultureId === id);

  it("makes one people's set and leaves the shared set and other peoples' sets alone", () => {
    const w0 = withTwo();
    const shared = setOf(w0, "home");
    expect(shared.length).toBeGreaterThanOrEqual(3);
    const w1 = updateInputs(w0, (d) =>
      editSpace(d, (s) => {
        const t = ensurePeopleCulture(s, THAREN, [OSKAVI, THAREN]);
        makePeopleSet(s, makeContextOf({ ...d, space: s }), t, false);
      }),
    );
    const tharen = w1.space!.sky.cultures.find((c) => c.people?.id === "p-b")!;
    expect(setOf(w1, tharen.id).length).toBeGreaterThanOrEqual(3);
    const oskavi = w1.space!.sky.cultures.find((c) => c.people?.id === "p-a")!;
    expect(setOf(w1, "home")).toEqual(shared);
    expect(setOf(w1, oskavi.id)).toEqual(setOf(w0, oskavi.id));
    // Every figure has an id of its own.
    const ids = w1.space!.sky.constellations.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives the same set for the same people every time, and another to another people", () => {
    const make = (people: { id: string; name: string }) => {
      const w = updateInputs(world(), (d) =>
        editSpace(d, (s) => {
          const id = ensurePeopleCulture(s, people, [people]);
          makePeopleSet(s, makeContextOf({ ...d, space: s }), id, false);
        }),
      );
      const id = w.space!.sky.cultures[0]!.id;
      return setOf(w, id).map((c) => [c.name, c.stars, c.lines]);
    };
    expect(make(OSKAVI)).toEqual(make(OSKAVI));
    // The set follows the people's name, not the id its homeland gave it.
    expect(make({ id: "p-moved", name: "Oskavi" })).toEqual(make(OSKAVI));
    expect(make(THAREN)).not.toEqual(make(OSKAVI));
  });

  it("makes the shared set again without touching any people's own set", () => {
    const w0 = withTwo();
    const mine = w0.space!.sky.cultures.find((c) => c.people?.id === "p-a")!.id;
    const w1 = updateInputs(w0, (d) =>
      editSpace(d, (s) => {
        s.roll += 1;
        makeSky(s, makeContextOf({ ...d, space: s }));
      }),
    );
    expect(setOf(w1, mine)).toEqual(setOf(w0, mine));
    expect(setOf(w1, "home")).not.toEqual(setOf(w0, "home"));
    expect(setOf(w1, "home").every((c) => c.cultureId === "home")).toBe(true);
  });

  it("makes a people's set again with a new roll, and keeps its hand-drawn and locked figures", () => {
    const w0 = withTwo();
    const mine = w0.space!.sky.cultures.find((c) => c.people?.id === "p-a")!.id;
    const first = setOf(w0, mine);
    const w1 = updateInputs(w0, (d) =>
      editSpace(d, (s) => {
        const own = s.sky.constellations.find((c) => c.cultureId === mine)!;
        own.locked = true;
        s.sky.constellations.push({
          id: "k-hand",
          cultureId: mine,
          name: "Mine",
          myth: "",
          stars: [],
          lines: [],
          by: "hand",
          locked: false,
        });
        makePeopleSet(s, makeContextOf({ ...d, space: s }), mine, true);
      }),
    );
    const again = setOf(w1, mine);
    expect(again.find((c) => c.id === "k-hand")).toBeDefined();
    expect(again.find((c) => c.id === first[0]!.id && c.locked)).toBeDefined();
    expect(again.map((c) => c.stars)).not.toEqual(first.map((c) => c.stars));
  });

  it("names the people in the myth, and the shared set speaks of all peoples", () => {
    const w = withTwo();
    const mine = w.space!.sky.cultures.find((c) => c.people?.id === "p-a")!.id;
    expect(setOf(w, mine).some((c) => c.myth.includes("Oskavi"))).toBe(true);
    expect(setOf(w, "home").every((c) => !c.myth.includes("{"))).toBe(true);
  });
});

describe("a set stays with its people", () => {
  it("is found again after the homeland moved, and its stored id and name are brought up to date", () => {
    const w0 = updateInputs(world(), (d) =>
      editSpace(d, (s) => void ensurePeopleCulture(s, OSKAVI, [OSKAVI])),
    );
    const moved = { id: "p-new", name: "Oskavi" };
    const w1 = updateInputs(w0, (d) =>
      editSpace(d, (s) => {
        expect(ensurePeopleCulture(s, moved, [moved])).toBe("c1");
      }),
    );
    expect(w1.space!.sky.cultures).toHaveLength(1);
    expect(w1.space!.sky.cultures[0]!.people).toEqual(moved);
  });
});

describe("the sky never puts the History out of date", () => {
  it("no stage reads the sky: its constellations, peoples and sets change nothing a stage reads", () => {
    registerWizardStages();
    const base = world();
    const changed = updateInputs(base, (d) =>
      editSpace(d, (s) => {
        s.roll += 3;
        const id = ensurePeopleCulture(s, OSKAVI, [OSKAVI]);
        makePeopleSet(s, makeContextOf({ ...d, space: s }), id, false);
        makeSky(s, makeContextOf({ ...d, space: s }));
        addCulture(s, "Sea-folk");
        s.sky.constellations.pop();
      }),
    );
    expect(JSON.stringify(changed.space!.sky)).not.toBe(JSON.stringify(base.space!.sky));
    const stages = listStages();
    expect(stages.length).toBeGreaterThan(5);
    for (const def of stages) {
      expect(JSON.stringify(def.inputsOf(changed) ?? null), def.id).toBe(
        JSON.stringify(def.inputsOf(base) ?? null),
      );
      expect(JSON.stringify(projectOf(changed, def.id)), def.id).toBe(
        JSON.stringify(projectOf(base, def.id)),
      );
    }
  });
});
