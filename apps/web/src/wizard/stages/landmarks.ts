/**
 * Stage 9, landmarks: the places of the world worth a name, picked out of what the earlier stages
 * made. Everything here is a point, derived from the rasters and from the rivers of the water
 * stage, and deterministic: the same world gives the same landmarks, in the same order, with ids
 * from `featureId` that the pipeline keeps steady across regeneration (so names and encyclopedia
 * links hung on them survive a re-run).
 *
 * Kinds: `range` (the high point of a mountain range), `river-mouth`, `river-source`,
 * `waterfall` (a steep step of a river), `island`, `cape`, `bay`, `strait`, and the centres of the
 * biggest `desert`, `forest` and `ice-cap`. The biggest lakes are already `lake` features of the
 * water stage and can be named like any other, so they are not made twice here.
 *
 * From the ice, the erosion and the water: `glacier` (a lasting ice field on mountains, smaller than
 * an ice cap), `canyon` (a river that has cut deep, needs the erosion stage), `badlands` (dry,
 * much-eroded ground), `floodplain` (a wide lowland of silt beside a great river) and `oasis`
 * (fresh water in a desert, or the end of a river that dies there). In myth mode `wonder` marks
 * the world's superlatives: its highest summit, its deepest canyon, its greatest falls.
 *
 * From the tectonic plates, when that optional stage has been run: `volcano` (on the arc of a
 * subduction zone, or on a hotspot's island chain). Not derived: mountain passes between plates'
 * ranges, and caves, which need rock types.
 *
 * "How many" is one setting, few / normal / many; it scales how many of each kind are kept.
 */
import { featureId } from "../core/edits.ts";
import { type Grid, distance } from "../core/grid.ts";
import { type StageContext, type StageDef, listStages } from "../core/pipeline.ts";
import { type Vec3, clamp, normalise } from "../core/util.ts";
import { type Feature, type LandmarkAmount } from "../core/worldState.ts";
import { FOREST, ICE, JUNGLE, ROCK, SAND, SCRUB, TAIGA } from "./biomes.ts";
import { heightsOf } from "./erosion.ts";
import { plateFeatures, plateLayer } from "./plates.ts";

const EARTH_RADIUS_KM = 6371;

/** The landmark kinds, in the order the panel lists them, with how they read in words. */
export const LANDMARK_KINDS: Record<string, { singular: string; plural: string }> = {
  range: { singular: "Mountain range", plural: "Mountain ranges" },
  "river-mouth": { singular: "River mouth", plural: "River mouths" },
  "river-source": { singular: "River source", plural: "River sources" },
  waterfall: { singular: "Waterfall", plural: "Waterfalls" },
  island: { singular: "Island", plural: "Islands" },
  cape: { singular: "Cape", plural: "Capes" },
  bay: { singular: "Bay", plural: "Bays" },
  strait: { singular: "Strait", plural: "Straits" },
  desert: { singular: "Desert", plural: "Deserts" },
  forest: { singular: "Forest", plural: "Forests" },
  "ice-cap": { singular: "Ice cap", plural: "Ice caps" },
  glacier: { singular: "Glacier", plural: "Glaciers" },
  canyon: { singular: "Canyon", plural: "Canyons" },
  badlands: { singular: "Badlands", plural: "Badlands" },
  floodplain: { singular: "Floodplain", plural: "Floodplains" },
  oasis: { singular: "Oasis", plural: "Oases" },
  volcano: { singular: "Volcano", plural: "Volcanoes" },
  wonder: { singular: "Natural wonder", plural: "Natural wonders" },
  // A moon's own (see stages/moon.ts).
  crater: { singular: "Crater", plural: "Craters" },
  massif: { singular: "Massif", plural: "Massifs" },
  plain: { singular: "Plain", plural: "Plains" },
};

