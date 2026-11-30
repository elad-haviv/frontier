/**
 * Stage 4 of the World Wizard: climate (temperature, precipitation, wind), month by month.
 *
 * Reads `height.v0` and the planet card; writes, for each month 01..12, `climate.temp.MM` (deg C),
 * `climate.precip.MM` (mm in that month), `climate.windU.MM` / `climate.windV.MM` (m/s, east and
 * north), plus the yearly summaries `climate.temp.mean|min|max` and `climate.precip.annual`.
 *
 * Everything is worked out on the cube-sphere through neighbour lists, never along grid rows, so
 * it behaves the same at the poles, across face edges and at any resolution.
 *
 * Also writes the snow and ice of each month (`climate.snow.MM` and `climate.seaice.MM`, percent
 * cover) and the permanent land ice (`climate.ice.thickness`, metres): see ice.ts. Seasons follow
 * the tilt and the orbit (the hemispheres are opposite; an eccentric orbit makes the summer of
 * the hemisphere that leans toward the star at perihelion hotter and shorter), the rain belts and
 * winds follow the sun, and monsoons reverse the wind between land and sea through the year. A
 * tidally locked planet has no seasons.
 *
 * Not built (deferred by the spec): ice-albedo and sea-level feedback loops (the cold extra over
 * the poles in `annualTemp` stands in for the albedo; an ice age is an explicit setting), ocean
 * currents, storms, fantasy precipitation.
 */
import { type Grid, type Raster, cellAt, makeGrid, resample } from "../core/grid.ts";
import { listStages, type StageContext, type StageDef } from "../core/pipeline.ts";
import { clamp, latLonToVec } from "../core/util.ts";
import { type PlanetCard, monthLayerId } from "../core/worldState.ts";
import { systemKeys } from "../system/link.ts";
import { ICE_AGE_COOLING_C, landIce, seaIceCover, snowCover, snowShare } from "./ice.ts";

// ---- Tunable constants ---------------------------------------------------------------------------
// Chosen so Earth-like defaults give: equator ~27 C, 60 deg ~0 C, poles well below freezing;
// a wet equatorial belt, dry belts near 20-30 deg, wet mid-latitude west coasts, dry poles.

/** Sunshine at Earth's distance, W/m2. */
const SOLAR_CONSTANT = 1361;
/** Warming per W/m2 of yearly-mean sunshine, and the offset that puts Earth's equator near 27 C. */
const T_PER_WM2 = 0.148;
const T_BASE = -34.4;
/** Extra cooling where yearly sunshine is low (snow reflects light): the poles fall well below 0. */
const COLD_EXTRA_C = 18;
/** Below this yearly sunshine (W/m2) the cold extra begins to bite. */
const COLD_Q0 = 250;
const COLD_Q_SPAN = 80;
/** Months the warmest time lags behind the sun (heat soaks in), as a fraction of a year. */
const SEASON_LAG = 0.06;
/** How much of the sunshine swing shows up as a temperature swing, by surface. */
const RESPONSE_SEA = 0.15;
const RESPONSE_SEA_NEAR_LAND = 0.2;
const RESPONSE_LAND = 0.3;
const RESPONSE_LAND_INLAND = 0.35;
/** Soft ceiling on the half-swing (deg C) so extreme tilts do not boil the pole. */
const SWING_SOFT_MAX_C = 28;
/** Air cools about this much per kilometre of land height. */
const LAPSE_C_PER_KM = 6.5;
/** How far (radians) "sea or land nearby" is blurred to decide continentality. */
const CONTINENTALITY_RADIUS = 0.2;

/**
 * Monsoons: land warms and cools more than the sea nearby, so for part of the year the air flows
 * from the sea to the warm land (wet) and for part of it back out (dry). The wind added is
 * proportional to the seasonal part of the smoothed land/sea temperature difference.
 */
const MONSOON_RADIUS = 0.25;
/** m/s of wind per deg C of seasonal anomaly per radian. */
const MONSOON_GAIN = 0.05;
const MONSOON_MAX_MS = 5;

/**
 * A day this long or longer means the planet is tidally locked (one face to its star). The planet
 * card has no flag for this, so the card's `dayHours` is used as a sentinel: its maximum is
 * 100000 h. If the card gets a real `tidallyLocked` field, change `isTidallyLocked` only.
 */
export const TIDALLY_LOCKED_DAY_HOURS = 50000;

