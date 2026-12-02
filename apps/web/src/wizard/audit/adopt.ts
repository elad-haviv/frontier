/**
 * Adopting an existing world: turns what the author already has (a land mask or height map, a list
 * of places, library entries, known facts such as the length of the day) into the inputs of a new
 * wizard world. What the author brings is marked "given" and kept: the picture's stage is locked,
 * the places are the author's own points that no run replaces, the facts sit on the solar system's
 * stages and those stages are locked. What the author did not bring is generated to fit by the
 * ordinary stages. Pure: the picture itself is kept by the host, the plan holds only its reference.
 */
import {
  type ImportRef,
  type WorldInputs,
  defaultInputs,
  lockStage,
  stableHash,
  updateInputs,
} from "../core/index.ts";
import { type Grid, type Raster, makeGrid } from "../core/grid.ts";
import { latLonToVec, makeRng, vecToLatLon } from "../core/util.ts";
import { deriveSources } from "../system/derive.ts";
import { syncPlanetFromSystem, systemOf } from "../system/link.ts";
import { addMoon, deriveMoon, patchMoon } from "../system/moons.ts";
import { patchPlanet } from "../system/actions.ts";
import type { Given, Unplaced } from "./schema.ts";

// ---- The list of places --------------------------------------------------------------------------------------------

export interface PlaceLine {
  name: string;
  kind: "settlement" | "landmark";
  /** Degrees; both or neither. */
  lat?: number | undefined;
  lon?: number | undefined;
  entryPath?: string | undefined;
  entryId?: string | undefined;
  note?: string | undefined;
}

const SETTLEMENT_WORDS = new Set([
  "town",
  "city",
  "village",
  "hamlet",
  "port",
  "harbour",
  "harbor",
  "capital",
  "fort",
  "fortress",
  "settlement",
  "castle",
]);

/**
 * Reads a pasted list: one place a line, `Name`, `Name, kind`, or `Name, latitude, longitude`
 * (degrees; a trailing N, S, E or W works: `Aldmere, 31.2N, 12E`). Lines that cannot be read are
 * returned with a sentence saying why, and nothing is guessed.
 */
export function parsePlaces(text: string): {
  lines: PlaceLine[];
  problems: { line: number; message: string }[];
} {
  const lines: PlaceLine[] = [];
  const problems: { line: number; message: string }[] = [];
  const num = (raw: string, pos: string, neg: string): number | null => {
    const m = /^(-?\d+(?:\.\d+)?)\s*°?\s*([nsew])?$/i.exec(raw.trim());
    if (!m) return null;
    let v = Number(m[1]);
    const d = m[2]?.toUpperCase();
    if (d === neg) v = -Math.abs(v);
    else if (d === pos) v = Math.abs(v);
    return v;
  };
  text.split(/\r?\n/).forEach((raw, i) => {
    const t = raw.trim();
    if (!t || t.startsWith("#")) return;
    const parts = t
      .split(/[,;\t]/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    const name = parts[0]!.slice(0, 120);
    const rest = parts.slice(1);
    let kind: PlaceLine["kind"] = "settlement";
    const nums: string[] = [];
    for (const p of rest) {
      if (/^-?\d/.test(p)) nums.push(p);
      else kind = SETTLEMENT_WORDS.has(p.toLowerCase()) ? "settlement" : "landmark";
    }
    if (nums.length === 0) return void lines.push({ name, kind });
    if (nums.length !== 2)
      return void problems.push({
        line: i + 1,
        message: `"${name}": give both a latitude and a longitude, or neither.`,
      });
    const lat = num(nums[0]!, "N", "S");
    const lon = num(nums[1]!, "E", "W");
    if (lat === null || lon === null)
      return void problems.push({
        line: i + 1,
        message: `"${name}": the position could not be read.`,
      });
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180)
      return void problems.push({
        line: i + 1,
        message: `"${name}": latitude goes from −90 to 90 and longitude from −180 to 180.`,
      });
    lines.push({ name, kind, lat, lon });
  });
  return { lines, problems };
}

// ---- The plan -------------------------------------------------------------------------------------------------------------------

export interface KnownFacts {
  dayHours?: number | undefined;
  yearDays?: number | undefined;
  axialTiltDeg?: number | undefined;
  /** How many moons the world has (0 is a fact too). */
  moons?: number | undefined;
}

export interface AdoptPlan {
  name: string;
  seed: number;
  /** A land and sea picture, as the import dialog's reference. */
  landImport?: ImportRef | undefined;
  /** A height map; with `landFromHeights` the land and sea are read from it. */
  heightImport?: ImportRef | undefined;
  landFromHeights?: boolean | undefined;
  seaLevelM?: number | undefined;
  places: readonly PlaceLine[];
  facts: KnownFacts;
}

