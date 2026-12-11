import { describe, expect, it } from "vitest";
import {
  hasInside,
  outline,
  type Position,
  simplify,
  type Space,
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