/** Wind speeds (m/s). */
const WIND_ZONAL = 6;
const WIND_MERIDIONAL = 2.5;
const WIND_FLOOR = 1.5;
/** How far the belts follow the sun north and south (fraction of the declination). */
const BELT_SHIFT_WIND = 0.45;
const BELT_SHIFT_RAIN_SEA = 0.3;
const BELT_SHIFT_RAIN_LAND = 0.5;
const BELT_SHIFT_MAX = (32 * Math.PI) / 180;

/** Moisture: column water at saturation is Q_SAT_A * exp(Q_SAT_B * T) mm. */
const Q_SAT_A = 8;
const Q_SAT_B = 0.0665;
/** Over sea, air relaxes toward this share of saturation, at this rate per radian. */
const SEA_HUMIDITY = 0.85;
const SEA_PICKUP_RATE = 6;
/** Over land, air relaxes (evapotranspiration) toward this share, at this rate per radian. */
const LAND_HUMIDITY = 0.5;
const LAND_PICKUP_RATE = 0.25;
const LAND_PICKUP_RATE_WET = 3.0;
/** Rain-out per radian of travel: a little everywhere, much more under rising air. */
const RAIN_OUT_BASE = 0.05;
const RAIN_OUT_RISING = 14;
/** Orographic rain-out: fraction not lost over a rise of H metres is exp(-H / this). */
const OROGRAPHY_SCALE_M = 1500;
/** Calibration of moisture flux to mm/month. */
const PRECIP_CAL = 1.45;
const SECONDS_PER_MONTH = 30.44 * 86400;
const EARTH_RADIUS_M = 6.371e6;

const DEG = Math.PI / 180;
const LAT_STEPS = 360;

// ---- Planet regimes --------------------------------------------------------------------------------

/** True for a tidally locked planet (permanent day side and night side). */
export function isTidallyLocked(
  planet: Pick<PlanetCard, "dayHours"> & { tidallyLocked?: boolean | undefined },
): boolean {
  // The solar system writes an explicit flag; a world saved before it has none and falls back to
  // the old sign (a day this long).
  return planet.tidallyLocked ?? planet.dayHours >= TIDALLY_LOCKED_DAY_HOURS;
}

/**
 * Circulation cells per hemisphere. Earth (24 h, radius 1) has 3 (Hadley, Ferrel, polar); a slow
 * rotator has one cell reaching the pole; a fast one has more. The cell width is about 30 deg
 * divided by the rotation rate (in Earth days per day, helped slightly by size).
 */
export function circulationCells(planet: Pick<PlanetCard, "dayHours" | "radiusEarth">): number {
  const rate = (24 / planet.dayHours) * Math.pow(planet.radiusEarth, 0.5);
  return clamp(Math.floor(3 * rate + 0.5), 1, 8);
}

/** The sun's declination (radians) at fraction t of the year (0 = 1 January). Peaks 21 June. */
function declination(tiltDeg: number, t: number): number {
  const s = Math.sin(tiltDeg * DEG) * Math.sin(2 * Math.PI * (t - 0.22));
  return Math.asin(clamp(s, -1, 1));
}

/** Daily-mean sunshine (W/m2) at a latitude, for a sun at declination `dec`, with distance factor. */
function dailyInsolation(lat: number, dec: number, flux: number): number {
  const phi = clamp(lat, -89.9 * DEG, 89.9 * DEG);
  const x = -Math.tan(phi) * Math.tan(dec);
  const h0 = x >= 1 ? 0 : x <= -1 ? Math.PI : Math.acos(x);
  const q = (flux * SOLAR_CONSTANT) / Math.PI;
  return Math.max(
    0,
    q * (h0 * Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.sin(h0)),
  );
}

/** Yearly-mean temperature (deg C, sea level, before offsets) for a yearly mean sunshine. */
function annualTemp(q: number): number {
  const t = clamp((COLD_Q0 - q) / COLD_Q_SPAN, 0, 1);
  const ss = t * t * (3 - 2 * t);
  return T_BASE + T_PER_WM2 * q - COLD_EXTRA_C * ss;
}

/** The most a month of rain tends toward (mm); heavier falls are squeezed toward it. */
const PRECIP_SOFT_CAP_MM = 300;
const softCap = (mm: number): number => PRECIP_SOFT_CAP_MM * Math.tanh(mm / PRECIP_SOFT_CAP_MM);

