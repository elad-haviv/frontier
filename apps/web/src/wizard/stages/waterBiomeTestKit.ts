/**
 * Test helpers for the water and biomes stages: synthetic worlds described by functions of the
 * position on the sphere, and a stand-in stage context, so the stages are tested without the
 * real height and climate stages.
 */
import { type Grid, makeGrid } from "../core/grid.ts";
import { type Raster } from "../core/grid.ts";
import { type StageContext, type StageDef } from "../core/pipeline.ts";
import { type Vec3, makeRng } from "../core/util.ts";
import { type WorldInputs, defaultInputs, monthLayerId, updateInputs } from "../core/worldState.ts";

export type AtCell = (g: Grid, i: number) => number;

export interface WorldSpec {
  n: number;
  height: AtCell;
  /** Temperature for every month at the cell (deg C), or a function of the month. */
  temp: number | ((g: Grid, i: number, month: number) => number);
  /** Rain for a year (mm), spread evenly over the months unless `precipMonth` is given. */
  precip: number | AtCell;
  precipMonth?: (g: Grid, i: number, month: number) => number;
  edit?: (d: WorldInputs) => void;
}

/** The climate and height rasters of a synthetic world, under the layer ids of the real stages. */
export function worldRasters(spec: WorldSpec): { grid: Grid; rasters: Record<string, Raster> } {
  const grid = makeGrid(spec.n);
  const c = grid.count;
  const r: Record<string, Raster> = {};
  const h = new Float32Array(c);
  for (let i = 0; i < c; i++) h[i] = spec.height(grid, i);
  r["height.v0"] = h;
  const tAt = (i: number, m: number) =>
    typeof spec.temp === "number" ? spec.temp : spec.temp(grid, i, m);
  const tMean = new Float32Array(c);
  const tMin = new Float32Array(c).fill(Infinity);
  const tMax = new Float32Array(c).fill(-Infinity);
  const pAnn = new Float32Array(c);
  for (let m = 1; m <= 12; m++) {
    const t = new Float32Array(c);
    const p = new Float32Array(c);
    for (let i = 0; i < c; i++) {
      t[i] = tAt(i, m);
      tMean[i] = tMean[i]! + t[i]! / 12;
      tMin[i] = Math.min(tMin[i]!, t[i]!);
      tMax[i] = Math.max(tMax[i]!, t[i]!);
      const year = typeof spec.precip === "number" ? spec.precip : spec.precip(grid, i);
      p[i] = spec.precipMonth ? spec.precipMonth(grid, i, m) : year / 12;
      pAnn[i] = pAnn[i]! + p[i]!;
    }
    r[monthLayerId("climate", "temp", m)] = t;
    r[monthLayerId("climate", "precip", m)] = p;
  }
  r["climate.temp.mean"] = tMean;
  r["climate.temp.min"] = tMin;
  r["climate.temp.max"] = tMax;
  r["climate.precip.annual"] = pAnn;
  return { grid, rasters: r };
}

/** Runs a stage against given upstream rasters, as the pipeline would. */
export function runStage(
  def: StageDef,
  grid: Grid,
  upstream: Record<string, Raster>,
  edit?: (d: WorldInputs) => void,
): {
  rasters: Record<string, Raster>;
  features: ReturnType<StageDef["run"]> extends infer R
    ? (R extends Promise<infer U> ? U : R) extends { features: infer F }
      ? F
      : never
    : never;
} {
  const inputs = updateInputs(defaultInputs(7, "test"), (d) => edit?.(d));
  const ctx: StageContext = {
    stage: def.id,
    grid,
    n: grid.n,
    inputs,
    slice: def.inputsOf(inputs),
    rng: makeRng(inputs.seed, def.id),
    upstream: () => ({ rasters: upstream, features: [] }),
    has: (dep) => Object.keys(upstream).some((k) => k.startsWith(`${dep}.`)),
    raster: (layer) => {
      const r = upstream[layer];
      if (!r) throw new Error(`missing layer ${layer}`);
      return r;
    },
    progress: () => {},
    cancelled: false,
    throwIfCancelled: () => {},
    importField: () => null,
  };
  const out = def.run(ctx) as { rasters: Record<string, Raster>; features: never };
  return out as never;
}

export const dotv = (g: Grid, i: number, c: Vec3): number =>
  g.x[i]! * c[0] + g.y[i]! * c[1] + g.z[i]! * c[2];
/** Angle in radians between a cell and a centre. */
export const angleTo = (g: Grid, i: number, c: Vec3): number =>
  Math.acos(Math.max(-1, Math.min(1, dotv(g, i, c))));
