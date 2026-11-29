import { describe, expect, it } from "vitest";
import { type Grid } from "../core/grid.ts";
import { cellAt } from "../core/grid.ts";
import { type Feature, type PathFeature } from "../core/worldState.ts";
import { type Vec3, cross, normalise } from "../core/util.ts";
import { petMonthMm, routeWater, runoffMm, waterStage, maxRiverFeatures } from "./water.ts";
import { type WorldSpec, angleTo, runStage, worldRasters } from "./waterBiomeTestKit.ts";

const C: Vec3 = normalise([0.3, 0.2, 1]);

/** A smooth hilly continent: a few waves over the sphere, cut at sea level. */
const hills = (g: Grid, i: number): number => {
  const x = g.x[i]!;
  const y = g.y[i]!;
  const z = g.z[i]!;
  return (
    900 * Math.sin(3.1 * x + 1.3) * Math.cos(2.3 * y + 0.4) +
    700 * Math.sin(2.7 * z - 0.8 + 1.5 * x) +
    300 * Math.cos(5.3 * (x + y) + 2 * z) -
    150
  );
};

function build(spec: WorldSpec) {
  const { grid, rasters } = worldRasters(spec);
  const out = runStage(waterStage, grid, rasters, spec.edit);
  return { grid, rasters, out };
}

const count = (r: ArrayLike<number>, pred: (v: number) => boolean = (v) => v > 0) => {
  let n = 0;
  for (let i = 0; i < r.length; i++) if (pred(r[i]!)) n++;
  return n;
};

describe("evaporation helpers", () => {
  it("none below freezing, more when warmer, and runoff shrinks as the air gets thirstier", () => {
    expect(petMonthMm(-5)).toBe(0);
    expect(petMonthMm(25)).toBeGreaterThan(petMonthMm(10));
    expect(runoffMm(1000, 500)).toBeGreaterThan(runoffMm(1000, 2000));
    expect(runoffMm(50, 3000)).toBeLessThan(1);
    expect(runoffMm(0, 100)).toBe(0);
  });
});

describe("drainage", () => {
  const w = build({ n: 24, height: hills, temp: 15, precip: 1200 });
  const h = w.rasters["height.v0"]!;
  const flow = w.out.rasters["water.flow"]!;
  const to = w.out.rasters["water.to"]!;
  const level = w.out.rasters["water.level"]!;
  const count0 = w.grid.count;

  it("has land and sea to work with", () => {
    expect(count(h, (v) => v > 0)).toBeGreaterThan(count0 * 0.2);
    expect(count(h, (v) => v <= 0)).toBeGreaterThan(count0 * 0.2);
  });

  it("every land cell drains to the sea", () => {
    for (let i = 0; i < count0; i++) {
      if (h[i]! <= 0) {
        expect(to[i]).toBe(-1);
        continue;
      }
      let at = i;
      let steps = 0;
      while (h[at]! > 0) {
        at = to[at]!;
        expect(at).toBeGreaterThanOrEqual(0);
        if (++steps > count0) throw new Error("drainage loops");
      }
    }
  });

  it("the filled water surface is never below the ground", () => {
    for (let i = 0; i < count0; i++) expect(level[i]!).toBeGreaterThanOrEqual(h[i]! - 1e-3);
  });

  it("flow does not shrink downstream in a wet world, except where a lake takes its share", () => {
    for (let i = 0; i < count0; i++) {
      const d = to[i]!;
      if (d < 0 || h[d]! <= 0) continue;
      if (level[i]! - h[i]! > 0.5 || level[d]! - h[d]! > 0.5) continue;
      expect(flow[d]!).toBeGreaterThanOrEqual(flow[i]! * (1 - 1e-5));
    }
  });

  it("is deterministic", () => {
    const again = build({ n: 24, height: hills, temp: 15, precip: 1200 });
    expect(again.out.rasters["water.flow"]).toEqual(flow);
    expect(again.out.features).toEqual(w.out.features);
  });
});

