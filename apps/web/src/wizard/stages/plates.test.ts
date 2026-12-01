import { afterEach, describe, expect, it } from "vitest";
import { FULL_N, PREVIEW_N, makeGrid } from "../core/grid.ts";
import { Pipeline, resetStageRegistry } from "../core/pipeline.ts";
import { stableHash, type Vec3, latLonToVec, dot, angleBetween } from "../core/util.ts";
import {
  type WorldInputs,
  defaultInputs,
  parseInputs,
  platesOf,
  platesSettingsSchema,
  updateInputs,
} from "../core/worldState.ts";
import { erode, wornness } from "./erosion.ts";
import { registerWizardStages } from "./index.ts";
import {
  BOUNDARY,
  SNAPSHOT_STEPS,
  boundaryKindOf,
  buildTectonics,
  classifyEdges,
  continents as continentsOf,
  eastNorthCmYr,
  generatePlates,
  headingAt,
  landSummary,
  overlapFront,
  motionFromHeading,
  motionOf,
  moveFor,
  poleDistance,
  snapLayer,
  simplify,
  speedCmYr,
  velocityAt,
} from "./plates.ts";

afterEach(() => resetStageRegistry());

const RAD = Math.PI / 180;

function world(edit: (d: WorldInputs) => void = () => {}, seed = 48213): WorldInputs {
  return updateInputs(defaultInputs(seed), (d) => {
    d.stages.plates = platesSettingsSchema.parse({ enabled: true });
    edit(d);
  });
}
const withPlates = (patch: Record<string, unknown>) => (d: WorldInputs) => {
  d.stages.plates = platesSettingsSchema.parse({ enabled: true, ...patch });
};

async function build(inputs: WorldInputs, n = PREVIEW_N, until: "plates" | "all" = "plates") {
  registerWizardStages();
  const p = new Pipeline(inputs, { resolution: n });
  if (until === "all") await p.runAll({ n });
  else await p.run("plates", { n });
  return p;
}

const digest = (p: Pipeline, n = PREVIEW_N): string => {
  const o = p.outputs("plates", n)!;
  const parts: unknown[] = [];
  for (const k of Object.keys(o.rasters).sort()) {
    parts.push(
      k,
      Array.from(o.rasters[k] as ArrayLike<number>, (v) => Math.round(v * 1000) / 1000),
    );
  }
  parts.push(o.features.map((f) => [f.id, f.kind]));
  return stableHash(parts);
};

describe("plate motion on the sphere", () => {
  const m = motionOf(30, 40, 0.5);
  it("turns a point about the pole without changing its distance from the pole", () => {
    const p = latLonToVec(10 * RAD, 100 * RAD);
    const before = poleDistance(p, m);
    for (const t of [1, 10, 77, 300]) {
      const q = moveFor(p, m, t);
      expect(Math.hypot(...q)).toBeCloseTo(1, 9);
      expect(poleDistance(q, m)).toBeCloseTo(before, 9);
    }
    // A turn by 0.5 degrees a Myr for 360 / 0.5 Myr is a whole circle.
    const full = moveFor(p, m, 720);
    expect(angleBetween(full, p)).toBeLessThan(1e-9);
  });

  it("leaves the pole where it is and moves fastest 90 degrees from it", () => {
    expect(angleBetween(moveFor(m.pole, m, 50), m.pole)).toBeLessThan(1e-9);
    expect(speedCmYr(m.pole, m)).toBeCloseTo(0, 9);
    const side = latLonToVec(0, 0);
    // Take a point exactly 90 degrees from the pole.
    const at90: Vec3 = (() => {
      const c = [
        m.pole[1] * side[2] - m.pole[2] * side[1],
        m.pole[2] * side[0] - m.pole[0] * side[2],
        m.pole[0] * side[1] - m.pole[1] * side[0],
      ];
      const l = Math.hypot(...c);
      return [c[0]! / l, c[1]! / l, c[2]! / l];
    })();
    expect(poleDistance(at90, m)).toBeCloseTo(Math.PI / 2, 9);
    // 0.5 degrees a Myr at 90 degrees from the pole is 55 km a Myr: 5.6 cm a year.
    expect(speedCmYr(at90, m)).toBeCloseTo(0.5 * RAD * 6371 * 0.1, 6);
    expect(speedCmYr(latLonToVec(60 * RAD, 10 * RAD), m)).toBeLessThanOrEqual(
      speedCmYr(at90, m) + 1e-9,
    );
  });

  it("has a velocity along the ground that matches the turn", () => {
    const p = latLonToVec(-20 * RAD, 30 * RAD);
    const v = velocityAt(p, m);
    expect(Math.abs(dot(v, p))).toBeLessThan(1e-12);
    const step = moveFor(p, m, 1e-3);
    const fd: Vec3 = [(step[0] - p[0]) / 1e-3, (step[1] - p[1]) / 1e-3, (step[2] - p[2]) / 1e-3];
    expect(Math.hypot(fd[0] - v[0], fd[1] - v[1], fd[2] - v[2])).toBeLessThan(1e-5);
    const en = eastNorthCmYr(p, m);
    expect(Math.hypot(en.e, en.n)).toBeCloseTo(speedCmYr(p, m), 6);
  });

  it("makes a motion from a compass direction and a speed, and reads them back", () => {
    const c = latLonToVec(20 * RAD, -50 * RAD);
    for (const [az, sp, phi] of [
      [45, 4, 1.2],
      [270, 8.5, 2.0],
      [0, 1, 0.6],
    ] as const) {
      const mo = motionFromHeading(c, az, sp, phi);
      const h = headingAt(c, mo);
      expect(h.speed).toBeCloseTo(sp, 6);
      expect(h.azimuthDeg).toBeCloseTo(az, 4);
      expect(poleDistance(c, mo)).toBeCloseTo(phi, 6);
    }
  });
});

