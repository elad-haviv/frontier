import { describe, expect, it } from "vitest";
import {
  detailOf,
  hasInside,
  onScreenTest,
  outline,
  type Position,
  simplify,
  type Space,
  unitsPerPixel,
  zonePolygon,
} from "../src/index.js";

const sphere: Space = { kind: "sphere", radius: 6371, unit: "km" };
const flat: Space = { kind: "flat", width: 100, height: 100, scale: null, unit: "km" };

describe("simplify (stage 59)", () => {
  it("keeps the ends and the corners that matter", () => {
    const line: [number, number][] = [
      [0, 0],
      [1, 0.1],
      [2, -0.1],
      [3, 0],
      [3, 5],
    ];
    expect(simplify(line, 0.5)).toEqual([
      [0, 0],
      [3, 0],
      [3, 5],
    ]);
    expect(simplify(line, 0.01)).toBe(line);
  });

  it("copes with a long line and a closed ring", () => {
    const ring: [number, number][] = [];
    for (let i = 0; i <= 200_000; i++) {
      const a = (i / 200_000) * Math.PI * 2;
      ring.push([Math.cos(a) * 100, Math.sin(a) * 100]);
    }
    const few = simplify(ring, 0.5);
    expect(few.length).toBeLessThan(200);
    expect(few[0]).toEqual(ring[0]);
    expect(few[few.length - 1]).toEqual(ring[ring.length - 1]);
  });
});

describe("kept geometry (stage 59)", () => {
  const points: Position[] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];

  it("gives the same outline for the same points, and a new one for new points", () => {
    const a = outline(sphere, points, { curve: true, closed: true });
    expect(outline(sphere, points, { curve: true, closed: true })).toBe(a);
    expect(outline(sphere, points, { curve: false, closed: true })).not.toBe(a);
    expect(outline(flat, points, { curve: true, closed: true })).not.toBe(a);
    expect(outline(sphere, [...points], { curve: true, closed: true })).toEqual(a);
  });

  it("keeps a ring's inside and polygon", () => {
    const ring = outline(sphere, points, { curve: false, closed: true }).line;
    expect(hasInside(ring)).toBe(true);
    expect(zonePolygon(ring)).toBe(zonePolygon(ring));
    expect(
      hasInside([
        [0, 0],
        [1, 1],
        [0, 0],
      ]),
    ).toBe(false);
  });
});

describe("levels of detail and what is on screen (stage 59 B)", () => {
  const coast: Position[] = [];
  for (let i = 0; i <= 4000; i++) {
    const a = (i / 4000) * Math.PI * 2;
    coast.push([10 + Math.cos(a) * 5 + Math.sin(a * 40) * 0.01, 20 + Math.sin(a) * 5]);
  }

  it("simplifies to the band of the tolerance and keeps what it made", () => {
    const far = detailOf(coast, 0.05);
    expect(far.length).toBeLessThan(coast.length / 10);
    expect(detailOf(coast, 0.06)).toBe(far); // the same band
    expect(detailOf(coast, 0.2)).not.toBe(far);
    expect(detailOf(coast, 1e-9).length).toBe(coast.length);
    expect(detailOf(coast.slice(0, 5), 10)).toHaveLength(5);
  });

  it("finds the units of a pixel in each view", () => {
    expect(unitsPerPixel({ kind: "flat", x: 0, y: 0, k: 2 })).toBe(0.5);
    expect(unitsPerPixel({ kind: "plate", lon: 0, lat: 0, k: 4 })).toBe(0.25);
    expect(unitsPerPixel({ kind: "globe", lon: 0, lat: 0, k: 180 / Math.PI })).toBeCloseTo(1);
  });

  it("tells a line off a flat map's screen", () => {
    const test = onScreenTest({ kind: "flat", x: 500, y: 500, k: 1 }, 200, 100, 0)!;
    expect(
      test([
        [450, 480],
        [460, 490],
      ]),
    ).toBe(true);
    expect(
      test([
        [700, 480],
        [710, 490],
      ]),
    ).toBe(false);
    expect(
      test([
        [0, 500],
        [1000, 500],
      ]),
    ).toBe(true); // crosses the screen
  });

  it("tells a line on the far side of a globe, or beyond the part in view", () => {
    const whole = onScreenTest({ kind: "globe", lon: 0, lat: 0, k: 300 }, 1000, 800, 0)!;
    expect(
      whole([
        [10, 10],
        [12, 11],
      ]),
    ).toBe(true);
    expect(
      whole([
        [170, 0],
        [175, 5],
      ]),
    ).toBe(false);
    expect(
      whole([
        [80, 0],
        [100, 0],
      ]),
    ).toBe(true); // over the rim
    const close = onScreenTest({ kind: "globe", lon: 0, lat: 0, k: 20000 }, 1000, 800, 0)!;
    expect(
      close([
        [0.1, 0.1],
        [0.2, 0.2],
      ]),
    ).toBe(true);
    expect(
      close([
        [20, 0],
        [21, 0],
      ]),
    ).toBe(false);
    const flatGlobe = onScreenTest({ kind: "plate", lon: 179, lat: 0, k: 50 }, 1000, 800, 0)!;
    expect(
      flatGlobe([
        [-179, 0],
        [-178, 1],
      ]),
    ).toBe(true); // across the date line
    expect(
      flatGlobe([
        [0, 0],
        [1, 1],
      ]),
    ).toBe(false);
    expect(
      onScreenTest(
        { kind: "projected", projection: "robinson", rotate: [0, 0, 0], k: 100, x: 0, y: 0 },
        10,
        10,
        0,
      ),
    ).toBeNull();
  });
});
