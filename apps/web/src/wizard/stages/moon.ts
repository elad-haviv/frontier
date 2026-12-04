/**
 * The stages of a moon that has been opened as a world (FW-11). A moon is built by its own set of
 * stages, in the same pipeline machinery as a planet; the first release is airless moons, so four
 * stages run and the others are listed with the plain reason they do not apply:
 *
 *   Ground         (crust)      highlands and plains, and the craters (`crust.crater`, metres)
 *   Heights        (height)     the ground's heights: highlands, plains, massifs, the craters cut in
 *   Heat and cold  (climate)    surface temperature of bare rock, day and night, month by month
 *   Landmarks      (landmarks)  the biggest craters, massifs and plains, from the heights alone
 *
 * Everything here reads `inputs.body` (the moon's size and day) and the moon's card, never a planet's
 * rain, rivers or biomes, so Landmarks runs on the first three stages alone. Deterministic from the
 * moon's seed, at any grid size (craters are made as a list in angles first).
 */
import { featureId } from "../core/edits.ts";
import { type Grid, type Raster, areaQuantile } from "../core/grid.ts";
import { evalStack, layer } from "../core/noise.ts";
import { NotBuiltError, type StageContext, type StageDef } from "../core/pipeline.ts";
import { type Vec3, clamp, makeRng, smoothstep } from "../core/util.ts";
import {
  type CraterAmount,
  type Feature,
  type LandmarkAmount,
  type StageId,
  type StageOutputs,
  type WorldInputs,
  monthLayerId,
} from "../core/worldState.ts";
import { components, pickSpaced } from "./landmarks.ts";

// ---- Why the other stages do not apply -----------------------------------------------------------------

/** The plain reason each stage that does not run on an airless moon gives. */
export const MOON_STAGE_REASONS: Partial<Record<StageId, string>> = {
  plates:
    "A small moon is one cold, solid shell: there are no plates to move, and nothing to fit them to.",
  water: "With no air there is no rain, so no rivers or seas.",
  erosion: "Erosion needs water, wind or ice. With no air only impacts change the ground.",
  biomes: "Biomes need air and water, so nothing grows on an airless moon.",
  resources: "Ores and ice on a moon are for a later release.",
  life: "Nothing lives without air and water.",
  civilisations: "Settlements need air, water and food. They are for a later release.",
};

// ---- Craters ---------------------------------------------------------------------------------------------------------

export interface Crater {
  centre: Vec3;
  /** Radius as an angle on the sphere, radians. */
  rho: number;
  diameterKm: number;
  /** Floor below the surrounding ground, metres. */
  depthM: number;
  rimM: number;
  /** A central peak (the bigger craters have one), metres. */
  peakM: number;
}

const CRATER_COUNT: Record<CraterAmount, number> = { few: 70, normal: 180, many: 420 };
const RHO_MIN = 0.022;
const RHO_MAX = 0.3;
/** How steeply the number of craters falls with size (cumulative power law). */
const SIZE_SLOPE = 1.7;

/**
 * The craters of a moon: a list, made from the seed alone (so it is the same at every grid size),
 * biggest first. Sizes follow a power law, so there are many small ones and a few basins.
 */
export function makeCraters(
  seed: number,
  amount: CraterAmount,
  radiusKm: number,
  capM: number,
): Crater[] {
  const rng = makeRng(seed, "craters");
  const n = CRATER_COUNT[amount];
  const span = 1 - Math.pow(RHO_MIN / RHO_MAX, SIZE_SLOPE);
  const out: Crater[] = [];
  for (let k = 0; k < n; k++) {
    const u = rng.next();
    const rho = RHO_MIN * Math.pow(1 - u * span, -1 / SIZE_SLOPE);
    const centre = rng.onSphere();
    const diameterKm = 2 * rho * radiusKm;
    // Simple craters are about a fifth as deep as wide; big ones are shallower (complex craters).
    const depthKm = Math.min(0.2 * diameterKm, 1.04 * Math.pow(diameterKm, 0.301));
    const depthM = Math.min(depthKm * 1000, 0.6 * capM);
    out.push({
      centre,
      rho,
      diameterKm,
      depthM,
      rimM: 0.4 * depthM,
      peakM: diameterKm >= 40 ? 0.18 * depthM : 0,
    });
  }
  return out.sort((a, b) => b.rho - a.rho);
}

