/**
 * The screen's side of tectonics, as plain functions so they can be tested without a browser:
 * the plates of a frame, the steps of the timeline and how they are named, and what to draw over
 * the map (boundary lines, arrows, hotspots) for a step.
 */
import type { Frame } from "../../../wizard/engine/index.ts";
import { type Feature, type Vec3, makeGrid } from "../../../wizard/index.ts";
import {
  type BoundaryKind,
  BOUNDARY_KINDS,
  SNAPSHOT_STEPS,
  boundaryLines,
  classifyEdges,
  eastNorth,
  eastNorthCmYr,
  motionOf,
  snapLayer,
} from "../../../wizard/stages/plates.ts";

export interface PlateInfo {
  index: number;
  name: string;
  poleLat: number;
  poleLon: number;
  rateDegMyr: number;
  speedCmYr: number;
  headingDeg: number;
  share: number;
  continental: number;
  locked: boolean;
  /** Where the plate's heart is (at the start of the history in forward mode). */
  centreLat: number;
  centreLon: number;
  position: Vec3;
}

/** The plates of a frame, in order of their number. Empty before tectonics has run. */
export function platesOfFrame(frame: Frame | null): PlateInfo[] {
  if (!frame) return [];
  return frame.features
    .filter((f) => f.kind === "plate" && f.geom === "point")
    .map((f): PlateInfo => {
      const p = f.props as Record<string, unknown>;
      const num = (k: string, d = 0): number => (typeof p[k] === "number" ? (p[k] as number) : d);
      return {
        index: num("index"),
        name: typeof p["name"] === "string" ? (p["name"] as string) : `Plate ${num("index") + 1}`,
        poleLat: num("poleLat"),
        poleLon: num("poleLon"),
        rateDegMyr: num("rateDegMyr"),
        speedCmYr: num("speedCmYr"),
        headingDeg: num("headingDeg"),
        share: num("share"),
        continental: num("continental"),
        locked: p["locked"] === true,
        centreLat: num("centreLat"),
        centreLon: num("centreLon"),
        position: (f as Extract<Feature, { geom: "point" }>).position,
      };
    })
    .sort((a, b) => a.index - b.index);
}

/** How many snapshots the timeline has (0 when the plates are inferred or not built). */
export function snapshotCount(frame: Frame | null): number {
  if (!frame) return 0;
  let n = 0;
  while (frame.rasters[snapLayer("plate", n)]) n++;
  return n;
}

/** The step the slider rests on: the present, which is the last snapshot. */
export const presentStep = (frame: Frame | null): number => Math.max(0, snapshotCount(frame) - 1);

/** "Present", "120 Myr ago" or "Start, 200 Myr ago". */
export function stepWords(step: number, steps: number, spanMyr: number): string {
  if (steps <= 1) return "Present";
  const ago = Math.round((spanMyr * (steps - 1 - step)) / (steps - 1));
  if (ago <= 0) return "Present";
  return step === 0 ? `Start, ${ago} Myr ago` : `${ago} Myr ago`;
}

export interface TectonicsDraw {
  lines: { kind: BoundaryKind; points: Vec3[] }[];
  arrows: { position: Vec3; direction: Vec3; speed: number }[];
  hotspots: Vec3[];
  tracks: Vec3[][];
}

export const NO_TECTONICS: TectonicsDraw = { lines: [], arrows: [], hotspots: [], tracks: [] };

/**
 * What to draw over the map at a step of the timeline. The present reads the stage's own boundary
 * features; an earlier step works the boundaries out again from that step's plate map, with the
 * plates' motions (which do not change over the history).
 */
