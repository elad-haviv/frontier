/**
 * The site, made from the world: take in the place and the region round it, size the map, make the
 * ground, the streets, the districts, the walls, the landmarks and the buildings, then lay the time
 * on top: every object's years and what happens to it in any year. Pure and deterministic: the same
 * surface, world seed, region and site always give the same map and the same years.
 */
import type { PointFeature, WorldInputs } from "../core/worldState.ts";
import { type Vec3, angleBetween } from "../core/util.ts";
import { type RegionBuild, buildRegion } from "../region/generate.ts";
import { regionContains, regionById } from "../region/edits.ts";
import { type RegionInput, newRegion } from "../region/schema.ts";
import type { SurfaceData } from "../travel/world.ts";
import { type SiteGround, buildGround, fromLocal, toLocal } from "./ground.ts";
import { type PlaceIntake, findPlace, intakeOf } from "./intake.ts";
import { buildingKind } from "./kinds.ts";
import { type PlanArgs, type SitePlan, makePlan } from "./layout.ts";
import type { SiteEdit, SiteInput, SiteMakingStage, SiteObject, SitePattern } from "./schema.ts";
import { type Sizing, patternFor, sizingOf, wantsWall } from "./sizing.ts";
import {
  type Effects,
  type LiveState,
  type ResolvedKeyframe,
  type Span,
  type StateRun,
  type Subject,
  type Timeline,
  buildTimeline,
  computeEffects,
  resolveKeyframes,
  stateAt,
} from "./time.ts";

export interface SiteBuild {
  spec: SiteInput;
  seed: number;
  place: PointFeature;
  intake: PlaceIntake;
  region: RegionBuild;
  /** The region was made for this site and is not one the world keeps. */
  regionMade: boolean;
  ground: SiteGround;
  sz: Sizing;
  pattern: SitePattern;
  hasWall: boolean;
  plan: SitePlan;
  timeline: Timeline;
  /** Every object of the map, with the author's edits on it. */
  objects: SiteObject[];
  byId: Map<string, SiteObject>;
  stageOf: Map<string, SiteMakingStage>;
  spans: Map<string, Span[]>;
  effects: Effects;
  subjects: Map<string, Subject>;
  fates: Map<string, "ruin" | "removed">;
  /** Objects the author took away, to bring back. */
  deleted: string[];
  ms: number;
}

export type SiteResult =
  | { ok: true; build: SiteBuild }
  | { ok: false; reason: "no-place" | "no-region" | "no-surface"; message: string };

const EARTH_RADIUS_KM = 6371;

/** The region to make the site from: the one the world keeps, or a province made for the purpose. */
export function regionFor(
  surface: SurfaceData,
  inputs: WorldInputs,
  spec: Pick<SiteInput, "placeId" | "regionId">,
): { build: RegionBuild; made: boolean; spec: RegionInput } | null {
  const radiusKm = EARTH_RADIUS_KM * inputs.planet.radiusEarth;
  const pick = (
    r: RegionInput,
  ): { build: RegionBuild; made: boolean; spec: RegionInput } | null => {
    const build = buildRegion(surface, inputs, r);
    return build ? { build, made: false, spec: r } : null;
  };
  if (spec.regionId) {
    const r = regionById(inputs, spec.regionId);
    if (r) return pick(r);
  }
  const place = findPlace(surface, null, spec.placeId);
  if (place) {
    const inside = inputs.regions.find((r) => regionContains(r, radiusKm, place.position as Vec3));
    if (inside) return pick(inside);
    const tmp = newRegion(
      `site-${spec.placeId}`,
      "Area round the site",
      place.position as Vec3,
      200,
      96,
    );
    const build = buildRegion(surface, inputs, tmp);
    return build ? { build, made: true, spec: tmp } : null;
  }
  return null;
}

