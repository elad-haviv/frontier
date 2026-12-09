import { describe, expect, it } from "vitest";
import { initialView, keepOnMap, panBy, spinBy, turnBy, type ViewState } from "../src/view.js";
import type { Space } from "../src/space.js";

const space: Space = { kind: "flat", width: 1000, height: 500, scale: null, unit: "km" };

describe("keeping a flat map on the screen (F-46)", () => {
  it("leaves the opening view alone", () => {
    const v = initialView(space, 800, 600);
    expect(keepOnMap(v, space, 800, 600)).toBe(v);
  });

  it("keeps the middle of the screen on the map when zoomed in", () => {
    const zoomed: ViewState = { kind: "flat", x: 500, y: 250, k: 4 };
    const far = keepOnMap(panBy(zoomed, 100_000, 100_000), space, 800, 600);
    // The map's top left corner is in the middle of the screen, and no further.
    expect(far).toEqual({ kind: "flat", x: 0, y: 0, k: 4 });
    const other = keepOnMap(panBy(zoomed, -100_000, -100_000), space, 800, 600);
    expect(other).toEqual({ kind: "flat", x: 1000, y: 500, k: 4 });
  });

  it("keeps a small map wholly on the screen", () => {
    const small: ViewState = { kind: "flat", x: 500, y: 250, k: 0.2 };
    const v = keepOnMap(panBy(small, 10_000, 0), space, 800, 600);
    // The map is 200 px wide: its left edge can go no further right than 600 px.
    expect(v.kind === "flat" && (0 - v.x) * 0.2 + 400).toBeCloseTo(600);
  });

  it("can still centre any place on the map", () => {
    const zoomed: ViewState = { kind: "flat", x: 3, y: 497, k: 8 };
    expect(keepOnMap(zoomed, space, 390, 600)).toBe(zoomed);
  });

  it("does nothing to a globe", () => {
    const g: ViewState = { kind: "globe", lon: 10, lat: 20, k: 100 };
    expect(keepOnMap(g, { kind: "sphere", radius: null, unit: "km" }, 800, 600)).toBe(g);
  });
});

describe("turning a projection by dragging (stage 51)", () => {
  const p: ViewState = {
    kind: "projected",
    projection: "equirectangular",
    rotate: [170, 80, 0],
    k: 100,
    x: 0,
    y: 0,
  };

  it("turns about the poles across, wrapping, and tilts up and down, within the poles", () => {
    const v = turnBy(p, 100 * (Math.PI / 9), -1000);
    expect(v.kind === "projected" && v.rotate[0]).toBeCloseTo(-170);
    expect(v.kind === "projected" && v.rotate[1]).toBe(90);
  });

  it("turns about the middle with Shift, and spins by a twist", () => {
    const v = turnBy(p, 100, 0, true);
    expect(v.kind === "projected" && v.rotate[2]).toBeCloseTo(40);
    expect(spinBy(v, 40)).toMatchObject({ rotate: [170, 80, 0] });
  });

  it("leaves other views alone", () => {
    const flat: ViewState = { kind: "flat", x: 1, y: 2, k: 3 };
    expect(turnBy(flat, 10, 10)).toBe(flat);
    expect(spinBy(flat, 10)).toBe(flat);
  });
});
