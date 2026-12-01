/**
 * The brush's pure logic: which brush a stage has and why one is not available, how a stroke
 * becomes `EditOp`s (the override layer) and region locks, and the small operations on a stage's
 * hand work. No React, no browser: `paint.ts` and `BrushUi.tsx` use it, `brushModel.test.ts` tests it.
 */
import {
  type BrushOp,
  type Lock,
  type StageId,
  type Vec3,
  type WorldInputs,
  angleBetween,
  normalise,
} from "../../../wizard/index.ts";
import type { StageRow } from "../../../wizard/engine/index.ts";
import { RANGE_PAINT_OFF, RANGE_PAINT_ON } from "../../../wizard/stages/lifeIds.ts";

export type ToolMode =
  | "land"
  | "sea"
  | "raise"
  | "lower"
  | "smooth"
  | "set"
  | "paint"
  | "plate"
  | "lock"
  | "include"
  | "exclude";

export const MODE_LABELS: Record<ToolMode, string> = {
  land: "Paint land",
  sea: "Paint sea",
  raise: "Raise",
  lower: "Lower",
  smooth: "Smooth",
  set: "Set height",
  paint: "Paint biome",
  plate: "Draw a plate",
  lock: "Lock area",
  include: "Add to its range",
  exclude: "Take from its range",
};

export interface StageBrush {
  stage: StageId;
  /** The raster layer the brush paints on. */
  layer: string;
  modes: ToolMode[];
  /** A word for the stage's work, for messages. */
  noun: string;
}

/** The stages that have a brush, and what each one paints. */
export const STAGE_BRUSHES: Partial<Record<StageId, StageBrush>> = {
  crust: { stage: "crust", layer: "crust.mask", modes: ["land", "sea", "lock"], noun: "land" },
  height: {
    stage: "height",
    layer: "height.v0",
    modes: ["raise", "lower", "smooth", "set", "lock"],
    noun: "heights",
  },
  biomes: { stage: "biomes", layer: "biomes.class", modes: ["paint", "lock"], noun: "biomes" },
  // Draws where plates meet: paint a plate's area, and the boundary is where it ends.
  plates: { stage: "plates", layer: "plates.start", modes: ["plate"], noun: "plate boundaries" },
  // The layer is the range of the species picked on the Life layer (`brushFor` fills it in).
  life: { stage: "life", layer: "", modes: ["include", "exclude"], noun: "a species' range" },
};

const NO_BRUSH_WHY: Partial<Record<StageId, string>> = {
  climate:
    "Climate cannot be painted. It is worked out from the heights and the planet card: change those, or its sliders, instead.",
  water:
    "Water cannot be painted. Rivers follow the heights: change the heights and run Water again.",
  erosion: "Erosion cannot be painted. Paint Heights instead.",
  resources:
    "Resources cannot be painted. They follow the ground, the climate and the rivers: change those instead.",
  landmarks: "Landmarks cannot be painted. Add, move or hide places in the Places list instead.",
  civilisations:
    "Settlements cannot be painted. Add, move or hide places in the Places list instead.",
};

export type Availability = { ok: true; brush: StageBrush } | { ok: false; reason: string };

/** The brush the selected stage offers, or the reason there is none. */
export function brushFor(
  selected: StageId | "planet",
  stages: readonly StageRow[],
  hasLayer: (layer: string) => boolean,
  /** The layer of the species picked on the Life layer, when one is. */
  speciesLayer: string | null = null,
): Availability {
  if (selected === "planet") return { ok: false, reason: "Pick a stage to paint on." };
  let brush = STAGE_BRUSHES[selected];
  if (selected === "life" && brush) {
    if (!speciesLayer) {
      return {
        ok: false,
        reason:
          "Pick a species in Showing (or in Places) to paint its range. Plants and animals each have a range of their own.",
      };
    }
    brush = { ...brush, layer: speciesLayer };
  }
  const row = stages.find((s) => s.id === selected);
  if (!brush) {
    return {
      ok: false,
      reason: NO_BRUSH_WHY[selected] ?? `${row?.title ?? "This stage"} has no brush yet.`,
    };
  }
  if (!row?.built) return { ok: false, reason: `${row?.title ?? "This stage"} comes later.` };
  if (row.locked) return { ok: false, reason: `Unlock ${row.title} to paint on it.` };
  if (!row.hasOutputs || !hasLayer(brush.layer)) {
    return { ok: false, reason: `Run ${row.title} first: there is nothing to paint on yet.` };
  }
  return { ok: true, brush };
}