/** How many of each kind are kept for each amount: [few, normal, many]. */
export const LANDMARK_COUNTS: Record<string, readonly [number, number, number]> = {
  range: [2, 4, 8],
  "river-mouth": [2, 4, 8],
  "river-source": [2, 4, 8],
  waterfall: [1, 3, 6],
  island: [2, 4, 8],
  cape: [1, 3, 6],
  bay: [1, 3, 6],
  strait: [1, 2, 4],
  desert: [1, 2, 3],
  forest: [1, 2, 3],
  "ice-cap": [1, 1, 2],
  glacier: [1, 3, 5],
  canyon: [1, 2, 4],
  badlands: [1, 2, 3],
  floodplain: [1, 2, 3],
  oasis: [1, 2, 4],
  volcano: [2, 4, 8],
  wonder: [1, 2, 4],
  crater: [4, 8, 16],
  massif: [2, 4, 8],
  plain: [1, 2, 4],
};

const AMOUNT_INDEX: Record<LandmarkAmount, 0 | 1 | 2> = { few: 0, normal: 1, many: 2 };
export const landmarkCount = (kind: string, amount: LandmarkAmount): number =>
  LANDMARK_COUNTS[kind]?.[AMOUNT_INDEX[amount]] ?? 0;

/** A candidate for a landmark: a cell (or a point between cells), how much it counts, what it knows. */
interface Candidate {
  cell: number;
  position?: Vec3;
  score: number;
  props: Record<string, unknown>;
}

const vecOf = (g: Grid, i: number): Vec3 => [g.x[i]!, g.y[i]!, g.z[i]!];

/** The best candidates first, each at least `apart` radians from every one already taken. */
export function pickSpaced(
  grid: Grid,
  candidates: readonly Candidate[],
  count: number,
  apart: number,
): Candidate[] {
  const sorted = [...candidates].sort((a, b) => b.score - a.score || a.cell - b.cell);
  const out: Candidate[] = [];
  for (const c of sorted) {
    if (out.length >= count) break;
    if (out.every((o) => distance(grid, o.cell, c.cell) >= apart)) out.push(c);
  }
  return out;
}

/** Connected groups of cells for which `member` is true (8-neighbour), each as a list of cells. */
export function components(grid: Grid, member: (i: number) => boolean, eight = true): number[][] {
  const seen = new Uint8Array(grid.count);
  const out: number[][] = [];
  const step = eight ? 8 : 4;
  const nbr = eight ? grid.nbr8 : grid.nbr4;
  for (let s = 0; s < grid.count; s++) {
    if (seen[s] || !member(s)) continue;
    const cells: number[] = [];
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      cells.push(i);
      for (let k = 0; k < step; k++) {
        const j = nbr[i * step + k]!;
        if (!seen[j] && member(j)) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    out.push(cells);
  }
  return out;
}

const areaOf = (g: Grid, cells: readonly number[], radiusKm: number): number => {
  let a = 0;
  for (const c of cells) a += g.area[c]!;
  return a * radiusKm * radiusKm;
};

/** The cell of a group nearest the area-weighted middle of the whole group. */
export function centreCell(g: Grid, cells: readonly number[]): number {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const c of cells) {
    x += g.x[c]! * g.area[c]!;
    y += g.y[c]! * g.area[c]!;
    z += g.z[c]! * g.area[c]!;
  }
  const len = Math.hypot(x, y, z);
  if (len < 1e-9) return cells[0]!;
  const m: Vec3 = [x / len, y / len, z / len];
  let best = cells[0]!;
  let bestDot = -2;
  for (const c of cells) {
    const d = g.x[c]! * m[0] + g.y[c]! * m[1] + g.z[c]! * m[2];
    if (d > bestDot) {
      bestDot = d;
      best = c;
    }
  }
  return best;
}