export function buildSite(
  surface: SurfaceData,
  inputs: WorldInputs,
  spec: SiteInput,
  given?: { build: RegionBuild; made: boolean },
): SiteResult {
  const t0 = typeof performance !== "undefined" ? performance.now() : 0;
  const found = given ?? regionFor(surface, inputs, spec);
  if (!found)
    return {
      ok: false,
      reason: "no-region",
      message:
        "The area round this place cannot be made: the surface lacks heights, climate, water or biomes.",
    };
  const region = found.build;
  const place = findPlace(surface, region, spec.placeId);
  if (!place)
    return {
      ok: false,
      reason: "no-place",
      message:
        "The place this site was opened from is no longer on the map. It was deleted, or moved out of its region.",
    };
  const seed = inputs.seed;
  const climate = {
    tempC: region.tempMean[hereCell(region, place.position as Vec3)] ?? 12,
    rainMm: region.precip[hereCell(region, place.position as Vec3)] ?? 700,
  };
  const intake = intakeOf(surface, inputs, region, place, spec, climate);
  const sz = sizingOf(intake.peak, spec.widthM);
  const reasons = intake.reasons.join(" ");
  const wantWater = intake.port || /coast|shore|mouth|sheltered/.test(reasons);
  const wantRiver = /river|confluence/.test(reasons);
  const ground = buildGround({
    b: region,
    centre: place.position as Vec3,
    widthM: sz.widthM,
    seed,
    wantWater,
    wantRiver,
  });
  const pattern = patternFor(intake, ground, spec, sz, seed);
  const hasWall = wantsWall(intake, spec, pattern, sz);
  const args: PlanArgs = { seed, site: spec, ground, intake, sz, pattern, hasWall };
  const plan = makePlan(args);
  const kfs = resolveKeyframes(intake, spec, hasWall && spec.walls !== "none");
  const timeline = buildTimeline(intake, kfs, hasWall);

  // Every object, edits applied.
  const stageOf = new Map<string, SiteMakingStage>();
  const objects: SiteObject[] = [];
  const deleted: string[] = [];
  const pinned = spec.pinned;
  const gone = new Set<string>();
  for (const e of spec.edits) if (e.op === "delete") gone.add(e.objectId);
  const moves = new Map<string, [number, number]>();
  for (const e of spec.edits) if (e.op === "move") moves.set(e.objectId, e.to);
  (Object.keys(plan.stages) as SiteMakingStage[]).forEach((stage) => {
    for (const o0 of plan.stages[stage]) {
      const o: SiteObject = pinned[o0.id] ? { ...pinned[o0.id]! } : { ...o0 };
      if (gone.has(o.id)) {
        deleted.push(o.id);
        continue;
      }
      const mv = moves.get(o.id);
      if (mv && o.geom === "point") o.at = [mv[0], mv[1]];
      objects.push(o);
      stageOf.set(o.id, stage);
    }
  });
  for (const e of spec.edits) {
    if (e.op === "add" && !stageOf.has(e.object.id) && !gone.has(e.object.id)) {
      objects.push({ ...e.object, stage: e.stage });
      stageOf.set(e.object.id, e.stage);
    }
  }
  for (const [id, o] of Object.entries(pinned))
    if (!stageOf.has(id) && !gone.has(id) && o.stage !== "ground" && o.stage !== "time") {
      objects.push({ ...o });
      stageOf.set(id, o.stage as SiteMakingStage);
    }
  const byId = new Map(objects.map((o) => [o.id, o]));

  // The years each stands.
  const periods = new Map<string, Extract<SiteEdit, { op: "period" }>>();
  for (const e of spec.edits) if (e.op === "period") periods.set(e.objectId, e);
  const spans = new Map<string, Span[]>();
  const fates = new Map<string, "ruin" | "removed">();
  for (const o of objects) {
    spans.set(o.id, spansOf(o, timeline, periods.get(o.id)));
    const fate = periods.get(o.id)?.fate;
    if (fate) fates.set(o.id, fate);
    else if (!decays(o)) fates.set(o.id, "removed");
  }
  // A town is never an empty map in the year it is founded: a few homes stand round the square.
  {
    const founded = timeline.founded;
    const want = Math.max(3, Math.round(timeline.popAt(founded) / 5));
    const homes = objects
      .filter((o) => o.stage === "buildings" && buildingKind(o.kind).home === true)
      .filter((o) => !periods.has(o.id))
      .sort((a, c) => a.rank - c.rank || a.id.localeCompare(c.id));
    const standsAt = (sp: readonly Span[]): boolean =>
      sp.some((q) => founded >= q.from && (q.to === null || founded < q.to));
    let have = homes.filter((o) => standsAt(spans.get(o.id) ?? [])).length;
    for (const o of homes) {
      if (have >= want) break;
      const sp = spans.get(o.id) ?? [];
      if (sp.length === 0 || standsAt(sp)) continue;
      spans.set(o.id, [{ from: founded, to: sp[0]!.to }, ...sp.slice(1)]);
      have++;
    }
  }
  const subjects = new Map<string, Subject>();
  for (const o of objects) {
    const isWall = o.kind === "wall" && o.props["ring"] === "outer";
    const bk = o.size && buildingKind(o.kind) ? o : null;
    const isBuilding =
      o.stage === "buildings" ||
      (o.stage === "landmarks" &&
        o.geom === "point" &&
        o.size !== undefined &&
        o.kind !== "square" &&
        o.kind !== "well" &&
        o.kind !== "boat");
    if (!isWall && !isBuilding) continue;
    void bk;
    const bkind = buildingKind(o.kind);
    subjects.set(o.id, {
      id: o.id,
      kind: o.kind,
      at: o.at ?? o.points?.[0] ?? plan.ctx.core,
      rank: o.rank,
      home: bkind.home === true,
      burns: isWall ? 0.0 : bkind.burns,
      spans: spans.get(o.id) ?? [],
      ...(isWall ? { isWall: true } : {}),
    });
  }
  const effects = computeEffects(seed ^ 0x2468, [...subjects.values()], timeline, {
    rPeak: sz.rPeak,
    core: plan.ctx.core,
    gates: plan.gates,
    wall: plan.wallRing,
  });
  const ms = typeof performance !== "undefined" ? performance.now() - t0 : 0;
  return {
    ok: true,
    build: {
      spec,
      seed,
      place,
      intake,
      region,
      regionMade: found.made,
      ground,
      sz,
      pattern,
      hasWall,
      plan,
      timeline,
      objects,
      byId,
      stageOf,
      spans,
      effects,
      subjects,
      fates,
      deleted,
      ms,
    },
  };
}

