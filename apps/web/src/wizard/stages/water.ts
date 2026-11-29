/**
 * Stage 5, water: where the rain that falls on the land goes. Hollows are filled first (as lakes
 * fill, then spill), every land cell drains to the sea along its lowest way out, the water that
 * is left after the air has taken its share is added up down each way, and the ways that carry
 * enough become rivers. Rain decides: a desert gathers almost nothing and loses what crosses it,
 * so its rivers die; a closed basin in a dry hot climate cannot fill and is a salt lake.
 *
 * Units. `water.flow` is the water leaving a cell each year, in **mm x km2 per year**: one
 * millimetre of runoff over one square kilometre (= 1000 cubic metres). It is proportional to
 * mm x area, so the same world gives about the same flow at any resolution.
 *
 * Everything runs on the cube-sphere through `grid.nbr8` and `grid.area`, with no latitude or
 * longitude arithmetic.
 */
import { type Grid } from "../core/grid.ts";
import { featureId } from "../core/edits.ts";
import { type StageContext, type StageDef } from "../core/pipeline.ts";
import { type Vec3, clamp, normalise } from "../core/util.ts";
import { type Feature, monthLayerId } from "../core/worldState.ts";

/** Ground that never gets above this temperature (deg C) in any month is frozen all year. */
export const FROZEN_C = 0;
/** A hollow must stand at least this deep (metres) to count as a lake. */
export const LAKE_MIN_DEPTH_M = 15;
/**
 * The yearly runoff (mm) the river threshold is quoted at: a river needs a catchment of
 * `riverThresholdPct` percent of the land area shedding this much. A drier world therefore has
 * fewer rivers, because the same flow needs a bigger catchment.
 */
export const REFERENCE_RUNOFF_MM = 250;
/** A river drains at least this many cells, whatever the setting says: fewer is not drawable. */
export const MIN_RIVER_CELLS = 4;
/** Fraction of the dryness (PET minus rain, mm) that a river loses per cell it crosses. */
export const TRANSIT_LOSS = 0.15;
/** Open water gives up this share of what the air could take. */
export const OPEN_WATER_FACTOR = 0.9;
/** River size classes 1..4 step up by this factor of flow from the threshold. */
export const RIVER_CLASS_STEP = 4;

const EARTH_RADIUS_KM = 6371;

/** What the air could take from wet ground in a month at this temperature (mm), 0 at or below freezing. */
export function petMonthMm(tempC: number): number {
  return tempC > 0 ? 3.2 * Math.pow(tempC, 1.25) : 0;
}

/**
 * Runoff (mm a year) from rain and potential evaporation, by the Turc-Pike curve: all rain runs
 * off when the air is not thirsty, almost none when it is (a desert), and it varies smoothly.
 */
export function runoffMm(precipMm: number, petMm: number): number {
  if (precipMm <= 0) return 0;
  if (petMm <= 0) return precipMm;
  const r = precipMm / petMm;
  return precipMm - precipMm / Math.sqrt(1 + r * r);
}

/** What `routeWater` works from: plain rasters, so it can be tested without the pipeline. */
export interface WaterInput {
  grid: Grid;
  height: Float32Array;
  seaLevelM: number;
  /** Annual precipitation, mm. */
  precip: Float32Array;
  /** Annual potential evaporation, mm. */
  pet: Float32Array;
  /** Warmest month, deg C: ground that never rises above freezing carries no water. */
  tempMax: Float32Array;
  /** Planet radius in km, for cell areas. */
  radiusKm: number;
  riverThresholdPct: number;
}

export interface WaterResult {
  flow: Float32Array;
  to: Float32Array;
  level: Float32Array;
  lake: Uint8Array;
  river: Uint8Array;
  /** The flow at or above which a land cell is a river. */
  thresholdFlow: number;
  /** For each cell, 1 if it is the outlet of a lake (rivers starting there are not springs). */
  lakeOutlet: Uint8Array;
  /** Lakes, as summaries: cells, area, salt, deepest cell. */
  lakes: LakeInfo[];
  landAreaKm2: number;
}

