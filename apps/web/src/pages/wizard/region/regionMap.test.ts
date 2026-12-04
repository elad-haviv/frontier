import { describe, expect, it } from "vitest";
import { MUST_NAME_RANK, hamletRank, hamletShare, placeName, roadScale } from "./RegionMap.tsx";

describe("a region zoomed out is calmer: fewer dots, slimmer roads", () => {
  it("draws a share of the unnamed dots that grows with the zoom, to all of them at a province", () => {
    // A realm (1,000 km over about 700 px) is 0.7 px to the km; a province 3.5; a town 20.
    const realm = hamletShare(0.7);
    const kingdom = hamletShare(1.4);
    expect(realm).toBeLessThan(0.15);
    expect(kingdom).toBeGreaterThan(realm);
    expect(hamletShare(3.5)).toBe(1);
    expect(hamletShare(20)).toBe(1);
    expect(hamletShare(0.01)).toBeGreaterThan(0);
  });

  it("shows the same dots each time, and zooming in only adds dots", () => {
    const n = 5000;
    const at = (share: number) => {
      const s = new Set<number>();
      for (let i = 0; i < n; i++) if (hamletRank(i) < share) s.add(i);
      return s;
    };
    const few = at(hamletShare(0.7));
    const more = at(hamletShare(1.5));
    for (const i of few) expect(more.has(i)).toBe(true);
    // About the share asked for, and spread, not the first ones in the list.
    expect(few.size / n).toBeGreaterThan(hamletShare(0.7) * 0.8);
    expect(few.size / n).toBeLessThan(hamletShare(0.7) * 1.2);
    expect([...few].some((i) => i > n / 2)).toBe(true);
    // A realm draws an order of magnitude fewer dots than a province would.
    expect(few.size).toBeLessThan(n / 6);
  });

  it("draws roads slimmer zoomed out, and full width zoomed in", () => {
    expect(roadScale(0.7)).toBeLessThan(roadScale(1.5));
    expect(roadScale(5)).toBe(1);
    expect(roadScale(0.1)).toBeGreaterThanOrEqual(0.6);
  });
});

describe("a place's name is never written over a mark", () => {
  const overlaps = (
    a: { x: number; y: number; w: number; h: number },
    b: { x: number; y: number; w: number; h: number },
  ) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const mark = (x: number, y: number, r = 4) => ({ x: x - r, y: y - r, w: 2 * r, h: 2 * r });

  it("goes to the right of its own place when that is clear", () => {
    const at = placeName({ x: 100, y: 100, r: 4, w: 60, h: 14 }, [], [mark(100, 100)]);
    expect(at).toEqual({ x: 107, y: 93 });
  });

  it("moves to the left, above or below when a neighbour's mark is on the right", () => {
    const marks = [mark(100, 100), mark(120, 102)];
    const at = placeName({ x: 100, y: 100, r: 4, w: 60, h: 14 }, [], marks)!;
    expect(at).not.toBeNull();
    const box = { ...at, w: 60, h: 14 };
    for (const m of marks.slice(1)) expect(overlaps(box, m)).toBe(false);
    expect(at.x).not.toBe(107);
  });

  it("is left out when there is no room anywhere, but the picked place is always written", () => {
    const wall = [{ x: 0, y: 0, w: 400, h: 400 }];
    const own = { x: 100, y: 100, r: 4, w: 60, h: 14 };
    expect(placeName(own, wall, [])).toBeNull();
    expect(placeName({ ...own, must: true }, wall, [])).toEqual({ x: 107, y: 93 });
  });

  it("writes a capital's name even when marks of lesser places lie on every side, and still dodges marks of equals", () => {
    const own = { x: 100, y: 100, r: 5.5, w: 60, h: 14, rank: 0 };
    // A ring of hamlet marks (rank 5) all round: the capital's name ignores them.
    const hamlets = [];
    for (let a = 0; a < 360; a += 20) {
      const x = 100 + 40 * Math.cos((a * Math.PI) / 180);
      const y = 100 + 20 * Math.sin((a * Math.PI) / 180);
      hamlets.push({ ...mark(x, y, 3), rank: 5 });
    }
    expect(placeName({ ...own, must: true }, [], hamlets)).toEqual({ x: 108.5, y: 93 });
    // Without `must`, a lesser place does give way to them: no free side, so no name.
    expect(placeName({ ...own, rank: 5 }, [], hamlets)).toBeNull();
    // An equal (another capital) on the right sends the name to another side; a city would not.
    const city = [{ ...mark(125, 100, 6), rank: 0 }];
    const at = placeName({ ...own, must: true }, [], city)!;
    expect(overlaps({ ...at, w: 60, h: 14 }, city[0]!)).toBe(false);
  });

  it("has the capital and the cities as the places that are always named", () => {
    expect(MUST_NAME_RANK).toBe(1);
  });

  it("keeps clear of names already written", () => {
    const written = [{ x: 107, y: 93, w: 60, h: 14 }];
    const at = placeName({ x: 100, y: 100, r: 4, w: 60, h: 14 }, written, [mark(100, 100)])!;
    expect(overlaps({ ...at, w: 60, h: 14 }, written[0]!)).toBe(false);
  });
});