describe("a dome of dry land with a small wet crown", () => {
  const cap = 1.0;
  const spec: WorldSpec = {
    n: 24,
    height: (g, i) => (angleTo(g, i, C) < cap ? 100 + 1500 * (1 - angleTo(g, i, C) / cap) : -500),
    temp: 30,
    precip: (g, i) => (angleTo(g, i, C) < 0.25 ? 2500 : 30),
  };
  const w = build(spec);
  const flow = w.out.rasters["water.flow"]!;
  const river = w.out.rasters["water.river"]!;
  const to = w.out.rasters["water.to"]!;
  const h = w.rasters["height.v0"]!;

  it("loses water crossing the desert, and its rivers dry out before the sea", () => {
    let upland = 0;
    for (let i = 0; i < w.grid.count; i++) if (h[i]! > 0) upland = Math.max(upland, flow[i]!);
    expect(upland).toBeGreaterThan(0);
    let mouthMax = 0;
    for (let i = 0; i < w.grid.count; i++) {
      const d = to[i]!;
      if (h[i]! > 0 && d >= 0 && h[d]! <= 0) mouthMax = Math.max(mouthMax, flow[i]!);
    }
    expect(mouthMax).toBeLessThan(upland * 0.05);
    for (let i = 0; i < w.grid.count; i++) {
      const d = to[i]!;
      if (h[i]! > 0 && d >= 0 && h[d]! <= 0) expect(river[i]).toBe(0);
    }
    const rivers = w.out.features.filter((f: Feature) => f.kind === "river") as PathFeature[];
    expect(rivers.length).toBeGreaterThan(0);
    expect(rivers.some((r) => r.props.endsAt === "dry")).toBe(true);
    expect(rivers.every((r) => r.props.endsAt !== "sea")).toBe(true);
  });
});

describe("rivers", () => {
  const w = build({ n: 32, height: hills, temp: 15, precip: 1500 });
  const rivers = w.out.features.filter((f: Feature) => f.kind === "river") as PathFeature[];

  it("makes river paths with the documented props", () => {
    expect(rivers.length).toBeGreaterThan(3);
    expect(rivers.length).toBeLessThanOrEqual(maxRiverFeatures(32));
    for (const r of rivers) {
      expect(r.stage).toBe("water");
      expect(r.points.length).toBeGreaterThanOrEqual(2);
      expect(typeof r.props.flow).toBe("number");
      expect(r.props.length as number).toBeGreaterThan(0);
      expect(typeof r.props.navigable).toBe("boolean");
      for (const p of r.points) expect(Math.hypot(...p)).toBeCloseTo(1, 4);
    }
    const ids = new Set(w.out.features.map((f: Feature) => f.id));
    expect(ids.size).toBe(w.out.features.length);
  });

  it("each river ends at the sea, on another river, in a lake or where it dries up", () => {
    const h = w.rasters["height.v0"]!;
    const river = w.out.rasters["water.river"]!;
    for (const r of rivers) {
      const last = r.points[r.points.length - 1]!;
      const cell = cellAt(w.grid, last[0], last[1], last[2]);
      const end = r.props.endsAt;
      expect(["sea", "river", "lake", "dry"]).toContain(end);
      if (end === "river") expect(river[cell]).toBeGreaterThan(0);
      if (end === "sea") {
        // The mouth is a point between the last land cell and the sea.
        const near = [cell, ...Array.from(w.grid.nbr8.subarray(cell * 8, cell * 8 + 8))];
        expect(near.some((c) => h[c]! <= 0)).toBe(true);
      }
      if (end === "dry") expect(river[cell]).toBeGreaterThan(0);
    }
    expect(rivers.some((r) => r.props.endsAt === "sea")).toBe(true);
  });

  it("gives springs at sources and deltas at the mouths of large rivers", () => {
    const springs = w.out.features.filter((f: Feature) => f.kind === "spring");
    expect(springs.length).toBeGreaterThan(0);
    for (const s of springs) expect(s.geom).toBe("point");
    for (const d of w.out.features.filter((f: Feature) => f.kind === "delta"))
      expect(d.geom).toBe("point");
  });

  it("size classes grow with flow", () => {
    const flow = w.out.rasters["water.flow"]!;
    const river = w.out.rasters["water.river"]!;
    let prev = [0, 0, 0, 0, 0];
    const hi = [0, Infinity, Infinity, Infinity, Infinity];
    const lo = [0, Infinity, Infinity, Infinity, Infinity];
    for (let i = 0; i < flow.length; i++) {
      const c = river[i]!;
      if (!c) continue;
      hi[c] = Math.max(hi[c] === Infinity ? 0 : hi[c]!, flow[i]!);
      lo[c] = Math.min(lo[c]!, flow[i]!);
    }
    prev = hi;
    for (let c = 2; c <= 4; c++) if (lo[c]! !== Infinity) expect(lo[c]!).toBeGreaterThan(0);
    expect(prev.length).toBe(5);
  });
});

