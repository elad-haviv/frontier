/**
 * Changes to regions and to the story statements, as functions of a draft of the world's inputs.
 * The screen runs each through `session.edit`, so every change is one undoable step and is saved
 * with the world, the same contract as the surface's edits: override (move, delete, add, rename),
 * lock (a place, a stage), stable ids, undo.
 */
import { makeName } from "../features/names.ts";
import type { Feature } from "../core/worldState.ts";
import type { WorldInputs } from "../core/worldState.ts";
import { type Vec3, angleBetween, cross, hashText, normalise } from "../core/util.ts";
import type { Constraint } from "../travel/schema.ts";
import { frozenOf } from "./generate.ts";
import {
  type Frozen,
  type RegionInput,
  type RegionStageId,
  REGION_STAGES,
  newRegion,
} from "./schema.ts";

export const regionById = (
  inputs: Pick<WorldInputs, "regions">,
  id: string,
): RegionInput | undefined => inputs.regions.find((r) => r.id === id);

const draftRegion = (d: WorldInputs, id: string): RegionInput => {
  const r = regionById(d, id);
  if (!r) throw new Error(`There is no region ${id}.`);
  return r;
};

/** Opens a new region on the surface. Returns it. */
export function addRegionIn(d: WorldInputs, centre: Vec3, widthKm: number, n = 96): RegionInput {
  let k = d.regions.length + 1;
  let id = `region-${hashText(`${d.seed}|${centre.map((v) => Math.round(v * 1e4)).join(",")}|${widthKm}`).slice(0, 8)}`;
  const used = new Set(d.regions.map((r) => r.id));
  while (used.has(id)) id = `${id.replace(/-\d+$/, "")}-${++k}`;
  const taken = new Set(d.regions.map((r) => r.name.toLowerCase()));
  const name = makeName({
    seed: d.seed,
    id,
    kind: "region",
    flavour: d.stages.landmarks.nameFlavour,
    roll: 0,
    taken,
  });
  const r = newRegion(id, name, normalise(centre), widthKm, n);
  d.regions.push(r);
  return r;
}

export function removeRegionIn(d: WorldInputs, id: string): void {
  d.regions = d.regions.filter((r) => r.id !== id);
}

export function renameRegionIn(d: WorldInputs, id: string, name: string): void {
  draftRegion(d, id).name = name.trim().slice(0, 120) || "Region";
}

let counter = 0;
const editId = (r: RegionInput): string => `e${r.edits.length + 1}-${(counter++).toString(36)}`;

export function moveInRegion(d: WorldInputs, regionId: string, featureId: string, to: Vec3): void {
  const r = draftRegion(d, regionId);
  r.edits = r.edits.filter((e) => !(e.op === "move" && e.featureId === featureId));
  r.edits.push({ op: "move", id: editId(r), featureId, to });
  // A locked place moves with the edit: the lock keeps the new spot.
  const pin = r.pinned[featureId];
  if (pin && pin.geom === "point") r.pinned[featureId] = { ...pin, position: to };
}

export function deleteInRegion(d: WorldInputs, regionId: string, featureId: string): void {
  const r = draftRegion(d, regionId);
  r.edits = r.edits.filter((e) => !(e.op === "move" && e.featureId === featureId));
  if (!r.edits.some((e) => e.op === "delete" && e.featureId === featureId))
    r.edits.push({ op: "delete", id: editId(r), featureId });
  delete r.pinned[featureId];
}

export function restoreInRegion(d: WorldInputs, regionId: string, featureId: string): void {
  const r = draftRegion(d, regionId);
  r.edits = r.edits.filter((e) => !(e.op === "delete" && e.featureId === featureId));
}

/** Adds a village or a fort of the author's own at a point. Returns its id. */
export function addInRegion(
  d: WorldInputs,
  regionId: string,
  stage: "villages" | "forts",
  position: Vec3,
  name = "",
): string {
  const r = draftRegion(d, regionId);
  const kind = stage === "forts" ? "fort" : "settlement";
  const id = `${kind}-${hashText(`${d.seed}|${regionId}|own|${r.edits.length}|${position.join(",")}`).slice(0, 8)}`;
  const props: Record<string, unknown> =
    stage === "forts"
      ? { size: "keep", own: true }
      : { size: "hamlet", scale: "village", pop: 150, own: true };
  r.edits.push({
    op: "add",
    id: editId(r),
    stage,
    feature: { id, kind, geom: "point", position, props },
  });
  if (name.trim()) d.featureMeta[id] = { ...d.featureMeta[id], name: name.trim() };
  return id;
}

