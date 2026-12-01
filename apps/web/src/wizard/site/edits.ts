/**
 * Changes to sites, as functions of a draft of the world's inputs. The screen runs each through
 * `session.edit`, so every change is one undoable step saved with the world: the same contract as
 * the surface and the region (override, lock, stable ids, undo).
 */
import { hashText } from "../core/util.ts";
import type { WorldInputs } from "../core/worldState.ts";
import { buildingKind } from "./kinds.ts";
import {
  type SiteInput,
  type SiteKeyframe,
  type SiteMakingStage,
  type SiteObject,
  type SiteStageId,
  SITE_STAGES,
  newSite,
} from "./schema.ts";

export const siteById = (inputs: Pick<WorldInputs, "sites">, id: string): SiteInput | undefined =>
  inputs.sites.find((s) => s.id === id);

const draftSite = (d: WorldInputs, id: string): SiteInput => {
  const s = siteById(d, id);
  if (!s) throw new Error(`There is no site ${id}.`);
  return s;
};

/** The site opened from a place in a region, if there is one. */
export const siteFor = (
  inputs: Pick<WorldInputs, "sites">,
  placeId: string,
  regionId: string | null,
): SiteInput | undefined =>
  inputs.sites.find(
    (s) =>
      s.placeId === placeId &&
      (regionId === null || s.regionId === null || s.regionId === regionId),
  );

/** Opens a site on a place; one already open on that place is the same site. Returns it. */
export function addSiteIn(
  d: WorldInputs,
  placeId: string,
  regionId: string | null,
  name: string,
): SiteInput {
  const had = siteFor(d, placeId, regionId);
  if (had) return had;
  const id = `site-${hashText(`${d.seed}|${placeId}`).slice(0, 8)}`;
  const used = new Set(d.sites.map((s) => s.id));
  let own = id;
  for (let k = 2; used.has(own); k++) own = `${id}-${k}`;
  const s = newSite(own, name.trim().slice(0, 120) || "Site", placeId, regionId);
  d.sites.push(s);
  return s;
}

export function removeSiteIn(d: WorldInputs, id: string): void {
  d.sites = d.sites.filter((s) => s.id !== id);
}

export function renameSiteIn(d: WorldInputs, id: string, name: string): void {
  draftSite(d, id).name = name.trim().slice(0, 120) || "Site";
}

export function setSiteIn(
  d: WorldInputs,
  id: string,
  patch: Partial<Pick<SiteInput, "pattern" | "walls" | "widthM" | "popOverride" | "founded">>,
): void {
  Object.assign(draftSite(d, id), patch);
}

// ---- Keyframes --------------------------------------------------------------------------------------------------------

let counter = 0;
const nextId = (s: SiteInput, what: string): string =>
  `${what}${s.keyframes.length + s.edits.length + 1}-${(counter++).toString(36)}`;

export function addKeyframeIn(
  d: WorldInputs,
  siteId: string,
  kf: Omit<SiteKeyframe, "id">,
): string {
  const s = draftSite(d, siteId);
  const id = nextId(s, "k");
  s.keyframes.push({ ...kf, id, year: Math.min(0, Math.round(kf.year)) });
  return id;
}

export function updateKeyframeIn(
  d: WorldInputs,
  siteId: string,
  id: string,
  patch: Partial<Pick<SiteKeyframe, "kind" | "label" | "note" | "extent">> & {
    extent?: number | undefined;
  },
): void {
  const s = draftSite(d, siteId);
  const k = s.keyframes.find((x) => x.id === id);
  if (!k) return;
  if (patch.kind !== undefined) k.kind = patch.kind;
  if (patch.label !== undefined) k.label = patch.label.slice(0, 80);
  if (patch.note !== undefined) k.note = patch.note.slice(0, 400);
  if ("extent" in patch) {
    if (patch.extent === undefined) delete k.extent;
    else k.extent = Math.max(0, Math.min(1, patch.extent));
  }
}

