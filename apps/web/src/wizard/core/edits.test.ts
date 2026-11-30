import { describe, expect, it } from "vitest";
import {
  History,
  applyBrush,
  applyEdits,
  applyLocks,
  featureAnchor,
  featureId,
  lockFeature,
  lockRegion,
  lockedCells,
  matchFeatures,
  moveFeature,
} from "./edits.ts";
import { FULL_N, PREVIEW_N, cellAt, makeGrid, resample } from "./grid.ts";
import { type Vec3, angleBetween, latLonToVec, normalise } from "./util.ts";
import {
  type BrushOp,
  type EditOp,
  type Feature,
  type StageOutputs,
  defaultInputs,
  updateInputs,
} from "./worldState.ts";

const brush = (over: Partial<BrushOp> = {}): BrushOp => ({
  op: "brush",
  id: "b1",
  stage: "height",
  layer: "height.v0",
  mode: "raise",
  centre: [1, 0, 0],
  radius: 0.3,
  strength: 1,
  edge: "soft",
  amount: 100,
  ...over,
});

const point = (id: string, kind: string, p: Vec3): Feature => ({
  id,
  kind,
  stage: "landmarks",
  geom: "point",
  position: p,
  props: {},
});

describe("brushes", () => {
  const g = makeGrid(PREVIEW_N);

  it("raise and lower change the disc and nothing outside it", () => {
    const r = new Float32Array(g.count);
    applyBrush(g, r, brush());
    const centre = cellAt(g, 1, 0, 0);
    expect(r[centre]).toBeGreaterThan(90);
    for (let i = 0; i < g.count; i++) {
      const away = angleBetween([g.x[i]!, g.y[i]!, g.z[i]!], [1, 0, 0]);
      if (away > 0.45) expect(r[i]).toBe(0);
      expect(r[i]).toBeGreaterThanOrEqual(0);
    }
    applyBrush(g, r, brush({ mode: "lower", edge: "hard", radius: 0.6 }));
    expect(r[centre]).toBeLessThan(0);
  });

  it("smooth lowers variance, set pulls toward a value", () => {
    const r = new Float32Array(g.count);
    for (let i = 0; i < g.count; i++) r[i] = i % 2 ? 10 : 0;
    const centre = cellAt(g, 1, 0, 0);
    const spread = (a: Float32Array) => {
      const near = [centre, ...g.nbr8.subarray(centre * 8, centre * 8 + 8)];
      const vals = near.map((c) => a[c]!);
      return Math.max(...vals) - Math.min(...vals);
    };
    const before = spread(r);
    applyBrush(g, r, brush({ mode: "smooth", edge: "hard", strength: 1 }));
    expect(spread(r)).toBeLessThan(before);
    applyBrush(g, r, brush({ mode: "set", value: 42, edge: "hard" }));
    expect(r[centre]).toBe(42);
  });

  it("land and sea paint masks (bytes) only where firm enough", () => {
    const mask = new Uint8Array(g.count);
    applyBrush(g, mask, brush({ mode: "land", edge: "hard" }));
    expect(mask[cellAt(g, 1, 0, 0)]).toBe(1);
    applyBrush(g, mask, brush({ mode: "sea", edge: "hard", radius: 0.1 }));
    expect(mask[cellAt(g, 1, 0, 0)]).toBe(0);
    const faint = new Uint8Array(g.count);
    applyBrush(g, faint, brush({ mode: "land", edge: "hard", strength: 0.3 }));
    expect(faint.some((v) => v > 0)).toBe(false);
  });
});

