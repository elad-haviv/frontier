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
  /** What the name or the kind word says it is: a port goes on a shore, a peak on high ground. */
  role?: PlaceRole | undefined;
  /** Degrees; both or neither. */
  lat?: number | undefined;
  lon?: number | undefined;
  /** Where it is on the picture that was brought, as a share across and down (0 to 100), in place of degrees. */
  xPct?: number | undefined;
  yPct?: number | undefined;
  entryPath?: string | undefined;
  entryId?: string | undefined;
  note?: string | undefined;
}

export type PlaceRole = "port" | "peak" | "mine";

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

export const PORT_WORDS = /\b(port|harbou?r|haven|quay|wharf|landing)\b/i;
const PEAK_WORDS = /\b(mountains?|mount|peaks?|spires?|summit|tor|volcano|crag|hills?)\b/i;
const MINE_WORDS = /\b(mines?|quarry|quarries|diggings)\b/i;

/** What a place wants of the ground, from the kind word the author wrote and then from its name. */
export function roleOf(
  name: string,
  kindWord: string | undefined,
  kind: PlaceLine["kind"],
): PlaceRole | undefined {
  const w = kindWord ?? "";
  if (PORT_WORDS.test(w)) return "port";
  if (PEAK_WORDS.test(w)) return "peak";
  if (MINE_WORDS.test(w)) return "mine";
  if (PORT_WORDS.test(name)) return "port";
  if (kind === "landmark" && PEAK_WORDS.test(name)) return "peak";
  if (kind === "landmark" && MINE_WORDS.test(name)) return "mine";
  return undefined;
}

/** One line of the pasted list as it was read: for the table under the box. */
export interface PlaceRow {
  /** The line's number in the text (from 1). */
  line: number;
  name: string;
  kind: "settlement" | "landmark";
  /** The kind word as written, when it made the place a landmark ("mountain"). */
  kindWord?: string | undefined;
  /** Where: degrees, a spot on the picture, or none (the place waits). */
  where: { lat: number; lon: number } | { xPct: number; yPct: number } | null;
  /** Why the line was not read, in a sentence that names the bad number. */
  problem?: string | undefined;
}

const fmtDeg = (v: number): string => String(Math.round(v * 100) / 100);

/**
 * Reads a pasted list: one place a line, `Name`, `Name, kind`, `Name, latitude, longitude`
 * (degrees; a trailing N, S, E or W works: `Aldmere, 31.2N, 12E`) or `Name, x%, y%` (where it is on
 * the picture: 30% across, 40% down). Lines that cannot be read are returned with a sentence saying
 * which number is wrong, and nothing is guessed. `rows` has every line in the order written.
 */