export interface LakeInfo {
  cells: number[];
  areaKm2: number;
  salt: boolean;
  deepest: number;
  depthM: number;
  levelM: number;
}

/** A binary heap of cells, lowest water level first, ties by the order they were reached. */
class LowestFirst {
  private ids: Int32Array;
  private size = 0;
  constructor(
    private level: Float32Array,
    private seq: Int32Array,
    capacity: number,
  ) {
    this.ids = new Int32Array(capacity);
  }
  get length(): number {
    return this.size;
  }
  private less(a: number, b: number): boolean {
    const la = this.level[a]!;
    const lb = this.level[b]!;
    return la < lb || (la === lb && this.seq[a]! < this.seq[b]!);
  }
  push(cell: number): void {
    const a = this.ids;
    let i = this.size++;
    a[i] = cell;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!this.less(a[i]!, a[up]!)) break;
      const t = a[up]!;
      a[up] = a[i]!;
      a[i] = t;
      i = up;
    }
  }
  pop(): number {
    const a = this.ids;
    const top = a[0]!;
    const last = a[--this.size]!;
    if (this.size > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < this.size && this.less(a[l]!, a[m]!)) m = l;
        if (r < this.size && this.less(a[r]!, a[m]!)) m = r;
        if (m === i) break;
        const t = a[m]!;
        a[m] = a[i]!;
        a[i] = t;
        i = m;
      }
    }
    return top;
  }
}

/**
 * Fills hollows, routes water over the sphere, and decides which cells are rivers and lakes.
 * Pure: the same rasters always give the same result.
 */