export interface Adopted {
  inputs: WorldInputs;
  given: Given[];
}

const words = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The wizard world built around what the author brought. */
export function adoptWorld(plan: AdoptPlan): Adopted {
  const given: Given[] = [];
  const inputs = updateInputs(defaultInputs(plan.seed, plan.name), (d) => {
    // The pictures: imported, then locked as the truth the other stages are made to fit.
    if (plan.landImport) {
      d.stages.crust.import = plan.landImport;
      d.stages.crust.source = "import";
      d.locks.push(lockStage("crust"));
      given.push({
        id: "crust",
        where: "crust",
        level: "surface",
        label: `Land and sea: ${plan.landImport.name || "your picture"}`,
        how: "given",
      });
    }
    if (plan.heightImport) {
      d.stages.height.import = plan.heightImport;
      if (plan.seaLevelM !== undefined) d.planet.seaLevelM = plan.seaLevelM;
      d.locks.push(lockStage("height"));
      given.push({
        id: "height",
        where: "height",
        level: "surface",
        label: `Heights: ${plan.heightImport.name || "your height map"}`,
        how: "given",
      });
      if (plan.landFromHeights && !plan.landImport) {
        d.stages.crust.import = { ...plan.heightImport, kind: "landmask" };
        d.stages.crust.source = "import";
        d.locks.push(lockStage("crust"));
        given.push({
          id: "crust",
          where: "crust",
          level: "surface",
          label: "Land and sea: read from your height map",
          how: "inferred",
        });
      }
      if (plan.seaLevelM !== undefined)
        given.push({
          id: "sea",
          where: "card",
          level: "surface",
          label: `Sea level: found in your height map (${Math.round(plan.seaLevelM)} m)`,
          how: "inferred",
        });
    }

    // The facts, on the solar system's own stages.
    const f = plan.facts;
    const system = systemOf(d);
    const host = system.planets.find((p) => p.id === system.hostId);
    d.system = system;
    if (host) {
      if (f.dayHours !== undefined) {
        patchPlanet(system, host.id, { dayHours: f.dayHours });
        given.push({
          id: "fact-day",
          where: "card",
          level: "system",
          label: `Day length: ${trim(f.dayHours)} hours`,
          how: "given",
        });
      }
      if (f.axialTiltDeg !== undefined) {
        patchPlanet(system, host.id, { axialTiltDeg: f.axialTiltDeg });
        given.push({
          id: "fact-tilt",
          where: "card",
          level: "system",
          label: `Axial tilt: ${trim(f.axialTiltDeg)}°`,
          how: "given",
        });
      }
      if (f.yearDays !== undefined) {
        // Kepler: the orbit that takes this long round this star.
        const mass = deriveSources(system).centralMassSolar;
        const a = Math.cbrt(mass * (f.yearDays / 365.25) ** 2);
        patchPlanet(system, host.id, { semiMajorAU: Math.max(0.005, Math.min(5000, a)) });
        system.locks.planets = true;
        given.push({
          id: "fact-year",
          where: "planets",
          level: "system",
          label: `Year length: ${trim(f.yearDays)} days`,
          how: "given",
        });
      }
      if (f.dayHours !== undefined || f.axialTiltDeg !== undefined) system.locks.card = true;
      if (f.moons !== undefined) {
        system.moons = system.moons.filter((m) => m.hostId !== host.id);
        for (let i = 0; i < f.moons; i++) if (!addMoon(system, d.seed, host.id)) break;
        // Spread them evenly in the log of the distance between the break-up line and the stable
        // limit, so that none crowds another and none is torn apart or lost.
        const own = system.moons.filter((m) => m.hostId === host.id);
        const facts = own[0] ? deriveMoon(system, own[0], deriveSources(system)) : null;
        if (facts) {
          const lo = (facts.rocheLooseKm * 1.6) / (1 - own[0]!.eccentricity);
          const hi = Math.max(lo * 1.5, (facts.stableLimitKm * 0.7) / (1 + own[0]!.eccentricity));
          own.forEach((m, i) => {
            const t = own.length === 1 ? 0.3 : i / (own.length - 1);
            patchMoon(system, m.id, {
              semiMajorKm: Math.round(lo * Math.pow(hi / lo, t)),
              // Many moons are small ones: a crowd of Moon-sized worlds could not keep apart.
              ...(own.length > 3 ? { radiusKm: Math.min(m.radiusKm, 250) } : {}),
              locked: true,
            });
          });
          system.moons.sort((x, y) => x.semiMajorKm - y.semiMajorKm);
        }
        system.made.moons = true;
        system.edited.moons = true;
        system.locks.moons = true;
        given.push({
          id: "fact-moons",
          where: "moons",
          level: "system",
          label: f.moons === 0 ? "No moons" : words(f.moons, "moon"),
          how: "given",
        });
      }
      syncPlanetFromSystem(d);
    }

    // The places: the author's own points (never replaced by a run), or waiting for a position.
    const waiting: Unplaced[] = [];
    for (const [i, p] of plan.places.entries()) {
      const id = `adopt-${stableHash([p.name, i]).slice(0, 8)}`;
      d.featureMeta[id] = {
        name: p.name,
        ...(p.entryPath ? { entryPath: p.entryPath } : {}),
        ...(p.entryId ? { entryId: p.entryId } : {}),
        ...(p.note ? { note: p.note } : {}),
      };
      if (p.lat !== undefined && p.lon !== undefined) {
        d.userFeatures.push({
          id,
          kind: p.kind,
          position: latLonToVec((p.lat * Math.PI) / 180, (p.lon * Math.PI) / 180),
          props: { name: p.name, adopted: true },
        });
      } else {
        waiting.push({
          id,
          name: p.name,
          kind: p.kind,
          ...(p.entryPath ? { entryPath: p.entryPath } : {}),
          ...(p.entryId ? { entryId: p.entryId } : {}),
        });
      }
    }
    if (plan.places.length > 0)
      given.push({
        id: "places",
        where: "places",
        level: "surface",
        label: `${words(plan.places.length, "place")} you named${waiting.length ? ` (${waiting.length} waiting for a position)` : ""}`,
        how: "given",
      });
    d.adopt = { given, unplaced: waiting };
  });
  return { inputs, given };
}