/** The crater relief in metres over the grid: bowls, rims and central peaks, summed. */
export function craterRelief(grid: Grid, craters: readonly Crater[]): Float32Array {
  const out = new Float32Array(grid.count);
  for (const c of craters) {
    const limit = Math.cos(Math.min(Math.PI, 2.4 * c.rho));
    const [cx, cy, cz] = c.centre;
    for (let i = 0; i < grid.count; i++) {
      const dot = grid.x[i]! * cx + grid.y[i]! * cy + grid.z[i]! * cz;
      if (dot < limit) continue;
      const x = Math.acos(clamp(dot, -1, 1)) / c.rho;
      let z = 0;
      if (x < 1) z -= c.depthM * (1 - smoothstep((x - 0.55) / 0.45));
      const r = (x - 1.05) / 0.2;
      z += c.rimM * Math.exp(-r * r);
      if (c.peakM > 0) z += c.peakM * Math.exp(-(x / 0.12) * (x / 0.12));
      out[i] = out[i]! + z;
    }
  }
  return out;
}

const craterSeed = (i: WorldInputs): number => i.seed + i.stages.crust.seedOffset;
const craterAmountOf = (i: WorldInputs): CraterAmount => i.stages.crust.craters ?? "normal";
const radiusKmOf = (i: WorldInputs): number => i.body?.radiusKm ?? 1737;
const capOf = (i: WorldInputs): number =>
  Math.min(12000, Math.round(0.0055 * radiusKmOf(i) * 1000));

// ---- Ground ---------------------------------------------------------------------------------------------------------------

const MARIA_STACK = [layer({ kind: "perlin", scale: 1.3, octaves: 4, warp: 0.45 })];

/** Ground: highlands (1) and plains (0), and the craters. */
export const moonCrustStage: StageDef = {
  id: "crust",
  number: 1,
  title: "Ground",
  deps: [],
  built: true,
  mvp: true,
  inputsOf: (i) => ({
    highlands: i.stages.crust.landFraction,
    seedOffset: i.stages.crust.seedOffset,
    craters: craterAmountOf(i),
    radiusKm: radiusKmOf(i),
  }),
  run(ctx) {
    const { grid, inputs } = ctx;
    ctx.progress(0.05, "plains");
    const field = evalStack(MARIA_STACK, craterSeed(inputs), grid);
    const share = inputs.stages.crust.landFraction;
    const mask = new Uint8Array(grid.count);
    if (share >= 1) mask.fill(1);
    else if (share > 0) {
      const q = areaQuantile(grid, field, share);
      for (let i = 0; i < grid.count; i++) mask[i] = field[i]! >= q ? 1 : 0;
    }
    ctx.throwIfCancelled();
    ctx.progress(0.3, "craters");
    const craters = makeCraters(
      craterSeed(inputs),
      craterAmountOf(inputs),
      radiusKmOf(inputs),
      capOf(inputs),
    );
    const relief = craterRelief(grid, craters);
    ctx.progress(1);
    return {
      rasters: { "crust.field": field, "crust.mask": mask, "crust.crater": relief },
      features: [],
    };
  },
};

// ---- Heights ---------------------------------------------------------------------------------------------------------------

const noise = (grid: Grid, seed: number, scale: number, octaves: number, warp = 0): Float32Array =>
  evalStack([layer({ kind: "perlin", scale, octaves, warp })], seed, grid);

/** Spreads a 0/1 mask into a soft 0..1 one over about `angle` radians, so plains meet highlands on a slope. */
function soften(grid: Grid, mask: Uint8Array, angle: number): Float32Array {
  let a = Float32Array.from(mask);
  const passes = Math.max(1, Math.round(angle / grid.cellWidth));
  for (let p = 0; p < passes; p++) {
    const b = new Float32Array(grid.count);
    for (let i = 0; i < grid.count; i++) {
      let s = a[i]! * 2;
      let w = 2;
      for (let k = 0; k < 8; k++) {
        const j = grid.nbr8[i * 8 + k]!;
        if (j === i) continue;
        s += a[j]!;
        w++;
      }
      b[i] = s / w;
    }
    a = b;
  }
  return a;
}