/** Moves a keyframe to another year: the author's own, a history keyframe (the move is kept beside it) or the founding. */
export function moveKeyframeIn(d: WorldInputs, siteId: string, id: string, year: number): void {
  const s = draftSite(d, siteId);
  const y = Math.min(0, Math.round(year));
  const own = s.keyframes.find((x) => x.id === id);
  if (own) own.year = y;
  else if (id === "founding") s.founded = y;
  else s.derived[id] = { ...s.derived[id], year: y };
}

export function deleteKeyframeIn(d: WorldInputs, siteId: string, id: string): void {
  const s = draftSite(d, siteId);
  if (s.keyframes.some((x) => x.id === id)) s.keyframes = s.keyframes.filter((x) => x.id !== id);
  else if (id !== "founding") s.derived[id] = { ...s.derived[id], hidden: true };
}

export function restoreKeyframeIn(d: WorldInputs, siteId: string, id: string): void {
  const s = draftSite(d, siteId);
  const cur = s.derived[id];
  if (!cur) return;
  const { hidden: _h, ...rest } = cur;
  void _h;
  if (Object.keys(rest).length === 0) delete s.derived[id];
  else s.derived[id] = rest;
}

// ---- Objects ---------------------------------------------------------------------------------------------------

let eid = 0;
const editId = (s: SiteInput): string => `e${s.edits.length + 1}-${(eid++).toString(36)}`;

export function moveObjectIn(
  d: WorldInputs,
  siteId: string,
  objectId: string,
  to: [number, number],
): void {
  const s = draftSite(d, siteId);
  s.edits = s.edits.filter((e) => !(e.op === "move" && e.objectId === objectId));
  s.edits.push({ op: "move", id: editId(s), objectId, to });
  const pin = s.pinned[objectId];
  if (pin && pin.geom === "point") s.pinned[objectId] = { ...pin, at: to };
  // An object the author added keeps its own place.
  const add = s.edits.find((e) => e.op === "add" && e.object.id === objectId);
  if (add && add.op === "add") add.object = { ...add.object, at: to };
}

export function deleteObjectIn(d: WorldInputs, siteId: string, objectId: string): void {
  const s = draftSite(d, siteId);
  s.edits = s.edits.filter((e) => !(e.op === "move" && e.objectId === objectId));
  if (!s.edits.some((e) => e.op === "delete" && e.objectId === objectId))
    s.edits.push({ op: "delete", id: editId(s), objectId });
  delete s.pinned[objectId];
}

export function restoreObjectIn(d: WorldInputs, siteId: string, objectId: string): void {
  const s = draftSite(d, siteId);
  s.edits = s.edits.filter((e) => !(e.op === "delete" && e.objectId === objectId));
}

/** Puts a building of the author's own on the map, standing from a year (null: from the founding of the town as it is). Returns its id. */
export function addObjectIn(
  d: WorldInputs,
  siteId: string,
  kind: string,
  at: [number, number],
  builtYear: number | null,
  angle = 0,
  name = "",
): string {
  const s = draftSite(d, siteId);
  const bk = buildingKind(kind);
  const id = `${kind}-${hashText(`${d.seed}|${siteId}|own|${s.edits.length}|${at.join(",")}`).slice(0, 8)}`;
  const stage: "buildings" | "landmarks" = bk.landmark ? "landmarks" : "buildings";
  const object: SiteObject = {
    id,
    kind,
    geom: "point",
    stage,
    at,
    size: [bk.w, bk.d],
    angle,
    rank: 0,
    props: { own: true, ...(bk.landmark ? { landmark: true } : {}) },
  };
  s.edits.push({ op: "add", id: editId(s), stage, object });
  if (builtYear !== null)
    s.edits.push({
      op: "period",
      id: editId(s),
      objectId: id,
      built: Math.min(0, Math.round(builtYear)),
      ended: null,
    });
  if (name.trim()) d.featureMeta[id] = { ...d.featureMeta[id], name: name.trim() };
  return id;
}