describe("applyEdits", () => {
  const base = (n: number): StageOutputs => {
    const g = makeGrid(n);
    const h = new Float32Array(g.count);
    for (let i = 0; i < g.count; i++) h[i] = 500 * g.y[i]!;
    return { rasters: { "height.v0": h, "height.other": h.slice() }, features: [] };
  };

  it("re-applies on top of any generation, at both resolutions, to the same place", () => {
    const ops: EditOp[] = [brush({ amount: 1000, radius: 0.35 })];
    const lo = makeGrid(PREVIEW_N);
    const hi = makeGrid(FULL_N);
    const a = applyEdits("height", base(PREVIEW_N), ops, lo);
    const b = applyEdits("height", base(FULL_N), ops, hi);
    // Same raised area, within the tolerance of grid resolution.
    const raised = (g: typeof lo, out: StageOutputs) => {
      let area = 0;
      for (let i = 0; i < g.count; i++) {
        if (out.rasters["height.v0"]![i]! - 500 * g.y[i]! > 10) area += g.area[i]!;
      }
      return area;
    };
    const ra = raised(lo, a);
    const rb = raised(hi, b);
    expect(rb).toBeGreaterThan(0.1);
    expect(Math.abs(ra - rb) / rb).toBeLessThan(0.2);
    // The edit survives a regenerated (different) base too.
    const regenerated = base(PREVIEW_N);
    regenerated.rasters["height.v0"]!.fill(-3);
    const c = applyEdits("height", regenerated, ops, lo);
    expect(c.rasters["height.v0"]![cellAt(lo, 1, 0, 0)]).toBeGreaterThan(900);
  });

  it("does not change its input, shares untouched rasters, and ignores other stages", () => {
    const b = base(PREVIEW_N);
    const before = b.rasters["height.v0"]!.slice();
    const out = applyEdits(
      "height",
      b,
      [brush(), brush({ stage: "climate", layer: "climate.x" })],
      makeGrid(PREVIEW_N),
    );
    expect(Array.from(b.rasters["height.v0"]!)).toEqual(Array.from(before));
    expect(out.rasters["height.other"]).toBe(b.rasters["height.other"]);
    expect(out.rasters["height.v0"]).not.toBe(b.rasters["height.v0"]);
    expect(
      applyEdits("height", b, [brush({ layer: "height.missing" })], makeGrid(PREVIEW_N)).rasters,
    ).toEqual(b.rasters);
  });

  it("adds, moves, renames and deletes features", () => {
    const g = makeGrid(PREVIEW_N);
    const f = point("p1", "landmark", [0, 1, 0]);
    const out = applyEdits(
      "landmarks",
      { rasters: {}, features: [f, point("p2", "landmark", [1, 0, 0])] },
      [
        {
          op: "feature-add",
          id: "o1",
          stage: "landmarks",
          feature: point("p3", "settlement", [0, 0, 1]),
        },
        { op: "feature-move", id: "o2", stage: "landmarks", featureId: "p1", to: [0, -1, 0] },
        { op: "feature-rename", id: "o3", stage: "landmarks", featureId: "p1", name: "Spire" },
        { op: "feature-delete", id: "o4", stage: "landmarks", featureId: "p2" },
      ],
      g,
    );
    expect(out.features.map((x) => x.id).sort()).toEqual(["p1", "p3"]);
    const p1 = out.features.find((x) => x.id === "p1")!;
    expect(featureAnchor(p1)[1]).toBeCloseTo(-1, 5);
    expect(p1.props.name).toBe("Spire");
  });

  it("moves paths rigidly", () => {
    const path: Feature = {
      id: "r1",
      kind: "river",
      stage: "water",
      geom: "path",
      props: {},
      points: [latLonToVec(0.1, 0), latLonToVec(0.2, 0.1), latLonToVec(0.3, 0.2)],
    };
    const moved = moveFeature(path, latLonToVec(-0.5, 2));
    if (moved.geom !== "path") throw new Error("path");
    expect(angleBetween(featureAnchor(moved), latLonToVec(-0.5, 2))).toBeLessThan(1e-6);
    expect(angleBetween(moved.points[0]!, moved.points[1]!)).toBeCloseTo(
      angleBetween(path.points[0]!, path.points[1]!),
      6,
    );
  });
});

describe("locks", () => {
  it("restore a region after regeneration, at the same and another resolution", () => {
    const lo = makeGrid(PREVIEW_N);
    const hi = makeGrid(FULL_N);
    const make = (g: typeof lo, v: number): StageOutputs => ({
      rasters: { "height.v0": new Float32Array(g.count).fill(v) },
      features: [],
    });
    const current = make(lo, 7);
    current.rasters["height.v0"]![cellAt(lo, 1, 0, 0)] = 99;
    const lock = lockRegion(lo, current, "height", ["height.v0"], [1, 0, 0], 0.4);
    // JSON-safe, so it survives a reload.
    const reloaded = JSON.parse(JSON.stringify(lock));
    const a = applyLocks("height", make(lo, -1), [reloaded], lo);
    expect(a.rasters["height.v0"]![cellAt(lo, 1, 0, 0)]).toBe(99);
    expect(a.rasters["height.v0"]![cellAt(lo, -1, 0, 0)]).toBe(-1);
    const b = applyLocks("height", make(hi, -1), [reloaded], hi);
    expect(b.rasters["height.v0"]![cellAt(hi, 1, 0, 0)]).toBe(99);
    expect(b.rasters["height.v0"]![cellAt(hi, -1, 0, 0)]).toBe(-1);
    // Locked cells are reported for display.
    expect(lockedCells("height", [reloaded], lo).some((v) => v === 1)).toBe(true);
    // Wins over an edit made later in the same stage.
    const edited = applyEdits("height", make(lo, -1), [brush({ amount: 5000, radius: 0.2 })], lo);
    const final = applyLocks("height", edited, [reloaded], lo);
    expect(final.rasters["height.v0"]![cellAt(lo, 1, 0, 0)]).toBe(99);
    void resample;
  });

  it("pin a feature through regeneration", () => {
    const g = makeGrid(PREVIEW_N);
    const f = point("lm-1", "landmark", [1, 0, 0]);
    const lock = lockFeature({ ...f, props: { name: "Old Tower" } });
    const out = applyLocks(
      "landmarks",
      {
        rasters: {},
        features: [point("lm-1", "landmark", [0, 1, 0]), point("lm-2", "landmark", [0, 0, 1])],
      },
      [lock],
      g,
    );
    const kept = out.features.find((x) => x.id === "lm-1")!;
    expect(featureAnchor(kept)).toEqual([1, 0, 0]);
    expect(kept.props.name).toBe("Old Tower");
    expect(out.features).toHaveLength(2);
  });
});