/** Saturated column water (mm) at an air temperature. */
const qSat = (tC: number): number => Q_SAT_A * Math.exp(Q_SAT_B * clamp(tC, -60, 60));

// ---- Grid geometry, cached ---------------------------------------------------------------------

interface Geo {
  /** For each cell and neighbour slot: direction angle in (east, north), or NaN for "no neighbour". */
  angle: Float32Array;
  /** Great-circle distance in radians to that neighbour. */
  dist: Float32Array;
  east: Float32Array; // east unit vector (x, y, z) per cell, count * 3
  north: Float32Array;
}

const geoCache = new WeakMap<Grid, Geo>();

function geometry(grid: Grid): Geo {
  const hit = geoCache.get(grid);
  if (hit) return hit;
  const n = grid.count;
  const angle = new Float32Array(n * 8);
  const dist = new Float32Array(n * 8);
  const east = new Float32Array(n * 3);
  const north = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const px = grid.x[i]!;
    const py = grid.y[i]!;
    const pz = grid.z[i]!;
    let ex = pz;
    let ez = -px;
    const el = Math.hypot(ex, ez);
    if (el < 1e-6) {
      ex = 1;
      ez = 0;
    } else {
      ex /= el;
      ez /= el;
    }
    // north = p x east, with east = (ex, 0, ez)
    const nx = py * ez;
    const ny = pz * ex - px * ez;
    const nz = -py * ex;
    east[i * 3] = ex;
    east[i * 3 + 2] = ez;
    north[i * 3] = nx;
    north[i * 3 + 1] = ny;
    north[i * 3 + 2] = nz;
    for (let k = 0; k < 8; k++) {
      const j = grid.nbr8[i * 8 + k]!;
      if (j === i) {
        angle[i * 8 + k] = NaN;
        continue;
      }
      const qx = grid.x[j]!;
      const qy = grid.y[j]!;
      const qz = grid.z[j]!;
      const d = clamp(px * qx + py * qy + pz * qz, -1, 1);
      const dx = qx - px * d;
      const dy = qy - py * d;
      const dz = qz - pz * d;
      angle[i * 8 + k] = Math.atan2(dx * nx + dy * ny + dz * nz, dx * ex + dz * ez);
      dist[i * 8 + k] = Math.acos(d);
    }
  }
  const g = { angle, dist, east, north };
  geoCache.set(grid, g);
  return g;
}

// ---- Land blur (continentality) --------------------------------------------------------------------

/**
 * A field smoothed over about `radius` radians. The smoothing is done on a coarse grid; the result
 * is put back on the full grid, or, with `onto` (that coarse grid), left on it.
 */
export function blurred(
  grid: Grid,
  field: Float32Array,
  radius: number,
  onto?: Grid,
): Float32Array {
  const coarse = onto ?? makeGrid(Math.min(grid.n, 32));
  const start: Float32Array = grid.n === coarse.n ? field.slice() : resample(grid, coarse, field);
  const f = smoothed(coarse, start, radius);
  return onto || grid.n === coarse.n ? f : resample(coarse, grid, f);
}

/** `field` (on `coarse`) smoothed over about `radius` radians by repeated 9-cell averages. */
function smoothed(coarse: Grid, field: Float32Array, radius: number): Float32Array {
  let f = field;
  // Each pass of a 9-cell average spreads about 0.82 cell; enough passes for the wanted radius.
  const passes = Math.max(1, Math.round(Math.pow(radius / coarse.cellWidth, 2) / 0.67));
  let g: Float32Array = new Float32Array(coarse.count);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < coarse.count; i++) {
      let s = f[i]!;
      let c = 1;
      for (let k = 0; k < 8; k++) {
        const j = coarse.nbr8[i * 8 + k]!;
        if (j !== i) {
          s += f[j]!;
          c++;
        }
      }
      g[i] = s / c;
    }
    [f, g] = [g, f];
  }
  return f;
}

/** How land-like the surroundings are, 0 (open ocean) to 1 (deep inland), blurred over a few hundred km. */
function landness(grid: Grid, land: Float32Array): Float32Array {
  const out = blurred(grid, land, CONTINENTALITY_RADIUS);
  for (let i = 0; i < out.length; i++) out[i] = clamp(out[i]!, 0, 1);
  return out;
}