export function routeWater(input: WaterInput): WaterResult {
  const { grid, height: h, seaLevelM: sea, precip, pet, tempMax } = input;
  const count = grid.count;
  const nbr = grid.nbr8;
  const r2 = input.radiusKm * input.radiusKm;
  const areaKm2 = (i: number) => grid.area[i]! * r2;
  const isLand = (i: number) => h[i]! > sea;

  // ---- 1. Priority flood: from the shore inland, always the lowest cell reached so far. -----------
  // A hollow is entered over its lowest rim, fills to that rim and drains back out that way.
  // `level` is the filled water surface; `to` is the way each land cell drains.
  const toI = new Int32Array(count).fill(-1);
  const level = new Float32Array(count);
  const seq = new Int32Array(count);
  const seen = new Uint8Array(count);
  const order = new Int32Array(count);
  let orderLen = 0;
  const heap = new LowestFirst(level, seq, count);
  let counter = 0;
  let lowestLand = -1;
  for (let i = 0; i < count; i++) {
    if (isLand(i)) {
      if (lowestLand < 0 || h[i]! < h[lowestLand]!) lowestLand = i;
      continue;
    }
    level[i] = sea;
    seen[i] = 1;
  }
  for (let i = 0; i < count; i++) {
    if (isLand(i)) continue;
    for (let k = 0; k < 8; k++) {
      const j = nbr[i * 8 + k]!;
      if (j !== i && isLand(j)) {
        seq[i] = counter++;
        heap.push(i);
        break;
      }
    }
  }
  if (heap.length === 0 && lowestLand >= 0) {
    // A world with no sea at all: its lowest cell is the one drain.
    seen[lowestLand] = 1;
    level[lowestLand] = h[lowestLand]!;
    seq[lowestLand] = counter++;
    order[orderLen++] = lowestLand;
    heap.push(lowestLand);
  }
  while (heap.length > 0) {
    const i = heap.pop();
    for (let k = 0; k < 8; k++) {
      const j = nbr[i * 8 + k]!;
      if (j === i || seen[j]) continue;
      seen[j] = 1;
      toI[j] = i;
      level[j] = Math.max(h[j]!, level[i]!);
      seq[j] = counter++;
      order[orderLen++] = j;
      heap.push(j);
    }
  }

  // ---- 2. Where it is frozen, and how much each cell sheds. -------------------------------------
  const frozen = new Uint8Array(count);
  const runoff = new Float32Array(count);
  let landAreaKm2 = 0;
  let landCells = 0;
  for (let i = 0; i < count; i++) {
    if (!isLand(i)) continue;
    landCells++;
    landAreaKm2 += areaKm2(i);
    if (tempMax[i]! <= FROZEN_C) frozen[i] = 1;
    else runoff[i] = runoffMm(precip[i]!, pet[i]!);
  }
  // At least a few cells of catchment, so a coarse preview does not make every cell a river.
  const minCatchmentKm2 = landCells > 0 ? (landAreaKm2 / landCells) * MIN_RIVER_CELLS : 0;
  const thresholdFlow =
    Math.max((input.riverThresholdPct / 100) * landAreaKm2, minCatchmentKm2) * REFERENCE_RUNOFF_MM;

  // ---- 3. Lakes: connected cells where the filled level stands above the ground. -----------------
  // The filled level is uniform across one flooded patch (that is what filling does), so a patch
  // is the cells touching each other at the same level.
  const flooded = (i: number) => isLand(i) && level[i]! - h[i]! > 0.5;
  const comp = new Int32Array(count).fill(-2);
  interface Patch {
    cells: number[];
    area: number;
    evap: number;
    maxDepth: number;
    level: number;
    closed: boolean;
    inflow: number;
    budget: number;
    outflow: number;
  }
  const patches: Patch[] = [];
  const stack: number[] = [];
  for (let s = 0; s < count; s++) {
    if (comp[s] !== -2 || !flooded(s)) continue;
    const cells: number[] = [];
    let area = 0;
    let evap = 0;
    let maxDepth = 0;
    let frozenArea = 0;
    comp[s] = -1;
    stack.push(s);
    while (stack.length > 0) {
      const i = stack.pop()!;
      cells.push(i);
      const a = areaKm2(i);
      area += a;
      evap += pet[i]! * OPEN_WATER_FACTOR * a;
      if (frozen[i]) frozenArea += a;
      maxDepth = Math.max(maxDepth, level[i]! - h[i]!);
      for (let k = 0; k < 8; k++) {
        const j = nbr[i * 8 + k]!;
        if (j !== i && comp[j] === -2 && flooded(j) && Math.abs(level[j]! - level[s]!) < 1e-3) {
          comp[j] = -1;
          stack.push(j);
        }
      }
    }
    const big = cells.length >= 2 || area >= 40000;
    if (maxDepth >= LAKE_MIN_DEPTH_M && big && frozenArea < area * 0.5) {
      const id = patches.length;
      for (const c of cells) comp[c] = id;
      patches.push({
        cells,
        area,
        evap,
        maxDepth,
        level: level[s]!,
        closed: false,
        inflow: 0,
        budget: evap,
        outflow: 0,
      });
    }
  }
  // Shallow patches are marsh, not lakes: they stay -1 and route like any ground.
  for (let i = 0; i < count; i++) if (comp[i] === -2) comp[i] = -1;

  // ---- 4. Route the water, upstream first. -------------------------------------------------------
  // Each cell passes on what comes in plus what it sheds, less what the air takes from a stream
  // crossing dry ground. A lake's outlet takes the lake's evaporation off first: if that is more
  // than arrives, the basin is closed (salt) and nothing leaves.
  const flow = new Float32Array(count);
  const acc = new Float64Array(count);
  const lakeOutlet = new Uint8Array(count);
  for (let k = orderLen - 1; k >= 0; k--) {
    const i = order[k]!;
    if (frozen[i]) continue;
    const a = areaKm2(i);
    const p = comp[i]!;
    // Rain on a lake all stays on it; on ground only the runoff does.
    let total = acc[i]!;
    if (p < 0 && precip[i]! < pet[i]!) {
      // A stream crossing ground drier than the air is thirsty loses some of what it carries.
      total -= Math.min(total, TRANSIT_LOSS * (pet[i]! - precip[i]!) * a);
    }
    total += (p >= 0 ? precip[i]! : runoff[i]!) * a;
    const down = toI[i]!;
    if (p >= 0) {
      const patch = patches[p]!;
      if (down < 0 || comp[down] !== p) {
        lakeOutlet[i] = 1;
        patch.inflow += total;
        const take = Math.min(total, patch.budget);
        patch.budget -= take;
        total -= take;
        patch.outflow += total;
      }
    }
    flow[i] = total;
    if (down >= 0 && isLand(down)) acc[down] = acc[down]! + total;
  }

  // ---- 5. Lake and river rasters. ----------------------------------------------------------------
  const lake = new Uint8Array(count);
  const lvl = new Float32Array(count);
  for (let i = 0; i < count; i++) lvl[i] = isLand(i) ? level[i]! : sea;
  const lakes: LakeInfo[] = [];
  for (const patch of patches) {
    // Until it proves to be a lake, the water in a patch is only the ground.
    for (const c of patch.cells) lvl[c] = h[c]!;
    console.log("PATCH", patch.cells.length, patch.area, patch.evap, patch.inflow, patch.closed);
    // Closed when, after the lake has taken what its surface gives to the air, nothing leaves.
    patch.closed = patch.outflow <= 0;
    const live = patch.cells.filter((c) => !frozen[c]);
    if (live.length === 0) continue;
    // Too little water reaching the hollow: a dry pit, not a lake.
    if (patch.inflow < 0.25 * thresholdFlow && !patch.closed) continue;
    let shown = live;
    let surface = patch.level;
    if (patch.closed) {
      // The lake can only be as big as the water arriving can keep wet: fill the deepest cells.
      const share = clamp(patch.inflow / patch.evap, 0, 1);
      const want = share * patch.area;
      const byDepth = [...live].sort((p, q) => h[p]! - h[q]! || p - q);
      const picked: number[] = [];
      let got = 0;
      for (const c of byDepth) {
        if (got >= want) break;
        picked.push(c);
        got += areaKm2(c);
      }
      if (picked.length === 0 || want < 0.5 * areaKm2(byDepth[0]!)) {
        continue;
      }
      shown = picked;
      surface = h[picked[picked.length - 1]!]!;
    }
    let deepest = shown[0]!;
    let areaSum = 0;
    for (const c of shown) {
      lake[c] = patch.closed ? 2 : 1;
      lvl[c] = surface;
      areaSum += areaKm2(c);
      if (surface - h[c]! > surface - h[deepest]!) deepest = c;
    }
    lakes.push({
      cells: shown,
      areaKm2: areaSum,
      salt: patch.closed,
      deepest,
      depthM: surface - h[deepest]!,
      levelM: surface,
    });
  }
  lakes.sort((a, b) => b.areaKm2 - a.areaKm2 || a.deepest - b.deepest);

  const river = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    if (!isLand(i) || frozen[i] || lake[i] || thresholdFlow <= 0) continue;
    if (flow[i]! < thresholdFlow) continue;
    let cls = 1;
    let bar = thresholdFlow * RIVER_CLASS_STEP;
    while (cls < 4 && flow[i]! >= bar) {
      cls++;
      bar *= RIVER_CLASS_STEP;
    }
    river[i] = cls;
  }
  const to = new Float32Array(count);
  for (let i = 0; i < count; i++) to[i] = isLand(i) ? toI[i]! : -1;
  return {
    flow,
    to,
    level: lvl,
    lake,
    river,
    thresholdFlow,
    lakeOutlet,
    lakes,
    landAreaKm2,
  };
}

