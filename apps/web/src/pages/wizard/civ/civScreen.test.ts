import { describe, expect, it } from "vitest";
import type { Feature, Vec3 } from "../../../wizard/index.ts";
import { civCompareLines } from "./compareText.ts";
import { hatchPeople, smoothRing } from "./draw.ts";
import { agoLong, agoShort } from "./years.ts";
import { featureDataOf, isSketch, isSketchKind } from "../features/useFeatures.ts";

const point = (id: string, kind: string, props: Record<string, unknown>, at: Vec3): Feature => ({
  id,
  kind,
  stage: "civilisations",
  geom: "point",
  position: at,
  props,
});

const run = (states: string[], settlements: Vec3[]): Feature[] => [
  ...states.map((name, i) =>
    point(`s${i}`, "state", { name, alive: true, index: i + 1 }, [0, 0, 1]),
  ),
  ...settlements.map((at, i) => point(`p${i}`, "settlement", { name: `P${i}`, size: "town" }, at)),
  point("e1", "event", { title: "A war", year: -50, importance: 3, type: "war" }, [1, 0, 0]),
];

describe("the compare of a re-run of Civilisations", () => {
  it("says which states were kept, gone and new, and the sizes of the history", () => {
    const lines = civCompareLines(
      run(["Vustarud", "Mai Empire"], [[0, 0, 1]]),
      run(
        ["Vustarud", "Tolpiore"],
        [
          [0, 0, 1],
          [0, 1, 0],
        ],
      ),
    )!;
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe("States now: 2 → 2. Kept: Vustarud. Gone: Mai Empire. New: Tolpiore.");
    expect(lines[1]).toBe("Peoples: 0 → 0. Settlements: 1 → 2 (1 in new places).");
    expect(lines[3]).toBe("History: 1 event → 1 event, 1 war → 1 war.");
  });
  it("has nothing to say when a world has no history", () => {
    expect(civCompareLines([], run(["A"], []))).toBeNull();
  });
});

describe("years and rings", () => {
  it("writes a year one way: 2,133 ya, Now", () => {
    expect(agoShort(-2133)).toBe("2,133 ya");
    expect(agoShort(0)).toBe("Now");
    expect(agoLong(-2133)).toBe("2,133 years ago");
  });
  it("cuts the corners of a ring and keeps it on the sphere", () => {
    const ring: Vec3[] = [
      [1, 0, 0],
      [0, 1, 0],
      [-1, 0, 0],
      [0, -1, 0],
    ];
    const out = smoothRing(ring);
    expect(out.length).toBe(ring.length * 4);
    for (const v of out) expect(Math.hypot(...v)).toBeCloseTo(1, 6);
  });
  it("hatches only where the mask has a colour", () => {
    const target = { width: 8, height: 1, data: new Uint8ClampedArray(8 * 4).fill(200) };
    const mask = { width: 8, height: 1, data: new Uint8ClampedArray(8 * 4) };
    for (let x = 4; x < 8; x++) {
      mask.data[x * 4] = 255;
      mask.data[x * 4 + 3] = 255;
    }
    hatchPeople(target, mask, 1);
    expect([...target.data.slice(0, 4)]).toEqual([200, 200, 200, 200]);
    expect(target.data[4 * 4 + 1]).toBeLessThan(200);
  });
});

describe("the sketch", () => {
  const frame = (n: number) => ({ n }) as never;
  it("is on only while the full size is pending behind a coarse frame", () => {
    expect(isSketch({ frame: frame(32), fullPending: true })).toBe(true);
    expect(isSketch({ frame: frame(96), fullPending: true })).toBe(false);
    expect(isSketch({ frame: frame(32), fullPending: false })).toBe(false);
    expect(isSketch({ frame: null, fullPending: true })).toBe(false);
  });
  it("leaves out the peoples, their history and the species, and keeps the rest", () => {
    for (const k of ["state", "settlement", "event", "flora", "predator"])
      expect(isSketchKind(k)).toBe(true);
    for (const k of ["peak", "lake", "range"]) expect(isSketchKind(k)).toBe(false);
    const features = [
      ...run(["A"], [[0, 0, 1]]),
      { ...point("k1", "peak", { heightM: 3000 }, [0, 1, 0]), stage: "landmarks" } as Feature,
    ];
    const inputs = { featureMeta: {}, userFeatures: [], locks: [], edits: [] };
    const sketch = featureDataOf(features, inputs, true);
    expect(sketch.rows.map((r) => r.kind)).toEqual(["peak"]);
    expect(featureDataOf(features, inputs, false).rows.length).toBeGreaterThan(1);
  });
});