const trim = (v: number): string => String(Math.round(v * 100) / 100);

// ---- Finding a position for the places that have none -------------------------------------------------------------------

/** Where a waiting place would sit: the best cell of the built world that is not too near another. */
export function positionsFor(
  inputs: Pick<WorldInputs, "seed" | "planet" | "adopt" | "userFeatures">,
  surface: { n: number; rasters: Readonly<Record<string, Raster>> },
): Map<string, [number, number, number]> {
  const out = new Map<string, [number, number, number]>();
  const waiting = inputs.adopt?.unplaced ?? [];
  if (waiting.length === 0) return out;
  const grid: Grid = makeGrid(surface.n);
  const height = surface.rasters["erosion.height"] ?? surface.rasters["height.v0"];
  if (!height) return out;
  const sea = inputs.planet.seaLevelM;
  const habit = surface.rasters["life.habitability"] ?? surface.rasters["resources.water"];
  const rng = makeRng(inputs.seed, "adopt-places");
  // Settlements like habitable, watered ground; landmarks like height and the odd corner.
  const score = (i: number, kind: string): number => {
    if (height[i]! <= sea) return -1;
    const jitter = rng.next() * 0.15;
    if (kind === "landmark") return Math.min(1, (height[i]! - sea) / 3000) + jitter;
    return (habit ? habit[i]! : 0.5) + jitter;
  };
  const taken: [number, number, number][] = inputs.userFeatures.map((u) => u.position);
  const minDot = Math.cos(Math.max(0.12, 6 * grid.cellWidth));
  for (const w of waiting) {
    let best = -1;
    let bestScore = -Infinity;
    for (let i = 0; i < grid.count; i++) {
      const s = score(i, w.kind);
      if (s <= bestScore) continue;
      const v: [number, number, number] = [grid.x[i]!, grid.y[i]!, grid.z[i]!];
      if (taken.some((t) => t[0] * v[0] + t[1] * v[1] + t[2] * v[2] > minDot)) continue;
      best = i;
      bestScore = s;
    }
    if (best < 0) continue;
    const v: [number, number, number] = [grid.x[best]!, grid.y[best]!, grid.z[best]!];
    out.set(w.id, v);
    taken.push(v);
  }
  return out;
}

/**
 * Gives the waiting places their positions (in a draft inside `session.edit`): each becomes one of the
 * author's own points. Places the world has no room for stay waiting. Returns how many were placed.
 */
export function placeWaiting(
  draft: WorldInputs,
  surface: { n: number; rasters: Readonly<Record<string, Raster>> },
): number {
  const spots = positionsFor(draft, surface);
  let n = 0;
  for (const w of draft.adopt?.unplaced ?? []) {
    const at = spots.get(w.id);
    if (!at) continue;
    draft.userFeatures.push({
      id: w.id,
      kind: w.kind,
      position: at,
      props: { name: w.name, adopted: true },
    });
    n++;
  }
  if (draft.adopt) draft.adopt.unplaced = draft.adopt.unplaced.filter((w) => !spots.has(w.id));
  return n;
}

export const latLonOf = (v: readonly [number, number, number]): { lat: number; lon: number } => {
  const { lat, lon } = vecToLatLon([v[0], v[1], v[2]]);
  return { lat: (lat * 180) / Math.PI, lon: (lon * 180) / Math.PI };
};
