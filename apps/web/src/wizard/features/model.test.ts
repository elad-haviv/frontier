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
  describe as describeKind,
  groupRows,
  hiddenOf,
  kindOfId,
  moveIn,
  nameAllIn,
  nameOne,
  restoreIn,
  rowsOf,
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