function hereCell(region: RegionBuild, v: Vec3): number {
  const g = region.grid;
  let best = 0;
  let bd = Infinity;
  // The region's own cell for the place: by the patch's coordinates.
  const d = v[0] * g.centre[0] + v[1] * g.centre[1] + v[2] * g.centre[2];
  const t = (v[0] * g.east[0] + v[1] * g.east[1] + v[2] * g.east[2]) / d / g.reach;
  const u = (v[0] * g.north[0] + v[1] * g.north[1] + v[2] * g.north[2]) / d / g.reach;
  const i = Math.max(0, Math.min(g.side - 1, Math.floor(((t + 1) / 2) * g.side)));
  const j = Math.max(0, Math.min(g.side - 1, Math.floor(((u + 1) / 2) * g.side)));
  best = j * g.side + i;
  bd = 0;
  void bd;
  return best;
}

/** Whether an object ages into a ruin when its people leave, or simply goes. */
function decays(o: SiteObject): boolean {
  if (o.stage === "buildings") return true;
  if (
    o.kind === "wall" ||
    o.kind === "gate" ||
    o.kind === "tower" ||
    o.kind === "bridge" ||
    o.kind === "quay" ||
    o.kind === "pier"
  )
    return true;
  if (o.stage === "landmarks")
    return o.size !== undefined && o.kind !== "square" && o.kind !== "boat";
  return o.kind === "street";
}

const intersect = (a: readonly Span[], b: readonly Span[]): Span[] => {
  const out: Span[] = [];
  for (const x of a)
    for (const y of b) {
      const from = Math.max(x.from, y.from);
      const to = x.to === null ? y.to : y.to === null ? x.to : Math.min(x.to, y.to);
      if (to === null || to > from) out.push({ from, to });
    }
  return out.sort((p, q) => p.from - q.from);
};
const subtract = (a: readonly Span[], b: readonly Span[]): Span[] => {
  let cur: Span[] = [...a];
  for (const y of b) {
    const next: Span[] = [];
    for (const x of cur) {
      const yTo = y.to ?? Infinity;
      const xTo = x.to ?? Infinity;
      if (yTo <= x.from || y.from >= xTo) next.push(x);
      else {
        if (y.from > x.from) next.push({ from: x.from, to: y.from });
        if (yTo < xTo) next.push({ from: yTo, to: x.to });
      }
    }
    cur = next;
  }
  return cur;
};