export function setPeriodIn(
  d: WorldInputs,
  siteId: string,
  objectId: string,
  built: number | null,
  ended: number | null,
  fate?: "ruin" | "removed",
): void {
  const s = draftSite(d, siteId);
  s.edits = s.edits.filter((e) => !(e.op === "period" && e.objectId === objectId));
  if (built === null && ended === null && !fate) return;
  s.edits.push({
    op: "period",
    id: editId(s),
    objectId,
    built: built === null ? null : Math.min(0, Math.round(built)),
    ended: ended === null ? null : Math.min(0, Math.round(ended)),
    ...(fate ? { fate } : {}),
  });
}

export function setDistrictKindIn(
  d: WorldInputs,
  siteId: string,
  objectId: string,
  kind: string,
): void {
  const s = draftSite(d, siteId);
  s.edits = s.edits.filter((e) => !(e.op === "district" && e.objectId === objectId));
  s.edits.push({ op: "district", id: editId(s), objectId, kind });
}

export function resetDistrictIn(d: WorldInputs, siteId: string, objectId: string): void {
  const s = draftSite(d, siteId);
  s.edits = s.edits.filter((e) => !(e.op === "district" && e.objectId === objectId));
}

export function setObjectLock(
  d: WorldInputs,
  siteId: string,
  o: SiteObject,
  locked: boolean,
): void {
  const s = draftSite(d, siteId);
  if (locked) s.pinned[o.id] = JSON.parse(JSON.stringify(o)) as SiteObject;
  else delete s.pinned[o.id];
}

export function setStageLock(
  d: WorldInputs,
  siteId: string,
  stage: SiteMakingStage,
  objects: readonly SiteObject[] | null,
): void {
  const s = draftSite(d, siteId);
  if (!objects) delete s.frozen[stage];
  else s.frozen[stage] = JSON.parse(JSON.stringify(objects)) as SiteObject[];
}

export function rollStage(d: WorldInputs, siteId: string, stage: SiteStageId): void {
  const s = draftSite(d, siteId);
  s.rolls[stage] = (s.rolls[stage] ?? 0) + 1;
}

/** `settings`: only choices made in the panel (a pattern, a width), not edits on the map or in a card. */
export type SiteStatus = "generated" | "settings" | "edited" | "locked";

export function siteStageStatus(s: SiteInput, stage: SiteStageId): SiteStatus {
  if (s.frozen[stage]) return "locked";
  if (stage === "ground")
    return s.widthM !== null || s.popOverride !== null ? "settings" : "generated";
  if (stage === "time")
    return s.keyframes.length > 0 || Object.keys(s.derived).length > 0 || s.founded !== null
      ? "edited"
      : "generated";
  const stageKinds: Record<string, (o: SiteObject) => boolean> = {
    streets: (o) => o.stage === "streets",
    districts: (o) => o.stage === "districts",
    walls: (o) => o.stage === "walls",
    buildings: (o) => o.stage === "buildings",
    landmarks: (o) => o.stage === "landmarks",
  };
  const mine = stageKinds[stage];
  const pinned = Object.values(s.pinned).some((p) => mine?.(p));
  const edited = s.edits.some((e) =>
    e.op === "add" ? e.stage === stage : e.op === "district" ? stage === "districts" : false,
  );
  const changed = stage === "districts" && s.edits.some((e) => e.op === "district");
  if (pinned || edited || changed) return "edited";
  const chosen =
    (s.rolls[stage] ?? 0) > 0 ||
    (stage === "walls" && s.walls !== "auto") ||
    (stage === "streets" && s.pattern !== "auto");
  return chosen ? "settings" : "generated";
}

export const siteStageTitle = (id: SiteStageId): string =>
  SITE_STAGES.find((s) => s.id === id)?.title ?? id;