export function parsePlaces(text: string): {
  lines: PlaceLine[];
  problems: { line: number; message: string }[];
  rows: PlaceRow[];
} {
  const lines: PlaceLine[] = [];
  const problems: { line: number; message: string }[] = [];
  const rows: PlaceRow[] = [];
  const num = (raw: string, pos: string, neg: string): number | null => {
    const m = /^(-?\d+(?:\.\d+)?)\s*°?\s*([nsew])?$/i.exec(raw.trim());
    if (!m) return null;
    let v = Number(m[1]);
    const d = m[2]?.toUpperCase();
    if (d === neg) v = -Math.abs(v);
    else if (d === pos) v = Math.abs(v);
    return v;
  };
  const pct = (raw: string): number | null => {
    const m = /^(\d+(?:\.\d+)?)\s*%$/.exec(raw.trim());
    return m ? Number(m[1]) : null;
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
    let kindWord: string | undefined;
    const nums: string[] = [];
    for (const p of rest) {
      if (/^-?\d/.test(p)) nums.push(p);
      else {
        kindWord = p;
        kind = SETTLEMENT_WORDS.has(p.toLowerCase()) ? "settlement" : "landmark";
      }
    }
    const role = roleOf(name, kindWord, kind);
    if (role === "port") kind = "settlement";
    const base = { name, kind, ...(role ? { role } : {}) };
    const row: PlaceRow = {
      line: i + 1,
      name,
      kind,
      ...(kind === "landmark" && kindWord ? { kindWord } : {}),
      where: null,
    };
    const bad = (message: string) => {
      problems.push({ line: i + 1, message });
      rows.push({ ...row, problem: message });
    };
    if (nums.length === 0) {
      lines.push(base);
      rows.push(row);
      return;
    }
    if (nums.length !== 2)
      return bad(`"${name}": give both a latitude and a longitude, or neither.`);

    // A spot on the picture: both numbers end in %.
    const pcts = nums.map(pct);
    if (pcts.every((v) => v !== null)) {
      const [x, y] = pcts as [number, number];
      if (x > 100 || y > 100)
        return bad(
          `"${name}": ${x > 100 ? nums[0] : nums[1]} is not on the picture (it goes from 0% to 100%).`,
        );
      row.where = { xPct: x, yPct: y };
      lines.push({ ...base, xPct: x, yPct: y });
      rows.push(row);
      return;
    }
    if (pcts.some((v) => v !== null))
      return bad(`"${name}": write both numbers as percentages (30%, 40%) or both as degrees.`);

    const lat = num(nums[0]!, "N", "S");
    const lon = num(nums[1]!, "E", "W");
    if (lat === null || lon === null)
      return bad(
        `"${name}": ${lat === null ? `"${nums[0]}"` : `"${nums[1]}"`} could not be read as a number of degrees. Write 31.2N, 12E or 31.2, 12.`,
      );
    const latBad = lat < -90 || lat > 90;
    const lonBad = lon < -180 || lon > 180;
    if (latBad && lonBad)
      return bad(
        `"${name}": these look like map coordinates, not latitude and longitude. Leave the position out and place it on the picture or the map later.`,
      );
    if (latBad)
      return bad(
        `"${name}": ${nums[0]} is not a latitude (from 90 S to 90 N).${
          Math.abs(lon) <= 90 && Math.abs(lat) <= 180
            ? ` Did you mean "${name}, ${nums[1]}, ${nums[0]}" (latitude first)?`
            : ""
        }`,
      );
    if (lonBad) return bad(`"${name}": ${nums[1]} is not a longitude (from 180 W to 180 E).`);
    row.where = { lat, lon };
    lines.push({ ...base, lat, lon });
    rows.push(row);
  });
  return { lines, problems, rows };
}

/** Degrees at a spot on a picture: `xPct` across from the west edge, `yPct` down from the north edge. */
export function degreesOnPicture(
  box: { latMinDeg: number; latMaxDeg: number; lonMinDeg: number; lonMaxDeg: number },
  xPct: number,
  yPct: number,
): { lat: number; lon: number } {
  const lat = box.latMaxDeg - (yPct / 100) * (box.latMaxDeg - box.latMinDeg);
  const lon = box.lonMinDeg + (xPct / 100) * (box.lonMaxDeg - box.lonMinDeg);
  return { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 };
}

/** The write-up of a row's position for the table: "20°N 10°E", "30% across, 40% down" or "waits for a spot". */
export function whereWords(row: Pick<PlaceRow, "where">): string {
  const w = row.where;
  if (!w) return "waits for a spot";
  if ("xPct" in w) return `${fmtDeg(w.xPct)}% across, ${fmtDeg(w.yPct)}% down the picture`;
  const f = (v: number, p: string, n: string) => `${fmtDeg(Math.abs(v))}°${v >= 0 ? p : n}`;
  return `${f(w.lat, "N", "S")} ${f(w.lon, "E", "W")}`;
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
  /**
   * The share of the world's area the land picture reads as land, 0 to 1, when it covers the whole
   * world: it is what the stage shows as its land share, so step 2 and the built world agree.
   */
  landShare?: number | undefined;
  /** A picture kept with the world to look at, not read (the painted map beside a height map). */
  lookAt?: { assetId: string; name: string } | undefined;
  places: readonly PlaceLine[];
  facts: KnownFacts;
}

export interface Adopted {
  inputs: WorldInputs;
  given: Given[];
}

