import { describe, expect, it } from "vitest";
import { initialView, keepOnMap, panBy, type ViewState } from "../src/view.js";
import type { Space } from "../src/space.js";

const space: Space = { kind: "flat", width: 1000, height: 500, scale: null, unit: "km" };

describe("keeping a flat map on the screen (F-46)", () => {
  it("leaves the opening view alone", () => {
    const v = initialView(space, 800, 600);
    expect(keepOnMap(v, space, 800, 600)).toBe(v);
  });

  it("lets an edge come in by at most a quarter of the screen when zoomed in", () => {
    const zoomed: ViewState = { kind: "flat", x: 500, y: 250, k: 4 };
    const far = keepOnMap(panBy(zoomed, 100_000, 100_000), space, 800, 600);
    // The left edge sits a quarter of the screen (200 px) in from the left; the top 150 px down.
    expect(far.kind === "flat" && (0 - far.x) * 4 + 400).toBeCloseTo(200);
    expect(far.kind === "flat" && (0 - far.y) * 4 + 300).toBeCloseTo(150);
    const other = keepOnMap(panBy(zoomed, -100_000, -100_000), space, 800, 600);
    expect(other.kind === "flat" && (1000 - other.x) * 4 + 400).toBeCloseTo(600);
  });

  it("keeps a small map wholly on the screen", () => {
    const small: ViewState = { kind: "flat", x: 500, y: 250, k: 0.2 };
    const v = keepOnMap(panBy(small, 10_000, 0), space, 800, 600);
    // The map is 200 px wide: its left edge can go no further right than 600 px.
    expect(v.kind === "flat" && (0 - v.x) * 0.2 + 400).toBeCloseTo(600);
  });

  it("does nothing to a globe", () => {
    const g: ViewState = { kind: "globe", lon: 10, lat: 20, k: 100 };
    expect(keepOnMap(g, { kind: "sphere", radius: null, unit: "km" }, 800, 600)).toBe(g);
  });
});