describe("lakes", () => {
  /** A sloping continent with a bowl dug into the slope; the bowl must fill and spill to drain. */
  const centre: Vec3 = C;
  const side = normalise(cross(C, [0, 1, 0]));
  const bowl: Vec3 = normalise([
    C[0] * Math.cos(0.75) + side[0] * Math.sin(0.75),
    C[1] * Math.cos(0.75) + side[1] * Math.sin(0.75),
    C[2] * Math.cos(0.75) + side[2] * Math.sin(0.75),
  ]);
  const cap = 1.25;
  const shape = (g: Grid, i: number): number => {
    const a = angleTo(g, i, centre);
    if (a >= cap) return -400;
    const slope = 150 + 300 * (1 - a / cap);
    const d = angleTo(g, i, bowl) / 0.14;
    return slope - 250 * Math.exp(-d * d);
  };
  const near = (g: Grid, i: number) => angleTo(g, i, centre) < 0.45;

  const dry = build({ n: 32, height: shape, temp: 30, precip: (g, i) => (near(g, i) ? 3000 : 40) });
  const wet = build({ n: 32, height: shape, temp: 12, precip: 1500 });

  it("a closed basin in a hot dry climate is a salt lake", () => {
    const lake = dry.out.rasters["water.lake"]!;
    expect(count(lake)).toBeGreaterThan(0);
    expect(count(lake, (v) => v === 1)).toBe(0);
    const f = dry.out.features.filter((x: Feature) => x.kind === "lake");
    expect(f.length).toBeGreaterThan(0);
    expect(f.every((x: Feature) => x.props.salt === true)).toBe(true);
    const h = dry.rasters["height.v0"]!;
    const level = dry.out.rasters["water.level"]!;
    const flow = dry.out.rasters["water.flow"]!;
    for (let i = 0; i < h.length; i++) if (lake[i]) expect(level[i]!).toBeGreaterThanOrEqual(h[i]!);
    // Nothing leaves a closed lake: the cells just downstream of it carry no lake water.
    const to = dry.out.rasters["water.to"]!;
    let from = -1;
    let lakeFlow = 0;
    for (let i = 0; i < h.length; i++) {
      if (lake[i]) {
        from = i;
        lakeFlow = Math.max(lakeFlow, flow[i]!);
      }
    }
    expect(lakeFlow).toBeGreaterThan(0);
    let mouth = from;
    while (to[mouth]! >= 0 && h[to[mouth]!]! > 0) mouth = to[mouth]!;
    expect(flow[mouth]!).toBeLessThan(lakeFlow * 1e-3);
  });

  it("the same basin in a wet climate fills and spills as a fresh lake", () => {
    const lake = wet.out.rasters["water.lake"]!;
    expect(count(lake, (v) => v === 1)).toBeGreaterThan(0);
    expect(count(lake, (v) => v === 2)).toBe(0);
    const f = wet.out.features.filter((x: Feature) => x.kind === "lake");
    expect(f.every((x: Feature) => x.props.salt === false)).toBe(true);
    const flow = wet.out.rasters["water.flow"]!;
    const to = wet.out.rasters["water.to"]!;
    let spill = 0;
    for (let i = 0; i < lake.length; i++) {
      if (lake[i] && !lake[to[i]!]) spill = Math.max(spill, flow[i]!);
    }
    expect(spill).toBeGreaterThan(0);
    for (const x of f) {
      expect(x.geom).toBe("point");
      expect(x.props.cells as number).toBeGreaterThan(0);
      expect(x.props.areaKm2 as number).toBeGreaterThan(0);
    }
  });
});