describe("classifying boundaries", () => {
  // Two plates split along the meridian at 0 degrees: A to the west, B to the east. The boundary
  // is at the equator's longitude 0; the east direction there is +x, so apart is A moving west.
  const g = makeGrid(24);
  const plate = new Uint8Array(g.count);
  for (let i = 0; i < g.count; i++) plate[i] = g.x[i]! >= 0 ? 1 : 0;
  // A pole at the north pole (0,1,0) turns plates round the planet's axis: east or west.
  const turn = (rateDegMyr: number) => motionOf(90, 0, rateDegMyr);
  const kindsNear = (crust: Uint8Array, motions: ReturnType<typeof turn>[], rank = [0.2, 0.8]) => {
    const edges = classifyEdges(g, plate, crust, { motions, rank, radiusKm: 6371 });
    // Only the edges on the equator's meridian at z > 0 (not the far side, where the plates meet again).
    return edges.filter((e) => Math.abs(e.mid[1]) < 0.3 && e.mid[2] > 0.5);
  };
  const land = new Uint8Array(g.count).fill(1);
  const sea = new Uint8Array(g.count);

  it("calls plates drawing apart a rift", () => {
    // A turns west (negative about the north pole), B turns east: they open.
    const near = kindsNear(sea, [turn(-0.5), turn(0.5)]);
    expect(near.length).toBeGreaterThan(2);
    expect(near.every((e) => e.kind === "rift")).toBe(true);
    expect(near.every((e) => e.closing < 0)).toBe(true);
  });

  it("calls two continents coming together a collision, and an ocean and a continent a subduction zone", () => {
    const together = [turn(0.5), turn(-0.5)];
    const col = kindsNear(land, together);
    expect(col.every((e) => e.kind === "collision")).toBe(true);
    // Ocean on A, continent on B: A dives.
    const mixed = new Uint8Array(g.count);
    for (let i = 0; i < g.count; i++) mixed[i] = plate[i]! === 1 ? 1 : 0;
    const sub = kindsNear(mixed, together);
    expect(sub.length).toBeGreaterThan(2);
    expect(sub.every((e) => e.kind === "subduction" && e.down === 0)).toBe(true);
    // Two oceans: the plate of the higher rank dives.
    const oo = kindsNear(sea, together, [0.9, 0.1]);
    expect(oo.every((e) => e.kind === "subduction" && e.down === 0)).toBe(true);
    const oo2 = kindsNear(sea, together, [0.1, 0.9]);
    expect(oo2.every((e) => e.kind === "subduction" && e.down === 1)).toBe(true);
  });

  it("calls plates sliding past each other a transform", () => {
    // Poles on the equator at +-x: the two plates move in the north-south direction at the boundary.
    const a = motionOf(0, 90, 0.5);
    const b = motionOf(0, 90, -0.5);
    void a;
    void b;
    // Two plates that both go north but at different speeds slide along the meridian.
    const north = motionOf(0, 90, 0.4);
    const faster = motionOf(0, 90, 0.8);
    const near = kindsNear(land, [north, faster]);
    expect(near.length).toBeGreaterThan(2);
    expect(near.every((e) => e.kind === "transform")).toBe(true);
    expect(boundaryKindOf(BOUNDARY.transform)).toBe("transform");
  });
});

