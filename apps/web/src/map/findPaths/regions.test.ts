import { BIOME_KINDS } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import type { Px } from "../findAreas/contour.ts";
import { alongRing, regionsOf } from "./regions.ts";

/**
 * Suggest biomes' regions, traced once as arcs (stage 41): neighbours keep exactly the same
 * points along their border, three meet at one point, and a region beside a drawn zone takes the
 * zone's own points.
 */

const W = 40;
const H = 24;
const sand = BIOME_KINDS.indexOf("desert-sand");
const grass = BIOME_KINDS.indexOf("grassland");
const taiga = BIOME_KINDS.indexOf("taiga");

/** A grid of labels from a rule. */
function grid(rule: (x: number, y: number) => number): Uint8Array {
  const label = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) label[y * W + x] = rule(x, y);
  return label;
}
const keyOf = (p: Px) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
const shared = (a: Px[], b: Px[]) => {
  const inB = new Set(b.map(keyOf));
  return a.filter((p) => inB.has(keyOf(p)));
};

describe("regions traced as shared arcs", () => {
  // A border that wanders: x = 20 ± 3.
  const edge = (y: number) => 20 + Math.round(3 * Math.sin(y / 2.5));

  it("gives two neighbours exactly the same points along their border", () => {
    const label = grid((x, y) => (x < edge(y) ? sand : grass));
    const [a, b] = regionsOf(label, W, H, null, 10);
    // Every point of each near the border is in the other, the ends on the map's edge too.
    const border = (ring: Px[]) => ring.filter((p) => p[0] > 12 && p[0] < 28);
    expect(border(a!.ring).length).toBeGreaterThan(3);
    expect(shared(border(a!.ring), b!.ring)).toEqual(border(a!.ring));
    expect(shared(border(b!.ring), a!.ring)).toEqual(border(b!.ring));
    expect(border(a!.ring).map((p) => p[1])).toEqual(expect.arrayContaining([0, H]));
    // The border is simplified, not left cell by cell.
    expect(border(a!.ring).length).toBeLessThan(H);
  });

  it("meets three regions at one point, which each of them holds", () => {
    const label = grid((x, y) => (y < 12 ? (x < 20 ? sand : grass) : taiga));
    const rs = regionsOf(label, W, H, null, 10);
    expect(rs).toHaveLength(3);
    const [a, b, c] = rs.map((r) => r.ring);
    const all = shared(shared(a!, b!), c!);
    expect(all.map(keyOf)).toContain(keyOf([20, 12]));
    // Each pair shares its whole border too.
    const sandRing = rs.find((r) => r.kind === "desert-sand")!.ring;
    const grassRing = rs.find((r) => r.kind === "grassland")!.ring;
    expect(shared(sandRing, grassRing).map(keyOf)).toEqual(
      expect.arrayContaining([keyOf([20, 12]), keyOf([20, 0])]),
    );
  });

  it("keeps a region's outer ring and fills its holes", () => {
    const label = grid((x, y) => (x > 14 && x < 26 && y > 6 && y < 18 ? grass : sand));
    const rs = regionsOf(label, W, H, null, 10);
    const outer = rs.find((r) => r.kind === "desert-sand")!;
    const xs = outer.ring.map((p) => p[0]);
    expect(Math.min(...xs)).toBe(0);
    expect(Math.max(...xs)).toBe(W);
    const island = rs.find((r) => r.kind === "grassland")!;
    expect(Math.min(...island.ring.map((p) => p[0]))).toBeGreaterThan(14);
  });

  it("takes a drawn zone's own points along the stretch a region shares with it", () => {
    // A drawn zone over the west, its east side a line of odd points round x = 16.
    const side: Px[] = [];
    for (let y = 0; y <= H; y += 2) side.push([16 + 0.37 * Math.sin(y) + 0.013 * y, y]);
    const zone: Px[] = [[0, 0], ...side, [0, H]];
    const at = new Uint16Array(W * H);
    const inside = (x: number, y: number) => {
      // The cell's middle against the side's line.
      const k = Math.min(side.length - 2, Math.floor((y + 0.5) / 2));
      const [x0, y0] = side[k]!;
      const [x1, y1] = side[k + 1]!;
      return x + 0.5 < x0 + ((x1 - x0) * (y + 0.5 - y0)) / (y1 - y0);
    };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside(x, y)) at[y * W + x] = 1;
    const label = grid((x) => (x < 28 ? grass : sand));
    const rs = regionsOf(label, W, H, { at, rings: [zone] }, 10);
    const grassRing = rs.find((r) => r.kind === "grassland")!.ring;
    const along = side.filter((p) => p[1] > 0 && p[1] < H);
    // Every corner of the zone's side between the map's top and bottom is in the region's ring.
    expect(shared(along, grassRing).map(keyOf)).toEqual(along.map(keyOf));
    // And its neighbour to the east still shares its own border with it exactly.
    const sandRing = rs.find((r) => r.kind === "desert-sand")!.ring;
    expect(shared(sandRing, grassRing).length).toBeGreaterThanOrEqual(2);
  });
});

describe("alongRing", () => {
  const square: Px[] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];
  it("goes the way round that passes the point given", () => {
    expect(alongRing(square, [5, 0], [5, 10], [10, 5])).toEqual([
      [5, 0],
      [10, 0],
      [10, 10],
      [5, 10],
    ]);
    expect(alongRing(square, [5, 0], [5, 10], [0, 5])).toEqual([
      [5, 0],
      [0, 0],
      [0, 10],
      [5, 10],
    ]);
  });
  it("starts and ends on the ring, nearest the ends asked for", () => {
    expect(alongRing(square, [10.4, 2], [10.2, 8], [11, 5])).toEqual([
      [10, 2],
      [10, 8],
    ]);
  });
});
