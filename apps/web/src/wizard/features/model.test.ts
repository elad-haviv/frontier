import { describe, expect, it } from "vitest";
import {
  type Feature,
  type PointFeature,
  type Vec3,
  applyEdits,
  applyLocks,
  defaultInputs,
  makeGrid,
  updateInputs,
} from "../core/index.ts";
import {
  addPlaceIn,
  deleteIn,
  depositCounts,
  depositLine,
  describe as describeKind,
  detailLine,
  givenNamesOf,
  groupRows,
  hiddenOf,
  kindOfId,
  moveIn,
  nameAllIn,
  nameOne,
  restoreIn,
  rowsOf,
  sectionsOf,
  setEntryIn,
  setLockIn,
  setNameIn,
  setNoteIn,
  unnamedCount,
} from "./model.ts";

const point = (id: string, kind: string, position: Vec3, props = {}): PointFeature => ({
  id,
  kind,
  stage: kind === "settlement" ? "civilisations" : "landmarks",
  geom: "point",
  position,
  props,
});
const A = point("range-aaaaaaaa", "range", [0, 0, 1], { heightM: 5200 });
const B = point("settlement-bbbbbbbb", "settlement", [1, 0, 0], { size: "town" });
const river: Feature = {
  id: "river-cccccccc",
  kind: "river",
  stage: "water",
  geom: "path",
  points: [
    [0, 0, 1],
    [0, 1, 0],
  ],
  props: { flow: 10 },
};
const inputs = () => defaultInputs(5, "t");
const edit = (fn: (d: ReturnType<typeof inputs>) => void) => updateInputs(inputs(), fn);

describe("feature rows", () => {
  it("lists the stages' features and the author's own, labelled", () => {
    const i = edit((d) => {
      addPlaceIn(d, "custom", [0, 1, 0]);
    });
    const rows = rowsOf([A, B, river], i);
    expect(rows).toHaveLength(4);
    expect(rows.find((r) => r.id === A.id)!.label).toBe("Mountain range, 5,200 m");
    expect(rows.find((r) => r.user)!.kind).toBe("custom");
    expect(rows.find((r) => r.id === river.id)!.geom).toBe("path");
  });

  it("shows a name in place of the description", () => {
    const i = edit((d) => setNameIn(d, A.id, "  Karathen Range "));
    expect(rowsOf([A], i)[0]!.name).toBe("Karathen Range");
    expect(rowsOf([A], i)[0]!.label).toBe("Karathen Range");
  });

  it("groups by kind in the usual order and filters", () => {
    const i = edit((d) => setNameIn(d, B.id, "Veria"));
    const rows = rowsOf([A, B, river], i);
    expect(groupRows(rows, "").map((g) => g.kind)).toEqual(["settlement", "range", "river"]);
    expect(groupRows(rows, "veri").map((g) => g.kind)).toEqual(["settlement"]);
    expect(groupRows(rows, "mountain").map((g) => g.kind)).toEqual(["range"]);
    expect(groupRows(rows, "zzz")).toEqual([]);
  });

  it("describes kinds in words", () => {
    expect(describeKind("lake", { areaKm2: 12000, salt: true })).toBe("Lake, 12,000 km², salt");
    expect(describeKind("waterfall", { dropM: 300 })).toBe("Waterfall, drops 300 m");
  });
});

