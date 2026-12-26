import { describe, expect, it } from "vitest";
import { clampShift, moved, placeAt } from "./useDragOrder.ts";

// Three rows of 30 with a gap of 2, and a taller last one.
const boxes = [
  { top: 0, bottom: 30 },
  { top: 32, bottom: 62 },
  { top: 64, bottom: 94 },
  { top: 96, bottom: 156 },
];

describe("dragging a row", () => {
  it("lands where its edge passes another row's middle", () => {
    expect(placeAt(boxes, 0, 0)).toBe(0);
    expect(placeAt(boxes, 0, 15)).toBe(0);
    expect(placeAt(boxes, 0, 20)).toBe(1);
    expect(placeAt(boxes, 0, 126)).toBe(3);
    expect(placeAt(boxes, 2, -20)).toBe(1);
    expect(placeAt(boxes, 3, -96)).toBe(0);
  });

  it("stays inside the list", () => {
    expect(clampShift(boxes, 1, -500)).toBe(-32);
    expect(clampShift(boxes, 1, 500)).toBe(94);
    expect(clampShift(boxes, 1, 10)).toBe(10);
  });

  it("moves one item and keeps the rest in order", () => {
    expect(moved(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moved(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
  });
});