/**
 * The seasonal monsoon wind (east, north) of each month, m/s, from the temperatures. Worked out on
 * the coarse grid (it only needs the shape of the continents) and put back on the full one.
 */
function monsoonWinds(
  grid: Grid,
  temps: readonly Float32Array[],
  rise: Float32Array,
): { u: Float32Array; v: Float32Array }[] {
  const coarse = makeGrid(Math.min(grid.n, 32));
  const same = coarse.n === grid.n;
  const geo = geometry(coarse);
  const n = coarse.count;
  // Which coarse cell holds each full-size cell: the coarse averages and the winds put back use it.
  const home = new Int32Array(grid.count);
  const share = new Float64Array(n);
  for (let i = 0; i < grid.count; i++) {
    home[i] = same ? i : cellAt(coarse, grid.x[i]!, grid.y[i]!, grid.z[i]!);
    share[home[i]!] = share[home[i]!]! + grid.area[i]!;
  }
  const BINS = 90;
  // Temperatures at sea level, smoothed, with the zonal mean taken away: what is left is where it
  // is warmer or cooler than other places at the same latitude (land against sea).
  const anomaly: Float32Array[] = [];
  const bin = (i: number) =>
    Math.min(BINS - 1, Math.floor(((coarse.lat[i]! / DEG + 90) / 180) * BINS));
  for (const t of temps) {
    // Sea-level temperatures averaged onto the coarse grid, then smoothed.
    const flat = new Float32Array(n);
    for (let i = 0; i < grid.count; i++) {
      const c = home[i]!;
      flat[c] =
        flat[c]! + ((t[i]! + (rise[i]! / 1000) * LAPSE_C_PER_KM) * grid.area[i]!) / share[c]!;
    }
    const smooth = smoothed(coarse, flat, MONSOON_RADIUS);
    const sum = new Float64Array(BINS);
    const w = new Float64Array(BINS);
    for (let i = 0; i < n; i++) {
      sum[bin(i)] = sum[bin(i)]! + smooth[i]! * coarse.area[i]!;
      w[bin(i)] = w[bin(i)]! + coarse.area[i]!;
    }
    for (let i = 0; i < n; i++) smooth[i] = smooth[i]! - sum[bin(i)]! / (w[bin(i)]! || 1);
    anomaly.push(smooth);
  }
  // Only the part that changes through the year drives a monsoon.
  const mean = new Float32Array(n);
  for (const a of anomaly) for (let i = 0; i < n; i++) mean[i] = mean[i]! + a[i]! / anomaly.length;
  return anomaly.map((a) => {
    const u = new Float32Array(n);
    const v = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const aLat = Math.abs(coarse.lat[i]!) / DEG;
      const band = smoothstepRange(aLat, 3, 10) * (1 - smoothstepRange(aLat, 22, 36));
      if (band <= 0) continue;
      // Slope of the seasonal anomaly in the cell's own east/north frame (least squares).
      let sxx = 0;
      let sxy = 0;
      let syy = 0;
      let sxh = 0;
      let syh = 0;
      const here = a[i]! - mean[i]!;
      for (let k = 0; k < 8; k++) {
        const ang = geo.angle[i * 8 + k]!;
        if (Number.isNaN(ang)) continue;
        const j = coarse.nbr8[i * 8 + k]!;
        const d = geo.dist[i * 8 + k]!;
        const c = Math.cos(ang) * d;
        const s = Math.sin(ang) * d;
        const dh = a[j]! - mean[j]! - here;
        sxx += c * c;
        sxy += c * s;
        syy += s * s;
        sxh += c * dh;
        syh += s * dh;
      }
      const det = sxx * syy - sxy * sxy;
      if (det < 1e-12) continue;
      const gE = (sxh * syy - syh * sxy) / det;
      const gN = (syh * sxx - sxh * sxy) / det;
      // Air moves toward the warm side (low pressure), by an amount that levels off.
      const mag = Math.hypot(gE, gN) * MONSOON_GAIN;
      if (mag < 1e-9) continue;
      const cap = MONSOON_MAX_MS * Math.tanh(mag / MONSOON_MAX_MS);
      u[i] = ((gE * MONSOON_GAIN) / mag) * cap * band;
      v[i] = ((gN * MONSOON_GAIN) / mag) * cap * band;
    }
    if (same) return { u, v };
    // Back onto the full grid, then one smoothing pass over the neighbours, so no steps show.
    const fu = new Float32Array(grid.count);
    const fv = new Float32Array(grid.count);
    for (let i = 0; i < grid.count; i++) {
      fu[i] = u[home[i]!]!;
      fv[i] = v[home[i]!]!;
    }
    return { u: soften(grid, fu), v: soften(grid, fv) };
  });
}