/** What the detectors read. */
export interface Terrain {
  grid: Grid;
  height: Float32Array;
  sea: number;
  radiusKm: number;
  biome: Uint8Array | null;
  river: Uint8Array | null;
  flow: Float32Array | null;
  to: Float32Array | null;
  rivers: readonly Feature[];
  /** The springs of the water stage, which can feed an oasis. */
  springs?: readonly Feature[];
  /** From the climate stage: permanent ice in metres, rain a year in mm, mean temperature. */
  ice?: Float32Array | null;
  precip?: Float32Array | null;
  tempMean?: Float32Array | null;
  lake?: Uint8Array | null;
  /** From the erosion stage, when it has run: metres of rock taken from and silt laid on each cell. */
  removed?: Float32Array | null;
  deposited?: Float32Array | null;
  /** Myth mode adds the natural wonders. */
  mythMode?: boolean;
  /** From the tectonics stage, when it has run: what makes volcanoes. */
  tectonic?:
    | {
        /** Where plumes stand: how strongly each cell is touched by a hotspot's chain (0..1). */
        hot: Float32Array | Uint8Array;
        /** How much each cell was raised by the plates (0..1). */
        uplift: Float32Array | Uint8Array;
        /** Points along the subduction zones (the records), unit vectors. */
        arcs: readonly Vec3[];
      }
    | null
    | undefined;
}

const isLand = (t: Terrain, i: number): boolean => t.height[i]! > t.sea;

/** The high point of each mountain range: a connected stretch of high ground. */
function ranges(t: Terrain): Candidate[] {
  const { grid: g, height: h, sea } = t;
  let top = sea;
  for (let i = 0; i < g.count; i++) if (h[i]! > top) top = h[i]!;
  const rise = top - sea;
  if (rise < 600) return [];
  const floor = sea + Math.max(500, rise * 0.4);
  const out: Candidate[] = [];
  for (const cells of components(g, (i) => h[i]! >= floor)) {
    let peak = cells[0]!;
    for (const c of cells) if (h[c]! > h[peak]! || (h[c] === h[peak] && c < peak)) peak = c;
    const areaKm2 = areaOf(g, cells, t.radiusKm);
    out.push({
      cell: peak,
      score: (h[peak]! - sea) * Math.sqrt(cells.length),
      props: { heightM: Math.round(h[peak]! - sea), areaKm2: Math.round(areaKm2) },
    });
  }
  return out;
}

/**
 * Volcanoes: the high ground on the arc behind a subduction zone, and the islands and highlands a
 * hotspot's plume has built. Read from the plates' records, so a world without tectonics has none.
 */
function volcanoes(t: Terrain): Candidate[] {
  const tec = t.tectonic;
  if (!tec) return [];
  const { grid: g, height: h, sea } = t;
  const near = Math.cos(0.11);
  const out: Candidate[] = [];
  for (let i = 0; i < g.count; i++) {
    if (!isLand(t, i)) continue;
    const up = h[i]! - sea;
    if (tec.hot[i]! >= 0.5) {
      out.push({
        cell: i,
        score: 4000 + tec.hot[i]! * 3000 + up,
        props: { heightM: Math.round(up), origin: "hotspot" },
      });
      continue;
    }
    if (tec.uplift[i]! < 0.25 || up < 600) continue;
    const x = g.x[i]!;
    const y = g.y[i]!;
    const z = g.z[i]!;
    if (tec.arcs.some((a) => a[0] * x + a[1] * y + a[2] * z >= near)) {
      out.push({
        cell: i,
        score: up,
        props: { heightM: Math.round(up), origin: "subduction zone" },
      });
    }
  }
  return out;
}

