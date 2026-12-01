# World Wizard: core architecture

Everything under `core/` is pure TypeScript: no DOM, no React, no storage. It is safe to run in a
Web Worker and is deterministic from the world seed. Import from `core/index.ts`.

The spec is `docs/designs/stage-36-world-wizard-spec-v2.html`. The one principle that shapes
the code: **the only versioned truth is the inputs** (parameters, seeds, edits, events).
Rasters and features are a cache, rebuilt from the inputs and never saved as truth.

## Files

| File            | What it holds                                                                          |
| --------------- | -------------------------------------------------------------------------------------- |
| `util.ts`       | `Vec3`, seeded `makeRng(seed, ...salts)`, `stableHash`, `hashInts`, unit-vector maths. |
| `grid.ts`       | The cube-sphere grid, lookups, resampling, flat-map import/export, brushes.            |
| `noise.ts`      | 3D noise on the sphere, `NoiseLayer` / stack, `evalStack`, `NOISE_PRESETS`.            |
| `worldState.ts` | `WorldInputs` (zod), every edit/lock/feature/event type, `Rasters`, layer-id helpers.  |
| `edits.ts`      | Brushes, `applyEdits`, locks, stable feature ids, `History` (undo/redo).               |
| `pipeline.ts`   | `StageDef`, `registerStage`, `Pipeline` (statuses, run, preview/commit/discard).       |

## The grid (`grid.ts`)

`makeGrid(n)` is a cube-sphere, 6 faces by n by n cells, equal-angle mapping, memoised per n and
read-only. `PREVIEW_N = 32` (6,144 cells) is for the live preview; `FULL_N = 96` (55,296 cells)
is for the full build. A raster is a `Float32Array | Uint8Array` of `grid.count` values; index
by cell. `Grid` gives `x,y,z` (unit vectors, y is the pole), `lat,lon`, `area` (sums to 4 pi, so
use it for any mean or total), `nbr4`, `nbr8` (always valid indices; an index equal to the cell
itself means "no such neighbour", which happens once on each of the 8 cube corners).

Key functions: `cellAt(grid,x,y,z)`, `cellAtLatLon`, `distance(grid,i,j)`,
`sample(grid, raster, vec)`, `resample(from, to, raster)` (floats are smoothed or area-averaged;
Uint8 is nearest, never blended), `areaMean`, `areaQuantile(grid, raster, fractionAbove)` (the
resolution-independent way to cut "30% land"), `brushCells(grid, centre, radius, "soft"|"hard")`
(returns `{cells, weight}`), `toEquirect(grid, raster, w, h)` and
`fromEquirect(grid, pixels, w, h, {latMin,latMax,lonMin,lonMax,outside,smooth})` for pictures
and partial-map imports (cells the picture does not cover get `outside`, default NaN).

## Noise (`noise.ts`)

A `NoiseLayer` has `kind` (`perlin simplex value ridged turbulence voronoi cells`), `scale`,
`strength`, `octaves`, `lacunarity`, `gain`, `warp`, `blend` (`normal add multiply overlay
softLight hardLight`), `invert`, `mask` (latitude band or a named shape) and `seedOffset`.
Build with `layer({kind:"perlin", ...})` (fills defaults). `evalStack(stack, seed, grid)` returns
0..1 (stretched to span exactly 0..1). Cut it with `areaQuantile`, not a fixed number.
`NOISE_PRESETS` (8) each carry `id, name, blurb, landFraction, stack`.

## Inputs (`worldState.ts`)

`WorldInputs` = `{v, id, name, seed, planet, mythMode, stages:{crust,height,climate,water,biomes},
edits, locks, featureMeta, userFeatures, events}`. Make one with `defaultInputs(seed, name)`,
load with `parseInputs(jsonOrObject)` (tolerant, fills defaults, drops bad edits), save with
`serialiseInputs`. **Treat inputs as immutable**: change them with `updateInputs(inputs, draft =>
...)`, which clones. `appendEvent` is the only way to add events (the log is append-only).

Adding a setting: add the field (with `.catch(default)`) to that stage's schema, then include it in
that stage's `inputsOf`.