/** One pass of a 9-cell average over a full-size field. */
function soften(grid: Grid, f: Float32Array): Float32Array {
  const out = new Float32Array(grid.count);
  for (let i = 0; i < grid.count; i++) {
    let s = f[i]!;
    let c = 1;
    for (let k = 0; k < 8; k++) {
      const j = grid.nbr8[i * 8 + k]!;
      if (j !== i) {
        s += f[j]!;
        c++;
      }
    }
    out[i] = s / c;
  }
  return out;
}

/** 0 below `lo`, 1 above `hi`, smooth between. */
function smoothstepRange(x: number, lo: number, hi: number): number {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

// ---- Wind -----------------------------------------------------------------------------------------

interface WindParams {
  cells: number;
  rate: number;
  retrograde: boolean;
}

/** Wind (u east, v north, m/s) of the banded circulation at an effective latitude (radians). */
function bandedWind(latEff: number, w: WindParams): [number, number] {
  const width = 90 / w.cells;
  const a = clamp(Math.abs(latEff) / DEG, 0, 89.999);
  const k = Math.min(w.cells - 1, Math.floor(a / width));
  const x = (a - k * width) / width;
  const s = Math.sin(Math.PI * x);
  const sgn = latEff >= 0 ? 1 : -1;
  const even = k % 2 === 0;
  // Slow rotators have weak east-west and strong north-south flow; fast ones the reverse.
  const zonal = WIND_ZONAL * Math.sqrt(clamp(w.rate, 0.35, 1.6));
  const merid = WIND_MERIDIONAL + 2 * (1 - Math.min(w.rate, 1));
  let u = (even ? -1 : 1) * zonal * (0.25 + 0.75 * s);
  const v = (even ? -sgn : sgn) * merid * s;
  if (w.retrograde) u = -u;
  return [u, v];
}

// ---- The stage --------------------------------------------------------------------------------------

/** Wet (1) under rising air, dry (0) under sinking air, from the cell layout. */
function risingWeight(latEff: number, cells: number): number {
  const width = (90 * DEG) / cells;
  return 0.5 + 0.5 * Math.cos((Math.PI * Math.abs(latEff)) / width);
}

const stub = listStages().find((d) => d.id === "climate");

export const climateStage: StageDef = {
  id: "climate",
  number: stub?.number ?? 4,
  title: stub?.title ?? "Climate",
  mvp: stub?.mvp ?? true,
  built: true,
  deps: ["height"],
  inputsOf: (i) => ({
    settings: i.stages.climate,
    planet: {
      radiusEarth: i.planet.radiusEarth,
      axialTiltDeg: i.planet.axialTiltDeg,
      dayHours: i.planet.dayHours,
      spin: i.planet.spin,
      fluxEarth: i.planet.fluxEarth,
      eccentricity: i.planet.eccentricity,
      greenhouseOffsetC: i.planet.greenhouseOffsetC,
      seaLevelM: i.planet.seaLevelM,
      tidallyLocked: isTidallyLocked(i.planet),
      // What the star and the orbit changed, so a stale climate can say "The star changed".
      ...systemKeys(i),
    },
  }),
  run: (ctx) => runClimate(ctx),
};

function runClimate(ctx: StageContext) {
  const { grid, inputs } = ctx;
  const n = grid.count;
  const planet = inputs.planet;
  const settings = inputs.stages.climate;
  const height = ctx.raster("height.v0");
  const locked = isTidallyLocked(planet);
  const geo = geometry(grid);
  const sea = planet.seaLevelM;

  const isLand = new Uint8Array(n);
  const rise = new Float32Array(n); // metres above sea level, land only
  const landF = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const h = height[i]!;
    if (h > sea) {
      isLand[i] = 1;
      landF[i] = 1;
      rise[i] = h - sea;
    }
  }
  const inland = landness(grid, landF);

  // ---- Sunshine tables by latitude and month ----
  const tilt = locked ? 0 : planet.axialTiltDeg;
  const ecc = locked ? 0 : planet.eccentricity;
  const monthQ: Float64Array[] = [];
  const monthDec: number[] = [];
  const annualQ = new Float64Array(LAT_STEPS + 1);
  for (let m = 0; m < 12; m++) {
    const t = (m + 0.5) / 12;
    const te = t - SEASON_LAG;
    const dec = declination(tilt, te);
    monthDec.push(dec);
    // Closer to the star at perihelion (early January), so more sunshine then.
    const dist = (1 + ecc * Math.cos(2 * Math.PI * (t - 0.01))) / (1 - ecc * ecc);
    const flux = planet.fluxEarth * dist * dist;
    const table = new Float64Array(LAT_STEPS + 1);
    for (let s = 0; s <= LAT_STEPS; s++) {
      const q = dailyInsolation(((s / LAT_STEPS) * 180 - 90) * DEG, dec, flux);
      table[s] = q;
      annualQ[s] = annualQ[s]! + q / 12;
    }
    monthQ.push(table);
  }
  const lookup = (table: Float64Array, lat: number): number => {
    const f = clamp(((lat / DEG + 90) / 180) * LAT_STEPS, 0, LAT_STEPS - 1e-9);
    const a = Math.floor(f);
    return table[a]! + (table[a + 1]! - table[a]!) * (f - a);
  };

  // Substellar point of a tidally locked planet: longitude 0 on the equator.
  const sub = latLonToVec(0, 0);
  const lockedQ = (i: number): number => {
    const c = grid.x[i]! * sub[0] + grid.y[i]! * sub[1] + grid.z[i]! * sub[2];
    // Heat is carried round to the night side, so it is cold, not absent, there.
    return planet.fluxEarth * (130 + 330 * Math.pow(Math.max(0, c), 0.8));
  };

  const windParams: WindParams = {
    cells: circulationCells(planet),
    rate: (24 / planet.dayHours) * Math.pow(planet.radiusEarth, 0.5),
    retrograde: planet.spin === "retrograde",
  };
  const radiusM = EARTH_RADIUS_M * planet.radiusEarth;

  // Output rasters.
  const tempM: Float32Array[] = [];
  const precipM: Float32Array[] = [];
  const uM: Float32Array[] = [];
  const vM: Float32Array[] = [];

  // Reused work arrays for moisture.
  const qPost = new Float32Array(n);
  const qPre = new Float32Array(n);
  const j1 = new Int32Array(n);
  const j2 = new Int32Array(n);
  const w1 = new Float32Array(n);
  const speed = new Float32Array(n);
  const dxRad = new Float32Array(n);
  const lossF = new Float32Array(n);
  const evK = new Float32Array(n);
  const evTarget = new Float32Array(n);
  const qs = new Float32Array(n);
  let primed = false;

  // ---- Temperature of every month first: the monsoons need all of them ----
  const iceAgeCool = ICE_AGE_COOLING_C * settings.iceAge;
  const tempAll: Float32Array[] = [];
  for (let m = 0; m < 12; m++) {
    const temp = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const lat = grid.lat[i]!;
      const land = isLand[i] === 1;
      const L = inland[i]!;
      let tc: number;
      if (locked) {
        tc = annualTemp(lockedQ(i));
      } else {
        const qa = lookup(annualQ, lat);
        const qm = lookup(monthQ[m]!, lat);
        const resp = land
          ? RESPONSE_LAND + RESPONSE_LAND_INLAND * L
          : RESPONSE_SEA + RESPONSE_SEA_NEAR_LAND * L;
        const raw = resp * T_PER_WM2 * (qm - qa);
        tc = annualTemp(qa) + SWING_SOFT_MAX_C * Math.tanh(raw / SWING_SOFT_MAX_C);
      }
      tc +=
        planet.greenhouseOffsetC +
        settings.tempOffsetC -
        iceAgeCool -
        (land ? (rise[i]! / 1000) * LAPSE_C_PER_KM : 0);
      temp[i] = tc;
    }
    tempAll.push(temp);
  }
  const monsoon = locked ? null : monsoonWinds(grid, tempAll, rise);

  for (let m = 0; m < 12; m++) {
    ctx.throwIfCancelled();
    const dec = monthDec[m]!;
    const temp = tempAll[m]!;
    const precip = new Float32Array(n);
    const wu = new Float32Array(n);
    const wv = new Float32Array(n);
    const belt = new Float32Array(n); // rising-air weight 0..1

    for (let i = 0; i < n; i++) {
      const lat = grid.lat[i]!;
      const land = isLand[i] === 1;
      const L = inland[i]!;

      // ---- Wind and the rising-air belts ----
      if (locked) {
        // Surface air flows from the night side toward the sub-stellar point.
        const px = grid.x[i]!;
        const py = grid.y[i]!;
        const pz = grid.z[i]!;
        const c = clamp(px * sub[0] + py * sub[1] + pz * sub[2], -1, 1);
        const tx = sub[0] - px * c;
        const ty = sub[1] - py * c;
        const tz = sub[2] - pz * c;
        const tl = Math.hypot(tx, ty, tz);
        const sp = 6 * Math.sqrt(1 - c * c);
        if (tl > 1e-6) {
          const sc = sp / tl;
          wu[i] = (tx * geo.east[i * 3]! + tz * geo.east[i * 3 + 2]!) * sc;
          wv[i] =
            (tx * geo.north[i * 3]! + ty * geo.north[i * 3 + 1]! + tz * geo.north[i * 3 + 2]!) * sc;
        }
        belt[i] = 0.05 + 0.95 * Math.pow(Math.max(0, c), 1.5);
      } else {
        const shiftW = clamp(BELT_SHIFT_WIND * dec, -BELT_SHIFT_MAX, BELT_SHIFT_MAX);
        const [u, v] = bandedWind(lat - shiftW * Math.cos(lat), windParams);
        // The monsoon is added to the belts' wind: onshore in the warm season, offshore in the cool.
        wu[i] = u + (monsoon ? monsoon[m]!.u[i]! : 0);
        wv[i] = v + (monsoon ? monsoon[m]!.v[i]! : 0);
        const k = land
          ? BELT_SHIFT_RAIN_SEA + (BELT_SHIFT_RAIN_LAND - BELT_SHIFT_RAIN_SEA) * L
          : BELT_SHIFT_RAIN_SEA;
        const shiftR = clamp(k * dec, -BELT_SHIFT_MAX, BELT_SHIFT_MAX);
        belt[i] = risingWeight(lat - shiftR * Math.cos(lat), windParams.cells);
      }
    }

    // ---- Moisture carried by the wind ----
    for (let i = 0; i < n; i++) {
      const u = wu[i]!;
      const v = wv[i]!;
      const sp = Math.max(WIND_FLOOR, Math.hypot(u, v));
      speed[i] = sp;
      const up = Math.atan2(v, u) + Math.PI;
      let b1 = i;
      let b2 = i;
      let d1 = 4;
      let d2 = 4;
      let i1 = -1;
      let i2 = -1;
      for (let k = 0; k < 8; k++) {
        const a = geo.angle[i * 8 + k]!;
        if (Number.isNaN(a)) continue;
        let d = Math.abs(a - up) % (2 * Math.PI);
        if (d > Math.PI) d = 2 * Math.PI - d;
        if (d < d1) {
          d2 = d1;
          i2 = i1;
          d1 = d;
          i1 = k;
        } else if (d < d2) {
          d2 = d;
          i2 = k;
        }
      }
      let dist = 0.03;
      if (i1 >= 0) {
        b1 = grid.nbr8[i * 8 + i1]!;
        dist = geo.dist[i * 8 + i1]!;
        if (i2 >= 0) {
          b2 = grid.nbr8[i * 8 + i2]!;
          const s = d1 + d2;
          w1[i] = s < 1e-6 ? 1 : d2 / s;
          dist = w1[i]! * dist + (1 - w1[i]!) * geo.dist[i * 8 + i2]!;
        } else {
          b2 = b1;
          w1[i] = 1;
        }
      } else {
        w1[i] = 1;
      }
      j1[i] = b1;
      j2[i] = b2;
      dxRad[i] = dist;

      const tc = temp[i]!;
      qs[i] = qSat(tc);
      const wet = belt[i]!;
      const land = isLand[i] === 1;
      // Rain-out: a little everywhere, much more where air rises (the wet belts).
      let loss = (RAIN_OUT_BASE + RAIN_OUT_RISING * Math.pow(wet, 4)) * dist;
      if (land) {
        const upH = w1[i]! * rise[b1]! + (1 - w1[i]!) * rise[b2]!;
        const lift = Math.max(0, rise[i]! - upH);
        loss += lift / OROGRAPHY_SCALE_M;
      }
      lossF[i] = 1 - Math.exp(-loss);
      if (land) {
        evK[i] = 1 - Math.exp(-(LAND_PICKUP_RATE + LAND_PICKUP_RATE_WET * wet * wet) * dist);
        evTarget[i] = LAND_HUMIDITY * qs[i]!;
      } else {
        evK[i] = 1 - Math.exp(-SEA_PICKUP_RATE * dist);
        evTarget[i] = SEA_HUMIDITY * qs[i]!;
      }
    }
    if (!primed) {
      for (let i = 0; i < n; i++) qPost[i] = 0.3 * qs[i]! * (1 - lossF[i]!);
      primed = true;
    }
    const sweeps = m === 0 ? Math.ceil(1.5 * grid.n) + 15 : Math.ceil(0.4 * grid.n) + 8;
    for (let it = 0; it < sweeps; it++) {
      if ((it & 15) === 0) ctx.throwIfCancelled();
      const forward = (it & 1) === 0;
      for (let c = 0; c < n; c++) {
        const i = forward ? c : n - 1 - c;
        const a = w1[i]!;
        const pull = a * qPost[j1[i]!]! + (1 - a) * qPost[j2[i]!]!;
        const gap = evTarget[i]! - pull;
        const qp = gap > 0 ? pull + gap * evK[i]! : pull + (isLand[i] === 1 ? 0 : gap * evK[i]!);
        qPre[i] = qp;
        qPost[i] = qp * (1 - lossF[i]!);
      }
    }
    for (let i = 0; i < n; i++) {
      const perSecond = (speed[i]! * qPre[i]! * lossF[i]!) / (dxRad[i]! * radiusM);
      precip[i] = softCap(perSecond * SECONDS_PER_MONTH * PRECIP_CAL) * settings.precipScale;
    }

    tempM.push(temp);
    precipM.push(precip);
    uM.push(wu);
    vM.push(wv);
    ctx.progress((m + 1) / 12, `climate month ${m + 1}`);
  }

  const rasters: Record<string, Raster> = {};
  const mean = new Float32Array(n);
  const tmin = new Float32Array(n).fill(Infinity);
  const tmax = new Float32Array(n).fill(-Infinity);
  const annual = new Float32Array(n);
  for (let m = 0; m < 12; m++) {
    rasters[monthLayerId("climate", "temp", m + 1)] = tempM[m]!;
    rasters[monthLayerId("climate", "precip", m + 1)] = precipM[m]!;
    rasters[monthLayerId("climate", "windU", m + 1)] = uM[m]!;
    rasters[monthLayerId("climate", "windV", m + 1)] = vM[m]!;
    for (let i = 0; i < n; i++) {
      const t = tempM[m]![i]!;
      mean[i] = mean[i]! + t / 12;
      if (t < tmin[i]!) tmin[i] = t;
      if (t > tmax[i]!) tmax[i] = t;
      annual[i] = annual[i]! + precipM[m]![i]!;
    }
  }
  rasters["climate.temp.mean"] = mean;
  rasters["climate.temp.min"] = tmin;
  rasters["climate.temp.max"] = tmax;
  rasters["climate.precip.annual"] = annual;

  // ---- Snow and ice, from the year's temperatures and rain ----
  const snowYear = new Float32Array(n);
  for (let m = 0; m < 12; m++) {
    const p = precipM[m]!;
    const t = tempM[m]!;
    const snow = new Uint8Array(n);
    const seaIce = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      snowYear[i] = snowYear[i]! + p[i]! * snowShare(t[i]!);
      if (isLand[i] === 1) snow[i] = Math.round(100 * snowCover(t[i]!));
      else seaIce[i] = Math.round(100 * seaIceCover(t[i]!));
    }
    rasters[monthLayerId("climate", "snow", m + 1)] = snow;
    rasters[monthLayerId("climate", "seaice", m + 1)] = seaIce;
  }
  const ice = landIce({ grid, land: isLand, tempMax: tmax, snowMm: snowYear });
  rasters["climate.ice.thickness"] = ice;
  // Ice that lasts the year is snow cover in every month.
  for (let m = 1; m <= 12; m++) {
    const snow = rasters[monthLayerId("climate", "snow", m)] as Uint8Array;
    for (let i = 0; i < n; i++) if (ice[i]! > 0) snow[i] = 100;
  }
  return { rasters, features: [] };
}