/** The mouths and sources of the greatest rivers. */
function riverEnds(t: Terrain, at: "mouth" | "source"): Candidate[] {
  const out: Candidate[] = [];
  for (const f of t.rivers) {
    if (f.geom !== "path" || f.points.length < 2) continue;
    if (at === "mouth" && f.props["endsAt"] !== "sea") continue;
    const flow = typeof f.props["flow"] === "number" ? f.props["flow"] : 0;
    const p = at === "mouth" ? f.points[f.points.length - 1]! : f.points[0]!;
    const cell = nearestCell(t.grid, p);
    out.push({
      cell,
      position: p,
      score: flow,
      props: {
        flow,
        lengthKm: f.props["length"] ?? 0,
        navigable: f.props["navigable"] === true,
      },
    });
  }
  return out;
}

/** The cell whose centre is nearest a point (a scan: only used a few dozen times). */
function nearestCell(g: Grid, p: Vec3): number {
  let best = 0;
  let bestDot = -2;
  for (let i = 0; i < g.count; i++) {
    const d = g.x[i]! * p[0] + g.y[i]! * p[1] + g.z[i]! * p[2];
    if (d > bestDot) {
      bestDot = d;
      best = i;
    }
  }
  return best;
}

/** Steep steps of rivers: the biggest drops between a river cell and the one it flows to. */
function waterfalls(t: Terrain): Candidate[] {
  const { grid: g, height: h, river, to, flow } = t;
  if (!river || !to) return [];
  const out: Candidate[] = [];
  for (let i = 0; i < g.count; i++) {
    if (!river[i] || !isLand(t, i)) continue;
    const j = to[i]!;
    if (j < 0 || j === i || j >= g.count) continue;
    const drop = h[i]! - h[j]!;
    // A step that matters: over a hundred metres in one cell, on a river that is a river.
    if (drop < 100 || river[i]! < 2) continue;
    const mid = normalise([g.x[i]! + g.x[j]!, g.y[i]! + g.y[j]!, g.z[i]! + g.z[j]!]) as Vec3;
    out.push({
      cell: i,
      position: mid,
      score: drop * (1 + Math.log10(1 + (flow?.[i] ?? 0))),
      props: { dropM: Math.round(drop), flow: flow?.[i] ?? 0 },
    });
  }
  return out;
}

/** Land components other than the continents: the big islands. */
function islands(t: Terrain): Candidate[] {
  const { grid: g } = t;
  const out: Candidate[] = [];
  const continent = 4 * Math.PI * 0.03;
  for (const cells of components(g, (i) => isLand(t, i))) {
    let a = 0;
    for (const c of cells) a += g.area[c]!;
    if (a >= continent || cells.length < 2) continue;
    out.push({
      cell: centreCell(g, cells),
      score: a,
      props: { areaKm2: Math.round(a * t.radiusKm * t.radiusKm) },
    });
  }
  return out;
}

/** Share of the area within `radius` radians of a cell that is land. */
function landShare(t: Terrain, c: number, radius: number): number {
  const { grid: g } = t;
  const cos = Math.cos(radius);
  const seen = new Set<number>([c]);
  const queue = [c];
  let land = 0;
  let all = 0;
  while (queue.length) {
    const i = queue.pop()!;
    const a = g.area[i]!;
    all += a;
    if (isLand(t, i)) land += a;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (seen.has(j)) continue;
      if (g.x[j]! * g.x[c]! + g.y[j]! * g.y[c]! + g.z[j]! * g.z[c]! < cos) continue;
      seen.add(j);
      queue.push(j);
    }
  }
  return all > 0 ? land / all : 0;
}

