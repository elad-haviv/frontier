import { describe, expect, it } from "vitest";
import { type Rect, dotBox, nameBox, pickSpot, quietAngle, rectsOverlap } from "./labelPlace.ts";

const bounds = { x: 0, y: 0, w: 100, h: 100 };

describe("name placement", () => {
  it("takes the first place that is clear", () => {
    const s = pickSpot(
      [
        [50, 20],
        [50, 40],
      ],
      6,
      4,
      [],
      bounds,
    );
    expect(s).toMatchObject({ x: 50, y: 20, crowded: false });
  });

  it("skips a place that touches something already there", () => {
    const s = pickSpot(
      [
        [50, 20],
        [50, 40],
      ],
      6,
      4,
      [dotBox(50, 18, 3)],
      bounds,
    )!;
    expect(s.y).toBe(40);
    expect(s.crowded).toBe(false);
  });

  it("skips a place outside the picture", () => {
    const s = pickSpot(
      [
        [1, 20],
        [50, 20],
      ],
      8,
      4,
      [],
      bounds,
    )!;
    expect(s.x).toBe(50);
  });

  it("when nothing is clear takes the place with the least overlap and says it is crowded", () => {
    const taken = [{ x: 0, y: 0, w: 100, h: 30 }];
    const s = pickSpot(
      [
        [50, 10],
        [50, 40],
      ],
      6,
      4,
      [{ x: 40, y: 30, w: 20, h: 20 }, ...taken],
      bounds,
    )!;
    expect(s.crowded).toBe(true);
  });

  it("returns nothing when no candidate is inside", () => {
    expect(pickSpot([[1, 1]], 30, 4, [], bounds)).toBeNull();
  });

  it("the names of two figures never share space once placed", () => {
    const placed: Rect[] = [];
    for (const x of [30, 32, 34]) {
      const spot = pickSpot(
        [
          [x, 20],
          [x, 30],
          [x, 40],
        ],
        8,
        4,
        placed,
        bounds,
      )!;
      placed.push(spot.box);
    }
    expect(rectsOverlap(placed[0]!, placed[1]!)).toBe(false);
    expect(rectsOverlap(placed[1]!, placed[2]!)).toBe(false);
    expect(nameBox(10, 10, 4, 4).w).toBeGreaterThan(0);
  });
});

describe("quiet angle", () => {
  it("avoids the crowded side of the ring and prefers the top on a tie", () => {
    expect(Math.sin(quietAngle([], 40, 20))).toBeCloseTo(-1, 6);
    const crowdedTop: [number, number][] = [];
    for (let x = -20; x <= 20; x += 2) crowdedTop.push([x, -40]);
    const a = quietAngle(crowdedTop, 40, 20);
    expect(Math.abs(40 * Math.sin(a) - -40)).toBeGreaterThan(3);
  });
});