// ---- Settings ---------------------------------------------------------------------------------------------

export interface BrushSettings {
  mode: ToolMode;
  /** The brush's radius on the ground, in km. */
  sizeKm: number;
  /** 0.05..1 */
  strength: number;
  edge: "soft" | "hard";
  /** Index into BIOME_KINDS, for "Paint biome". */
  biome: number;
  /** For "Set height", metres. */
  heightM: number;
  /** The plate (its number from 0) that "Draw a plate" paints. */
  plate: number;
}

export const SIZE_MIN_KM = 150;
export const SIZE_MAX_KM = 3000;

export const DEFAULT_BRUSH: BrushSettings = {
  mode: "raise",
  sizeKm: 700,
  strength: 0.6,
  edge: "soft",
  biome: 7,
  heightM: 800,
  plate: 0,
};

/** Metres a full-strength stamp of Raise or Lower moves the heights. */
export const RAISE_STEP_M = 120;

const EARTH_KM = 6371;

/** The brush radius as an arc on the sphere (the unit edit ops use), for this planet. */
export function radiusRad(sizeKm: number, radiusEarth: number): number {
  const r = sizeKm / (EARTH_KM * Math.max(0.05, radiusEarth));
  return Math.min(1.2, Math.max(0.004, r));
}

/** The mode to use on a stage: the one asked for if the stage has it, else its first. */
export function modeFor(brush: StageBrush, wanted: ToolMode): ToolMode {
  return brush.modes.includes(wanted) ? wanted : brush.modes[0]!;
}

export function uses(mode: ToolMode): {
  strength: boolean;
  height: boolean;
  biome: boolean;
  plate: boolean;
  edge: boolean;
} {
  return {
    strength: mode === "raise" || mode === "lower" || mode === "smooth" || mode === "set",
    height: mode === "set",
    biome: mode === "paint",
    plate: mode === "plate",
    edge: mode !== "lock",
  };
}

/** Alt held while painting does the opposite: lower for raise, sea for land, and back. */
export function opposite(mode: ToolMode): ToolMode {
  const swap: Partial<Record<ToolMode, ToolMode>> = {
    raise: "lower",
    lower: "raise",
    land: "sea",
    sea: "land",
    include: "exclude",
    exclude: "include",
  };
  return swap[mode] ?? mode;
}

/** The words for the undo step of a stroke. */
export function strokeLabel(mode: ToolMode, brush: StageBrush): string {
  return mode === "lock" ? "Lock an area" : `${MODE_LABELS[mode]} (${brush.noun})`;
}

/** The brush op for one stamp. Returns null for the lock mode, which makes a lock instead. */
export function stampOp(args: {
  id: string;
  brush: StageBrush;
  mode: ToolMode;
  settings: BrushSettings;
  centre: Vec3;
  radius: number;
}): BrushOp | null {
  const { id, brush, mode, settings, centre, radius } = args;
  if (mode === "lock") return null;
  const base = {
    op: "brush" as const,
    id,
    stage: brush.stage,
    layer: brush.layer,
    centre: normalise(centre),
    radius,
    edge: settings.edge,
  };
  switch (mode) {
    case "land":
      return { ...base, mode: "land", strength: 1, value: 1 };
    case "sea":
      return { ...base, mode: "sea", strength: 1, value: 0 };
    case "raise":
      return { ...base, mode: "raise", strength: settings.strength, amount: RAISE_STEP_M };
    case "lower":
      return { ...base, mode: "lower", strength: settings.strength, amount: RAISE_STEP_M };
    case "smooth":
      return { ...base, mode: "smooth", strength: settings.strength };
    case "set":
      return { ...base, mode: "set", strength: settings.strength, value: settings.heightM };
    case "paint":
      return { ...base, mode: "paint", strength: 1, value: settings.biome };
    case "plate":
      return { ...base, mode: "paint", strength: 1, value: settings.plate };
    case "include":
      return { ...base, mode: "paint", strength: 1, value: RANGE_PAINT_ON };
    case "exclude":
      return { ...base, mode: "paint", strength: 1, value: RANGE_PAINT_OFF };
  }
}

