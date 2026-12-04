import { describe, expect, it } from "vitest";
import {
  EARTH_RADIUS_KM,
  boxAround,
  centreOf,
  kmPerPixel,
  latSpanDeg,
  lonSpanDeg,
  placedWords,
  placementProblem,
  pointOnView,
  sizeKm,
  spotOnView,
  viewFor,
} from "./placement.ts";

describe("the size of a map from its scale bar", () => {
  it("is the typed length over the drawn length, in kilometres", () => {
    // A bar 100 px long across a 1000 px wide picture, said to be 200 km.
    expect(kmPerPixel([0.1, 0.5], [0.2, 0.5], 200, "km", 1000, 500)).toBeCloseTo(2, 6);
    // The same bar drawn slanted: 60 px across and 80 down is 100 px long.
    expect(kmPerPixel([0.1, 0.1], [0.16, 0.26], 200, "km", 1000, 500)).toBeCloseTo(2, 6);
    // Miles are converted.
    expect(kmPerPixel([0.1, 0.5], [0.2, 0.5], 100, "mi", 1000, 500)).toBeCloseTo(1.609344, 6);
  });

  it("is nothing for a bar that is a dot or a length that is not a positive number", () => {
    expect(kmPerPixel([0.5, 0.5], [0.5005, 0.5], 200, "km", 1000, 500)).toBeNull();
    expect(kmPerPixel([0.1, 0.5], [0.2, 0.5], 0, "km", 1000, 500)).toBeNull();
    expect(kmPerPixel([0.1, 0.5], [0.2, 0.5], Number.NaN, "km", 1000, 500)).toBeNull();
  });

  it("gives the picture's size on the ground", () => {
    expect(sizeKm(2, 1000, 500)).toEqual({ widthKm: 2000, heightKm: 1000 });
  });
});

describe("kilometres to degrees", () => {
  it("one degree of latitude is about 111 km on a planet the size of the Earth", () => {
    expect(latSpanDeg(111.19)).toBeCloseTo(1, 2);
  });
  it("a degree of longitude is shorter away from the equator", () => {
    expect(lonSpanDeg(111.19, 0)).toBeCloseTo(1, 2);
    expect(lonSpanDeg(111.19, 60)).toBeCloseTo(2, 2);
  });
  it("a smaller planet has more degrees to the kilometre", () => {
    expect(latSpanDeg(1000, EARTH_RADIUS_KM / 2)).toBeCloseTo(2 * latSpanDeg(1000), 6);
  });
});

describe("the box a part of the world makes", () => {
  it("is centred where it is put, with the size from the scale", () => {
    const p = boxAround({ lat: 20, lon: 10 }, 3000, 2000);
    expect(p.moved).toBe(false);
    expect(centreOf(p.box).lat).toBeCloseTo(20, 1);
    expect(centreOf(p.box).lon).toBeCloseTo(10, 1);
    expect(p.box.latMaxDeg - p.box.latMinDeg).toBeCloseTo(latSpanDeg(2000), 1);
    // The width is measured at the middle latitude.
    expect(p.box.lonMaxDeg - p.box.lonMinDeg).toBeCloseTo(lonSpanDeg(3000, 20), 1);
    expect(placementProblem(p)).toBeNull();
  });

  it("is wider in degrees nearer a pole for the same kilometres", () => {
    const eq = boxAround({ lat: 0, lon: 0 }, 3000, 1000).box;
    const high = boxAround({ lat: 65, lon: 0 }, 3000, 1000).box;
    expect(high.lonMaxDeg - high.lonMinDeg).toBeGreaterThan(2 * (eq.lonMaxDeg - eq.lonMinDeg));
  });

  it("is cut at a pole and pushed back inside the date line, and says so", () => {
    const north = boxAround({ lat: 88, lon: 0 }, 2000, 2000);
    expect(north.box.latMaxDeg).toBe(90);
    expect(north.moved).toBe(true);
    // Moved back, not cut: it keeps the height the scale says.
    expect(north.box.latMaxDeg - north.box.latMinDeg).toBeCloseTo(latSpanDeg(2000), 1);
    const south = boxAround({ lat: -89, lon: 0 }, 2000, 2000);
    expect(south.box.latMinDeg).toBe(-90);
    expect(south.box.latMaxDeg - south.box.latMinDeg).toBeCloseTo(latSpanDeg(2000), 1);
    const east = boxAround({ lat: 0, lon: 179 }, 3000, 1000);
    expect(east.box.lonMaxDeg).toBe(180);
    expect(east.box.lonMinDeg).toBeCloseTo(180 - lonSpanDeg(3000, 0), 1);
    expect(east.moved).toBe(true);
  });

  it("refuses a picture wider than the world", () => {
    const p = boxAround({ lat: 0, lon: 0 }, 50000, 1000);
    expect(p.wraps).toBe(true);
    expect(placementProblem(p)).toMatch(/wider than the whole world/);
  });

  it("refuses a picture taller than the world", () => {
    const p = boxAround({ lat: 0, lon: 0 }, 1000, 25000);
    expect(p.tooTall).toBe(true);
    expect(placementProblem(p)).toMatch(/taller than the whole world/);
  });

  it("is said in words", () => {
    expect(placedWords(3200, 1900, { lat: 20, lon: -10 })).toBe(
      "3,200 km across and 1,900 km tall, centred on 20°N 10°W.",
    );
  });
});

describe("the small world that zooms", () => {
  it("shows a window three times the box, in the world's own shape, inside the globe", () => {
    const box = boxAround({ lat: 20, lon: 10 }, 3000, 2000).box;
    const v = viewFor(box);
    const w = v.lonMaxDeg - v.lonMinDeg;
    expect(w).toBeGreaterThanOrEqual(3 * (box.lonMaxDeg - box.lonMinDeg) - 1e-6);
    expect(v.latMaxDeg - v.latMinDeg).toBeCloseTo(w / 2, 6);
    expect(v.lonMinDeg).toBeLessThanOrEqual(box.lonMinDeg);
    expect(v.lonMaxDeg).toBeGreaterThanOrEqual(box.lonMaxDeg);
    expect(v.latMinDeg).toBeGreaterThanOrEqual(-90);
    expect(v.latMaxDeg).toBeLessThanOrEqual(90);
  });

  it("zooms out to the whole world for a big part, and stays inside it near an edge", () => {
    const big = viewFor({ latMinDeg: -60, latMaxDeg: 60, lonMinDeg: -150, lonMaxDeg: 150 });
    expect(big).toEqual({ latMinDeg: -90, latMaxDeg: 90, lonMinDeg: -180, lonMaxDeg: 180 });
    const edge = viewFor({ latMinDeg: 80, latMaxDeg: 90, lonMinDeg: 170, lonMaxDeg: 180 });
    expect(edge.latMaxDeg).toBeLessThanOrEqual(90);
    expect(edge.lonMaxDeg).toBeLessThanOrEqual(180);
  });

  it("turns a spot on the small world into a point of the globe and back", () => {
    const view = { latMinDeg: 0, latMaxDeg: 45, lonMinDeg: -10, lonMaxDeg: 80 };
    const c = pointOnView(view, 0.5, 0.5);
    expect(c.lon).toBeCloseTo(35, 6);
    expect(c.lat).toBeCloseTo(22.5, 6);
    const s = spotOnView(view, c);
    expect(s.x).toBeCloseTo(0.5, 6);
    expect(s.y).toBeCloseTo(0.5, 6);
    expect(pointOnView(view, 0, 0)).toEqual({ lon: -10, lat: 45 });
  });
});