/** Locks a place as it is now, or lets it go. */
export function setPlaceLock(
  d: WorldInputs,
  regionId: string,
  feature: Feature,
  locked: boolean,
): void {
  const r = draftRegion(d, regionId);
  if (locked) r.pinned[feature.id] = frozenOf(feature);
  else delete r.pinned[feature.id];
}

/** Locks a stage with the features it has now, or lets it go. */
export function setStageLock(
  d: WorldInputs,
  regionId: string,
  stage: RegionStageId,
  features: readonly Feature[] | null,
): void {
  const r = draftRegion(d, regionId);
  if (!features) delete r.frozen[stage];
  else r.frozen[stage] = features.map(frozenOf) as Frozen[];
}

/** Throws the stage's dice again: another village layout, another set of forts. */
export function rollStage(d: WorldInputs, regionId: string, stage: RegionStageId): void {
  const r = draftRegion(d, regionId);
  r.rolls[stage] = (r.rolls[stage] ?? 0) + 1;
}

export type RegionStatus = "generated" | "edited" | "locked";

/** How a stage of a region is: made as it came, changed by the author, or locked. */
export function stageStatus(spec: RegionInput, stage: RegionStageId): RegionStatus {
  if (spec.frozen[stage]) return "locked";
  const kinds: Partial<Record<RegionStageId, string[]>> = {
    villages: ["settlement"],
    roads: ["road"],
    forts: ["fort"],
  };
  const mine = kinds[stage];
  if (!mine) return "generated";
  const touched = spec.edits.some((e) =>
    e.op === "add" ? e.stage === stage : mine.some((k) => e.featureId.startsWith(`${k}-`)),
  );
  const pinned = Object.values(spec.pinned).some((p) => mine.includes(p.kind));
  return touched || pinned || (spec.rolls[stage] ?? 0) > 0 ? "edited" : "generated";
}

export const stageTitle = (id: RegionStageId): string =>
  REGION_STAGES.find((s) => s.id === id)?.title ?? id;

// ---- The story statements ---------------------------------------------------------------------------------

/** The statements of a level: the surface's, or those of the region with this id. */
export function constraintsOf(
  inputs: Pick<WorldInputs, "story" | "regions">,
  scope: string,
): Constraint[] {
  return scope === "surface" ? inputs.story : (regionById(inputs, scope)?.constraints ?? []);
}

export function editConstraints(
  d: WorldInputs,
  scope: string,
  fn: (list: Constraint[]) => Constraint[],
): void {
  if (scope === "surface") d.story = fn(d.story);
  else {
    const r = draftRegion(d, scope);
    r.constraints = fn(r.constraints);
  }
}

export const newConstraintId = (existing: readonly Constraint[]): string => {
  let k = existing.length + 1;
  const used = new Set(existing.map((c) => c.id));
  while (used.has(`c${k}`)) k++;
  return `c${k}`;
};

// ---- Where a region lies --------------------------------------------------------------------------------------

/** The outline of a region on the sphere, as a closed ring of points (for the surface map). */
export function regionOutline(
  spec: Pick<RegionInput, "centre" | "widthKm">,
  radiusKm: number,
  per = 8,
): Vec3[] {
  const c = normalise(spec.centre as Vec3);
  const pole = Math.abs(c[1]) > 0.9999;
  const east = normalise(cross(pole ? [0, 0, 1] : [0, 1, 0], c));
  const north = cross(c, east);
  const reach = Math.tan(spec.widthKm / radiusKm / 2);
  const at = (u: number, v: number): Vec3 =>
    normalise([
      c[0] + reach * (u * east[0] + v * north[0]),
      c[1] + reach * (u * east[1] + v * north[1]),
      c[2] + reach * (u * east[2] + v * north[2]),
    ]);
  const ring: Vec3[] = [];
  for (let k = 0; k < per; k++) ring.push(at(-1 + (2 * k) / per, -1));
  for (let k = 0; k < per; k++) ring.push(at(1, -1 + (2 * k) / per));
  for (let k = 0; k < per; k++) ring.push(at(1 - (2 * k) / per, 1));
  for (let k = 0; k < per; k++) ring.push(at(-1, 1 - (2 * k) / per));
  return ring;
}

/** Whether a point of the sphere is inside a region's patch (a rough test by distance, for picking). */
export function regionContains(
  spec: Pick<RegionInput, "centre" | "widthKm">,
  radiusKm: number,
  p: Vec3,
): boolean {
  return angleBetween(spec.centre as Vec3, p) * radiusKm <= spec.widthKm * 0.5 * Math.SQRT2;
}