/** Heights: the datum sits near the middle of the ground; highlands stand above it, plains below. */
export const moonHeightStage: StageDef = {
  id: "height",
  number: 3,
  title: "Heights",
  deps: ["crust"],
  built: true,
  mvp: true,
  inputsOf: (i) => ({ s: i.stages.height, radiusKm: radiusKmOf(i) }),
  run(ctx) {
    const { grid, inputs } = ctx;
    const s = inputs.stages.height;
    const seed = inputs.seed + s.seedOffset;
    const cap = capOf(inputs);
    const mask = ctx.raster("crust.mask") as Uint8Array;
    const crater = ctx.raster("crust.crater");
    ctx.progress(0.1, "ground");
    const soft = soften(grid, mask, 0.07);
    const detail = noise(grid, seed + 503, 7, 5);
    const massif = noise(grid, seed + 211, 2.2, 4, 0.4);
    const belt = noise(grid, seed + 101, 1.2, 3, 0.5);
    ctx.throwIfCancelled();
    // Massifs: ridge lines in the highlands, where a belt of the noise is high.
    const hi = areaQuantile(grid, belt, 0.3);
    const out = new Float32Array(grid.count);
    for (let i = 0; i < grid.count; i++) {
      const up = soft[i]!;
      let h = cap * (-0.14 + 0.26 * up);
      h += (detail[i]! - 0.5) * 2 * cap * 0.05 * s.roughness * (0.45 + 0.55 * up);
      const ridge = 1 - Math.abs(2 * massif[i]! - 1);
      const inBelt = smoothstep((belt[i]! - hi + 0.05) / 0.1);
      h +=
        cap * 0.42 * s.mountainScale * Math.pow(ridge, 4) * inBelt * smoothstep((up - 0.5) / 0.4);
      h += crater[i]!;
      out[i] = clamp(h, -cap, cap);
    }
    ctx.progress(1);
    return { rasters: { "height.v0": out }, features: [] };
  },
};

// ---- Heat and cold -----------------------------------------------------------------------------------------------

const SIGMA = 5.670374e-8;
const EMISSIVITY = 0.95;
const SOLAR_CONSTANT = 1361;
/** Thermal inertia of loose rock dust, J m-2 K-1 s-0.5 (the Moon's regolith is about 50). */
const INERTIA = 55;
/** Heat from the rock's own decay, W per square metre, always there. */
const RADIOGENIC_WM2 = 0.02;
/** How much of the light bare ground sends back: pale highlands, dark plains. */
export const ALBEDO_HIGHLAND = 0.13;
export const ALBEDO_PLAIN = 0.08;
const K0 = 273.15;

export interface MoonDay {
  meanK: number;
  minK: number;
  maxK: number;
}

/**
 * One turn of the sun over a bit of bare ground, worked out the way the Moon is: the ground soaks up
 * sunlight and gives its heat back from its surface only, with the thermal inertia of dust. Starts
 * from a guess and runs a few turns until it repeats. `solarDayS` is sunrise to sunrise.
 */
export function moonDay(opts: {
  latRad: number;
  declRad: number;
  /** Starlight now, in Earth's (1 = 1361 W/m2). */
  flux: number;
  albedo: number;
  solarDayS: number;
  /** Heat from inside (tides and decay), W/m2. */
  internalWm2: number;
}): MoonDay {
  const { latRad, declRad, flux, albedo, solarDayS, internalWm2 } = opts;
  const steps = 96;
  const dt = solarDayS / steps;
  const C = INERTIA * Math.sqrt(Math.max(3600, solarDayS) / Math.PI);
  const S = SOLAR_CONSTANT * flux * (1 - albedo);
  const sinL = Math.sin(latRad) * Math.sin(declRad);
  const cosL = Math.cos(latRad) * Math.cos(declRad);
  const q = (k: number): number => {
    const h = (2 * Math.PI * k) / steps;
    return S * Math.max(0, sinL + cosL * Math.cos(h)) + internalWm2;
  };
  let meanQ = 0;
  for (let k = 0; k < steps; k++) meanQ += q(k) / steps;
  let T = Math.pow(meanQ / (EMISSIVITY * SIGMA), 0.25);
  let lo = Infinity;
  let hi = -Infinity;
  let sum = 0;
  for (let turn = 0; turn < 5; turn++) {
    lo = Infinity;
    hi = -Infinity;
    sum = 0;
    for (let k = 0; k < steps; k++) {
      // Backward Euler on C dT/dt = Q - e sigma T^4, by Newton's method (stable at any step).
      const Q = q(k);
      let x = T;
      for (let it = 0; it < 6; it++) {
        const f = (C * (x - T)) / dt - Q + EMISSIVITY * SIGMA * x ** 4;
        const df = C / dt + 4 * EMISSIVITY * SIGMA * x ** 3;
        x = Math.max(2.7, x - f / df);
      }
      T = x;
      if (T < lo) lo = T;
      if (T > hi) hi = T;
      sum += T;
    }
  }
  return { meanK: sum / steps, minK: lo, maxK: hi };
}