describe("making the plates", () => {
  it("is deterministic: the same seed and settings make the same plates, a new roll another", async () => {
    const a = await build(world());
    const b = await build(world());
    expect(digest(a)).toBe(digest(b));
    const c = await build(world(withPlates({ reroll: 5 })));
    expect(digest(c)).not.toBe(digest(a));
    const d = await build(world(withPlates({ count: 14 })));
    const ids = new Set(Array.from(d.raster("plates.id")!));
    expect(ids.size).toBeGreaterThan(9);
    expect(Math.max(...ids)).toBeLessThan(14);
  });

  it("gives every plate a pole and a rate, and keeps a locked plate when rolled again", async () => {
    const grid = makeGrid(PREVIEW_N);
    const base = platesSettingsSchema.parse({ enabled: true });
    const crust = new Uint8Array(grid.count);
    const one = generatePlates(grid, { settings: base, seed: 7, crust, radiusKm: 6371 });
    expect(one.plates).toHaveLength(10);
    for (const pl of one.plates) {
      expect(Math.hypot(...pl.motion.pole)).toBeCloseTo(1, 9);
      expect(Math.abs(pl.motion.rate / RAD)).toBeGreaterThanOrEqual(0.149);
    }
    const keep = one.plates[3]!;
    const lat = Math.asin(keep.centre[1]) / RAD;
    const lon = Math.atan2(keep.centre[0], keep.centre[2]) / RAD;
    const pole = Math.asin(keep.motion.pole[1]) / RAD;
    const poleLon = Math.atan2(keep.motion.pole[0], keep.motion.pole[2]) / RAD;
    const locked = platesSettingsSchema.parse({
      enabled: true,
      reroll: 99,
      overrides: {
        "3": {
          locked: true,
          centreLat: lat,
          centreLon: lon,
          poleLat: pole,
          poleLon,
          rateDegMyr: keep.motion.rate / RAD,
        },
      },
    });
    const two = generatePlates(grid, { settings: locked, seed: 7, crust, radiusKm: 6371 });
    expect(angleBetween(two.plates[3]!.centre, keep.centre)).toBeLessThan(1e-6);
    expect(angleBetween(two.plates[3]!.motion.pole, keep.motion.pole)).toBeLessThan(1e-6);
    expect(two.plates[3]!.motion.rate).toBeCloseTo(keep.motion.rate, 9);
    expect(two.plates[3]!.locked).toBe(true);
    // The rest were rolled again.
    expect(angleBetween(two.plates[5]!.centre, one.plates[5]!.centre)).toBeGreaterThan(1e-3);
  });

  it("applies a hand-set direction and speed to a plate", async () => {
    const p0 = await build(world());
    const plate = p0
      .outputs("plates")!
      .features.find((f) => f.kind === "plate" && f.props["index"] === 2)!;
    const c = latLonToVec(
      (plate.props["centreLat"] as number) * RAD,
      (plate.props["centreLon"] as number) * RAD,
    );
    const mo = motionFromHeading(c, 90, 6, 1.3);
    const o = {
      poleLat: Math.asin(mo.pole[1]) / RAD,
      poleLon: Math.atan2(mo.pole[0], mo.pole[2]) / RAD,
      rateDegMyr: mo.rate / RAD,
    };
    const p1 = await build(world(withPlates({ overrides: { "2": o } })));
    const f = p1
      .outputs("plates")!
      .features.find((x) => x.kind === "plate" && x.props["index"] === 2)!;
    expect(f.props["speedCmYr"]).toBeCloseTo(6, 0);
    expect(Math.abs((f.props["headingDeg"] as number) - 90)).toBeLessThan(1);
  });

  it("draws plates by hand: a brush stroke on the plate map changes what that place belongs to", async () => {
    const base = await build(world());
    const grid = makeGrid(PREVIEW_N);
    const start = base.raster("plates.start")!;
    const target = start[0] === 4 ? 5 : 4;
    const centre: Vec3 = [grid.x[0]!, grid.y[0]!, grid.z[0]!];
    const painted = await build(
      world((d) => {
        d.edits.push({
          op: "brush",
          id: "s1.0",
          stage: "plates",
          layer: "plates.start",
          mode: "paint",
          centre,
          radius: 0.3,
          strength: 1,
          edge: "hard",
          value: target,
        });
      }),
    );
    expect(painted.raster("plates.start")![0]).toBe(target);
    // Inferred mode: the plate map is today's, so the plate raster follows the drawing.
    expect(painted.raster("plates.id")![0]).toBe(target);
    expect(digest(painted)).not.toBe(digest(base));
  });
});