`userFeatures` are points the user placed; they are inputs, never regenerated, and not stage-bound.
Edit ops with `feature-*` change features a stage generated. Names and encyclopedia links live in
`featureMeta[featureId]`.

Imported pictures are not inside the inputs (too large). `stages.crust.import` / `height.import`
hold an `ImportRef` (asset id, content hash, covered lat/lon band, metres range); the host passes
`resolveImport(ref) => {width,height,pixels}` to the `Pipeline`, and a stage calls
`ctx.importField(ref)`. The `hash` in the ref makes a changed picture mark dependents stale.

### Layer ids

`<stage>.<name>[.<variant>]`; the first segment is always the owning stage id. Examples:
`crust.mask`, `height.v0`, `height.final`, `climate.temp.mean`, `climate.temp.03` (months are
two digits, 01..12), `water.flow`. Helpers: `layerId`, `monthLayerId`, `stageOfLayer`.
Convention: heights in metres relative to the datum (sea level is `planet.seaLevelM`); crust is
a float 0..1 "continentalness" (cut at the land fraction) or a 0/1 mask; categories (biomes) are
Uint8. Brush edits on Uint8 layers only change cells where `strength * weight >= 0.5`.

## Stages and the pipeline (`pipeline.ts`)

All 11 spec stages are registered (all built; tectonic plates is optional, off until `stages.plates.enabled`: see
`StageDef.skipWhen`) (a stage that is not built has `built: false`; its `run` throws
`NotBuiltError`), with `id`, `number`, `title`, `deps`, `mvp`. Default dependencies:
crust; plates<-crust; height<-crust; climate<-height; water<-height,climate;
erosion<-height,climate,water; biomes<-height,climate,water; resources<-height,biomes;
landmarks<-height,water,biomes; life<-height,climate,water,biomes (and erosion when it has run); civilisations<-biomes,water,resources,landmarks (and erosion, life when they have run).
(`plates` is an optional dependency of height, erosion, resources and landmarks: they read it only when it has run and is on.) Sea level is in the `inputsOf` of climate, water and biomes, so
moving it marks the coast-dependent stages stale.

### How to implement a stage

```ts
import { listStages, registerStage, type StageDef } from "../core/pipeline.ts";

const stub = listStages().find((d) => d.id === "height")!;
registerStage({
  ...stub, // keeps id, number, title, mvp
  built: true,
  deps: ["crust"],
  // Everything that should make the stage stale, and nothing else. Hashed. The world seed, the
  // stage's own edits and its dependencies' hashes are added for you.
  inputsOf: (i) => ({ s: i.stages.height, g: i.planet.gravityG, myth: i.mythMode }),
  run: async (ctx) => {
    const crust = ctx.raster("crust.mask"); // from a declared dependency
    const h = new Float32Array(ctx.grid.count);
    for (let i = 0; i < ctx.grid.count; i++) {
      if (i % 4096 === 0) {
        ctx.throwIfCancelled();
        ctx.progress(i / ctx.grid.count);
      }
      h[i] = /* ... position-based, e.g. from ctx.grid.x/y/z and evalStack ... */ 0;
    }
    return { rasters: { "height.v0": h }, features: [] };
  },
});
```

Rules for a stage: be deterministic from `ctx.inputs` and upstream outputs (use `ctx.rng`, or
better, position-based noise, because per-cell random draws differ between resolutions); every
raster must have `ctx.grid.count` cells; read upstream only through `ctx.upstream(dep)` /
`ctx.raster(layer)` (undeclared dependencies throw); return features with stable-looking ids
(`featureId(seed, kind, position)`), the pipeline keeps ids steady across regeneration.
Do not apply edits or locks yourself.

### Using a Pipeline

```ts
const p = new Pipeline(inputs, { resolveImport }); // resolution defaults to PREVIEW_N
await p.runAll({ onProgress, signal }); // or run(id), runFrom(id)
p.statuses(); // { crust: "generated", height: "stale", ... } (empty|generated|edited|stale|locked)
p.stages(); // rows for the pipeline panel: id, number, title, deps, built, mvp, status
p.raster("height.v0");
p.outputs("height");
p.features();
p.setInputs(
  updateInputs(p.inputs, (d) => {
    d.planet.seaLevelM = 120;
  }),
); // dependants go stale
const pv = await p.preview("climate"); // { before, after, layers: LayerDiff[], featuresKept/Added/Removed }
p.commit("climate"); // or p.discard("climate")
await p.runFrom("climate", { n: FULL_N }); // "re-run what is downstream", at full resolution
```