/** The sun's height over the moon's equator through the year, as the climate stage's seasons: sin d = sin tilt * sin 2pi(f - 0.22). */
const declination = (tiltDeg: number, f: number): number =>
  Math.asin(Math.sin((tiltDeg * Math.PI) / 180) * Math.sin(2 * Math.PI * (f - 0.22)));
/** Starlight through the year on an orbit of this oval-ness: closest at 1% of the year. */
const fluxThroughYear = (flux: number, e: number, f: number): number => {
  const r = (1 - e * e) / (1 + e * Math.cos(2 * Math.PI * (f - 0.01)));
  return flux / (r * r);
};

const LAT_STEP_DEG = 3;
const LATS = Array.from({ length: 180 / LAT_STEP_DEG + 1 }, (_, k) => -90 + k * LAT_STEP_DEG);

/** Heat and cold: day and night temperature of bare rock, month by month (deg C). */
export const moonClimateStage: StageDef = {
  id: "climate",
  number: 4,
  title: "Heat and cold",
  deps: ["crust"],
  built: true,
  mvp: true,
  inputsOf: (i) => ({
    settings: i.stages.climate,
    flux: i.planet.fluxEarth,
    tilt: i.planet.axialTiltDeg,
    ecc: i.planet.eccentricity,
    solarDayHours: i.body?.solarDayHours ?? i.planet.dayHours,
    heating: i.body?.heatingWm2 ?? 0,
  }),
  run(ctx) {
    const { grid, inputs } = ctx;
    const mask = ctx.raster("crust.mask") as Uint8Array;
    const p = inputs.planet;
    const solarDayS = (inputs.body?.solarDayHours ?? p.dayHours) * 3600;
    const internal = (inputs.body?.heatingWm2 ?? 0) + RADIOGENIC_WM2;
    // A table by latitude, month and kind of ground, worked out once; cells read from it.
    const table = new Map<string, MoonDay>();
    const row = (kind: 0 | 1, month: number, li: number): MoonDay => {
      const key = `${kind}:${month}:${li}`;
      let d = table.get(key);
      if (!d) {
        const f = (month - 0.5) / 12;
        d = moonDay({
          latRad: (LATS[li]! * Math.PI) / 180,
          declRad: declination(p.axialTiltDeg, f),
          flux: fluxThroughYear(p.fluxEarth, p.eccentricity, f),
          albedo: kind ? ALBEDO_HIGHLAND : ALBEDO_PLAIN,
          solarDayS,
          internalWm2: internal,
        });
        table.set(key, d);
      }
      return d;
    };
    const offset = inputs.stages.climate.tempOffsetC;
    const months: Float32Array[] = [];
    const tmin = new Float32Array(grid.count).fill(Infinity);
    const tmax = new Float32Array(grid.count).fill(-Infinity);
    for (let m = 1; m <= 12; m++) {
      ctx.progress(m / 13, "months");
      ctx.throwIfCancelled();
      const out = new Float32Array(grid.count);
      for (let i = 0; i < grid.count; i++) {
        const lat = (Math.asin(clamp(grid.y[i]!, -1, 1)) * 180) / Math.PI;
        const x = (lat + 90) / LAT_STEP_DEG;
        const l0 = clamp(Math.floor(x), 0, LATS.length - 2);
        const t = x - l0;
        const kind = mask[i] ? 1 : 0;
        const a = row(kind, m, l0);
        const b = row(kind, m, l0 + 1);
        out[i] = a.meanK + (b.meanK - a.meanK) * t - K0 + offset;
        const lo = Math.min(a.minK, b.minK) - K0 + offset;
        const hi = Math.max(a.maxK, b.maxK) - K0 + offset;
        if (lo < tmin[i]!) tmin[i] = lo;
        if (hi > tmax[i]!) tmax[i] = hi;
      }
      months.push(out);
    }
    const mean = new Float32Array(grid.count);
    for (let i = 0; i < grid.count; i++) {
      let s = 0;
      for (const m of months) s += m[i]!;
      mean[i] = s / 12;
    }
    const rasters: Record<string, Raster> = {};
    months.forEach((r, k) => (rasters[monthLayerId("climate", "temp", k + 1)] = r));
    rasters["climate.temp.mean"] = mean;
    rasters["climate.temp.min"] = tmin;
    rasters["climate.temp.max"] = tmax;
    ctx.progress(1);
    return { rasters, features: [] };
  },
};