// ---- Strokes ----------------------------------------------------------------------------------------------

/** The most stamps one stroke may hold, so a long scribble cannot grow the saved world without end. */
export const MAX_STAMPS_PER_STROKE = 400;
/** The most stamps one pointer event may add (a fast flick is filled in, up to this). */
const MAX_PER_EVENT = 24;

/** How far apart (radians) the stamps of a stroke are placed. Locks are spaced wider: each carries values. */
export function spacingFor(mode: ToolMode, radius: number): number {
  return Math.max(0.003, radius * (mode === "lock" ? 0.9 : 0.35));
}

/**
 * Turns the points a pointer passes into evenly spaced stamps: the first point always stamps,
 * and each later one fills in along the great circle from the last stamp. Stateful, one per stroke.
 */
export class StrokeSampler {
  private last: Vec3 | null = null;
  count = 0;

  constructor(
    private readonly spacing: number,
    private readonly cap = MAX_STAMPS_PER_STROKE,
  ) {}

  /** The stamp positions this point adds (maybe none). */
  add(point: Vec3): Vec3[] {
    const p = normalise(point);
    if (this.count >= this.cap) return [];
    if (!this.last) {
      this.last = p;
      this.count++;
      return [p];
    }
    const dist = angleBetween(this.last, p);
    if (dist < this.spacing) return [];
    const out: Vec3[] = [];
    const steps = Math.min(MAX_PER_EVENT, Math.floor(dist / this.spacing));
    const from = this.last;
    for (let k = 1; k <= steps && this.count < this.cap; k++) {
      const q = slerp(from, p, (k * this.spacing) / dist);
      out.push(q);
      this.last = q;
      this.count++;
    }
    return out;
  }
}

function slerp(a: Vec3, b: Vec3, t: number): Vec3 {
  const omega = angleBetween(a, b);
  if (omega < 1e-9) return a;
  const s = Math.sin(omega);
  const wa = Math.sin((1 - t) * omega) / s;
  const wb = Math.sin(t * omega) / s;
  return normalise([a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb]);
}

// ---- A stage's hand work ---------------------------------------------------------------------------------

/** The stroke an id belongs to: ids are `<stroke>.<k>`. */
const strokeOf = (id: string): string => id.split(".")[0] ?? id;

export interface HandWork {
  /** Brush strokes (a drag is one). */
  strokes: number;
  /** Locked areas (a drag is one). */
  areas: number;
  /** Everything else the stage has by hand: features moved, added, renamed. */
  other: number;
}

export function handWork(inputs: WorldInputs, stage: StageId): HandWork {
  const strokes = new Set<string>();
  let other = 0;
  for (const o of inputs.edits) {
    if (o.stage !== stage) continue;
    if (o.op === "brush") strokes.add(strokeOf(o.id));
    else other++;
  }
  const areas = new Set<string>();
  for (const l of inputs.locks)
    if (l.kind === "region" && l.stage === stage) areas.add(strokeOf(l.id));
  return { strokes: strokes.size, areas: areas.size, other };
}

/** Removes every hand edit of the stage (brush strokes and feature edits) from a draft of the inputs. */
export function clearStageEdits(draft: WorldInputs, stage: StageId): void {
  draft.edits = draft.edits.filter((o) => o.stage !== stage);
}

/** Removes the stage's locked areas from a draft of the inputs; stage locks and feature locks stay. */
export function clearAreaLocks(draft: WorldInputs, stage: StageId): void {
  draft.locks = draft.locks.filter((l: Lock) => !(l.kind === "region" && l.stage === stage));
}

let strokeCounter = 0;
/** A new stroke id: unique within the session and, with the random part, across sessions. */
export function newStrokeId(): string {
  strokeCounter++;
  return `s${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}${strokeCounter}`;
}