const coversWorld = (r: ImportRef): boolean =>
  r.latMinDeg <= -90 && r.latMaxDeg >= 90 && r.lonMinDeg <= -180 && r.lonMaxDeg >= 180;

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

    // What step 2 read of the picture is the land share the stage shows, when the picture is the whole world.
    const crustPicture = d.stages.crust.source === "import" ? d.stages.crust.import : undefined;
    if (plan.landShare !== undefined && crustPicture && coversWorld(crustPicture))
      d.stages.crust.landFraction = Math.min(
        1,
        Math.max(0, Math.round(plan.landShare * 1000) / 1000),
      );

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
          value: f.dayHours,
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
          value: f.axialTiltDeg,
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
          value: f.yearDays,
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
          value: f.moons,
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
          props: {
            name: p.name,
            adopted: true,
            how: "given",
            ...(p.role === "port" ? { port: true } : {}),
          },
        });
      } else {
        waiting.push({
          id,
          name: p.name,
          kind: p.kind,
          ...(p.role ? { role: p.role } : {}),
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
    d.adopt = {
      given,
      unplaced: waiting,
      ...(plan.lookAt ? { looked: [plan.lookAt] } : {}),
    };
  });
  return { inputs, given };
}

const trim = (v: number): string => String(Math.round(v * 100) / 100);

// ---- Finding a position for the places that have none -------------------------------------------------------------------

/** A waiting place and the spot the wizard chose for it. */
export interface Placement {
  id: string;
  name: string;
  at: [number, number, number];
  /** Where it went, in words: "on the coast", "on high ground". */
  how: string;
}

/** The area-weighted share of the globe a land mask covers, 0 to 1. */
export function landShareOfMask(grid: Grid, mask: Raster): number {
  let land = 0;
  let total = 0;
  for (let i = 0; i < grid.count; i++) {
    total += grid.area[i]!;
    if (mask[i]! > 0.5) land += grid.area[i]!;
  }
  return total > 0 ? land / total : 0;
}

const EARTH_KM = 6371;

/**
 * Where each waiting place would sit, in the order they were named: the best cell of the built world
 * that fits what the place is. A port takes a coastal cell, a peak or a mine the high ground, a town
 * watered land (the same test the checks use, so the checks have nothing to say about the choice).
 * None is put near another place. The same world always gives the same answer.
 */
export function placementsFor(
  inputs: Pick<WorldInputs, "seed" | "planet" | "adopt" | "userFeatures">,
  surface: { n: number; rasters: Readonly<Record<string, Raster>> },
): Placement[] {
  const out: Placement[] = [];
  const waiting = inputs.adopt?.unplaced ?? [];
  if (waiting.length === 0) return out;
  const grid: Grid = makeGrid(surface.n);
  const height = surface.rasters["erosion.height"] ?? surface.rasters["height.v0"];
  if (!height) return out;
  const sea = inputs.planet.seaLevelM;
  const habit = surface.rasters["life.habitability"] ?? surface.rasters["resources.water"];
  const river = surface.rasters["water.river"];
  const lake = surface.rasters["water.lake"];
  const fresh = surface.rasters["resources.water"];
  const rng = makeRng(inputs.seed, "adopt-places");
  const land = (i: number): boolean => height[i]! > sea;
  const coast = (i: number): boolean => {
    for (let k = 0; k < 8; k++) if (!land(grid.nbr8[i * 8 + k]!)) return true;
    return false;
  };
  // About 150 km: two days on foot, the distance the "no water" check uses.
  const kmPerCell = grid.cellWidth * EARTH_KM * inputs.planet.radiusEarth;
  const rings = Math.max(1, Math.round(150 / kmPerCell));
  const watered = (i: number): boolean => {
    if (fresh && fresh[i]! >= 0.25) return true;
    const seen = new Set<number>([i]);
    let frontier = [i];
    for (let s = 0; s <= rings; s++) {
      for (const c of frontier)
        if ((river && river[c]) || (lake && lake[c]) || !land(c)) return true;
      const next: number[] = [];
      for (const c of frontier)
        for (let k = 0; k < 8; k++) {
          const j = grid.nbr8[c * 8 + k]!;
          if (!seen.has(j)) {
            seen.add(j);
            next.push(j);
          }
        }
      frontier = next;
    }
    return false;
  };
  const taken: [number, number, number][] = inputs.userFeatures.map((u) => u.position);
  const minDot = Math.cos(Math.max(0.12, 6 * grid.cellWidth));
  const high = (i: number, span: number): number =>
    Math.min(1, Math.max(0, (height[i]! - sea) / span));
  for (const w of waiting) {
    const role = w.role ?? (w.kind === "landmark" ? "peak" : undefined);
    const score = new Float32Array(grid.count);
    for (let i = 0; i < grid.count; i++) {
      const jitter = rng.next() * 0.15;
      if (!land(i)) score[i] = -1;
      else if (role === "port") score[i] = coast(i) ? (habit ? habit[i]! : 0.5) + jitter : -1;
      else if (role === "peak") score[i] = high(i, 3000) + jitter;
      else if (role === "mine") score[i] = Math.min(high(i, 1800), 1.2 - high(i, 6000)) + jitter;
      else score[i] = (habit ? habit[i]! : 0.5) + jitter;
    }
    const order = Array.from({ length: grid.count }, (_, i) => i)
      .filter((i) => score[i]! >= 0)
      .sort((a, b) => score[b]! - score[a]! || a - b);
    const needsWater = role !== "peak" && role !== "mine";
    let best = -1;
    for (const i of order) {
      const v: [number, number, number] = [grid.x[i]!, grid.y[i]!, grid.z[i]!];
      if (taken.some((t) => t[0] * v[0] + t[1] * v[1] + t[2] * v[2] > minDot)) continue;
      if (needsWater && !watered(i)) continue;
      best = i;
      break;
    }
    if (best < 0) continue;
    const at: [number, number, number] = [grid.x[best]!, grid.y[best]!, grid.z[best]!];
    out.push({
      id: w.id,
      name: w.name,
      at,
      how:
        role === "port"
          ? "on the coast"
          : role === "peak"
            ? "on high ground"
            : role === "mine"
              ? "in the hills"
              : "on watered land",
    });
    taken.push(at);
  }
  return out;
}