// ---- Landmarks -------------------------------------------------------------------------------------------------------

/** How many of each kind are kept for each amount: [few, normal, many]. */
export const MOON_LANDMARK_COUNTS: Record<string, readonly [number, number, number]> = {
  crater: [4, 8, 16],
  massif: [2, 4, 8],
  plain: [1, 2, 4],
};
const AMOUNT_INDEX: Record<LandmarkAmount, 0 | 1 | 2> = { few: 0, normal: 1, many: 2 };
const countOf = (kind: string, amount: LandmarkAmount): number =>
  MOON_LANDMARK_COUNTS[kind]?.[AMOUNT_INDEX[amount]] ?? 0;

const vecOf = (g: Grid, i: number): Vec3 => [g.x[i]!, g.y[i]!, g.z[i]!];

/** The landmarks of a moon, from its heights, ground and craters alone. */
export function moonLandmarks(
  grid: Grid,
  inputs: WorldInputs,
  height: Raster,
  mask: Raster,
): Feature[] {
  const amount = inputs.stages.landmarks.amount;
  const seed = inputs.seed;
  const radiusKm = radiusKmOf(inputs);
  const cap = capOf(inputs);
  const found: { kind: string; at: { position: Vec3; props: Record<string, unknown> }[] }[] = [];

  // The biggest craters: from the same list the ground was made from.
  const craters = makeCraters(craterSeed(inputs), craterAmountOf(inputs), radiusKm, cap);
  const bigCraters: (typeof found)[number]["at"] = [];
  for (const c of craters) {
    if (bigCraters.length >= countOf("crater", amount)) break;
    const apart = bigCraters.every(
      (o) =>
        Math.acos(
          clamp(
            o.position[0] * c.centre[0] + o.position[1] * c.centre[1] + o.position[2] * c.centre[2],
            -1,
            1,
          ),
        ) >
        c.rho * 0.8,
    );
    if (apart) {
      bigCraters.push({
        position: c.centre,
        props: { diameterKm: Math.round(c.diameterKm), depthM: Math.round(c.depthM) },
      });
    }
  }
  found.push({ kind: "crater", at: bigCraters });

  // Massifs: the highest ground, the tops of local rises in the highlands.
  const tops: { cell: number; score: number; props: Record<string, unknown> }[] = [];
  for (let i = 0; i < grid.count; i++) {
    const v = height[i]!;
    if (v < 0.3 * cap || !mask[i]) continue;
    let top = true;
    for (let k = 0; k < 8; k++) {
      const j = grid.nbr8[i * 8 + k]!;
      if (j !== i && (height[j]! > v || (height[j]! === v && j < i))) {
        top = false;
        break;
      }
    }
    if (top) tops.push({ cell: i, score: v, props: { heightM: Math.round(v) } });
  }
  found.push({
    kind: "massif",
    at: pickSpaced(grid, tops, countOf("massif", amount), 0.3).map((c) => ({
      position: vecOf(grid, c.cell),
      props: c.props,
    })),
  });

  // Plains: the biggest stretches of low ground.
  const low = components(grid, (i) => !mask[i], false)
    .map((cells) => {
      let area = 0;
      let x = 0;
      let y = 0;
      let z = 0;
      for (const c of cells) {
        const a = grid.area[c]!;
        area += a;
        x += grid.x[c]! * a;
        y += grid.y[c]! * a;
        z += grid.z[c]! * a;
      }
      return { cells, area, centre: [x, y, z] as Vec3 };
    })
    .sort((a, b) => b.area - a.area)
    .slice(0, countOf("plain", amount));
  found.push({
    kind: "plain",
    at: low.map((c) => {
      // The cell of the stretch nearest its middle, so the pin stands on the plain itself.
      let best = c.cells[0]!;
      let bestD = -Infinity;
      for (const cell of c.cells) {
        const d =
          grid.x[cell]! * c.centre[0] + grid.y[cell]! * c.centre[1] + grid.z[cell]! * c.centre[2];
        if (d > bestD) {
          bestD = d;
          best = cell;
        }
      }
      return {
        position: vecOf(grid, best),
        props: { areaKm2: Math.round(c.area * radiusKm * radiusKm) },
      };
    }),
  });

  const features: Feature[] = [];
  const used = new Set<string>();
  for (const { kind, at } of found) {
    at.forEach((c, n) => {
      let id = featureId(seed, kind, c.position);
      for (let k = 2; used.has(id); k++) id = `${featureId(seed, kind, c.position)}-${k}`;
      used.add(id);
      features.push({
        id,
        kind,
        stage: "landmarks",
        geom: "point",
        position: c.position,
        props: { rank: n + 1, ...c.props },
      });
    });
  }
  return features;
}