describe("stable ids", () => {
  it("featureId depends on seed, kind and place", () => {
    const p = normalise([1, 1, 0]);
    expect(featureId(1, "river", p)).toBe(featureId(1, "river", p));
    expect(featureId(2, "river", p)).not.toBe(featureId(1, "river", p));
    expect(featureId(1, "lake", p)).not.toBe(featureId(1, "river", p));
    expect(featureId(1, "river", normalise([1, 0, 1]))).not.toBe(featureId(1, "river", p));
  });

  it("matchFeatures keeps ids for features that moved a little, and reports the rest", () => {
    const prev = [
      point("a", "volcano", latLonToVec(0.2, 0.3)),
      point("b", "volcano", latLonToVec(-0.4, 1)),
      point("c", "lake", latLonToVec(0.2, 0.3)),
    ];
    const next = [
      point("x1", "volcano", latLonToVec(0.21, 0.31)), // moved a little: keeps "a"
      point("x2", "volcano", latLonToVec(1.2, -2)), // new
      point("x3", "lake", latLonToVec(0.2, 0.3)), // same place, other kind: matches "c" not "a"
    ];
    const r = matchFeatures(prev, next);
    expect(r.features.map((f) => f.id)).toEqual(["a", "x2", "c"]);
    expect(r.kept.sort()).toEqual(["a", "c"]);
    expect(r.added).toEqual(["x2"]);
    expect(r.removed).toEqual(["b"]);
  });

  it("matches each previous feature at most once, nearest first, and avoids id clashes", () => {
    const prev = [point("a", "k", latLonToVec(0, 0))];
    const next = [point("n1", "k", latLonToVec(0.04, 0)), point("n2", "k", latLonToVec(0.01, 0))];
    const r = matchFeatures(prev, next);
    expect(r.features.map((f) => f.id)).toEqual(["n1", "a"]);
    const clash = matchFeatures(
      [point("z", "k", latLonToVec(1, 1))],
      [point("z", "k", latLonToVec(-1, -1))],
    );
    expect(clash.features[0]!.id).not.toBe("z");
  });
});

describe("stable ids: features with an id of their own", () => {
  const fixed = (id: string, p: Vec3): Feature =>
    ({ ...point(id, "grazer", p), props: { idFixed: true } }) as Feature;

  it("keeps the id a stage gave them, wherever they lie, and never hands it to another feature", () => {
    const prev = [fixed("sp-1", latLonToVec(0, 0)), point("a", "volcano", latLonToVec(0.5, 0.5))];
    const next = [
      point("x1", "volcano", latLonToVec(0.5, 0.5)),
      fixed("sp-1", latLonToVec(1, 2)), // far from where it was: still sp-1
      fixed("sp-2", latLonToVec(0, 0)), // where sp-1 was: still sp-2, not sp-1
    ];
    const r = matchFeatures(prev, next);
    expect(r.features.map((f) => f.id)).toEqual(["a", "sp-1", "sp-2"]);
    expect(r.kept.sort()).toEqual(["a", "sp-1"]);
    expect(r.added).toEqual(["sp-2"]);
    expect(r.removed).toEqual([]);
  });
});

describe("History", () => {
  const w0 = defaultInputs(1);
  const set = (w: typeof w0, sea: number) =>
    updateInputs(w, (d) => {
      d.planet.seaLevelM = sea;
    });

  it("undoes and redoes", () => {
    const h = new History(w0);
    h.push(set(w0, 1), "sea 1");
    h.push(set(w0, 2), "sea 2");
    expect(h.current.planet.seaLevelM).toBe(2);
    expect(h.undo()!.planet.seaLevelM).toBe(1);
    expect(h.undo()!.planet.seaLevelM).toBe(0);
    expect(h.undo()).toBeNull();
    expect(h.canRedo).toBe(true);
    expect(h.redo()!.planet.seaLevelM).toBe(1);
    h.push(set(w0, 5), "new branch");
    expect(h.canRedo).toBe(false);
    expect(h.redo()).toBeNull();
  });

  it("coalesces a drag into one step and caps its length", () => {
    const h = new History(w0, 5);
    for (let i = 1; i <= 10; i++) h.apply("slide", (d) => void (d.planet.seaLevelM = i), "slider");
    expect(h.size).toBe(1);
    expect(h.undo()!.planet.seaLevelM).toBe(0);
    const g = new History(w0);
    for (let i = 1; i <= 100; i++) g.push(set(w0, i), `s${i}`);
    expect(g.size).toBe(60);
    let steps = 0;
    while (g.undo()) steps++;
    expect(steps).toBe(60);
    expect(g.current.planet.seaLevelM).toBe(40);
  });
});