Results are cached per resolution (`n`), so preview and full builds coexist. Replaced results are
kept in a small archive, so undo returns to an earlier state without recomputing.
`subscribe(fn)` fires on any change. `NotBuiltError` / `CancelledError` are exported.

Statuses: `empty` (never run), `generated`, `edited` (the stage has edit ops or region/feature
locks), `stale` (its slice, the seed or anything upstream changed since it ran), `locked`
(stage lock; runs skip it and it never goes stale). Precedence: empty, locked, stale, edited,
generated. `statusDetail(id)` gives the parts. Running a stage whose upstream is stale leaves
it stale (it was built from old data): use `runFrom`.

### Features with ids of their own

Most stages leave their features' ids to the pipeline, which carries them from the last run by
place (`matchFeatures`). A feature whose id the stage derives itself and that other things are
named after (a species of the Life stage: its range layer is `life.range.<id>`) sets
`props.idFixed = true`: it keeps that id, is never matched by place, and never takes another's.

### Optional dependencies

A stage may list `optionalDeps`: stages it reads when they have results and does without when they
have none (the eroded heights, for the stages that read heights). They are never run for it, they
sit before it in the order, running one later makes the reader out of date (their results are part
of what the reader was made from), and they count as upstream for "re-run what's downstream". In a
stage's `run`, `ctx.has("erosion")` says whether there is something to read; `heightsOf(ctx)` in
`stages/erosion.ts` gives the eroded heights or the first ones.

## Edits, locks, ids, undo (`edits.ts`)

After a stage generates, the pipeline does: `matchFeatures(previous, next)` (ids carried over),
`applyEdits(stage, outputs, ops, grid)`, `applyLocks(stage, outputs, locks, grid)`. Edits and
locks are described on the sphere (centre unit vector, radius in radians), so they apply at any
resolution.

- `EditOp`: `brush` (`raise lower smooth set land sea paint`; `amount` for raise/lower, `value`
  for set/paint, `strength`, `edge`) and `feature-add|move|delete|rename`. Store in `inputs.edits`.
- Locks (`inputs.locks`): `lockRegion(grid, outputs, stage, layerIds, centre, radius)` captures
  the current values sparsely (JSON-safe); `lockFeature(feature)`; `lockStage(stage)`.
  Locked values win over edits.
- Ids: `featureId(seed, kind, position)`; `matchFeatures(prev, next, tolerance=0.06 rad)` returns
  `{features, kept, added, removed}`: same kind, nearest anchor within tolerance, one to one.
- Undo: `new History(inputs)`; `push(next, label, coalesceKey?)` or `apply(label, draft => ...)`;
  `undo()` / `redo()` return the inputs to give `pipeline.setInputs`. Cap 60. Use a
  `coalesceKey` for slider drags and brush strokes so each is one step. Group a change and the
  run it triggers into one `apply`.

## The engine (`engine/`) and the screen (`../pages/wizard/`)

`engine/host.ts` owns one `Pipeline` and answers the typed requests of `engine/protocol.ts`;
`engine/worker.ts` connects it to a Web Worker and `engine/client.ts` is the page's typed API
(`createEngine()`), which runs the same host on the main thread when there is no Worker. Requests
run in order; `cancel` is acted on at the next stage boundary. Rasters travel as transferred copies.

