import type { Position } from "@frontier/geo";
import type { MapFeature, MapFile } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import { countAt, detailResult, mostOf, planDetail, posAt } from "./detail.ts";
import { type Drawn, pointKey } from "./reshape.ts";

const wiggle = (n: number, closed: boolean): Position[] =>
  Array.from({ length: n }, (_, i) => {
    if (!closed) return [i * 2, 10 + Math.sin(i) * 3];
    const a = (i / n) * Math.PI * 2;
    const r = 30 * (1 + 0.2 * Math.sin(5 * a));
    return [50 + r * Math.cos(a), 50 + r * Math.sin(a)];
  });
const base = { layer: "realms", entry: null, child: null };
const marsh = { ...base, id: "marsh", kind: "zone", label: "Marsh", points: wiggle(40, true) };
const river = {
  ...base,
  id: "river",
  kind: "path",
  label: "River",
  points: wiggle(30, false),
  stretches: [
    { kind: "tunnel", from: [20, 10 + Math.sin(10) * 3], to: [24, 10 + Math.sin(12) * 3] },
  ],
};
const brook = {
  ...base,
  id: "brook",
  kind: "path",
  label: "Brook",
  points: [
    [30, 40],
    [32, 10 + Math.sin(16) * 3],
  ],
  endOn: "river",
};
const mapOf = (features: unknown[]): MapFile =>
  ({
    version: 1,
    title: "Test",
    space: { kind: "flat", width: 100, height: 100, scale: null, unit: "km" },
    layers: [{ id: "realms", name: "Realms" }],
    features,
  }) as unknown as MapFile;
const drawnOf = (map: MapFile) =>
  new Map<string, Drawn>(map.features.map((f) => [f.id, { feature: f, shape: null }]));
const pointsOf = (map: MapFile, id: string) =>
  (map.features.find((f) => f.id === id) as MapFeature & { points: Position[] }).points;
const keep = { count: 0, mode: "keep" as const, rough: { far: 0.5, scale: 0.4, seed: "a" } };

describe("Detail (stage 61)", () => {
  const map = mapOf([marsh, river, brook]);

  it("plans the picked paths and zones, keeping joins and stretch corners", () => {
    const plan = planDetail(map, drawnOf(map), ["marsh", "river"], null)!;
    expect(plan.total).toBe(70);
    const r = plan.parts.find((p) => p.feature === "river")!;
    // The tunnel's two corners and the brook's join (the same corner as the tunnel's end is not):
    expect([...r.line.pinned!].sort((a, b) => a - b)).toEqual([10, 12, 16]);
    const thin = detailResult(plan, { ...keep, count: 20 });
    const pts = pointsOf(thin.map, "river");
    for (const i of [0, 10, 12, 16, 29]) expect(pts).toContainEqual(river.points[i]);
    expect(thin.count).toBe(pointsOf(thin.map, "marsh").length + pts.length);
  });

  it("measures how far the edge moves", () => {
    const plan = planDetail(map, drawnOf(map), ["marsh"], null)!;
    const r = detailResult(plan, { ...keep, count: 8 }, (p, a, b) => {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      return Math.abs(dy * (p[0] - a[0]) - dx * (p[1] - a[1])) / Math.hypot(dx, dy);
    });
    expect(r.drift).toBeGreaterThan(0.5);
    expect(pointsOf(r.map, "marsh")).toHaveLength(8);
  });

  it("changes nothing at the middle, unless Rough", () => {
    const plan = planDetail(map, drawnOf(map), ["marsh"], null)!;
    expect(detailResult(plan, { ...keep, count: 40 }).same).toBe(true);
    const rough = detailResult(plan, { ...keep, count: 40, mode: "rough" });
    expect(rough.same).toBe(false);
    expect(pointsOf(rough.map, "marsh")).toHaveLength(40);
    expect(pointsOf(rough.map, "marsh")).not.toEqual(marsh.points);
  });

  it("works on the stretch between the first and last picked points", () => {
    const picked = new Set(
      [5, 9, 20].map((index) => pointKey({ feature: "marsh", ring: 0, index })),
    );
    const plan = planDetail(map, drawnOf(map), [], picked)!;
    expect(plan.total).toBe(16);
    const r = detailResult(plan, { ...keep, count: 4 });
    const pts = pointsOf(r.map, "marsh");
    expect(pts).toHaveLength(40 - 12);
    expect(pts.slice(0, 6)).toEqual(marsh.points.slice(0, 6));
    expect(pts.slice(-19)).toEqual(marsh.points.slice(21));
    expect(r.picked!.size).toBe(4);
    expect(r.picked).toContain(pointKey({ feature: "marsh", ring: 0, index: 8 }));
  });

  it("maps the slider to counts and back", () => {
    const plan = planDetail(map, drawnOf(map), ["marsh"], null)!;
    const most = mostOf(plan);
    expect(most).toBe(320);
    expect(countAt(50, 40, 3, most)).toBe(40);
    expect(countAt(0, 40, 3, most)).toBe(3);
    expect(countAt(100, 40, 3, most)).toBe(320);
    for (const c of [3, 10, 40, 100, 320]) {
      expect(countAt(Math.round(posAt(c, 40, 3, most)), 40, 3, most)).toBeCloseTo(c, -1);
    }
  });
});