/** Capes (land that juts into the sea) and bays (sea that land wraps round). */
function coasts(t: Terrain): { capes: Candidate[]; bays: Candidate[] } {
  const { grid: g } = t;
  const radius = clamp(g.cellWidth * 6, 0.12, 0.22);
  const capes: Candidate[] = [];
  const bays: Candidate[] = [];
  for (let i = 0; i < g.count; i++) {
    const land = isLand(t, i);
    let edge = false;
    for (let k = 0; k < 8 && !edge; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (j !== i && isLand(t, j) !== land) edge = true;
    }
    if (!edge) continue;
    const share = landShare(t, i, radius);
    if (land && share < 0.4)
      capes.push({ cell: i, score: 1 - share, props: { landShare: round2(share) } });
    if (!land && share > 0.6)
      bays.push({ cell: i, score: share, props: { landShare: round2(share) } });
  }
  return { capes, bays };
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * Straits: sea between two different landmasses that is narrow. Every sea cell is given the
 * landmass it is nearest and how many steps away that is (a flood from the land); where two
 * neighbouring sea cells belong to different landmasses, the water between them is a strait.
 */
function straits(t: Terrain): Candidate[] {
  const { grid: g } = t;
  const comps = components(g, (i) => isLand(t, i));
  const owner = new Int32Array(g.count).fill(-1);
  const steps = new Int32Array(g.count).fill(-1);
  const queue: number[] = [];
  comps.forEach((cells, id) => {
    if (cells.length < 2) return;
    for (const c of cells) {
      owner[c] = id;
      steps[c] = 0;
      queue.push(c);
    }
  });
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]!;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (steps[j]! >= 0 || isLand(t, j)) continue;
      owner[j] = owner[i]!;
      steps[j] = steps[i]! + 1;
      queue.push(j);
    }
  }
  const narrow = Math.max(0.07, g.cellWidth * 2.5);
  const out: Candidate[] = [];
  for (let i = 0; i < g.count; i++) {
    if (isLand(t, i) || owner[i]! < 0) continue;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (j === i || isLand(t, j) || owner[j]! < 0 || owner[j] === owner[i]) continue;
      const width = (steps[i]! + steps[j]! + 1) * g.cellWidth;
      if (width > narrow) continue;
      out.push({ cell: i, score: 1 / width, props: { widthKm: Math.round(width * t.radiusKm) } });
      break;
    }
  }
  return out;
}

/** The biggest connected stretches of some biomes, as one candidate each at their middle. */
function biomeCentres(t: Terrain, classes: readonly number[], onLand: boolean): Candidate[] {
  const { grid: g, biome } = t;
  if (!biome) return [];
  const want = new Set(classes);
  const out: Candidate[] = [];
  const least = 4 * Math.PI * 0.003;
  for (const cells of components(g, (i) => want.has(biome[i]!) && (!onLand || isLand(t, i)))) {
    let a = 0;
    for (const c of cells) a += g.area[c]!;
    if (a < least || cells.length < 3) continue;
    out.push({
      cell: centreCell(g, cells),
      score: a,
      props: { areaKm2: Math.round(a * t.radiusKm * t.radiusKm) },
    });
  }
  return out;
}

/** Ice over this many square kilometres is an ice cap; less, lying on mountains, is a glacier. */
export const ICE_CAP_MIN_KM2 = 50_000;

/**
 * The area from which ice is a cap on this grid: 50,000 km², but never less than two cells, so
 * that on a coarse grid (a cell there is far more than 50,000 km²) a lone cell of ice is still a
 * glacier and the same ice has the same kind at every resolution.
 */
const iceCapMinKm2 = (t: Terrain): number =>
  Math.max(ICE_CAP_MIN_KM2, (2 * 4 * Math.PI * t.radiusKm * t.radiusKm) / t.grid.count);

/**
 * Lasting ice on high ground that is smaller than an ice cap: a glacier at its thickest point. A
 * cell of the grid is thousands of square kilometres, so a glacier's own size is not given: it is
 * ice in a valley, and the thickness says how much.
 */
function glaciers(t: Terrain): Candidate[] {
  const { grid: g, ice } = t;
  if (!ice) return [];
  const out: Candidate[] = [];
  for (const cells of components(g, (i) => ice[i]! > 0)) {
    let thick = cells[0]!;
    let mean = 0;
    for (const c of cells) {
      mean += (t.height[c]! - t.sea) / cells.length;
      if (ice[c]! > ice[thick]!) thick = c;
    }
    // A big sheet is an ice cap; a glacier lies on mountains.
    if (areaOf(g, cells, t.radiusKm) > iceCapMinKm2(t) || mean < 700) continue;
    out.push({
      cell: thick,
      score: ice[thick]! * Math.sqrt(cells.length),
      props: { thicknessM: Math.round(ice[thick]!) },
    });
  }
  return out;
}