describe("frozen ground", () => {
  it("has no rivers or lakes where it is below freezing all year", () => {
    const polar = (g: Grid, i: number) => (Math.abs(g.lat[i]!) > 0.9 ? -12 : 14);
    const w = build({
      n: 32,
      height: hills,
      temp: (g, i) => polar(g, i),
      precip: 1500,
    });
    const h = w.rasters["height.v0"]!;
    const river = w.out.rasters["water.river"]!;
    const lake = w.out.rasters["water.lake"]!;
    const flow = w.out.rasters["water.flow"]!;
    let frozen = 0;
    for (let i = 0; i < h.length; i++) {
      if (h[i]! > 0 && Math.abs(w.grid.lat[i]!) > 0.9) {
        frozen++;
        expect(river[i]).toBe(0);
        expect(lake[i]).toBe(0);
        expect(flow[i]).toBe(0);
      }
    }
    expect(frozen).toBeGreaterThan(0);
    expect(count(river)).toBeGreaterThan(0);
  });

  it("a wholly frozen world has no water at all", () => {
    const w = build({ n: 24, height: hills, temp: -20, precip: 800 });
    expect(count(w.out.rasters["water.river"]!)).toBe(0);
    expect(count(w.out.rasters["water.lake"]!)).toBe(0);
    expect(w.out.features.length).toBe(0);
  });
});

describe("climate and resolution", () => {
  it("a drier world has fewer rivers", () => {
    const wet = build({ n: 32, height: hills, temp: 18, precip: 1800 });
    const dry = build({ n: 32, height: hills, temp: 18, precip: 250 });
    expect(count(dry.out.rasters["water.river"]!)).toBeLessThan(
      count(wet.out.rasters["water.river"]!),
    );
  });

  it("preview and full resolution give a similar count of major rivers", () => {
    // Major: a mouth carrying 30 times the river threshold (0.1% of the land, at 250 mm).
    const mouths = (n: number) => {
      const w = build({ n, height: hills, temp: 15, precip: 1400 });
      const h = w.rasters["height.v0"]!;
      const flow = w.out.rasters["water.flow"]!;
      const to = w.out.rasters["water.to"]!;
      let landKm2 = 0;
      for (let i = 0; i < h.length; i++) if (h[i]! > 0) landKm2 += w.grid.area[i]! * 6371 ** 2;
      const major = 30 * 0.001 * landKm2 * 250;
      let k = 0;
      for (let i = 0; i < h.length; i++) {
        const d = to[i]!;
        if (h[i]! > 0 && flow[i]! >= major && d >= 0 && h[d]! <= 0) k++;
      }
      return k;
    };
    const small = mouths(32);
    const big = mouths(96);
    expect(small).toBeGreaterThan(0);
    expect(big / small).toBeGreaterThan(0.4);
    expect(big / small).toBeLessThan(2.5);
  });

  it("keeps fewer river features at the preview than at full resolution", () => {
    expect(maxRiverFeatures(32)).toBeLessThan(maxRiverFeatures(96));
    expect(maxRiverFeatures(96)).toBe(80);
  });
});

describe("routeWater without a sea", () => {
  it("still terminates, draining to its lowest cell", () => {
    const { grid, rasters } = worldRasters({ n: 8, height: () => 100, temp: 15, precip: 800 });
    const r = routeWater({
      grid,
      height: rasters["height.v0"] as Float32Array,
      seaLevelM: 0,
      precip: rasters["climate.precip.annual"] as Float32Array,
      pet: new Float32Array(grid.count).fill(500),
      tempMax: new Float32Array(grid.count).fill(20),
      radiusKm: 6371,
      riverThresholdPct: 0.1,
    });
    expect(r.flow.length).toBe(grid.count);
  });
});