/** Where a waiting place would sit, by its id (see `placementsFor`). */
export function positionsFor(
  inputs: Pick<WorldInputs, "seed" | "planet" | "adopt" | "userFeatures">,
  surface: { n: number; rasters: Readonly<Record<string, Raster>> },
): Map<string, [number, number, number]> {
  return new Map(placementsFor(inputs, surface).map((p) => [p.id, p.at]));
}

/**
 * Gives the waiting places their positions (in a draft inside `session.edit`): each becomes one of the
 * author's own points, marked as a spot the wizard chose. Places the world has no room for stay
 * waiting. Returns where each went.
 */
export function placeWaitingDetailed(
  draft: WorldInputs,
  surface: { n: number; rasters: Readonly<Record<string, Raster>> },
): Placement[] {
  const spots = placementsFor(draft, surface);
  const done = new Set(spots.map((p) => p.id));
  for (const w of draft.adopt?.unplaced ?? []) {
    const at = spots.find((p) => p.id === w.id)?.at;
    if (!at) continue;
    draft.userFeatures.push({
      id: w.id,
      kind: w.kind,
      position: at,
      props: {
        name: w.name,
        adopted: true,
        how: "inferred",
        ...(w.role === "port" ? { port: true } : {}),
      },
    });
  }
  if (draft.adopt) draft.adopt.unplaced = draft.adopt.unplaced.filter((w) => !done.has(w.id));
  return spots;
}

/** As `placeWaitingDetailed`, returning how many were placed. */
export function placeWaiting(
  draft: WorldInputs,
  surface: { n: number; rasters: Readonly<Record<string, Raster>> },
): number {
  return placeWaitingDetailed(draft, surface).length;
}

/** The author puts one waiting place at a spot of their own choosing (inside `session.edit`). */
export function placeOne(
  draft: WorldInputs,
  id: string,
  at: readonly [number, number, number],
): boolean {
  const w = draft.adopt?.unplaced.find((x) => x.id === id);
  if (!w || !draft.adopt) return false;
  draft.userFeatures.push({
    id: w.id,
    kind: w.kind,
    position: [at[0], at[1], at[2]],
    props: {
      name: w.name,
      adopted: true,
      how: "given",
      ...(w.role === "port" ? { port: true } : {}),
    },
  });
  draft.adopt.unplaced = draft.adopt.unplaced.filter((x) => x.id !== id);
  return true;
}

export const latLonOf = (v: readonly [number, number, number]): { lat: number; lon: number } => {
  const { lat, lon } = vecToLatLon([v[0], v[1], v[2]]);
  return { lat: (lat * 180) / Math.PI, lon: (lon * 180) / Math.PI };
};