/** Ice areas over 50,000 km²: ice caps, each at its middle. The one with the most ice ranks first. */
function iceCaps(t: Terrain): Candidate[] {
  const { grid: g, ice } = t;
  if (!ice) return biomeCentres(t, [ICE], true);
  const out: Candidate[] = [];
  for (const cells of components(g, (i) => ice[i]! > 0)) {
    const areaKm2 = areaOf(g, cells, t.radiusKm);
    if (areaKm2 <= iceCapMinKm2(t)) continue;
    let thick = 0;
    for (const c of cells) thick = Math.max(thick, ice[c]!);
    out.push({
      cell: centreCell(g, cells),
      score: areaKm2,
      props: { areaKm2: Math.round(areaKm2), thicknessM: Math.round(thick) },
    });
  }
  return out;
}

/** Rivers that have cut deep: the deepest cuts of the erosion stage on cells that are rivers. */
function canyons(t: Terrain): Candidate[] {
  const { grid: g, removed, river, flow } = t;
  if (!removed || !river) return [];
  const out: Candidate[] = [];
  for (let i = 0; i < g.count; i++) {
    if (!isLand(t, i) || river[i]! < 2 || removed[i]! < 120) continue;
    out.push({
      cell: i,
      score: removed[i]! * (1 + Math.log10(1 + (flow?.[i] ?? 0))),
      props: { depthM: Math.round(removed[i]!), flow: flow?.[i] ?? 0 },
    });
  }
  return out;
}

/** Dry ground that water has worn: much-eroded land where little rain falls. */
function badlands(t: Terrain): Candidate[] {
  const { grid: g, removed, precip, tempMean } = t;
  if (!removed || !precip) return [];
  const dry = (i: number) =>
    isLand(t, i) && precip[i]! < 450 && (tempMean?.[i] ?? 10) > 2 && removed[i]! >= 25;
  const out: Candidate[] = [];
  for (const cells of components(g, dry)) {
    if (cells.length < 3) continue;
    let cut = 0;
    for (const c of cells) cut += removed[c]!;
    out.push({
      cell: centreCell(g, cells),
      score: cut,
      props: {
        areaKm2: Math.round(areaOf(g, cells, t.radiusKm)),
        meanCutM: Math.round(cut / cells.length),
      },
    });
  }
  return out;
}

/** Wide, flat lowland beside a great river, where silt has been laid down. */
function floodplains(t: Terrain): Candidate[] {
  const { grid: g, river, deposited } = t;
  if (!river) return [];
  const nearRiver = (i: number): boolean => {
    if (river[i]! >= 2) return true;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (j !== i && river[j]! >= 2) return true;
    }
    return false;
  };
  // Flat is a slope (80 m over a 100 km cell), so it means the same at any resolution.
  const flatRise = 0.0008 * g.cellWidth * t.radiusKm * 1000;
  const plain = (i: number): boolean => {
    if (!isLand(t, i) || t.height[i]! - t.sea > 350 || !nearRiver(i)) return false;
    if (deposited && deposited[i]! < 3) return false;
    let rise = 0;
    for (let k = 0; k < 8; k++) {
      const j = g.nbr8[i * 8 + k]!;
      if (j !== i) rise = Math.max(rise, Math.abs(t.height[j]! - t.height[i]!));
    }
    return rise <= flatRise;
  };
  const out: Candidate[] = [];
  for (const cells of components(g, plain)) {
    if (cells.length < 3) continue;
    out.push({
      cell: centreCell(g, cells),
      score: areaOf(g, cells, 1),
      props: { areaKm2: Math.round(areaOf(g, cells, t.radiusKm)) },
    });
  }
  return out;
}