const vec = (g: Grid, i: number): Vec3 => [g.x[i]!, g.y[i]!, g.z[i]!];

/** A river from a source cell, as it will be drawn, before it is turned into a feature. */
interface Course {
  cells: number[];
  /** Extra end point beyond the last cell (the shore, for a river reaching the sea). */
  mouth: Vec3 | null;
  endsAt: "sea" | "river" | "lake" | "dry";
  flow: number;
  maxClass: number;
  source: number;
}

/** Turns the rasters into river courses: source to the sea, to the river it joins, or to where it dries out. */
function riverCourses(grid: Grid, w: WaterResult, h: Float32Array, sea: number): Course[] {
  const { river, flow, to, lake } = w;
  const count = grid.count;
  // The bigger of the rivers feeding a river cell is its main stem; the rest are tributaries.
  const main = new Int32Array(count).fill(-1);
  const fed = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    if (!river[i]) continue;
    const d = to[i]!;
    if (d < 0 || !river[d]) continue;
    fed[d] = 1;
    const m = main[d]!;
    if (m < 0 || flow[i]! > flow[m]! || (flow[i]! === flow[m]! && i < m)) main[d] = i;
  }
  const courses: Course[] = [];
  for (let s = 0; s < count; s++) {
    if (!river[s] || fed[s]) continue;
    const cells = [s];
    let cur = s;
    let mouth: Vec3 | null = null;
    let endsAt: Course["endsAt"] = "dry";
    for (let guard = 0; guard < count; guard++) {
      const nxt = to[cur]!;
      if (nxt < 0) break;
      if (h[nxt]! <= sea) {
        // Half way to the sea cell: the river meets the shore, not the middle of the water.
        mouth = normalise([
          (grid.x[cur]! + grid.x[nxt]!) / 2,
          (grid.y[cur]! + grid.y[nxt]!) / 2,
          (grid.z[cur]! + grid.z[nxt]!) / 2,
        ]);
        endsAt = "sea";
        break;
      }
      if (river[nxt]) {
        cells.push(nxt);
        if (main[nxt] === cur) {
          cur = nxt;
          continue;
        }
        endsAt = "river";
        break;
      }
      if (lake[nxt]) {
        cells.push(nxt);
        endsAt = "lake";
      }
      break;
    }
    // The flow of the river's own last cell (not of the river it joined).
    let own = cells.length - 1;
    while (own > 0 && !river[cells[own]!]) own--;
    if (endsAt === "river" && own > 0) own--;
    let maxClass = 1;
    for (const c of cells) maxClass = Math.max(maxClass, river[c]!);
    courses.push({
      cells,
      mouth,
      endsAt,
      flow: flow[cells[own]!]!,
      maxClass,
      source: s,
    });
  }
  return courses;
}

