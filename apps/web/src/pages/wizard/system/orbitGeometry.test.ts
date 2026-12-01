import { describe, expect, it } from "vitest";
import { defaultInputs } from "../../../wizard/index.ts";
import { addCompanion, deriveSources } from "../../../wizard/system/index.ts";
import {
  RADIUS,
  angleOfPoint,
  auOfRadius,
  binaryPositions,
  orbitPath,
  planetAt,
  pointAt,
  radiusOfAU,
  solveKepler,
  viewScale,
} from "./orbitGeometry.ts";

describe("Kepler", () => {
  it("solves the equation for round and eccentric orbits", () => {
    for (const e of [0, 0.3, 0.7, 0.95]) {
      for (const M of [-3, -1, 0, 0.5, 2, 3.1]) {
        const E = solveKepler(M, e);
        expect(E - e * Math.sin(E)).toBeCloseTo(M, 7);
      }
    }
  });

  it("a planet is at perihelion at phase 0 and at aphelion half a year later", () => {
    const p = { semiMajorAU: 1, eccentricity: 0.5, periapsisDeg: 0, phaseDeg: 0 };
    expect(planetAt(p, 1, 0).r).toBeCloseTo(0.5, 6);
    expect(planetAt(p, 1, 0.5).r).toBeCloseTo(1.5, 5);
    expect(planetAt(p, 1, 1).r).toBeCloseTo(0.5, 5);
    expect(planetAt({ ...p, periapsisDeg: 90 }, 1, 0).theta).toBeCloseTo(Math.PI / 2, 6);
  });
});

describe("belts in the view", () => {
  it("the view reaches the outermost belt, and is unchanged for a system without belts", () => {
    const w = defaultInputs(1, "x");
    const sys = structuredClone(w.system!);
    const plain = viewScale(sys, "scale").maxAU;
    sys.belts.push({
      id: "b1",
      name: "",
      innerAU: 20,
      outerAU: 30,
      density: 0.4,
      material: "icy",
      locked: false,
    });
    expect(viewScale(sys, "scale").maxAU).toBeGreaterThan(30);
    expect(plain).toBeLessThan(5);
  });
});

describe("the radial scales", () => {
  const w = defaultInputs(1, "x");
  it("to scale is linear, readable is the square root, and they invert", () => {
    const lin = viewScale(w.system!, "scale");
    const rd = viewScale(w.system!, "readable");
    expect(lin.power).toBe(1);
    expect(rd.power).toBeLessThanOrEqual(0.5);
    expect(radiusOfAU(lin.maxAU, lin)).toBeCloseTo(RADIUS, 6);
    expect(radiusOfAU(1, rd)).toBeGreaterThan(radiusOfAU(1, lin));
    for (const v of [lin, rd]) expect(auOfRadius(radiusOfAU(0.7, v), v)).toBeCloseTo(0.7, 6);
  });

  it("flattens for a red dwarf so its habitable zone is still visible", () => {
    const s = structuredClone(w.system!);
    s.star.massSolar = 0.15;
    const sources = deriveSources(s);
    const v = viewScale(s, "readable", sources);
    expect(radiusOfAU(sources.habitableZoneAU.inner, v)).toBeGreaterThan(12);
  });
});

describe("drawing", () => {
  const w = defaultInputs(1, "x");
  const v = viewScale(w.system!, "scale");
  it("an orbit path closes and has the star at a focus", () => {
    const d = orbitPath({ semiMajorAU: 1, eccentricity: 0.5, periapsisDeg: 0 }, v);
    expect(d.startsWith("M")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
    const [px] = pointAt(0.5, 0, v);
    const [ax] = pointAt(1.5, Math.PI, v);
    expect(px).toBeGreaterThan(0);
    expect(ax).toBeLessThan(0);
  });

  it("points and angles agree", () => {
    const [x, y] = pointAt(0.8, 1, v);
    expect(angleOfPoint(x, y)).toBeCloseTo(1, 6);
  });

  it("two close stars circle their middle, opposite each other", () => {
    const s = structuredClone(w.system!);
    addCompanion(s, { massSolar: 0.5, separationAU: 0.3 });
    const src = deriveSources(s);
    const b = binaryPositions(src, s.companion!, 0);
    expect(b.primary.r + b.secondary.r).toBeCloseTo(0.3, 6);
    expect(b.primary.r).toBeLessThan(b.secondary.r);
  });
});