/** The most grid cells a lake may fill and still be an oasis: bigger water is a lake, not an oasis. */
const OASIS_MAX_CELLS = 3;

/**
 * A spring or a lake in a desert. An oasis is a few kilometres across, far below one cell of the
 * grid, so it is given no area: it says what feeds it ("lake-fed", "spring-fed").
 */
function oases(t: Terrain): Candidate[] {
  const { grid: g, biome, precip } = t;
  if (!biome) return [];
  const desert = (i: number) => biome[i] === SAND || biome[i] === ROCK || biome[i] === SCRUB;
  const out: Candidate[] = [];
  if (t.lake) {
    const lake = t.lake;
    for (const cells of components(g, (i) => lake[i] === 1)) {
      if (cells.length > OASIS_MAX_CELLS) continue;
      const dry = cells.filter((c) => desert(c) || (precip?.[c] ?? 1000) < 250).length;
      if (dry < cells.length * 0.6) continue;
      out.push({
        cell: centreCell(g, cells),
        score: 1000 + areaOf(g, cells, 1),
        props: { source: "lake" },
      });
    }
  }
  for (const f of t.springs ?? []) {
    if (f.geom !== "point") continue;
    const cell = nearestCell(g, f.position);
    if (!isLand(t, cell) || !(desert(cell) || (precip?.[cell] ?? 1000) < 250)) continue;
    out.push({ cell, position: f.position, score: 500, props: { source: "spring" } });
  }
  for (const f of t.rivers) {
    if (f.geom !== "path" || f.props["endsAt"] !== "dry" || f.points.length < 2) continue;
    const end = f.points[f.points.length - 1]!;
    const cell = nearestCell(g, end);
    if (!desert(cell) && (precip?.[cell] ?? 1000) >= 300) continue;
    const flow = typeof f.props["flow"] === "number" ? f.props["flow"] : 0;
    out.push({
      cell,
      position: end,
      score: 100 + Math.log10(1 + flow),
      props: { source: "spring" },
    });
  }
  return out;
}

/** The landmarks of a world, from plain inputs, so they can be tested without the pipeline. */
export function findLandmarks(t: Terrain, seed: number, amount: LandmarkAmount): Feature[] {
  const g = t.grid;
  const found: { kind: string; picks: Candidate[] }[] = [];
  const take = (kind: string, all: Candidate[], apart: number) =>
    found.push({ kind, picks: pickSpaced(g, all, landmarkCount(kind, amount), apart) });
  take("range", ranges(t), 0.2);
  take("river-mouth", riverEnds(t, "mouth"), 0.12);
  take("river-source", riverEnds(t, "source"), 0.12);
  take("waterfall", waterfalls(t), 0.1);
  take("island", islands(t), 0.1);
  const { capes, bays } = coasts(t);
  take("cape", capes, 0.2);
  take("bay", bays, 0.2);
  take("strait", straits(t), 0.2);
  take("desert", biomeCentres(t, [SAND, ROCK], true), 0.3);
  take("forest", biomeCentres(t, [FOREST, JUNGLE, TAIGA], true), 0.3);
  take("ice-cap", iceCaps(t), 0.3);
  take("glacier", glaciers(t), 0.15);
  const canyonList = canyons(t);
  take("canyon", canyonList, 0.12);
  take("badlands", badlands(t), 0.25);
  take("floodplain", floodplains(t), 0.2);
  take("oasis", oases(t), 0.15);
  take("volcano", volcanoes(t), 0.15);
  if (t.mythMode) {
    // Natural wonders: the world's superlatives, picked from what was found above.
    const best = (kind: string, what: string): Candidate | null => {
      const top = found.find((f) => f.kind === kind)?.picks[0];
      return top ? { ...top, props: { ...top.props, what } } : null;
    };
    const wonders = [
      best("range", "the highest summit in the world"),
      best("canyon", "the deepest canyon in the world"),
      best("waterfall", "the greatest falls in the world"),
      best("ice-cap", "the greatest ice cap in the world"),
    ].filter((c): c is Candidate => c !== null);
    take("wonder", wonders, 0.05);
  }

  const features: Feature[] = [];
  const used = new Set<string>();
  for (const { kind, picks } of found) {
    picks.forEach((c, n) => {
      const position = c.position ?? vecOf(g, c.cell);
      let id = featureId(seed, kind, position);
      for (let k = 2; used.has(id); k++) id = `${featureId(seed, kind, position)}-${k}`;
      used.add(id);
      features.push({
        id,
        kind,
        stage: "landmarks",
        geom: "point",
        position,
        props: { rank: n + 1, ...c.props },
      });
    });
  }
  return features;
}