export function tectonicsDraw(frame: Frame | null, step: number | null): TectonicsDraw {
  if (!frame) return NO_TECTONICS;
  const plates = platesOfFrame(frame);
  if (plates.length === 0) return NO_TECTONICS;
  const grid = makeGrid(frame.n);
  const steps = snapshotCount(frame);
  const at = step === null || steps === 0 ? steps - 1 : Math.max(0, Math.min(steps - 1, step));
  const present = steps === 0 || at === steps - 1;
  const lines: TectonicsDraw["lines"] = [];
  const plateRaster = present ? frame.rasters["plates.id"] : frame.rasters[snapLayer("plate", at)];
  const crustRaster = present
    ? (frame.rasters["plates.crust"] ?? frame.rasters["crust.mask"])
    : frame.rasters[snapLayer("crust", at)];
  const motions = plates.map((p) => motionOf(p.poleLat, p.poleLon, p.rateDegMyr));
  if (present) {
    for (const f of frame.features) {
      if (f.kind !== "boundary" || f.geom !== "path") continue;
      const kind = f.props["type"] as BoundaryKind;
      if (BOUNDARY_KINDS.includes(kind)) lines.push({ kind, points: f.points });
    }
  } else if (plateRaster && crustRaster) {
    const edges = classifyEdges(grid, plateRaster as Uint8Array, crustRaster as Uint8Array, {
      motions,
      rank: plates.map(() => 0),
      radiusKm: 6371,
    });
    for (const l of boundaryLines(grid, edges)) lines.push({ kind: l.kind, points: l.points });
  }
  // One arrow per plate, from the middle of the plate in that step.
  const arrows: TectonicsDraw["arrows"] = [];
  if (plateRaster) {
    const sum = plates.map(() => [0, 0, 0] as Vec3);
    const cells = new Uint32Array(plates.length);
    for (let i = 0; i < grid.count; i++) {
      const p = plateRaster[i]!;
      if (p >= sum.length) continue;
      sum[p]![0] += grid.x[i]!;
      sum[p]![1] += grid.y[i]!;
      sum[p]![2] += grid.z[i]!;
      cells[p]!++;
    }
    plates.forEach((pl, k) => {
      const s = sum[k]!;
      const len = Math.hypot(s[0], s[1], s[2]);
      if (cells[k]! < 3 || len < 1e-9) return;
      const c: Vec3 = [s[0] / len, s[1] / len, s[2] / len];
      const v = eastNorthCmYr(c, motions[k]!);
      const speed = Math.hypot(v.e, v.n);
      if (speed < 0.05) return;
      const { east, north } = eastNorth(c);
      const direction: Vec3 = [
        (east[0] * v.e + north[0] * v.n) / speed,
        (east[1] * v.e + north[1] * v.n) / speed,
        (east[2] * v.e + north[2] * v.n) / speed,
      ];
      arrows.push({ position: c, direction, speed });
    });
  }
  const hotspots = frame.features
    .filter((f) => f.kind === "hotspot" && f.geom === "point")
    .map((f) => (f as Extract<Feature, { geom: "point" }>).position);
  const tracks = present
    ? frame.features.flatMap((f) =>
        f.kind === "hotspot-track" && f.geom === "path" ? [f.points] : [],
      )
    : [];
  return { lines, arrows, hotspots, tracks };
}

export { SNAPSHOT_STEPS };

/** What the plates made, in a few plain lines for the panel. Empty before tectonics has run. */
export function tectonicsLines(frame: Frame | null): string[] {
  if (!frame) return [];
  const plates = platesOfFrame(frame);
  if (plates.length === 0) return [];
  const count = (kind: string, type?: string): number =>
    frame.features.filter((f) => f.kind === kind && (!type || f.props["type"] === type)).length;
  const lines: string[] = [];
  const bits = BOUNDARY_KINDS.map((k) => [k, count("boundary", k)] as const).filter(
    ([, n]) => n > 0,
  );
  const word = {
    subduction: "subduction",
    collision: "collision",
    rift: "rift",
    transform: "sliding",
  };
  lines.push(
    `${plates.length} plates meet along ${count("boundary")} stretches of boundary${
      bits.length ? `: ${bits.map(([k, n]) => `${n} ${word[k]}`).join(", ")}` : ""
    }.`,
  );
  const hot = count("hotspot");
  if (hot > 0)
    lines.push(`${hot} hotspot${hot === 1 ? "" : "s"}, each leaving a chain of islands.`);
  const ages = frame.features
    .filter((f) => f.kind === "orogen")
    .map((f) => f.props["ageMyr"])
    .filter((a): a is number => typeof a === "number");
  if (ages.length > 0) {
    lines.push(
      `${ages.length} mountain ranges, from ${Math.min(...ages)} to ${Math.max(...ages)} million years old.`,
    );
  }
  const basins = count("ancient-basin");
  if (basins > 0)
    lines.push(`${basins} ancient basin${basins === 1 ? "" : "s"}, where coal and oil may lie.`);
  return lines;
}