/** Great-circle length of a path of unit vectors, in km. */
function pathKm(points: readonly Vec3[], radiusKm: number): number {
  let sum = 0;
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1]!;
    const b = points[k]!;
    const d = clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1);
    sum += Math.acos(d);
  }
  return sum * radiusKm;
}

/** How many river features to keep: about 80 at full resolution, fewer at the preview. */
export function maxRiverFeatures(n: number): number {
  return Math.round(80 * clamp(n / 96, 0.25, 1));
}

/** Builds the stage's features: rivers, lakes, springs and deltas. */
function buildFeatures(
  grid: Grid,
  w: WaterResult,
  h: Float32Array,
  sea: number,
  seed: number,
  radiusKm: number,
): Feature[] {
  const features: Feature[] = [];
  const used = new Set<string>();
  const idFor = (kind: string, p: Vec3): string => {
    let id = featureId(seed, kind, p);
    for (let k = 2; used.has(id); k++) id = `${featureId(seed, kind, p)}-${k}`;
    used.add(id);
    return id;
  };

  const courses = riverCourses(grid, w, h, sea)
    .filter((c) => c.cells.length >= 2)
    .sort((a, b) => b.flow - a.flow || a.source - b.source)
    .slice(0, maxRiverFeatures(grid.n));
  const deltas: Course[] = [];
  for (const c of courses) {
    const points = c.cells.map((i) => vec(grid, i));
    if (c.mouth) points.push(c.mouth);
    let navFrom = -1;
    for (let k = 0; k < c.cells.length; k++) {
      if (w.river[c.cells[k]!]! >= 3) {
        navFrom = k;
        break;
      }
    }
    features.push({
      id: idFor("river", points[points.length - 1]!),
      kind: "river",
      stage: "water",
      geom: "path",
      points,
      props: {
        flow: c.flow,
        length: Math.round(pathKm(points, radiusKm)),
        navigable: navFrom >= 0,
        navigableFrom: navFrom,
        sizeClass: c.maxClass,
        endsAt: c.endsAt,
        cells: c.cells.length,
      },
    });
    if (!w.lakeOutlet[c.source]) {
      // A river that only starts because a lake overflows has no spring of its own.
      features.push({
        id: idFor("spring", points[0]!),
        kind: "spring",
        stage: "water",
        geom: "point",
        position: points[0]!,
        props: { flow: w.flow[c.source]! },
      });
    }
    if (c.endsAt === "sea" && c.maxClass >= 3) deltas.push(c);
  }
  for (const c of deltas.slice(0, 12)) {
    const last = c.cells[c.cells.length - 1]!;
    features.push({
      id: idFor("delta", vec(grid, last)),
      kind: "delta",
      stage: "water",
      geom: "point",
      position: c.mouth ?? vec(grid, last),
      props: { flow: c.flow },
    });
  }
  for (const l of w.lakes.slice(0, 40)) {
    const p = vec(grid, l.deepest);
    features.push({
      id: idFor("lake", p),
      kind: "lake",
      stage: "water",
      geom: "point",
      position: p,
      props: {
        cells: l.cells.length,
        areaKm2: Math.round(l.areaKm2),
        salt: l.salt,
        depthM: Math.round(l.depthM),
        levelM: Math.round(l.levelM),
      },
    });
  }
  return features;
}