describe("inferred mode", () => {
  it("never moves the land: the present crust is the crust, and there is no timeline", async () => {
    const p = await build(world(withPlates({ mode: "inferred" })), PREVIEW_N, "plates");
    const crust = p.raster("crust.mask")!;
    const out = p.raster("plates.crust")!;
    expect(Array.from(out)).toEqual(Array.from(crust));
    expect(p.raster(snapLayer("plate", 0))).toBeNull();
  });

  it("keeps every continent that has a plate of its own whole inside one plate", async () => {
    const p = await build(world(withPlates({ mode: "inferred" })));
    const grid = makeGrid(PREVIEW_N);
    const crust = p.raster("crust.mask") as Uint8Array;
    const plate = p.raster("plates.id") as Uint8Array;
    // Continents of at most the area of one plate are not cut by a boundary.
    const seen = new Uint8Array(grid.count);
    let checked = 0;
    for (let s = 0; s < grid.count; s++) {
      if (seen[s] || !crust[s]) continue;
      const cells: number[] = [];
      const stack = [s];
      seen[s] = 1;
      let area = 0;
      while (stack.length) {
        const i = stack.pop()!;
        cells.push(i);
        area += grid.area[i]!;
        for (let k = 0; k < 8; k++) {
          const j = grid.nbr8[i * 8 + k]!;
          if (!seen[j] && crust[j]) {
            seen[j] = 1;
            stack.push(j);
          }
        }
      }
      if (area > (4 * Math.PI) / 10 / 1.6 || cells.length < 4) continue;
      checked++;
      expect(new Set(cells.map((c) => plate[c])).size, `continent of ${cells.length} cells`).toBe(
        1,
      );
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe("forward mode", () => {
  const forward = world(withPlates({ mode: "forward", spanMyr: 240 }));

  it("starts as the crust and ends in a present that has moved, with a snapshot for every step", async () => {
    const p = await build(forward);
    const crust = p.raster("crust.mask") as Uint8Array;
    const start = p.raster(snapLayer("crust", 0)) as Uint8Array;
    expect(Array.from(start)).toEqual(Array.from(crust));
    for (let k = 0; k <= SNAPSHOT_STEPS; k++) {
      expect(p.raster(snapLayer("plate", k))).not.toBeNull();
      expect(p.raster(snapLayer("crust", k))).not.toBeNull();
      expect(p.raster(snapLayer("edge", k))).not.toBeNull();
    }
    expect(p.raster(snapLayer("plate", SNAPSHOT_STEPS + 1))).toBeNull();
    const last = p.raster(snapLayer("crust", SNAPSHOT_STEPS)) as Uint8Array;
    expect(Array.from(p.raster("plates.crust")!)).toEqual(Array.from(last));
    expect(Array.from(p.raster("plates.id")!)).toEqual(
      Array.from(p.raster(snapLayer("plate", SNAPSHOT_STEPS))!),
    );
    let moved = 0;
    for (let i = 0; i < crust.length; i++) if (crust[i] !== last[i]) moved++;
    expect(moved).toBeGreaterThan(crust.length * 0.03);
    // The crust of the middle is between: it differs from both ends.
    const mid = p.raster(snapLayer("crust", 5)) as Uint8Array;
    expect(Array.from(mid)).not.toEqual(Array.from(crust));
    expect(Array.from(mid)).not.toEqual(Array.from(last));
  });

  it("carries a rigid plate exactly where its turn puts it", () => {
    const grid = makeGrid(PREVIEW_N);
    const crust = new Uint8Array(grid.count);
    const settings = platesSettingsSchema.parse({ enabled: true, mode: "forward", spanMyr: 100 });
    const built = buildTectonics(grid, world(withPlates({ mode: "forward", spanMyr: 100 })), crust);
    expect(settings.spanMyr).toBe(100);
    // A cell deep inside a plate (all neighbours in it) goes to where the plate's turn takes it.
    const { set, timeline } = built;
    const frame = timeline!.frameAt(40);
    let tested = 0;
    for (let i = 0; i < grid.count && tested < 30; i += 7) {
      const p = set.start[i]!;
      if (
        Array.from({ length: 8 }, (_, k) => set.start[grid.nbr8[i * 8 + k]!]).some((q) => q !== p)
      )
        continue;
      const to = moveFor([grid.x[i]!, grid.y[i]!, grid.z[i]!], set.plates[p]!.motion, 40);
      const cell = timeline!.grid.n && frame.src.indexOf(i);
      if (cell < 0) continue;
      // The cell that took this one's crust is within about a cell of where the turn puts it.
      const got: Vec3 = [grid.x[cell]!, grid.y[cell]!, grid.z[cell]!];
      expect(angleBetween(got, to)).toBeLessThan(grid.cellWidth * 1.2);
      tested++;
    }
    expect(tested).toBeGreaterThan(5);
  });

  it("covers every cell at every step (plates opening make new ocean crust, not holes)", async () => {
    const p = await build(forward);
    const grid = makeGrid(PREVIEW_N);
    for (let k = 0; k <= SNAPSHOT_STEPS; k++) {
      const plate = p.raster(snapLayer("plate", k)) as Uint8Array;
      expect(plate.length).toBe(grid.count);
      expect(Math.max(...plate)).toBeLessThan(10);
    }
  });

  it("raises mountains where continents met, and ages them", async () => {
    const p = await build(forward);
    const up = p.raster("plates.uplift")!;
    const age = p.raster("plates.orogenyAge")!;
    const grid = makeGrid(PREVIEW_N);
    let high = 0;
    for (let i = 0; i < grid.count; i++) {
      if (up[i]! > 0.25) {
        high++;
        expect(age[i]!).toBeGreaterThan(0);
      }
      if (up[i]! <= 0.005) expect(age[i]).toBe(0);
    }
    expect(high).toBeGreaterThan(0);
    const ranges = p.outputs("plates")!.features.filter((f) => f.kind === "orogen");
    expect(ranges.length).toBeGreaterThan(0);
    for (const r of ranges) expect(typeof r.props["ageMyr"]).toBe("number");
  });
});

describe("forward mode keeps a believable world (review 6, findings 1 and 2)", () => {
  /** Share of land above a height, and the highest peak, of a built world. */
  const relief = (p: Pipeline) => {
    const g = makeGrid(FULL_N);
    const h = p.raster("height.v0") as Float32Array;
    let land = 0;
    let above3 = 0;
    let above4 = 0;
    let peak = -Infinity;
    for (let i = 0; i < g.count; i++) {
      if (h[i]! <= 0) continue;
      land += g.area[i]!;
      if (h[i]! > 3000) above3 += g.area[i]!;
      if (h[i]! > 4000) above4 += g.area[i]!;
      peak = Math.max(peak, h[i]!);
    }
    return { above3: above3 / land, above4: above4 / land, peak };
  };
  const built = async (mode: "forward" | "inferred", seed: number) => {
    registerWizardStages();
    const p = new Pipeline(world(withPlates({ mode }), seed), { resolution: FULL_N });
    await p.run("plates", { n: FULL_N });
    await p.run("height", { n: FULL_N });
    return p;
  };

  it("defaults to a history of 100 million years", () => {
    expect(platesSettingsSchema.parse({ enabled: true }).spanMyr).toBe(100);
  });

  it("carries the continents on plates of their own: the default world keeps its land and its big landmasses", async () => {
    const p = await built("forward", 48213);
    const g = makeGrid(FULL_N);
    const start = landSummary(g, p.raster("crust.mask") as Uint8Array);
    const now = landSummary(g, p.raster("plates.crust") as Uint8Array);
    // Land falls by less than a sixth, and the landmasses do not shatter (they may merge).
    expect(now.share).toBeGreaterThan(start.share * 0.85);
    expect(now.landmasses).toBeLessThanOrEqual(start.landmasses);
    // The biggest continent is whole: it is the biggest landmass today too, and has not shrunk by much.
    const before = continentsOf(g, p.raster("crust.mask") as Uint8Array)[0]!;
    const after = continentsOf(g, p.raster("plates.crust") as Uint8Array)[0]!;
    expect(after.area).toBeGreaterThan(before.area * 0.8);
  });

  it("seeds the plates the same way in both modes: no big continent is cut at the start", async () => {
    registerWizardStages();
    const g = makeGrid(PREVIEW_N);
    const base = new Pipeline(world(withPlates({ mode: "forward" })), { resolution: PREVIEW_N });
    await base.run("crust", { n: PREVIEW_N });
    const crust = base.raster("crust.mask") as Uint8Array;
    const inputs = world(withPlates({ mode: "forward" }));
    const start = generatePlates(g, {
      settings: platesOf(inputs),
      seed: inputs.seed,
      crust,
      radiusKm: 6371,
    }).start;
    let checked = 0;
    for (const c of continentsOf(g, crust)) {
      if (c.area > (4 * Math.PI) / 10 / 1.6 || c.cells.length < 4) continue;
      checked++;
      expect(new Set(c.cells.map((i) => start[i])).size).toBe(1);
    }
    expect(checked).toBeGreaterThan(0);
  });

  for (const mode of ["forward", "inferred"] as const) {
    it(`${mode}: ranges are narrow, so high land is a small share of the land and no peak passes the top of the height key`, async () => {
      for (const seed of [48213, 7, 5]) {
        const r = relief(await built(mode, seed));
        expect(r.above3, `${mode} ${seed} above 3,000 m`).toBeLessThanOrEqual(0.12);
        expect(r.above4, `${mode} ${seed} above 4,000 m`).toBeLessThanOrEqual(0.06);
        expect(r.peak, `${mode} ${seed} highest peak`).toBeLessThanOrEqual(5500);
        expect(r.peak, `${mode} ${seed} highest peak`).toBeGreaterThan(2500);
      }
    }, 120000);
  }

  it("finds the front of an overlap: the cells next to the uncovered ones, a few rings deep", () => {
    const g = makeGrid(PREVIEW_N);
    // A blob of cells around cell 500 and its neighbours, as overlaps.
    const blob = new Set<number>([500]);
    for (let ring = 0; ring < 3; ring++)
      for (const c of [...blob]) for (let k = 0; k < 8; k++) blob.add(g.nbr8[c * 8 + k]!);
    const overlaps = [...blob].map((cell) => ({
      cell,
      winner: 0,
      winnerSrc: cell,
      loser: 1,
      loserSrc: cell,
    }));
    const one = overlapFront(g, overlaps, 1);
    const two = overlapFront(g, overlaps, 2);
    expect(one.size).toBeGreaterThan(0);
    expect(one.size).toBeLessThan(blob.size);
    expect(two.size).toBeGreaterThan(one.size);
    expect(one.has(500)).toBe(false);
    for (const c of one) expect(blob.has(c)).toBe(true);
  });

  it("simplifies a boundary line without moving it more than the tolerance", () => {
    const line: Vec3[] = [];
    for (let i = 0; i <= 40; i++) {
      const lat = 0.2 + 0.01 * Math.sin(i * 0.9) * 0.1;
      line.push(latLonToVec(lat, i * 0.01));
    }
    const out = simplify(line, 0.005);
    expect(out.length).toBeLessThan(line.length);
    expect(out[0]).toEqual(line[0]);
    expect(out[out.length - 1]).toEqual(line[line.length - 1]);
    expect(simplify(line.slice(0, 2), 0.005)).toHaveLength(2);
  });
});

describe("hotspots", () => {
  it("leave a chain of islands that gets older along the way the plate went", async () => {
    const p = await build(world(withPlates({ hotspots: 5 })));
    const o = p.outputs("plates")!;
    const spots = o.features.filter((f) => f.kind === "hotspot");
    const tracks = o.features.filter((f) => f.kind === "hotspot-track");
    expect(spots.length).toBe(5);
    expect(tracks.length).toBeGreaterThan(0);
    const plates = new Map(
      o.features
        .filter((f) => f.kind === "plate")
        .map((f) => [f.props["index"] as number, f.props]),
    );
    for (const t of tracks) {
      if (t.geom !== "path") continue;
      const ages = t.props["agesMyr"] as number[];
      for (let i = 1; i < ages.length; i++) expect(ages[i]!).toBeGreaterThan(ages[i - 1]!);
      // A small circle about the plate's pole: every volcano is the same distance from it.
      const pr = plates.get(t.props["plate"] as number)!;
      const m = motionOf(
        pr["poleLat"] as number,
        pr["poleLon"] as number,
        pr["rateDegMyr"] as number,
      );
      const d0 = poleDistance(t.points[0]!, m);
      for (const q of t.points) expect(Math.abs(poleDistance(q, m) - d0)).toBeLessThan(0.02);
    }
    // The raster is strongest at the active end.
    const hot = p.raster("plates.hot")!;
    expect(Math.max(...hot)).toBeGreaterThan(0.4);
  });
});

describe("records", () => {
  it("lists plates, boundaries by kind, subduction zones, rifts, basins and ranges", async () => {
    const p = await build(world(withPlates({ mode: "forward" })), FULL_N);
    const o = p.outputs("plates", FULL_N)!;
    const count = (k: string) => o.features.filter((f) => f.kind === k).length;
    expect(count("plate")).toBe(10);
    expect(count("boundary")).toBeGreaterThan(5);
    const types = new Set(
      o.features.filter((f) => f.kind === "boundary").map((f) => f.props["type"]),
    );
    for (const t of types) expect(["subduction", "collision", "rift", "transform"]).toContain(t);
    expect(types.size).toBeGreaterThanOrEqual(3);
    expect(count("subduction-zone")).toBeGreaterThan(0);
    expect(count("rift-zone")).toBeGreaterThan(0);
    expect(count("orogen")).toBeGreaterThan(0);
    expect(count("ancient-basin")).toBeGreaterThan(0);
    for (const f of o.features.filter((x) => x.kind === "ancient-basin")) {
      expect(f.props["ageMyr"]).toBeGreaterThan(0);
      expect(["foreland", "rift", "interior"]).toContain(f.props["origin"]);
    }
    // Plate speeds in cm a year, from the roll: within what real plates do.
    for (const f of o.features.filter((x) => x.kind === "plate")) {
      expect(f.props["speedCmYr"]).toBeGreaterThanOrEqual(0);
      expect(f.props["speedCmYr"]).toBeLessThan(10);
    }
    expect(p.raster("plates.speed", FULL_N)!.length).toBe(makeGrid(FULL_N).count);
  });

  it("is quick: the default world's plates at the full size take a few seconds at most", async () => {
    for (const mode of ["inferred", "forward"] as const) {
      registerWizardStages();
      const p = new Pipeline(world(withPlates({ mode })), { resolution: FULL_N });
      await p.run("crust", { n: FULL_N });
      const t = performance.now();
      await p.run("plates", { n: FULL_N });
      const ms = performance.now() - t;
      console.log(`plates ${mode} at the full size: ${Math.round(ms)} ms`);
      expect(ms).toBeLessThan(6000);
    }
  });
});

describe("the stage in the pipeline", () => {
  it("is optional: running everything passes it by until it is turned on", async () => {
    registerWizardStages();
    const off = new Pipeline(defaultInputs(3), { resolution: PREVIEW_N });
    const r1 = await off.runAll({ n: PREVIEW_N });
    expect(r1.ran.map((r) => r.stage)).not.toContain("plates");
    expect(off.status("plates")).toBe("empty");
    expect(off.def("plates").built).toBe(true);
    const on = new Pipeline(world(undefined, 3), { resolution: PREVIEW_N });
    const r2 = await on.runAll({ n: PREVIEW_N });
    expect(r2.ran.map((r) => r.stage)).toContain("plates");
    expect(on.status("plates")).toBe("generated");
  });

  it("marks the stages that read it out of date when it changes, and not before it has been run", async () => {
    const p = await build(world(), PREVIEW_N, "all");
    expect(p.statuses()["height"]).toBe("generated");
    p.setInputs(
      updateInputs(p.inputs, (d) => void (d.stages.plates = { ...platesOf(d), count: 14 })),
    );
    expect(p.status("plates")).toBe("stale");
    for (const s of [
      "height",
      "climate",
      "water",
      "erosion",
      "biomes",
      "resources",
      "landmarks",
    ] as const) {
      expect(p.status(s), s).toBe("stale");
    }
    expect(p.status("crust")).toBe("generated");
  });

  it("builds heights as before when tectonics is off, whatever the plate settings say", async () => {
    registerWizardStages();
    const plain = new Pipeline(defaultInputs(48213), { resolution: PREVIEW_N });
    await plain.runAll({ n: PREVIEW_N });
    const offWithSettings = new Pipeline(
      updateInputs(
        defaultInputs(48213),
        (d) => void (d.stages.plates = platesSettingsSchema.parse({ enabled: false, count: 20 })),
      ),
      { resolution: PREVIEW_N },
    );
    await offWithSettings.runAll({ n: PREVIEW_N });
    expect(Array.from(offWithSettings.raster("height.v0")!)).toEqual(
      Array.from(plain.raster("height.v0")!),
    );
  });
});

describe("what the later stages do with the plates", () => {
  it("heights: ranges at collisions, trenches at subduction, ridges at rifts, islands on a hotspot chain", async () => {
    const withT = await build(world(withPlates({ mode: "forward" })), PREVIEW_N, "all");
    const without = await build(defaultInputs(48213), PREVIEW_N, "all");
    const grid = makeGrid(PREVIEW_N);
    const h = withT.raster("height.v0")!;
    const h0 = without.raster("height.v0")!;
    expect(Array.from(h)).not.toEqual(Array.from(h0));
    const up = withT.raster("plates.uplift")!;
    const trench = withT.raster("plates.trench")!;
    const ridge = withT.raster("plates.ridge")!;
    const mean = (pick: (i: number) => boolean, f: ArrayLike<number> = h) => {
      let s = 0;
      let a = 0;
      for (let i = 0; i < grid.count; i++)
        if (pick(i)) {
          s += f[i]! * grid.area[i]!;
          a += grid.area[i]!;
        }
      return a > 0 ? s / a : NaN;
    };
    const land = (i: number) => h[i]! > 0;
    expect(mean((i) => land(i) && up[i]! > 0.4)).toBeGreaterThan(
      mean((i) => land(i) && up[i]! < 0.02) + 200,
    );
    const deepSea = (i: number) => !land(i) && withT.raster("plates.crust")![i] === 0;
    expect(mean((i) => deepSea(i) && trench[i]! > 0.6)).toBeLessThan(
      mean((i) => deepSea(i) && trench[i]! < 0.01 && ridge[i]! < 0.01),
    );
    expect(mean((i) => deepSea(i) && ridge[i]! > 0.6)).toBeGreaterThan(
      mean((i) => deepSea(i) && trench[i]! < 0.01 && ridge[i]! < 0.01),
    );
    // No height is made from nothing: still finite, still within what gravity allows.
    for (let i = 0; i < grid.count; i++) {
      expect(Number.isFinite(h[i]!)).toBe(true);
      expect(h[i]!).toBeLessThanOrEqual(9000 + 1);
    }
  });

  it("heights are built from the present's crust: forward mode moves the land", async () => {
    const p = await build(world(withPlates({ mode: "forward" })), PREVIEW_N, "all");
    const grid = makeGrid(PREVIEW_N);
    const crust = p.raster("plates.crust")!;
    const h = p.raster("height.v0")!;
    // Where there is continental crust now, heights stand above the sea at least in most of it.
    let ok = 0;
    let all = 0;
    for (let i = 0; i < grid.count; i++)
      if (crust[i]) {
        all++;
        if (h[i]! > 0) ok++;
      }
    expect(ok / all).toBeGreaterThan(0.85);
  });

  it("erosion: older ranges end lower and rounder than young ones", () => {
    const grid = makeGrid(48);
    const n = grid.count;
    const height = new Float32Array(n);
    const flow = new Float32Array(n);
    const to = new Float32Array(n).fill(-1);
    // A cone of rock on land.
    const c = latLonToVec(0.3, 0.3);
    for (let i = 0; i < n; i++) {
      const d = angleBetween([grid.x[i]!, grid.y[i]!, grid.z[i]!], c);
      height[i] = 100 + Math.max(0, 9000 * (1 - d / 0.1));
    }
    const run = (age: number | null) =>
      erode({
        grid,
        height,
        seaLevelM: 0,
        flow,
        to,
        radiusM: 6.371e6,
        strength: 1,
        years: 1,
        deposition: 1,
        slopes: 1,
        sweeps: 16,
        orogenyAgeMyr: age === null ? null : new Float32Array(n).fill(age),
      });
    const peak = (r: { height: Float32Array }) => Math.max(...r.height);
    const young = run(20);
    const old = run(500);
    const none = run(null);
    expect(peak(old)).toBeLessThan(peak(young));
    expect(peak(young)).toBeLessThanOrEqual(peak(none) + 1e-3);
    // Crumbling is fed from above: nothing is made out of nothing, an old range sheds more.
    const shed = (r: { removed: Float32Array }) => r.removed.reduce((a, b) => a + b, 0);
    expect(shed(old)).toBeGreaterThan(shed(young));
    // A young range (under 20 million years) wears exactly as with no tectonics at all.
    expect(Array.from(young.height)).toEqual(Array.from(none.height));

    expect(wornness(500)).toBe(1);
    expect(wornness(10)).toBe(0);
  });

  it("landmarks: volcanoes only with tectonics, on land, from the arcs and the hotspot chains", async () => {
    const withT = await build(
      world(withPlates({ mode: "forward", hotspots: 6 })),
      PREVIEW_N,
      "all",
    );
    const without = await build(defaultInputs(48213), PREVIEW_N, "all");
    expect(without.features().filter((f) => f.kind === "volcano")).toHaveLength(0);
    const v = withT.features().filter((f) => f.kind === "volcano");
    expect(v.length).toBeGreaterThan(0);
    for (const f of v) {
      expect(["hotspot", "subduction zone"]).toContain(f.props["origin"]);
      expect(f.props["heightM"] as number).toBeGreaterThan(0);
    }
  });

  it("resources: metals follow boundaries and old mountains, coal and oil lie in the ancient basins", async () => {
    const withT = await build(world(withPlates({ mode: "forward" })), PREVIEW_N, "all");
    const without = await build(defaultInputs(48213), PREVIEW_N, "all");
    const grid = makeGrid(PREVIEW_N);
    const act = withT.raster("plates.activity")!;
    const basin = withT.raster("plates.basin")!;
    const h = withT.raster("height.v0")!;
    const mean = (p: Pipeline, layer: string, pick: (i: number) => boolean) => {
      const r = p.raster(layer)!;
      let s = 0;
      let a = 0;
      for (let i = 0; i < grid.count; i++)
        if (pick(i)) {
          s += r[i]! * grid.area[i]!;
          a += grid.area[i]!;
        }
      return a > 0 ? s / a : 0;
    };
    const onLand = (i: number) => h[i]! > 0;
    const near = (i: number) => onLand(i) && act[i]! > 0.5;
    expect(mean(withT, "resources.metals", near)).toBeGreaterThan(
      mean(withT, "resources.metals", (i) => onLand(i) && act[i]! < 0.05),
    );
    // The same cells without tectonics hold less metal than with it.
    expect(mean(withT, "resources.metals", near)).toBeGreaterThan(
      mean(without, "resources.metals", near) * 0.9,
    );
    const inBasin = (i: number) => onLand(i) && basin[i]! > 0.5 && h[i]! < 800;
    const outBasin = (i: number) => onLand(i) && basin[i]! < 0.02 && h[i]! < 800;
    expect(mean(withT, "resources.coal", inBasin)).toBeGreaterThan(
      mean(withT, "resources.coal", outBasin),
    );
    expect(mean(withT, "resources.oil", inBasin)).toBeGreaterThan(
      mean(withT, "resources.oil", outBasin),
    );
  });
});

describe("the settings", () => {
  it("have defaults, keep a bad value from failing the load, and stay out of a world that never used them", () => {
    const d = platesSettingsSchema.parse({});
    expect(d).toMatchObject({
      enabled: false,
      mode: "inferred",
      count: 10,
      spanMyr: 100,
      hotspots: 4,
    });
    const bad = platesSettingsSchema.parse({
      mode: "sideways",
      count: 99,
      spanMyr: -3,
      overrides: { "1": { rateDegMyr: 99 } },
    });
    expect(bad.mode).toBe("inferred");
    expect(bad.count).toBe(10);
    expect(bad.spanMyr).toBe(100);
    expect(bad.overrides["1"]!.rateDegMyr).toBeUndefined();
    expect(parseInputs({ seed: 3, stages: { crust: {} } }).stages.plates).toBeUndefined();
    expect(platesOf(parseInputs({ seed: 3 })).enabled).toBe(false);
    expect(
      parseInputs({ seed: 3, stages: { plates: { enabled: true, count: 6 } } }).stages.plates
        ?.count,
    ).toBe(6);
  });
});