export const moonLandmarksStage: StageDef = {
  id: "landmarks",
  number: 9,
  title: "Landmarks",
  deps: ["crust", "height"],
  built: true,
  mvp: false,
  inputsOf: (i) => ({
    amount: i.stages.landmarks.amount,
    craters: craterAmountOf(i),
    radiusKm: radiusKmOf(i),
  }),
  run(ctx: StageContext): StageOutputs {
    ctx.progress(0, "Looking for landmarks");
    const features = moonLandmarks(
      ctx.grid,
      ctx.inputs,
      ctx.raster("height.v0"),
      ctx.raster("crust.mask"),
    );
    ctx.progress(1);
    return { rasters: {}, features };
  },
};

// ---- The set ------------------------------------------------------------------------------------------------------------

const NUMBERS: Record<StageId, number> = {
  crust: 1,
  plates: 2,
  height: 3,
  climate: 4,
  water: 5,
  erosion: 6,
  biomes: 7,
  resources: 8,
  landmarks: 9,
  life: 10,
  civilisations: 11,
};
const TITLES: Partial<Record<StageId, string>> = {
  plates: "Tectonic plates",
  water: "Water",
  erosion: "Erosion",
  biomes: "Biomes",
  resources: "Resources",
  life: "Life",
  civilisations: "Civilisations",
};

/** A stage that does not apply to a moon: listed, never built, with its reason. */
function notForMoon(id: StageId, deps: StageId[]): StageDef {
  return {
    id,
    number: NUMBERS[id],
    title: TITLES[id] ?? id,
    deps,
    built: false,
    mvp: false,
    unavailable: MOON_STAGE_REASONS[id] ?? "This stage does not apply to a moon.",
    inputsOf: () => null,
    run: () => {
      throw new NotBuiltError(id);
    },
  };
}

/** The eleven stages of a moon's pipeline: four that run, seven shown with their reason. */
export function moonStageDefs(): StageDef[] {
  return [
    moonCrustStage,
    notForMoon("plates", ["crust"]),
    moonHeightStage,
    moonClimateStage,
    notForMoon("water", ["height", "climate"]),
    notForMoon("erosion", ["height", "climate", "water"]),
    notForMoon("biomes", ["height", "climate", "water"]),
    notForMoon("resources", ["height", "biomes"]),
    moonLandmarksStage,
    notForMoon("life", ["biomes"]),
    notForMoon("civilisations", ["biomes", "water", "resources", "landmarks"]),
  ];
}
