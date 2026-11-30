/**
 * Stage 1, "Land and sea": where the planet has continental crust and where it has oceanic crust.
 *
 * This is crust, not coastline. Continental crust is thick and light so it floats high; oceanic
 * crust is thin and heavy so it sits low. The height stage turns that into heights, and the
 * coastline is whatever those heights leave above the sea level, so a drowned shelf or an inland
 * sea is possible. Nothing downstream should read `crust.mask` as "the land".
 *
 * Outputs:
 *   crust.field  Float32 0..1, the field the mask is cut from (a noise stack, or an imported mask)
 *   crust.mask   Uint8, 1 = continental crust, 0 = oceanic. Brush edits (land / sea) land here.
 *
 * Where the field comes from (`stages.crust.source`):
 *   preset  a gallery entry from NOISE_PRESETS
 *   stack   the user's own noise stack (the "Advanced" path)
 *   import  a land-mask picture, bright = land; cells the picture does not reach are generated
 */
import {
  type Grid,
  type Raster,
  type StageDef,
  type WorldInputs,
  areaQuantile,
  clamp,
  evalStack,
  presetById,
} from "../core/index.ts";

const QUANT = 1 << 20;

/**
 * Like `areaQuantile`, but only counts the cells where `include` is 1 (all cells when omitted):
 * the value above which `fraction` of the included area lies. Returns 0.5 when nothing is included.
 */
export function areaQuantileWhere(
  grid: Grid,
  field: Raster,
  include: Uint8Array | null,
  fraction: number,
): number {
  // Sort packed (value, cell) numbers: much faster than sorting indices with a comparator.
  // Values are 0..1; 2^20 levels is far finer than any cut needs.
  const keys = new Float64Array(grid.count);
  let m = 0;
  let total = 0;
  for (let i = 0; i < grid.count; i++) {
    if (include && !include[i]) continue;
    keys[m++] = Math.round(clamp(field[i]!, 0, 1) * QUANT) * QUANT + i;
    total += grid.area[i]!;
  }
  if (m === 0) return 0.5;
  const sorted = keys.subarray(0, m).sort();
  const want = clamp(fraction, 0, 1) * total;
  let got = 0;
  for (let k = m - 1; k >= 0; k--) {
    const i = sorted[k]! % QUANT;
    got += grid.area[i]!;
    if (got >= want) return field[i]!;
  }
  return field[sorted[0]! % QUANT]!;
}

/** The noise stack that makes the generated field: the person's own if they chose one, else the preset's. */
function effectiveStack(s: WorldInputs["stages"]["crust"]) {
  return s.source === "stack" && s.stack.length > 0 ? s.stack : presetById(s.presetId).stack;
}

/** The generated field for the chosen source (always available, also behind an import). */
function generatedField(inputs: WorldInputs, grid: Grid): Float32Array {
  const s = inputs.stages.crust;
  return evalStack(effectiveStack(s), inputs.seed + s.seedOffset, grid);
}

/** Cuts a field so that `fraction` of the globe's area is above the cut (1 there, 0 elsewhere). */
function cut(grid: Grid, field: Float32Array, fraction: number): Uint8Array {
  const mask = new Uint8Array(grid.count);
  if (fraction <= 0) return mask;
  if (fraction >= 1) return mask.fill(1);
  const q = areaQuantile(grid, field, fraction);
  for (let i = 0; i < grid.count; i++) mask[i] = field[i]! >= q ? 1 : 0;
  return mask;
}

export const crustStage: StageDef = {
  id: "crust",
  number: 1,
  title: "Land and sea",
  deps: [],
  built: true,
  mvp: true,
  // Only what the field is made from: the noise stack that is in effect (a preset and an
  // identical stack of one's own give the same land, so switching between them changes nothing),
  // and the picture when one is used. The layer ids are the editor's, not part of the land.
  inputsOf: (i) => {
    const s = i.stages.crust;
    return {
      source: s.source === "import" ? "import" : "generated",
      landFraction: s.landFraction,
      seedOffset: s.seedOffset,
      stack: effectiveStack(s).map(({ id: _id, ...rest }) => rest),
      import: s.source === "import" ? s.import : null,
    };
  },
  run(ctx) {
    const { grid, inputs } = ctx;
    const s = inputs.stages.crust;
    ctx.progress(0.05, "noise");
    const gen = generatedField(inputs, grid);
    ctx.throwIfCancelled();

    const imp = s.source === "import" && s.import ? ctx.importField(s.import) : null;
    let field: Float32Array = gen;
    let mask: Uint8Array;
    if (!imp) {
      mask = cut(grid, gen, s.landFraction);
    } else {
      const thr = clamp(s.import?.threshold ?? 0.5, 0.001, 0.999);
      const open = new Uint8Array(grid.count); // 1 where the picture says nothing
      for (let i = 0; i < grid.count; i++) open[i] = Number.isNaN(imp[i]!) ? 1 : 0;
      // The generated field fills the gaps, cut so the *uncovered* area has the land fraction.
      const q = clamp(areaQuantileWhere(grid, gen, open, s.landFraction), 0.001, 0.999);
      field = new Float32Array(grid.count);
      mask = new Uint8Array(grid.count);
      for (let i = 0; i < grid.count; i++) {
        const p = imp[i]!;
        if (Number.isNaN(p)) {
          // Re-scale so one cut (the picture's threshold) separates land from sea everywhere.
          const g = gen[i]!;
          field[i] = g >= q ? thr + ((g - q) / (1 - q)) * (1 - thr) : (g / q) * thr;
          mask[i] = g >= q && s.landFraction > 0 ? 1 : 0;
          if (s.landFraction >= 1) mask[i] = 1;
        } else {
          const v = clamp(p, 0, 1);
          field[i] = v;
          mask[i] = v > thr ? 1 : 0;
        }
      }
    }
    ctx.progress(1);
    return { rasters: { "crust.field": field, "crust.mask": mask }, features: [] };
  },
};