function tectonicTerrain(ctx: StageContext): Terrain["tectonic"] {
  const hot = plateLayer(ctx, "plates.hot");
  const uplift = plateLayer(ctx, "plates.uplift");
  if (!hot || !uplift) return null;
  const arcs: Vec3[] = [];
  for (const f of plateFeatures(ctx)) {
    if (f.kind === "boundary" && f.geom === "path" && f.props["type"] === "subduction") {
      f.points.forEach((p, k) => {
        if (k % 2 === 0) arcs.push(p);
      });
    }
  }
  return { hot, uplift, arcs };
}

function optional(ctx: StageContext, layer: string): Float32Array | Uint8Array | null {
  try {
    return ctx.raster(layer) as Float32Array | Uint8Array;
  } catch {
    return null;
  }
}

const stub = listStages().find((d) => d.id === "landmarks")!;

export const landmarksStage: StageDef = {
  ...stub,
  id: "landmarks",
  number: 9,
  title: "Landmarks",
  deps: ["height", "climate", "water", "biomes"],
  optionalDeps: ["erosion", "plates"],
  built: true,
  mvp: true,
  inputsOf: (i) => ({
    amount: i.stages.landmarks.amount,
    seaLevelM: i.planet.seaLevelM,
    mythMode: i.mythMode,
  }),
  run: (ctx) => {
    ctx.progress(0, "Looking for landmarks");
    const t: Terrain = {
      grid: ctx.grid,
      height: heightsOf(ctx),
      ice: optional(ctx, "climate.ice.thickness") as Float32Array | null,
      precip: optional(ctx, "climate.precip.annual") as Float32Array | null,
      tempMean: optional(ctx, "climate.temp.mean") as Float32Array | null,
      lake: optional(ctx, "water.lake") as Uint8Array | null,
      removed: ctx.has("erosion") ? (ctx.raster("erosion.removed") as Float32Array) : null,
      deposited: ctx.has("erosion") ? (ctx.raster("erosion.deposited") as Float32Array) : null,
      mythMode: ctx.inputs.mythMode,
      tectonic: tectonicTerrain(ctx),
      sea: ctx.inputs.planet.seaLevelM,
      radiusKm: EARTH_RADIUS_KM * ctx.inputs.planet.radiusEarth,
      biome: optional(ctx, "biomes.class") as Uint8Array | null,
      river: optional(ctx, "water.river") as Uint8Array | null,
      flow: optional(ctx, "water.flow") as Float32Array | null,
      to: optional(ctx, "water.to") as Float32Array | null,
      rivers: ctx.upstream("water").features.filter((f) => f.kind === "river"),
      springs: ctx.upstream("water").features.filter((f) => f.kind === "spring"),
    };
    ctx.throwIfCancelled();
    const features = findLandmarks(t, ctx.inputs.seed, ctx.inputs.stages.landmarks.amount);
    ctx.progress(1);
    return { rasters: {}, features };
  },
};