/** Reads the climate rasters and works out potential evaporation and the warmest month. */
function climateFields(ctx: StageContext): { pet: Float32Array; tempMax: Float32Array } {
  const count = ctx.grid.count;
  const pet = new Float32Array(count);
  for (let m = 1; m <= 12; m++) {
    const t = ctx.raster(monthLayerId("climate", "temp", m));
    for (let i = 0; i < count; i++) pet[i] = pet[i]! + petMonthMm(t[i]!);
  }
  return { pet, tempMax: ctx.raster("climate.temp.max") as Float32Array };
}

export const waterStage: StageDef = {
  id: "water",
  number: 5,
  title: "Water",
  deps: ["height", "climate"],
  built: true,
  mvp: true,
  inputsOf: (i) => ({
    settings: i.stages.water,
    seaLevelM: i.planet.seaLevelM,
    radiusEarth: i.planet.radiusEarth,
    events: i.events,
  }),
  run: (ctx) => {
    ctx.progress(0, "Reading heights and climate");
    const height = ctx.raster("height.v0") as Float32Array;
    const precip = ctx.raster("climate.precip.annual") as Float32Array;
    const { pet, tempMax } = climateFields(ctx);
    ctx.throwIfCancelled();
    ctx.progress(0.2, "Filling hollows and routing water");
    const radiusKm = EARTH_RADIUS_KM * ctx.inputs.planet.radiusEarth;
    const sea = ctx.inputs.planet.seaLevelM;
    const w = routeWater({
      grid: ctx.grid,
      height,
      seaLevelM: sea,
      precip,
      pet,
      tempMax,
      radiusKm,
      riverThresholdPct: ctx.inputs.stages.water.riverThresholdPct,
    });
    ctx.throwIfCancelled();
    ctx.progress(0.8, "Tracing rivers and lakes");
    const features = buildFeatures(ctx.grid, w, height, sea, ctx.inputs.seed, radiusKm);
    ctx.progress(1);
    return {
      rasters: {
        "water.flow": w.flow,
        "water.to": w.to,
        "water.level": w.level,
        "water.lake": w.lake,
        "water.river": w.river,
      },
      features,
    };
  },
};