| Client call                                | What it does                                                                     |
| ------------------------------------------ | -------------------------------------------------------------------------------- |
| `setInputs(inputs)`                        | New inputs; dependants go stale; nothing runs. Returns a `Snapshot`.             |
| `run({scope, stage?, stages?, n})`         | `stage`, `from`, `all` or `stages` at grid size `n`; a `Job` (cancel, progress). |
| `preview(stage, n)` / `commit` / `discard` | Re-run without committing: `before` and `after` frames and a diff.               |
| `frame(n)`                                 | Every raster and feature at size `n`.                                            |
| `registerImport(assetId, picture)`         | Makes a picture available to an `ImportRef` (the pipeline's `resolveImport`).    |

A `Snapshot` has the panel's `StageRow`s (status, lock, "why stale") and a `version` that changes
exactly when coarse data does. Edits (brushes) go in through `setInputs` like everything else, and the
page refetches the frame when `version` changes. `pages/wizard/session.ts` is the controller (history,
coarse then full builds, comparison, saving); `pages/wizard/extensions.ts` is where brushes, import,
the gallery and export plug into the toolbar and the side panel.

## Places, names, entries and export

- `stages/life.ts` (stage 10) makes the species: point features of kind `flora`, `grazer` and
  `predator` (`props.role habitat form sizeM build eatsIds areaKm2 reasons layer`, `idFixed`), each
  with a range layer `life.range.<id>` (Uint8, 0 or 30..100), and four 0..1 maps: `life.vegetation`,
  `life.habitability`, `life.crops`, `life.pasture` (the last three are what Civilisations reads).
  `stages/lifeSpecies.ts` is the table of creature kinds, `lifeIds.ts` the layer ids and words.
  Settings: `stages.life` (`richness`, `species`, `seedOffset`, `custom`: the author's own species
  with their conditions, ids `my-...`). A range is painted with `brush` edits on its layer
  (`RANGE_PAINT_ON`/`OFF`), kept through re-runs.
- `stages/landmarks.ts` (stage 9) makes point features: `range river-mouth river-source waterfall
island cape bay strait desert forest ice-cap`. Settings: `stages.landmarks` (`amount`,
  `nameFlavour`). The pipeline carries feature ids across resolutions too, so a name given on the
  coarse picture is still there on the full one.
- `stages/civilisations.ts` (stage 11; the simulation is `stages/civ/`; it draws homelands from the seed in latitude and longitude, names by people and not by index, and takes its random choices from `keyed(...)` sources, so a coarse run is a rough copy of the full one) makes rasters (`civilisations.
population capacity habitability state culture religion people road`, and `state culture religion
population` again at twelve moments before the present, `.kf1` to `.kf12` (the first about 3% into the history), whose years are
  `keyframeYears(years)`; 0 in an owner raster is nobody, otherwise the `props.index` of the
  feature of that kind) and features: `settlement` (`size` hamlet to capital, `pop`, `growth`,
  `ruin`, `stateName`...), `state`, `people`, `culture`, `religion` (polygons), `holy-site`,
  `road`, `sea-lane`, `portal` (paths) and the history `event`, `battle`, `campaign`, each with
  a `span`. Cross references between features are the numeric `index`, not the id. Settings:
  `stages.civilisations` (`settlements` the most places standing at once, `peoples`, `years`, `era`,
  `aggressiveness`, `magic`, `trade`). `features/civ.ts` is the pure model of what the screen
  shows of it (the thirteen moments, what existed at one, the history as a list, the summary, the
  facts of each kind of place) and `render/civ.ts` the colours of the layer (the palette, owner
  colours that differ between neighbours and are stable, the population ramp).
- `features/` is the pure model of the Places panel (`model.ts`: rows, groups, every edit as a
  function of the inputs draft; a row takes the stage's `props.name` when the author gave none;
  the history is not a place and has no row) and the name generator (`names.ts`). Names, notes and entry links
  live in `inputs.featureMeta[id]`; hidden places are `feature-delete` edits; the author's own are
  `inputs.userFeatures`; locks are `lockFeature`.
- `export/` is the pure half of Make maps: tracing zones, lakes and rivers from rasters
  (`build.ts`), the map objects (checked against the schema package in the tests), skeleton
  entries (`entries.ts`), facts about a place (`facts.ts`), pictures and GeoJSON. The screen half is
  `pages/wizard/features/`.

## Deliberately not built

Plates and tectonic time simulation, loops between erosion and water, tile caching, branches/versions,
event-driven edits to rasters (meteor craters), anomalies, the story-constraint solver,
persistence of the cache.
`zod` is imported from the workspace root `node_modules`; `apps/web/package.json` does not list
it yet.