export function spansOf(
  o: SiteObject,
  tl: Timeline,
  ed: Extract<SiteEdit, { op: "period" }> | undefined,
): Span[] {
  let spans: Span[];
  if (o.kind === "wall" || o.kind === "gate" || o.kind === "tower") {
    const alive = tl.lives(0.01);
    if (o.props["ring"] === "inner") spans = alive;
    else spans = tl.wallYear === null ? [] : intersect([{ from: tl.wallYear, to: null }], alive);
  } else {
    spans = tl.lives(o.rank);
    const cover = o.props["coverRank"];
    if (typeof cover === "number") spans = subtract(spans, tl.lives(cover));
  }
  if (ed) {
    if (ed.built !== null) {
      const last = spans[spans.length - 1];
      spans = [{ from: ed.built, to: ed.ended ?? last?.to ?? null }];
    } else if (ed.ended !== null) {
      const cut = ed.ended;
      spans = spans
        .filter((s) => s.from < cut)
        .map((s) => ({ from: s.from, to: s.to === null ? cut : Math.min(s.to, cut) }));
    }
  }
  return spans;
}

// ---- The site in a year -------------------------------------------------------------------------------------

export interface ViewObject {
  o: SiteObject;
  state: LiveState;
  built: number | null;
  ended: number | null;
  note: string;
}

export interface SiteView {
  year: number;
  extent: number;
  pop: number;
  objects: ViewObject[];
  /** How many of each kind stand (not counting the ruined). */
  standing: Map<string, number>;
  ruined: number;
  /** Keyframes in this year, or the nearest earlier one. */
  at: ResolvedKeyframe | null;
}

export function viewAt(b: SiteBuild, year: number): SiteView {
  const tl = b.timeline;
  const objects: ViewObject[] = [];
  const standing = new Map<string, number>();
  let ruined = 0;
  for (const o of b.objects) {
    const sub = b.subjects.get(o.id);
    const spans = b.spans.get(o.id) ?? [];
    let st: ReturnType<typeof stateAt>;
    if (sub) st = stateAt(b.seed, sub, b.effects.byObject.get(o.id), year, b.fates.get(o.id));
    else {
      const s: Subject = {
        id: o.id,
        kind: o.kind,
        at: o.at ?? [0, 0],
        rank: o.rank,
        home: false,
        burns: 0.5,
        spans,
      };
      st = stateAt(b.seed, s, undefined, year, b.fates.get(o.id));
    }
    if (st.state === "future" || st.state === "removed") continue;
    objects.push({ o, state: st.state, built: st.built, ended: st.ended, note: st.note });
    if (
      st.state === "standing" ||
      st.state === "damaged" ||
      st.state === "burnt" ||
      st.state === "empty"
    )
      standing.set(o.kind, (standing.get(o.kind) ?? 0) + 1);
    else if (st.state === "ruined" || st.state === "abandoned" || st.state === "overgrown")
      ruined++;
  }
  let at: ResolvedKeyframe | null = null;
  for (const k of tl.keyframes) if (k.year <= year) at = k;
  return { year, extent: tl.extentAt(year), pop: tl.popAt(year), objects, standing, ruined, at };
}

/** The history of one object: when it was built, what befell it, when it was given up. */
export function lifeOf(b: SiteBuild, id: string): { year: number; text: string }[] {
  const o = b.byId.get(id);
  if (!o) return [];
  const out: { year: number; text: string }[] = [];
  const spans = b.spans.get(id) ?? [];
  const words = (k: string): string =>
    b.timeline.keyframes.find((x) => x.id === k)?.label ?? "an event";
  spans.forEach((s, i) => {
    out.push({ year: s.from, text: i === 0 ? "Built" : "Built again" });
    if (s.to !== null) out.push({ year: s.to, text: "Given up" });
  });
  for (const r of b.effects.byObject.get(id) ?? []) {
    out.push({
      year: r.from,
      text:
        r.state === "burnt"
          ? `Burnt (${words(r.by)})`
          : r.state === "damaged"
            ? `Damaged (${words(r.by)})`
            : `Stood empty (${words(r.by)})`,
    });
    if (r.mended !== null)
      out.push({
        year: r.mended,
        text:
          r.state === "empty" ? "People came back" : r.state === "burnt" ? "Rebuilt" : "Repaired",
      });
  }
  return out.sort((a, c) => a.year - c.year);
}

/** A world point (unit vector) for a point of the site map. */
export const worldPoint = (b: SiteBuild, p: [number, number]): Vec3 => fromLocal(b.ground.frame, p);
export const localPoint = (b: SiteBuild, v: Vec3): [number, number] => toLocal(b.ground.frame, v);
export { angleBetween };
export type { StateRun };