describe("naming", () => {
  it("names one feature, deterministically, and a second press gives another", () => {
    const rows = rowsOf([A], inputs());
    const one = edit((d) => nameOne(d, rows[0]!));
    const again = edit((d) => nameOne(d, rows[0]!));
    expect(one.featureMeta[A.id]!.name).toBe(again.featureMeta[A.id]!.name);
    const named = rowsOf([A], one);
    const next = updateInputs(one, (d) => nameOne(d, named[0]!));
    expect(next.featureMeta[A.id]!.name).not.toBe(one.featureMeta[A.id]!.name);
    expect(next.featureMeta[A.id]!.nameRoll).toBe(1);
  });

  it("names everything that has no name, leaves named ones, and skips springs", () => {
    const spring = point("spring-dddddddd", "spring", [0, -1, 0]);
    const i = edit((d) => setNameIn(d, A.id, "Keep me"));
    const rows = rowsOf([A, B, spring], i);
    expect(unnamedCount(rows)).toBe(1);
    const done = updateInputs(i, (d) => {
      expect(nameAllIn(d, rows)).toBe(1);
    });
    expect(done.featureMeta[A.id]!.name).toBe("Keep me");
    expect(done.featureMeta[B.id]!.name).toBeTruthy();
    expect(done.featureMeta[spring.id]).toBeUndefined();
  });

  it("gives distinct names", () => {
    const many = Array.from({ length: 40 }, (_, k) =>
      point(`settlement-${k}`, "settlement", [0, 0, 1]),
    );
    const done = edit((d) => nameAllIn(d, rowsOf(many, d)));
    const names = Object.values(done.featureMeta).map((m) => m.name);
    expect(new Set(names).size).toBe(40);
  });

  it("clears a name and drops empty meta; keeps notes and links", () => {
    let i = edit((d) => {
      setNameIn(d, A.id, "X");
      setNoteIn(d, A.id, "a note");
      setEntryIn(d, A.id, "Places/X.md");
    });
    expect(i.featureMeta[A.id]).toMatchObject({
      name: "X",
      note: "a note",
      entryPath: "Places/X.md",
    });
    i = updateInputs(i, (d) => {
      setNameIn(d, A.id, "");
      setEntryIn(d, A.id, null);
    });
    expect(i.featureMeta[A.id]).toEqual({ note: "a note" });
    i = updateInputs(i, (d) => setNoteIn(d, A.id, ""));
    expect(i.featureMeta[A.id]).toBeUndefined();
  });
});

describe("volcanoes are named from the start", () => {
  const V = point("volcano-1a2b3c4d", "volcano", [0, 1, 0], { heightM: 4936, origin: "hotspot" });
  const W = point("volcano-5e6f7a8b", "volcano", [1, 0, 0], { heightM: 6777 });

  it("gives a volcano a made name without a press of Name, the same on every run", () => {
    const rows = rowsOf([V, W, A], inputs());
    const v = rows.find((r) => r.id === V.id)!;
    const w = rows.find((r) => r.id === W.id)!;
    expect(v.name).toMatch(/^[\p{L}][\p{L} '-]*$/u);
    expect(v.label).toBe(v.name);
    expect(w.name).not.toBe(v.name);
    // Other landmarks still wait for the Name button.
    expect(rows.find((r) => r.id === A.id)!.name).toBeNull();
    // The same world gives the same names, whatever order the list is in; another seed gives others.
    expect(rowsOf([W, V], inputs()).map((r) => r.name)).toEqual([w.name, v.name]);
    expect(rowsOf([V], defaultInputs(6, "t"))[0]!.name).not.toBe(v.name);
    expect(givenNamesOf([V, W, A], inputs())).toEqual(
      new Map([
        [V.id, v.name],
        [W.id, w.name],
      ]),
    );
  });

  it("stores nothing, and the first press of Name keeps the very name that was shown", () => {
    const before = inputs();
    const kept = JSON.stringify(before);
    const row = rowsOf([V], before)[0]!;
    expect(JSON.stringify(before)).toBe(kept);
    expect(before.featureMeta[V.id]).toBeUndefined();
    expect(row.name).not.toBeNull();
    // The row as the list shows it, name and all, is what the button is given.
    const named = updateInputs(before, (d) => void nameOne(d, row, [row]));
    expect(named.featureMeta[V.id]!.name).toBe(row.name);
    expect(rowsOf([V], named)[0]!.name).toBe(row.name);
    // The second press makes another name.
    const again = updateInputs(named, (d) => void nameOne(d, rowsOf([V], d)[0]!));
    expect(again.featureMeta[V.id]!.name).not.toBe(row.name);
    expect(again.featureMeta[V.id]!.nameRoll).toBe(1);
  });

  it("never shares a name with another place: stored, made by a stage, or another volcano's", () => {
    const alone = rowsOf([V], inputs())[0]!.name!;
    // Another place already has that name stored: the volcano takes its next one.
    const clash = edit((d) => setNameIn(d, A.id, alone));
    const moved = rowsOf([V, A], clash).find((r) => r.id === V.id)!.name!;
    expect(moved).not.toBe(alone);
    // A stage made that name (a town): the same.
    const town = point("settlement-cccccccc", "settlement", [0, 0, 1], { name: alone });
    expect(rowsOf([V, town], inputs()).find((r) => r.id === V.id)!.name).not.toBe(alone);
    // A new name made by the button avoids a volcano's name that is only on show.
    const rows = rowsOf([V, A], inputs());
    for (let k = 0; k < 40; k++) {
      const one = updateInputs(inputs(), (d) => {
        d.seed = k;
        nameOne(d, { id: A.id, kind: "volcano", name: null }, [{ name: "taken" }]);
      });
      const shown = rowsOf([V], one)[0]!.name;
      expect(one.featureMeta[A.id]!.name).not.toBe(shown);
    }
    expect(new Set(rows.map((r) => r.name)).size).toBe(rows.length);
  });

  it("follows the name flavour, gives way to the author's name, and comes back when that is cleared", () => {
    const base = rowsOf([V], inputs())[0]!.name;
    const north = edit((d) => void (d.stages.landmarks.nameFlavour = "northern"));
    expect(rowsOf([V], north)[0]!.name).not.toBe(base);
    const own = edit((d) => setNameIn(d, V.id, "Old Smoky"));
    expect(rowsOf([V], own)[0]!.name).toBe("Old Smoky");
    const cleared = updateInputs(own, (d) => setNameIn(d, V.id, ""));
    expect(rowsOf([V], cleared)[0]!.name).toBe(base);
    expect(unnamedCount(rowsOf([V, A], inputs()))).toBe(1);
  });

  it("makes no name when the list is built without the world's seed", () => {
    const part = { featureMeta: {}, userFeatures: [], locks: [], edits: [] };
    expect(rowsOf([V], part as never)[0]!.name).toBeNull();
  });
});

describe("placing, moving, hiding, locking", () => {
  it("adds a place with a stable id and removes it for good", () => {
    let id = "";
    const i = edit((d) => {
      id = addPlaceIn(d, "landmark", [0, 0, 1]).id;
      addPlaceIn(d, "landmark", [0, 0, 1]);
    });
    expect(i.userFeatures).toHaveLength(2);
    expect(new Set(i.userFeatures.map((u) => u.id)).size).toBe(2);
    const gone = updateInputs(i, (d) => {
      setNameIn(d, id, "Mine");
      deleteIn(d, { id, stage: "landmarks", user: true });
    });
    expect(gone.userFeatures).toHaveLength(1);
    expect(gone.featureMeta[id]).toBeUndefined();
  });

  it("moves the author's place by changing it, and a stage's by an edit that survives re-runs", () => {
    const i = edit((d) => {
      addPlaceIn(d, "custom", [0, 0, 1]);
    });
    const userId = i.userFeatures[0]!.id;
    const moved = updateInputs(i, (d) => {
      moveIn(d, { id: userId, stage: "landmarks", user: true }, [1, 0, 0]);
      moveIn(d, { id: A.id, stage: "landmarks", user: false }, [0, 1, 0]);
      moveIn(d, { id: A.id, stage: "landmarks", user: false }, [1, 0, 0]);
    });
    expect(moved.userFeatures[0]!.position).toEqual([1, 0, 0]);
    expect(moved.edits.filter((o) => o.op === "feature-move")).toHaveLength(1);
    const out = applyEdits("landmarks", { rasters: {}, features: [A] }, moved.edits, makeGrid(4));
    const p = (out.features[0] as { position: Vec3 }).position;
    expect(p[0]).toBeCloseTo(1, 5);
  });

  it("hides a stage's feature as an edit, lists it as hidden and restores it", () => {
    const hidden = edit((d) => {
      setNameIn(d, A.id, "Gone");
      deleteIn(d, { id: A.id, stage: "landmarks", user: false });
      deleteIn(d, { id: A.id, stage: "landmarks", user: false });
    });
    expect(hidden.edits.filter((o) => o.op === "feature-delete")).toHaveLength(1);
    expect(hiddenOf(hidden)).toEqual([{ id: A.id, kind: "range", name: "Gone" }]);
    const out = applyEdits(
      "landmarks",
      { rasters: {}, features: [A, B] },
      hidden.edits,
      makeGrid(4),
    );
    expect(out.features.map((f) => f.id)).toEqual([B.id]);
    const back = updateInputs(hidden, (d) => restoreIn(d, A.id));
    expect(hiddenOf(back)).toEqual([]);
  });

  it("locks a feature so a re-run puts it back as it was, and unlocks it", () => {
    const locked = edit((d) => setLockIn(d, A, true));
    expect(rowsOf([A], locked)[0]!.locked).toBe(true);
    const regenerated: Feature = { ...A, position: [0, 1, 0] };
    const out = applyLocks(
      "landmarks",
      { rasters: {}, features: [regenerated] },
      locked.locks,
      makeGrid(4),
    );
    expect((out.features.find((f) => f.id === A.id) as { position: Vec3 }).position).toEqual([
      0, 0, 1,
    ]);
    const free = updateInputs(locked, (d) => setLockIn(d, A, false));
    expect(free.locks).toEqual([]);
  });

  it("reads the kind out of an id", () => {
    expect(kindOfId("river-mouth-1a2b3c4d")).toBe("river-mouth");
    expect(kindOfId("ice-cap-1a2b3c4d-2")).toBe("ice-cap");
  });
});

describe("naming places by what they are", () => {
  it("gives an oasis no area, only what feeds it", () => {
    expect(describeKind("oasis", { source: "lake", areaKm2: 123703 })).toBe("Oasis, lake-fed");
    expect(describeKind("oasis", { source: "spring" })).toBe("Oasis, spring-fed");
  });
  it("gives a glacier its ice, not an area, and an ice cap its area", () => {
    expect(describeKind("glacier", { thicknessM: 1200, areaKm2: 1382814 })).toBe(
      "Glacier, 1,200 m of ice",
    );
    expect(describeKind("ice-cap", { areaKm2: 1382814, thicknessM: 2100 })).toBe(
      "Ice cap, 1,382,814 km\u00b2, 2,100 m of ice",
    );
  });
  it("says a deposit's richness and what it holds, and the reason, never its area", () => {
    const props = {
      richness: "rich",
      areaKm2: 300000,
      reasons: "a mountain belt cut open by rivers",
    };
    expect(describeKind("ore-deposit", props)).toBe("Ore deposit, rich metal ores");
    expect(detailLine("ore-deposit", props)).toBe(
      "Rich metal ores \u00b7 a mountain belt cut open by rivers",
    );
    expect(detailLine("coal-field", { richness: "modest", reasons: "x" })).toBe(
      "Modest coal \u00b7 x",
    );
    // A settlement still says what it was sited for.
    expect(detailLine("settlement", { size: "town", reasons: "fresh water near" })).toBe(
      "Settlement, town \u00b7 sited for: fresh water near",
    );
  });
});

describe("the list in five sections", () => {
  const f = (kind: string, n: number) =>
    Array.from({ length: n }, (_, k) =>
      point(`${kind}-${String(k).padStart(8, "0")}`, kind, [0, 0, 1]),
    );
  const rows = (...parts: [string, number][]) =>
    rowsOf(
      parts.flatMap(([k, n]) => f(k, n)),
      inputs(),
    );
  it("puts settlements, land, water, ice and resources in that order, the biggest group first", () => {
    const groups = groupRows(
      rows(
        ["ore-deposit", 6],
        ["glacier", 2],
        ["lake", 9],
        ["settlement", 14],
        ["peak", 5],
        ["range", 4],
        ["river", 20],
        ["ice-cap", 1],
        ["oasis", 2],
        ["coal-field", 6],
      ),
      "",
    );
    const sections = sectionsOf(groups);
    expect(sections.map((s) => s.title)).toEqual([
      "Settlements",
      "Land",
      "Water",
      "Ice",
      "Resources",
    ]);
    expect(sections[1]!.groups.map((g) => g.kind)).toEqual(["peak", "range"]);
    expect(sections[2]!.groups.map((g) => g.kind)).toEqual(["river", "lake", "oasis"]);
    expect(sections[3]!.groups.map((g) => g.kind)).toEqual(["glacier", "ice-cap"]);
    expect(sections[4]!.groups.map((g) => g.kind)).toEqual(["ore-deposit", "coal-field"]);
  });
  it("leaves an empty section out and puts the author's own kinds last", () => {
    const sections = sectionsOf(groupRows(rows(["custom", 1], ["range", 2]), ""));
    expect(sections.map((s) => s.title)).toEqual(["Land", "Other"]);
  });
});

describe("how many deposits are named", () => {
  it("says the richest few of all there are", () => {
    const fs = [
      ...Array.from({ length: 6 }, () => ({ kind: "ore-deposit", props: { of: 41 } })),
      { kind: "salt-flat", props: { of: 1 } },
    ];
    const counts = depositCounts(fs);
    expect(counts.map(depositLine)).toEqual([
      "Showing the 6 richest of 41 ore deposits.",
      "Showing the one salt flat.",
    ]);
  });
});

describe("species in the places list", () => {
  const species = (
    id: string,
    kind: string,
    props: Record<string, unknown> = {},
  ): PointFeature => ({
    id,
    kind,
    stage: "life",
    geom: "point",
    position: [0, 1, 0],
    props: { species: true, idFixed: true, ...props },
  });
  const grazer = species("sp-aaaaaaaa", "grazer", {
    form: "trekker",
    habitat: "land",
    sizeM: 2,
    reasons: "lives in savanna, where the year averages 20 to 25 °C",
  });

  it("describes a species by what it is, where it lives and how big", () => {
    expect(describeKind("grazer", grazer.props)).toBe("Grazer, trekker, on land, 2 m");
    expect(describeKind("flora", { form: "kelp", habitat: "sea", sizeM: 0.3 })).toBe(
      "Plant, kelp, in the sea, 30 cm",
    );
    expect(detailLine("grazer", grazer.props)).toBe(
      "Grazer, trekker, on land, 2 m · lives in savanna, where the year averages 20 to 25 °C",
    );
  });

  it("names a species with its form after a made-up name, and the same roll gives the same name", () => {
    let first = "";
    edit((d) => void (first = nameOne(d, rowsOf([grazer], d)[0]!)));
    expect(first).toMatch(/ trekker$/);
    let again = "";
    edit((d) => void (again = nameOne(d, rowsOf([grazer], d)[0]!)));
    expect(again).toBe(first);
    // A kind with no form still gets a name, and it has no stray space.
    const bare = species("sp-bbbbbbbb", "predator");
    let plain = "";
    edit((d) => void (plain = nameOne(d, rowsOf([bare], d)[0]!)));
    expect(plain).not.toMatch(/\s$/);
    expect(plain.length).toBeGreaterThan(2);
  });

  it("lists species in a section of their own, plants then grazers then predators, after the resources", () => {
    const rows = rowsOf(
      [
        species("sp-00000001", "predator"),
        species("sp-00000002", "flora"),
        species("sp-00000003", "grazer"),
        point("coal-field-00000001", "coal-field", [0, 0, 1]),
      ],
      inputs(),
    );
    const sections = sectionsOf(groupRows(rows, ""));
    expect(sections.map((s) => s.title)).toEqual(["Resources", "Life"]);
    expect(sections[1]!.groups.map((g) => g.title)).toEqual([
      "Plants and algae",
      "Grazers",
      "Predators",
    ]);
  });

  it("hides a species like any place, and the species keeps its name and notes through that", () => {
    const d = updateInputs(inputs(), (w) => {
      setNameIn(w, "sp-aaaaaaaa", "Dune runner");
      const row = rowsOf([grazer], w)[0]!;
      deleteIn(w, row);
    });
    expect(hiddenOf(d).map((h) => h.id)).toEqual(["sp-aaaaaaaa"]);
    const after = applyEdits("life", { rasters: {}, features: [grazer] }, d.edits, makeGrid(8));
    expect(after.features).toHaveLength(0);
    expect(d.featureMeta["sp-aaaaaaaa"]?.name).toBe("Dune runner");
  });
});
